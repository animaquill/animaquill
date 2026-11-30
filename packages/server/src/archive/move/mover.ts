import { and, count, eq, inArray, sql } from "drizzle-orm";
import { describeError, withLock, type Db, type Logger } from "../../database.ts";
import { GitHubUnavailable } from "../../github/client.ts";
import { NotTheObject, transferMs } from "../../lfs/transfer.ts";
import {
  lfsObjects,
  lfsUploads,
  projects,
  repoConflicts,
  repoMerges,
  repoMoveObjects,
  repoMoves,
  type MoveFile,
  type MovePhase,
  type MoveProgress,
} from "../../schema.ts";
import { ARCHIVE_LOCK, backoffMs, linkOf, type Link } from "../links.ts";
import type { LocalGitRepoHost } from "../local/host.ts";
import {
  LfsQuota,
  RepoPaused,
  type GitHubPlace,
  type LfsObject,
  type LocalPlace,
  type RepoHost,
  type RepoInfo,
  type RepoSession,
} from "../repo-host.ts";
import { COPY_LOCK } from "./copy.ts";
import { inUseOf } from "./in-use.ts";
import { writePack } from "./pack.ts";
import { nextChunk, objectOf, planMove, readHistory, type History } from "./plan.ts";
import {
  PushRejected,
  ZERO_SHA,
  type PushReport,
  type RefUpdate,
  type RemoteRefs,
} from "./receive-pack.ts";
import { NotSwitched, switchToGitHub, type SwitchTarget } from "./switch.ts";

/**
 * Moving a project's repository of the server's own to a repository on GitHub, as the worker does it
 * (one move at a time, a job of its own, see jobs.ts here): the history as it is, every SHA the
 * same, into a ref of the repository nobody sees (`MOVE_REF`), a part of about `chunkBytes` at a
 * time; every object of Git LFS the history or the platform names; then whatever came meanwhile,
 * round after round, while the project is edited and archived here as ever; and once only a little
 * is left, under the lock of archives, the rest, the branch, a check of everything on GitHub, and
 * the switch (switch.ts). The switch happens once, and only with all of it there.
 *
 * Each step looks at what GitHub has before it does anything, and never goes by what it noted
 * alone: a push that broke off moved no ref, and is pushed again from where the ref is; an object
 * that did not get there is put again, one that did is not (`repo_move_objects`, and GitHub
 * asked). So a worker that stops anywhere, also killed, leaves a move that the next one goes on
 * with from there (`requeueMoves`).
 *
 * What GitHub has that the move did not put there stops it ("repoTouched"): another branch, a tag,
 * the branch on a commit the history does not have, or the hidden ref on one it never pushed.
 * The first branch pushed into an empty repository is its default branch on GitHub (as found on
 * the real one), which the App may not change: the project's own is the only branch ever pushed,
 * and the switch checks that GitHub's default branch is it.
 */

/** The ref the history goes into before it is the branch: no branch, so nobody sees half of it. */
export const MOVE_REF = "refs/animaquill/move";

/** What a push of one part of the history comes to at most, about, before it is deflated. */
export const CHUNK_BYTES = 64 * 1024 * 1024;
/** What is left of Git, and of Git LFS, that the switch pushes and puts under the lock. */
export const LEFT_GIT_BYTES = 8 * 1024 * 1024;
export const LEFT_LFS_BYTES = 64 * 1024 * 1024;
/** Rounds of catching up before the move waits, as new files keep coming. */
export const ROUNDS_MOST = 20;
/** How long the switch waits for uploads being put into the repository here, and the lock. */
const UPLOADS_WAIT_MS = 30_000;
const LOCK_WAIT_MS = 60_000;
/** Objects put into GitHub's large file storage at the same time. */
const PUTS_AT_ONCE = 3;
/** Pushes refused for a ref that is not where it was found, in a row, before the move stops. */
export const REFUSED_MOST = 5;
/** How long a move that waits for something of the project waits before it looks again. */
const WAIT_MS = 10 * 60_000;

/** What a move came to this time. */
export type MoveOutcome =
  /** Nothing to do now: not there, done with, or waiting for people. */
  | { readonly kind: "none" }
  | { readonly kind: "done" }
  /** Tried again at `at`. */
  | { readonly kind: "waiting"; readonly at: Date }
  | { readonly kind: "stopped"; readonly reason: string };

/** A repository's receive-pack, as archive/move/receive-pack.ts has it. */
export interface GitRemote {
  refs(): Promise<RemoteRefs>;
  push(
    updates: readonly RefUpdate[],
    pack: (() => AsyncIterable<Uint8Array>) | undefined,
    capabilities: ReadonlySet<string>,
  ): Promise<PushReport>;
}

/**
 * Where a test makes the move stop as a process that dies would, see mover.test.ts: each throws
 * what it throws, at that moment.
 */
export interface MoveCrashes {
  /** Once a part of the history was pushed, before the move noted it. */
  afterChunk?: (pushed: number) => void | Promise<void>;
  /** Once an object of Git LFS was put. */
  afterObject?: (put: number) => void | Promise<void>;
  /** Once the branch was pushed, before the switch. */
  afterBranch?: () => void | Promise<void>;
  /** In the transaction of the switch, after everything in it, before it commits. */
  inSwitch?: () => void | Promise<void>;
  /** Once switched, before what is left is tidied up. */
  afterSwitch?: () => void | Promise<void>;
}

export interface RepoMoverOptions {
  readonly db: Db;
  readonly local: LocalGitRepoHost;
  /** The repositories on GitHub, for their large file storage and what they are. */
  readonly github: RepoHost<GitHubPlace>;
  /** The receive-pack of a repository on GitHub. */
  readonly remote: (place: GitHubPlace, repo: RepoInfo) => GitRemote;
  /** Queues an archive of the project, as once it is switched. */
  readonly enqueueArchive: (projectId: string, kind: "auto" | "check") => Promise<void>;
  /** github.com, or a GitHub of a company: for what the old repository says of where it went. */
  readonly webUrl: string;
  readonly log: Logger;
  readonly now?: () => Date;
  readonly chunkBytes?: number;
  readonly leftGitBytes?: number;
  readonly leftLfsBytes?: number;
  readonly uploadsWaitMs?: number;
  readonly lockWaitMs?: number;
  readonly wait?: (ms: number) => Promise<void>;
  readonly transferMs?: (size: number) => number;
  readonly crashes?: MoveCrashes;
}

type MoveRow = typeof repoMoves.$inferSelect;

/** The move stops, for people to do something: a reason, and a few words. */
class MoveStopped extends Error {
  override name = "MoveStopped";
  readonly reason: string;
  /** The large files it stopped over, for people ("tooLarge"). */
  readonly files: readonly MoveFile[] | undefined;
  constructor(reason: string, detail = reason, files?: readonly MoveFile[]) {
    super(detail);
    this.reason = reason;
    this.files = files;
  }
}

/** A stop over large files the project uses that GitHub does not take, with which, for people. */
const tooLargeStop = (history: History, objects: readonly LfsObject[], why: string) => {
  const files = objects.slice(0, 20).map((object) => {
    const path = history.pointers.get(object.oid)?.path;
    return { oid: object.oid, size: object.size, ...(path !== undefined && { path }) };
  });
  return new MoveStopped(
    "tooLarge",
    `${files.map((file) => `${file.path ?? file.oid} (${file.size} bytes)`).join(", ")}: ${why}`.slice(
      0,
      300,
    ),
    files,
  );
};

/** The move waits for something of the project, and looks again after `ms`. */
class MoveWaits extends Error {
  override name = "MoveWaits";
  readonly reason: string;
  readonly ms: number;
  constructor(reason: string, ms = WAIT_MS) {
    super(reason);
    this.reason = reason;
    this.ms = ms;
  }
}

/** The move is not this one's to go on with now: cancelled, paused, or gone meanwhile. */
class Interrupted extends Error {
  override name = "Interrupted";
}

/** More is left than the switch takes under the lock: another round first. */
class TooMuchLeft extends Error {
  override name = "TooMuchLeft";
}

/** The phases a move goes through by itself, which the move may set. */
const RUNNING: readonly MovePhase[] = [
  "pushing",
  "uploading",
  "catchingUp",
  "switching",
  "waiting",
];

/** Why a refused push stops the move, for people. */
const REFUSALS: Readonly<Record<string, string>> = {
  remoteMoved: "repoTouched",
  tooLarge: "tooLarge",
  noWorkflowPermission: "workflows",
  unpack: "pushRefused",
  refused: "pushRefused",
};

export class RepoMover {
  readonly #options: RepoMoverOptions;
  readonly #now: () => Date;
  readonly #wait: (ms: number) => Promise<void>;

  constructor(options: RepoMoverOptions) {
    this.#options = options;
    this.#now = options.now ?? (() => new Date());
    this.#wait = options.wait ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  /** Goes on with the move of a project as far as it goes now. Rejects only for the database. */
  async run(projectId: string): Promise<MoveOutcome> {
    const row = await this.#row(projectId);
    if (!row) return { kind: "none" };
    if (row.phase === "done") {
      if (row.cleanedAt === null) await this.#cleanUp(row);
      return { kind: "done" };
    }
    if (!RUNNING.includes(row.phase)) return { kind: "none" };
    const now = this.#now();
    if (row.phase === "waiting" && row.nextAttemptAt !== null && row.nextAttemptAt > now)
      return { kind: "waiting", at: row.nextAttemptAt };
    // In hand now: the others wait their turn, as people see.
    await this.#progress(projectId, { runningAt: now.toISOString() });
    try {
      return await this.#runOnce(row);
    } finally {
      await this.#options.db
        .update(repoMoves)
        .set({ progress: sql`${repoMoves.progress} - 'runningAt'` })
        .where(eq(repoMoves.projectId, projectId))
        .catch(() => {});
    }
  }

  async #runOnce(row: MoveRow): Promise<MoveOutcome> {
    const projectId = row.projectId;
    try {
      await this.#move(row);
      const done = await this.#row(projectId);
      if (done?.phase === "done") await this.#cleanUp(done);
      return { kind: "done" };
    } catch (error) {
      return this.#settle(row, error);
    }
  }

  /** What a failure comes to: stopped for people, or tried again later. */
  async #settle(row: MoveRow, error: unknown): Promise<MoveOutcome> {
    const { log } = this.#options;
    if (error instanceof Interrupted) return { kind: "none" };
    // A ref that was not where the move found it a moment ago: the next run looks at what GitHub
    // has then, and stops ("repoTouched") where that is not the move's.
    if (error instanceof PushRejected && error.reason === "remoteMoved") {
      // ...but not for ever: refused for the same again and again, people look at it.
      const refused = (row.progress.refused ?? 0) + 1;
      await this.#progress(row.projectId, { refused });
      error =
        refused >= REFUSED_MOST
          ? new MoveStopped(
              "pushRefused",
              `GitHub refused the push ${refused} times in a row: ${error.said}`,
            )
          : new MoveWaits("remoteMoved", 60_000);
    }
    let stopped: MoveStopped | undefined;
    if (error instanceof MoveStopped) stopped = error;
    else if (error instanceof PushRejected)
      stopped = new MoveStopped(REFUSALS[error.reason] ?? "pushRefused", error.said);
    else if (error instanceof LfsQuota) stopped = new MoveStopped("githubQuota", error.message);
    else if (error instanceof RepoPaused)
      // GitHub's repository, or the one here ("broken": its archives pause the same way).
      stopped = new MoveStopped(
        error.reason === "broken" ? "localBroken" : error.reason,
        error.message,
      );
    if (stopped) {
      if (stopped.files) await this.#progress(row.projectId, { stoppedOn: stopped.files });
      log.warn(
        { project: row.projectId, reason: stopped.reason, detail: stopped.message.slice(0, 200) },
        "moving to GitHub stopped",
      );
      await this.#setPhase(row.projectId, RUNNING, "stopped", {
        reason: stopped.reason,
        detail: stopped.message.slice(0, 300),
        nextAttemptAt: null,
      });
      return { kind: "stopped", reason: stopped.reason };
    }
    const now = this.#now();
    const failures = row.failures;
    const waits = error instanceof MoveWaits ? error : undefined;
    const retryAfter = error instanceof GitHubUnavailable ? error.retryAfterMs : undefined;
    const ms = waits ? waits.ms : backoffMs(failures, retryAfter);
    const at = new Date(now.getTime() + ms);
    const reason = waits ? waits.reason : "unavailable";
    log[waits || error instanceof GitHubUnavailable ? "warn" : "error"](
      { project: row.projectId, reason, err: describeError(error), next: at.toISOString() },
      "moving to GitHub waits",
    );
    await this.#setPhase(row.projectId, RUNNING, "waiting", {
      reason,
      detail: (error instanceof Error ? error.message : String(error)).slice(0, 300),
      nextAttemptAt: at,
      ...(!waits && { failures: failures + 1 }),
    });
    return { kind: "waiting", at };
  }

  async #row(projectId: string): Promise<MoveRow | undefined> {
    const [row] = await this.#options.db
      .select()
      .from(repoMoves)
      .where(eq(repoMoves.projectId, projectId));
    return row;
  }

  /**
   * The phase of a move, only from one of `from`: resolves to whether it was. What people did
   * meanwhile (cancelled, paused) stays.
   */
  async #setPhase(
    projectId: string,
    from: readonly MovePhase[],
    phase: MovePhase,
    more: Partial<typeof repoMoves.$inferInsert> = {},
  ): Promise<boolean> {
    const rows = await this.#options.db
      .update(repoMoves)
      .set({ phase, updatedAt: this.#now(), ...more })
      .where(and(eq(repoMoves.projectId, projectId), inArray(repoMoves.phase, [...from])))
      .returning({ phase: repoMoves.phase });
    return rows.length > 0;
  }

  /** The move as it is now, still this one's to go on with: else `Interrupted`. */
  async #still(projectId: string): Promise<MoveRow> {
    const row = await this.#row(projectId);
    if (!row || !RUNNING.includes(row.phase)) throw new Interrupted();
    return row;
  }

  async #progress(projectId: string, progress: MoveProgress): Promise<void> {
    await this.#options.db
      .update(repoMoves)
      .set({
        progress: sql`${repoMoves.progress} || ${JSON.stringify(progress)}::jsonb`,
        updatedAt: this.#now(),
      })
      .where(eq(repoMoves.projectId, projectId));
  }

  /** The repository the project is saved to here, as the move started from it. */
  async #local(row: MoveRow): Promise<{ link: Link; place: LocalPlace }> {
    const link = await linkOf(this.#options.db, row.projectId);
    if (
      !link ||
      link.provider !== "local" ||
      link.repoId !== row.fromRepoId ||
      link.localDir !== row.fromDir
    ) {
      // Switched already, by a run that died before it noted anything else: done.
      if (link?.provider === "github" && link.repoId === row.repoId && link.movedFrom !== null)
        throw new Interrupted();
      throw new MoveStopped("linkChanged", "the project is not saved to that repository any more");
    }
    return { link, place: { provider: "local", repoId: link.repoId, dir: link.localDir } };
  }

  #target(row: MoveRow): SwitchTarget & { readonly place: GitHubPlace } {
    if (row.installationId === null || row.repoId === null || row.branch === null)
      throw new MoveStopped("noTarget", "no repository on GitHub was chosen");
    return {
      projectId: row.projectId,
      fromRepoId: row.fromRepoId,
      fromDir: row.fromDir,
      installationId: row.installationId,
      repoId: row.repoId,
      ownerId: row.ownerId ?? 0,
      ownerLogin: row.ownerLogin ?? "",
      name: row.name ?? "",
      branch: row.branch,
      private: row.private ?? true,
      createdHere: row.createdHere ?? false,
      byUser: row.byUser,
      place: { provider: "github", installationId: row.installationId, repoId: row.repoId },
    };
  }

  /**
   * What GitHub has, checked against the history: only what this move pushes, or nothing. Resolves
   * to the hidden ref and the branch, where they are there.
   */
  #checkRemote(
    row: MoveRow,
    refs: RemoteRefs,
    history: History,
  ): { readonly moved: string | undefined; readonly branch: string | undefined } {
    const branchRef = `refs/heads/${row.branch}`;
    for (const ref of refs.refs.keys())
      if (ref !== MOVE_REF && ref !== branchRef)
        throw new MoveStopped("repoTouched", `GitHub has ${ref}, which the move did not push`);
    const branch = refs.refs.get(branchRef);
    if (branch !== undefined && !history.commits.has(branch))
      throw new MoveStopped("repoTouched", `${branchRef} is on a commit the project does not have`);
    const moved = refs.refs.get(MOVE_REF);
    if (moved !== undefined && !history.chain.includes(moved) && moved !== row.progress.pushedSha)
      throw new MoveStopped("repoTouched", `${MOVE_REF} is on a commit the move did not push`);
    return { moved, branch };
  }

  async #move(first: MoveRow): Promise<void> {
    const { local, github, log } = this.#options;
    let verifyFailed = 0;
    for (let round = 0; ; round += 1) {
      const row = await this.#still(first.projectId);
      // What a run that died left switching goes back to catching up: uploads wait only while
      // the switch itself goes on.
      await this.#setPhase(row.projectId, RUNNING, round === 0 ? "pushing" : "catchingUp");
      const { link, place } = await this.#local(row);
      // A switch that died left the repository here turning pushes away: not any more.
      await local.unmarkMoving(place).catch(() => {});
      if (link.state === "paused") throw new MoveWaits(`archivePaused:${link.pauseReason ?? ""}`);
      const target = this.#target(row);
      const session = github.open(target.place);
      const info = await session.info();
      if (info.archived) throw new MoveStopped("archived", "the repository on GitHub is archived");
      const remote = this.#options.remote(target.place, info);
      const tip = await local.branchOf(place);
      const objects = local.objectsOf(place);
      const history = await readHistory(objects, tip);
      const refs = await remote.refs();
      this.#checkRemote(row, refs, history);
      await this.#pushHistory(row, remote, refs, history, objects, undefined);
      if (round === 0) await this.#setPhase(row.projectId, ["pushing"], "uploading");
      await this.#upload(row, session, place, history, undefined);
      // Caught up, as far as can be told without the lock: the switch looks again under it.
      const now = await local.branchOf(place);
      if (now !== tip) {
        if (round + 1 >= ROUNDS_MOST) throw new MoveWaits("keepsChanging");
        continue;
      }
      const switched = await this.#switch(row, target, place, session, remote);
      if (switched === "switched") return;
      if (switched === "notThere") {
        verifyFailed += 1;
        if (verifyFailed >= 2)
          throw new MoveStopped("notThere", "GitHub does not have all that was pushed and put");
      }
      log.info({ project: row.projectId, why: switched, round }, "not switched yet");
      if (round + 1 >= ROUNDS_MOST) throw new MoveWaits(switched);
      // Uploads into the repository here, or an archive, finish in a moment; a push into it that
      // no archive looked at yet is looked at now (queued by the switch).
      if (switched === "uploading" || switched === "busy") await this.#wait(2000);
      else if (switched === "headMoved") await this.#wait(5000);
      if (
        ![
          "uploading",
          "busy",
          "tooMuchLeft",
          "headMoved",
          "objectsLeft",
          "notThere",
          "objectsMissing",
        ].includes(switched)
      )
        throw new MoveWaits(switched);
    }
  }

  /**
   * Pushes the history up to its head into the hidden ref, a part at a time, from where GitHub has
   * it: the hidden ref, or the branch, whichever is further on the first parents. With `most`, no
   * more than that many bytes (`TooMuchLeft`), as under the lock.
   */
  async #pushHistory(
    row: MoveRow,
    remote: GitRemote,
    refs: RemoteRefs,
    history: History,
    objects: ReturnType<LocalGitRepoHost["objectsOf"]>,
    most: number | undefined,
  ): Promise<void> {
    const head = history.head;
    if (head === undefined) return;
    const branch = refs.refs.get(`refs/heads/${row.branch}`);
    const moved = refs.refs.get(MOVE_REF);
    if (branch === head || moved === head) return;
    const at = (sha: string | undefined) => (sha === undefined ? -1 : history.chain.indexOf(sha));
    // From the furthest of the two on the first parents: what it reaches, GitHub has.
    let boundary: string | undefined;
    if (at(moved) >= 0 || at(branch) >= 0) boundary = at(moved) >= at(branch) ? moved : branch;
    // The hidden ref is the move's own: also where it is on a commit of a history here that was
    // written again since (`push --force` into the repository here), it goes on from there.
    let from = moved ?? ZERO_SHA;
    const chunkBytes = this.#options.chunkBytes ?? CHUNK_BYTES;
    for (let pushed = 0; ; pushed += 1) {
      // Under the lock, all that is left at once, and only where it is little.
      const chunk = await nextChunk(objects, history, boundary, most ?? chunkBytes);
      if (!chunk) return;
      if (most !== undefined && (chunk.to !== head || chunk.bytes > most)) throw new TooMuchLeft();
      await this.#still(row.projectId);
      let bytes = 0;
      await remote.push(
        [{ ref: MOVE_REF, from, to: chunk.to }],
        () => {
          bytes = 0;
          return writePack(
            chunk.shas,
            (sha) => objectOf(objects, sha),
            (n) => (bytes += n),
          );
        },
        refs.capabilities,
      );
      await this.#options.crashes?.afterChunk?.(pushed);
      await this.#progress(row.projectId, {
        pushedSha: chunk.to,
        gitBytes: (row.progress.gitBytes ?? 0) + bytes,
        refused: 0,
      });
      row = { ...row, progress: { ...row.progress, pushedSha: chunk.to } };
      from = chunk.to;
      boundary = chunk.to;
    }
  }

  /**
   * Puts every object of Git LFS the move takes into GitHub's storage, as far as it does not have
   * it: those the history's pointers name and those the platform noted for the repository here.
   * With `most`, no more than that many bytes (`TooMuchLeft`).
   */
  async #upload(
    row: MoveRow,
    session: RepoSession,
    place: LocalPlace,
    history: History,
    most: number | undefined,
  ): Promise<void> {
    const { db, local, log } = this.#options;
    const known = await db
      .select({ oid: lfsObjects.oid, size: lfsObjects.size })
      .from(lfsObjects)
      .where(and(eq(lfsObjects.provider, "local"), eq(lfsObjects.repoId, row.fromRepoId)));
    // What the project uses now (in-use.ts) has to go, all of it: one GitHub does not take stops
    // the move, never left behind. Any other GitHub does not take stays here, as only the history
    // names it.
    const inUse = await inUseOf(db, row.projectId, row.fromRepoId, history.atHead);
    const { lfs } = await planMove(
      history,
      known,
      (objects) => local.lfsSizes(place, objects),
      inUse,
    );
    const tooLarge = (objects: readonly LfsObject[], why: string) =>
      tooLargeStop(history, objects, why);
    const used = lfs.tooLarge.filter((object) => object.inUse);
    if (used.length > 0) throw tooLarge(used, "larger than GitHub takes");
    const upsert = async (
      objects: readonly LfsObject[],
      state: "waiting" | "missing" | "tooLarge",
    ) => {
      for (let at = 0; at < objects.length; at += 1000) {
        const part = objects.slice(at, at + 1000);
        if (part.length === 0) continue;
        await db
          .insert(repoMoveObjects)
          .values(part.map((object) => ({ projectId: row.projectId, ...object, state })))
          .onConflictDoUpdate({
            target: [repoMoveObjects.projectId, repoMoveObjects.oid],
            // An object that is there now goes; one that went missing waits no more.
            set: {
              state:
                state === "waiting"
                  ? sql`case when ${repoMoveObjects.state} = 'missing' then 'waiting' else ${repoMoveObjects.state} end`
                  : state === "missing"
                    ? sql`case when ${repoMoveObjects.state} = 'waiting' then 'missing' else ${repoMoveObjects.state} end`
                    : sql`${repoMoveObjects.state}`,
            },
          });
      }
    };
    await upsert(lfs.moving, "waiting");
    await upsert(lfs.missing, "missing");
    await upsert(lfs.tooLarge, "tooLarge");
    const waiting = await db
      .select({ oid: repoMoveObjects.oid, size: repoMoveObjects.size })
      .from(repoMoveObjects)
      .where(
        and(eq(repoMoveObjects.projectId, row.projectId), eq(repoMoveObjects.state, "waiting")),
      );
    if (most !== undefined && waiting.reduce((sum, object) => sum + object.size, 0) > most)
      throw new TooMuchLeft();
    const mark = async (
      oids: readonly string[],
      state: "done" | "missing" | "tooLarge" | "bad",
    ) => {
      if (oids.length === 0) return;
      await db
        .update(repoMoveObjects)
        .set({ state })
        .where(
          and(
            eq(repoMoveObjects.projectId, row.projectId),
            inArray(repoMoveObjects.oid, [...oids]),
          ),
        );
    };
    let put = 0;
    for (let at = 0; at < waiting.length; at += 100) {
      await this.#still(row.projectId);
      const batch = waiting.slice(at, at + 100);
      const have = await session.lfsHave(batch, "upload");
      const present: LfsObject[] = [];
      const absent: LfsObject[] = [];
      for (const [index, object] of batch.entries()) {
        const said = have[index];
        if (said?.kind === "present") present.push(object);
        else if (said?.kind === "absent") absent.push(object);
        else if (said?.kind === "refused") {
          if (said.code === 413 || said.code === 422) {
            if (inUse.has(object.oid))
              throw tooLarge([object], `GitHub said ${said.code} ${said.message}`);
            await mark([object.oid], "tooLarge");
          } else throw new MoveStopped("lfsRefused", `${said.code} ${said.message}`.slice(0, 200));
        }
      }
      if (present.length > 0) {
        const sizes = await session.lfsSizes(present);
        const done: string[] = [];
        for (const [index, object] of present.entries())
          if (sizes[index] === object.size) done.push(object.oid);
          else absent.push(object);
        await mark(done, "done");
      }
      // A few at a time; one that fails for good stops the others' turn, not what they put.
      const queue = [...absent];
      let failed: unknown;
      const worker = async () => {
        for (
          let object = queue.shift();
          object !== undefined && failed === undefined;
          object = queue.shift()
        ) {
          try {
            const outcome = await session.lfsPut(object, local.lfsStaged(place, object.oid), {
              timeoutMs: (this.#options.transferMs ?? transferMs)(object.size),
            });
            if (outcome === "present") {
              const [size] = await session.lfsSizes([object]);
              if (size !== object.size)
                throw new MoveStopped("lfsChanged", `GitHub has ${object.oid} in another size`);
            }
            await mark([object.oid], "done");
            put += 1;
            await this.#options.crashes?.afterObject?.(put);
          } catch (error) {
            if (error instanceof NotTheObject) {
              // The repository here has something else under the oid: aside, as the weekly check
              // does, and not moved.
              log.error(
                { project: row.projectId, oid: object.oid },
                "an object here is not itself",
              );
              await local.lfsPutAside(place, object.oid, this.#now()).catch(() => {});
              await mark([object.oid], "bad");
            } else if ((error as NodeJS.ErrnoException | undefined)?.code === "ENOENT") {
              await mark([object.oid], "missing");
            } else failed ??= error;
          }
        }
      };
      await Promise.all(Array.from({ length: PUTS_AT_ONCE }, () => worker()));
      if (failed !== undefined) throw failed;
    }
    const [done] = await db
      .select({ n: count(), bytes: sql<string>`coalesce(sum(${repoMoveObjects.size}), 0)` })
      .from(repoMoveObjects)
      .where(and(eq(repoMoveObjects.projectId, row.projectId), eq(repoMoveObjects.state, "done")));
    await this.#progress(row.projectId, {
      lfsDone: done?.n ?? 0,
      lfsDoneBytes: Number(done?.bytes ?? 0),
    });
  }

  /** Takes the lock of archives of a project, waiting for an archive that runs: undefined for not in time. */
  async #locked<T>(projectId: string, work: () => Promise<T>): Promise<{ value: T } | undefined> {
    const until = Date.now() + (this.#options.lockWaitMs ?? LOCK_WAIT_MS);
    for (;;) {
      const held = await withLock(this.#options.db, ARCHIVE_LOCK, projectId, work);
      if (held.held) return { value: held.value };
      if (Date.now() >= until) return undefined;
      await this.#wait(500);
    }
  }

  /**
   * The switch, see above: "switched", or why not now. Uploads of the project into the repository
   * here wait meanwhile (they are told busy, see lfs/), and the lock of archives is held from the
   * last look at the repository here to the end of the transaction.
   */
  async #switch(
    row: MoveRow,
    target: SwitchTarget & { readonly place: GitHubPlace },
    place: LocalPlace,
    session: RepoSession,
    remote: GitRemote,
  ): Promise<string> {
    const { db, local } = this.#options;
    if (
      !(await this.#setPhase(row.projectId, RUNNING, "switching", { reason: null, detail: null }))
    )
      throw new Interrupted();
    const back = async () => {
      await local.unmarkMoving(place).catch(() => {});
      await this.#setPhase(row.projectId, ["switching"], "catchingUp");
    };
    /** Still switching, as uploads go by (they wait for a switch only while it is this fresh). */
    const touch = () => this.#setPhase(row.projectId, ["switching"], "switching");
    // Those being put into the repository here now finish first (a rename there, quickly).
    const waitUntil = Date.now() + (this.#options.uploadsWaitMs ?? UPLOADS_WAIT_MS);
    for (;;) {
      const [pushing] = await db
        .select({ n: count() })
        .from(lfsUploads)
        .where(
          and(
            eq(lfsUploads.provider, "local"),
            eq(lfsUploads.repoId, row.fromRepoId),
            eq(lfsUploads.state, "pushing"),
          ),
        );
      if ((pushing?.n ?? 0) === 0) break;
      if (Date.now() >= waitUntil) {
        await back();
        return "uploading";
      }
      await this.#wait(500);
    }
    let outcome: string;
    try {
      const held = await this.#locked(row.projectId, async (): Promise<string> => {
        const { link } = await this.#local(row);
        // As the transaction will find it, looked at first so that nothing is pushed for nothing.
        if (link.state !== "ready") return "paused";
        if (link.pendingSha !== null) return "pending";
        if (link.mergeFrom !== null || link.dropping !== null) return "merging";
        const [merges] = await db
          .select({ n: count() })
          .from(repoMerges)
          .where(and(eq(repoMerges.projectId, row.projectId), eq(repoMerges.state, "ready")));
        if ((merges?.n ?? 0) > 0) return "merging";
        const [conflicts] = await db
          .select({ n: count() })
          .from(repoConflicts)
          .where(and(eq(repoConflicts.projectId, row.projectId), eq(repoConflicts.state, "open")));
        if ((conflicts?.n ?? 0) > 0) return "conflicts";
        const [project] = await db
          .select({ copyState: projects.copyState })
          .from(projects)
          .where(eq(projects.id, row.projectId));
        if (project?.copyState === "restoring") return "restoring";
        // From here on, nothing is pushed into the repository here: what it has is read last now.
        await local.markMoving(place);
        const tip = await local.branchOf(place);
        const expected = link.mergedSha ?? link.headSha ?? undefined;
        if (tip !== expected) {
          // A push into the repository here that no archive looked at yet: one looks now, and
          // merges it, and the next round takes it along.
          await this.#options.enqueueArchive(row.projectId, "check").catch(() => {});
          return "headMoved";
        }
        const objects = local.objectsOf(place);
        const history = await readHistory(objects, tip);
        const refs = await remote.refs();
        this.#checkRemote(row, refs, history);
        try {
          await this.#pushHistory(
            row,
            remote,
            refs,
            history,
            objects,
            this.#options.leftGitBytes ?? LEFT_GIT_BYTES,
          );
          await this.#upload(
            row,
            session,
            place,
            history,
            this.#options.leftLfsBytes ?? LEFT_LFS_BYTES,
          );
        } catch (error) {
          if (error instanceof TooMuchLeft) return "tooMuchLeft";
          throw error;
        }
        await touch();
        const branchRef = `refs/heads/${target.branch}`;
        if (tip !== undefined) {
          const after = await remote.refs();
          this.#checkRemote(row, after, history);
          const branch = after.refs.get(branchRef);
          if (branch !== tip) {
            // Only the branch of the project, from nothing or from a commit of its own before.
            if (branch !== undefined && !history.commits.has(branch))
              throw new MoveStopped("repoTouched", `${branchRef} moved`);
            await remote.push(
              [{ ref: branchRef, from: branch ?? ZERO_SHA, to: tip }],
              () => writePack([], (sha) => objectOf(objects, sha)),
              after.capabilities,
            );
            // A push that went through: what was refused before was not for good.
            await this.#progress(row.projectId, { refused: 0 });
          }
          await this.#options.crashes?.afterBranch?.();
        }
        // Everything there, as GitHub says now.
        const found = await remote.refs();
        this.#checkRemote(row, found, history);
        if (found.refs.get(branchRef) !== tip) return "notThere";
        if (tip !== undefined) {
          const info = await session.info();
          if (info.branch !== target.branch)
            throw new MoveStopped(
              "defaultBranch",
              `GitHub's default branch is ${info.branch}, not ${target.branch}, which the App cannot change`,
            );
        }
        const rows = await db
          .select({
            oid: repoMoveObjects.oid,
            size: repoMoveObjects.size,
            state: repoMoveObjects.state,
          })
          .from(repoMoveObjects)
          .where(eq(repoMoveObjects.projectId, row.projectId));
        if (rows.some((object) => object.state === "waiting")) return "objectsLeft";
        const done = rows.filter((object) => object.state === "done");
        const verified: LfsObject[] = [];
        const wrong: string[] = [];
        for (let at = 0; at < done.length; at += 100) {
          const batch = done.slice(at, at + 100);
          const sizes = await session.lfsSizes(batch);
          for (const [index, object] of batch.entries())
            if (sizes[index] === object.size) verified.push({ oid: object.oid, size: object.size });
            else wrong.push(object.oid);
          // Tens of thousands of them take a while: uploads keep waiting meanwhile.
          await touch();
        }
        await touch();
        // And what the repository here has is still what went, read once more.
        if ((await local.branchOf(place)) !== tip) return "headMoved";
        if (wrong.length > 0) {
          await db
            .update(repoMoveObjects)
            .set({ state: "waiting" })
            .where(
              and(
                eq(repoMoveObjects.projectId, row.projectId),
                inArray(repoMoveObjects.oid, wrong),
              ),
            );
          return "notThere";
        }
        try {
          await db.transaction(async (tx) => {
            await switchToGitHub(
              tx,
              target,
              { tip, objects: verified, atHead: history.atHead },
              this.#now(),
            );
            await this.#options.crashes?.inSwitch?.();
          });
        } catch (error) {
          if (error instanceof NotSwitched) {
            if (error.why === "tooLargeInUse") {
              const sizes = new Map(
                (
                  await db
                    .select({ oid: repoMoveObjects.oid, size: repoMoveObjects.size })
                    .from(repoMoveObjects)
                    .where(eq(repoMoveObjects.projectId, row.projectId))
                ).map((object) => [object.oid, object.size]),
              );
              throw tooLargeStop(
                history,
                error.oids.map((oid) => ({ oid, size: sizes.get(oid) ?? 0 })),
                "a large file the project uses now did not go",
              );
            }
            return error.why;
          }
          // What PostgreSQL said, however the driver wraps it.
          const said = (error as { cause?: unknown } | undefined)?.cause ?? error;
          const { code, constraint } = (said ?? {}) as { code?: unknown; constraint?: unknown };
          if (code === "23505") {
            if (constraint === "project_repos_provider_repo")
              throw new MoveStopped(
                "linkedElsewhere",
                "another project is saved to that repository",
              );
            this.#options.log.error(
              { project: row.projectId, constraint },
              "the switch to GitHub ran into a unique constraint",
            );
            throw new MoveStopped("switchFailed", `the switch failed on ${String(constraint)}`);
          }
          throw error;
        }
        return "switched";
      });
      outcome = held ? held.value : "busy";
    } catch (error) {
      await back();
      throw error;
    }
    if (outcome !== "switched") {
      await back();
      return outcome;
    }
    this.#options.log.info(
      { project: row.projectId, repo: target.repoId },
      "a project moved to GitHub",
    );
    // What came in while the switch went on goes to GitHub now.
    await this.#options.enqueueArchive(row.projectId, "auto").catch(() => {});
    await this.#options.crashes?.afterSwitch?.();
    return "switched";
  }

  /**
   * What is left once switched, again until it is done: the hidden ref on GitHub goes, and the
   * repository here says where the project went, and turns pushes away.
   */
  async #cleanUp(row: MoveRow): Promise<void> {
    const { db, local, github, log } = this.#options;
    try {
      const target = this.#target(row);
      const link = await linkOf(db, row.projectId);
      // The project is saved elsewhere by now: its place on GitHub is what the link says.
      const place: GitHubPlace =
        link?.provider === "github" && link.installationId !== null
          ? { provider: "github", installationId: link.installationId, repoId: link.repoId }
          : target.place;
      const session = github.open(place);
      const info = await session.info();
      const remote = this.#options.remote(place, info);
      const refs = await remote.refs();
      const moved = refs.refs.get(MOVE_REF);
      if (moved !== undefined)
        await remote.push(
          [{ ref: MOVE_REF, from: moved, to: ZERO_SHA }],
          undefined,
          refs.capabilities,
        );
      // Not into a copy people are taking away now, nor one they took away.
      const marked = await withLock(db, COPY_LOCK, row.fromDir, async () => {
        const [now] = await db
          .select({ removed: repoMoves.copyRemovedAt })
          .from(repoMoves)
          .where(eq(repoMoves.projectId, row.projectId));
        if (now?.removed != null) return;
        await local.markMoved(
          { dir: row.fromDir },
          {
            repoId: target.repoId,
            fullName: `${info.owner}/${info.name}`,
            url: info.url ?? `${this.#options.webUrl}/${info.owner}/${info.name}`,
          },
        );
      });
      if (!marked.held) throw new Error("the copy here is being taken away now");
      await db
        .update(repoMoves)
        .set({ cleanedAt: this.#now(), updatedAt: this.#now() })
        .where(and(eq(repoMoves.projectId, row.projectId), eq(repoMoves.phase, "done")));
    } catch (error) {
      // Tried again as the worker starts, and with every run of the move.
      log.warn(
        { project: row.projectId, err: describeError(error) },
        "a move is not tidied up yet",
      );
    }
  }
}

/** The moves that go on, or are not tidied up yet, for the worker to queue as it starts. */
export const movesToGoOn = async (
  db: Db,
): Promise<{ readonly projectId: string; readonly at: Date | null }[]> => {
  const rows = await db
    .select({
      projectId: repoMoves.projectId,
      phase: repoMoves.phase,
      at: repoMoves.nextAttemptAt,
      cleanedAt: repoMoves.cleanedAt,
    })
    .from(repoMoves)
    .where(inArray(repoMoves.phase, [...RUNNING, "done"]));
  return rows
    .filter((row) => row.phase !== "done" || row.cleanedAt === null)
    .map((row) => ({ projectId: row.projectId, at: row.phase === "waiting" ? row.at : null }));
};
