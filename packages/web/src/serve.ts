import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, isAbsolute, join, relative } from "node:path";
import { SCENE_PAGE_PATH, scenePage } from "@animaquill/scene/policy";
import {
  CACHE,
  COMPOSITOR_PAGE,
  checkSites,
  siteHeaders,
  type SiteHeaders,
  type Sites,
} from "./sites.ts";

/**
 * The server of the built site in Node, for the server on people's own computer. Every site of
 * `Sites` comes to the same server, which knows which one a request is for by its `Host`, and
 * answers each with the files and the headers that site has wherever the editor is deployed
 * (`siteHeaders`): the editor's page and code, the compositor's page and code, and the scene page,
 * nothing else. It only reads files: there is nothing here that keeps anything.
 */

export interface SiteServerOptions {
  /** The folder of the built site. */
  readonly site: string;
  /**
   * The folder of the fonts that come with the editor (`files/` of `@animaquill/fonts`), served as
   * `/fonts/` of the editor's site, where the built site does not have them itself.
   */
  readonly fonts?: string | undefined;
  /** The scene page as it comes, from `@animaquill/scene/page`. */
  readonly scenePage: string;
  readonly sites: Sites;
  /**
   * Requests for none of the sites, by their `Host`, which the deployment answers itself: undefined
   * where it does not, and they get 421. The server on this computer takes its other names to the
   * editor's site this way.
   */
  readonly elsewhere?: (request: IncomingMessage, response: ServerResponse) => boolean;
}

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
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".webm": "video/webm",
  ".mp4": "video/mp4",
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

/** Where the fonts that come with the editor are, on the editor's site only. */
const FONTS_PATH = "/fonts/";

/** The headers a file of the site gets on a site. */
function headersFor(
  site: "editor" | "compositor",
  path: string,
  headers: SiteHeaders,
): Record<string, string> {
  // The files of fonts have their version in their name, and never change under it.
  const hashed = site === "editor" && (path.startsWith("/assets/") || path.startsWith(FONTS_PATH));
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

/**
 * The editor is one page: which project it has open is in its path, `/p/<id>`. Addresses under
 * `/offline` are older ones, which the editor takes to the same places.
 */
const isEditorPage = (path: string) =>
  path === "/" || path.startsWith("/p/") || path === "/offline" || path.startsWith("/offline/");

async function sendFile(
  request: IncomingMessage,
  response: ServerResponse,
  root: string,
  path: string,
  headers: Record<string, string>,
) {
  const file = join(root, path);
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
  const headers = siteHeaders(sites);
  const scene = scenePage(options.scenePage, [sites.editor]);
  return (request: IncomingMessage, response: ServerResponse): void => {
    const site = siteNamed(request.headers.host, sites);
    if (!site) {
      if (!options.elsewhere?.(request, response))
        answer(response, 421, "This server only answers for the sites of the editor");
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
      case "editor": {
        const fonts = path.startsWith(FONTS_PATH) ? options.fonts : undefined;
        void sendFile(
          request,
          response,
          fonts ?? options.site,
          fonts !== undefined
            ? path.slice(FONTS_PATH.length - 1)
            : isEditorPage(path)
              ? "/index.html"
              : path,
          headersFor("editor", path, headers),
        );
        return;
      }
    }
  };
}
