import { GitHubRest, type RestOptions } from "./rest.ts";

/**
 * What GitHub says of a login, as someone is put on the list of a server of one team by it, before
 * anything is written: a person's account, with the login as GitHub writes it; an account that is
 * not a person's (an organization, a bot), which never signs in; no such account; or not known, as
 * GitHub could not be asked now or limits how often (and then whoever adds goes on, told so).
 */
export type LoginOnGitHub =
  | { readonly kind: "person"; readonly login: string }
  | { readonly kind: "notPerson" }
  | { readonly kind: "missing" }
  | { readonly kind: "unknown" };

/** Not as long as the calls of saving: someone waits on the button that adds. */
const TIMEOUT_MS = 8000;

/**
 * Asks GitHub's public API of accounts (`GET /users/{login}`), with no token: what it says is
 * public, and nothing of the server or of whoever asks goes with it. Without a token GitHub
 * answers some 60 times an hour from one address, plenty for adding people by hand; past that, or
 * with GitHub away, the answer is "unknown". Never rejects.
 */
export const loginsOnGitHub =
  (options: RestOptions) =>
  async (login: string): Promise<LoginOnGitHub> => {
    const rest = new GitHubRest({ timeoutMs: TIMEOUT_MS, ...options });
    let answer;
    try {
      answer = await rest.call(`/users/${encodeURIComponent(login)}`);
    } catch {
      // GitHub could not be asked (GitHubUnavailable): whoever adds goes on, told so.
      return { kind: "unknown" };
    }
    if (answer.status === 404) return { kind: "missing" };
    const json = answer.json as { login?: unknown; type?: unknown } | undefined;
    if (answer.status !== 200 || typeof json?.login !== "string") return { kind: "unknown" };
    if (json.type !== "User") return { kind: "notPerson" };
    return { kind: "person", login: json.login };
  };
