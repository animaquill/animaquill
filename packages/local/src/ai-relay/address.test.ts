import { afterEach, describe, expect, test, vi } from "vitest";
import { testModel, withoutChatter } from "@animaquill/agent";
import { BUILT_IN_HOSTS, SERVICE_KINDS } from "@animaquill/agent/services";
import { AI_RELAY_META, aiRelayOf, relayAddressOf, relayFetch } from "@animaquill/host/ai-relay";
import { requestHeadersFor } from "./headers.ts";
import { checkHostname, targetOf } from "./target.ts";

/**
 * The address of the relay that the editor makes of a service's (`relayAddressOf` of
 * @animaquill/host), and where the relay takes it (target.ts): the same.
 */

const ORIGIN = "http://animaquill.localhost:7651";

describe("the editor and the relay", () => {
  test("agree on where each service is", () => {
    const known = SERVICE_KINDS.flatMap(({ baseUrl, local }) =>
      baseUrl === "" || local ? [] : [baseUrl],
    );
    for (const baseUrl of [...known, "https://API.Example.com/v1/"]) {
      const relayed = relayAddressOf(baseUrl, ORIGIN);
      expect(relayed, baseUrl).toBeDefined();
      const service = new URL(baseUrl);
      // The way the libraries add their paths to an address.
      const at = new URL(`${relayed}/chat/completions?alt=sse`);
      expect(at.origin).toBe(ORIGIN);
      expect(targetOf(`${at.pathname}${at.search}`), baseUrl).toEqual({
        hostname: service.hostname,
        path: `${service.pathname.replace(/\/$/, "")}/chat/completions?alt=sse`,
      });
      // pi tells services apart by their address: the relay's still has the service's name in it.
      expect(relayed).toContain(service.hostname);
    }
  });

  test("agree on what the relay does not take", () => {
    for (const baseUrl of [
      "http://api.example.com/v1",
      "http://localhost:11434/v1",
      "https://api.example.com:8443/v1",
      "https://user:password@api.example.com/v1",
      "https://127.0.0.1/v1",
      "https://[::1]/v1",
      "https://api.example.com/v1?key=x",
      "not an address",
    ])
      expect(relayAddressOf(baseUrl, ORIGIN), baseUrl).toBeUndefined();
  });

  test("the services the editor knows are names the relay goes to", () => {
    expect(BUILT_IN_HOSTS.size).toBeGreaterThan(5);
    for (const name of BUILT_IN_HOSTS) expect(checkHostname(name), name).toBe(name);
  });
});

const relay = aiRelayOf(
  { querySelector: (what: string) => (what.includes(AI_RELAY_META) ? {} : null) } as never,
  ORIGIN,
);

test("a page has a relay only where the server it came from says so", () => {
  expect(relay).toBeDefined();
  expect(aiRelayOf({ querySelector: () => null }, ORIGIN)).toBeUndefined();
});

describe("the headers a service gets", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** Those the browser sends for one request, straight or to the relay. */
  async function sent(
    protocol: Parameters<typeof testModel>[0]["protocol"],
    headers: Readonly<Record<string, string>>,
    key: string,
    relayed: boolean,
  ): Promise<Record<string, string>> {
    const seen: Headers[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      seen.push(new Headers(init?.headers ?? (input instanceof Request ? input.headers : {})));
      return new Response("{}", { status: 500 });
    });
    const baseUrl = "https://gw.example.com/v1";
    await testModel(
      {
        service: "openai-compatible",
        protocol,
        baseUrl,
        model: "model-x",
        settings: { headers },
        ...(relayed && relay && { fetch: withoutChatter(relayFetch(relay, true)) }),
      },
      key,
    );
    return Object.fromEntries(seen[0] ?? []);
  }

  test("are the same through the relay as straight, also those people set in place of a library's", async () => {
    const own = {
      Authorization: "Bearer theirs",
      "Anthropic-Beta": "theirs-2026-01-01",
      "X-Api-Key": "theirs",
      "OpenAI-Beta": "theirs=v1",
      "x-gateway-team": "video",
    };
    for (const protocol of [
      "openai-completions",
      "openai-responses",
      "anthropic-messages",
    ] as const)
      for (const key of ["sk-0123456789", ""]) {
        // The relay names itself and asks for answers it can count, whoever asks.
        const {
          host: _host,
          "user-agent": _agent,
          "accept-encoding": _encoding,
          ...through
        } = requestHeadersFor(await sent(protocol, own, key, true), "gw.example.com");
        const { "user-agent": _browser, ...straight } = await sent(protocol, own, key, false);
        expect(through, `${protocol} ${key}`).toEqual(straight);
        expect(through["authorization"], `${protocol} ${key}`).toBe("Bearer theirs");
        expect(through["anthropic-beta"], `${protocol} ${key}`).toBe("theirs-2026-01-01");
      }
  });
});
