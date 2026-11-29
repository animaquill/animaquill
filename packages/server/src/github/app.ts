import { createPrivateKey, sign, type KeyObject } from "node:crypto";
import { GitHubUnavailable, installationFrom, type GitHubInstallation } from "./client.ts";
import {
  GitHubRest,
  messageOf,
  type CallOptions,
  type RestAnswer,
  type RestOptions,
} from "./rest.ts";

/**
 * The GitHub App speaking for itself: a JWT signed with its private key, and with that, tokens of
 * an installation for one repository at a time. Saving projects to GitHub uses those, not the
 * tokens of people: they can be had at any moment, whoever is signed in, and reach only the one
 * repository, with `contents: write` and nothing else.
 *
 * Tokens stay in memory, for as long as GitHub lets them work less a margin, and never go anywhere
 * else: not into the database, the log, or an answer.
 */

const base64url = (data: Buffer | string) => Buffer.from(data).toString("base64url");

/**
 * A JWT that speaks for the App, for ten minutes at most as GitHub allows: a minute back to allow
 * for clocks, nine ahead. GitHub takes the client id as the issuer, as well as the App's number.
 */
export const appJwt = (issuer: string, privateKey: string | KeyObject, now = Date.now()) => {
  const seconds = Math.floor(now / 1000);
  const head = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const body = base64url(JSON.stringify({ iat: seconds - 60, exp: seconds + 540, iss: issuer }));
  const key = typeof privateKey === "string" ? createPrivateKey(privateKey) : privateKey;
  const signature = sign("sha256", Buffer.from(`${head}.${body}`), key);
  return `${head}.${body}.${base64url(signature)}`;
};

/** Why the App cannot have a token for a repository of an installation. */
export type InstallationTrouble =
  /** The App is not installed there any more. */
  | "uninstalled"
  | "suspended"
  /** The repository is not one the installation covers, or not there at all. */
  | "gone";

export class InstallationRefused extends Error {
  override name = "InstallationRefused";
  readonly reason: InstallationTrouble;
  constructor(reason: InstallationTrouble, message: string) {
    super(message);
    this.reason = reason;
  }
}

/**
 * How far this computer's clock may be from GitHub's before the App's JWT is made by GitHub's: a
 * JWT is good from a minute back to nine ahead, so more than that is refused (401).
 */
export const CLOCK_SLACK_MS = 60_000;

/**
 * How far GitHub's clock is ahead of this one (behind, below 0), by the `Date` of an answer of
 * GitHub's: undefined where it has none.
 */
export const clockSkewOf = (answer: RestAnswer, now: number): number | undefined => {
  const date = Date.parse(answer.headers.get("date") ?? "");
  return Number.isFinite(date) ? date - now : undefined;
};

/** Pages of the App's installations looked through at most, see `installationOf`. */
const INSTALLATION_PAGES = 10;
/** A token is used until this long before GitHub stops taking it. */
const TOKEN_MARGIN_MS = 5 * 60_000;
/** Tokens kept at most, of all repositories together. */
const MOST_TOKENS = 1000;

export interface GitHubAppOptions extends RestOptions {
  /** The client id of the App, or its number: what the JWT says it is. */
  readonly issuer: string;
  readonly privateKey: string;
  readonly now?: () => number;
}

export interface InstallationInfo {
  readonly id: number;
  readonly accountId: number;
  readonly accountLogin: string;
  readonly suspended: boolean;
}

export class GitHubApp {
  readonly #rest: GitHubRest;
  readonly #issuer: string;
  readonly #key: KeyObject;
  readonly #now: () => number;
  readonly #tokens = new Map<string, { readonly token: string; readonly expiresAt: number }>();
  /** How far GitHub's clock is from this one, where that is more than `CLOCK_SLACK_MS`: else 0. */
  #skewMs = 0;

  constructor(options: GitHubAppOptions) {
    this.#rest = new GitHubRest(options);
    this.#issuer = options.issuer;
    this.#key = createPrivateKey(options.privateKey);
    this.#now = options.now ?? Date.now;
  }

  /**
   * How far GitHub's clock was found to be from this computer's, where more than its JWTs allow:
   * those are made by GitHub's clock since. 0 where it was not.
   */
  get clockSkewMs(): number {
    return this.#skewMs;
  }

  #jwt(): string {
    return appJwt(this.#issuer, this.#key, this.#now() + this.#skewMs);
  }

  /**
   * A call as the App. Refused (401) where this computer's clock is off by more than a JWT allows,
   * as GitHub's `Date` says: made again by GitHub's clock, once, as it is from then on.
   */
  async #asApp(path: string, options: Omit<CallOptions, "bearer"> = {}): Promise<RestAnswer> {
    const before = this.#now();
    const answer = await this.#rest.call(path, { ...options, bearer: this.#jwt() });
    if (answer.status !== 401) return answer;
    const skew = clockSkewOf(answer, before);
    if (skew === undefined || Math.abs(skew - this.#skewMs) <= CLOCK_SLACK_MS) return answer;
    this.#skewMs = Math.abs(skew) > CLOCK_SLACK_MS ? skew : 0;
    return this.#rest.call(path, { ...options, bearer: this.#jwt() });
  }

  /**
   * A token of an installation that reaches only this repository, and only its contents. Rejects
   * with InstallationRefused when the installation or the repository says no, and GitHubUnavailable
   * when GitHub could not be asked, or does not take the App's own key.
   */
  async token(installationId: number, repoId: number, { fresh = false } = {}): Promise<string> {
    const key = `${installationId}:${repoId}`;
    const kept = this.#tokens.get(key);
    if (kept && !fresh && kept.expiresAt - TOKEN_MARGIN_MS > this.#now()) return kept.token;
    this.#tokens.delete(key);
    const answer = await this.#asApp(`/app/installations/${installationId}/access_tokens`, {
      method: "POST",
      body: { repository_ids: [repoId], permissions: { contents: "write" } },
    });
    const what = "POST /app/installations/{id}/access_tokens";
    const json = answer.json as { token?: unknown; expires_at?: unknown } | undefined;
    if (answer.status === 201 && typeof json?.token === "string") {
      const expiresAt =
        typeof json.expires_at === "string" ? Date.parse(json.expires_at) : Number.NaN;
      // By this computer's clock, where GitHub's is another.
      this.#keep(
        key,
        json.token,
        Number.isFinite(expiresAt) ? expiresAt - this.#skewMs : this.#now() + 3600_000,
      );
      return json.token;
    }
    const later = GitHubRest.unavailable(what, answer);
    if (later) throw later;
    // GitHub does not take the App's own key: nothing an installation can do about that.
    if (answer.status === 401) throw new GitHubUnavailable(`${what}: the App's key is refused`);
    if (answer.status === 403 || answer.status === 404 || answer.status === 422) {
      const installation = await this.installation(installationId);
      if (!installation) throw new InstallationRefused("uninstalled", "the App is not installed");
      if (installation.suspended)
        throw new InstallationRefused("suspended", "the installation is suspended");
      throw new InstallationRefused("gone", `the installation does not cover the repository`);
    }
    throw new GitHubUnavailable(`${what}: ${answer.status} ${messageOf(answer)}`.trim());
  }

  /** The token GitHub turned down: the next one is new. */
  forget(installationId: number, repoId: number): void {
    this.#tokens.delete(`${installationId}:${repoId}`);
  }

  /**
   * Whether GitHub knows the App by its own key: false where it answers that it does not (401 or
   * 404: the App was deleted on GitHub, or the key is not one of it any more). Rejects with
   * GitHubUnavailable where GitHub could not be asked, or said something else.
   */
  async exists(): Promise<boolean> {
    const what = "GET /app";
    const answer = await this.#asApp("/app");
    if (answer.status === 200) return true;
    const later = GitHubRest.unavailable(what, answer);
    if (later) throw later;
    if (answer.status === 401 || answer.status === 404) return false;
    throw new GitHubUnavailable(`${what}: ${answer.status} ${messageOf(answer)}`.trim());
  }

  /** An installation of the App, or undefined where there is none of that number. */
  async installation(installationId: number): Promise<InstallationInfo | undefined> {
    const answer = await this.#asApp(`/app/installations/${installationId}`);
    if (answer.status === 404) return undefined;
    const json = answer.json as
      | { id?: unknown; suspended_at?: unknown; account?: { id?: unknown; login?: unknown } }
      | undefined;
    if (answer.status === 200 && typeof json?.id === "number") {
      return {
        id: json.id,
        accountId: typeof json.account?.id === "number" ? json.account.id : 0,
        accountLogin: typeof json.account?.login === "string" ? json.account.login : "",
        suspended: typeof json.suspended_at === "string" && json.suspended_at !== "",
      };
    }
    throw (
      GitHubRest.unavailable("GET /app/installations/{id}", answer) ??
      new GitHubUnavailable(`GET /app/installations/{id}: ${answer.status}`)
    );
  }

  /**
   * The installation of the App on an account as GitHub has it now, by the App's own key: by the
   * account's name, and where that finds none (it was renamed), among all installations of the App,
   * by its number. Undefined where the App is not installed there. For what the platform may not
   * have heard of, as an installation made again whose webhook was lost.
   */
  async installationOf(account: {
    readonly id: number;
    readonly login: string;
  }): Promise<GitHubInstallation | undefined> {
    const ask = async (what: string, path: string) => {
      const answer = await this.#asApp(path);
      const later = GitHubRest.unavailable(what, answer);
      if (later) throw later;
      if (answer.status === 404) return undefined;
      if (answer.status !== 200)
        throw new GitHubUnavailable(`${what}: ${answer.status} ${messageOf(answer)}`.trim());
      return answer.json;
    };
    const byName = installationFrom(
      await ask(
        "GET /users/{login}/installation",
        `/users/${encodeURIComponent(account.login)}/installation`,
      ),
    );
    if (byName?.accountId === account.id) return byName;
    for (let page = 1; page <= INSTALLATION_PAGES; page++) {
      const listed = await ask(
        "GET /app/installations",
        `/app/installations?per_page=100&page=${page}`,
      );
      const items = Array.isArray(listed) ? listed : [];
      for (const item of items) {
        const installation = installationFrom(item);
        if (installation?.accountId === account.id) return installation;
      }
      if (items.length < 100) break;
    }
    return undefined;
  }

  /**
   * Every installation of the App, as GitHub has them now, by the App's own key: for a server that
   * hears of none by webhooks (the backend of `npx animaquill`, whose App is its own).
   */
  async installations(): Promise<GitHubInstallation[]> {
    const found: GitHubInstallation[] = [];
    for (let page = 1; page <= INSTALLATION_PAGES; page++) {
      const what = "GET /app/installations";
      const answer = await this.#asApp(`/app/installations?per_page=100&page=${page}`);
      const later = GitHubRest.unavailable(what, answer);
      if (later) throw later;
      if (answer.status !== 200 || !Array.isArray(answer.json))
        throw new GitHubUnavailable(`${what}: ${answer.status} ${messageOf(answer)}`.trim());
      const items: unknown[] = answer.json;
      for (const item of items) {
        const installation = installationFrom(item);
        if (installation) found.push(installation);
      }
      if (items.length < 100) return found;
    }
    // More than any App of one person has: what it found is not all of them.
    throw new GitHubUnavailable("GET /app/installations: too many");
  }

  #keep(key: string, token: string, expiresAt: number): void {
    if (this.#tokens.size >= MOST_TOKENS) {
      const now = this.#now();
      for (const [other, kept] of this.#tokens)
        if (kept.expiresAt - TOKEN_MARGIN_MS <= now) this.#tokens.delete(other);
      // Still full: the oldest go, as a Map keeps them in the order they came.
      for (const other of this.#tokens.keys()) {
        if (this.#tokens.size < MOST_TOKENS) break;
        this.#tokens.delete(other);
      }
    }
    this.#tokens.set(key, { token, expiresAt });
  }
}
