import { and, eq } from "drizzle-orm";
import { repositoryEvent } from "../archive/events.ts";
import { LOOKED_WHILE_PAUSED } from "../archive/merging.ts";
import type { ArchiveJob } from "../archive/schedule.ts";
import { syncAppInstallations } from "../auth/installations.ts";
import { describeError, type Db, type Logger } from "../database.ts";
import { projectRepos } from "../schema.ts";
import { InstallationRefused, type GitHubApp } from "./app.ts";
import { GitHubUnavailable } from "./client.ts";
import { GitHubRest, type RestOptions } from "./rest.ts";

/**
 * What a server that hears nothing by webhooks finds out by asking (the backend of `npx animaquill`:
 * GitHub cannot reach a computer of people's own, and its App has no webhook): the branch of each
 * project that is open in a window, every minute, and of those open earlier in this run, every
 * quarter of an hour; and where the App is installed, every ten minutes. Each branch is asked with
 * the ETag of its last answer (`If-None-Match`): GitHub answers 304 where nothing changed, which
 * does not count against its limits. A commit there that is not one of the server's goes the way a
 * push that a webhook brings goes (archive/events.ts): a check, which merges it. What else a
 * repository has to say (gone, renamed, moved) the check finds out, as the archives always do.
 * Opening a project looks again besides (the hub's `lookAgain`), and so do the rechecks of
 * repositories that cannot be used (sync/sweep.ts).
 */

export interface BranchPollOptions extends RestOptions {
  readonly db: Db;
  readonly app: GitHubApp;
  readonly log: Logger;
  /** The projects open in a window now, see `SyncHub.watched`. */
  readonly watched: () => readonly string[];
  readonly enqueue: (job: ArchiveJob) => Promise<void>;
  /** How often the branch of a project that is open is asked about: every minute unless said. */
  readonly everyMs?: number;
  /** ...and of one open earlier in this run: every quarter of an hour unless said. */
  readonly idleEveryMs?: number;
  /** How often the installations of the App are asked about: every ten minutes unless said. */
  readonly installationsEveryMs?: number;
  readonly now?: () => number;
}

/** A project open earlier is asked about for this long after it was last seen open. */
const REMEMBERED_MS = 24 * 60 * 60 * 1000;
/** Where GitHub says to come back later, at least this long. */
const BACK_OFF_MS = 60_000;

interface Known {
  /** When it was last seen open. */
  seenAt: number;
  /** When its branch was last asked about. */
  askedAt: number;
  /** What GitHub said of the branch last: its ETag, of that repository and branch. */
  etag?: { readonly of: string; readonly value: string };
}

export class BranchPoller {
  readonly #options: BranchPollOptions;
  readonly #rest: GitHubRest;
  readonly #known = new Map<string, Known>();
  readonly #now: () => number;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #running: Promise<void> | undefined;
  #stopped = false;
  #installationsAt = Number.NEGATIVE_INFINITY;
  /** Until when GitHub asked to wait. */
  #waitUntil = 0;

  constructor(options: BranchPollOptions) {
    this.#options = options;
    this.#rest = new GitHubRest(options);
    this.#now = options.now ?? Date.now;
  }

  get #every() {
    return this.#options.everyMs ?? 60_000;
  }

  /** Asks every `everyMs` from now on, the first time at once. */
  start(): void {
    if (this.#stopped || this.#timer) return;
    const next = () => {
      this.#timer = setTimeout(() => {
        this.#running = this.tick().finally(() => {
          this.#running = undefined;
          if (!this.#stopped) next();
        });
      }, this.#every);
      this.#timer.unref?.();
    };
    this.#running = this.tick().finally(() => {
      this.#running = undefined;
      if (!this.#stopped) next();
    });
  }

  async stop(): Promise<void> {
    this.#stopped = true;
    clearTimeout(this.#timer);
    await this.#running?.catch(() => {});
  }

  /** One round: what is due is asked about. Never rejects. */
  async tick(): Promise<void> {
    const now = this.#now();
    if (now < this.#waitUntil) return;
    try {
      await this.#installations(now);
      const open = new Set(this.#options.watched());
      for (const id of open) {
        const known = this.#known.get(id);
        if (known) known.seenAt = now;
        else this.#known.set(id, { seenAt: now, askedAt: Number.NEGATIVE_INFINITY });
      }
      for (const [id, known] of this.#known) {
        if (this.#stopped) return;
        if (!open.has(id) && now - known.seenAt > REMEMBERED_MS) {
          this.#known.delete(id);
          continue;
        }
        const every = open.has(id) ? this.#every : (this.#options.idleEveryMs ?? 15 * 60_000);
        // A little early is in time: the rounds themselves are `everyMs` apart.
        if (now - known.askedAt < every - 1000) continue;
        known.askedAt = now;
        await this.#ask(id, known, now);
      }
    } catch (error) {
      if (error instanceof GitHubUnavailable) {
        this.#waitUntil = now + Math.max(error.retryAfterMs ?? 0, BACK_OFF_MS);
        this.#options.log.warn({ err: error.message }, "GitHub is not asked again for a while");
      } else this.#options.log.warn({ err: describeError(error) }, "branches were not asked about");
    }
  }

  async #installations(now: number): Promise<void> {
    if (now - this.#installationsAt < (this.#options.installationsEveryMs ?? 10 * 60_000)) return;
    this.#installationsAt = now;
    await syncAppInstallations(this.#options.db, await this.#options.app.installations());
  }

  /** The branch of one project, and a check where it has a commit of someone else's. */
  async #ask(projectId: string, known: Known, now: number): Promise<void> {
    const { db, app, log } = this.#options;
    const [link] = await db
      .select()
      .from(projectRepos)
      .where(and(eq(projectRepos.projectId, projectId), eq(projectRepos.provider, "github")));
    if (!link || link.installationId === null) return;
    // Paused for what waits of merges, a commit there is merged all the same, as for a push.
    const paused = link.state !== "ready";
    if (paused && !(link.pauseReason !== null && LOOKED_WHILE_PAUSED.includes(link.pauseReason)))
      return;
    const of = `${link.repoId}:${link.branch}`;
    let token: string;
    try {
      token = await app.token(link.installationId, link.repoId);
    } catch (error) {
      // Why, an archive finds out, and the rechecks ask again as it is due.
      if (error instanceof InstallationRefused) return;
      throw error;
    }
    const path = `/repos/${encodeURIComponent(link.ownerLogin)}/${encodeURIComponent(link.name)}/git/ref/heads/${link.branch
      .split("/")
      .map(encodeURIComponent)
      .join("/")}`;
    const etag = known.etag?.of === of ? known.etag.value : undefined;
    const answer = await this.#rest.call(path, {
      bearer: token,
      ...(etag !== undefined && { headers: { "if-none-match": etag } }),
    });
    if (answer.status === 304) return;
    const later = GitHubRest.unavailable("GET /git/ref/heads/{branch}", answer);
    if (later) throw later;
    const sha = (answer.json as { object?: { sha?: unknown } } | undefined)?.object?.sha;
    if (answer.status !== 200 || typeof sha !== "string") {
      // Renamed (301), gone, empty, or not this token's any more: the check finds out which, once
      // in a while, not every minute.
      delete known.etag;
      known.askedAt = now + (this.#options.idleEveryMs ?? 15 * 60_000) - this.#every;
      await this.#options.enqueue({ project: projectId, kind: "check" });
      return;
    }
    const value = answer.headers.get("etag");
    if (value) known.etag = { of, value };
    // As a push that a webhook brings: nothing where it is the server's own commit.
    const jobs = await repositoryEvent(
      db,
      "push",
      { repository: { id: link.repoId }, ref: `refs/heads/${link.branch}`, after: sha },
      new Date(now),
      log,
    );
    for (const job of jobs) {
      log.info({ project: projectId, sha }, "a commit on GitHub, found by asking");
      await this.#options.enqueue(job);
    }
  }
}
