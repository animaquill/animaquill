import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, request, type ClientRequest, type IncomingHttpHeaders } from "node:http";
import { connect, createServer as createTcp, type AddressInfo, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { relayRefusalIn } from "@animaquill/host/ai-relay";
import { localSites } from "@animaquill/web/sites";
import { afterAll, afterEach, beforeAll, describe, expect, test } from "vitest";
import { localHandler } from "../server.ts";
import { testCertificates } from "../test/certificates.ts";
import {
  FAKE_REPLY,
  SLOW_WORD,
  openAiCompatible,
  startFakeLlm,
  type FakeLlm,
} from "../test/fake-llm.ts";
import { Networks } from "./addresses.ts";
import { RELAY_USER_AGENT } from "./headers.ts";
import type { RelayNetwork } from "./network.ts";
import { proxyFrom, skipsProxy } from "./proxy.ts";
import type { AiRelayOptions } from "./relay.ts";

/**
 * The relay in the server of `npx animaquill`, against servers on this machine that stand in for the
 * internet: `provider` is a service, at an address of the internet that DNS gives for its names
 * (rerouted to 127.0.0.2 once the relay has checked it), and `inside` is something on this computer
 * or its network, at 127.0.0.3 on the same port, which nothing may ever reach. Nothing here goes to
 * the internet: names are answered by the test.
 */

const PORT = 7651;
const SITES = localSites(PORT);
const SERVICE_ADDRESS = "93.184.215.14";
const SILENT_ADDRESS = "93.184.215.15";
/** What a proxy program on this computer makes up for the service, and takes there. */
const MADE_UP_ADDRESS = "198.18.0.7";
const KEY = "sk-test-0123456789abcdefTHEKEY";
const MOONSHOT = "/ai-relay/https/api.moonshot.cn/v1/chat/completions";
const at = (name: string) => `/ai-relay/https/${name}/v1/chat/completions`;

let certificates: ReturnType<typeof testCertificates>;
let provider: FakeLlm;
let inside: FakeLlm;
let silent: Server;
let folder: string;

/** What DNS says, by name, and who was asked for. A function answers each time anew. */
const names = new Map<string, readonly string[] | (() => readonly string[])>();
const asked: string[] = [];
const network = (): RelayNetwork => ({
  async resolve(name) {
    asked.push(name);
    const found = names.get(name);
    if (found === undefined)
      throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${name}`), { code: "ENOTFOUND" });
    return typeof found === "function" ? found() : found;
  },
  port: provider.port,
  reroute: (address) =>
    address === SERVICE_ADDRESS || address === MADE_UP_ADDRESS
      ? "127.0.0.2"
      : address === SILENT_ADDRESS
        ? "127.0.0.4"
        : address,
  ca: certificates.ca,
});

beforeAll(async () => {
  certificates = testCertificates(["api.moonshot.cn", "*.llm.test"]);
  provider = await startFakeLlm({ ...certificates, host: "127.0.0.2", port: 0 });
  inside = await startFakeLlm({ ...certificates, host: "127.0.0.3", port: provider.port });
  silent = createTcp(() => {});
  await new Promise<void>((resolve) => silent.listen(provider.port, "127.0.0.4", resolve));
  folder = mkdtempSync(join(tmpdir(), "animaquill-relay-"));
  mkdirSync(join(folder, "site"));
  writeFileSync(join(folder, "site", "index.html"), "<!doctype html><title>AnimaQuill</title>");
});

afterAll(async () => {
  silent.close();
  await provider.close();
  await inside.close();
  rmSync(folder, { recursive: true, force: true });
});

const opened: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const close of opened.splice(0)) await close();
  provider.seen.length = 0;
  inside.seen.length = 0;
  asked.length = 0;
  names.clear();
  provider.answer = openAiCompatible;
});

/** The server of `npx animaquill` with its relay, at a port of its own. */
async function relay(options: Partial<Omit<AiRelayOptions, "origin">> = {}): Promise<number> {
  names.set("api.moonshot.cn", [SERVICE_ADDRESS]);
  names.set("gw.llm.test", [SERVICE_ADDRESS]);
  const { handler, close } = localHandler({
    site: join(folder, "site"),
    scenePage: "<!doctype html>",
    port: PORT,
    relay: { network: network(), own: () => new Networks(), ...options },
  });
  const server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  opened.push(async () => {
    close();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });
  return (server.address() as AddressInfo).port;
}

interface Got {
  readonly status: number;
  readonly headers: IncomingHttpHeaders;
  readonly body: string;
  /** When each piece of the body came, in milliseconds from the first. */
  readonly arrivals: readonly number[];
  /** The answer stopped short. */
  readonly broken: boolean;
}

/** What the page of the editor sends with every request to the relay. */
const PAGE: Record<string, string> = {
  host: new URL(SITES.editor).host,
  origin: SITES.editor,
  "sec-fetch-site": "same-origin",
  "x-animaquill-relay": "1",
  cookie: "something=of-this-computer",
  referer: `${SITES.editor}/`,
  authorization: `Bearer ${KEY}`,
  "content-type": "application/json",
  "x-stainless-os": "Linux",
};
/** With what goes along for an address people chose the relay for. */
const OWN = { ...PAGE, "x-animaquill-relay-own": "1" };
const without = (name: string) =>
  Object.fromEntries(Object.entries(PAGE).filter(([each]) => each !== name));

const chat = (words = "你好") =>
  JSON.stringify({
    model: "fake-model",
    stream: true,
    messages: [{ role: "user", content: words }],
  });

function send(
  port: number,
  {
    method = "POST",
    path = MOONSHOT,
    headers = PAGE,
    body = method === "POST" ? chat() : undefined,
    chunked = false,
  }: {
    method?: string;
    path?: string;
    headers?: Record<string, string>;
    body?: string | undefined;
    chunked?: boolean;
  } = {},
): { request: ClientRequest; done: Promise<Got>; started: Promise<void> } {
  let started!: () => void;
  const first = new Promise<void>((resolve) => (started = resolve));
  let outgoing!: ClientRequest;
  const done = new Promise<Got>((resolve, reject) => {
    outgoing = request(
      {
        host: "127.0.0.1",
        port,
        method,
        path,
        headers: {
          ...headers,
          ...(body !== undefined && !chunked && { "content-length": Buffer.byteLength(body) }),
        },
      },
      (response) => {
        const pieces: Buffer[] = [];
        const arrivals: number[] = [];
        let begun: number | undefined;
        let broken = false;
        response.on("data", (piece: Buffer) => {
          begun ??= performance.now();
          arrivals.push(performance.now() - begun);
          pieces.push(piece);
          started();
        });
        response.on("aborted", () => (broken = true));
        response.on("error", () => (broken = true));
        response.on("close", () =>
          resolve({
            status: response.statusCode ?? 0,
            headers: response.headers,
            body: Buffer.concat(pieces).toString("utf8"),
            arrivals,
            broken,
          }),
        );
      },
    );
    outgoing.on("error", reject);
    if (body !== undefined) outgoing.write(body);
    outgoing.end();
  });
  done.catch(() => {});
  return { request: outgoing, done, started: first };
}

const whyOf = (got: Got) => relayRefusalIn(got.body);

describe("the relay of `npx animaquill`", () => {
  test("streams the answer of a service to the editor, and the service gets only what it needs", async () => {
    const port = await relay();
    const got = await send(port, { path: `${MOONSHOT}?api-version=1` }).done;
    expect(got.status).toBe(200);
    expect(got.headers["content-type"]).toBe("text/event-stream");
    expect(got.headers["cache-control"]).toBe("no-store");
    for (const word of FAKE_REPLY) expect(got.body).toContain(JSON.stringify(word));
    expect(got.body).toContain("data: [DONE]");
    // As it came: the service writes a piece every 40 ms.
    expect(got.arrivals.length).toBeGreaterThan(2);
    expect(got.arrivals.at(-1)).toBeGreaterThan(80);

    const [seen] = provider.seen;
    expect(seen?.path).toBe("/v1/chat/completions?api-version=1");
    expect(seen?.body).toBe(chat());
    expect(seen?.headers).toMatchObject({
      host: "api.moonshot.cn",
      authorization: `Bearer ${KEY}`,
      "x-stainless-os": "Linux",
      "user-agent": RELAY_USER_AGENT,
    });
    for (const name of ["cookie", "origin", "referer", "x-animaquill-relay", "sec-fetch-site"])
      expect(seen?.headers, name).not.toHaveProperty(name);
  });

  test("lists the models of a service, which a page asks for without an Origin", async () => {
    const port = await relay();
    const got = await send(port, {
      method: "GET",
      path: "/ai-relay/https/api.moonshot.cn/v1/models",
      headers: without("origin"),
    }).done;
    expect(got.status).toBe(200);
    expect(JSON.parse(got.body)).toMatchObject({ data: [{ id: "fake-model" }, {}] });
  });

  // 1. The loopback only, and only the editor's name.
  test("is on the editor's name and no other: not the scenes', the compositor's, nor localhost", async () => {
    const port = await relay();
    for (const site of [SITES.compositor, SITES.scenes[0]!, `http://localhost:${PORT}`]) {
      const got = await send(port, { headers: { ...PAGE, host: new URL(site).host } }).done;
      expect(got.status, site).toBe(405);
      expect(whyOf(got), site).toBeUndefined();
    }
    const rebound = await send(port, { headers: { ...PAGE, host: `evil.example:${PORT}` } }).done;
    expect(rebound.status).toBe(421);
    expect(provider.seen).toEqual([]);
  });

  // 2. The editor's own page.
  test("takes requests only from the editor's own page", async () => {
    const port = await relay();
    const cases: [string, Record<string, string>, string?][] = [
      ["another site", { ...PAGE, origin: "https://evil.example" }],
      ["a scene", { ...PAGE, origin: SITES.scenes[0]! }],
      ["an opaque origin", { ...PAGE, origin: "null" }],
      ["no Origin with a POST", without("origin")],
      ["no Sec-Fetch-Site", without("sec-fetch-site")],
      ["same-site", { ...PAGE, "sec-fetch-site": "same-site" }],
      ["cross-site GET", { ...without("origin"), "sec-fetch-site": "cross-site" }, "GET"],
      ["an address typed in", { ...without("origin"), "sec-fetch-site": "none" }, "GET"],
      ["no header of ours", without("x-animaquill-relay")],
      ["another value of it", { ...PAGE, "x-animaquill-relay": "0" }],
    ];
    for (const [name, headers, method = "POST"] of cases) {
      const got = await send(port, { headers, method }).done;
      expect(got.status, name).toBe(403);
      expect(whyOf(got), name).toBe("forbidden");
    }
    expect(provider.seen).toEqual([]);
    expect(asked).toEqual([]);
  });

  test("answers no question of another site before its request (CORS)", async () => {
    const port = await relay();
    const got = await send(port, {
      method: "OPTIONS",
      headers: {
        host: PAGE.host!,
        origin: "https://evil.example",
        "access-control-request-method": "POST",
        "access-control-request-headers": "x-animaquill-relay",
      },
    }).done;
    expect(got.status).toBe(405);
    for (const name of Object.keys(got.headers)) expect(name).not.toMatch(/^access-control-/);
    for (const method of ["PUT", "DELETE", "PATCH", "HEAD"])
      expect((await send(port, { method }).done).status, method).toBe(405);
    expect(provider.seen).toEqual([]);
  });

  // 3. https, port 443, a name on the internet; known services, or chosen.
  test("goes only to https on port 443 of a name", async () => {
    const port = await relay();
    for (const path of [
      "/ai-relay/http/api.moonshot.cn/v1/chat/completions",
      "/ai-relay/https/api.moonshot.cn:8443/v1/chat/completions",
      "/ai-relay/https/api.moonshot.cn:443/v1/chat/completions",
      "/ai-relay/https/127.0.0.3/v1/chat/completions",
      "/ai-relay/https/2130706433/v1/chat/completions",
      "/ai-relay/https/0x7f.0.0.1/v1/chat/completions",
      "/ai-relay/https/[::1]/v1/chat/completions",
      "/ai-relay/https/localhost/v1/chat/completions",
      "/ai-relay/https/nas/v1/chat/completions",
      "/ai-relay/https/nas.local/v1/chat/completions",
      "/ai-relay/https/api.moonshot.cn./v1/chat/completions",
    ]) {
      const got = await send(port, { path, headers: OWN }).done;
      expect(got.status, path).toBe(400);
      expect(whyOf(got), path).toBe("badTarget");
    }
    expect(asked).toEqual([]);
    expect(provider.seen).toEqual([]);
    expect(inside.seen).toEqual([]);
  });

  test("goes to an address people gave only where they chose the relay for it", async () => {
    const port = await relay();
    const got = await send(port, { path: at("gw.llm.test") }).done;
    expect(got.status).toBe(403);
    expect(whyOf(got)).toBe("notChosen");
    expect(asked).toEqual([]);
    expect((await send(port, { path: at("gw.llm.test"), headers: OWN }).done).status).toBe(200);
    expect(provider.seen).toHaveLength(1);
  });

  test("goes to a service the editor knows where a proxy program made up its address", async () => {
    // The program has a network of its own there, which this computer is on.
    const own = () => new Networks(["198.18.0.0/16"]);
    const port = await relay({ own });
    names.set("api.moonshot.cn", [MADE_UP_ADDRESS]);
    expect((await send(port).done).status).toBe(200);
    expect(provider.seen).toHaveLength(1);
    // Only there: nowhere else inside, also next to such an address.
    const other = await relay({ own });
    names.set("api.moonshot.cn", [MADE_UP_ADDRESS, "192.168.1.1"]);
    expect(whyOf(await send(other).done)).toBe("private");
  });

  test("goes to no name that points at this computer or its network", async () => {
    const port = await relay({ own: () => new Networks(["100.200.0.0/16"]) });
    const answers: Record<string, string[]> = {
      loopback: ["127.0.0.3"],
      private: ["10.0.0.1"],
      router: ["192.168.1.1"],
      metadata: ["169.254.169.254"],
      zero: ["0.0.0.0"],
      proxy: [MADE_UP_ADDRESS],
      v6: ["::1"],
      mapped: ["::ffff:127.0.0.3"],
      nat64: ["64:ff9b::7f00:3"],
      local6: ["fd00::3"],
      mixed: [SERVICE_ADDRESS, "127.0.0.3"],
      own: ["100.200.3.4"],
    };
    for (const [name, addresses] of Object.entries(answers)) {
      names.set(`${name}.llm.test`, addresses);
      const got = await send(port, { path: at(`${name}.llm.test`), headers: OWN }).done;
      expect(got.status, name).toBe(502);
      expect(whyOf(got), name).toBe("private");
      // What a proxy program made up says what to do about it; nothing else does.
      expect(got.body.includes("HTTPS_PROXY"), name).toBe(name === "proxy");
    }
    // A service the editor knows neither, wherever else its name was made to point.
    names.set("api.moonshot.cn", ["127.0.0.3"]);
    expect(whyOf(await send(port).done)).toBe("private");
    expect(whyOf(await send(port, { path: at("nowhere.llm.test"), headers: OWN }).done)).toBe(
      "unreachable",
    );
    expect(inside.seen).toEqual([]);
    expect(provider.seen).toEqual([]);
  });

  test("connects to the address it checked: a name that turns to an inside one later does not get there", async () => {
    const port = await relay({ limits: { keepMs: 50 } });
    let lookups = 0;
    names.set("rebind.llm.test", () => (++lookups === 1 ? [SERVICE_ADDRESS] : ["127.0.0.3"]));
    const ask = () => send(port, { path: at("rebind.llm.test"), headers: OWN }).done;
    expect((await ask()).status).toBe(200);
    expect(lookups).toBe(1);
    // The connection it kept is gone by now: the next one looks the name up again, and is refused.
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(whyOf(await ask())).toBe("private");
    expect(inside.seen).toEqual([]);
  });

  test("checks the certificate against the name", async () => {
    const port = await relay();
    names.set("elsewhere.test", [SERVICE_ADDRESS]);
    const got = await send(port, { path: at("elsewhere.test"), headers: OWN }).done;
    expect(got.status).toBe(502);
    expect(whyOf(got)).toBe("unreachable");
    expect(got.body).toContain("certificate");
    expect(provider.seen).toEqual([]);
  });

  // 4. Redirects, headers and types.
  test("does not follow a redirect, nor pass it on", async () => {
    const port = await relay();
    provider.answer = (_request, response) => {
      response.writeHead(307, { location: "https://elsewhere.llm.test/v1/chat?token=secret" });
      response.end();
    };
    const got = await send(port).done;
    expect(got.status).toBe(502);
    expect(whyOf(got)).toBe("redirect");
    expect(got.headers).not.toHaveProperty("location");
    expect(got.body).toContain("https://elsewhere.llm.test/v1/chat");
    expect(got.body).not.toContain("secret");
    expect(provider.seen).toHaveLength(1);
    expect(asked).not.toContain("elsewhere.llm.test");
  });

  test("an answer sets nothing of the site, and is never a page or a script of it", async () => {
    const port = await relay();
    const types: [string | undefined, string][] = [
      ["text/html; charset=utf-8", "application/octet-stream"],
      ["application/javascript", "application/octet-stream"],
      ["image/svg+xml", "application/octet-stream"],
      ["text/event-stream; charset=utf-8", "text/event-stream; charset=utf-8"],
      ["application/json", "application/json"],
      ["text/plain; charset=utf-8", "text/plain; charset=utf-8"],
      // Of several types browsers take the last.
      ["text/plain; charset=utf-8, text/html", "application/octet-stream"],
      [undefined, "application/octet-stream"],
    ];
    for (const [type, expected] of types) {
      provider.answer = (_request, response) => {
        response.writeHead(401, {
          ...(type !== undefined && { "content-type": type }),
          "set-cookie": "a=theirs; Path=/",
          "www-authenticate": 'Basic realm="service"',
          "clear-site-data": '"*"',
          "access-control-allow-origin": "*",
          "x-ratelimit-remaining-requests": "7",
        });
        response.end("<script>parent.alert(1)</script>");
      };
      const got = await send(port).done;
      // What the service says when it refuses reaches the page.
      expect(got.status).toBe(401);
      expect(got.body).toContain("<script>");
      expect(got.headers["x-ratelimit-remaining-requests"]).toBe("7");
      expect(got.headers["content-type"], String(type)).toBe(expected);
      expect(got.headers["content-security-policy"]).toBe("default-src 'none'; sandbox");
      expect(got.headers["cross-origin-resource-policy"]).toBe("same-origin");
      expect(got.headers["x-content-type-options"]).toBe("nosniff");
      for (const name of [
        "set-cookie",
        "www-authenticate",
        "clear-site-data",
        "access-control-allow-origin",
      ])
        expect(got.headers, name).not.toHaveProperty(name);
    }
    // What the relay says itself too.
    const refused = await send(port, { path: at("nas") }).done;
    expect(refused.headers["content-security-policy"]).toBe("default-src 'none'; sandbox");
    expect(refused.headers["x-content-type-options"]).toBe("nosniff");
  });

  // 5. Nothing kept or said, and limits.
  test("says nothing of what goes through on the console", async () => {
    const said: string[] = [];
    const originals = { log: console.log, warn: console.warn, error: console.error };
    for (const name of ["log", "warn", "error"] as const)
      console[name] = (...parts: unknown[]) => void said.push(parts.join(" "));
    try {
      const port = await relay();
      await send(port).done;
      await send(port, { path: at("nowhere.llm.test"), headers: OWN }).done;
      await send(port, { headers: { ...PAGE, origin: "https://evil.example" } }).done;
    } finally {
      Object.assign(console, originals);
    }
    expect(said).toEqual([]);
  });

  test("a request too large never gets there, and one that grows too large is cut", async () => {
    const port = await relay({ limits: { requestBytes: 1000 } });
    const large = chat("x".repeat(2000));
    const declared = await send(port, { body: large }).done;
    expect(declared.status).toBe(413);
    expect(whyOf(declared)).toBe("tooLarge");
    expect(provider.seen).toEqual([]);
    const streamed = await send(port, { body: large, chunked: true }).done;
    expect(streamed.status).toBe(413);
    expect(whyOf(streamed)).toBe("tooLarge");
    expect(provider.seen.every((seen) => seen.body !== large)).toBe(true);
  });

  test("an answer too long is cut short, and the service with it", async () => {
    const port = await relay({ limits: { answerBytes: 1500 } });
    const got = await send(port, { body: chat("慢慢来") }).done;
    expect(got.status).toBe(200);
    expect(got.broken).toBe(true);
    expect(Buffer.byteLength(got.body)).toBeLessThanOrEqual(1500);
    await expect.poll(() => provider.seen[0]?.cut, { timeout: 2000 }).toBe(true);
  });

  test("takes so many at once, and a place is free again when the page stops", async () => {
    const port = await relay({ limits: { concurrent: 1 } });
    const slow = send(port, { body: chat("慢慢来") });
    await slow.started;
    const second = await send(port).done;
    expect(second.status).toBe(503);
    expect(whyOf(second)).toBe("busy");
    const stoppedAt = performance.now();
    slow.request.destroy();
    await expect.poll(() => provider.seen[0]?.cut, { timeout: 2000, interval: 10 }).toBe(true);
    expect(performance.now() - stoppedAt).toBeLessThan(1000);
    await expect.poll(async () => (await send(port).done).status, { timeout: 2000 }).toBe(200);
  });

  test("stopping before the answer began stops the service at once", async () => {
    const port = await relay();
    provider.answer = () => {};
    const thinking = send(port);
    await expect.poll(() => provider.seen.length, { timeout: 2000, interval: 10 }).toBe(1);
    thinking.request.destroy();
    await expect.poll(() => provider.seen[0]?.closed, { timeout: 2000, interval: 10 }).toBe(true);
  });

  test("lets go of a service that takes too long, to connect, to answer, or in all", async () => {
    const port = await relay({ limits: { connectMs: 300, idleMs: 300, totalMs: 900 } });
    names.set("silent.llm.test", [SILENT_ADDRESS]);
    const connecting = await send(port, { path: at("silent.llm.test"), headers: OWN }).done;
    expect(connecting.status).toBe(504);
    expect(whyOf(connecting)).toBe("timeout");
    provider.answer = () => {};
    const waiting = await send(port).done;
    expect(waiting.status).toBe(504);
    expect(whyOf(waiting)).toBe("timeout");
    provider.answer = openAiCompatible;
    const long = await send(port, { body: chat("慢慢来") }).done;
    expect(long.body).toContain(JSON.stringify(SLOW_WORD));
    expect(long.broken).toBe(true);
  });

  test("a status that HTTP does not have takes nothing down", async () => {
    const port = await relay();
    provider.answer = (_request, response) => {
      response.writeHead(999, { "content-type": "text/plain" });
      response.end("ok");
    };
    expect(whyOf(await send(port).done)).toBe("failed");
    provider.answer = openAiCompatible;
    expect((await send(port).done).status).toBe(200);
  });
});

// 7. A proxy.
describe("the proxy of HTTPS_PROXY", () => {
  /** An HTTP proxy that looks names up as it likes: every name is the service. */
  async function proxy(status = 200) {
    const heads: string[] = [];
    const server = createTcp((socket) => {
      socket.on("error", () => {});
      socket.once("data", (head) => {
        heads.push(head.toString("latin1"));
        if (status !== 200) {
          socket.end(`HTTP/1.1 ${status} No\r\n\r\n`);
          return;
        }
        const there = connect(provider.port, "127.0.0.2", () => {
          socket.write("HTTP/1.1 200 Connection established\r\nVia: test\r\n\r\n");
          socket.pipe(there).pipe(socket);
        });
        there.on("error", () => socket.destroy());
        socket.on("close", () => there.destroy());
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    opened.push(() => new Promise((resolve) => server.close(resolve)));
    return { heads, port: (server.address() as AddressInfo).port };
  }

  test("takes requests to services, looking their names up itself, and keeps the connection", async () => {
    const { heads, port: at443 } = await proxy();
    const env = { HTTPS_PROXY: `http://me:p%40ss@127.0.0.1:${at443}` };
    const port = await relay({ proxy: proxyFrom(env), env });
    // The names found here are often wrong where a proxy is needed.
    names.set("api.moonshot.cn", ["127.0.0.3"]);
    const got = await send(port).done;
    expect(got.status).toBe(200);
    expect(got.body).toContain("data: [DONE]");
    expect(asked).toEqual([]);
    expect(heads[0]).toContain(`CONNECT api.moonshot.cn:${provider.port} HTTP/1.1\r\n`);
    expect(heads[0]).toContain(
      `Proxy-Authorization: Basic ${Buffer.from("me:p@ss").toString("base64")}\r\n`,
    );
    expect(heads[0]).not.toContain(KEY);
    expect((await send(port).done).status).toBe(200);
    expect(heads).toHaveLength(1);
  });

  test("an address people gave has to be on the internet as this computer sees it, too", async () => {
    const { heads, port: at443 } = await proxy();
    const env = { HTTPS_PROXY: `127.0.0.1:${at443}` };
    const port = await relay({ proxy: proxyFrom(env), env });
    names.set("inside.llm.test", ["192.168.1.1"]);
    const got = await send(port, { path: at("inside.llm.test"), headers: OWN }).done;
    expect(whyOf(got)).toBe("private");
    expect(heads).toEqual([]);
    expect((await send(port, { path: at("gw.llm.test"), headers: OWN }).done).status).toBe(200);
  });

  test("NO_PROXY goes straight, and a proxy that does not answer is said so, without its password", async () => {
    const { port: refusing } = await proxy(403);
    const env = { https_proxy: `http://me:secret@127.0.0.1:${refusing}`, no_proxy: ".llm.test" };
    const port = await relay({ proxy: proxyFrom(env), env });
    const got = await send(port).done;
    expect(got.status).toBe(502);
    expect(whyOf(got)).toBe("proxy");
    expect(got.body).toContain("403");
    expect(got.body).not.toContain("secret");
    expect((await send(port, { path: at("gw.llm.test"), headers: OWN }).done).status).toBe(200);
  });

  test("reads the environment as curl does", () => {
    expect(proxyFrom({})).toBeUndefined();
    expect(proxyFrom({ HTTPS_PROXY: "" })).toBeUndefined();
    expect(proxyFrom({ HTTPS_PROXY: "http://proxy.corp:8080/" })).toEqual({
      hostname: "proxy.corp",
      port: 8080,
      tls: false,
      name: "proxy.corp:8080",
    });
    expect(() => proxyFrom({ HTTPS_PROXY: "socks5://127.0.0.1:1080" })).toThrow(/HTTP 代理/);
    const env = { NO_PROXY: "localhost, .corp,example.com" };
    expect(skipsProxy(env, "ai.corp")).toBe(true);
    expect(skipsProxy(env, "api.example.com")).toBe(true);
    expect(skipsProxy(env, "notexample.com")).toBe(false);
    expect(skipsProxy({ NO_PROXY: "*" }, "a.b")).toBe(true);
    expect(skipsProxy({}, "a.b")).toBe(false);
  });
});
