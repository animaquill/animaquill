import { describe, expect, it } from "vitest";
import { knownModels } from "./pi.ts";
import { withoutKeys } from "./secrets.ts";
import {
  SERVICE_GROUPS,
  SERVICE_KINDS,
  checkBaseUrl,
  completeBaseUrl,
  failureOf,
  kindOf,
  listModels,
  needsKey,
  recommendedOf,
  timedOut,
} from "./services.ts";

const KEY = "sk-ant-api03-ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

describe("keys", () => {
  it("never show in what services say", () => {
    const said = `401 invalid x-api-key ${KEY}; key ends in ${KEY.slice(-8)}, starts ${KEY.slice(0, 12)}`;
    const clean = withoutKeys(said, [KEY]);
    expect(clean).not.toContain(KEY.slice(-8));
    expect(clean).not.toContain(KEY.slice(0, 12));
    expect(clean).toContain("401 invalid x-api-key");
  });

  it("go also when only their shape is known", () => {
    expect(withoutKeys("Incorrect API key provided: sk-proj-****abcd1234")).not.toContain("abcd");
    expect(withoutKeys("key AIzaSyA1234567890abcdefg is bad")).not.toContain("AIza");
    expect(withoutKeys("Authorization: Bearer abcdefghijklmnop")).not.toContain("abcdefghij");
  });
});

describe("failures", () => {
  it("are told apart by what calls for different advice", () => {
    expect(failureOf("TypeError: Failed to fetch").kind).toBe("network");
    expect(failureOf("Connection error.").kind).toBe("network");
    expect(failureOf("network error").kind).toBe("cut");
    expect(failureOf("Anthropic stream ended before message_stop").kind).toBe("cut");
    expect(failureOf('401 {"error":{"type":"authentication_error"}}').kind).toBe("key");
    expect(failureOf("429 rate_limit_error").kind).toBe("rate");
    expect(failureOf("404 model not found").kind).toBe("notFound");
    expect(failureOf("529 overloaded").kind).toBe("server");
    expect(failureOf("something else").kind).toBe("other");
    // An account with nothing left is not a wrong key, whatever the status says.
    for (const said of [
      '403 {"code":30001,"message":"Sorry, your account balance is insufficient"}',
      '402 {"error":{"message":"Insufficient Balance"}}',
      '429 {"error":{"code":"1113","message":"余额不足或无可用资源包，请充值。"}}',
      '429 {"error":{"code":"insufficient_quota","message":"You exceeded your current quota"}}',
      "400 Your credit balance is too low to access the Anthropic API",
    ])
      expect(failureOf(said).kind, said).toBe("quota");
    expect(failureOf("429 Quota exceeded for metric: requests per minute").kind).toBe("rate");
    expect(failureOf("403 Token is invalid").kind).toBe("key");
    expect(failureOf(`401 ${KEY}`, [KEY]).message).not.toContain(KEY);
  });
});

describe("services", () => {
  it("each kind has a protocol and, unless people give one, an https address", () => {
    const ids = new Set(SERVICE_KINDS.map((kind) => kind.id));
    expect(ids.size).toBe(SERVICE_KINDS.length);
    for (const kind of SERVICE_KINDS) {
      if (kind.custom) expect(kind.baseUrl).toBe("");
      else if (kind.local) expect(kind.baseUrl).toMatch(/^http:\/\/localhost:\d+\//);
      else {
        expect(kind.baseUrl).toMatch(/^https:\/\/[^/]+/);
        // Every one of them says where its keys are made, and what it starts with.
        expect(kind.keyUrl).toMatch(/^https:\/\//);
        expect(kind.recommended?.length).toBeGreaterThan(0);
      }
      expect(needsKey(kind.id)).toBe(!kind.custom && !kind.local);
    }
  });

  it("take addresses of https, and of http for servers of one's own", () => {
    expect(checkBaseUrl("https://api.example.com/v1/")).toBe("https://api.example.com/v1");
    expect(checkBaseUrl("http://localhost:11434/v1")).toBe("http://localhost:11434/v1");
    expect(checkBaseUrl("ftp://x")).toBeUndefined();
    expect(checkBaseUrl("https://user:pass@x.com")).toBeUndefined();
    expect(checkBaseUrl("not a url")).toBeUndefined();
  });

  it("take an address as people paste it, without what goes in front", () => {
    for (const [typed, meant] of [
      [" api.example.com/v1/ ", "https://api.example.com/v1"],
      ["relay.example:8443", "https://relay.example:8443"],
      ["https://api.example.com/v1", "https://api.example.com/v1"],
      ["http://relay.example/v1", "http://relay.example/v1"],
      // This computer and the network around it have no https.
      ["localhost:11434/v1", "http://localhost:11434/v1"],
      ["127.0.0.1:8080", "http://127.0.0.1:8080"],
      ["[::1]:8080/v1", "http://[::1]:8080/v1"],
      ["192.168.1.5:3000/v1", "http://192.168.1.5:3000/v1"],
      ["10.0.0.2/v1", "http://10.0.0.2/v1"],
      ["172.20.0.2:3000", "http://172.20.0.2:3000"],
      ["nas.local/v1", "http://nas.local/v1"],
      ["nas:3000/v1", "http://nas:3000/v1"],
      ["172.32.0.2/v1", "https://172.32.0.2/v1"],
      ["10.example.com", "https://10.example.com"],
    ] as const)
      expect(completeBaseUrl(typed), typed).toBe(meant);
    for (const typed of [
      "",
      "relay",
      "relay example",
      "ftp://x.com",
      "/v1",
      "user:pass@x.com",
      "x.com/v1?key=1",
      "https://",
    ])
      expect(completeBaseUrl(typed), typed).toBeUndefined();
  });

  it("each kind is in one of the groups that adding a service shows", () => {
    for (const kind of SERVICE_KINDS) expect(SERVICE_GROUPS).toContain(kind.group);
    expect(SERVICE_KINDS.filter((kind) => kind.group === "own").every((kind) => kind.custom)).toBe(
      true,
    );
  });

  it("start new services with the recommended models they have, and none where they have none", () => {
    const start = (kind: string, ids: readonly string[]) => {
      const found = kindOf(kind);
      if (!found) throw new Error("kind missing");
      return recommendedOf(
        found,
        ids.map((id) => ({ id, ...(id.startsWith("embed") && { chat: false }) })),
      );
    };
    expect(
      start("anthropic", ["claude-haiku-5-5", "claude-opus-5-6", "claude-sonnet-5-6"]),
    ).toEqual(["claude-sonnet-5-6", "claude-opus-5-6"]);
    // Nothing recommended is there: people pick, rather than get the first ones of a long list.
    expect(start("dashscope", ["qwen-a", "qwen-b"])).toEqual([]);
    // Names with a date: the newest one.
    expect(
      start("volcengine", [
        "doubao-seed-2-1-pro-260915",
        "doubao-seed-2-1-pro-261201",
        "doubao-seed-2-1-pro-preview",
      ]),
    ).toEqual(["doubao-seed-2-1-pro-261201"]);
    // What is on people's own computer they put there: all that can talk.
    expect(start("ollama", ["qwen3.8:27b", "embed-x", "gemma4"])).toEqual([
      "qwen3.8:27b",
      "gemma4",
    ]);
  });

  it("recommend models pi knows, where pi knows the service, the first one seeing pictures", async () => {
    for (const kind of SERVICE_KINDS) {
      if (!kind.catalog) continue;
      const known = await knownModels(kind.catalog, kind.protocol);
      const found = recommendedOf(kind, known);
      expect(found, kind.id).toEqual(kind.recommended);
      expect(known.find((model) => model.id === found[0])?.image, kind.id).toBe(true);
    }
  });

  it("list their models, and say why when they cannot", async () => {
    const seen: { url: string; headers: Record<string, string> }[] = [];
    const answering = (status: number, body: unknown): typeof fetch =>
      (async (url: string, init: RequestInit) => {
        seen.push({ url, headers: init.headers as Record<string, string> });
        return new Response(JSON.stringify(body), { status });
      }) as typeof fetch;
    const listed = await listModels("openai-completions", "https://api.x/v1", "k-123456789", {
      fetch: answering(200, { data: [{ id: "b" }, { id: "a" }] }),
    });
    expect(listed).toEqual({ ok: true, models: [{ id: "a" }, { id: "b" }] });
    expect(seen[0]).toMatchObject({
      url: "https://api.x/v1/models",
      headers: { authorization: "Bearer k-123456789" },
    });

    const google = await listModels("google-generative-ai", "https://g/v1beta", "AIzaKEY", {
      fetch: answering(200, {
        models: [
          {
            name: "models/gemini-x",
            displayName: "Gemini X",
            supportedGenerationMethods: ["generateContent"],
          },
          { name: "models/embed", supportedGenerationMethods: ["embedContent"] },
        ],
      }),
    });
    expect(google).toEqual({
      ok: true,
      models: [
        { id: "embed", chat: false },
        { id: "gemini-x", name: "Gemini X" },
      ],
    });

    const refused = await listModels("anthropic-messages", "https://a", KEY, {
      fetch: answering(401, { error: { message: `invalid x-api-key ${KEY}` } }),
    });
    expect(refused.ok).toBe(false);
    if (!refused.ok) {
      expect(refused.failure.kind).toBe("key");
      expect(refused.failure.message).not.toContain(KEY);
    }

    const blocked = await listModels("anthropic-messages", "https://a", KEY, {
      fetch: (async () => {
        throw new TypeError("Failed to fetch");
      }) as typeof fetch,
    });
    expect(!blocked.ok && blocked.failure.kind).toBe("network");
  });

  it("do not wait for ever for a list, and take only JSON for one", async () => {
    const silent: typeof fetch = (_input, init) =>
      new Promise((_done, fail) => {
        init?.signal?.addEventListener("abort", () => fail(init.signal?.reason));
      });
    const late = await listModels("openai-completions", "https://api.x/v1", KEY, {
      fetch: silent,
      timeoutMs: 20,
      signal: new AbortController().signal,
    });
    expect(!late.ok && late.failure.kind).toBe("network");
    expect(!late.ok && timedOut(late.failure)).toBe(true);
    // A model that says nothing in time is told the same way.
    expect(failureOf("timeout after 20003 ms Request was aborted.").kind).toBe("network");
    expect(failureOf("504 Gateway timeout").kind).toBe("server");

    const page = await listModels("openai-completions", "https://api.x", KEY, {
      fetch: async () => new Response(`<html>${KEY}</html>`),
    });
    expect(!page.ok && page.failure.kind).toBe("notApi");
    expect(JSON.stringify(page)).not.toContain(KEY);
  });

  it("list the models of one that takes its key in a header of its own", async () => {
    const seen: Headers[] = [];
    // The key is among the service's own headers, and there is no key besides.
    const listed = await listModels("openai-completions", "https://azure.example/v1", "", {
      headers: { "api-key": "k-123456789" },
      fetch: async (_input, init) => {
        seen.push(new Headers(init?.headers));
        return Response.json({ data: [{ id: "a" }] });
      },
    });
    expect(listed.ok).toBe(true);
    expect(seen[0]?.get("api-key")).toBe("k-123456789");
    expect(seen[0]?.has("authorization")).toBe(false);
  });
});
