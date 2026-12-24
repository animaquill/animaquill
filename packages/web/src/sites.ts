import { compositorFrameSource, sceneHeaders } from "@animaquill/scene/policy";

/**
 * The sites the editor runs on. Each is an origin of its own: the editor, the compositor in a frame
 * of the editor, and the scenes in frames of the compositor. Scenes and the compositor run code from
 * projects, which must not get to what the editor keeps, see docs of the scene sandbox. A deployment
 * says which sites it has, and both its server and the page take them from there.
 */
export interface Sites {
  /** The page of the editor, which keeps the projects and the keys. */
  readonly editor: string;
  /** Where the compositor is. It runs in a sandbox, with no origin of its own. */
  readonly compositor: string;
  /** Where scenes run, each on an origin of its own, so that one that hangs takes nothing along. */
  readonly scenes: readonly string[];
}

/** As many scenes as run at a time without waiting for each other. */
export const SCENE_SITES = 8;

/**
 * The port the editor has on this computer unless people say otherwise. What the browser keeps for
 * a site belongs to its origin, port and all: on another port the projects kept in the browser and
 * the keys of AI services are not there. That is why it is fixed, and why it is one few programs use.
 */
export const LOCAL_PORT = 7651;

/**
 * The names of the sites on this computer. Chrome and Edge take every name under `localhost` to be
 * this computer, without asking anybody, and count it as secure like `localhost` itself, so these
 * are as good as real sites. Each name is a site of its own, the way the deployed ones are.
 */
export const LOCAL_NAMES = {
  editor: "animaquill.localhost",
  compositor: "animaquill-sandbox.localhost",
  scene: (index: number) => `animaquill-scene-${index}.localhost`,
} as const;

/** The sites on this computer, at a port. */
export function localSites(port: number = LOCAL_PORT): Sites {
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new RangeError(`Not a port: ${port}`);
  }
  // Without the port when it is the one of http anyway, as the browser writes the origin.
  const at = (name: string) => new URL(`http://${name}:${port}`).origin;
  return {
    editor: at(LOCAL_NAMES.editor),
    compositor: at(LOCAL_NAMES.compositor),
    scenes: Array.from({ length: SCENE_SITES }, (_, index) => at(LOCAL_NAMES.scene(index))),
  };
}

/** What stands for the number of a scene in the address of the scene sites a deployment gives. */
export const SCENE_NUMBER = "{n}";

/**
 * The scene sites of a deployment, from one address with `{n}` in its name, such as
 * `https://scene-{n}.example.net`: one for each of `SCENE_SITES`, numbered from 0. Says what is
 * wrong with an address that would not make origins of their own.
 */
export function sceneSites(template: string): string[] {
  const parts = template.split(SCENE_NUMBER);
  if (parts.length !== 2) throw new Error(`Needs ${SCENE_NUMBER} once: ${template}`);
  const scenes = Array.from({ length: SCENE_SITES }, (_, index) =>
    template.replace(SCENE_NUMBER, String(index)),
  );
  // In the name of the site, not in a port or a path: anything else would be one site for all.
  for (const site of scenes) {
    let url: URL;
    try {
      url = new URL(site);
    } catch {
      throw new Error(`Not an origin: ${site}`);
    }
    if (url.origin !== site) throw new Error(`Not an origin: ${site}`);
  }
  const zero = new URL(scenes[0]!);
  const one = new URL(scenes[1]!);
  if (zero.hostname === one.hostname)
    throw new Error(`${SCENE_NUMBER} has to be in the name: ${template}`);
  return scenes;
}

/** Says what is wrong with sites that would not keep the editor apart from what projects run. */
export function checkSites(sites: Sites): void {
  const all = [sites.editor, sites.compositor, ...sites.scenes];
  for (const site of all) {
    let url: URL;
    try {
      url = new URL(site);
    } catch {
      throw new Error(`Not an origin: ${site}`);
    }
    if (url.origin !== site) throw new Error(`Not an origin: ${site}`);
  }
  if (sites.scenes.length === 0) throw new Error("Scenes need at least one site");
  // A page over HTTPS shows no frame of plain HTTP, and one of plain HTTP keeps nothing safe.
  const scheme = new URL(sites.editor).protocol;
  if (all.some((site) => new URL(site).protocol !== scheme))
    throw new Error("The editor, the compositor and every scene need the same scheme");
  if (scheme !== "https:" && scheme !== "http:")
    throw new Error(`Not a site of the web: ${sites.editor}`);
  if (new Set(all).size !== all.length) {
    throw new Error("The editor, the compositor and every scene need a site of their own");
  }
}

/**
 * Where the README of a model pack shows pictures of its repository from (GitHub's raw files, of the
 * commit installed): where the pack's files come from too. Pictures from anywhere else are not shown,
 * and open in a tab of their own when people ask for them.
 */
export const PACK_PICTURES = "https://raw.githubusercontent.com";

/**
 * The policy of the editor's page. It runs only its own scripts, and shows only the compositor in a
 * frame. It talks to any address of the web, because the browser agent talks to the AI services
 * people set up themselves, and to the relay of AI tools on this computer over a WebSocket
 * (`animaquill mcp`). Plain http is for services on this computer and on the local network, which no
 * policy can name: of a page over https, the browser lets nothing else through, and it asks people
 * first. A picture dragged in from a page may be its whole address, `data:`, which is read like one
 * of an https address and reaches nothing. Pictures come only from the page and from the READMEs of
 * model packs (`PACK_PICTURES`).
 *
 * The code editor (Monaco) writes `<style>` elements and `style=""` attributes and does not work
 * without `'unsafe-inline'` for styles. A style can still reach nothing outside, because `img-src`
 * and `font-src` stay with this site. Workers are files of this site, never blobs.
 * `'wasm-unsafe-eval'` lets WebAssembly compile, and nothing else: no `eval` of scripts. What keeps
 * the pitch of sound at other speeds (Signalsmith Stretch, in an audio worklet) is WebAssembly.
 */
export const editorPolicy = (sites: Sites): string =>
  [
    "default-src 'none'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "worker-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${PACK_PICTURES}`,
    // The short videos of the examples, and a file that was just exported, played where it says that
    // it is done. Everything else that plays is in the compositor.
    "media-src 'self' blob:",
    "font-src 'self'",
    "connect-src 'self' data: https: http: ws://localhost:* ws://127.0.0.1:*",
    "manifest-src 'self'",
    `frame-src ${sites.compositor}`,
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join("; ");

/**
 * The policy of the compositor: no network, no storage, only its own code, and only scenes in
 * frames. It runs with an opaque origin, so `'self'` means nothing to it, and its modules need CORS.
 * Without `frame-src` a scene could navigate itself anywhere.
 */
export const compositorPolicy = (sites: Sites): string =>
  [
    "default-src 'none'",
    `script-src ${sites.compositor}`,
    "img-src blob: data:",
    "media-src blob:",
    compositorFrameSource(sites.scenes),
    "base-uri 'none'",
    "form-action 'none'",
    `frame-ancestors ${sites.editor}`,
  ].join("; ");

/** The page each site has besides the editor's, which has all of them. */
export const COMPOSITOR_PAGE = "/compositor.html";

/**
 * What every site sends with its pages, by site. Where the sites are served from has to send exactly
 * this: a deployed site gets its server's configuration from it (caddyfile.ts), and the server on this
 * computer sends it as it is.
 */
export interface SiteHeaders {
  readonly editor: Readonly<Record<string, string>>;
  /** For the compositor's page and its code. */
  readonly compositor: Readonly<Record<string, string>>;
  /** For the scene page, which is all the scene sites have. */
  readonly scene: Readonly<Record<string, string>>;
}

export function siteHeaders(sites: Sites): SiteHeaders {
  checkSites(sites);
  return {
    editor: { "Content-Security-Policy": editorPolicy(sites) },
    compositor: {
      "Access-Control-Allow-Origin": "*",
      "Content-Security-Policy": compositorPolicy(sites),
    },
    scene: sceneHeaders(),
  };
}

/** Files under `/assets/` have a hash of their content in their name, so they never change. */
export const CACHE = {
  hashed: "public, max-age=31536000, immutable",
  plain: "no-cache",
} as const;
