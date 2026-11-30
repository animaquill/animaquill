import type { IncomingHttpHeaders } from "node:http";
import { GRANT_SUBPROTOCOL } from "@animaquill/tools/ai-page";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { isSecret } from "../ai/secrets.ts";
import type { GrantedRoom, Workrooms } from "../ai/workrooms.ts";
import { describeError } from "../database.ts";

/**
 * The grant of a workroom of cloud AI (`aqw_`, ai/secrets.ts): what the page of a workroom works
 * with, as the person whose workroom it is, on its project and the drafts of its tasks only, and
 * only on routes that say so. The one place that tells a request with a grant from one without.
 *
 * - **Where it comes:** `Authorization: Bearer aqw_…` over HTTP; for a WebSocket, which a page
 *   cannot add a header to, as a subprotocol `aq-grant.<grant>` beside the protocol of the socket,
 *   which is all the backend answers with (sync/socket.ts, ai/page-socket.ts). Never in an address.
 * - **A list of what it may:** a route takes a grant only where its `config.grant` is `true`. One
 *   that comes with a grant to any other route is refused before anything of it runs, 403
 *   `{error: "grant-not-allowed"}`, by a hook on every request (`grantHook`): whatever a route
 *   does with the session of a person, a grant never gets there. The token of a task (`aqt_`)
 *   reaches no route at all over HTTP: only its relay (ai/relay.ts).
 * - **Its projects:** a route that names a project goes by the policy of access as for the person,
 *   and besides, the project has to be one the grant reaches, see `accessGate`; asked again on
 *   every request, as it ends with its workroom.
 * - A grant that does not work (any more) is 401 `{error: "signedOut"}`: its workroom closed.
 *
 * The prefixes `aqw_` and `aqt_` are taken by these: no other secret of a deployment may have them,
 * or every request with it is turned away here.
 */

declare module "fastify" {
  interface FastifyContextConfig {
    /** The route takes the grant of a workroom, see auth/grants.ts. */
    grant?: true;
  }
  interface FastifyRequest {
    /** The grant the request came with, once it was found to work, see auth/grants.ts. */
    grant?: Granted;
  }
}

/** A grant that works, as a request has it. */
export interface Granted {
  readonly room: GrantedRoom;
  /** The projects it reaches now, asked once a request. */
  projects(): Promise<readonly string[]>;
}

const BEARER = /^Bearer\s+(\S+)\s*$/i;

/** What an `Authorization` header names, of the secrets of cloud AI, as it came. */
const bearerOf = (headers: IncomingHttpHeaders): string | undefined => {
  const header = headers.authorization;
  if (typeof header !== "string") return undefined;
  return BEARER.exec(header)?.[1];
};

/** The subprotocols a request for a WebSocket offers, as they came. */
export const offeredProtocols = (headers: IncomingHttpHeaders): string[] =>
  (headers["sec-websocket-protocol"] ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);

/** The grant a WebSocket offers among its subprotocols, as it came; undefined for none. */
export const grantOfProtocols = (offered: readonly string[]): string | undefined =>
  offered.find((part) => part.startsWith(GRANT_SUBPROTOCOL))?.slice(GRANT_SUBPROTOCOL.length);

/**
 * What a request carries of the secrets of cloud AI: a grant or a task's token in its
 * `Authorization`, or a grant as a subprotocol. Anything that looks like one counts, whether it
 * works or not.
 */
export const secretCarried = (
  headers: IncomingHttpHeaders,
): { readonly kind: "grant" | "task"; readonly value: string } | undefined => {
  const bearer = bearerOf(headers);
  if (bearer?.startsWith("aqw_")) return { kind: "grant", value: bearer };
  if (bearer?.startsWith("aqt_")) return { kind: "task", value: bearer };
  const offered = grantOfProtocols(offeredProtocols(headers));
  return offered === undefined ? undefined : { kind: "grant", value: offered };
};

/**
 * What a grant reaches: asked once for a request (`once`), or each time, for a connection that
 * stays open.
 */
export const grantedOf = (room: GrantedRoom, workrooms: Workrooms, once = true): Granted => {
  let asked: Promise<readonly string[]> | undefined;
  return {
    room,
    projects: () =>
      once ? (asked ??= workrooms.grantedProjects(room)) : workrooms.grantedProjects(room),
  };
};

/**
 * Finds the workroom of a grant that came: undefined where it does not work, or cannot be looked
 * at now (`unavailable`).
 */
export const findGrant = async (
  value: string,
  workrooms: Workrooms | undefined,
  once = true,
): Promise<Granted | "unavailable" | undefined> => {
  if (!isSecret("grant", value)) return undefined;
  if (!workrooms) return "unavailable";
  const room = await workrooms.granted(value);
  return room && grantedOf(room, workrooms, once);
};

/**
 * The hook of every request: one that carries a secret of cloud AI goes no further than a route
 * that takes a grant, and only with one that works. First of all hooks, so that nothing of any
 * other route, a deployment's included, ever sees one.
 */
export const grantHook = (app: FastifyInstance, workrooms: () => Workrooms | undefined) => {
  app.addHook("onRequest", async (request: FastifyRequest, reply: FastifyReply) => {
    const carried = secretCarried(request.headers);
    if (!carried) return;
    if (carried.kind === "task" || request.routeOptions.config?.grant !== true) {
      request.log.warn({ kind: carried.kind }, "a secret of cloud AI where it is not taken");
      return reply.code(403).send({ error: "grant-not-allowed" });
    }
    let found: Awaited<ReturnType<typeof findGrant>>;
    try {
      found = await findGrant(carried.value, workrooms());
    } catch (error) {
      request.log.error({ err: describeError(error) }, "a grant could not be looked up");
      return reply.code(503).send({ error: "unavailable" });
    }
    if (found === "unavailable") return reply.code(503).send({ error: "unavailable" });
    if (!found) return reply.code(401).send({ error: "signedOut" });
    request.grant = found;
    return undefined;
  });
};

/**
 * Whether the grant of a request reaches the project, besides what the policy of access says of
 * its person: one it does not reach is as one that is not there.
 */
export const grantReaches = async (request: FastifyRequest, projectId: string) => {
  const grant = request.grant;
  if (!grant) return true;
  return (await grant.projects()).includes(projectId);
};

/**
 * Looks again, now and then and whenever its person's workrooms changed, whether the grants and
 * tokens of the connections that are open still work, and closes those that do not: a workroom
 * that closed, or a task that ended, has nothing open any more within a moment.
 */
export class SecretWatch {
  readonly #open = new Map<string, Set<() => Promise<void>>>();
  readonly #timer: ReturnType<typeof setInterval>;

  constructor(everyMs = 60_000) {
    this.#timer = setInterval(() => this.recheck(undefined), everyMs);
    this.#timer.unref?.();
  }

  /** A connection of a person, with how to look again at it. Returns how to stop. */
  add(userId: string, check: () => Promise<void>): () => void {
    let set = this.#open.get(userId);
    if (!set) this.#open.set(userId, (set = new Set()));
    set.add(check);
    return () => {
      set.delete(check);
      if (set.size === 0 && this.#open.get(userId) === set) this.#open.delete(userId);
    };
  }

  /** Looks again at a person's connections, or at everyone's for `undefined`. */
  recheck(userId: string | undefined): void {
    const sets = userId === undefined ? [...this.#open.values()] : [this.#open.get(userId)];
    for (const set of sets) for (const check of set ?? []) void check().catch(() => {});
  }

  stop(): void {
    clearInterval(this.#timer);
    this.#open.clear();
  }
}
