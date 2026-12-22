import { get } from "node:http";
import { LOCAL_PORT, localSites } from "@animaquill/web/sites";
import { OFFICIAL_EDITOR, originOf, type AllowedOrigins } from "./origins.ts";
import { lastOrigin } from "./state.ts";

/**
 * Which site an editor opens on for a call that needs one: the editor of `npx animaquill` where it
 * runs on this computer now, or else the site of the editor that connected last, or else the
 * official one. `ANIMAQUILL_EDITOR` or `mcp --editor` names another in place of the last two, for
 * people who have the editor on a site of their own. Always one that may connect: see `origins.ts`.
 */

export async function isAllowed(allowed: AllowedOrigins, origin: string): Promise<boolean> {
  // What `animaquill mcp allow-origin` added since this process started counts at once.
  await allowed.reload().catch(() => {});
  return allowed.has(origin);
}

/** Whether the editor of `npx animaquill` answers at a port, by the name it has. */
const answersAt = (port: number): Promise<boolean> =>
  new Promise((done) => {
    const { host } = new URL(localSites(port).editor);
    const asked = get(
      { host: "127.0.0.1", port, path: "/manifest.webmanifest", headers: { host }, timeout: 1000 },
      (response) => {
        response.resume();
        done(response.statusCode === 200);
      },
    );
    asked.on("timeout", () => asked.destroy());
    asked.on("error", () => done(false));
  });

/** The editor of `npx animaquill`, where it runs: at the port it had last, or its usual one. */
export async function runningEditor(last: string | undefined): Promise<string | undefined> {
  const before = last === undefined ? undefined : portOfLocal(last);
  for (const port of new Set([...(before === undefined ? [] : [before]), LOCAL_PORT])) {
    if (await answersAt(port)) return localSites(port).editor;
  }
  return undefined;
}

/** The port of an address of the editor of `npx animaquill`, undefined for any other site. */
function portOfLocal(origin: string): number | undefined {
  const port = Number(new URL(origin).port || 80);
  return new URL(localSites(port).editor).origin === origin ? port : undefined;
}

export interface EditorSiteOptions {
  readonly home: string;
  readonly allowed: AllowedOrigins;
  readonly editor?: string;
  readonly running?: (last: string | undefined) => Promise<string | undefined>;
}

export async function editorSite({
  home,
  allowed,
  editor,
  running = runningEditor,
}: EditorSiteOptions): Promise<string> {
  const last = await lastOrigin(home);
  const here = await running(last);
  if (here !== undefined) return here;
  const named = editor === undefined ? undefined : originOf(editor);
  // One of `npx animaquill` that does not run now would open on nothing.
  const other = last !== undefined && portOfLocal(last) === undefined ? last : undefined;
  for (const origin of [named, other]) {
    if (origin !== undefined && (await isAllowed(allowed, origin))) return origin;
  }
  return OFFICIAL_EDITOR;
}
