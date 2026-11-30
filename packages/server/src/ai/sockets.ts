import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import {
  AI_CLOSE,
  AI_MAX_BYTES,
  AI_PAGE_PATH,
  AI_PAGE_SUBPROTOCOL,
  AI_RELAY_PATH,
  fromAiPage,
  readAiMessage,
  toAiRelay,
} from "@animaquill/tools/ai-page";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { WebSocketServer, type RawData, type WebSocket } from "ws";
import {
  findGrant,
  grantOfProtocols,
  offeredProtocols,
  secretCarried,
  type SecretWatch,
} from "../auth/grants.ts";
import { clientOf, Limits } from "../auth/limits.ts";
import { describeError, type Db } from "../database.ts";
import type { TrustedProxies } from "../proxies.ts";
import { projects, users } from "../schema.ts";
import { socketRoute } from "../sync/socket.ts";
import type { AiRelay } from "./relay.ts";
import { isSecret } from "./secrets.ts";
import type { Workrooms } from "./workrooms.ts";

/**
 * The two WebSockets of the relay of cloud AI (ai/relay.ts), and what the page of a workroom asks of
 * it over HTTP:
 *
 * - `/api/ai/page`: the page of a workroom, from a page of this site (`Origin`), with its grant as
 *   a subprotocol beside `aq-ai-page-1`, which is all it is answered with;
 * - `/api/ai/relay`: `animaquill mcp --task`, with its task's token in `Authorization: Bearer`. Never
 *   from a page: a request that says where it comes from (`Origin`), as every browser's does, is
 *   refused, so that no page anywhere reaches it, whatever it has.
 * - `GET /api/ai/page/me` (a grant): whose the workroom is and its project, for the page, which
 *   asks nothing of the account.
 *
 * Neither takes a session, and neither takes the other's secret.
 */

export interface AiSocketsOptions {
  readonly origin: string;
  readonly workrooms: () => Workrooms | undefined;
  readonly db: () => Db | undefined;
  readonly relay: AiRelay;
  readonly watch: SecretWatch;
  readonly proxies: TrustedProxies;
  readonly now?: (() => number) | undefined;
}

/** How often a connection is asked whether it is still there. */
const PING_MS = 30_000;

const refuse = (socket: Duplex, status: number, text: string) => {
  socket.write(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  socket.destroy();
};

const textOf = (data: RawData): string =>
  Array.isArray(data)
    ? Buffer.concat(data).toString("utf8")
    : Buffer.from(data as ArrayBuffer).toString("utf8");

const addressOf = (request: IncomingMessage, proxies: TrustedProxies): string => {
  const peer = request.socket.remoteAddress ?? "";
  const forwarded = request.headers["x-forwarded-for"];
  if (!proxies.trusts(peer) || typeof forwarded !== "string") return peer;
  return forwarded.split(",").at(-1)?.trim() || peer;
};

export function aiSockets(app: FastifyInstance, options: AiSocketsOptions): void {
  const { origin, relay, watch, proxies } = options;
  const now = options.now ?? Date.now;
  const starts = new Limits({ perClient: 120, perOwn: 60, ceiling: 3000 }, 10 * 60_000, now);
  const sockets = new Set<WebSocket>();
  const alive = new WeakSet<WebSocket>();
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: AI_MAX_BYTES,
    perMessageDeflate: false,
    // The grant is offered, never answered with: only the protocol of the page is.
    handleProtocols: (offered: Set<string>) =>
      offered.has(AI_PAGE_SUBPROTOCOL) ? AI_PAGE_SUBPROTOCOL : false,
  });
  const pinger = setInterval(() => {
    for (const socket of sockets) {
      if (!alive.has(socket)) {
        socket.terminate();
        continue;
      }
      alive.delete(socket);
      socket.ping();
    }
  }, PING_MS);
  pinger.unref?.();

  const accept = (ws: WebSocket) => {
    sockets.add(ws);
    alive.add(ws);
    ws.on("pong", () => alive.add(ws));
    ws.on("close", () => sockets.delete(ws));
    ws.on("error", () => ws.terminate());
  };
  const closeWith = (ws: WebSocket, code: number, reason: string) => {
    ws.close(code, reason);
    setTimeout(() => ws.terminate(), 5000).unref?.();
  };
  const sendTo = (ws: WebSocket) => (message: unknown) => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(message));
  };

  // The page of a workroom.
  socketRoute(app, AI_PAGE_PATH, (request, socket, head) => {
    socket.on("error", () => socket.destroy());
    void (async () => {
      if (request.headers.origin !== origin) {
        refuse(socket, 403, "Forbidden");
        return;
      }
      const offered = offeredProtocols(request.headers);
      const value = grantOfProtocols(offered);
      if (value === undefined || !offered.includes(AI_PAGE_SUBPROTOCOL)) {
        refuse(socket, 400, "Bad Request");
        return;
      }
      if (!starts.take(clientOf(addressOf(request, proxies)), undefined)) {
        refuse(socket, 429, "Too Many Requests");
        return;
      }
      const workrooms = options.workrooms();
      const found = await findGrant(value, workrooms, false);
      if (found === "unavailable" || !workrooms) {
        refuse(socket, 503, "Service Unavailable");
        return;
      }
      if (!found) {
        refuse(socket, 401, "Unauthorized");
        return;
      }
      const { room } = found;
      const tasks = await workrooms.activeTasks(room.workroom);
      wss.handleUpgrade(request, socket, head, (ws) => {
        accept(ws);
        const link = relay.pageConnected(
          room,
          { send: sendTo(ws), close: (code, reason) => closeWith(ws, code, reason) },
          tasks,
        );
        // The grant goes with its workroom, and the page with it; the tasks it has change.
        const unwatch = watch.add(room.userId, async () => {
          if ((await found.projects()).length === 0) {
            relay.workroomGone(room.workroom);
            closeWith(ws, AI_CLOSE.ended, "the workroom closed");
            return;
          }
          relay.tasksChanged(room.workroom, await workrooms.activeTasks(room.workroom));
        });
        ws.on("message", (data, isBinary) => {
          alive.add(ws);
          const message = isBinary ? undefined : readAiMessage(fromAiPage, textOf(data));
          if (!message) {
            closeWith(ws, AI_CLOSE.protocol, "not a message of the protocol");
            return;
          }
          link.receive(message);
        });
        ws.on("close", () => {
          unwatch();
          link.closed();
        });
      });
    })().catch((error: unknown) => {
      app.log.error({ err: describeError(error) }, "a page of cloud AI could not connect");
      socket.destroy();
    });
  });

  // `animaquill mcp --task`: the AI tool of a task.
  socketRoute(app, AI_RELAY_PATH, (request, socket, head) => {
    socket.on("error", () => socket.destroy());
    void (async () => {
      // Never a page: every browser says where its page is.
      if (request.headers.origin !== undefined) {
        refuse(socket, 403, "Forbidden");
        return;
      }
      const carried = secretCarried(request.headers);
      if (carried?.kind !== "task" || !isSecret("task", carried.value)) {
        refuse(socket, 401, "Unauthorized");
        return;
      }
      if (!starts.take(clientOf(addressOf(request, proxies)), undefined)) {
        refuse(socket, 429, "Too Many Requests");
        return;
      }
      const workrooms = options.workrooms();
      const db = options.db();
      if (!workrooms || !db) {
        refuse(socket, 503, "Service Unavailable");
        return;
      }
      const task = await workrooms.tokenOf(carried.value);
      if (!task) {
        refuse(socket, 401, "Unauthorized");
        return;
      }
      const [project] = await db
        .select({ name: projects.name })
        .from(projects)
        .where(eq(projects.id, task.projectId));
      wss.handleUpgrade(request, socket, head, (ws) => {
        accept(ws);
        const link = relay.toolConnected(
          task,
          { send: sendTo(ws), close: (code, reason) => closeWith(ws, code, reason) },
          { id: task.projectId, name: project?.name ?? "" },
        );
        const unwatch = watch.add(task.userId, async () => {
          if (await workrooms.stillTask(task)) return;
          relay.taskGone(task.task);
          closeWith(ws, AI_CLOSE.ended, "the task ended");
        });
        ws.on("message", (data, isBinary) => {
          alive.add(ws);
          const message = isBinary ? undefined : readAiMessage(toAiRelay, textOf(data));
          if (!message) {
            closeWith(ws, AI_CLOSE.protocol, "not a message of the protocol");
            return;
          }
          link.receive(message);
        });
        ws.on("close", () => {
          unwatch();
          link.closed();
        });
      });
    })().catch((error: unknown) => {
      app.log.error({ err: describeError(error) }, "a tool of cloud AI could not connect");
      socket.destroy();
    });
  });

  // Whose the workroom is, for its page: the person's name as it shows, and the project.
  app.get(
    "/api/ai/page/me",
    {
      config: {
        access: { none: "the workroom of the grant, which the grant names" },
        grant: true,
      },
    },
    async (request, reply) => {
      const grant = request.grant;
      if (!grant) return reply.code(401).send({ error: "signedOut" });
      const db = options.db();
      if (!db) return reply.code(503).send({ error: "unavailable" });
      const [owner] = await db
        .select({ login: users.login })
        .from(users)
        .where(eq(users.id, grant.room.userId));
      const [project] = await db
        .select({ name: projects.name })
        .from(projects)
        .where(eq(projects.id, grant.room.projectId));
      return {
        workroom: grant.room.workroom,
        owner: { id: grant.room.userId, name: owner?.login ?? "" },
        project: { id: grant.room.projectId, name: project?.name ?? "" },
      };
    },
  );

  app.addHook("onClose", async () => {
    clearInterval(pinger);
    relay.stop();
    for (const socket of sockets) closeWith(socket, AI_CLOSE.unavailable, "stopping");
    await new Promise<void>((resolve) => wss.close(() => resolve()));
  });
}
