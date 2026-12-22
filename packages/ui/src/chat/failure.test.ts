import { failureOf, kindOf } from "@animaquill/agent";
import { describe, expect, it } from "vitest";
import { createI18n } from "../i18n/i18n.ts";
import { failureText, firstSaid } from "./failure.ts";

describe("what people read when a service cannot be talked to", () => {
  it("says what may be wrong when nothing could be reached, and what is where a service takes no web page", async () => {
    const { t } = await createI18n();
    const failure = failureOf("TypeError: Failed to fetch");
    const at = (kind: string, name: string, baseUrl = kindOf(kind)?.baseUrl ?? "") =>
      failureText(t, failure, { kind, name, baseUrl }).advice;
    expect(at("anthropic", "Anthropic")).toBe(
      "连不上 Anthropic，可能断网了，也可能这家服务不让浏览器直接连。",
    );
    expect(at("moonshot", "Kimi")).toBe("Kimi 不让网页直接连它，要换一个能从浏览器连的地址。");
    // At an address of people's own it may well answer: then it is as with any other.
    expect(at("moonshot", "Kimi", "https://gateway.example/v1")).toContain("可能断网了");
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
    expect(quota.advice).toBe("公司的 <DeepSeek> 的额度用完了。");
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
