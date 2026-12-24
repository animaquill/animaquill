import { failureOf, kindOf } from "@animaquill/agent";
import { relayRefusalBody, type RelayRefusal } from "@animaquill/host";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../i18n/i18n.ts";
import { failureText, firstSaid } from "./failure.ts";

afterEach(() => vi.unstubAllGlobals());

describe("what people read when a service cannot be talked to", () => {
  it("says what an answer that could not be read most likely was, each with a way out", async () => {
    const { t } = await createI18n();
    const failure = failureOf("TypeError: Failed to fetch");
    const at = (kind: string, name: string, baseUrl = kindOf(kind)?.baseUrl ?? "") => {
      const { advice, reason } = failureText(t, failure, { kind, name, baseUrl });
      return [reason, advice];
    };
    expect(at("deepseek", "DeepSeek")).toEqual(["network", "连不上 DeepSeek。"]);
    // Out of reach from most of China, which goes before anything about the key.
    for (const kind of ["anthropic", "google", "groq"])
      expect(at(kind, "它")).toEqual(["network", "连不上 它，先确认能访问国外。"]);
    // They hide why they refuse a key from pages.
    for (const kind of ["openai", "cerebras"])
      expect(at(kind, "它")).toEqual([
        "unseen",
        "连不上 它。先确认能访问国外；能访问的话，多半是 key 不对。",
      ]);
    expect(at("volcengine", "豆包")).toEqual(["unseen", "连不上 豆包，多半是 key 不对。"]);
    expect(at("anthropic", "它", "https://gateway.example")).toEqual(["network", "连不上 它。"]);
    expect(at("openai", "OpenAI", "https://gateway.example/v1")[0]).toBe("network");
    // It answers no page at all; at an address of people's own it may well.
    expect(at("minimax", "MiniMax")).toEqual([
      "blocked",
      "MiniMax 不让网页直接连，在电脑上运行 AnimaQuill 就能用。",
    ]);
    expect(at("minimax", "MiniMax", "https://gateway.example/v1")[0]).toBe("network");
    expect(at("ollama", "Ollama")[0]).toBe("local");
    expect(at("openai-compatible", "我的", "http://127.0.0.1:8080/v1")[0]).toBe("local");
  });

  it("says of plain http beyond the local network that a page over https gets nothing there", async () => {
    const { t } = await createI18n();
    const failure = failureOf("TypeError: Failed to fetch");
    const at = (baseUrl: string) => {
      const service = { kind: "openai-compatible", name: "我的", baseUrl };
      const { advice, reason } = failureText(t, failure, service);
      return [reason, advice];
    };
    const far = ["http://203.0.113.5:3000/v1", "http://api.example/v1"];
    const near = ["http://192.168.1.5:3000/v1", "http://nas:3000/v1", "http://nas.local/v1"];
    vi.stubGlobal("location", new URL("https://app.example/"));
    for (const address of far)
      expect(at(address), address).toEqual([
        "blocked",
        "浏览器不让网页连这个 http:// 地址，在电脑上运行 AnimaQuill 就能用。",
      ]);
    for (const address of [...near, "https://api.example/v1"])
      expect(at(address), address).toEqual(["network", "连不上 我的。"]);
    // From this computer itself it is as any other.
    vi.stubGlobal("location", new URL("http://animaquill.localhost:7651/"));
    for (const address of [...far, ...near])
      expect(at(address), address).toEqual(["network", "连不上 我的。"]);
  });

  it("does not blame the key where no answer came in time", async () => {
    const { t } = await createI18n();
    const late = failureOf("timeout after 20001 ms Request was aborted.");
    const at = (kind: string) =>
      failureText(t, late, { kind, name: "它", baseUrl: kindOf(kind)?.baseUrl ?? "" }).advice;
    expect(at("openai")).toBe("连不上 它，先确认能访问国外。");
    expect(at("volcengine")).toBe("连不上 它。");
  });

  it("says that an address is not the one of an AI interface", async () => {
    const { t } = await createI18n();
    const page = failureOf("not JSON: <!doctype html>");
    const at = (kind: string) =>
      failureText(t, page, { kind, name: "它", baseUrl: "https://gateway.example" });
    expect(at("openai-compatible").advice).toBe(
      "这个地址不像 AI 接口，检查一下地址，一般以 /v1 结尾。",
    );
    // Its addresses have no /v1.
    expect(at("anthropic-compatible").advice).toBe("这个地址不像 AI 接口，检查一下地址。");
    expect(at("anthropic-compatible").reason).toBe("notApi");
  });

  it("says that this computer is offline, but not of a program on it", async () => {
    const { t } = await createI18n();
    vi.stubGlobal("navigator", { onLine: false });
    const failure = failureOf("TypeError: Failed to fetch");
    const at = (kind: string) =>
      failureText(t, failure, { kind, name: kind, baseUrl: kindOf(kind)?.baseUrl ?? "" });
    expect(at("openai").reason).toBe("offline");
    expect(at("openai").advice).toBe("断网了。");
    expect(at("ollama").reason).toBe("local");
  });

  it("tells the server on this computer being gone from the service being out of reach", async () => {
    const { t } = await createI18n();
    const minimax = { kind: "minimax", name: "MiniMax", baseUrl: kindOf("minimax")?.baseUrl ?? "" };
    const said = (why: RelayRefusal) =>
      failureText(t, failureOf(`421 ${JSON.stringify(relayRefusalBody(why, "x"))}`), minimax);
    expect(said("stopped").reason).toBe("stopped");
    expect(said("unreachable").reason).toBe("network");
    expect(said("private").advice).toBe(
      "连不上 MiniMax。开着代理软件的话，设好 HTTPS_PROXY 再启动电脑上的 AnimaQuill。",
    );
    expect(said("unreachable").detail).not.toContain("aq-relay");
  });

  it("says each kind of failure in one sentence of its own, the service by its name", async () => {
    const { t } = await createI18n();
    const where = {
      name: "公司的 <DeepSeek>",
      kind: "openai-compatible",
      baseUrl: "https://deepseek.example/v1",
    };
    const said = (message: string) => failureText(t, failureOf(message), where).advice;
    // One sentence each, none of the others in it, no advice to go to the settings: buttons do.
    const sentences = [
      said("TypeError: Failed to fetch"),
      said("401 invalid x-api-key"),
      said("429 Too many requests"),
      said("404 model not found"),
      said("500 Internal Server Error"),
      said("prompt is too long: 250000 tokens"),
      said("something else"),
    ];
    expect(new Set(sentences).size).toBe(sentences.length);
    for (const sentence of sentences) {
      expect(sentence).not.toContain("设置");
      expect(sentence.split("。").filter(Boolean)).toHaveLength(1);
    }
    expect(sentences[0]).toContain("公司的 <DeepSeek>");
    expect(sentences[3]).toBe("公司的 <DeepSeek> 找不到这个模型。");
    expect(sentences[5]).toBe("上下文满了。");
    // What the service said, where the failure has no kind of its own.
    expect(sentences[6]).toBe("公司的 <DeepSeek> 说：something else");
    // A quota used up is not too many requests: trying again soon does not help.
    const quota = failureText(
      t,
      failureOf(
        '429 {"error":{"message":"You exceeded your current quota, please check your plan"}}',
      ),
      where,
    );
    expect(quota.reason).toBe("quota");
    expect(quota.advice).toBe("公司的 <DeepSeek> 的余额或额度用完了。");
    expect(failureText(t, failureOf("429 Too many requests"), where).reason).toBe("rate");
    // A service of no name known.
    expect(failureText(t, failureOf("401")).advice).toBe("服务的 key 不对。");
  });

  it("takes the first sentence of what a service said, out of its JSON", () => {
    expect(firstSaid('400 {"error":{"message":"Invalid image. Try another one."}}')).toBe(
      "Invalid image.",
    );
    expect(firstSaid("500 upstream died\nstack trace")).toBe("upstream died");
    expect(firstSaid("x".repeat(200))).toHaveLength(80);
    expect(firstSaid("")).toBe("");
  });
});
