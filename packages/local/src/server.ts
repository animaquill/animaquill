import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { BACK_PATHS } from "@animaquill/server/local/github-paths.ts";
import {
  answer,
  hostOf,
  isApi,
  pathOf,
  siteHandler,
  siteNamed,
  siteUpgradeHandler,
  type SiteApi,
} from "@animaquill/web/serve";
import { localSites, type Sites } from "@animaquill/web/sites";

export { pathOf };

/**
 * The server of the editor on this computer, or of a team's (`--listen`): the files of the built
 * site, each site with the headers it has wherever the editor is deployed, by `siteHandler` of
 * `@animaquill/web/serve`. On this computer every site is a name under `localhost` at the same
 * port, and the other names of this computer lead to the editor's.
 */

export interface LocalServerOptions {
  /** The folder of the built site. */
  readonly site: string;
  /** The scene page as it comes, from `@animaquill/scene/page`. */
  readonly scenePage: string;
  readonly port: number;
  /**
   * The sites, where they are not those of this computer at `port` (`localSites`): the ones a
   * team's server is given (`--listen`, see backend/listen.ts), which people reach through a proxy
   * of their own, or straight at `port`.
   */
  readonly sites?: Sites | undefined;
  /**
   * The backend of this computer, where it runs with the editor (backend/run.ts): `/api` of the
   * editor's site goes to it, and the upgrades to a WebSocket there. Undefined while it is not
   * there yet, as it starts. Without it, as with `--offline`, there is no `/api`.
   */
  readonly backend?: () => LocalApi | undefined;
  /**
   * Where to listen besides this computer's loopback addresses, for a team (`--listen`, see
   * backend/listen.ts): an address of this computer, `0.0.0.0` for all of them. Only the loopback
   * addresses unless said. The page then says that people sign in through GitHub (`BACKEND_META`).
   */
  readonly listen?: string | undefined;
}

/** What answers `/api` of the editor's site: the server's app (`app.routing`) and its WebSocket. */
export type LocalApi = SiteApi;

/**
 * The mark of the editor's page that says a backend is there, see `main.ts`: "local", for the person
 * of this computer, who signs in from its terminal; "listen", for a team, who sign in through GitHub.
 */
export const backendMeta = (kind: "local" | "listen") =>
  `<meta name="animaquill-backend" content="${kind}">`;
export const BACKEND_META = backendMeta("local");

/** Which of the sites a request is for, by its `Host`. */
export type Destination =
  | { readonly site: "editor" | "compositor" | "scene" }
  /** This computer by another name, such as `localhost`, which leads to the editor. */
  | { readonly site: "loopback" };

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Whether the sites are those of this computer (`localSites`), at some port. */
export const isLocal = (sites: Sites): boolean => {
  const port = Number(new URL(sites.editor).port || 80);
  const local = localSites(port);
  return (
    sites.editor === local.editor &&
    sites.compositor === local.compositor &&
    sites.scenes.length === local.scenes.length &&
    sites.scenes.every((scene, index) => scene === local.scenes[index])
  );
};

/**
 * Where a request goes, or nowhere. Names that are not ours get nothing: a page of some other site
 * could have its own name lead to this computer and read the editor from there otherwise. The
 * other names of this computer only where the sites are this computer's.
 */
export function destinationOf(host: string | undefined, sites: Sites): Destination | undefined {
  const site = siteNamed(host, sites);
  if (site) return { site };
  const found = hostOf(host);
  if (found === undefined || !isLocal(sites)) return undefined;
  const url = new URL(`http://${found}`);
  const port = new URL(sites.editor).port;
  if (LOOPBACK.has(url.hostname) && url.port === port) return { site: "loopback" };
  return undefined;
}

/**
 * The other names of this computer (`localhost`, 127.0.0.1): they lead to the editor's site, as
 * only the editor's own name gets its storage. With the backend, GitHub's way back on 127.0.0.1
 * (see local/github.ts of `@animaquill/server`) goes on to the route of the editor's site it stands
 * for, with the query as it came, and nothing else: it never answers anything of the API itself,
 * nor knows of sessions.
 */
function loopbackHandler(options: LocalServerOptions, sites: Sites) {
  return (request: IncomingMessage, response: ServerResponse): boolean => {
    if (destinationOf(request.headers.host, sites)?.site !== "loopback") return false;
    if (options.backend) {
      const { pathname, search } = new URL(request.url ?? "/", "http://x");
      const way = Object.values(BACK_PATHS).find((each) => each.at === pathname);
      if (way) {
        if (request.method !== "GET" || search.length > 8192) {
          answer(response, 400, "Bad request");
          return true;
        }
        answer(response, 303, "See the editor", {
          Location: `${sites.editor}${way.to}${search}`,
          "Cache-Control": "no-store",
          "Referrer-Policy": "no-referrer",
        });
        return true;
      }
      // Only the editor's own name: the others of this computer lead there, never in place.
      if (isApi(request.url)) {
        answer(response, 421, "The API answers only on the editor's site");
        return true;
      }
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      answer(response, 405, "Method not allowed", { Allow: "GET, HEAD" });
      return true;
    }
    if (pathOf(request.url) === undefined) {
      answer(response, 400, "Bad request");
      return true;
    }
    // Only the path and the query: an address like `//elsewhere/` must not lead elsewhere.
    const { pathname, search } = new URL(request.url ?? "/", "http://x");
    const target = `${sites.editor}${pathname}${search}`;
    answer(response, 302, `See ${target}`, { Location: target });
    return true;
  };
}

/** Answers the requests of all sites. */
export function localHandler(
  options: LocalServerOptions,
  sites: Sites = options.sites ?? localSites(options.port),
) {
  return siteHandler({
    site: options.site,
    scenePage: options.scenePage,
    sites,
    // With the backend, the picture of the account of GitHub people connect, as the account shows it.
    policy: options.backend ? { images: ["https://avatars.githubusercontent.com"] } : {},
    ...(options.backend && {
      head: backendMeta(options.listen === undefined ? "local" : "listen"),
      api: options.backend,
    }),
    elsewhere: loopbackHandler(options, sites),
  });
}

/** Upgrades to a WebSocket: only `/api` of the editor's site, where the backend is there. */
export function upgradeHandler(
  options: LocalServerOptions,
  sites: Sites = options.sites ?? localSites(options.port),
) {
  return siteUpgradeHandler({ sites, ...(options.backend && { api: options.backend }) });
}

/** The port is taken, by another program or another copy of this one. */
export class PortInUse extends Error {
  // Written out, so that Node runs this file as it is, as the tests of the command line do.
  readonly port: number;

  constructor(port: number) {
    super(`Port ${port} is in use`);
    this.port = port;
  }
}

export interface LocalServer {
  readonly sites: Sites;
  /** Takes no new connections; those there go on until `close`. */
  stopTaking(): void;
  close(): Promise<void>;
}

/** Errors that only say this computer has no IPv6 loopback. */
const NO_ADDRESS = new Set(["EADDRNOTAVAIL", "EAFNOSUPPORT"]);

function listen(server: Server, port: number, address: string): Promise<boolean> {
  return new Promise((done, fail) => {
    const failed = (error: NodeJS.ErrnoException) => {
      server.off("listening", listening);
      if (error.code === "EADDRINUSE") fail(new PortInUse(port));
      else if (address === "::1" && error.code && NO_ADDRESS.has(error.code)) done(false);
      else fail(error);
    };
    const listening = () => {
      server.off("error", failed);
      done(true);
    };
    server.once("error", failed);
    server.once("listening", listening);
    server.listen({ port, host: address, exclusive: true });
  });
}

const closeAll = (servers: readonly Server[]) =>
  Promise.all(
    servers.map(
      (server) =>
        new Promise<void>((done) => {
          server.closeAllConnections();
          server.close(() => done());
        }),
    ),
  ).then(() => undefined);

/**
 * The addresses to listen on: this computer's loopback ones, and where people say, that one too.
 * An address that takes in a loopback one (`0.0.0.0`, `::`) is in place of it, as both cannot be
 * listened on at once.
 */
export function addressesOf(given: string | undefined): readonly string[] {
  if (given === undefined || given === "127.0.0.1") return ["127.0.0.1", "::1"];
  if (given === "::") return ["::"];
  if (given === "0.0.0.0") return ["0.0.0.0", "::1"];
  if (given === "::1") return ["127.0.0.1", "::1"];
  return [given, "127.0.0.1", "::1"];
}

/**
 * Starts the server on the loopback addresses of this computer, and nowhere else unless said
 * (`listen`). Browsers take names under `localhost` to either loopback, so it listens on both, and
 * fails when either is taken: what answers there would get the editor's storage.
 */
export async function startLocalServer(options: LocalServerOptions): Promise<LocalServer> {
  const sites = options.sites ?? localSites(options.port);
  const handler = localHandler(options, sites);
  const servers: Server[] = [];
  try {
    for (const address of addressesOf(options.listen)) {
      const server = createServer(handler);
      server.on("upgrade", upgradeHandler(options, sites));
      if (await listen(server, options.port, address)) servers.push(server);
    }
  } catch (error) {
    await closeAll(servers);
    throw error;
  }
  return {
    sites,
    stopTaking: () => {
      for (const server of servers) server.close();
    },
    close: () => closeAll(servers),
  };
}
