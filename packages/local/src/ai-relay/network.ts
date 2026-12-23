import { lookup as systemLookup } from "node:dns/promises";
import { Agent } from "node:https";
import type { LookupAddress, LookupOptions } from "node:dns";
import { connect as connectTcp, type Socket } from "node:net";
import { networkInterfaces } from "node:os";
import { connect as connectTls, type ConnectionOptions } from "node:tls";
import { BUILT_IN_HOSTS } from "@animaquill/agent/services";
import type { RelayRefusal } from "@animaquill/host/ai-relay";
import { Networks, publicAddress, type PublicAddress } from "./addresses.ts";
import type { Proxy } from "./proxy.ts";

/**
 * How the relay reaches services. Names are looked up once for each connection, every address that
 * comes back is checked, and the connection goes to exactly those addresses: a name that answers
 * with an address on the internet the first time and with one inside the second (DNS rebinding)
 * never gets the second asked for. TLS still checks the certificate against the name.
 *
 * Connections are kept for a moment for the next request to the same service, the way a browser
 * keeps them: an AI task asks the service again right after each of its tools. A request that is
 * stopped takes its connection down with it.
 */

/** The relay did not pass a request on, and says why. */
export class RelayRefused extends Error {
  override name = "RelayRefused";
  readonly why: RelayRefusal;
  constructor(why: RelayRefusal, message: string) {
    super(message);
    this.why = why;
  }
}

/** Where the relay finds services and how it gets to them. Only tests change it. */
export interface RelayNetwork {
  /** Every address a name has now. */
  resolve(hostname: string): Promise<readonly string[]>;
  /** The port of services: always 443, but for tests, whose servers cannot have it. */
  readonly port?: number;
  /**
   * Where a connection to a checked address really goes. Only tests: their servers on this machine
   * stand in for services on the internet.
   */
  readonly reroute?: (address: string) => string;
  /** Certificates to trust in place of the usual ones. Only tests. */
  readonly ca?: string;
}

/** What a lookup that found nothing says, as Node's own would. */
const notFound = (hostname: string) =>
  Object.assign(new Error(`${hostname} has no address`), { code: "ENOTFOUND", hostname });

/** How long the system may take to look a name up. */
const LOOKUP_MS = 10_000;

/**
 * As this computer looks names up for every program, with what people set on it: its DNS servers
 * for each network, a VPN's, its hosts file.
 */
export const systemNetwork: RelayNetwork = {
  async resolve(hostname) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(
        () =>
          reject(
            Object.assign(new Error(`${hostname} took too long to look up`), { code: "ETIMEOUT" }),
          ),
        LOOKUP_MS,
      );
    });
    try {
      const found = await Promise.race([systemLookup(hostname, { all: true }), late]);
      return found.map(({ address }) => address);
    } finally {
      clearTimeout(timer);
    }
  },
};

/** The networks this computer is on, which can have addresses of the internet too. */
export function interfaceNetworks(): Networks {
  const networks = new Networks();
  for (const addresses of Object.values(networkInterfaces()))
    for (const { internal, cidr, address } of addresses ?? [])
      if (!internal && cidr && !address.includes("%")) networks.add(cidr);
  return networks;
}

/**
 * Where proxy programs that take over the network make up an address for every name (fake-ip). A
 * service the editor knows is reached there: its name is one of a fixed list, TLS checks its
 * certificate, and the proxy program takes the connection to where the name really is. An address
 * people gave is not, as nothing says what is behind it.
 */
const MADE_UP = new Networks(["198.18.0.0/15"]);

/** The addresses a name has, as they may be connected to, IPv4 first; refused where one may not. */
export async function checkedAddresses(
  hostname: string,
  network: RelayNetwork,
  own: () => Networks,
): Promise<readonly PublicAddress[]> {
  const inside = own();
  const known = BUILT_IN_HOSTS.has(hostname);
  const checked = (await network.resolve(hostname)).map((text): PublicAddress => {
    // Also where the proxy program made a network of its own there, which this computer is on.
    if (known && MADE_UP.has(text)) return { address: text, family: 4 };
    const address = publicAddress(text, inside);
    if (!address)
      throw new RelayRefused(
        "private",
        `${hostname} points at ${text}, which is not on the internet${
          MADE_UP.has(text)
            ? ": a proxy program on this computer (Clash and others, in TUN mode) made it up. With HTTPS_PROXY set to the HTTP port of that program, as in HTTPS_PROXY=http://127.0.0.1:7890, and npx animaquill started again, it goes through the proxy"
            : ""
        }`,
      );
    return address;
  });
  if (checked.length === 0) throw notFound(hostname);
  return checked.toSorted((a, b) => a.family - b.family);
}

/**
 * Looks a name up for a connection: every address must be on the internet, or the connection does
 * not happen at all. The connection goes to these addresses and no others.
 */
export function guardedLookup(network: RelayNetwork, own: () => Networks) {
  return (
    hostname: string,
    options: LookupOptions,
    callback: (
      error: NodeJS.ErrnoException | null,
      address: string | LookupAddress[],
      family?: number,
    ) => void,
  ): void => {
    checkedAddresses(hostname, network, own).then(
      (checked) => {
        const family =
          options.family === "IPv4" ? 4 : options.family === "IPv6" ? 6 : options.family;
        const usable = checked
          .filter((address) => !family || address.family === family)
          .map(({ address, family: of }) => ({
            address: network.reroute?.(address) ?? address,
            family: of,
          }));
        const first = usable[0];
        if (!first) callback(notFound(hostname), "");
        else if (options.all) callback(null, usable);
        else callback(null, first.address, first.family);
      },
      (error: unknown) => callback(error as NodeJS.ErrnoException, ""),
    );
  };
}

export interface AgentLimits {
  /** Connections at once, which the relay limits on its own anyway. */
  readonly sockets: number;
  /** How long a connection waits for the next request before it goes. */
  readonly keepMs: number;
  /** How long a proxy may take to pass a connection on. */
  readonly connectMs: number;
}

const agentOptions = (network: RelayNetwork, limits: AgentLimits) => ({
  keepAlive: true,
  // Shorter than services keep a connection open that has nothing to do, so that the next request
  // does not go out on one they are closing. Node goes by what a service says when it says less.
  timeout: limits.keepMs,
  // As many as requests run at once, to all services together and to each.
  maxTotalSockets: limits.sockets,
  maxSockets: limits.sockets,
  maxFreeSockets: Math.min(limits.sockets, 16),
  scheduling: "lifo" as const,
  ...(network.ca !== undefined && { ca: network.ca }),
});

/** The connections of the relay, kept for a moment between requests to the same service. */
export const relayAgent = (network: RelayNetwork, own: () => Networks, limits: AgentLimits) =>
  new Agent({ ...agentOptions(network, limits), lookup: guardedLookup(network, own) as never });

/** Longer than any head of the answer of a proxy. */
const MAX_HEAD = 16_384;

/** A connection through a proxy to a name on port 443, before TLS. */
function tunnel(proxy: Proxy, hostname: string, port: number, timeoutMs: number): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const where = { host: proxy.hostname, port: proxy.port };
    const socket = proxy.tls
      ? connectTls({ ...where, servername: proxy.hostname })
      : connectTcp(where);
    const refuse = (message: string) => {
      clearTimeout(timer);
      socket.destroy();
      reject(new RelayRefused("proxy", message));
    };
    const timer = setTimeout(
      () => refuse(`the proxy at ${proxy.name} did not answer in time`),
      timeoutMs,
    );
    const failed = (error: NodeJS.ErrnoException) =>
      refuse(`the proxy at ${proxy.name} could not be reached (${error.code ?? "no connection"})`);
    const ended = () => refuse(`the proxy at ${proxy.name} closed the connection`);
    socket.once("error", failed);
    socket.once("close", ended);
    socket.once(proxy.tls ? "secureConnect" : "connect", () => {
      const target = `${hostname}:${port}`;
      socket.write(
        `CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n${
          proxy.authorization ? `Proxy-Authorization: ${proxy.authorization}\r\n` : ""
        }\r\n`,
      );
    });
    let head = Buffer.alloc(0);
    const onData = (chunk: Buffer) => {
      head = Buffer.concat([head, chunk]);
      const end = head.indexOf("\r\n\r\n");
      if (end < 0) {
        if (head.length > MAX_HEAD) refuse(`${proxy.name} does not answer as an HTTP proxy`);
        return;
      }
      const status = /^HTTP\/1\.[01] (\d{3})/.exec(head.toString("latin1", 0, end))?.[1];
      if (status === undefined) refuse(`${proxy.name} does not answer as an HTTP proxy`);
      else if (!status.startsWith("2"))
        refuse(`the proxy at ${proxy.name} answered ${status} for ${hostname}`);
      else {
        clearTimeout(timer);
        socket.off("data", onData);
        socket.off("error", failed);
        socket.off("close", ended);
        socket.pause();
        const rest = head.subarray(end + 4);
        if (rest.length > 0) socket.unshift(rest);
        resolve(socket);
      }
    };
    socket.on("data", onData);
  });
}

/**
 * The connections of the relay through the proxy of `HTTPS_PROXY`, which looks the name up itself:
 * where a program needs one, the names it finds here are often wrong or none. So the services the
 * editor knows go by their names alone, which TLS checks; for any other the name is looked up here
 * as well, and refused where that does not say it is on the internet.
 */
export class ProxyAgent extends Agent {
  readonly #connect: (hostname: string) => Promise<Socket>;

  constructor(proxy: Proxy, network: RelayNetwork, own: () => Networks, limits: AgentLimits) {
    super(agentOptions(network, limits));
    this.#connect = async (hostname) => {
      if (!BUILT_IN_HOSTS.has(hostname)) await checkedAddresses(hostname, network, own);
      return tunnel(proxy, hostname, network.port ?? 443, limits.connectMs);
    };
  }

  override createConnection(
    options: ConnectionOptions,
    callback?: (error: Error | null, socket: never) => void,
  ): undefined {
    this.#connect(options.host ?? "").then(
      (socket) => {
        const { servername, ca } = options;
        const secure = connectTls({
          socket,
          ...(servername !== undefined && { servername }),
          ...(ca !== undefined && { ca }),
        });
        callback?.(null, secure as never);
      },
      (error: Error) => callback?.(error, undefined as never),
    );
    return undefined;
  }
}
