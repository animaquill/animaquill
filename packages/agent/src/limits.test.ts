/**
 * How long answers may be, what happens to one that is cut off there, and a model that turns out
 * to take no pictures. Requests go to a stubbed fetch: no service is called.
 */
import { ProblemSet, ProjectStore, aiTask } from "@animaquill/core";
import { createProject } from "@animaquill/schema";
import { CallerState, createToolset } from "@animaquill/tools";
import { afterEach, describe, expect, it, vi } from "vitest";
import { toolSpecsOf } from "./assistant.ts";
import { Conversation, type TaskTarget } from "./conversation.ts";
import type { AttachedImage, ChatEntry } from "./entries.ts";
import {
  CUT_OFF,
  GO_ON,
  MOST_CUT_OFF,
  THOUGHT_OUT,
  piModelOf,
  runTask,
  testModel,
  unlimited,
  type Endpoint,
  type FakeAnswer,
  type FakeEndpoint,
} from "./pi.ts";
import { refusesPictures } from "./services.ts";

// oxlint-disable-next-line no-explicit-any -- bodies of requests
type Body = Record<string, any>;

const own = (protocol: Endpoint["protocol"], model: string, more: Partial<Endpoint> = {}) =>
  ({
    service: "own",
    protocol,
    baseUrl: "https://ai.example.com/v1",
    model,
    ...more,
  }) as Endpoint;

const claude = (model: string): Endpoint => ({
  service: "anthropic",
  protocol: "anthropic-messages",
  baseUrl: "https://api.anthropic.com",
  model,
  catalog: "anthropic",
});

/** Every request of what `run` does, all answered with this failure. */
async function requestsOf(run: () => Promise<unknown>, message = "stub"): Promise<Body[]> {
  const sent: Body[] = [];
  vi.stubGlobal("fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
    sent.push(JSON.parse(String(init?.body ?? "{}")));
    return new Response(JSON.stringify({ error: { type: "x", message } }), { status: 400 });
  });
  await run();
  return sent;
}

const taskOn = (endpoint: Endpoint, call = {}) =>
  requestsOf(() =>
    runTask({
      endpoint,
      key: async () => "sk-test",
      system: "S",
      tools: [],
      call,
      history: [],
      prompt: "hi",
      signal: new AbortController().signal,
      onEvent: () => {},
    }),
  ).then(([body]) => body ?? {});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("how long an answer may be", () => {
  const limits = ["max_tokens", "max_completion_tokens", "max_output_tokens"];

  it("is up to the service for a model nobody knows, where the protocol lets it", async () => {
    for (const protocol of ["openai-completions", "openai-responses"] as const) {
      const body = await taskOn(own(protocol, "some-new-model"));
      expect(body.model).toBe("some-new-model");
      for (const field of limits) expect(body, protocol).not.toHaveProperty(field);
    }
    // Anthropic's wants a number.
    const body = await taskOn(own("anthropic-messages", "some-new-model"));
    expect(body.max_tokens).toBe(32_000);
  });

  it("is what people or a pack said, for a model nobody knows", async () => {
    const said = await taskOn(
      own("openai-completions", "some-new-model", { settings: { maxTokens: 9000 } }),
    );
    expect(said.max_tokens ?? said.max_completion_tokens).toBe(9000);
    const packed = await taskOn(own("anthropic-messages", "some-new-model"), {
      maxOutputTokens: 64_000,
    });
    expect(packed.max_tokens).toBe(64_000);
  });

  it("leaves nothing but the limit out of a request, also where Google has it", () => {
    expect(unlimited({ model: "m", max_tokens: 1, temperature: 1 })).toEqual({
      model: "m",
      temperature: 1,
    });
    expect(unlimited({ model: "m", config: { maxOutputTokens: 1, tools: [] } })).toEqual({
      model: "m",
      config: { tools: [] },
    });
  });

  it("is that of the closest version pi knows", async () => {
    const opus = await piModelOf(claude("claude-opus-5-6"));
    expect(opus).toMatchObject({ id: "claude-opus-5-6", maxTokens: 128_000 });
    expect(opus.contextWindow).toBe(1_000_000);
    for (const model of ["claude-sonnet-5-6", "claude-fable-5-2"])
      expect((await piModelOf(claude(model))).maxTokens, model).toBe(128_000);
  });

  it("leaves room for the thinking in the test of a connection", async () => {
    const [body] = await requestsOf(() => testModel(claude("claude-opus-5-6"), "sk-test"));
    expect(body?.max_tokens).toBeGreaterThanOrEqual(4096);
  });
});

function chatOn(fake: readonly FakeAnswer[], more: Partial<TaskTarget> = {}) {
  const store = ProjectStore.create(createProject({ name: "截断" }));
  const caller = new CallerState();
  const heard: unknown[][] = [];
  const conversation = new Conversation({ onAnswer: () => caller.beginAnswer() });
  const endpoint: FakeEndpoint = { fake, heard: (messages) => heard.push([...messages]) };
  const target: TaskTarget = {
    endpoint,
    key: async () => undefined,
    maxToolCalls: 50,
    system: "test",
    tools: (task) =>
      toolSpecsOf(
        createToolset(
          { store: () => store, origin: () => aiTask(task), problems: () => new ProblemSet() },
          caller,
        ),
      ),
    ...more,
  };
  const said = () => conversation.getSnapshot().entries;
  return { store, conversation, target, heard, said };
}

/** The words of the messages a request had, by who said them. */
const wordsOf = (messages: readonly unknown[] | undefined) =>
  (messages ?? [])
    .map((message) => {
      const { role, content } = message as { role: string; content: unknown };
      const text =
        typeof content === "string"
          ? content
          : (content as { type: string; text?: string }[])
              .map((part) => part.text ?? `<${part.type}>`)
              .join("");
      return `${role}: ${text}`;
    })
    .filter((line) => !line.startsWith("system:"));

const edit = (time: string) => ({
  name: "aq_edit",
  args: { operations: [{ op: "marker.add", timeline: "main", time }] },
});

describe("an answer cut off at its limit", () => {
  it("goes on where it stopped, as the same task", async () => {
    const { conversation, target, heard, said } = chatOn([
      { text: "第一段，写到一", cutOff: true },
      { text: "半，写完了。" },
    ]);
    const outcome = await conversation.send("写长一点", target);
    expect(outcome?.end).toBe("done");
    expect(wordsOf(heard[1])).toEqual([
      "user: 写长一点",
      "assistant: 第一段，写到一",
      `user: ${GO_ON}`,
    ]);
    expect(said().map((entry) => entry.role)).toEqual(["user", "assistant", "assistant"]);
    expect(said()[1]).toMatchObject({ end: "length" });
  });

  it("gives later requests the same words, so that they stay cached", async () => {
    const { conversation, target, heard } = chatOn([
      { text: "一", cutOff: true },
      { text: "二" },
      { text: "三" },
    ]);
    await conversation.send("写", target);
    await conversation.send("再写", target);
    expect(wordsOf(heard[2])).toEqual([
      "user: 写",
      "assistant: 一",
      `user: ${GO_ON}`,
      "assistant: 二",
      "user: 再写",
    ]);
  });

  it("runs none of its calls, and says how to do them in parts", async () => {
    const { conversation, target, heard, said, store } = chatOn([
      { calls: [edit("1")], cutOff: true },
      { calls: [edit("2")] },
      { text: "好了" },
    ]);
    expect((await conversation.send("加标记", target))?.end).toBe("done");
    expect(wordsOf(heard[1]).at(-1)).toBe(`toolResult: ${CUT_OFF}`);
    expect(said()[2]).toMatchObject({ role: "tool", ok: false, text: CUT_OFF });
    const markers = Object.values(store.getState().timelines.main?.markers ?? {});
    expect(markers.map((marker) => marker.time)).toEqual(["2"]);
  });

  it("is told to act, not to go on, where all of it went into thinking", async () => {
    const { conversation, target, heard, said } = chatOn([
      { thinking: "先想想画面，再想想", cutOff: true },
      { text: "好了" },
      { text: "又好了" },
    ]);
    expect((await conversation.send("写", target))?.end).toBe("done");
    expect(wordsOf(heard[1]).at(-1)).toBe(`user: ${THOUGHT_OUT}`);
    expect(said().at(-1)).toMatchObject({ text: "好了", end: "done" });
    // The next request says it the same way.
    await conversation.send("再写", target);
    expect(wordsOf(heard[2])).toEqual([
      "user: 写",
      `user: ${THOUGHT_OUT}`,
      "assistant: 好了",
      "user: 再写",
    ]);
  });

  it("ends the task after a few in a row, for people to see", async () => {
    const { conversation, target, said } = chatOn(
      Array.from({ length: 10 }, () => ({ text: "长", cutOff: true as const })),
    );
    expect((await conversation.send("写", target))?.end).toBe("length");
    expect(said().filter((entry) => entry.role === "assistant")).toHaveLength(MOST_CUT_OFF);
  });
});

describe("a model that turns out to take no pictures", () => {
  const picture: AttachedImage = {
    image: "a".repeat(64),
    mimeType: "image/png",
    width: 10,
    height: 10,
    bytes: 100,
    note: "[image 1: a picture]",
  } as AttachedImage;

  const REFUSED = "400 Invalid content: unknown variant `image_url`, expected `text`";
  const withPictures = (fake: readonly FakeAnswer[], here = true) => {
    const blind = vi.fn();
    const chat = chatOn(fake, {
      pictures: {
        sees: true,
        read: async () => (here ? { data: "AAAA", mimeType: "image/png" } : undefined),
        refused: () => "blind",
        blind,
      },
    });
    return { ...chat, blind };
  };

  it("is only remembered as one after the same request went through without them", async () => {
    const { conversation, target, blind, heard } = withPictures([
      { error: REFUSED },
      { error: "400 something else is wrong" },
    ]);
    expect((await conversation.send("看图", target, [picture]))?.end).toBe("failed");
    expect(heard).toHaveLength(2);
    expect(blind).not.toHaveBeenCalled();
  });

  it("is not told from a request that had no picture in it", async () => {
    for (const [images, here] of [
      [[], true],
      [[picture], false],
    ] as const) {
      const { conversation, target, blind, heard } = withPictures([{ error: REFUSED }], here);
      expect((await conversation.send("你好", target, images))?.end).toBe("failed");
      expect(heard).toHaveLength(1);
      expect(blind).not.toHaveBeenCalled();
    }
  });

  it("gets the message again without them, and is remembered", async () => {
    const { conversation, target, heard, said, blind } = withPictures([
      { error: REFUSED },
      { text: "看不到图，但是好了" },
    ]);
    expect((await conversation.send("看图", target, [picture]))?.end).toBe("done");
    expect(blind).toHaveBeenCalledTimes(1);
    expect(wordsOf(heard[0])[0]).toContain("<image>");
    expect(wordsOf(heard[1])[0]).toContain("not attached: this model cannot receive pictures");
    expect(wordsOf(heard[1])[0]).not.toContain("<image>");
    const failed = said().filter(
      (entry: ChatEntry) => entry.role === "assistant" && entry.end === "failed",
    );
    expect(failed).toEqual([]);
  });

  it("is told from a picture that is too large or broken", () => {
    for (const words of [
      "Invalid content type. image_url is only supported by certain models.",
      "No endpoints found that support image input",
      "This model does not support image input",
      "messages[1].content must be a string",
      "image input is not supported - hint: you may need to provide the mmproj",
      "Image input is not enabled for this model",
      "At most 0 image(s) may be provided in one request",
      "deepseek-chat is not a multimodal model",
      "Failed to deserialize: unknown variant `image_url`, expected `text`",
      "This model does not support images.",
      "Unsupported content type: image_url",
      "Images are not supported by this model. Supported formats: text",
    ])
      expect(refusesPictures(words), words).toBe(true);
    for (const words of [
      "messages.0.content.1.image.source.base64: image exceeds 5 MB maximum",
      "Could not process image",
      "Invalid image data",
      "image/tiff is not a valid media type",
      "400 You uploaded an unsupported image. Please make sure your image has of one the following formats: ['png', 'jpeg', 'gif', 'webp'].",
      "image format 'image/avif' is not supported",
      "unsupported image media type",
      "Unsupported image",
      "Animated GIF images are not supported",
      "The model does not support image generation",
      "This model does not support images larger than 5 MB",
      "tool use is not supported",
      "Overloaded",
    ])
      expect(refusesPictures(words), words).toBe(false);
  });
});
