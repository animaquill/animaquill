import {
  CloudSignedOut,
  type AccountAccess,
  type AccountWaiting,
  type AccountSnapshot,
  type AccountSpace,
  type SignInOutcome,
} from "@animaquill/host";
import { platformSpaceOf } from "@animaquill/host/browser";
import { REQUEST_HEADER } from "./headers.ts";

/**
 * The account on the backend of the editor's site (`@animaquill/server`), for the editor's account
 * menu: the API under /api/auth, see auth/routes.ts there. Signing in leaves for GitHub and comes
 * back to this address, with how it ended in `signIn`, which this takes out of the address as soon
 * as the page loads.
 */

/** GitHub's pictures of accounts: the only place the account menu shows them from, unless said. */
export const GITHUB_PICTURES = "https://avatars.githubusercontent.com";

const OUTCOMES: Readonly<Record<string, SignInOutcome>> = {
  ok: "signedIn",
  cancelled: "cancelled",
  failed: "failed",
  expired: "expired",
  busy: "busy",
  unavailable: "unavailable",
  disabled: "disabled",
};
const OUTCOME_PARAM = "signIn";
/** Coming back to the window asks again, but not more often than this. */
const ASK_AGAIN_MS = 30_000;
/** A server that is starting answers 503: asked again this often, as many times. */
const STARTING_TRIES = 20;
const STARTING_WAIT_MS = 1500;
/** How long the platform has to say who is signed in: a line that hangs keeps nobody waiting. */
const ASK_TIMEOUT_MS = 15_000;

/** How the sign-in that brought this page here ended, taken out of the address. */
const takeOutcomeFromAddress = (): SignInOutcome | undefined => {
  const url = new URL(location.href);
  const value = url.searchParams.get(OUTCOME_PARAM);
  if (value === null) return undefined;
  url.searchParams.delete(OUTCOME_PARAM);
  // A reload says nothing again, and a link people copy says nothing either.
  history.replaceState(history.state, "", url);
  return OUTCOMES[value];
};

/** The picture at the size it shows at, twice over for sharp screens; only from `pictures`. */
const pictureOf = (address: unknown, pictures: string): string | undefined => {
  if (typeof address !== "string" || !address.startsWith(`${pictures}/`)) return undefined;
  const url = new URL(address);
  url.searchParams.set("s", "64");
  return url.href;
};

/** The id of whoever is signed in on the platform, which projects there say whose they are by. */
const idOf = (value: unknown): string | undefined =>
  typeof value === "string" && value !== "" ? value : undefined;

/** Who waits to be let in, as the server says it of someone signed out, see auth/routes.ts there. */
const waitingOf = (value: unknown, pictures: string): AccountWaiting | undefined => {
  const waiting = value as { login?: unknown; avatarUrl?: unknown; ask?: unknown } | undefined;
  if (typeof waiting?.login !== "string" || waiting.login === "") return undefined;
  const picture = pictureOf(waiting.avatarUrl, pictures);
  return {
    name: waiting.login,
    ...(picture && { picture }),
    ...(typeof waiting.ask === "string" && waiting.ask !== "" && { ask: waiting.ask }),
  };
};

/** Who is signed in, as GET /api/auth/session says it, with pictures only from `pictures`. */
export const describeSession = (body: unknown, pictures = GITHUB_PICTURES): AccountSnapshot => {
  const answer = body as {
    status?: unknown;
    id?: unknown;
    user?: { id?: unknown; login?: unknown; avatarUrl?: unknown };
    app?: { installed?: unknown };
    repositories?: unknown;
    localRepositories?: unknown;
    githubConfigured?: unknown;
    waiting?: unknown;
    ended?: { why?: unknown; ask?: unknown } | null;
  } | null;
  if (answer?.status !== "signedIn" || typeof answer.user?.login !== "string") {
    const waiting = waitingOf(answer?.waiting, pictures);
    const ended = answer?.ended;
    const ask = typeof ended?.ask === "string" && ended.ask !== "" ? ended.ask : undefined;
    return {
      status: "signedOut",
      ...(waiting && { waiting }),
      ...(ended?.why === "offList" && { offList: ask === undefined ? {} : { ask } }),
    };
  }
  const picture = pictureOf(answer.user.avatarUrl, pictures);
  // With the person, or next to the status: either is the id of the person on the platform.
  const id = idOf(answer.user.id) ?? idOf(answer.id);
  return {
    status: "signedIn",
    ...(id !== undefined && { id }),
    name: answer.user.login,
    ...(picture && { picture }),
    appInstalled: answer.app?.installed === true,
    ...((answer.repositories === "local" || answer.repositories === "none") && {
      repositories: answer.repositories,
    }),
    ...(answer.localRepositories === true && { localRepositories: true }),
    ...(answer.githubConfigured === true && { githubConfigured: true }),
  };
};

const SPACE_MODES: readonly AccountSpace["mode"][] = ["on", "readonly", "off"];
const isSize = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

/**
 * The cloud space as GET /api/me/storage says it, see me/routes.ts of the server: with what the
 * person keeps on the platform itself, where it says that (`platform`).
 */
export const describeSpace = (body: unknown): AccountSpace => {
  const answer = body as {
    mode?: unknown;
    limit?: unknown;
    used?: unknown;
    platform?: unknown;
  } | null;
  const mode = SPACE_MODES.find((each) => each === answer?.mode);
  // Null: no limit, as on a server of one's own.
  if (!mode || !(answer?.limit === null || isSize(answer?.limit)) || !isSize(answer.used))
    throw new Error("The platform said something else than a cloud space");
  const platform = platformSpaceOf(answer.platform);
  return { mode, limit: answer.limit, used: answer.used, ...(platform && { platform }) };
};

export interface ServerAccountOptions {
  /** Where the pictures of accounts may come from: GitHub's unless said. */
  readonly pictures?: string;
  /** How requests go to the server: the browser's `fetch` unless said, see `bindingFetch`. */
  readonly fetch?: typeof fetch;
  /**
   * Where signing in starts: here through GitHub unless said; "terminal" for the backend of
   * `npx animaquill`, where only the address its terminal opens signs in (see `AccountAccess`).
   */
  readonly signInFrom?: "terminal";
}

/** The account on the backend of this site. */
export function serverAccount(options: ServerAccountOptions = {}): AccountAccess {
  const pictures = options.pictures ?? GITHUB_PICTURES;
  const request = options.fetch ?? ((input, init) => fetch(input, init));
  const terminal = options.signInFrom === "terminal";
  let outcome = takeOutcomeFromAddress();
  let snapshot: AccountSnapshot = { status: "unknown" };
  let askedAt = 0;
  let asking: Promise<void> | undefined;
  const listeners = new Set<() => void>();
  const show = (next: AccountSnapshot) => {
    if (JSON.stringify(next) === JSON.stringify(snapshot)) return;
    snapshot = next;
    for (const listener of listeners) listener();
  };
  /** This page as it is now, to come back to. */
  const here = () => encodeURIComponent(location.pathname + location.search);

  const ask = async () => {
    try {
      let response = await request("/api/auth/session", {
        cache: "no-store",
        signal: AbortSignal.timeout(ASK_TIMEOUT_MS),
      });
      // Starting (again), as a server of one's own does once its GitHub App is made: soon there.
      for (let tries = 1; response.status === 503 && tries < STARTING_TRIES; tries++) {
        await response.body?.cancel().catch(() => {});
        await new Promise((done) => setTimeout(done, STARTING_WAIT_MS));
        response = await request("/api/auth/session", {
          cache: "no-store",
          signal: AbortSignal.timeout(ASK_TIMEOUT_MS),
        });
      }
      if (!response.ok) throw new Error(`The platform answered ${response.status}`);
      show(describeSession(await response.json(), pictures));
    } catch (error) {
      // What was known stays: the next time the window comes back asks again.
      console.warn("Who is signed in is not known now", error);
    } finally {
      askedAt = Date.now();
    }
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    refresh(now = false) {
      if (asking) return asking;
      if (!now && snapshot.status !== "unknown" && Date.now() - askedAt < ASK_AGAIN_MS)
        return Promise.resolve();
      asking = ask().finally(() => {
        asking = undefined;
      });
      return asking;
    },
    takeOutcome() {
      const taken = outcome;
      outcome = undefined;
      return taken;
    },
    ...(terminal && { signInFrom: "terminal" as const }),
    signIn(returnTo, how) {
      // Nothing here signs in: the entry page says how, see `signInFrom`.
      if (terminal) {
        location.assign(returnTo ?? location.pathname);
        return;
      }
      const back = returnTo === undefined ? here() : encodeURIComponent(returnTo);
      const choose = how?.chooseAccount === true ? "&account=choose" : "";
      location.assign(`/api/auth/github/start?returnTo=${back}${choose}`);
    },
    installApp() {
      location.assign(`/api/auth/github/install?returnTo=${here()}`);
    },
    async tryAgain() {
      // As without a code: the server lets in whoever is on its list by then.
      const response = await request("/api/auth/signup", {
        method: "POST",
        cache: "no-store",
        headers: { [REQUEST_HEADER]: "1", "content-type": "application/json" },
        body: JSON.stringify({ code: "" }),
      });
      if (response.status === 400) {
        await response.body?.cancel().catch(() => {});
        return "notYet";
      }
      if (response.status === 404 || response.status === 410) {
        await response.body?.cancel().catch(() => {});
        askedAt = 0;
        await ask();
        return "expired";
      }
      // Asked too often, or something went wrong there: either is said as it is.
      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        console.warn(`Whether this account is let in now: the server answered ${response.status}`);
        if (response.status !== 429) return "failed";
        const seconds = Number(response.headers.get("retry-after"));
        return {
          kind: "busy",
          ...(Number.isFinite(seconds) && seconds > 0 && { retryAfterMs: seconds * 1000 }),
        };
      }
      const { returnTo } = (await response.json()) as { returnTo?: unknown };
      location.assign(
        typeof returnTo === "string" && returnTo.startsWith("/") && !returnTo.startsWith("//")
          ? returnTo
          : "/",
      );
      return "signedIn";
    },
    async stopWaiting() {
      const response = await request("/api/auth/signup/cancel", {
        method: "POST",
        cache: "no-store",
        headers: { [REQUEST_HEADER]: "1", "content-type": "application/json" },
        body: "{}",
      });
      await response.body?.cancel().catch(() => {});
      if (!response.ok) throw new Error(`The platform answered ${response.status}`);
      askedAt = Date.now();
      show({ status: "signedOut" });
    },
    async space() {
      const response = await request("/api/me/storage", {
        cache: "no-store",
        signal: AbortSignal.timeout(ASK_TIMEOUT_MS),
      });
      if (response.status === 401) throw new CloudSignedOut("Nobody is signed in");
      if (!response.ok) throw new Error(`The platform answered ${response.status}`);
      return describeSpace(await response.json());
    },
    async signOut() {
      const response = await request("/api/auth/logout", {
        method: "POST",
        headers: { [REQUEST_HEADER]: "1" },
      });
      if (!response.ok) throw new Error(`The platform answered ${response.status}`);
      askedAt = Date.now();
      show({ status: "signedOut" });
    },
  };
}
