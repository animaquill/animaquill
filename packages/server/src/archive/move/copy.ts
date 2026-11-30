import { createHash } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { describeError, withLock, type Db, type Logger } from "../../database.ts";
import { GitHubUnavailable } from "../../github/client.ts";
import {
  lfsObjects,
  projectRepos,
  repoMoveObjects,
  repoMoves,
  type MoveFile,
} from "../../schema.ts";
import { ARCHIVE_LOCK, linkOf, type Link } from "../links.ts";
import type { LocalGitRepoHost } from "../local/host.ts";
import {
  RepoPaused,
  type GitHubPlace,
  type LfsObject,
  type RepoHost,
  type RepoSession,
} from "../repo-host.ts";
import { RepositoryRefused } from "../service.ts";
import { workingCopyHashes } from "./in-use.ts";
import { readHistory } from "./plan.ts";

/**
 * The repository of the server's own a project was moved to GitHub from (archive/move/), which
 * stays on the disk as it was until people take it away ("删掉…" in the properties): what it is,
 * what taking it away would lose, and taking it away.
 *
 * Nothing goes unless all of it is on GitHub, as found under the lock of archives just before:
 *
 * 1. its branch is where the project was switched at (`moved_from.sha`): a push into it since, as
 *    where the hook that turns pushes away could not be put there, made commits that only it has,
 *    unless GitHub's branch has them too (people pushed them there as well);
 * 2. GitHub's branch has that commit;
 * 3. GitHub's large file storage has every object the move put there, each as large as it is;
 * 4. and every large file the working copy names that this copy has.
 *
 * Anything of it that cannot be read keeps it ("copyUnreadable"): what cannot be listed cannot be
 * said to be on GitHub. Branches and tags besides its own (only a push of people's own makes them)
 * that GitHub does not have are said with the files (`refs`), as they go with it too.
 *
 * People take it away knowing what goes with it: the request names the list they saw (`confirm`,
 * see `confirmOf`), and where the server finds another one now, it says so and nothing goes
 * ("copyChanged"). Once it is renamed aside, its branches are read again: a push that came in
 * between the check and the rename puts it back ("changedNow").
 *
 * What GitHub does not have of what the copy has besides (files only the history names, which
 * GitHub did not take, or that went bad here) is said first (`files`), as it is lost with it: an
 * undo back to where the project used one of them could not get it any more.
 *
 * Taking it away is a rename into `repos/.removing/` first, then one transaction that notes it
 * (`repo_moves.copy_removed_at`) and forgets its objects of Git LFS (`lfs_objects (local, N)`, which
 * what the storage here has used counts), and only then the folder is taken away for good. A process
 * that dies in between leaves it in `.removing/`, which `finishRemovals` sorts out as the worker
 * starts: taken away where the platform noted it, put back where it did not.
 */

/** The space of the locks of copies of before a move, by their folder: taken away, or tidied up. */
export const COPY_LOCK = 0x61712d63; // "aq-c"

/** What keeps a copy from being taken away, see above. */
export interface CopyProblem {
  /**
   * "pushedHere" (1), "notOnGitHub" (2), "objectsMissing" (3), "inUseMissing" (4), "unreadable"
   * (the working copy does not read: 4 cannot be told), "githubUnusable" (`reason` the pause),
   * "copyUnreadable" (the copy itself, its large files or its branches, does not read: `reason`
   * what the disk said), "changedNow" (pushed into as it was being taken away: put back).
   */
  readonly code:
    | "copyUnreadable"
    | "changedNow"
    | "pushedHere"
    | "notOnGitHub"
    | "objectsMissing"
    | "inUseMissing"
    | "unreadable"
    | "githubUnusable";
  readonly files?: readonly MoveFile[];
  readonly reason?: string;
}

/**
 * A large file GitHub does not have, which the copy has ("tooLarge": GitHub did not take it;
 * "notMoved": any other), has gone bad ("bad", set aside in it), or never had ("missing").
 */
export interface CopyFile extends MoveFile {
  readonly state: "tooLarge" | "notMoved" | "bad" | "missing";
}

/** What a copy of before a move is, and whether it can go, as found just now. */
export interface CopyCheck {
  readonly dir: string;
  /** Its whole path on the server, as `git` there takes it (as the clone command has it). */
  readonly path: string;
  /** How large its folder is. */
  readonly bytes: number;
  /** When it was found so, milliseconds since 1970. */
  readonly checkedAt: number;
  /** Empty where it can go. */
  readonly problems: readonly CopyProblem[];
  /** See `CopyFile`: at most `FILES_MOST`, the largest first; all of them counted. */
  readonly files: readonly CopyFile[];
  readonly filesCount: number;
  readonly filesBytes: number;
  /** Branches and tags besides its own that GitHub does not have: they go with it too. */
  readonly refs: readonly { readonly name: string; readonly sha: string }[];
  /** What the list of what goes with it comes to, for taking it away knowing it: `confirmOf`. */
  readonly confirm: string;
  /** Where the project is now. */
  readonly target: { readonly fullName: string; readonly url: string };
}

/**
 * A digest of what goes with a copy that GitHub does not have, all of it (not only the files
 * listed): the files, each by its oid, size and why, and the branches and tags. What people saw
 * has to be what is found as it goes.
 */
export const confirmOf = (
  files: readonly CopyFile[],
  refs: readonly { readonly name: string; readonly sha: string }[],
): string =>
  createHash("sha256")
    .update(
      JSON.stringify({
        files: files.map((file) => [file.oid, file.size, file.state]),
        refs: refs.map((ref) => [ref.name, ref.sha]),
      }),
    )
    .digest("hex");

export interface CopyRemoved {
  readonly bytes: number;
  readonly removedAt: number;
}

/** The branch of a repository of the server's own, which the project is. */
const MAIN_REF = "refs/heads/main";

/** What a check found besides what it says: every branch and tag as it was read. */
interface Found {
  readonly check: CopyCheck;
  readonly refs: ReadonlyMap<string, string> | undefined;
  /** Every file it found, as `confirm` goes by. */
  readonly files: readonly CopyFile[];
}

/** Files a check names at most. */
const FILES_MOST = 200;
/** How long taking a copy away waits for an archive that runs. */
const LOCK_WAIT_MS = 15_000;

/** Where a test makes taking a copy away stop as a process that dies would. */
export interface CopyCrashes {
  /** Renamed into `.removing/`, nothing noted yet. */
  afterAside?: () => void | Promise<void>;
  /** Noted, before the folder goes for good. */
  afterNoted?: () => void | Promise<void>;
}

export interface MovedCopiesOptions {
  readonly db: Db;
  readonly local: LocalGitRepoHost | undefined;
  readonly github: RepoHost<GitHubPlace> | undefined;
  readonly webUrl?: string;
  readonly log?: Logger | undefined;
  readonly now?: () => Date;
  readonly lockWaitMs?: number;
  readonly wait?: (ms: number) => Promise<void>;
  readonly crashes?: CopyCrashes;
}

type MoveRow = typeof repoMoves.$inferSelect;

/** How large GitHub has each object, a hundred at a time, each oid once. */
const sizesOn = async (
  session: RepoSession,
  objects: readonly LfsObject[],
): Promise<Map<string, number | undefined>> => {
  const unique = [...new Map(objects.map((object) => [object.oid, object])).values()];
  const found = new Map<string, number | undefined>();
  for (let at = 0; at < unique.length; at += 100) {
    const batch = unique.slice(at, at + 100);
    const sizes = await session.lfsSizes(batch);
    for (const [index, object] of batch.entries()) found.set(object.oid, sizes[index]);
  }
  return found;
};

export class MovedCopies {
  readonly #options: MovedCopiesOptions;
  readonly #now: () => Date;

  constructor(options: MovedCopiesOptions) {
    this.#options = options;
    this.#now = options.now ?? (() => new Date());
  }

  /** The move of a project that is done, and its link, as long as the copy is the one it left. */
  async #moved(projectId: string): Promise<{
    row: MoveRow;
    link: Link & { movedFrom: NonNullable<Link["movedFrom"]>; installationId: number };
  }> {
    const { db } = this.#options;
    const [row] = await db.select().from(repoMoves).where(eq(repoMoves.projectId, projectId));
    if (!row || row.phase !== "done") throw new RepositoryRefused("notMoved", 409);
    if (row.copyRemovedAt !== null) throw new RepositoryRefused("removed", 409);
    const link = await linkOf(db, projectId);
    // Saved to another repository since: what the copy is to the project nobody can tell.
    if (
      !link ||
      link.provider !== "github" ||
      link.installationId === null ||
      link.movedFrom === null ||
      link.movedFrom.dir !== row.fromDir ||
      link.movedFrom.repoId !== row.fromRepoId
    )
      throw new RepositoryRefused("linkChanged", 409);
    return {
      row,
      link: link as Link & {
        movedFrom: NonNullable<Link["movedFrom"]>;
        installationId: number;
      },
    };
  }

  /** What the copy of before the move of a project is, and whether it can go, see above. */
  async check(projectId: string): Promise<CopyCheck> {
    const first = await this.#moved(projectId);
    // What a request before left set aside is sorted out first, where nothing takes it away now.
    if (this.#options.local)
      await withLock(this.#options.db, COPY_LOCK, first.row.fromDir, () =>
        settleSetAside(this.#options.db, this.#options.local!, first.row.fromDir),
      );
    const { row, link } = await this.#moved(projectId);
    return (await this.#asking(() => this.#check(row, link))).check;
  }

  /** What GitHub or the disk could not say now is "unavailable". */
  async #asking<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof GitHubUnavailable) throw new RepositoryRefused("unavailable", 503);
      throw error;
    }
  }

  async #check(
    row: MoveRow,
    link: Link & { movedFrom: NonNullable<Link["movedFrom"]>; installationId: number },
  ): Promise<Found> {
    const { db, local, github } = this.#options;
    if (!local || !github) throw new RepositoryRefused("unavailable", 503);
    const web = this.#options.webUrl ?? "https://github.com";
    const target = {
      fullName: `${link.ownerLogin}/${link.name}`,
      url: `${web}/${link.ownerLogin}/${link.name}`,
    };
    const place = { dir: row.fromDir };
    const checkedAt = this.#now().getTime();
    const found = (
      bytes: number,
      problems: readonly CopyProblem[],
      files: readonly CopyFile[] = [],
      listed: readonly CopyFile[] = [],
      refs: readonly { readonly name: string; readonly sha: string }[] = [],
      seen: ReadonlyMap<string, string> | undefined = undefined,
    ): Found => ({
      check: {
        dir: row.fromDir,
        path: local.pathOf(place),
        bytes,
        checkedAt,
        problems,
        files: listed,
        filesCount: files.length,
        filesBytes: files.reduce((sum, file) => sum + file.size, 0),
        refs,
        confirm: confirmOf(files, refs),
        target,
      },
      refs: seen,
      files,
    });
    if (!(await local.exists(place))) return found(0, []);
    const { bytes } = await local.summaryOf(place);
    const problems: CopyProblem[] = [];
    /** What of the copy itself does not read: it keeps it, with what the disk said. */
    const unreadable = (error: unknown) => {
      if (error instanceof GitHubUnavailable) throw error;
      this.#options.log?.warn(
        { dir: row.fromDir, err: describeError(error) },
        "a copy of before a move does not read",
      );
      if (!problems.some((problem) => problem.code === "copyUnreadable"))
        problems.push({
          code: "copyUnreadable",
          reason: String((error as { code?: unknown } | undefined)?.code ?? "failed"),
        });
      return undefined;
    };
    const tip = await local.branchOf(place);
    const seen = await local.refsOf(place).catch(unreadable);
    const switchedAt = link.movedFrom.sha;
    const session = github.open({
      provider: "github",
      installationId: link.installationId,
      repoId: link.repoId,
    });
    const fileOf = (object: LfsObject): MoveFile => ({ oid: object.oid, size: object.size });
    try {
      const branch = await session.tip(link.branch);
      /** Whether GitHub's branch has this commit: it is there, or it goes on from it. */
      const hasCommit = async (sha: string) => {
        const how = branch === undefined ? undefined : await session.compare(sha, branch);
        return how?.status === "ahead" || how?.status === "identical";
      };
      // 1. The branch here is where the project was switched at (as far as that was noted), or,
      // where something was pushed here since, GitHub has that too (it was pushed there as well).
      const pushedHere =
        switchedAt !== undefined &&
        (tip ?? null) !== switchedAt &&
        (tip === undefined || !(await hasCommit(tip)));
      if (pushedHere) problems.push({ code: "pushedHere" });
      // 2. GitHub's branch has the commit switched at, or, where that was not noted, what the
      // branch here has, which is the same unless something was pushed here since.
      const shown = switchedAt === undefined ? tip : (switchedAt ?? undefined);
      if (shown !== undefined && !(await hasCommit(shown))) problems.push({ code: "notOnGitHub" });
      // Branches and tags besides its own that GitHub does not have: they go with it.
      const refs: { name: string; sha: string }[] = [];
      for (const [name, sha] of seen ?? new Map<string, string>())
        if (name !== MAIN_REF && !(await hasCommit(sha))) refs.push({ name, sha });
      // 3. Every object the move put there.
      const moved = await db
        .select({
          oid: repoMoveObjects.oid,
          size: repoMoveObjects.size,
          state: repoMoveObjects.state,
        })
        .from(repoMoveObjects)
        .where(eq(repoMoveObjects.projectId, row.projectId));
      const done = moved.filter((object) => object.state === "done");
      const onGitHub = await sizesOn(session, done);
      const there = new Set(
        done.filter((object) => onGitHub.get(object.oid) === object.size).map((each) => each.oid),
      );
      const gone = done.filter((object) => !there.has(object.oid));
      if (gone.length > 0)
        problems.push({ code: "objectsMissing", files: gone.slice(0, FILES_MOST).map(fileOf) });
      // What the copy has that GitHub does not: all of it, or the copy stays.
      const here = (await local.lfsObjectsHere(place).catch(unreadable)) ?? [];
      const rest = here.filter((object) => !there.has(object.oid));
      const restOn = await sizesOn(session, rest);
      const only = rest.filter((object) => restOn.get(object.oid) !== object.size);
      const onlyHere = new Set(only.map((object) => object.oid));
      // 4. What the working copy names that only the copy has.
      let names: Set<string> | undefined;
      try {
        names = await workingCopyHashes(db, row.projectId);
      } catch {
        problems.push({ code: "unreadable" });
      }
      if (names) {
        const used = only.filter((object) => names.has(object.oid));
        if (used.length > 0)
          problems.push({ code: "inUseMissing", files: used.slice(0, FILES_MOST).map(fileOf) });
      }
      const stateOf = new Map(moved.map((object) => [object.oid, object.state]));
      const files: CopyFile[] = [
        ...only.map((object) => ({
          ...fileOf(object),
          state:
            stateOf.get(object.oid) === "tooLarge" ? ("tooLarge" as const) : ("notMoved" as const),
        })),
        ...moved
          .filter(
            (object) =>
              (object.state === "bad" || object.state === "missing") && !onlyHere.has(object.oid),
          )
          .map((object) => ({ ...fileOf(object), state: object.state as "bad" | "missing" })),
      ].toSorted((a, b) => b.size - a.size || a.oid.localeCompare(b.oid));
      const listed = files.slice(0, FILES_MOST);
      const paths = await this.#paths(row, place, tip, [
        ...listed,
        ...problems.flatMap((problem) => problem.files ?? []),
      ]);
      const withPath = <T extends MoveFile>(file: T): T => {
        const path = paths.get(file.oid);
        return path === undefined ? file : { ...file, path };
      };
      return found(
        bytes,
        problems.map((problem) =>
          problem.files ? { ...problem, files: problem.files.map(withPath) } : problem,
        ),
        files,
        listed.map(withPath),
        refs,
        seen,
      );
    } catch (error) {
      if (error instanceof RepoPaused)
        return found(bytes, [...problems, { code: "githubUnusable", reason: error.reason }]);
      throw error;
    }
  }

  /**
   * The path of each of these files in the history, where it has one: as the move counted it
   * first, then from the history of the copy, read only where that left any without.
   */
  async #paths(
    row: MoveRow,
    place: { readonly dir: string },
    tip: string | undefined,
    files: readonly MoveFile[],
  ): Promise<Map<string, string>> {
    const paths = new Map<string, string>();
    if (files.length === 0) return paths;
    for (const file of [
      ...(row.plan?.lfs.tooLargeHistory ?? []),
      ...(row.plan?.lfs.tooLargeInUse ?? []),
    ])
      if (file.path !== undefined) paths.set(file.oid, file.path);
    if (files.some((file) => !paths.has(file.oid)) && this.#options.local) {
      try {
        const history = await readHistory(this.#options.local.objectsOf(place), tip);
        for (const [oid, pointer] of history.pointers)
          if (!paths.has(oid)) paths.set(oid, pointer.path);
      } catch {
        // A history that does not read: the files without their names.
      }
    }
    return paths;
  }

  /** Takes the lock of archives of a project, waiting for an archive that runs: busy where none. */
  async #locked<T>(projectId: string, dir: string, work: () => Promise<T>): Promise<T> {
    const { db } = this.#options;
    const wait = this.#options.wait ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    const until = Date.now() + (this.#options.lockWaitMs ?? LOCK_WAIT_MS);
    for (;;) {
      const held = await withLock(db, ARCHIVE_LOCK, projectId, async () => {
        const copy = await withLock(db, COPY_LOCK, dir, work);
        if (!copy.held) throw new RepositoryRefused("busy", 429, "busy", { retryAfter: 5 });
        return copy.value;
      });
      if (held.held) return held.value;
      if (Date.now() >= until) throw new RepositoryRefused("busy", 429, "busy", { retryAfter: 5 });
      await wait(500);
    }
  }

  /**
   * Takes the copy of before the move of a project away, once found as it has to be under the lock
   * of archives, see above, and as people saw it (`confirm`, see `CopyCheck.confirm`): "copyKept"
   * (409, with `problems`, `files` and `refs`) where anything keeps it, "copyChanged" (409, the
   * same) where what goes with it is not what people saw.
   */
  async remove(projectId: string, confirm: string): Promise<CopyRemoved> {
    const { db, local, log } = this.#options;
    if (!local) throw new RepositoryRefused("unavailable", 503);
    const first = await this.#moved(projectId);
    const place = { dir: first.row.fromDir };
    return this.#locked(projectId, place.dir, async () => {
      // What a request before left set aside: gone where it was noted, else back, and looked at.
      await settleSetAside(db, local, place.dir);
      // As it is now, under the lock: nothing archives, merges or takes the copy along meanwhile.
      const { row, link } = await this.#moved(projectId);
      if (row.fromDir !== place.dir) throw new RepositoryRefused("linkChanged", 409);
      const { check, refs } = await this.#asking(() => this.#check(row, link));
      const refusal = (code: string, problems = check.problems) =>
        new RepositoryRefused(code, 409, code, {
          problems,
          files: check.files,
          filesCount: check.filesCount,
          filesBytes: check.filesBytes,
          refs: check.refs,
          confirm: check.confirm,
        });
      if (check.problems.length > 0) throw refusal("copyKept");
      if (check.confirm !== confirm) throw refusal("copyChanged");
      const aside = await this.#asking(() => local.setAsideToRemove(place)).catch(
        (error: unknown) => {
          if (error instanceof RepositoryRefused) throw error;
          log?.error({ project: projectId, err: describeError(error) }, "a copy was not set aside");
          throw new RepositoryRefused("unavailable", 503);
        },
      );
      const now = this.#now();
      try {
        await this.#options.crashes?.afterAside?.();
        // A push that came in between the check and the rename: not taken away with it.
        if (aside) {
          const after = await local.refsOfSetAside(place);
          const before = refs ?? new Map<string, string>();
          if (
            after.size !== before.size ||
            [...after].some(([name, sha]) => before.get(name) !== sha)
          )
            throw refusal("copyKept", [{ code: "changedNow" }]);
        }
        await db.transaction(async (tx) => {
          const [moving] = await tx
            .select()
            .from(repoMoves)
            .where(eq(repoMoves.projectId, projectId))
            .for("update");
          const [linked] = await tx
            .select({ movedFrom: projectRepos.movedFrom })
            .from(projectRepos)
            .where(eq(projectRepos.projectId, projectId))
            .for("update");
          if (
            moving?.phase !== "done" ||
            moving.copyRemovedAt !== null ||
            moving.fromDir !== place.dir ||
            linked?.movedFrom?.dir !== place.dir
          )
            throw new RepositoryRefused("linkChanged", 409);
          // A repository here that a project is saved to keeps its objects, whatever else says.
          const [saved] = await tx
            .select({ id: projectRepos.projectId })
            .from(projectRepos)
            .where(
              and(
                eq(projectRepos.provider, "local"),
                inArray(projectRepos.repoId, [moving.fromRepoId]),
              ),
            );
          if (saved) throw new RepositoryRefused("linkChanged", 409);
          await tx
            .delete(lfsObjects)
            .where(and(eq(lfsObjects.provider, "local"), eq(lfsObjects.repoId, moving.fromRepoId)));
          await tx
            .update(repoMoves)
            .set({ copyRemovedAt: now, updatedAt: now })
            .where(eq(repoMoves.projectId, projectId));
        });
      } catch (error) {
        // Not noted: it is where it was again (or, where that fails, the next request puts it back).
        if (aside)
          await local.putBackRemoved(place).catch((back: unknown) => {
            log?.error(
              { dir: place.dir, err: describeError(back) },
              "a copy set aside is not back yet",
            );
          });
        throw error;
      }
      log?.info(
        { project: projectId, dir: place.dir, bytes: check.bytes },
        "a copy of before a move is taken away",
      );
      if (aside) {
        await this.#options.crashes?.afterNoted?.();
        await local.removeSetAside(place).catch((error: unknown) => {
          // The worker takes it away as it starts.
          log?.warn({ dir: place.dir, err: describeError(error) }, "a copy is not taken away yet");
        });
      }
      return { bytes: check.bytes, removedAt: now.getTime() };
    });
  }
}

/**
 * What is set aside in `repos/.removing/` for a folder, as taking it away left it: taken away for
 * good where it has the mark of that, or the platform noted it and no project is saved there; else
 * put back where it was. Rejects where it is to go back and cannot (it stays set aside, whole). For
 * the caller to do with the folder's `COPY_LOCK` held.
 */
export const settleSetAside = async (
  db: Db,
  local: LocalGitRepoHost,
  dir: string,
): Promise<"none" | "removed" | "back"> => {
  const place = { dir };
  const state = await local.setAsideState(place);
  if (state === "none") return "none";
  let noted = state === "marked";
  if (!noted) {
    const rows = await db
      .select({ project: repoMoves.projectId })
      .from(repoMoves)
      .where(and(eq(repoMoves.fromDir, dir), sql`${repoMoves.copyRemovedAt} is not null`));
    const [saved] = await db
      .select({ id: projectRepos.projectId })
      .from(projectRepos)
      .where(and(eq(projectRepos.provider, "local"), eq(projectRepos.localDir, dir)));
    noted = rows.length > 0 && !saved;
  }
  if (noted) {
    await local.removeSetAside(place);
    return "removed";
  }
  if (!(await local.putBackRemoved(place)))
    throw new RepositoryRefused("unavailable", 503, `${dir} is set aside and cannot go back`);
  return "back";
};

/**
 * What a process that died while taking copies away left in `repos/.removing/`, sorted out as the
 * worker starts, see `settleSetAside`. One that is being taken away now (its lock is held) is
 * passed by.
 */
export const finishRemovals = async (
  db: Db,
  local: LocalGitRepoHost,
  log: Logger,
): Promise<{ readonly removed: number; readonly back: number }> => {
  let removed = 0;
  let back = 0;
  for (const { dir } of await local.setAsideToRemoveList()) {
    const done = await withLock(db, COPY_LOCK, dir, async () => {
      const outcome = await settleSetAside(db, local, dir).catch((error: unknown) => {
        log.error({ dir, err: describeError(error) }, "a copy set aside does not go back");
        return "none" as const;
      });
      if (outcome === "removed") removed += 1;
      if (outcome === "back") back += 1;
    });
    if (!done.held) log.info({ dir }, "a copy is being taken away now");
  }
  if (removed + back > 0) log.info({ removed, back }, "copies left half taken away sorted out");
  return { removed, back };
};
