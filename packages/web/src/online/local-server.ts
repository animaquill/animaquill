import type {
  LocalGitHubOutcome,
  LocalServerAccess,
  LocalServerState,
  MemberServerState,
} from "@animaquill/host";
import { REQUEST_HEADER } from "./headers.ts";

/** Where the server says how a step of setting up GitHub ended, see auth/return-to.ts there. */
const GITHUB_PARAM = "aq-github";
const OUTCOMES: readonly LocalGitHubOutcome[] = [
  "created",
  "installed",
  "connected",
  "cancelled",
  "failed",
  "expired",
  "busy",
  "unavailable",
  "disabled",
  "taken",
];

/** How the step of GitHub that brought this page here ended, taken out of the address at once. */
const takeFromAddress = (): LocalGitHubOutcome | undefined => {
  if (typeof location === "undefined") return undefined;
  const url = new URL(location.href);
  const value = url.searchParams.get(GITHUB_PARAM);
  if (value === null) return undefined;
  url.searchParams.delete(GITHUB_PARAM);
  // A reload says nothing again, and a link people copy says nothing either.
  history.replaceState(history.state, "", url);
  return OUTCOMES.find((each) => each === value);
};

/** While the server starts again (as with a new GitHub App) it answers 503: asked again meanwhile. */
const RESTART_TRIES = 30;
const RESTART_WAIT_MS = 1000;

/**
 * The server of `npx animaquill` for its settings (`/api/local/server`, see local/routes.ts of
 * `@animaquill/server`), with the fetch that gives its requests the key of binding.
 */
export function serverLocal(request: typeof fetch): LocalServerAccess {
  const change = { [REQUEST_HEADER]: "1" };
  let outcome = takeFromAddress();
  /** This page as it is now, to come back to. */
  const here = () => location.pathname + location.search;
  const post = async (path: string, body: unknown) => {
    const response = await request(`/api/local${path}`, {
      method: "POST",
      cache: "no-store",
      headers: { ...change, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw new Error(`The server answered ${response.status}`);
    }
    return response;
  };
  const ask = async (path: string, init: RequestInit = {}) => {
    const response = await request(`/api/local/server${path}`, { cache: "no-store", ...init });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw new Error(`The server answered ${response.status}`);
    }
    return response;
  };
  return {
    async read() {
      for (let tries = 1; ; tries++) {
        try {
          const response = await request("/api/local/server", { cache: "no-store" });
          if (response.status !== 503 || tries >= RESTART_TRIES) {
            if (!response.ok) {
              await response.body?.cancel().catch(() => {});
              throw new Error(`The server answered ${response.status}`);
            }
            return (await response.json()) as LocalServerState | MemberServerState;
          }
          await response.body?.cancel().catch(() => {});
        } catch (error) {
          // The server going away for a moment, as it starts again.
          if (!(error instanceof TypeError) || tries >= RESTART_TRIES) throw error;
        }
        await new Promise((done) => setTimeout(done, RESTART_WAIT_MS));
      }
    },
    async makeGitHubApp(organization) {
      const answer = (await (
        await post("/github/manifest", { organization: organization ?? "", returnTo: here() })
      ).json()) as { go: string };
      // A page of the server's own posts the manifest to GitHub: the editor's lets no form leave.
      location.assign(answer.go);
    },
    installGitHubApp() {
      location.assign(`/api/auth/github/install?returnTo=${encodeURIComponent(here())}`);
    },
    async connectGitHub() {
      const answer = (await (await post("/github/connect", { returnTo: here() })).json()) as {
        url: string;
      };
      location.assign(answer.url);
    },
    async checkInstallations() {
      await post("/github/installations", {});
    },
    async checkGitHubApp() {
      await post("/github/check", {});
    },
    async gitHubAddressChanged() {
      await post("/github/address", {});
    },
    async disconnectGitHub() {
      await post("/github/disconnect", {});
    },
    async replaceGitHubApp() {
      return ((await (await post("/github/retire", {})).json()) as { folder: string }).folder;
    },
    takeGitHubOutcome() {
      const taken = outcome;
      outcome = undefined;
      return taken;
    },
    async addPerson(login) {
      const response = await request("/api/local/server/workspace", {
        method: "POST",
        cache: "no-store",
        headers: { ...change, "content-type": "application/json" },
        body: JSON.stringify({ login }),
      });
      if (response.status === 400) {
        await response.body?.cancel().catch(() => {});
        return "invalid";
      }
      // GitHub does not have that person: not added.
      if (response.status !== 422 && !response.ok) {
        await response.body?.cancel().catch(() => {});
        throw new Error(`The server answered ${response.status}`);
      }
      const { done } = (await response.json()) as { done?: unknown };
      const known = ["added", "unchecked", "there", "missing", "notPerson"] as const;
      const found = known.find((each) => each === done);
      if (!found) throw new Error(`The server said something else: ${String(done)}`);
      return found;
    },
    removePerson: async (key) => {
      await ask(`/workspace/${encodeURIComponent(key)}`, { method: "DELETE", headers: change });
    },
    masterKey: async () => (await ask("/master-key", { method: "POST", headers: change })).text(),
    keySaved: async (fingerprint) => {
      await ask("/master-key/saved", {
        method: "POST",
        headers: { ...change, "content-type": "application/json" },
        body: JSON.stringify({ fingerprint }),
      });
    },
    removeOld: async (name) => {
      await ask(`/old/${encodeURIComponent(name)}`, { method: "DELETE", headers: change });
    },
  };
}
