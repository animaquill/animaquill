import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { SYNC_CLOSE, SYNC_LIMITS, SYNC_MESSAGE_BYTES } from "@animaquill/host/sync";
import type { FastifyInstance } from "fastify";
import { AI_SYNC_SUBPROTOCOL } from "@animaquill/tools/ai-page";
import { WebSocketServer, type WebSocket } from "ws";
import type { Accounts } from "../auth/accounts.ts";
import type { SessionCredentials } from "../auth/credentials.ts";
import {
  grantOfProtocols,
  offeredProtocols,
  type Granted,
  type SecretWatch,
} from "../auth/grants.ts";
import { clientOf, Limits } from "../auth/limits.ts";
import { describeError } from "../database.ts";
import type { TrustedProxies } from "../proxies.ts";
import { hashOf } from "../seal.ts";
import type { SyncHub } from "./hub.ts";

/**
 * The WebSocket of syncing, `/api/sync`, which the gateway sends here like the rest of /api. Only
 * pages of this site get one, signed in: the browser sends the session cookie and the Origin with
 * the request for it, and nothing else can be checked, as a page cannot add a header of its own to
 * it. Then it is the protocol of `SyncHub`.
 *
 * A connection that stops answering is let go: every half a minute the platform pings it, as the
 * WebSocket protocol does, which browsers answer by themselves, see `heartbeat`.
 */

export const SYNC_PATH = "/api/sync";
/** How often a connection is asked whether it is still there. */
const PING_MS = 30_000;
/** How often whoever is on a connection is looked up again: signing out elsewhere ends it. */
const SESSION_MS = 5 * 60_000;
/**
 * A connection that does not take what it is sent is let go before it takes the memory. The hub
 * puts no more into a socket than it takes, see `Outbox`: this is only where that goes wrong.
 */
const MOST_BUFFERED = 2 * SYNC_LIMITS.state;

/** What the heartbeat needs of a WebSocket. */
export interface Pinged {
  readonly bufferedAmount: number;
  ping(): void;
  terminate(): void;
}

/**
 * Lets go of the connections that did not answer since the last time, and asks the others again. One
 * that still takes in what it was sent, however slowly, is there: the answer to the ping waits
 * behind that, and a large project gets through a slow line.
 */
export function heartbeat(
  sockets: Iterable<Pinged>,
  alive: WeakSet<Pinged>,
  left: WeakMap<Pinged, number>,
): void {
  for (const socket of sockets) {
    const now = socket.bufferedAmount;
    const isMoving = now > 0 && now < (left.get(socket) ?? Number.POSITIVE_INFINITY);
    left.set(socket, now > 0 ? now : Number.POSITIVE_INFINITY);
    if (!alive.has(socket) && !isMoving) {
      socket.terminate();
      continue;
    }
    alive.delete(socket);
    socket.ping();
  }
}

export interface SyncSocketOptions {
  readonly origin: string;
  /** Undefined while nobody can sign in, or the database is not there yet. */
  readonly accounts: () => Accounts | undefined;
  /** How the browser shows its session, see auth/credentials.ts. */
  readonly credentials: SessionCredentials;
  readonly hub: () => SyncHub | undefined;
  readonly proxies: TrustedProxies;
  /**
   * The grants of workrooms of cloud AI, whose pages sync their project with one in place of a
   * session (auth/grants.ts): none unless said, and then a connection with one is refused.
   */
  readonly grants?: {
    /** The grant, where it works now: as `findGrant`, not kept from one request to the next. */
    find(value: string): Promise<Granted | "unavailable" | undefined>;
    readonly watch: SecretWatch;
  };
  readonly now?: () => number;
}

/** The address of the browser, as the gateway says it where it is the gateway that asks. */
const addressOf = (request: IncomingMessage, proxies: TrustedProxies): string => {
  const peer = request.socket.remoteAddress ?? "";
  const forwarded = request.headers["x-forwarded-for"];
  if (!proxies.trusts(peer) || typeof forwarded !== "string") return peer;
  return forwarded.split(",").at(-1)?.trim() || peer;
};

/** Answers a request for a WebSocket without one. */
const refuse = (socket: Duplex, status: number, text: string) => {
  socket.write(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  socket.destroy();
};

/** What takes the upgrade of a request to a WebSocket, as Node's `upgrade` event has it. */
export type UpgradeHandler = (request: IncomingMessage, socket: Duplex, head: Buffer) => void;

const upgrades = new WeakMap<FastifyInstance, UpgradeHandler>();
/** The other WebSockets of an app, by their path, see `socketRoute`. */
const routes = new WeakMap<FastifyInstance, Map<string, UpgradeHandler>>();

/**
 * Another WebSocket of the app at a path of its own under /api, as those of cloud AI: the upgrade
 * that `syncSocket` takes hands it the requests for that path. Each checks for itself who it is.
 */
export const socketRoute = (app: FastifyInstance, path: string, handler: UpgradeHandler) => {
  let paths = routes.get(app);
  if (!paths) routes.set(app, (paths = new Map()));
  if (paths.has(path)) throw new Error(`a WebSocket at ${path} is there already`);
  paths.set(path, handler);
};

/**
 * The upgrades of an app, for a server that is not the app's own: the backend of `npx animaquill`
 * has its HTTP servers, and hands Fastify the requests of the editor's site (`app.routing`) and
 * this the upgrades. Undefined before `syncSocket` ran on it.
 */
export const upgradeOf = (app: FastifyInstance): UpgradeHandler | undefined => upgrades.get(app);

export function syncSocket(app: FastifyInstance, options: SyncSocketOptions): void {
  const { origin, accounts, credentials, hub, proxies } = options;
  const now = options.now ?? Date.now;
  const { socketProtocol } = credentials;
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: SYNC_MESSAGE_BYTES,
    perMessageDeflate: false,
    // Only where part of the session comes in Sec-WebSocket-Protocol, see auth/credentials.ts:
    // without, ws would answer with the first the page offers.
    // The page of a workroom of cloud AI offers its grant as a subprotocol: never answered with,
    // only the protocol of syncing is. Without, as before: where part of the session comes in
    // Sec-WebSocket-Protocol, see auth/credentials.ts, what that says; otherwise the first offered.
    handleProtocols: (offered: Set<string>) => {
      if (grantOfProtocols([...offered]) !== undefined)
        return offered.has(AI_SYNC_SUBPROTOCOL) ? AI_SYNC_SUBPROTOCOL : false;
      if (socketProtocol) return socketProtocol(offered);
      return offered.values().next().value ?? false;
    },
  });
  /** Connections that start, by address, or by session where the address says nothing. */
  const starts = new Limits({ perClient: 120, perOwn: 60, ceiling: 3000 }, 10 * 60_000, now);
  const alive = new WeakSet<Pinged>();
  const left = new WeakMap<Pinged, number>();
  const sockets = new Set<WebSocket>();

  const pinger = setInterval(() => heartbeat(sockets, alive, left), PING_MS);
  pinger.unref?.();

  const accept = (socket: WebSocket, request: IncomingMessage) => {
    sockets.add(socket);
    alive.add(socket);
    socket.on("pong", () => alive.add(socket));
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => socket.terminate());
    return request;
  };

  /** Closes a WebSocket at once, saying why: the editor knows what to do about each. */
  const closeWith = (socket: WebSocket, code: number, reason: string) => {
    socket.close(code, reason);
    setTimeout(() => socket.terminate(), 5000).unref?.();
  };

  const upgrade = async (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    if (url.pathname !== SYNC_PATH) {
      const other = routes.get(app)?.get(url.pathname);
      if (other) other(request, socket, head);
      else refuse(socket, 404, "Not Found");
      return;
    }
    if (request.headers.origin !== origin) {
      app.log.warn({ origin: request.headers.origin ?? null }, "a sync connection from elsewhere");
      refuse(socket, 403, "Forbidden");
      return;
    }
    // The page of a workroom of cloud AI, with its grant in place of a session.
    const grantValue = grantOfProtocols(offeredProtocols(request.headers));
    if (grantValue !== undefined) {
      await upgradeGranted(request, socket, head, grantValue);
      return;
    }
    // Where the subprotocol says part of the session, one without the protocol of syncing among
    // them is no connection of an editor: refused before anything of it is looked at.
    if (socketProtocol) {
      const offered = new Set(
        (request.headers["sec-websocket-protocol"] ?? "")
          .split(",")
          .map((part) => part.trim())
          .filter(Boolean),
      );
      if (socketProtocol(offered) === false) {
        refuse(socket, 400, "Bad Request");
        return;
      }
    }
    const session = credentials.sessionOf(request);
    const own =
      session === undefined ? undefined : hashOf(session).toString("base64url").slice(0, 22);
    if (!starts.take(clientOf(addressOf(request, proxies)), own)) {
      refuse(socket, 429, "Too Many Requests");
      return;
    }
    const work = accounts();
    const sync = hub();
    let userId: string | undefined;
    try {
      userId = work && session ? (await work.session(session))?.userId : undefined;
    } catch (error) {
      app.log.warn({ err: describeError(error) }, "who is syncing could not be found out");
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      accept(ws, request);
      if (!work || !sync) {
        closeWith(ws, SYNC_CLOSE.unavailable, "not ready");
        return;
      }
      if (!session || !userId) {
        closeWith(ws, SYNC_CLOSE.signedOut, "not signed in");
        return;
      }
      const sessionHash = hashOf(session).toString("base64url");
      const connection = sync.open(
        {
          send: (data) => {
            if (ws.readyState !== ws.OPEN) return;
            if (ws.bufferedAmount > MOST_BUFFERED) {
              closeWith(ws, SYNC_CLOSE.tooMany, "too slow");
              return;
            }
            ws.send(data);
          },
          close: (code, reason) => closeWith(ws, code, reason),
          // Nothing more is read while what came is taken in: the browser waits, not the memory.
          pause: () => ws.pause(),
          resume: () => ws.resume(),
          buffered: () => ws.bufferedAmount,
        },
        { userId, session: sessionHash },
      );
      // Signing out elsewhere, being disabled, or the session running out, ends the connection too.
      const recheck = () =>
        void work.session(session).then(
          (still) => {
            if (!still) closeWith(ws, SYNC_CLOSE.signedOut, "signed out");
          },
          () => {},
        );
      // Once more now: what ended the person's connections a moment ago, after the session was
      // looked up above, did not find this one yet.
      recheck();
      const check = setInterval(recheck, SESSION_MS);
      check.unref?.();
      ws.on("message", (data, isBinary) => {
        alive.add(ws);
        if (!isBinary) {
          closeWith(ws, SYNC_CLOSE.protocol, "binary messages only");
          return;
        }
        const bytes = Array.isArray(data)
          ? Buffer.concat(data)
          : data instanceof ArrayBuffer
            ? Buffer.from(data)
            : data;
        connection.receive(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
      });
      ws.on("close", () => {
        clearInterval(check);
        connection.closed();
      });
    });
  };

  /** A connection that hands its messages to the hub, and is closed as the hub says. */
  const peerOf = (ws: WebSocket) => ({
    send: (data: Uint8Array) => {
      if (ws.readyState !== ws.OPEN) return;
      if (ws.bufferedAmount > MOST_BUFFERED) {
        closeWith(ws, SYNC_CLOSE.tooMany, "too slow");
        return;
      }
      ws.send(data);
    },
    close: (code: number, reason: string) => closeWith(ws, code, reason),
    // Nothing more is read while what came is taken in: the browser waits, not the memory.
    pause: () => ws.pause(),
    resume: () => ws.resume(),
    buffered: () => ws.bufferedAmount,
  });

  /** Hands what comes to the hub, binary only. */
  const receiveInto = (ws: WebSocket, connection: { receive(data: Uint8Array): void }) =>
    ws.on("message", (data, isBinary) => {
      alive.add(ws);
      if (!isBinary) {
        closeWith(ws, SYNC_CLOSE.protocol, "binary messages only");
        return;
      }
      const bytes = Array.isArray(data)
        ? Buffer.concat(data)
        : data instanceof ArrayBuffer
          ? Buffer.from(data)
          : data;
      connection.receive(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    });

  /**
   * The sync of the page of a workroom (auth/grants.ts): as its person, on the projects of the
   * grant only (the hub's hello sees to that), as a session of its own, which ends as soon as the
   * grant does not work any more.
   */
  const upgradeGranted = async (
    request: IncomingMessage,
    socket: Duplex,
    head: Buffer,
    value: string,
  ) => {
    const grants = options.grants;
    if (!offeredProtocols(request.headers).includes(AI_SYNC_SUBPROTOCOL) || !grants) {
      refuse(socket, 400, "Bad Request");
      return;
    }
    if (!starts.take(clientOf(addressOf(request, proxies)), undefined)) {
      refuse(socket, 429, "Too Many Requests");
      return;
    }
    let found: Granted | "unavailable" | undefined;
    try {
      found = await grants.find(value);
    } catch (error) {
      app.log.warn({ err: describeError(error) }, "a grant could not be looked up");
      found = "unavailable";
    }
    const sync = hub();
    wss.handleUpgrade(request, socket, head, (ws) => {
      accept(ws, request);
      if (!sync || found === "unavailable") {
        closeWith(ws, SYNC_CLOSE.unavailable, "not ready");
        return;
      }
      if (!found) {
        closeWith(ws, SYNC_CLOSE.signedOut, "not signed in");
        return;
      }
      const { room } = found;
      const connection = sync.open(peerOf(ws), {
        userId: room.userId,
        // What it is known by, as a session: the workroom's, which nothing signs out of.
        session: `aiw:${room.workroom}`,
        grant: { workroom: room.workroom, projects: found.projects },
      });
      const projects = found.projects;
      const unwatch = grants.watch.add(room.userId, async () => {
        if ((await projects()).length === 0) closeWith(ws, SYNC_CLOSE.signedOut, "signed out");
      });
      receiveInto(ws, connection);
      ws.on("close", () => {
        unwatch();
        connection.closed();
      });
    });
  };

  const onUpgrade: UpgradeHandler = (request, socket, head) => {
    socket.on("error", () => socket.destroy());
    upgrade(request, socket, head).catch((error: unknown) => {
      app.log.error({ err: describeError(error) }, "a sync connection failed");
      socket.destroy();
    });
  };
  upgrades.set(app, onUpgrade);
  app.server.on("upgrade", onUpgrade);

  app.addHook("onClose", async () => {
    clearInterval(pinger);
    hub()?.stop();
    for (const socket of sockets)
      closeWith(socket, SYNC_CLOSE.unavailable, "the platform is stopping");
    await new Promise<void>((resolve) => wss.close(() => resolve()));
  });
}
