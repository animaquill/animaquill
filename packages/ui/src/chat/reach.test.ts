import { failureOf, kindOf } from "@animaquill/agent";
import { AI_RELAY_META, aiRelayOf, relayRefusalBody, type RelayRefusal } from "@animaquill/host";
import { afterEach, describe, expect, it, vi } from "vitest";
import { blocksBrowsers, fetchOf, relayTroubleIn } from "./reach.ts";

afterEach(() => vi.unstubAllGlobals());

const ORIGIN = "http://animaquill.localhost:7651";
const relay = aiRelayOf(
  { querySelector: (what: string) => (what.includes(AI_RELAY_META) ? {} : null) } as never,
  ORIGIN,
);

/** The network: services straight from the page, and the relay, each as it answers. */
function network(answers: { straight?: () => Response; relay?: () => Response }) {
  const went: { url: string; headers: Headers }[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    went.push({ url, headers: new Headers(init?.headers) });
    const answer = url.startsWith(ORIGIN) ? answers.relay : answers.straight;
    if (!answer) throw new TypeError("Failed to fetch");
    return answer();
  });
  return went;
}

const refusal = (why: RelayRefusal, status = 502) =>
  Response.json(relayRefusalBody(why, ""), { status });
const at = (id: string) => ({ kind: id, baseUrl: kindOf(id)?.baseUrl ?? "" });

describe("how a request gets to a service", () => {
  it("is straight from the page where there is no relay, or it does not go there", () => {
    expect(fetchOf(undefined, at("minimax"))).toBeUndefined();
    expect(fetchOf(relay, at("ollama"))).toBeUndefined();
    expect(
      fetchOf(relay, { kind: "openai-compatible", baseUrl: "http://192.168.1.2:8080/v1" }),
    ).toBeUndefined();
  });

  it("is through the relay at once for a service that answers no page, at its own address", async () => {
    const went = network({ relay: () => Response.json("ok") });
    const send = fetchOf(relay, at("minimax"));
    const headers = { "x-api-key": "sk-1", "x-team": "video" };
    const answer = await send?.("https://api.minimaxi.com/anthropic/v1/models?limit=9", {
      headers,
    });
    expect(await answer?.json()).toBe("ok");
    expect(went.map(({ url }) => url)).toEqual([
      `${ORIGIN}/ai-relay/https/api.minimaxi.com/anthropic/v1/models?limit=9`,
    ]);
    expect(Object.fromEntries(went[0]?.headers ?? [])).toEqual({
      "x-animaquill-relay": "1",
      "aq-pass-x-api-key": "sk-1",
      "aq-pass-x-team": "video",
    });
    expect(blocksBrowsers(at("minimax"))).toBe(true);
    expect(blocksBrowsers({ kind: "minimax", baseUrl: "https://gw.example" })).toBe(false);
  });

  it("is straight for the others, and through the relay once the page cannot read the answer", async () => {
    const own = { kind: "openai-compatible", baseUrl: "https://one.example/v1" };
    const send = fetchOf(relay, own) as typeof fetch;
    let went = network({ straight: () => new Response("straight") });
    expect(await (await send("https://one.example/v1/models")).text()).toBe("straight");
    expect(went).toHaveLength(1);
    went = network({ relay: () => Response.json("over") });
    expect(await (await send("https://one.example/v1/models")).json()).toBe("over");
    expect(went).toHaveLength(2);
    // People gave this address, which the relay wants to hear.
    expect(went[1]?.headers.get("x-animaquill-relay-own")).toBe("1");
    // From then on it goes that way without trying in vain first.
    await send("https://one.example/v1/models");
    expect(went).toHaveLength(3);
  });

  it("knows a web page through the relay, which gives it as bytes", async () => {
    const own = { kind: "openai-compatible", baseUrl: "https://two.example" };
    network({
      relay: () =>
        new Response("<html>", { headers: { "content-type": "application/octet-stream" } }),
    });
    const answer = await fetchOf(relay, own)?.("https://two.example/models");
    expect(answer?.ok).toBe(false);
    expect(failureOf(`400 ${await answer?.text()}`).kind).toBe("notApi");
  });

  it("says what the page saw where neither way gets there, and nothing goes again once stopped", async () => {
    const went = network({ relay: () => refusal("unreachable") });
    const send = fetchOf(relay, { kind: "openai-compatible", baseUrl: "https://three.example/v1" });
    await expect(send?.("https://three.example/v1/models")).rejects.toThrow("Failed to fetch");
    expect(went).toHaveLength(2);
    // One that hides why it refuses a key: that the relay does not reach it either says it was not
    // the key.
    const openai = at("openai");
    const answer = await fetchOf(relay, openai)?.(`${openai.baseUrl}/models`);
    expect(relayTroubleIn((await answer?.text()) ?? "")).toBe("failed");
    went.length = 0;
    const signal = AbortSignal.abort();
    await expect(send?.("https://three.example/v1/models", { signal })).rejects.toThrow();
    expect(went).toHaveLength(1);
  });

  it("tells the server on this computer being gone, and leaves what passes to pass", async () => {
    const send = fetchOf(relay, at("minimax")) as typeof fetch;
    const ask = async () => {
      const answer = await send("https://api.minimaxi.com/anthropic/v1/models");
      return [answer.status, relayTroubleIn(await answer.text())];
    };
    network({});
    expect(await ask()).toEqual([421, "stopped"]);
    network({ relay: () => refusal("private") });
    expect(await ask()).toEqual([421, "proxy"]);
    network({ relay: () => refusal("busy", 503) });
    expect(await ask()).toEqual([503, "failed"]);
    // What the service itself says stays as it is.
    network({ relay: () => Response.json({ error: "no" }, { status: 502 }) });
    expect(await ask()).toEqual([502, undefined]);
  });
});
