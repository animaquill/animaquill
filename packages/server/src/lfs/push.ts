import { and, eq, inArray, isNull, lte, ne, or, sql } from "drizzle-orm";
import { backoffMs } from "../archive/links.ts";
import { LfsQuota, LfsRefused, RepoPaused, placeOf, type RepoHosts } from "../archive/repo-host.ts";
import { describeError, type Db, type Logger } from "../database.ts";
import { GitHubUnavailable } from "../github/client.ts";
import { lfsObjects, lfsUploads, projectRepos, projects, repoMoves, users } from "../schema.ts";
import type { Staging } from "./staging.ts";
import { NotTheObject, TransferFailed, transferMs } from "./transfer.ts";
import { LFS_LIFE_MS, SWITCHING_FRESH_MS, refusalOf } from "./uploads.ts";

/**
 * The worker puts files that came in whole into the large file storage of their repository: it asks
 * GitHub's batch API every time, as the addresses it gives last 15 minutes; an object GitHub has
 * already is there; anything else goes in one PUT from the staging file (basic transfers do not go
 * on from where they stopped), and is verified. Then the platform notes the object (`lfs_objects`),
 * which archives write pointers to, and the staging file goes, as it is not needed any more. Never
 * before: what is not in the storage can still go there.
 *
 * Only the file itself is ever noted. The staging file was read through for its hash when it came
 * in (uploads.ts), and is hashed again as it goes out: one that is not the file any more, whatever
 * changed it, stops before its end, fails as "changed", and goes (transfer.ts). And an object GitHub
 * says it has is noted only where the storage has it as large as the file is, see `lfsSizes`.
 *
 * What GitHub says no to for good (no room, too large, the repository gone) fails the upload; what
 * fails otherwise is tried again, 1, 2, 4… up to 60 minutes later, for a day from when it came in,
 * and then the upload expires. Both take the staging file away: the editor has the file and can
 * start again. The queue runs two at a time, see jobs.ts.
 */

export type PushOutcome =
  /** Not an upload to push now: done, failed, not there, or not due yet. */
  | { readonly kind: "none" }
  | { readonly kind: "done" }
  | { readonly kind: "failed"; readonly error: string }
  /** Tried again at `at`, which the queue has to know. */
  | { readonly kind: "later"; readonly at: Date }
  | { readonly kind: "expired" };

export interface LfsPusherOptions {
  readonly db: Db;
  /** The repositories, on whichever provider: see archive/repo-host.ts. */
  readonly hosts: RepoHosts;
  readonly staging: Staging;
  readonly log: Logger;
  /** How long sending a file of a size may take, see `transferMs`. */
  readonly transferMs?: (size: number) => number;
  readonly now?: () => Date;
  /** How long an upload is tried, from when it came in. */
  readonly lifeMs?: number;
}

type Row = typeof lfsUploads.$inferSelect;

const isCode = (error: unknown, ...codes: string[]) =>
  codes.includes((error as NodeJS.ErrnoException | undefined)?.code ?? "");

/** How long to wait before trying again someone who is disabled: their uploads wait, as archives do. */
const DISABLED_WAIT_MS = 60 * 60_000;
/** How long an upload into a repository here waits while its project is switched over to GitHub. */
const SWITCHING_WAIT_MS = 10_000;

/** The project of an upload is being switched over to GitHub, see archive/move/switch.ts. */
class Switched extends Error {
  override name = "Switched";
}

export class LfsPusher {
  readonly #options: LfsPusherOptions;
  readonly #now: () => Date;

  constructor(options: LfsPusherOptions) {
    this.#options = options;
    this.#now = options.now ?? (() => new Date());
  }

  /** Puts the file of an upload into the storage, if it is one to push now. Never rejects. */
  async push(id: string): Promise<PushOutcome> {
    try {
      return await this.#push(id);
    } catch (error) {
      // The database: the sweep comes back to it.
      this.#options.log.error({ err: describeError(error), upload: id }, "pushing failed");
      return { kind: "none" };
    }
  }

  async #push(id: string): Promise<PushOutcome> {
    const { db, hosts, staging, log } = this.#options;
    const now = this.#now();
    // Not into a repository here while its project is switched over to GitHub: a moment later,
    // the switch has it go to GitHub instead (archive/move/switch.ts).
    // Only a switch that goes on now: one a worker that died left behind counts for nothing after
    // a few minutes (what keeps uploads right is the lock of the link, see `#done`).
    const since = new Date(now.getTime() - SWITCHING_FRESH_MS).toISOString();
    const switching = sql`exists (select 1 from ${repoMoves} where ${repoMoves.projectId} = ${lfsUploads.projectId} and ${repoMoves.phase} = 'switching' and ${repoMoves.updatedAt} > ${since}::timestamptz)`;
    // Taken: one push of an upload at a time, which the queue sees to; a push that stopped with
    // its worker leaves it "pushing", and the next one takes it over.
    const [taken] = await db
      .update(lfsUploads)
      .set({ state: "pushing", attempts: sql`${lfsUploads.attempts} + 1`, updatedAt: now })
      .where(
        and(
          eq(lfsUploads.id, id),
          inArray(lfsUploads.state, ["received", "pushing"]),
          or(isNull(lfsUploads.nextAttemptAt), lte(lfsUploads.nextAttemptAt, now)),
          or(ne(lfsUploads.provider, "local"), sql`not ${switching}`),
        ),
      )
      .returning();
    if (!taken) {
      const [waits] = await db
        .select({ id: lfsUploads.id })
        .from(lfsUploads)
        .where(
          and(eq(lfsUploads.id, id), inArray(lfsUploads.state, ["received", "pushing"]), switching),
        );
      return waits
        ? { kind: "later", at: new Date(now.getTime() + SWITCHING_WAIT_MS) }
        : { kind: "none" };
    }
    let row = taken;
    try {
      const linkOf = () =>
        db
          .select({
            provider: projectRepos.provider,
            repoId: projectRepos.repoId,
            installationId: projectRepos.installationId,
            localDir: projectRepos.localDir,
            movedFrom: projectRepos.movedFrom,
            disabledAt: users.disabledAt,
          })
          .from(projectRepos)
          .innerJoin(projects, eq(projects.id, projectRepos.projectId))
          .innerJoin(users, eq(users.id, projects.ownerId))
          .where(eq(projectRepos.projectId, row.projectId));
      let [link] = await linkOf();
      // An upload into the repository here of a project that moved to GitHub since goes there.
      if (link && (link.provider !== row.provider || link.repoId !== row.repoId)) {
        const moved = await this.#retarget(row, link);
        if (moved) row = moved;
        else link = undefined;
      }
      if (!link) return this.#fail(row, "gone", "the project is not saved to this repository now");
      // Nothing goes to GitHub for someone disabled: it waits, as far as it may.
      if (link.disabledAt !== null)
        return this.#later(row, "the account is disabled", DISABLED_WAIT_MS);
      const session = hosts.open(placeOf(link));
      const object = { oid: row.oid, size: row.size };
      // Every time: GitHub's addresses last a quarter of an hour.
      const [have] = await session.lfsHave([object], "upload");
      if (have?.kind === "refused") {
        const { error, detail } = refusalOf(have);
        return this.#fail(row, error, detail);
      }
      const put =
        have?.kind === "present"
          ? "present"
          : await session.lfsPut(
              object,
              { path: staging.pathOf(id), open: () => staging.reader(id, row.size) },
              { timeoutMs: (this.#options.transferMs ?? transferMs)(row.size) },
            );
      if (put === "present") {
        // It goes by the oid: how large what it has is, the storage says itself. What came in is
        // the file (its hash is that of this many bytes), so anything else there is not.
        const said = have?.kind === "present" ? have.size : undefined;
        const stored =
          said !== undefined && said !== row.size ? said : (await session.lfsSizes([object]))[0];
        if (stored !== row.size)
          return this.#fail(
            row,
            "changed",
            `the storage has a file of this hash that is ${stored ?? "not"} as large`,
          );
        return await this.#done(row);
      }
      log.info({ upload: id, size: row.size, attempt: row.attempts }, "pushed to Git LFS");
      return await this.#done(row);
    } catch (error) {
      if (error instanceof Switched) return this.#later(row, "the project moved meanwhile", 0);
      if (error instanceof LfsRefused) {
        const { error: code, detail } = refusalOf({ code: error.code, message: error.message });
        return this.#fail(row, code, detail);
      }
      if (error instanceof LfsQuota) return this.#fail(row, "githubQuota", error.message);
      if (error instanceof RepoPaused) return this.#fail(row, "gone", error.message);
      // Not the file that came in and was checked: something changed it where it waited.
      if (error instanceof NotTheObject)
        return this.#fail(row, "changed", "what the platform had of the file was not the file");
      if (isCode(error, "ENOENT", "ESHORT"))
        return this.#fail(row, "lost", "what the platform had of the file is gone");
      const known = error instanceof TransferFailed || error instanceof GitHubUnavailable;
      log[known ? "warn" : "error"](
        { err: describeError(error), upload: id, attempt: row.attempts },
        "pushing to Git LFS failed, trying again later",
      );
      const wait = error instanceof GitHubUnavailable ? error.retryAfterMs : undefined;
      return this.#later(row, describeError(error).message as string, undefined, wait);
    }
  }

  /**
   * An upload into a repository of the server's own whose project moved to GitHub since (its link
   * says it came from there, `moved_from`): it goes to GitHub from now on, as the switch has those
   * that wait go (archive/move/switch.ts). Resolves to it so, or undefined where it was another
   * repository, or one of the same object into GitHub is on its way already.
   */
  async #retarget(
    row: Row,
    link: {
      readonly provider: Row["provider"];
      readonly repoId: number;
      readonly movedFrom: { readonly repoId: number } | null;
    },
  ): Promise<Row | undefined> {
    if (
      row.provider !== "local" ||
      link.provider !== "github" ||
      link.movedFrom?.repoId !== row.repoId
    )
      return undefined;
    try {
      const [moved] = await this.#options.db
        .update(lfsUploads)
        .set({ provider: link.provider, repoId: link.repoId, updatedAt: this.#now() })
        .where(
          and(
            eq(lfsUploads.id, row.id),
            eq(lfsUploads.provider, "local"),
            eq(lfsUploads.repoId, row.repoId),
          ),
        )
        .returning();
      if (moved)
        this.#options.log.info(
          { upload: row.id },
          "an upload goes to GitHub, where its project moved",
        );
      return moved;
    } catch (error) {
      // Another upload of the object into GitHub is on its way: that one puts it there.
      if ((error as { code?: unknown } | undefined)?.code === "23505") return undefined;
      throw error;
    }
  }

  /** The storage has it: noted, for archives, and the staging file goes. */
  async #done(row: Row): Promise<PushOutcome> {
    const { db } = this.#options;
    const now = this.#now();
    await db.transaction(async (tx) => {
      // Only while the project is still saved there, held so (a switch of it waits for this): one
      // switched meanwhile has the upload go to its new repository instead.
      const [still] = await tx
        .select({ id: projectRepos.projectId })
        .from(projectRepos)
        .where(
          and(
            eq(projectRepos.projectId, row.projectId),
            eq(projectRepos.provider, row.provider),
            eq(projectRepos.repoId, row.repoId),
          ),
        )
        .for("share");
      if (!still) throw new Switched();
      await tx
        .insert(lfsObjects)
        .values({
          provider: row.provider,
          repoId: row.repoId,
          oid: row.oid,
          size: row.size,
          confirmedAt: now,
        })
        .onConflictDoNothing();
      // Given up meanwhile, it stays given up: the storage has the file all the same.
      await tx
        .update(lfsUploads)
        .set({ state: "done", error: null, detail: null, nextAttemptAt: null, updatedAt: now })
        .where(and(eq(lfsUploads.id, row.id), eq(lfsUploads.state, "pushing")));
    });
    await this.#removeFile(row.id);
    return { kind: "done" };
  }

  async #fail(row: Row, error: string, detail: string): Promise<PushOutcome> {
    this.#options.log.warn({ upload: row.id, error }, "pushing to Git LFS failed for good");
    await this.#options.db
      .update(lfsUploads)
      .set({ state: "failed", error, detail: detail.slice(0, 200), updatedAt: this.#now() })
      .where(and(eq(lfsUploads.id, row.id), eq(lfsUploads.state, "pushing")));
    await this.#removeFile(row.id);
    return { kind: "failed", error };
  }

  /** Tried again later, within a day of when it came in; after that, it expires. */
  async #later(
    row: Row,
    detail: string,
    waitMs?: number,
    retryAfterMs?: number,
  ): Promise<PushOutcome> {
    const { db } = this.#options;
    const now = this.#now();
    const since = row.receivedAt ?? row.createdAt;
    const at = new Date(now.getTime() + (waitMs ?? backoffMs(row.attempts - 1, retryAfterMs)));
    if (at.getTime() - since.getTime() > (this.#options.lifeMs ?? LFS_LIFE_MS)) {
      await db
        .update(lfsUploads)
        .set({ state: "expired", detail: detail.slice(0, 200), updatedAt: now })
        .where(and(eq(lfsUploads.id, row.id), eq(lfsUploads.state, "pushing")));
      await this.#removeFile(row.id);
      return { kind: "expired" };
    }
    await db
      .update(lfsUploads)
      .set({ state: "received", nextAttemptAt: at, detail: detail.slice(0, 200), updatedAt: now })
      .where(and(eq(lfsUploads.id, row.id), eq(lfsUploads.state, "pushing")));
    return { kind: "later", at };
  }

  async #removeFile(id: string): Promise<void> {
    await this.#options.staging.remove(id).catch((error: unknown) => {
      // The sweep takes it away, see sweep.ts.
      this.#options.log.warn({ err: describeError(error), upload: id }, "a staging file stays");
    });
  }
}
