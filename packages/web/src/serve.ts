import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Duplex } from "node:stream";
import { extname, isAbsolute, join, relative } from "node:path";
import { SCENE_PAGE_PATH, scenePage } from "@animaquill/scene/policy";
import {
  CACHE,
  COMPOSITOR_PAGE,
  checkSites,
  siteHeaders,
  sitesMeta,
  type PolicyOptions,
  type SiteHeaders,
  type Sites,
} from "./sites.ts";

/**
 * The server of the built site, for a deployment whose server is in Node: the server on people's
 * own computer, and a server of a team in Docker. Every site of `Sites` comes to the same server,
 * which knows which one a request is for by its `Host`, and answers each with the files and the
 * headers that site has wherever the editor is deployed (`siteHeaders`): the editor's page and
 * code, the compositor's page and code, and the scene page, nothing else. `/api` of the editor's
 * site, and its WebSocket, go to the backend, where there is one; never of another site.
 *
 * Behind a proxy that ends TLS, the `Host` is still the name of the site, and the scheme is the
 * proxy's: a request is matched by its host and port alone, which the sites have each of their own
 * (`checkSites` has them all on one scheme).
 */

export interface SiteServerOptions {
  /** The folder of the built site. */
  readonly site: string;
  /** The scene page as it comes, from `@animaquill/scene/page`. */
  readonly scenePage: string;
  readonly sites: Sites;
  /** Where else the editor may show pictures from, see `PolicyOptions`. */
  readonly policy?: PolicyOptions;
  /** What else the head of the editor's page has, before anything runs on it. */
  readonly head?: string;
  /**
   * What answers `/api` of the editor's site: undefined where there is nothing there yet (503), or
   * none at all (`api` not given: no `/api`, as the editor alone has none).
   */
  readonly api?: () => SiteApi | undefined;
  /**
   * Requests for none of the sites, by their `Host`, which the deployment answers itself: undefined
   * where it does not, and they get 421. The server on this computer takes its other names to the
   * editor's site this way.
   */
  readonly elsewhere?: (request: IncomingMessage, response: ServerResponse) => boolean;
}

/** What answers `/api` of the editor's site: the backend's app (`app.routing`) and its WebSocket. */
export interface SiteApi {
  request(request: IncomingMessage, response: ServerResponse): void;
  upgrade(request: IncomingMessage, socket: Duplex, head: Buffer): void;
}

export const isApi = (url: string | undefined) =>
  url === "/api" || (url?.startsWith("/api/") ?? false) || (url?.startsWith("/api?") ?? false);

/** The host and port of a `Host` header, as an origin of plain HTTP would have them, or undefined. */
export function hostOf(header: string | undefined): string | undefined {
  if (!header) return undefined;
  let url: URL;
  try {
    url = new URL(`http://${header}`);
  } catch {
    return undefined;
  }
  // Nothing but a name and a port: no user, no path, as the browser writes it.
  if (url.host !== header.toLowerCase()) return undefined;
  return url.host;
}

/** The host and port of a site, as `hostOf` writes a `Host` header that names it. */
const hostOfSite = (origin: string) => {
  const url = new URL(origin);
  const port = url.port;
  return new URL(`http://${url.hostname}${port ? `:${port}` : ""}`).host;
};

/** Which of the sites a `Host` header names, or none. */
export type SiteName = "editor" | "compositor" | "scene";

/**
 * Which of the sites a request is for, by its `Host`: names that are not one of them get nothing,
 * as a page of some other site could have its own name lead here and read the editor otherwise.
 */
export function siteNamed(header: string | undefined, sites: Sites): SiteName | undefined {
  const host = hostOf(header);
  if (host === undefined) return undefined;
  if (host === hostOfSite(sites.editor)) return "editor";
  if (host === hostOfSite(sites.compositor)) return "compositor";
  if (sites.scenes.some((scene) => hostOfSite(scene) === host)) return "scene";
  return undefined;
}

const TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".wasm": "application/wasm",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
};

/** Headers every answer has. */
const ALWAYS = { "X-Content-Type-Options": "nosniff" };

/** The path of a request, or undefined for one that is not a plain path in the site. */
export function pathOf(url: string | undefined): string | undefined {
  if (!url?.startsWith("/")) return undefined;
  let path: string;
  try {
    path = decodeURIComponent(new URL(url, "http://x").pathname);
  } catch {
    return undefined;
  }
  if (path.includes("\0") || path.includes("\\")) return undefined;
  if (path.split("/").some((part) => part === "..")) return undefined;
  return path;
}

/** The headers a file of the site gets on a site. */
function headersFor(
  site: "editor" | "compositor",
  path: string,
  headers: SiteHeaders,
): Record<string, string> {
  const hashed = site === "editor" && path.startsWith("/assets/");
  return {
    ...headers[site],
    "Cache-Control": hashed ? CACHE.hashed : CACHE.plain,
  };
}

/** Which files the compositor's site has: its page and the code, and nothing else. */
const compositorHas = (path: string) =>
  path === COMPOSITOR_PAGE || (path.startsWith("/assets/") && !path.endsWith(".map"));

/** A plain answer of a few words, as every site gives where it has nothing better. */
export function answer(
  response: ServerResponse,
  status: number,
  text: string,
  headers: Record<string, string> = {},
) {
  response.writeHead(status, {
    ...ALWAYS,
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": CACHE.plain,
    ...headers,
  });
  response.end(text);
}

/** The editor is one page: the mode and the project are in its path, see `pathOf` of the host. */
const isEditorPage = (path: string) =>
  path === "/" || path === "/offline" || /^\/(?:offline\/)?p\/[^/]+$/.test(path);

async function sendFile(
  request: IncomingMessage,
  response: ServerResponse,
  root: string,
  path: string,
  headers: Record<string, string>,
  /** What the head of the editor's page gets; only the editor's page has one. */
  head?: string,
) {
  // The page of a workroom of cloud AI, at /ai, says what it has as the editor's does.
  const aiPage = head !== undefined && path === "/ai";
  const page = head !== undefined && (isEditorPage(path) || aiPage);
  const file = join(root, aiPage ? "ai.html" : page ? "index.html" : path);
  const inside = relative(root, file);
  if (inside.startsWith("..") || isAbsolute(inside) || file.endsWith(".map")) {
    answer(response, 404, "Not found");
    return;
  }
  let size: number;
  try {
    const found = await stat(file);
    if (!found.isFile()) throw new Error("Not a file");
    size = found.size;
  } catch {
    answer(response, 404, "Not found");
    return;
  }
  if (page) {
    // The page says what it has before anything runs on it.
    let html: Buffer;
    try {
      html = Buffer.from((await readFile(file, "utf8")).replace("<head>", `<head>${head}`));
    } catch {
      answer(response, 404, "Not found");
      return;
    }
    response.writeHead(200, {
      ...ALWAYS,
      ...headers,
      "Content-Type": TYPES[".html"]!,
      "Content-Length": String(html.length),
    });
    response.end(request.method === "HEAD" ? undefined : html);
    return;
  }
  response.writeHead(200, {
    ...ALWAYS,
    ...headers,
    "Content-Type": TYPES[extname(file).toLowerCase()] ?? "application/octet-stream",
    "Content-Length": String(size),
  });
  if (request.method === "HEAD") {
    response.end();
    return;
  }
  const stream = createReadStream(file);
  stream.on("error", () => response.destroy());
  stream.pipe(response);
}

/** Checks sites a server is to answer for: as `checkSites`, and each by a host of its own. */
function checkHosts(sites: Sites): void {
  checkSites(sites);
  const hosts = [sites.editor, sites.compositor, ...sites.scenes].map(hostOfSite);
  if (new Set(hosts).size !== hosts.length)
    throw new Error("The editor, the compositor and every scene need a name or port of their own");
}

/** Answers the requests of all sites. */
export function siteHandler(options: SiteServerOptions) {
  const { sites } = options;
  checkHosts(sites);
  const headers = siteHeaders(sites, options.policy ?? {});
  const scene = scenePage(options.scenePage, [sites.editor]);
  // The page says which sites it has, which it takes the compositor and the scenes from.
  const head = `${sitesMeta(sites)}${options.head ?? ""}`;
  return (request: IncomingMessage, response: ServerResponse): void => {
    const site = siteNamed(request.headers.host, sites);
    if (!site) {
      if (!options.elsewhere?.(request, response))
        answer(response, 421, "This server only answers for the sites of the editor");
      return;
    }
    if (options.api && isApi(request.url) && site === "editor") {
      const api = options.api();
      if (api) api.request(request, response);
      else
        answer(response, 503, JSON.stringify({ error: "unavailable" }), {
          "Content-Type": "application/json; charset=utf-8",
          "Retry-After": "1",
        });
      return;
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      answer(response, 405, "Method not allowed", { Allow: "GET, HEAD" });
      return;
    }
    const path = pathOf(request.url);
    if (path === undefined) {
      answer(response, 400, "Bad request");
      return;
    }
    switch (site) {
      case "scene": {
        if (path !== SCENE_PAGE_PATH) {
          answer(response, 404, "Not found");
          return;
        }
        response.writeHead(200, {
          ...ALWAYS,
          ...headers.scene,
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": CACHE.plain,
        });
        response.end(request.method === "HEAD" ? undefined : scene);
        return;
      }
      case "compositor":
        if (!compositorHas(path)) {
          answer(response, 404, "Not found");
          return;
        }
        void sendFile(
          request,
          response,
          options.site,
          path,
          headersFor("compositor", path, headers),
        );
        return;
      case "editor":
        void sendFile(
          request,
          response,
          options.site,
          path,
          headersFor("editor", path, headers),
          head,
        );
        return;
    }
  };
}

/** Upgrades to a WebSocket: only `/api` of the editor's site, where the backend is there. */
export function siteUpgradeHandler(options: Pick<SiteServerOptions, "sites" | "api">) {
  return (request: IncomingMessage, socket: Duplex, head: Buffer): void => {
    socket.on("error", () => socket.destroy());
    const api = options.api?.();
    if (
      siteNamed(request.headers.host, options.sites) !== "editor" ||
      !isApi(request.url) ||
      !api
    ) {
      socket.end("HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
      return;
    }
    api.upgrade(request, socket, head);
  };
}
