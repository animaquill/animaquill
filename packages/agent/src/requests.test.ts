import { describe, expect, it, vi } from "vitest";
import { askModel, type Endpoint } from "./pi.ts";
import { withoutChatter } from "./requests.ts";
import { failureOf } from "./services.ts";

describe("requests to services", () => {
  it("leave out what the libraries say of themselves, and keep the rest", async () => {
    const send = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response());
    await withoutChatter(send)("https://api.x/v1", {
      method: "POST",
      headers: {
        authorization: "Bearer k",
        "X-Stainless-Lang": "js",
        "user-agent": "x",
        "x-own": "1",
      },
    });
    const sent = new Headers(send.mock.calls[0]?.[1]?.headers);
    expect([...sent.keys()]).toEqual(["authorization", "x-own"]);
    expect(send.mock.calls[0]?.[1]?.method).toBe("POST");
  });

  it("tell the page of a site from the answer of a service, also where a model is asked", async () => {
    const page = withoutChatter(
      async () =>
        new Response("<!doctype html><title>Gateway</title>", {
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
    );
    for (const protocol of [
      "openai-completions",
      "openai-responses",
      "anthropic-messages",
    ] as const) {
      const said = await askModel(
        { service: "own", protocol, baseUrl: "https://gw.example", model: "m", fetch: page },
        "sk-1234567890",
        { prompt: "hi", maxTokens: 16 },
      );
      expect(!said.ok && failureOf(said.error).kind, protocol).toBe("notApi");
    }
    // A page that says something went wrong is that.
    const down = withoutChatter(
      async () =>
        new Response("<h1>502 Bad Gateway</h1>", {
          status: 502,
          headers: { "content-type": "text/html" },
        }),
    );
    expect((await down("https://gw.example")).status).toBe(502);
  });

  it("ask for only what a service that lets pages send little allows", async () => {
    // Kimi and Fireworks answer a page only where it sends nothing but these.
    const allowed = ["accept", "authorization", "content-type"];
    const seen: string[][] = [];
    const endpoint: Endpoint = {
      service: "moonshot",
      protocol: "openai-completions",
      baseUrl: "https://api.moonshot.cn/v1",
      model: "kimi-k3.1-pro",
      catalog: "moonshotai-cn",
      fetch: withoutChatter(async (_input, init) => {
        seen.push([...new Headers(init?.headers).keys()]);
        return Response.json({ error: { message: "no" } }, { status: 401 });
      }),
    };
    await askModel(endpoint, "sk-1234567890", { prompt: "hi", maxTokens: 16 });
    expect(seen).toHaveLength(1);
    for (const name of seen[0] ?? []) expect(allowed).toContain(name);
  });
});
