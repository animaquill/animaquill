import type { ClientRequest, IncomingMessage, ServerResponse } from "node:http";
import { request as httpsRequest } from "node:https";
import { pipeline, Transform } from "node:stream";
import { BUILT_IN_HOSTS } from "@animaquill/agent/services";
import {
  RELAY_HEADER,
  RELAY_OWN_HEADER,
  relayRefusalBody,
  type RelayRefusal,
} from "@animaquill/host/ai-relay";
import type { Networks } from "./addresses.ts";
import { ANSWER_POLICY, answerHeadersOf, requestHeadersFor } from "./headers.ts";
import {
  ProxyAgent,
  RelayRefused,
  interfaceNetworks,
  relayAgent,
  systemNetwork,
  type RelayNetwork,
} from "./network.ts";
import { skipsProxy, type Proxy } from "./proxy.ts";
import { targetOf, type Target } from "./target.ts";

/**
 * The relay of AI services: `/ai-relay/https/<name>/<path>` of the editor's site takes a request of
 * the browser agent and passes it on to `https://<name>/<path>`, for services that do not let a page
 * read their answers (no CORS). The answer streams back as it comes, and a request the browser
 * stops is stopped at the service too, at once.
 *
 * - Only from the editor's own page: `Origin` and `Sec-Fetch-Site`, which no page can write, and a
 *   header another site would have to ask about first, which is never answered.
 * - Only https, only port 443, only a name, and only to addresses on the internet, looked up once
 *   and connected to as found (network.ts). By itself only to the services the editor knows; to
 *   another one only where the page says that people gave its address. Redirects are not
 *   followed.
 * - Nothing of this site goes on, and what comes back is something for the page to read, never a
 *   page of this site (headers.ts).
 * - Nothing is kept or logged: no keys, no bodies, not where requests go.
 * - Limited in size, time and how many at once.
 */

export interface RelayLimits {
  readonly requestBytes: number;
  readonly answerBytes: number;
  /** Requests on their way at once. */
  readonly concurrent: number;
  readonly connectMs: number;
  /** How long nothing may come either way: models can think for minutes before they say anything. */
  readonly idleMs: number;
  readonly totalMs: number;
  /** How long a connection waits for the next request. */
  readonly keepMs: number;
}

export const RELAY_LIMITS: RelayLimits = {
  requestBytes: 32 * 1024 * 1024,
  answerBytes: 32 * 1024 * 1024,
  concurrent: 16,
  connectMs: 15_000,
  idleMs: 5 * 60_000,
  totalMs: 60 * 60_000,
  keepMs: 4000,
};

export interface AiRelayOptions {
  /** The editor's site, which requests have to come from. */
  readonly origin: string;
  /** The proxy of the environment, see proxy.ts. */
  readonly proxy?: Proxy | undefined;
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** Only tests: names, connections and limits of their own. */
  readonly network?: RelayNetwork;
  readonly own?: () => Networks;
  readonly limits?: Partial<RelayLimits>;
}

export interface AiRelayServer {
  handle(request: IncomingMessage, response: ServerResponse): void;
  /** Lets go of the connections it keeps. */
  close(): void;
}

/** Answers in place of the service, saying why, in a way the editor tells from the service. */
function refuse(
  response: ServerResponse,
  status: number,
  why: RelayRefusal,
  details: string,
  headers: Record<string, string> = {},
) {
  if (response.headersSent || response.destroyed) return;
  response.writeHead(status, {
    ...ANSWER_POLICY,
    "content-type": "application/json; charset=utf-8",
    ...headers,
  });
  response.end(JSON.stringify(relayRefusalBody(why, details)));
}

/**
 * Whether a request comes from the editor's own page. Browsers leave `Origin` out of a GET to their
 * own site, which is how the editor asks a service for its models: `Sec-Fetch-Site` says it there.
 */
function fromTheEditor({ headers, method }: IncomingMessage, origin: string): boolean {
  if (headers[RELAY_HEADER] !== "1" || headers["sec-fetch-site"] !== "same-origin") return false;
  return headers.origin === undefined ? method === "GET" : headers.origin === origin;
}

/** The length a request says it has, when it says one. */
const declaredLength = (value: string | undefined): number | undefined =>
  value !== undefined && /^\d{1,15}$/.test(value) ? Number(value) : undefined;

/** Why a connection to a service failed, for people. */
function failureOf(
  error: NodeJS.ErrnoException,
  hostname: string,
): [status: number, why: RelayRefusal, details: string] {
  if (error instanceof RelayRefused) return [502, error.why, error.message];
  const code = String(error.code ?? "");
  if (code === "ENOTFOUND" || code === "ENODATA" || code.startsWith("EAI_"))
    return [502, "unreachable", `${hostname} is not found on the internet`];
  if (code === "ETIMEOUT") return [504, "timeout", `looking ${hostname} up took too long`];
  if (/CERT|SELF_SIGNED|UNABLE_TO_|ERR_TLS|ERR_SSL/.test(code))
    return [502, "unreachable", `the certificate of ${hostname} is not right (${code})`];
  if (code === "ETIMEDOUT") return [504, "timeout", `${hostname} did not answer`];
  return [502, "unreachable", `${hostname} could not be reached (${code || "no connection"})`];
}

/** Where a redirect goes, without its query, which could carry anything. */
const placeOf = (location: string | undefined): string | undefined =>
  location ? location.replace(/[?#].*$/, "").slice(0, 200) : undefined;

export function createAiRelay({
  origin,
  proxy,
  env = {},
  network = systemNetwork,
  own = interfaceNetworks,
  limits: given = {},
}: AiRelayOptions): AiRelayServer {
  const limits = { ...RELAY_LIMITS, ...given };
  const agentLimits = {
    sockets: limits.concurrent,
    keepMs: limits.keepMs,
    connectMs: limits.connectMs,
  };
  const direct = relayAgent(network, own, agentLimits);
  const proxied = proxy && new ProxyAgent(proxy, network, own, agentLimits);
  let running = 0;

  /** Passes a request on, once it may go. */
  const pass = (
    request: IncomingMessage,
    response: ServerResponse,
    target: Target,
    length: number | undefined,
  ) => {
    let sent = 0;
    let received = 0;
    let isOver = false;
    let upstream: ClientRequest | undefined;
    const timers: ReturnType<typeof setTimeout>[] = [];
    running += 1;

    /** Counts a request out once, however it ends. */
    const settle = (): boolean => {
      if (isOver) return false;
      isOver = true;
      running -= 1;
      for (const timer of timers) clearTimeout(timer);
      return true;
    };
    /** The service goes its way, and what is left of the body is read and dropped. */
    const letGo = () => {
      upstream?.destroy();
      request.unpipe();
      request.resume();
    };
    /**
     * Before the answer began, the page hears why it ended; after, the answer stops short, as when
     * the connection breaks.
     */
    const fail = (status: number, why: RelayRefusal, details: string) => {
      if (!settle()) return;
      letGo();
      if (response.headersSent) response.destroy();
      else refuse(response, status, why, details);
    };
    /** The browser stopped, or went: the service stops too, now. */
    const stopped = () => {
      if (settle()) letGo();
    };
    response.on("close", stopped);
    request.on("aborted", stopped);
    request.on("error", stopped);

    try {
      upstream = httpsRequest({
        agent: proxied && !skipsProxy(env, target.hostname) ? proxied : direct,
        host: target.hostname,
        servername: target.hostname,
        port: network.port ?? 443,
        method: request.method,
        path: target.path,
        headers: {
          ...requestHeadersFor(request.headers, target.hostname),
          ...(length !== undefined && { "content-length": String(length) }),
        },
        setHost: false,
      });
    } catch {
      // What Node does not send, such as a character a path cannot have.
      fail(400, "badTarget", "the relay cannot send this request");
      return;
    }
    const sending = upstream;
    const connecting = setTimeout(
      () => fail(504, "timeout", `${target.hostname} could not be reached in time`),
      limits.connectMs,
    );
    const idle = setTimeout(
      () => fail(504, "timeout", `nothing came either way for ${limits.idleMs / 1000} s`),
      limits.idleMs,
    );
    const total = setTimeout(
      () => fail(504, "timeout", `it took longer than ${limits.totalMs / 1000} s`),
      limits.totalMs,
    );
    timers.push(connecting, idle, total);
    const touch = () => {
      if (!isOver) idle.refresh();
    };

    sending.on("socket", (socket) => {
      if (sending.reusedSocket) clearTimeout(connecting);
      else socket.once("secureConnect", () => clearTimeout(connecting));
    });
    sending.on("error", (error: NodeJS.ErrnoException) => {
      if (!isOver) fail(...failureOf(error, target.hostname));
    });
    sending.on("response", (answer) => {
      const status = answer.statusCode ?? 0;
      const refused = (why: RelayRefusal, details: string) => {
        answer.destroy();
        fail(502, why, details);
      };
      if (isOver) {
        answer.destroy();
        return;
      }
      touch();
      // A redirect is not followed, and not passed on either: the browser would follow it, with the
      // key. The same for what only a proxy says.
      if ((status >= 300 && status < 400) || status === 407) {
        const place = placeOf(answer.headers.location);
        refused(
          "redirect",
          place
            ? `the service sent the request to ${place}, which the relay does not follow`
            : `the service answered ${status}, which the relay does not pass on`,
        );
        return;
      }
      // What is not a status of HTTP is no answer at all.
      if (status < 200 || status > 599) {
        refused("failed", `the service answered ${status}, which HTTP does not have`);
        return;
      }
      const counted = new Transform({
        transform(chunk: Buffer, _encoding, done) {
          received += chunk.length;
          if (received > limits.answerBytes) {
            done(new Error("the answer is longer than the relay takes"));
            return;
          }
          touch();
          done(null, chunk);
        },
      });
      try {
        response.writeHead(status, { ...answerHeadersOf(answer.headers), ...ANSWER_POLICY });
        // Now, not with the first words of the answer, which a model can take minutes to say.
        response.flushHeaders();
      } catch {
        refused("failed", "the answer of the service could not be passed on");
        return;
      }
      pipeline(answer, counted, response, (error) => {
        // The service went before the answer was over, or it was too long: the browser's stops short.
        if (settle() && error) letGo();
      });
    });

    if (request.method !== "POST") {
      sending.end();
      return;
    }
    const up = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        sent += chunk.length;
        if (sent > limits.requestBytes) {
          done(new Error("too large"));
          return;
        }
        touch();
        done(null, chunk);
      },
    });
    up.on("error", () => fail(413, "tooLarge", tooLarge));
    request.pipe(up).pipe(sending);
  };

  const tooLarge = `requests can have at most ${limits.requestBytes} bytes`;

  return {
    handle(request, response) {
      // What another site would ask before it sends the header: never answered with a yes.
      if (request.method !== "GET" && request.method !== "POST") {
        refuse(response, 405, "method", "the relay passes on GET and POST only", {
          allow: "GET, POST",
        });
        return;
      }
      if (!fromTheEditor(request, origin)) {
        refuse(response, 403, "forbidden", "only the page of the editor can use the relay");
        return;
      }
      const target = targetOf(request.url ?? "");
      if (!target) {
        refuse(
          response,
          400,
          "badTarget",
          "the relay takes https://<name>/<path> only, with a name on the internet and no port",
        );
        return;
      }
      if (!BUILT_IN_HOSTS.has(target.hostname) && request.headers[RELAY_OWN_HEADER] !== "1") {
        refuse(
          response,
          403,
          "notChosen",
          `${target.hostname} is no service the editor knows, and nothing says that people gave the address`,
        );
        return;
      }
      const length = declaredLength(request.headers["content-length"]);
      if (length !== undefined && length > limits.requestBytes) {
        refuse(response, 413, "tooLarge", tooLarge, { connection: "close" });
        return;
      }
      if (running >= limits.concurrent) {
        refuse(response, 503, "busy", "too many requests at once", { "retry-after": "2" });
        return;
      }
      pass(request, response, target, request.method === "POST" ? length : undefined);
    },
    close() {
      direct.destroy();
      proxied?.destroy();
    },
  };
}
