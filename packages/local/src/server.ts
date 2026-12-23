import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { RELAY_PATH } from "@animaquill/host/ai-relay";
import { answer, hostOf, pathOf, siteHandler, siteNamed } from "@animaquill/web/serve";
import { localSites, type Sites } from "@animaquill/web/sites";
import type { AiRelayOptions, AiRelayServer } from "./ai-relay/relay.ts";

/**
 * The server of the editor on this computer: the files of the built site, each site with the
 * headers it has wherever the editor is deployed, by `siteHandler` of `@animaquill/web/serve`.
 * Every site is a name under `localhost` at the same port, and the other names of this computer
 * lead to the editor's. The editor's name has the relay of AI services besides (ai-relay/relay.ts),
 * and no other name does: scenes and the compositor are other people's code.
 */

export interface LocalServerOptions {
  /** The folder of the built site. */
  readonly site: string;
  /** The folder of the fonts that come with the editor, see `SiteServerOptions.fonts`. */
  readonly fonts?: string | undefined;
  /** The scene page as it comes, from `@animaquill/scene/page`. */
  readonly scenePage: string;
  readonly port: number;
  /** The proxy for the relay of AI services, and what tests change of it. */
  readonly relay?: Omit<AiRelayOptions, "origin">;
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Whether a `Host` header is this computer by another name than those of the sites, at the port. */
export function isLoopback(host: string | undefined, sites: Sites): boolean {
  const found = hostOf(host);
  if (found === undefined) return false;
  const url = new URL(`http://${found}`);
  return LOOPBACK.has(url.hostname) && url.port === new URL(sites.editor).port;
}

/**
 * The other names of this computer (`localhost`, 127.0.0.1) lead to the editor's site, as only the
 * editor's own name gets its storage.
 */
function loopbackHandler(sites: Sites) {
  return (request: IncomingMessage, response: ServerResponse): boolean => {
    if (!isLoopback(request.headers.host, sites)) return false;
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
export function localHandler({ site, fonts, scenePage, port, relay: options }: LocalServerOptions) {
  const sites = localSites(port);
  const files = siteHandler({ site, fonts, scenePage, sites, elsewhere: loopbackHandler(sites) });
  // Loaded for the first request to it: most days it has none, and the editor starts sooner.
  let relay: Promise<AiRelayServer> | undefined;
  const loaded = () =>
    (relay ??= import("./ai-relay/relay.ts").then(({ createAiRelay }) =>
      createAiRelay({ ...options, origin: sites.editor }),
    ));
  const handler = (request: IncomingMessage, response: ServerResponse) => {
    const isRelay =
      request.url?.startsWith(RELAY_PATH) === true &&
      siteNamed(request.headers.host, sites) === "editor";
    if (isRelay) void loaded().then((ready) => ready.handle(request, response));
    else files(request, response);
  };
  return { handler, close: () => relay?.then((ready) => ready.close()) };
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
 * Starts the server on the loopback addresses of this computer, and nowhere else. Browsers take
 * names under `localhost` to either loopback, so it listens on both, and fails when either is
 * taken: what answers there would get the editor's storage.
 */
export async function startLocalServer(options: LocalServerOptions): Promise<LocalServer> {
  const { handler, close: closeHandler } = localHandler(options);
  const servers: Server[] = [];
  try {
    for (const address of ["127.0.0.1", "::1"]) {
      const server = createServer(handler);
      if (await listen(server, options.port, address)) servers.push(server);
    }
  } catch (error) {
    await closeAll(servers);
    throw error;
  }
  return {
    sites: localSites(options.port),
    close: async () => {
      await closeAll(servers);
      await closeHandler();
    },
  };
}
