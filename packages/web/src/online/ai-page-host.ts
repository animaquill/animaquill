import type { AccountAccess, AccountSnapshot, Host } from "@animaquill/host";
import { browserCloud, browserLfs, createOnlineHost } from "@animaquill/host/browser";
import { aiSyncProtocols } from "@animaquill/tools/ai-page";
import { REQUEST_HEADER } from "./headers.ts";

/**
 * The host of the page of a workroom of cloud AI (`/ai`): the online host, narrowed to what the
 * page needs of its project, all of it with the grant of the workroom, which the backend lets only
 * there (auth/grants.ts of the server): syncing it, and the files of its assets. No account (the
 * page never asks who is signed in), no settings, keys or conversations, no relay of AI services, no
 * reports, no list of projects but its own: the grant reaches nothing else, and the page asks for
 * nothing else either.
 */

/** Whose the workroom is, and its project, as the backend says it to the grant. */
export interface AiPageWho {
  readonly workroom: string;
  readonly owner: { readonly id: string; readonly name: string };
  readonly project: { readonly id: string; readonly name: string };
}

/** Requests with the grant, which never goes in an address. */
export const grantFetch =
  (grant: string, base: typeof fetch = fetch): typeof fetch =>
  (input, init) => {
    const headers = new Headers(init?.headers);
    headers.set("authorization", `Bearer ${grant}`);
    return base(input, { ...init, headers, credentials: "omit" });
  };

/** Asks the backend whose the workroom of the grant is. */
export async function aiPageWho(grant: string): Promise<AiPageWho> {
  const response = await grantFetch(grant)("/api/ai/page/me", { cache: "no-store" });
  if (!response.ok) throw new Error(`The server answered ${response.status}`);
  return (await response.json()) as AiPageWho;
}

export interface AiPageHostOptions {
  readonly grant: string;
  /** The editor's site, which the project is on. */
  readonly editor: string;
  readonly who: AiPageWho;
}

/**
 * The person whose workroom it is, as the page goes by them, from what the backend said to the
 * grant: always signed in, and nothing is ever asked of the account, nor can anyone sign in or out
 * here.
 */
function grantedAccount(who: AiPageWho): AccountAccess {
  const snapshot: AccountSnapshot = {
    status: "signedIn",
    id: who.owner.id,
    name: who.owner.name,
    appInstalled: false,
    repositories: "none",
  };
  return {
    subscribe: () => () => {},
    getSnapshot: () => snapshot,
    refresh: async () => {},
    takeOutcome: () => undefined,
    signIn: () => {},
    installApp: () => {},
    signOut: async () => {},
  };
}

export function aiPageHost({ grant, editor, who }: AiPageHostOptions): Host {
  const api = (path: string) => `/api${path}`;
  const request = grantFetch(grant);
  const cloud = browserCloud({
    platform: editor,
    syncUrl: () => {
      const url = new URL("/api/sync", location.href);
      url.protocol = url.protocol === "http:" ? "ws:" : "wss:";
      return url.href;
    },
    syncProtocols: () => aiSyncProtocols(grant),
    // Only its own: the grant has no list.
    list: async () => [{ id: who.project.id, name: who.project.name, updatedAt: Date.now() }],
    lfs: browserLfs({ api, changeHeaders: { [REQUEST_HEADER]: "1" }, fetch: request }),
  });
  const host = createOnlineHost({
    backend: location.host,
    account: who.owner.id,
    parts: { cloud, account: grantedAccount(who) },
  });
  // Its address stays /ai: the project is the grant's, and a reload is the keeper's to do.
  return { ...host, address: { read: () => undefined, write: () => {} } };
}
