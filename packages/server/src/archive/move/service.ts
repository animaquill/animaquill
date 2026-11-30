import { and, count, desc, eq, inArray, sql } from "drizzle-orm";
import type { SignedIn } from "../../auth/accounts.ts";
import { describeError, type Db, type Executor, type Logger } from "../../database.ts";
import { GitHubUnavailable } from "../../github/client.ts";
import { changeLfs } from "../../me/lfs.ts";
import {
  MOVING_PHASES,
  archives,
  lfsObjects,
  projectRepos,
  projects,
  repoConflicts,
  repoMerges,
  repoMoveObjects,
  repoMoves,
  userPrefs,
  type MoveFile,
  type MovePhase,
  type MovePlan,
} from "../../schema.ts";
import { linkOf, type Link } from "../links.ts";
import type { LocalGitRepoHost } from "../local/host.ts";
import { RepoPaused, type GitHubPlace, type RepoHost } from "../repo-host.ts";
import type { RepositoryChoice, RepositoryService } from "../service.ts";
import { RepositoryRefused } from "../service.ts";
import { MovedCopies, type CopyCheck, type CopyCrashes, type CopyRemoved } from "./copy.ts";
import { inUseOf } from "./in-use.ts";
import { planMove, readHistory } from "./plan.ts";

/**
 * Moving a project's repository of the server's own to GitHub, as people ask for it (the routes
 * are in routes.ts here, the work is the worker's, mover.ts): counting what it takes (`plan`),
 * starting it into a repository on GitHub (a new private one, or one of theirs without a commit),
 * pausing, going on, cancelling (only until the project is switched), and how it goes (`status`).
 */

/** How a move goes, for the editor. */
export interface MoveStatus {
  /** "none": never asked for. */
  readonly phase: MovePhase | "none";
  readonly reason?: string;
  readonly detail?: string;
  /** What it takes, as last counted, and whether the branch moved since (`stale`). */
  readonly plan?: MovePlan & { readonly stale: boolean };
  readonly progress?: {
    readonly pushed: boolean;
    readonly gitBytes: number;
    readonly lfs: {
      readonly count: number;
      readonly bytes: number;
      readonly done: number;
      readonly doneBytes: number;
      readonly missing: number;
      readonly bad: number;
    };
  };
  readonly percent?: number;
  /** The repository on GitHub it goes to, and whether the move made it, or people had it. */
  readonly target?: {
    readonly fullName: string;
    readonly url: string;
    readonly createdHere?: boolean;
  };
  readonly retryAt?: number;
  /** For a stop over large files the project uses ("tooLarge"): which. */
  readonly files?: readonly MoveFile[];
  /**
   * Once done, the repository here as it was, which stays until people take it away: how large it
   * is on the disk.
   */
  readonly copy?: { readonly bytes: number };
}

export interface MoveServiceOptions {
  readonly db: Db;
  readonly local: LocalGitRepoHost | undefined;
  /** The App's side of GitHub: without it nothing moves. */
  readonly host: RepoHost<GitHubPlace> | undefined;
  readonly repositories: RepositoryService;
  readonly log?: Logger | undefined;
  /** Queues the move of a project for the worker. */
  readonly enqueue?: ((projectId: string) => Promise<void>) | undefined;
  /** github.com, or a GitHub of a company. */
  readonly webUrl?: string;
  readonly now?: () => Date;
  /** For tests: where taking a copy away stops as a process that dies would. */
  readonly copyCrashes?: CopyCrashes;
  readonly copyLockWaitMs?: number;
}

/** A blocker of a move as the overview finds it cheaply: archiving paused, merges waiting. */
export interface MovableBlocker {
  readonly code: "archivePaused" | "merging";
  readonly paths?: readonly string[];
}

/**
 * What a person's projects saved to repositories here come to, for moving many of them at once
 * (`GET /api/repository-moves`): those that could go (`here`, the most recently changed first,
 * with how many archives and large files each has, and what keeps one back that is known without
 * counting), those on their way or stopped (`moves`), and the copies of before a move that are
 * still on the disk (`copies`), which an export of the server takes along.
 */
export interface MovesOverview {
  readonly here: readonly {
    readonly id: string;
    readonly name: string;
    readonly archives: number;
    readonly lfs: { readonly count: number; readonly bytes: number };
    readonly blockers: readonly MovableBlocker[];
  }[];
  readonly moves: readonly {
    readonly id: string;
    readonly name: string;
    readonly phase: MovePhase;
    readonly percent?: number;
    readonly reason?: string;
    readonly target?: string;
    /**
     * Waits its turn in the queue (one moves at a time): how many go before it, the one in hand
     * included. Missing for the one in hand, and for one that waits for anything else.
     */
    readonly queued?: number;
  }[];
  readonly copies: { readonly count: number; readonly bytes: number };
}

/** The phases of a move that goes by itself, in hand or waiting its turn in the queue. */
const IN_TURN: readonly MovePhase[] = ["pushing", "uploading", "catchingUp", "switching"];

/** The phases in which people may still cancel. */
const CANCELLABLE: readonly MovePhase[] = [
  "planning",
  "planned",
  "pushing",
  "uploading",
  "catchingUp",
  "waiting",
  "paused",
  "stopped",
];

/** How far a move got, about: the history a fifth, the large files the rest, by bytes. */
const percentOf = (row: typeof repoMoves.$inferSelect, done: number): number | undefined => {
  const plan = row.plan;
  if (!plan) return undefined;
  if (row.phase === "done") return 100;
  const pushed = row.progress.pushedSha !== undefined && row.progress.pushedSha === plan.head;
  const total = plan.lfs.bytes;
  const git = pushed ? 1 : row.progress.pushedSha === undefined ? 0 : 0.5;
  const share = total > 0 ? 0.2 * git + 0.8 * Math.min(1, done / total) : git;
  return Math.min(99, Math.floor(share * 100));
};

/** What the status of a repository says of its move (`RepositoryStatus.move`): only while it goes. */
export const moveSummaryOf = async (
  db: Executor,
  projectId: string,
): Promise<{ move?: { phase: MovePhase; percent?: number; reason?: string } }> => {
  const [row] = await db.select().from(repoMoves).where(eq(repoMoves.projectId, projectId));
  if (!row || !MOVING_PHASES.includes(row.phase)) return {};
  const [done] = await db
    .select({ bytes: sql<string>`coalesce(sum(${repoMoveObjects.size}), 0)` })
    .from(repoMoveObjects)
    .where(and(eq(repoMoveObjects.projectId, projectId), eq(repoMoveObjects.state, "done")));
  const percent = percentOf(row, Number(done?.bytes ?? 0));
  return {
    move: {
      phase: row.phase,
      ...(percent !== undefined && { percent }),
      ...(row.reason !== null && { reason: row.reason }),
    },
  };
};

export class MoveService {
  readonly #options: MoveServiceOptions;
  readonly #now: () => Date;

  readonly #copies: MovedCopies;

  constructor(options: MoveServiceOptions) {
    this.#options = options;
    this.#now = options.now ?? (() => new Date());
    this.#copies = new MovedCopies({
      db: options.db,
      local: options.local,
      github: options.host,
      ...(options.webUrl !== undefined && { webUrl: options.webUrl }),
      log: options.log,
      now: this.#now,
      ...(options.copyCrashes && { crashes: options.copyCrashes }),
      ...(options.copyLockWaitMs !== undefined && { lockWaitMs: options.copyLockWaitMs }),
    });
  }

  /** What the copy of before the move of a project is, and whether it can go now (copy.ts). */
  async copy(_user: SignedIn, projectId: string): Promise<CopyCheck> {
    return this.#copies.check(projectId);
  }

  /** Takes the copy of before the move of a project away, once all of it is found on GitHub. */
  async removeCopy(_user: SignedIn, projectId: string, confirm: string): Promise<CopyRemoved> {
    return this.#copies.remove(projectId, confirm);
  }

  /** See `MovesOverview`: of the projects the person may manage. */
  async overview(user: SignedIn): Promise<MovesOverview> {
    const { db, repositories, local } = this.#options;
    const access = repositories.access;
    const rows = await db
      .select({
        id: projects.id,
        ownerId: projects.ownerId,
        name: projects.name,
        provider: projectRepos.provider,
        repoId: projectRepos.repoId,
        state: projectRepos.state,
        pauseReason: projectRepos.pauseReason,
        mergeFrom: projectRepos.mergeFrom,
        dropping: projectRepos.dropping,
        movedFrom: projectRepos.movedFrom,
        phase: repoMoves.phase,
        fromDir: repoMoves.fromDir,
        copyRemovedAt: repoMoves.copyRemovedAt,
      })
      .from(projects)
      .innerJoin(projectRepos, eq(projectRepos.projectId, projects.id))
      .leftJoin(repoMoves, eq(repoMoves.projectId, projects.id))
      .where(access.visible(user.userId))
      .orderBy(desc(projects.updatedAt));
    const mine: typeof rows = [];
    for (const row of rows) {
      const relevant =
        row.provider === "local" ||
        row.phase === "done" ||
        (row.phase !== null && MOVING_PHASES.includes(row.phase));
      if (
        relevant &&
        (await access.may(db, user.userId, { id: row.id, ownerId: row.ownerId }, "manage"))
      )
        mine.push(row);
    }
    const here: MovesOverview["here"][number][] = [];
    const moves: MovesOverview["moves"][number][] = [];
    let copies = 0;
    let copyBytes = 0;
    for (const row of mine) {
      if (row.phase !== null && MOVING_PHASES.includes(row.phase)) {
        const { move } = await moveSummaryOf(db, row.id);
        const [target] = await db
          .select({
            owner: repoMoves.ownerLogin,
            name: repoMoves.name,
            progress: repoMoves.progress,
            updatedAt: repoMoves.updatedAt,
          })
          .from(repoMoves)
          .where(eq(repoMoves.projectId, row.id));
        // Not in hand, and not waiting for anything but its turn: queued behind those before it.
        let queued: number | undefined;
        if (target && IN_TURN.includes(row.phase) && target.progress.runningAt === undefined) {
          const [ahead] = await db
            .select({ n: count() })
            .from(repoMoves)
            .where(
              and(
                inArray(repoMoves.phase, [...IN_TURN]),
                sql`(${repoMoves.progress} ? 'runningAt' or ${repoMoves.updatedAt} < ${target.updatedAt})`,
              ),
            );
          queued = ahead?.n ?? 0;
        }
        moves.push({
          id: row.id,
          name: row.name,
          phase: row.phase,
          ...(move?.percent !== undefined && { percent: move.percent }),
          ...(move?.reason !== undefined && { reason: move.reason }),
          ...(target?.owner && target.name && { target: `${target.owner}/${target.name}` }),
          ...(queued !== undefined && { queued }),
        });
        continue;
      }
      if (row.provider === "github") {
        // Moved: the copy of before, while it is there.
        if (
          row.phase === "done" &&
          row.copyRemovedAt === null &&
          row.fromDir !== null &&
          row.movedFrom?.dir === row.fromDir &&
          local
        ) {
          const bytes = await local
            .summaryOf({ dir: row.fromDir })
            .then((summary) => summary.bytes)
            .catch(() => 0);
          if (bytes > 0) {
            copies += 1;
            copyBytes += bytes;
          }
        }
        continue;
      }
      const [archived] = await db
        .select({ n: count() })
        .from(archives)
        .where(
          and(
            eq(archives.projectId, row.id),
            eq(archives.provider, "local"),
            eq(archives.repoId, row.repoId),
          ),
        );
      const [lfs] = await db
        .select({ n: count(), bytes: sql<string>`coalesce(sum(${lfsObjects.size}), 0)` })
        .from(lfsObjects)
        .where(and(eq(lfsObjects.provider, "local"), eq(lfsObjects.repoId, row.repoId)));
      const blockers: MovableBlocker[] = [];
      if (row.state === "paused")
        blockers.push({
          code: "archivePaused",
          ...(row.pauseReason && { paths: [row.pauseReason] }),
        });
      const [merges] = await db
        .select({ n: count() })
        .from(repoMerges)
        .where(and(eq(repoMerges.projectId, row.id), eq(repoMerges.state, "ready")));
      const [conflicts] = await db
        .select({ n: count() })
        .from(repoConflicts)
        .where(and(eq(repoConflicts.projectId, row.id), eq(repoConflicts.state, "open")));
      if (
        (merges?.n ?? 0) > 0 ||
        (conflicts?.n ?? 0) > 0 ||
        row.mergeFrom !== null ||
        row.dropping !== null
      )
        blockers.push({ code: "merging" });
      here.push({
        id: row.id,
        name: row.name,
        archives: archived?.n ?? 0,
        lfs: { count: lfs?.n ?? 0, bytes: Number(lfs?.bytes ?? 0) },
        blockers,
      });
    }
    return { here, moves, copies: { count: copies, bytes: copyBytes } };
  }

  async #row(projectId: string) {
    const [row] = await this.#options.db
      .select()
      .from(repoMoves)
      .where(eq(repoMoves.projectId, projectId));
    return row;
  }

  /** The project's link to a repository here, which only a move starts from. */
  async #localLink(projectId: string): Promise<Link & { localDir: string }> {
    const link = await linkOf(this.#options.db, projectId);
    if (!link) throw new RepositoryRefused("notLinked", 404);
    if (link.provider !== "local" || link.localDir === null)
      throw new RepositoryRefused("notLocal", 409);
    return link as Link & { localDir: string };
  }

  /** How the move of a project goes. */
  async status(_user: SignedIn, projectId: string): Promise<MoveStatus> {
    const row = await this.#row(projectId);
    if (!row) return { phase: "none" };
    const { db } = this.#options;
    const states = await db
      .select({
        state: repoMoveObjects.state,
        n: count(),
        bytes: sql<string>`coalesce(sum(${repoMoveObjects.size}), 0)`,
      })
      .from(repoMoveObjects)
      .where(eq(repoMoveObjects.projectId, projectId))
      .groupBy(repoMoveObjects.state);
    const of = (state: string) => states.find((each) => each.state === state);
    const doneBytes = Number(of("done")?.bytes ?? 0);
    let stale = false;
    const local = this.#options.local;
    if (row.plan && local && row.phase !== "done") {
      const tip = await local.branchOf({ dir: row.fromDir }).catch(() => undefined);
      stale = (tip ?? null) !== row.plan.head;
    }
    const percent = percentOf(row, doneBytes);
    const web = this.#options.webUrl ?? "https://github.com";
    // What is left of the repository here, which people may want to know the size of.
    const link = row.phase === "done" ? await linkOf(db, projectId) : undefined;
    const copy =
      row.phase === "done" &&
      row.copyRemovedAt === null &&
      local &&
      link?.movedFrom?.dir === row.fromDir
        ? await local
            .summaryOf({ dir: row.fromDir })
            .then(({ bytes }) => (bytes > 0 ? { bytes } : undefined))
            .catch(() => undefined)
        : undefined;
    return {
      phase: row.phase,
      ...(row.reason !== null && { reason: row.reason }),
      ...(row.detail !== null && { detail: row.detail }),
      ...(row.plan && { plan: { ...row.plan, stale } }),
      ...(row.repoId !== null && {
        progress: {
          pushed: row.progress.pushedSha !== undefined && row.progress.pushedSha === row.plan?.head,
          gitBytes: row.progress.gitBytes ?? 0,
          lfs: {
            count: states.reduce(
              (sum, each) => sum + (each.state === "done" || each.state === "waiting" ? each.n : 0),
              0,
            ),
            bytes: states.reduce(
              (sum, each) =>
                sum + (each.state === "done" || each.state === "waiting" ? Number(each.bytes) : 0),
              0,
            ),
            done: of("done")?.n ?? 0,
            doneBytes,
            missing: of("missing")?.n ?? 0,
            bad: of("bad")?.n ?? 0,
          },
        },
      }),
      ...(percent !== undefined && { percent }),
      ...(row.ownerLogin !== null &&
        row.name !== null && {
          target: {
            fullName: `${row.ownerLogin}/${row.name}`,
            url: `${web}/${row.ownerLogin}/${row.name}`,
            ...(row.createdHere !== null && { createdHere: row.createdHere }),
          },
        }),
      ...(row.phase === "waiting" && row.nextAttemptAt && { retryAt: row.nextAttemptAt.getTime() }),
      ...(row.phase === "stopped" &&
        row.reason === "tooLarge" &&
        Array.isArray(row.progress.stoppedOn) && { files: row.progress.stoppedOn }),
      ...(copy !== undefined && { copy }),
    };
  }

  /** Counts what moving takes now, from the repository here, and notes it. */
  async #count(projectId: string, link: Link & { localDir: string }): Promise<MovePlan> {
    const local = this.#options.local;
    if (!local) throw new RepositoryRefused("unavailable", 503);
    const place = { provider: "local" as const, repoId: link.repoId, dir: link.localDir };
    let plan: MovePlan;
    try {
      const tip = await local.branchOf(place);
      const history = await readHistory(local.objectsOf(place), tip);
      const known = await this.#options.db
        .select({ oid: lfsObjects.oid, size: lfsObjects.size })
        .from(lfsObjects)
        .where(and(eq(lfsObjects.provider, "local"), eq(lfsObjects.repoId, link.repoId)));
      const inUse = await inUseOf(this.#options.db, projectId, link.repoId, history.atHead);
      ({ plan } = await planMove(
        history,
        known,
        (objects) => local.lfsSizes(place, objects),
        inUse,
      ));
    } catch (error) {
      if (error instanceof RepoPaused) throw new RepositoryRefused("localBroken", 409);
      if (error instanceof GitHubUnavailable) throw new RepositoryRefused("unavailable", 503);
      throw error;
    }
    const now = this.#now();
    await this.#options.db
      .insert(repoMoves)
      .values({
        projectId,
        fromRepoId: link.repoId,
        fromDir: link.localDir,
        phase: "planned",
        plan,
        planHead: plan.head,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: repoMoves.projectId,
        set: {
          plan,
          planHead: plan.head,
          updatedAt: now,
          // One that ended (cancelled) is counted again from the repository the project has now.
          fromRepoId: sql`case when ${repoMoves.phase} = 'cancelled' then ${link.repoId} else ${repoMoves.fromRepoId} end`,
          fromDir: sql`case when ${repoMoves.phase} = 'cancelled' then ${link.localDir} else ${repoMoves.fromDir} end`,
          phase: sql`case when ${repoMoves.phase} = 'cancelled' then 'planned' else ${repoMoves.phase} end`,
        },
      });
    return plan;
  }

  /** Counts, or counts again, what moving the project takes (the dialog asks before it starts). */
  async plan(user: SignedIn, projectId: string): Promise<MoveStatus> {
    const link = await this.#localLink(projectId);
    const row = await this.#row(projectId);
    if (row?.phase === "done") throw new RepositoryRefused("notLocal", 409);
    await this.#count(projectId, link);
    return this.status(user, projectId);
  }

  /**
   * Starts moving the project into the repository people chose, see `prepareTarget` of the
   * service: refused where something keeps it from moving (`blocked`, with what), where it moves
   * already, or for large files people did not say they know the cost of (`notAcknowledged`, as
   * uploads are, unless `acknowledged` says it now).
   */
  async start(
    user: SignedIn,
    projectId: string,
    choice: RepositoryChoice,
    acknowledged: boolean,
  ): Promise<MoveStatus> {
    const { db, repositories } = this.#options;
    if (!this.#options.host || !this.#options.enqueue)
      throw new RepositoryRefused("unavailable", 503);
    const link = await this.#localLink(projectId);
    const before = await this.#row(projectId);
    if (before && MOVING_PHASES.includes(before.phase)) throw new RepositoryRefused("moving", 409);
    const blockers: { code: string; paths?: readonly string[] }[] = [];
    if (link.state === "paused")
      blockers.push({
        code: "archivePaused",
        ...(link.pauseReason && { paths: [link.pauseReason] }),
      });
    const [merges] = await db
      .select({ n: count() })
      .from(repoMerges)
      .where(and(eq(repoMerges.projectId, projectId), eq(repoMerges.state, "ready")));
    const [conflicts] = await db
      .select({ n: count() })
      .from(repoConflicts)
      .where(and(eq(repoConflicts.projectId, projectId), eq(repoConflicts.state, "open")));
    if (
      (merges?.n ?? 0) > 0 ||
      (conflicts?.n ?? 0) > 0 ||
      link.mergeFrom !== null ||
      link.dropping !== null
    )
      blockers.push({ code: "merging" });
    const plan = await this.#count(projectId, link);
    blockers.push(...plan.blockers);
    if (blockers.length > 0) throw new RepositoryRefused("blocked", 409, "blocked", { blockers });
    if (plan.lfs.count > 0) {
      const [prefs] = await db
        .select({ at: userPrefs.lfsAcknowledgedAt })
        .from(userPrefs)
        .where(eq(userPrefs.userId, user.userId));
      if (!prefs?.at) {
        if (!acknowledged) throw new RepositoryRefused("notAcknowledged", 409);
        await changeLfs(
          db,
          user.userId,
          { account: user.login, acknowledged: true },
          this.#now().getTime(),
        );
      }
    }
    const previous = (await this.#row(projectId))?.repoId ?? undefined;
    const target = await repositories.prepareTarget(user, projectId, choice, previous);
    const now = this.#now();
    try {
      await db.transaction(async (tx) => {
        const [row] = await tx
          .select()
          .from(repoMoves)
          .where(eq(repoMoves.projectId, projectId))
          .for("update");
        if (row && MOVING_PHASES.includes(row.phase)) throw new RepositoryRefused("moving", 409);
        // Another repository than before: what went into that one does not count for this one.
        if (row && row.repoId !== target.repo.id) {
          await tx.delete(repoMoveObjects).where(eq(repoMoveObjects.projectId, projectId));
        }
        const values = {
          fromRepoId: link.repoId,
          fromDir: link.localDir,
          installationId: target.installation,
          repoId: target.repo.id,
          ownerId: target.repo.ownerId,
          ownerLogin: target.repo.owner,
          name: target.repo.name,
          branch: target.repo.branch,
          private: target.repo.private,
          createdHere: target.createdHere,
          byUser: user.userId,
          phase: "pushing" as const,
          reason: null,
          detail: null,
          failures: 0,
          nextAttemptAt: null,
          finishedAt: null,
          updatedAt: now,
          progress:
            row?.repoId !== target.repo.id
              ? {}
              : sql`(${repoMoves.progress} - 'stoppedOn') || '{"refused":0}'::jsonb`,
        };
        if (row) await tx.update(repoMoves).set(values).where(eq(repoMoves.projectId, projectId));
        else await tx.insert(repoMoves).values({ projectId, ...values, createdAt: now });
      });
    } catch (error) {
      if ((error as { code?: unknown } | undefined)?.code === "23505")
        throw new RepositoryRefused("linkedElsewhere", 409);
      throw error;
    }
    this.#options.log?.info(
      { project: projectId, repo: target.repo.id },
      "moving a repository here to GitHub",
    );
    await this.#queue(projectId);
    return this.status(user, projectId);
  }

  async #queue(projectId: string): Promise<void> {
    await this.#options.enqueue?.(projectId).catch((error: unknown) => {
      // The sweep of the worker queues it then.
      this.#options.log?.warn({ project: projectId, err: describeError(error) }, "no move queued");
    });
  }

  /** Changes the phase of a move, from one of `from` only: `refusal` otherwise. */
  async #change(
    projectId: string,
    from: readonly MovePhase[],
    phase: MovePhase,
    refusal: string,
  ): Promise<void> {
    const rows = await this.#options.db
      .update(repoMoves)
      .set({
        phase,
        updatedAt: this.#now(),
        ...(phase === "pushing" && {
          reason: null,
          detail: null,
          failures: 0,
          nextAttemptAt: null,
          // Going on, as people say: what was refused before counts no more.
          progress: sql`(${repoMoves.progress} - 'stoppedOn') || '{"refused":0}'::jsonb`,
        }),
      })
      .where(and(eq(repoMoves.projectId, projectId), inArray(repoMoves.phase, [...from])))
      .returning({ phase: repoMoves.phase });
    if (rows.length === 0) {
      if (!(await this.#row(projectId))) throw new RepositoryRefused("notMoving", 404);
      throw new RepositoryRefused(refusal, 409);
    }
  }

  async pause(user: SignedIn, projectId: string): Promise<MoveStatus> {
    await this.#change(
      projectId,
      ["pushing", "uploading", "catchingUp", "waiting", "stopped"],
      "paused",
      "notMoving",
    );
    return this.status(user, projectId);
  }

  async resume(user: SignedIn, projectId: string): Promise<MoveStatus> {
    await this.#change(projectId, ["paused", "stopped", "waiting"], "pushing", "notMoving");
    await this.#queue(projectId);
    return this.status(user, projectId);
  }

  /**
   * Cancels a move, until the project is switched ("switched" after that, and while it is): the
   * project stays saved here, and what went to GitHub stays there.
   */
  async cancel(user: SignedIn, projectId: string): Promise<MoveStatus> {
    const row = await this.#row(projectId);
    if (row && (row.phase === "switching" || row.phase === "done"))
      throw new RepositoryRefused("switched", 409);
    await this.#change(projectId, CANCELLABLE, "cancelled", "switched");
    await this.#options.db
      .update(repoMoves)
      .set({ finishedAt: this.#now() })
      .where(and(eq(repoMoves.projectId, projectId), eq(repoMoves.phase, "cancelled")));
    // Pushes go into the repository here as ever, also where a switch that died turned them away.
    const cancelled = await this.#row(projectId);
    if (cancelled)
      await this.#options.local?.unmarkMoving({ dir: cancelled.fromDir }).catch(() => {});
    return this.status(user, projectId);
  }
}
