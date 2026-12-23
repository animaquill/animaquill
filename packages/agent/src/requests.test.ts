import { describe, expect, it, vi } from "vitest";
import { askModel, type Endpoint } from "./pi.ts";
import { withoutChatter } from "./requests.ts";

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
