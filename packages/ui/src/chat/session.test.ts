import type { FakeEndpoint } from "@animaquill/agent";
import {
  ProblemSet,
  ProjectStore,
  withId,
  type ObjectRef,
  type UndoResult,
} from "@animaquill/core";
import {
  memoryChatImages,
  memoryChats,
  memoryKeys,
  memoryUnsentWords,
  type ChatImageStore,
  type ChatStore,
  type UnsentWords,
  type WindowMemory,
  type SettingsStore,
} from "@animaquill/host";
import { createProject } from "@animaquill/schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SelectionFacts } from "@animaquill/tools";
import { ModelPacks } from "./packs.ts";
import {
  ChatSession,
  KEPT_IDLE,
  titlePrompt,
  WITHHELD,
  type ChatSessionOptions,
} from "./session.ts";
import { AiSettingsStore } from "./settings.ts";

/** The memory of a window, as `Host.windowMemory` is. */
function windowMemory(): WindowMemory & { readonly values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
    read: (key) => values.get(key),
    write: (key, value) => void values.set(key, value),
  };
}

function setup(
  where: {
    memory?: WindowMemory;
    chats?: ChatStore;
    ask?: ChatSessionOptions["ask"];
    images?: ChatImageStore;
    tools?: ChatSessionOptions["tools"];
    held?: ChatSessionOptions["held"];
    unsent?: UnsentWords;
  } = {},
) {
  const values = new Map<string, unknown>();
  const settings: SettingsStore = {
    load: async (key) => values.get(key),
    save: async (key, value) => void values.set(key, structuredClone(value)),
    listen: () => () => {},
  };
  const ai = new AiSettingsStore(settings, memoryKeys(), {
    saveFailed: () => {},
    keyFailed: () => {},
  });
  const chats = where.chats ?? memoryChats();
  const first = ProjectStore.create(createProject({ name: "第一个" }));
  let project: { store: ProjectStore; key: string } | undefined = { store: first, key: "p1" };
  const listeners = new Set<() => void>();
  const undone: UndoResult[] = [];
  let fake: FakeEndpoint | undefined;
  const problems = new ProblemSet({ reports: ["runtime"] });
  const packs = new ModelPacks(settings, { saveFailed: () => {} });
  let shown: SelectionFacts | undefined;
  const chat = new ChatSession({
    chats,
    ai,
    packs,
    project: () => project,
    subscribeProject: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    selection: () => shown,
    problems: () => problems,
    undone: (result) => undone.push(result),
    fake: () => fake,
    ...(where.memory && { memory: where.memory }),
    ...(where.images && { images: where.images }),
    ...(where.tools && { tools: where.tools }),
    ...(where.held && { held: where.held }),
    unsent: where.unsent,
    // No title from a model unless a test asks for one: it would be one more request.
    ask: where.ask ?? (async () => ({ ok: false })),
  });
  const open = (next: typeof project) => {
    project = next;
    for (const listener of listeners) listener();
  };
  const markers = (store = first) => Object.values(store.getState().timelines.main?.markers ?? {});
  return {
    ai,
    packs,
    chat,
    chats,
    first,
    values,
    undone,
    open,
    markers,
    problems,
    fake: (endpoint: FakeEndpoint) => (fake = endpoint),
    /** What the editor shows from now on: the timeline, the playhead and what is selected. */
    select: (clips: string[], playhead = "0") => {
      shown = { timeline: "main", playhead, clips };
    },
  };
}

const addMarker = (time: string) => ({
  name: "aq_edit",
  args: { operations: [{ op: "marker.add", timeline: "main", time }] },
});
const rename = (name: string) => ({
  name: "aq_edit",
  args: { operations: [{ op: "project.rename", name }] },
});

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the chat", () => {
  it("says what is missing before a message can go out", async () => {
    const { ai, chat } = setup();
    await chat.send("你好");
    expect(chat.getSnapshot().hold).toBe("noService");
    const id = ai.add("deepseek", "DeepSeek") as string;
    await chat.send("你好");
    expect(chat.getSnapshot().hold).toBe("noKey");
    // Also with a model on: without a key nothing would come of it.
    ai.setEnabled(id, "deepseek-chat", true);
    await chat.send("你好");
    expect(chat.getSnapshot().hold).toBe("noKey");
    const other = ai.add("siliconflow", "硅基流动") as string;
    await ai.remove(id);
    await ai.setKey(other, "sk-0123456789");
    await chat.send("你好");
    expect(chat.getSnapshot().hold).toBe("noModel");
    expect(chat.getSnapshot().conversation?.getSnapshot().entries).toEqual([]);
  });

  it("sends to the default model, with the reasoning people set for it", async () => {
    const sent: { url: string; body: Record<string, unknown> }[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      sent.push({ url: String(input), body: JSON.parse(String(init?.body ?? "{}")) });
      return new Response(
        `data: ${JSON.stringify({
          id: "c",
          object: "chat.completion.chunk",
          created: 1,
          model: "deepseek-v4-pro",
          choices: [{ index: 0, delta: { content: "好" }, finish_reason: "stop" }],
        })}\n\ndata: [DONE]\n\n`,
        { status: 200, headers: { "content-type": "text/event-stream" } },
      );
    });
    try {
      const { ai, chat } = setup();
      ai.add("anthropic", "Anthropic", { enabled: ["claude-opus-5-5"] });
      const deepseek = ai.add("deepseek", "DeepSeek", { enabled: ["deepseek-flash"] }) as string;
      ai.setDefault({ service: deepseek, model: "deepseek-v4-pro" });
      ai.setReasoning("deepseek-v4-pro", "high");
      await ai.setKey(deepseek, "sk-deepseek-0123456789");
      expect(await chat.send("你好")).toMatchObject({ end: "done" });
      expect(sent.map(({ url }) => url)).toEqual(["https://api.deepseek.com/chat/completions"]);
      expect(sent[0]?.body).toMatchObject({ model: "deepseek-v4-pro" });
      expect(JSON.stringify(sent[0]?.body)).toMatch(/"(reasoning_effort|thinking)"/);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("lets people take back what a task changed, and do it again", async () => {
    const { chat, fake, markers, undone } = setup();
    fake({ fake: [{ calls: [addMarker("1"), addMarker("2")] }, { text: "加好了" }] });
    const outcome = await chat.send("加两个标记");
    expect(outcome?.end).toBe("done");
    expect(markers()).toHaveLength(2);
    const task = outcome?.task as string;
    expect(chat.undoState(task)).toBe("undo");

    chat.undoTask(task);
    expect(markers()).toHaveLength(0);
    expect(undone.at(-1)?.ok).toBe(true);
    expect(chat.undoState(task)).toBe("redo");
    chat.redoTask(task);
    expect(markers()).toHaveLength(2);
  });

  it("goes back to before a turn: that one and every later one, and does them again", async () => {
    const { chat, fake, markers, first } = setup();
    fake({ fake: [{ calls: [addMarker("1")] }, { text: "一" }] });
    const one = (await chat.send("第一轮"))?.task as string;
    fake({ fake: [{ calls: [addMarker("2"), addMarker("3")] }, { text: "二" }] });
    const two = (await chat.send("第二轮"))?.task as string;
    // Another conversation's change and people's own stay.
    first.execute(
      { type: "marker.add", params: { timeline: "main", time: "4", name: "别的" } },
      { origin: "ai:elsewhere" },
    );
    expect(markers()).toHaveLength(4);
    expect(chat.canGoBack(one)).toBe(true);
    const plan = chat.backPlan(one);
    expect(plan).toMatchObject({
      from: one,
      places: 3,
      kept: 0,
      rows: [
        { task: one, places: 1, kept: 0 },
        { task: two, places: 2, kept: 0 },
      ],
    });
    const outcome = await chat.backTo(plan as NonNullable<typeof plan>);
    expect(outcome).toEqual({ done: true, places: 3, taken: [two, one] });
    expect(markers().map(({ name }) => name)).toEqual(["别的"]);
    expect(chat.canGoBack(one)).toBe(false);
    expect([chat.undoState(one), chat.undoState(two)]).toEqual(["redo", "redo"]);
    await chat.redoBack(outcome?.done ? outcome.taken : []);
    expect(markers()).toHaveLength(4);
  });

  it("goes back to before a turn only as the list said", async () => {
    const { chat, fake, markers, first } = setup();
    fake({ fake: [{ calls: [addMarker("1")] }, { text: "一" }] });
    const one = (await chat.send("第一轮"))?.task as string;
    const plan = chat.backPlan(one) as NonNullable<ReturnType<typeof chat.backPlan>>;
    // People take away what the turn added while the list is open.
    const [marker] = markers();
    first.execute({
      type: "marker.remove",
      params: { timeline: "main", marker: (marker as { id: string }).id },
    });
    const outcome = await chat.backTo(plan);
    expect(outcome).toMatchObject({
      done: false,
      plan: { places: 0, rows: [{ task: one, whyNot: "changed" }] },
    });
  });

  it("keeps conversations by project, and comes back to the last one", async () => {
    const { chat, chats, fake, open, first } = setup();
    fake({ fake: [{ text: "第一个项目的回答" }] });
    await chat.send("第一个项目");
    await chat.flush();
    expect((await chats.list("p1")).map(({ title }) => title)).toEqual(["第一个项目"]);

    const second = ProjectStore.create(createProject({ name: "第二个" }));
    open({ store: second, key: "p2" });
    expect(chat.getSnapshot().conversation?.getSnapshot().entries).toEqual([]);

    open({ store: first, key: "p1" });
    await vi.waitFor(() =>
      expect(chat.getSnapshot().conversation?.getSnapshot().entries).toHaveLength(2),
    );
    chat.newConversation();
    expect(chat.getSnapshot().conversation?.getSnapshot().entries).toEqual([]);
    expect(chat.getSnapshot().saved).toHaveLength(1);
  });

  it("comes back after a reload with all that was said, also with a draft in its box", async () => {
    const memory = windowMemory();
    const { chat, chats, fake } = setup({ memory });
    fake({ fake: [{ text: "好" }] });
    await chat.send("第一句");
    await chat.flush();
    const id = chat.getSnapshot().id as string;
    chat.drafts.write("p1", id, "写到一半");

    const again = setup({ memory, chats });
    await vi.waitFor(() =>
      expect(again.chat.getSnapshot().conversation?.getSnapshot().entries).toHaveLength(2),
    );
    expect(again.chat.getSnapshot().id).toBe(id);
    expect(again.chat.drafts.read("p1", id)).toBe("写到一半");
  });

  it("keeps what AI read with the conversation, and goes on from it when it is opened again", async () => {
    const { chat, chats, fake, first } = setup();
    fake({ fake: [{ calls: [{ name: "aq_project_status", args: {} }] }, { text: "看过了" }] });
    await chat.send("看看项目");
    await chat.flush();
    const id = chat.getSnapshot().id as string;
    const kept = await chats.load("p1", id);
    expect(kept?.caller).toMatchObject({ version: 1, lastRead: expect.any(String) });

    // A new conversation has read nothing: a change of what is there is refused.
    chat.newConversation();
    fake({ fake: [{ calls: [rename("新名字")] }, { text: "x" }] });
    await chat.send("改名");
    expect(first.getState().manifest.name).toBe("第一个");
    const results = [
      ...(chat
        .getSnapshot()
        .conversation?.resultsOf(chat.getSnapshot().conversation?.tasks.at(-1) ?? "")
        .values() ?? []),
    ];
    expect(results[0]?.text).toContain("error not-read");

    // The one from before has: it goes on.
    await chat.open(id);
    fake({ fake: [{ calls: [rename("新名字")] }, { text: "改好了" }] });
    await chat.send("改名");
    expect(first.getState().manifest.name).toBe("新名字");
  });

  it("has what scene code threw only in aq_check_run, after the code changed", async () => {
    const { chat, fake, problems } = setup();
    let written = "";
    let checked = "";
    fake({
      fake: [
        {
          calls: [
            { name: "aq_file_write", args: { path: "code/move.js", text: "export const a = ;\n" } },
          ],
        },
        (results) => {
          written = results.at(-1)?.text ?? "";
          // The editor ran the code meanwhile, and it threw.
          problems.report("runtime", "scenes", [
            withId({
              source: "runtime",
              severity: "error",
              code: "scene-error",
              params: {},
              file: "code/move.js",
              line: 1,
              detail: "SyntaxError: Unexpected token ';'",
            }),
          ]);
          return { calls: [{ name: "aq_check_run", args: {} }] };
        },
        (results) => ((checked = results.at(-1)?.text ?? ""), { text: "查过了" }),
      ],
    });
    await chat.send("写一段代码");
    expect(written).toContain("wrote code/move.js");
    expect(written).not.toContain("scene-error");
    expect(checked).toContain("scene-error");
    expect(checked).toContain("SyntaxError: Unexpected token");
    // A list of what is wrong: nothing in it tells the model what to do about it.
    expect(checked).not.toMatch(/\bfix (the|it|them)\b|\byou should\b/i);
  });

  it("keeps the last answer as soon as the task ends, for people who leave right after", async () => {
    // Nothing that waits gets to run: what is kept, is kept when the task ends.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const { chat, chats, fake } = setup();
      fake({ fake: [{ calls: [addMarker("1")] }, { text: "加好了" }] });
      await chat.send("加一个标记");
      const kept = await chats.load("p1", chat.getSnapshot().id as string);
      expect(kept?.entries.at(-1)).toMatchObject({ role: "assistant", text: "加好了" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops a task when the project goes, and does not touch the next one", async () => {
    const { chat, fake, open, markers } = setup();
    const second = ProjectStore.create(createProject({ name: "第二个" }));
    let switched = false;
    fake({
      fake: [
        { text: "先说点什么", calls: [addMarker("1")] },
        () => {
          if (!switched) {
            switched = true;
            open({ store: second, key: "p2" });
          }
          return { calls: [addMarker("2")] };
        },
        { text: "x" },
      ],
    });
    const outcome = await chat.send("加标记");
    expect(outcome?.end).toBe("stopped");
    expect(markers()).toHaveLength(1);
    expect(markers(second)).toHaveLength(0);
  });
});

describe("asking before a change of the project", () => {
  /** Waits until so many changes wait for people, or fails. */
  const waiting = async (chat: ChatSession, count: number) => {
    for (let tries = 0; tries < 200; tries += 1) {
      if (chat.getSnapshot().approvals.length === count) return chat.getSnapshot().approvals;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw new Error(`${chat.getSnapshot().approvals.length} changes wait, not ${count}`);
  };

  it("asks for each change while the setting is on, and writes only once allowed", async () => {
    const { ai, chat, fake, markers } = setup();
    ai.setAskBeforeEdit(true);
    fake({ fake: [{ calls: [addMarker("1")] }, { calls: [addMarker("2")] }, { text: "好了" }] });
    const sent = chat.send("加两个标记");
    const [first] = await waiting(chat, 1);
    expect(first?.request.tool).toBe("aq_edit");
    expect(first?.request.changes).toHaveLength(1);
    expect(markers()).toHaveLength(0);
    chat.answerApproval(first?.id ?? "", "once");
    // The next change is asked again.
    const [second] = await waiting(chat, 1);
    expect(second?.id).not.toBe(first?.id);
    expect(markers()).toHaveLength(1);
    chat.answerApproval(second?.id ?? "", "once");
    expect((await sent)?.end).toBe("done");
    expect(markers()).toHaveLength(2);
    expect(chat.getSnapshot().approvals).toEqual([]);
    const results = chat.getSnapshot().conversation?.getSnapshot().entries ?? [];
    expect(
      results.filter((entry) => entry.role === "tool").map((entry) => entry.data?.approved),
    ).toEqual(["once", "once"]);
  });

  it("allows the rest of the task with 'task', and asks again in the next one", async () => {
    const { ai, chat, fake, markers } = setup();
    ai.setAskBeforeEdit(true);
    fake({ fake: [{ calls: [addMarker("1")] }, { calls: [addMarker("2")] }, { text: "好了" }] });
    const sent = chat.send("加两个标记");
    const [first] = await waiting(chat, 1);
    chat.answerApproval(first?.id ?? "", "task");
    expect((await sent)?.end).toBe("done");
    expect(markers()).toHaveLength(2);
    fake({ fake: [{ calls: [addMarker("3")] }, { text: "好了" }] });
    const next = chat.send("再加一个");
    const [again] = await waiting(chat, 1);
    expect(markers()).toHaveLength(2);
    chat.answerApproval(again?.id ?? "", "no");
    expect((await next)?.end).toBe("done");
    expect(markers()).toHaveLength(2);
  });

  it("writes nothing when people say no, nor the rest of that answer", async () => {
    const { ai, chat, fake, markers } = setup();
    ai.setAskBeforeEdit(true);
    fake({ fake: [{ calls: [addMarker("1"), addMarker("2")] }, { text: "那你想怎么改？" }] });
    const sent = chat.send("加两个标记");
    const [first] = await waiting(chat, 1);
    chat.answerApproval(first?.id ?? "", "no");
    expect((await sent)?.end).toBe("done");
    expect(markers()).toHaveLength(0);
    const tools = (chat.getSnapshot().conversation?.getSnapshot().entries ?? []).filter(
      (entry) => entry.role === "tool",
    );
    expect(tools.map((entry) => entry.role === "tool" && entry.data)).toEqual([
      { declined: true },
      { afterDeclined: true },
    ]);
  });

  it("does not allow the change, with what people wrote for AI, which goes on with it", async () => {
    const { ai, chat, fake, markers } = setup();
    ai.setAskBeforeEdit(true);
    fake({ fake: [{ calls: [addMarker("1")] }, { text: "好，改放到 3 秒" }] });
    // Nothing waits yet: nothing to answer.
    expect(chat.declineWith("放到 3 秒")).toBe(false);
    const sent = chat.send("加个标记");
    await waiting(chat, 1);
    // Only words: a block of the editor as what it says; nothing of only spaces.
    expect(chat.declineWith("   ")).toBe(false);
    expect(chat.declineWith("放到 [0:03/00](aq://time?timeline=main&t=3) 那里")).toBe(true);
    expect((await sent)?.end).toBe("done");
    expect(markers()).toHaveLength(0);
    const entries = chat.getSnapshot().conversation?.getSnapshot().entries ?? [];
    const declined = entries.find((entry) => entry.role === "tool");
    expect(declined?.role === "tool" && declined.data).toEqual({
      declined: true,
      said: "放到 0:03/00 那里",
    });
    expect(declined?.role === "tool" && declined.text).toContain(
      'The user said: "放到 0:03/00 那里"',
    );
    // The same task went on: one message of people, the answer after the result.
    expect(entries.filter((entry) => entry.role === "user")).toHaveLength(1);
    expect(entries.at(-1)).toMatchObject({ role: "assistant", text: "好，改放到 3 秒" });
  });

  it("writes nothing of what waits when the task stops", async () => {
    const { ai, chat, fake, markers } = setup();
    ai.setAskBeforeEdit(true);
    fake({ fake: [{ calls: [addMarker("1")] }, { text: "好了" }] });
    const sent = chat.send("加一个标记");
    const [first] = await waiting(chat, 1);
    chat.stop();
    expect((await sent)?.end).toBe("stopped");
    expect(chat.getSnapshot().approvals).toEqual([]);
    // Clicked after it stopped: nothing.
    chat.answerApproval(first?.id ?? "", "once");
    expect(markers()).toHaveLength(0);
  });

  it("asks from the next change on once turned on during a task, and stops asking once off", async () => {
    const { ai, chat, fake, markers } = setup();
    fake({
      fake: [
        { calls: [addMarker("1")] },
        () => {
          ai.setAskBeforeEdit(true);
          return { calls: [addMarker("2")] };
        },
        { text: "好了" },
      ],
    });
    const sent = chat.send("加两个标记");
    const [asked] = await waiting(chat, 1);
    expect(markers()).toHaveLength(1);
    ai.setAskBeforeEdit(false);
    chat.answerApproval(asked?.id ?? "", "once");
    expect((await sent)?.end).toBe("done");
    expect(markers()).toHaveLength(2);
  });
});

describe("a conversation of its own", () => {
  /** A service that answers every request with its model's name, and the requests it got. */
  function stubService() {
    const sent: Record<string, unknown>[] = [];
    vi.stubGlobal("fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      sent.push(body);
      return new Response(
        `data: ${JSON.stringify({
          id: "c",
          object: "chat.completion.chunk",
          created: 1,
          model: body.model,
          choices: [{ index: 0, delta: { content: String(body.model) }, finish_reason: "stop" }],
        })}\n\ndata: [DONE]\n\n`,
        { status: 200, headers: { "content-type": "text/event-stream" } },
      );
    });
    return sent;
  }

  it("keeps its model and reasoning; another conversation has the default, which the star changes", async () => {
    const sent = stubService();
    try {
      const chats = memoryChats();
      const { ai, chat } = setup({ chats });
      const id = ai.add("deepseek", "DeepSeek", {
        enabled: ["deepseek-v4-pro", "deepseek-flash"],
      }) as string;
      ai.setDefault({ service: id, model: "deepseek-v4-pro" });
      await ai.setKey(id, "sk-deepseek-0123456789");

      chat.chooseModel({ service: id, model: "deepseek-flash" });
      chat.chooseReasoning("high");
      await chat.send("一");
      expect(sent.at(-1)).toMatchObject({ model: "deepseek-flash" });
      // The settings did not change.
      expect(ai.getSnapshot().default).toEqual({ service: id, model: "deepseek-v4-pro" });
      expect(ai.getSnapshot().reasoningFor).toBeUndefined();
      const first = chat.getSnapshot().id as string;
      await chat.flush();
      expect(await chats.load("p1", first)).toMatchObject({
        model: { service: id, model: "deepseek-flash" },
        reasoning: "high",
      });

      chat.newConversation();
      expect(chat.modelNow()).toMatchObject({ ref: { model: "deepseek-v4-pro" }, own: false });
      await chat.send("二");
      expect(sent.at(-1)).toMatchObject({ model: "deepseek-v4-pro" });
      // Its first message settled its model: a new default is for new conversations.
      ai.setDefault({ service: id, model: "deepseek-flash" });
      await chat.send("三");
      expect(sent.at(-1)).toMatchObject({ model: "deepseek-v4-pro" });

      await chat.open(first);
      expect(chat.getSnapshot()).toMatchObject({
        model: { service: id, model: "deepseek-flash" },
        reasoning: "high",
      });
      // Turned off in the settings: it says so, and nothing goes.
      ai.setEnabled(id, "deepseek-v4-pro", true);
      ai.setDefault({ service: id, model: "deepseek-v4-pro" });
      ai.setEnabled(id, "deepseek-flash", false);
      const before = sent.length;
      await chat.send("四");
      expect(chat.getSnapshot().hold).toBe("modelOff");
      expect(sent).toHaveLength(before);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("keeps a draft for each conversation in the window, and words that did not go go back", async () => {
    const memory = windowMemory();
    const { chat } = setup({ memory });
    const id = chat.getSnapshot().id as string;
    chat.drafts.write("p1", id, "说到一半");
    // No service: the words come back, ahead of what was typed since.
    chat.drafts.write("p1", id, "又打了几个字");
    await chat.send("先发的");
    expect(chat.getSnapshot().hold).toBe("noService");
    expect(chat.drafts.read("p1", id)).toBe("先发的\n\n又打了几个字");

    // Another window of the same tab after a reload: the conversation with the draft is open again.
    const again = setup({ memory });
    expect(again.chat.getSnapshot().id).toBe(id);
    expect(again.chat.drafts.read("p1", id)).toBe("先发的\n\n又打了几个字");
  });

  it("goes on in a new window with what was not sent in one that was closed", async () => {
    const unsent = memoryUnsentWords();
    const chats = memoryChats();
    const { chat } = setup({ memory: windowMemory(), chats, unsent });
    const id = chat.getSnapshot().id as string;
    chat.setPlanFirst(true);
    chat.drafts.write("p1", id, "做一个讲原子的视频");
    // Its tab is gone, and what it kept for itself with it.
    const next = setup({ memory: windowMemory(), chats, unsent });
    await vi.waitFor(() => expect(next.chat.getSnapshot().id).toBe(id));
    expect(next.chat.drafts.read("p1", id)).toBe("做一个讲原子的视频");
    expect(next.chat.getSnapshot().planFirst).toBe(true);
    // Once it is not there to be sent any more, a new window starts with nothing.
    next.chat.drafts.clear("p1", id);
    const last = setup({ memory: windowMemory(), chats, unsent });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(last.chat.drafts.read("p1", last.chat.getSnapshot().id as string)).toBe("");
  });

  describe("先出方案", () => {
    const plan = (title = "片头") => ({
      calls: [
        {
          name: "aq_propose",
          args: {
            kind: "plan",
            title,
            steps: [
              { text: "黑底淡入 logo", from: "0", to: "4" },
              { text: "标题逐字弹出", from: "4", to: "12" },
            ],
          },
        },
      ],
    });
    const users = (chat: ChatSession) =>
      (chat.getSnapshot().conversation?.getSnapshot().entries ?? []).flatMap((entry) =>
        entry.role === "user" ? [entry] : [],
      );
    const results = (chat: ChatSession, name: string) =>
      (chat.getSnapshot().conversation?.getSnapshot().entries ?? []).flatMap((entry) =>
        entry.role === "tool" && entry.name === name ? [entry] : [],
      );

    it("keeps the project as it is while on: every change, even sent again, is held, and AI hands a plan", async () => {
      const { chat, fake, markers } = setup();
      chat.setPlanFirst(true);
      fake({
        fake: [
          {
            calls: [
              addMarker("1"),
              { name: "aq_edit", args: { ...addMarker("1").args, dry_run: true } },
              { name: "aq_edit", args: { ...addMarker("1").args, request_id: "r" } },
              { name: "aq_file_write", args: { path: "code/a.js", text: "x" } },
              { name: "aq_file_edit", args: { path: "code/a.js", edits: [] } },
            ],
          },
          { calls: [{ name: "aq_edit", args: { ...addMarker("1").args, request_id: "r" } }] },
          plan(),
        ],
      });
      await chat.send("做个片头");
      expect(markers()).toHaveLength(0);
      expect(users(chat)[0]?.plan).toBe(true);
      const held = [
        ...results(chat, "aq_edit"),
        ...results(chat, "aq_file_write"),
        ...results(chat, "aq_file_edit"),
      ];
      expect(held).toHaveLength(6);
      for (const entry of held) expect(entry.text).toMatch(/^error plan-first/);
      expect(results(chat, "aq_propose")[0]?.data?.plan).toMatchObject({ title: "片头" });
    });

    it("counts from the next message: switched while a task runs, that task goes on as it began", async () => {
      const { chat, fake, markers } = setup();
      fake({
        fake: [{ calls: [addMarker("1")] }, { text: "加好了，标记在第一秒。" }, plan()],
        charactersPerSecond: 40,
      });
      const first = chat.send("加个标记");
      await vi.waitFor(() => expect(chat.running).toBe(true));
      chat.setPlanFirst(true);
      chat.queue("再出个方案");
      expect(chat.getSnapshot().queued[0]?.plan).toBe(true);
      await first;
      expect(markers()).toHaveLength(1);
      expect(users(chat)[0]?.plan).toBeUndefined();
      await vi.waitFor(() => expect(users(chat)).toHaveLength(2));
      expect(users(chat)[1]?.plan).toBe(true);
      await vi.waitFor(() => expect(chat.running).toBe(false), { timeout: 10_000 });
    });

    it("the other way round: switched off while a task runs, that task still writes nothing", async () => {
      const { chat, fake, markers } = setup();
      chat.setPlanFirst(true);
      fake({
        fake: [{ text: "我先看看" }, { calls: [addMarker("1")] }, plan()],
        charactersPerSecond: 5,
      });
      const first = chat.send("做个片头");
      await vi.waitFor(() => expect(chat.running).toBe(true));
      chat.setPlanFirst(false);
      await first;
      expect(markers()).toHaveLength(0);
    });

    it("按这个做 sends the plan as people's message, switches it off, and the next turn changes the project", async () => {
      const memory = windowMemory();
      const { chat, fake, markers } = setup({ memory });
      chat.setPlanFirst(true);
      fake({ fake: [plan()] });
      await chat.send("做个片头");
      const call = results(chat, "aq_propose")[0]?.call as string;
      const project = chat.projectKey as string;
      const id = chat.getSnapshot().id as string;
      chat.planDrafts.write(project, id, call, [{ text: "改过的一行", from: "0", to: "4" }]);
      fake({ fake: [{ calls: [addMarker("1")] }, { text: "做好了" }] });
      await chat.acceptPlan(call, "按这个做：片头\n1. 改过的一行");
      expect(chat.getSnapshot().planFirst).toBe(false);
      expect(users(chat)[1]).toMatchObject({
        text: "按这个做：片头\n1. 改过的一行",
        fromPlan: call,
      });
      expect(users(chat)[1]?.plan).toBeUndefined();
      expect(markers()).toHaveLength(1);
      expect(chat.planDrafts.read(project, id, call)).toBeUndefined();
    });

    it("按这个做 that cannot go leaves the switch on and the plan as people changed it", async () => {
      const memory = windowMemory();
      const { chat, fake, ai } = setup({ memory });
      chat.setPlanFirst(true);
      fake({ fake: [plan()] });
      await chat.send("做个片头");
      const call = results(chat, "aq_propose")[0]?.call as string;
      const project = chat.projectKey as string;
      const id = chat.getSnapshot().id as string;
      const changed = [{ text: "改过的一行" }];
      chat.planDrafts.write(project, id, call, changed);
      // No service any more: nothing goes.
      fake(undefined as never);
      expect(ai.getSnapshot().services).toHaveLength(0);
      expect(await chat.acceptPlan(call, "按这个做：片头\n1. 改过的一行")).toBeUndefined();
      expect(users(chat)).toHaveLength(1);
      expect(chat.getSnapshot().planFirst).toBe(true);
      expect(chat.planDrafts.read(project, id, call)).toEqual(changed);
    });

    it("goes with its conversation: kept, read back, off in a new one", async () => {
      const { chat, chats, fake } = setup();
      fake({ fake: [{ text: "好" }] });
      await chat.send("你好");
      chat.setPlanFirst(true);
      await chat.flush();
      const id = chat.getSnapshot().id as string;
      expect((await chats.load("p1", id))?.planFirst).toBe(true);
      expect((await chats.list("p1"))[0]).not.toHaveProperty("planFirst");
      chat.newConversation();
      expect(chat.getSnapshot().planFirst).toBe(false);
      await chat.open(id);
      expect(chat.getSnapshot().planFirst).toBe(true);
      chat.setPlanFirst(false);
      await chat.flush();
      expect((await chats.load("p1", id))?.planFirst).toBeUndefined();
    });
  });

  it("queues messages while a task runs, and sends them once it is done", async () => {
    const { chat, fake } = setup();
    fake({ fake: [{ text: "一" }, { text: "二" }, { text: "三" }], charactersPerSecond: 20 });
    const running = chat.send("第一句");
    await vi.waitFor(() => expect(chat.running).toBe(true));
    chat.queue("第二句");
    chat.queue("第三句");
    expect(chat.unqueue(1)).toMatchObject({ text: "第三句" });
    expect(chat.getSnapshot().queued).toMatchObject([{ text: "第二句" }]);
    await running;
    await vi.waitFor(() =>
      expect(
        chat
          .getSnapshot()
          .conversation?.getSnapshot()
          .entries.filter((entry) => entry.role === "user")
          .map((entry) => (entry.role === "user" ? entry.text : "")),
      ).toEqual(["第一句", "第二句"]),
    );
    await vi.waitFor(() => expect(chat.running).toBe(false));
    expect(chat.getSnapshot().queued).toEqual([]);
  });

  it("keeps with each message what the editor showed as it was sent, which AI reads, and never with the words", async () => {
    const chats = memoryChats();
    const { chat, fake, select } = setup({ chats });
    select(["clip_first"], "3");
    const heard: unknown[] = [];
    fake({
      fake: [
        () => {
          // People select something else while AI works.
          select(["clip_second"], "8");
          return {
            calls: [
              { name: "aq_selection_read", args: { at: "sent" } },
              { name: "aq_selection_read", args: { at: "now" } },
            ],
          };
        },
        { text: "好" },
      ],
      heard: (messages) => heard.push(messages),
    });
    await chat.send("把这个放慢");
    const entries = chat.getSnapshot().conversation?.getSnapshot().entries ?? [];
    const user = entries.find((entry) => entry.role === "user");
    expect(user?.role === "user" && user.selection).toEqual({
      timeline: "main",
      playhead: "3",
      clips: ["clip_first"],
    });
    const results = entries.flatMap((entry) => (entry.role === "tool" ? [entry.text] : []));
    expect(results[0]).toContain('as the user sent "把这个放慢"');
    expect(results[0]).toContain("playhead=3");
    expect(results[0]).toContain("clip_first");
    expect(results[0]).not.toContain("clip_second");
    expect(results[1]).toContain('at "now"');
    expect(results[1]).toContain("clip_second");
    expect(results[1]).not.toContain("clip_first");
    // What the model got of the message is its words.
    const first = JSON.stringify(heard[0]);
    expect(first).toContain("把这个放慢");
    expect(first).not.toContain("clip_first");
    // It goes with the conversation as it is kept, and comes back with it.
    await chat.flush();
    const saved = await chats.load("p1", chat.getSnapshot().id as string);
    expect(saved?.entries[0]).toMatchObject({ selection: { clips: ["clip_first"] } });
    const reopened = setup({ chats });
    await reopened.chat.open(chat.getSnapshot().id as string);
    const back = reopened.chat.getSnapshot().conversation?.getSnapshot().entries[0];
    expect(back?.role === "user" && back.selection?.clips).toEqual(["clip_first"]);
  });

  describe("asked beside an object", () => {
    it("is a message of the conversation, followed by its ticket to its task", async () => {
      const { chat, fake, select } = setup();
      select(["clip_a"]);
      fake({ fake: [{ text: "好了" }] });
      const sent = chat.ask("调亮");
      expect(sent?.chat).toBe(chat.getSnapshot().id);
      const ticket = sent?.ticket as string;
      expect(chat.askState(ticket)).toEqual({ kind: "starting" });
      await vi.waitFor(() => expect(chat.askState(ticket).kind).toBe("task"));
      await vi.waitFor(() => expect(chat.running).toBe(false));
      const entries = chat.getSnapshot().conversation?.getSnapshot().entries ?? [];
      expect(entries[0]).toMatchObject({ role: "user", text: "调亮" });
      expect(entries[0]?.role === "user" && entries[0].selection?.clips).toEqual(["clip_a"]);
      expect(chat.askState(ticket)).toEqual({
        kind: "task",
        task: entries[0]?.role === "user" ? entries[0].task : "",
      });
    });

    it("waits behind what runs, says its place, and can be taken out", async () => {
      const { chat, fake } = setup();
      fake({ fake: [{ text: "一" }, { text: "二" }], charactersPerSecond: 20 });
      const running = chat.send("第一句");
      await vi.waitFor(() => expect(chat.running).toBe(true));
      const two = chat.ask("第二句")?.ticket as string;
      const three = chat.ask("第三句")?.ticket as string;
      expect(chat.askState(two)).toEqual({ kind: "queued", place: 2, held: false });
      expect(chat.askState(three)).toEqual({ kind: "queued", place: 3, held: false });
      expect(chat.unask(three)).toMatchObject({ text: "第三句" });
      expect(chat.askState(three)).toEqual({ kind: "lost" });
      // On its way from the queue to a task too, it is somewhere all the time.
      const seen = new Set<string>();
      chat.subscribe(() => seen.add(chat.askState(two).kind));
      await running;
      await vi.waitFor(() => expect(chat.askState(two).kind).toBe("task"));
      expect(seen).not.toContain("lost");
      await vi.waitFor(() => expect(chat.running).toBe(false));
      expect(chat.getSnapshot().queued).toEqual([]);
    });

    it("waits for people after a stop, and goes when they say so", async () => {
      const { chat, fake } = setup();
      fake({ fake: [{ text: "一一一一一一一一" }, { text: "二" }], charactersPerSecond: 10 });
      const running = chat.send("第一句");
      await vi.waitFor(() => expect(chat.running).toBe(true));
      const ticket = chat.ask("第二句")?.ticket as string;
      chat.stop();
      await running;
      expect(chat.askState(ticket)).toEqual({ kind: "queued", place: 1, held: true });
      chat.askNow(ticket);
      await vi.waitFor(() => expect(chat.askState(ticket).kind).toBe("task"));
    });

    it("goes on the conversation it is about, also where another one shows", async () => {
      const { chat, fake } = setup();
      fake({ fake: [{ text: "一" }] });
      const first = chat.ask("第一句");
      await vi.waitFor(() => expect(chat.askState(first?.ticket ?? "").kind).toBe("task"));
      await vi.waitFor(() => expect(chat.running).toBe(false));
      chat.newConversation();
      fake({ fake: [{ text: "二" }] });
      const more = chat.ask("再说一句", [], { chat: first?.chat as string });
      expect(more?.chat).toBe(first?.chat);
      await vi.waitFor(() =>
        expect(
          chat
            .conversationOf(first?.chat ?? "")
            ?.getSnapshot()
            .entries.map(({ role }) => role),
        ).toEqual(["user", "assistant", "user", "assistant"]),
      );
      expect(chat.getSnapshot().conversation?.getSnapshot().entries).toEqual([]);
    });

    it("is lost where it could not go: its words are in the box of the chat", async () => {
      const { chat } = setup();
      const ticket = chat.ask("你好")?.ticket as string;
      await vi.waitFor(() => expect(chat.askState(ticket)).toEqual({ kind: "lost" }));
      expect(chat.drafts.read("p1", chat.getSnapshot().id as string)).toBe("你好");
    });
  });

  it("a queued message keeps what the editor showed as people sent it, not as it goes", async () => {
    const { chat, fake, select } = setup();
    select(["clip_a"]);
    fake({ fake: [{ text: "一" }, { text: "二" }], charactersPerSecond: 20 });
    const running = chat.send("第一句");
    await vi.waitFor(() => expect(chat.running).toBe(true));
    select(["clip_b"], "4");
    chat.queue("这个也改");
    // Selected after pressing send, before it goes.
    select(["clip_c"], "9");
    await running;
    await vi.waitFor(() => expect(chat.running).toBe(false));
    await vi.waitFor(() =>
      expect(
        chat
          .getSnapshot()
          .conversation?.getSnapshot()
          .entries.flatMap((entry) => (entry.role === "user" ? [entry.selection?.clips] : [])),
      ).toEqual([["clip_a"], ["clip_b"]]),
    );
  });

  it('a message people sent without "带上" keeps nothing of the editor, and AI is told they did not share it', async () => {
    const { chat, fake, select } = setup();
    select(["clip_a"], "3");
    fake({
      fake: [
        { calls: [{ name: "aq_selection_read", args: { at: "sent" } }] },
        { text: "一" },
        { text: "二" },
        { text: "三" },
      ],
      charactersPerSecond: 20,
    });
    expect(chat.shownNow()).toMatchObject({ clips: ["clip_a"], playhead: "3" });
    const running = chat.send("这个别看", [], WITHHELD);
    await vi.waitFor(() => expect(chat.running).toBe(true));
    // Queued without it too; the one after keeps what shows again.
    chat.queue("排着的也别看", [], WITHHELD);
    await running;
    const answers = () =>
      (chat.getSnapshot().conversation?.getSnapshot().entries ?? []).filter(
        (entry) => entry.role === "assistant" && entry.text !== "",
      ).length;
    await vi.waitFor(() => expect(answers()).toBe(2));
    await vi.waitFor(() => expect(chat.running).toBe(false));
    const entries = chat.getSnapshot().conversation?.getSnapshot().entries ?? [];
    const users = entries.flatMap((entry) => (entry.role === "user" ? [entry.selection] : []));
    expect(users).toEqual([WITHHELD, WITHHELD]);
    const result = entries.find((entry) => entry.role === "tool");
    expect(result?.role === "tool" && result.text).toContain(
      "the user did not share the selection",
    );
    expect(result?.role === "tool" && result.text).not.toContain("clip_a");
    await chat.send("现在看");
    const last = chat
      .getSnapshot()
      .conversation?.getSnapshot()
      .entries.findLast((entry) => entry.role === "user");
    expect(last?.role === "user" && last.selection?.clips).toEqual(["clip_a"]);
  });

  it("an earlier message without a record, from before they were kept, reads as it did, and says so", async () => {
    const chats = memoryChats();
    await chats.save({
      id: "old",
      project: "p1",
      title: "旧对话",
      updatedAt: 1,
      entries: [
        { role: "user", text: "以前说的", at: 1, task: "chat-old" },
        {
          role: "assistant",
          text: "好的",
          calls: [],
          at: 2,
          end: "done",
          service: "fake",
          protocol: "fake",
          model: "fake",
        },
      ],
    });
    const { chat, fake, select } = setup({ chats });
    await vi.waitFor(() => expect(chat.getSnapshot().saved).toHaveLength(1));
    await chat.open("old");
    expect(chat.getSnapshot().conversation?.getSnapshot().entries).toHaveLength(2);
    select(["clip_now"]);
    fake({
      fake: [
        { calls: [{ name: "aq_selection_read", args: { at: "sent", messages_back: 1 } }] },
        { text: "好" },
      ],
    });
    await chat.send("现在这个");
    const results = (chat.getSnapshot().conversation?.getSnapshot().entries ?? []).flatMap(
      (entry) => (entry.role === "tool" ? [entry.text] : []),
    );
    expect(results[0]).toContain('as the user sent "以前说的"');
    expect(results[0]).toContain("this message has no record of what the editor showed");
  });

  it("starts a new conversation from a turn: what came before, the turn's words to send", async () => {
    const chats = memoryChats();
    const memory = windowMemory();
    const { chat, fake, markers } = setup({ chats, memory });
    fake({ fake: [{ calls: [addMarker("1")] }, { text: "一" }, { text: "二" }] });
    await chat.send("加个标记");
    await chat.send("再说点");
    await chat.rename(chat.getSnapshot().id as string, "开场");
    const task = chat.getSnapshot().conversation?.tasks[1] as string;
    chat.fork(task);
    const { id, forkedFrom, conversation } = chat.getSnapshot();
    expect(forkedFrom).toEqual({ title: "开场", turn: 2 });
    expect(conversation?.getSnapshot().entries.map((entry) => entry.role)).toEqual([
      "user",
      "assistant",
      "tool",
      "assistant",
    ]);
    expect(chat.drafts.read("p1", id as string)).toBe("再说点");
    // The project stays as it is.
    expect(markers()).toHaveLength(1);
    await chat.flush();
    expect(await chats.load("p1", id as string)).toMatchObject({ forkedFrom: { turn: 2 } });
    expect(chat.getSnapshot().saved).toHaveLength(2);
  });

  it("starts a new conversation after a turn, from its answer: all of it, the box empty", async () => {
    const { chat, fake } = setup({ chats: memoryChats(), memory: windowMemory() });
    fake({ fake: [{ text: "一" }, { text: "二" }] });
    await chat.send("第一句");
    await chat.send("第二句");
    const first = chat.getSnapshot().conversation?.tasks[0] as string;
    chat.fork(first, "after");
    const { id, forkedFrom, conversation } = chat.getSnapshot();
    expect(forkedFrom).toMatchObject({ turn: 1 });
    expect(conversation?.getSnapshot().entries.map((entry) => entry.role)).toEqual([
      "user",
      "assistant",
    ]);
    expect(chat.drafts.read("p1", id as string)).toBe("");
  });

  it("sends the last message again as people edited it, marked as rewriting the one before", async () => {
    const { chat, fake } = setup({ chats: memoryChats() });
    fake({ fake: [{ text: "一" }, { text: "二" }, { text: "三" }] });
    chat.setPlanFirst(true);
    await chat.send("把标题挪上去");
    chat.setPlanFirst(false);
    const users = () =>
      (chat.getSnapshot().conversation?.getSnapshot().entries ?? []).flatMap((entry) =>
        entry.role === "user" ? [entry] : [],
      );
    const [first] = users();
    await chat.resend({ text: "把标题挪下去" });
    // A new turn, the old one still there; the words edited, the rest as it went.
    expect(users()).toHaveLength(2);
    expect(users()[1]).toMatchObject({ text: "把标题挪下去", plan: true, rewrites: first?.task });
    // The same words again rewrite nothing: that is sending it again.
    await chat.resend({ text: "把标题挪下去" });
    expect(users()).toHaveLength(3);
    expect(users()[2]).not.toHaveProperty("rewrites");
    // An earlier turn, by its task: a new turn at the end that rewrites that one.
    fake({ fake: [{ text: "四" }] });
    await chat.resend({ text: "把标题挪到中间" }, first?.task);
    expect(users()[3]).toMatchObject({ text: "把标题挪到中间", rewrites: first?.task });
    // Nothing holds a message without pictures back here; a missing project does.
    expect(await chat.holdFor([])).toBeUndefined();
  });

  it("gets a short title from its model after the first turn, unless people named it", async () => {
    const asked: string[] = [];
    const { ai, chat, fake, chats } = setup({
      chats: memoryChats(),
      ask: async (_endpoint, _key, { prompt }) => {
        asked.push(prompt);
        return { ok: true, text: "标题：「调整开场节奏」。" };
      },
    });
    fake({ fake: [{ text: "好" }, { text: "好" }] });
    await chat.send("把开场放慢一点，标题也挪一下");
    await vi.waitFor(() => expect(chat.getSnapshot().title).toBe("调整开场节奏"));
    expect(asked).toEqual([titlePrompt("把开场放慢一点，标题也挪一下")]);
    expect(chat.getSnapshot().titleBy).toBe("auto");
    await chat.flush();
    expect((await chats.list("p1"))[0]).toMatchObject({ title: "调整开场节奏", titleBy: "auto" });
    // Only after the first turn.
    await chat.send("再来");
    expect(asked).toHaveLength(1);
    await chat.rename(chat.getSnapshot().id as string, "我起的名字");
    expect((await chats.list("p1"))[0]).toMatchObject({ title: "我起的名字", titleBy: "user" });

    // Turned off in the settings: the first words stay.
    ai.setAutoTitle(false);
    chat.newConversation();
    fake({ fake: [{ text: "好" }] });
    await chat.send("另一件事");
    expect(asked).toHaveLength(1);
    await chat.flush();
    expect((await chats.list("p1"))[0]).toMatchObject({ title: "另一件事" });
  });

  it("finds words in the conversations of the project, and renames and deletes them", async () => {
    const { chat, fake } = setup();
    fake({ fake: [{ text: "字幕挪好了" }] });
    await chat.send("把字幕往上挪");
    chat.newConversation();
    fake({ fake: [{ text: "开场放慢了" }] });
    await chat.send("开场放慢一点");
    await chat.flush();
    const found = await chat.search("字幕");
    expect(found.map(({ title, match }) => [title, match])).toEqual([
      ["把字幕往上挪", "字幕"],
      ["把字幕往上挪", "字幕"],
    ]);
    const other = chat.getSnapshot().saved.find((each) => each.title === "把字幕往上挪");
    await chat.rename(other?.id as string, "字幕");
    expect(chat.getSnapshot().saved.map(({ title }) => title)).toContain("字幕");
    await chat.remove(other?.id as string);
    expect(chat.getSnapshot().saved.map(({ title }) => title)).toEqual(["开场放慢一点"]);
  });
});

describe("AI services", () => {
  it("keep keys apart from settings, and know them only to leave them out of reports", async () => {
    const { ai, values } = setup();
    const id = ai.add("anthropic", "Anthropic") as string;
    await ai.setKey(id, "  sk-ant-secret-0123456789  ");
    expect(ai.getSnapshot().keyed.has(id)).toBe(true);
    expect(await ai.keyOf(id)).toBe("sk-ant-secret-0123456789");
    expect(ai.knownKeys.has("sk-ant-secret-0123456789")).toBe(true);
    expect(JSON.stringify([...values])).not.toContain("sk-ant-secret");
    expect(JSON.stringify(ai.getSnapshot().services)).not.toContain("sk-ant-secret");

    await ai.remove(id);
    expect(ai.getSnapshot().keyed.has(id)).toBe(false);
    expect(ai.getSnapshot().services).toEqual([]);
  });

  it("start with what their kind has, and the first model on is the default", () => {
    const { ai } = setup();
    const id = ai.add("google", "Gemini") as string;
    expect(ai.serviceOf(id)).toMatchObject({
      id,
      baseUrl: "https://generativelanguage.googleapis.com/v1beta",
      enabled: [],
    });
    expect(ai.defaultModel()).toBeUndefined();
    const deepseek = ai.add("deepseek", "DeepSeek", { enabled: ["deepseek-flash"] }) as string;
    expect(ai.defaultModel()).toMatchObject({ service: { id: deepseek }, model: "deepseek-flash" });
    ai.setMaxToolCalls(9999);
    expect(ai.getSnapshot().maxToolCalls).toBe(500);
  });
});

/** A pack someone else wrote for a model, as one pack.json. */
const PACK = {
  format: 1,
  id: "someone/deepseek",
  name: "DeepSeek steady",
  version: "1.0.0",
  author: "Someone",
  models: ["deepseek-*"],
  call: { reasoning: "low" },
  system: { extra: "Keep batches small." },
};

const packFiles = (manifest: object = PACK) => new Map([["pack.json", JSON.stringify(manifest)]]);

describe("the model pack of a conversation", () => {
  const answers = (chat: ChatSession) =>
    (chat.getSnapshot().conversation?.getSnapshot().entries ?? []).filter(
      (entry) => entry.role === "assistant",
    );

  it("is the one for its model, recorded with every answer, with no pack the default", async () => {
    const { chat, fake } = setup();
    fake({ model: "claude-opus-5-5", fake: [{ text: "好" }] });
    await chat.send("你好");
    expect(answers(chat).at(-1)).toMatchObject({
      model: "claude-opus-5-5",
      texts: { id: "animaquill/claude-5", version: "1.1.0" },
      pack: { name: "Claude 5", builtin: true, by: "matched" },
    });
    chat.newConversation();
    fake({ model: "deepseek-chat", fake: [{ text: "好" }] });
    await chat.send("你好");
    expect(answers(chat).at(-1)).toMatchObject({
      texts: { id: "animaquill/default" },
      pack: { by: "fallback" },
    });
  });

  it("stays while the model does, and is chosen again when the model changes", async () => {
    const { chat, fake, ai, packs } = setup();
    fake({ model: "deepseek-chat", fake: [{ text: "一" }] });
    await chat.send("一");
    expect(answers(chat).at(-1)?.texts?.id).toBe("animaquill/default");
    // A pack installed or chosen meanwhile comes with the next conversation, not this one.
    packs.install(packFiles(), { kind: "file", name: "pack.json" });
    ai.choosePack(["deepseek-chat"], "someone/deepseek");
    fake({ model: "deepseek-chat", fake: [{ text: "二" }] });
    await chat.send("二");
    expect(answers(chat).at(-1)?.texts?.id).toBe("animaquill/default");
    expect(chat.choiceFor("deepseek-chat").pack.id).toBe("someone/deepseek");
    // Another model: chosen again, here the pack for Claude 5.
    fake({ model: "claude-sonnet-5-5", fake: [{ text: "三" }] });
    await chat.send("三");
    expect(answers(chat).at(-1)).toMatchObject({
      model: "claude-sonnet-5-5",
      texts: { id: "animaquill/claude-5" },
    });
    // And back: the one people chose for it now.
    fake({ model: "deepseek-chat", fake: [{ text: "四" }] });
    await chat.send("四");
    expect(answers(chat).at(-1)).toMatchObject({
      texts: { id: "someone/deepseek", version: "1.0.0" },
      pack: { name: "DeepSeek steady", author: "Someone", by: "chosen" },
    });
  });

  it("keeps the version it began with when the pack is updated meanwhile", async () => {
    const { chat, fake, packs } = setup();
    packs.install(packFiles(), { kind: "file", name: "pack.json" });
    fake({ model: "deepseek-chat", fake: [{ text: "一" }] });
    await chat.send("一");
    const first = answers(chat).at(-1)?.texts;
    expect(first).toMatchObject({ id: "someone/deepseek", version: "1.0.0" });
    packs.install(packFiles({ ...PACK, version: "1.0.1", system: { extra: "Other words." } }), {
      kind: "file",
      name: "pack.json",
    });
    fake({ model: "deepseek-chat", fake: [{ text: "二" }] });
    await chat.send("二");
    expect(answers(chat).at(-1)?.texts).toEqual(first);
    // The next conversation has the update.
    chat.newConversation();
    fake({ model: "deepseek-chat", fake: [{ text: "三" }] });
    await chat.send("三");
    expect(answers(chat).at(-1)?.texts).toMatchObject({
      id: "someone/deepseek",
      version: "1.0.1",
    });
  });

  it("is chosen again when it is gone, and the history still goes as it was", async () => {
    const { chat, fake, packs, ai } = setup();
    packs.install(packFiles(), { kind: "file", name: "pack.json" });
    fake({ model: "deepseek-chat", fake: [{ calls: [addMarker("1")] }, { text: "一" }] });
    await chat.send("一");
    expect(answers(chat).at(-1)?.texts?.id).toBe("someone/deepseek");
    packs.remove("someone/deepseek");
    ai.forgetPack("someone/deepseek");
    const endpoint: FakeEndpoint = { model: "deepseek-chat", fake: [{ text: "二" }] };
    fake(endpoint);
    expect((await chat.send("二"))?.end).toBe("done");
    expect(answers(chat).at(-1)).toMatchObject({
      texts: { id: "animaquill/default" },
      pack: { by: "fallback" },
    });
  });

  it("is another pack only for a model people chose it for, to the end", async () => {
    const { chat, fake, ai, packs } = setup();
    packs.install(packFiles(), { kind: "file", name: "pack.json" });
    fake({ model: "claude-opus-5-5", fake: [{ text: "好" }] });
    await chat.send("你好");
    expect(answers(chat).at(-1)?.texts?.id).toBe("animaquill/claude-5");
    chat.newConversation();
    chat.choosePack("claude-opus-5-5", "someone/deepseek");
    fake({ model: "claude-opus-5-5", fake: [{ text: "好" }] });
    await chat.send("你好");
    expect(answers(chat).at(-1)).toMatchObject({
      texts: { id: "someone/deepseek" },
      pack: { by: "chosen" },
    });
    // Back to the one recommended: the conversation keeps it; a new one does not.
    chat.choosePack("claude-opus-5-5", undefined);
    expect(ai.getSnapshot().packFor).toBeUndefined();
    fake({ model: "claude-opus-5-5", fake: [{ text: "再" }] });
    await chat.send("再");
    expect(answers(chat).at(-1)?.texts?.id).toBe("someone/deepseek");
    chat.newConversation();
    fake({ model: "claude-opus-5-5", fake: [{ text: "新" }] });
    await chat.send("新");
    expect(answers(chat).at(-1)?.texts?.id).toBe("animaquill/claude-5");
  });

  it("chosen where the model is picked, comes with the next answer; from the settings, the next conversation", async () => {
    const { chat, fake, packs, ai } = setup();
    packs.install(packFiles({ ...PACK, models: ["nothing-*"] }), {
      kind: "file",
      name: "pack.json",
    });
    fake({ model: "claude-opus-5-5", fake: [{ text: "一" }] });
    await chat.send("一");
    expect(answers(chat).at(-1)?.texts?.id).toBe("animaquill/claude-5");
    // From the settings: this conversation keeps its pack.
    ai.choosePack(["claude-opus-5-5"], "someone/deepseek");
    fake({ model: "claude-opus-5-5", fake: [{ text: "二" }] });
    await chat.send("二");
    expect(answers(chat).at(-1)?.texts?.id).toBe("animaquill/claude-5");
    // Where the model is picked: the next answer has it, and the ones after.
    chat.choosePack("claude-opus-5-5", "someone/deepseek", "now");
    fake({ model: "claude-opus-5-5", fake: [{ text: "三" }] });
    await chat.send("三");
    expect(answers(chat).at(-1)).toMatchObject({
      texts: { id: "someone/deepseek" },
      pack: { by: "chosen" },
    });
    fake({ model: "claude-opus-5-5", fake: [{ text: "四" }] });
    await chat.send("四");
    expect(answers(chat).at(-1)?.texts?.id).toBe("someone/deepseek");
    // Back to the one recommended, there too.
    chat.choosePack("claude-opus-5-5", undefined, "now");
    fake({ model: "claude-opus-5-5", fake: [{ text: "五" }] });
    await chat.send("五");
    expect(answers(chat).at(-1)).toMatchObject({
      texts: { id: "animaquill/claude-5" },
      pack: { by: "matched" },
    });
  });

  it("keeps a pack chosen where the model is picked with the conversation, until an answer takes it", async () => {
    const { chat, fake, packs } = setup();
    packs.install(packFiles({ ...PACK, models: ["nothing-*"] }), {
      kind: "file",
      name: "pack.json",
    });
    fake({ model: "claude-opus-5-5", fake: [{ text: "一" }] });
    await chat.send("一");
    const id = chat.getSnapshot().id as string;
    chat.choosePack("claude-opus-5-5", "someone/deepseek", "now");
    expect(chat.repicking("claude-opus-5-5")).toBe(true);
    // Another conversation and back, as after a reload: the choice still waits for the next answer.
    await chat.flush();
    chat.newConversation();
    expect(chat.repicking("claude-opus-5-5")).toBe(false);
    await chat.open(id);
    expect(chat.getSnapshot().repick).toEqual(["claude-opus-5-5"]);
    fake({ model: "claude-opus-5-5", fake: [{ text: "二" }] });
    await chat.send("二");
    expect(answers(chat).at(-1)?.texts?.id).toBe("someone/deepseek");
    expect(chat.repicking("claude-opus-5-5")).toBe(false);
    await chat.flush();
    chat.newConversation();
    await chat.open(id);
    expect(chat.getSnapshot().repick).toEqual([]);
    fake({ model: "claude-opus-5-5", fake: [{ text: "三" }] });
    await chat.send("三");
    expect(answers(chat).at(-1)?.texts?.id).toBe("someone/deepseek");
  });

  it("gives where models are picked the packs for a model: recommended, current, chosen", () => {
    const { chat, packs } = setup();
    const ids = (model: string) =>
      chat
        .packOptions(model)
        .packs.map(({ pack, recommended, current }) =>
          [pack.id, recommended ? "recommended" : "", current ? "current" : ""]
            .filter(Boolean)
            .join(" "),
        );
    expect(chat.packOptions("claude-opus-5-5")).toMatchObject({
      chosen: false,
      recommended: { id: "animaquill/claude-5" },
      current: { id: "animaquill/claude-5" },
    });
    expect(ids("claude-opus-5-5")).toEqual([
      "animaquill/default",
      "animaquill/claude-5 recommended current",
    ]);
    packs.install(packFiles(), { kind: "file", name: "pack.json" });
    chat.choosePack("claude-opus-5-5", "someone/deepseek");
    expect(chat.packOptions("claude-opus-5-5")).toMatchObject({
      chosen: true,
      recommended: { id: "animaquill/claude-5" },
      current: { id: "someone/deepseek" },
    });
    expect(ids("claude-opus-5-5")).toEqual([
      "animaquill/default",
      "animaquill/claude-5 recommended",
      "someone/deepseek current",
    ]);
    // Only for that model.
    expect(chat.packOptions("deepseek-chat")).toMatchObject({
      chosen: false,
      current: { id: "someone/deepseek" },
    });
    // The words to compare with while developing do not come with the editor: chosen once, in an
    // earlier version, the model has the one recommended.
    chat.choosePack("claude-opus-5-5", "animaquill/eval-directive");
    expect(ids("claude-opus-5-5")).toContain("animaquill/claude-5 recommended current");
    chat.choosePack("claude-opus-5-5", undefined);
    expect(chat.packOptions("claude-opus-5-5")).toMatchObject({
      chosen: false,
      current: { id: "animaquill/claude-5" },
    });
  });
});

describe("model packs in this browser", () => {
  it("are kept as their files, checked again when read, and forgotten with people's choice", async () => {
    const { packs, ai, values } = setup();
    const check = packs.install(packFiles(), { kind: "file", name: "pack.json" });
    expect(check.pack?.id).toBe("someone/deepseek");
    ai.choosePack(["deepseek-chat"], "someone/deepseek");
    await Promise.resolve();
    const kept = values.get("ai.packs") as { packs: { files: Record<string, string> }[] };
    expect(Object.keys(kept.packs[0]?.files ?? {})).toEqual(["pack.json"]);
    // Another window reads them again as they are, with what this version does not have left out.
    const settings: SettingsStore = {
      load: async (key) => values.get(key),
      save: async () => {},
      listen: () => () => {},
    };
    const other = new ModelPacks(settings, { saveFailed: () => {} });
    await other.load();
    expect(other.getSnapshot().packs.map(({ id }) => id)).toEqual([
      "animaquill/default",
      "animaquill/claude-5",
      "someone/deepseek",
    ]);
    // What was changed where it is kept does not pass, and is not used.
    values.set("ai.packs", {
      packs: [
        {
          files: { "pack.json": JSON.stringify({ ...PACK, system: { extra: "a\u200bb" } }) },
          source: { kind: "file", name: "pack.json" },
          installedAt: 1,
        },
      ],
    });
    await other.load();
    expect(other.getSnapshot().installed[0]).toMatchObject({
      id: "someone/deepseek",
      pack: undefined,
    });
    expect(other.getSnapshot().packs.map(({ id }) => id)).not.toContain("someone/deepseek");
    packs.remove("someone/deepseek");
    ai.forgetPack("someone/deepseek");
    expect(ai.getSnapshot().packFor).toBeUndefined();
  });

  it("does not keep a pack that does not pass", () => {
    const { packs } = setup();
    const check = packs.install(packFiles({ ...PACK, scripts: { x: "y" } }), {
      kind: "file",
      name: "pack.json",
    });
    expect(check.problems.map(({ code }) => code)).toEqual(["scripts"]);
    expect(packs.getSnapshot().installed).toEqual([]);
  });
});

describe("pictures with a message", () => {
  const picture = {
    image: `sha256:${"a".repeat(64)}`,
    type: "image/jpeg",
    width: 1568,
    height: 882,
    bytes: 1000,
    note: "[image 1: the frame of timeline main at t=1 (0:01/00), as the export renders it, 1568×882]",
    label: "画面 0:01/00",
  };

  it("are held back for a model that takes none, and go back to the draft with the words", async () => {
    const memory = windowMemory();
    const { ai, chat } = setup({ memory });
    const id = ai.add("deepseek", "DeepSeek") as string;
    ai.setEnabled(id, "deepseek-chat", true);
    // Nobody said whether it takes pictures: they go, and the service answers.
    expect(chat.seesPictures()).toBeUndefined();
    ai.editModel(id, "deepseek-chat", "image", false);
    expect(chat.seesPictures()).toBe(false);
    await chat.send("看看 [0:01/00](aq://time?timeline=main&t=1)", [picture]);
    expect(chat.getSnapshot().hold).toBe("noPictures");
    expect(chat.getSnapshot().conversation?.getSnapshot().entries).toEqual([]);
    const chatId = chat.getSnapshot().id as string;
    expect(chat.drafts.read("p1", chatId)).toBe("看看 [0:01/00](aq://time?timeline=main&t=1)");
    expect(chat.attachments.ready("p1", chatId).map(({ image }) => image)).toEqual([picture.image]);
    ai.editModel(id, "deepseek-chat", "image", true);
    expect(chat.seesPictures()).toBe(true);
  });

  it("are known not to go to a model whose service refused them, unless people said it takes them", () => {
    const { ai, chat } = setup({});
    const id = ai.add("deepseek", "DeepSeek") as string;
    ai.setEnabled(id, "deepseek-chat", true);
    ai.tookNoPictures(id, "deepseek-chat");
    expect(chat.seesPictures()).toBe(false);
    ai.editModel(id, "deepseek-chat", "image", true);
    ai.tookNoPictures(id, "deepseek-chat");
    expect(chat.seesPictures()).toBe(true);
  });

  it("go to a model that takes them, with their lines after the words", async () => {
    const images = memoryChatImages();
    const { chat, fake } = setup({ images });
    const kept = await images.save(new Blob([new Uint8Array([1, 2, 3])], { type: "image/jpeg" }), {
      width: 1568,
      height: 882,
    });
    let heard: readonly unknown[] = [];
    fake({ fake: [{ text: "看到了" }, { text: "好" }], heard: (messages) => (heard = messages) });
    const lost = { ...picture, image: `sha256:${"b".repeat(64)}`, note: "[image 2: lost]" };
    const sent = { ...picture, image: kept.image };
    const outcome = await chat.send("这里 [片段「标题」](aq://object/clip_1?timeline=main)", [
      sent,
    ]);
    expect(outcome?.end).toBe("done");
    const user = () =>
      heard.findLast((message) => (message as { role: string }).role === "user") as {
        content: unknown;
      };
    expect(user().content).toEqual([
      {
        type: "text",
        text: `这里 [片段「标题」](aq://object/clip_1?timeline=main)\n\n${picture.note}`,
      },
      { type: "image", data: "AQID", mimeType: "image/jpeg" },
    ]);
    const entries = chat.getSnapshot().conversation?.getSnapshot().entries ?? [];
    expect(entries[0]).toMatchObject({ role: "user", images: [sent] });
    // A picture whose bytes are not here goes as its line alone.
    await chat.send("还有这张", [lost]);
    expect(user().content).toBe(
      "还有这张\n\n[image 2: lost — not attached: the picture is not on this device]",
    );
  });
});

describe("an entry of a kind this editor cannot read, as a newer one writes", () => {
  it("stays where it was when the conversation is read, goes on, and is written back", async () => {
    const chats = memoryChats();
    const later = {
      role: "plan",
      at: 3,
      steps: ["a newer kind of entry"],
      images: [{ image: `sha256:${"a".repeat(64)}` }],
    };
    await chats.save({
      id: "c1",
      project: "p1",
      title: "旧的",
      updatedAt: 1,
      entries: [
        { role: "user", text: "一", task: "t1", at: 1 },
        {
          role: "assistant",
          text: "好",
          calls: [],
          at: 2,
          end: "done",
          service: "fake",
          protocol: "faux",
          model: "fake",
        },
        later,
      ],
    });
    const { chat, fake } = setup({ chats });
    await chat.open("c1");
    // Nobody sees it, and it does not go to the model.
    expect(chat.getSnapshot().conversation?.getSnapshot().entries[2]).toEqual({
      role: "other",
      kept: later,
      at: 3,
    });
    const heard: unknown[][] = [];
    fake({ fake: [{ text: "二" }], heard: (messages) => heard.push([...messages]) });
    await chat.send("再来");
    await chat.flush();
    expect(JSON.stringify(heard[0])).not.toContain("a newer kind of entry");
    const kept = (await chats.load("p1", "c1"))?.entries ?? [];
    expect(kept).toHaveLength(5);
    expect(kept[2]).toEqual(later);
    expect(kept[3]).toMatchObject({ role: "user", text: "再来" });
  });
});

describe("several conversations at once", () => {
  /** Waits until a conversation of the window has a change waiting for people, and gives it. */
  const waitsIn = async (chat: ChatSession, id: string) => {
    let found: ReturnType<ChatSession["getSnapshot"]>["allApprovals"][number] | undefined;
    await vi.waitFor(() => {
      found = chat.getSnapshot().allApprovals.find((each) => each.chat === id);
      expect(found).toBeDefined();
    });
    return found as NonNullable<typeof found>;
  };
  const users = (chat: ChatSession, id: string) =>
    (chat.conversationOf(id)?.getSnapshot().entries ?? []).flatMap((entry) =>
      entry.role === "user" ? [entry.text] : [],
    );

  it("goes on in the background while another is shown, and keeps both", async () => {
    const { ai, chat, chats, fake, markers } = setup();
    ai.setAskBeforeEdit(true);
    fake({ fake: [{ calls: [addMarker("1")] }, { text: "A 好了" }] });
    const sentA = chat.send("A 加标记");
    const a = chat.getSnapshot().id as string;
    const asked = await waitsIn(chat, a);
    // Another conversation while A waits: A goes on where it is.
    chat.newConversation();
    const b = chat.getSnapshot().id as string;
    expect(b).not.toBe(a);
    expect(chat.running).toBe(false);
    expect(chat.runningCount).toBe(1);
    expect(chat.getSnapshot().approvals).toEqual([]);
    expect(chat.getSnapshot().runs.find((run) => run.id === a)).toMatchObject({
      state: "waiting",
    });
    fake({ fake: [{ calls: [addMarker("2")] }, { text: "B 好了" }] });
    const sentB = chat.send("B 加标记");
    // Both wait for people: the chat shows only the card of the one shown.
    const askedB = await waitsIn(chat, b);
    expect(chat.getSnapshot().approvals.map((each) => each.id)).toEqual([askedB.id]);
    expect(chat.getSnapshot().allApprovals).toHaveLength(2);
    expect(chat.declineWith("先别加")).toBe(true);
    expect((await sentB)?.end).toBe("done");
    expect(markers()).toHaveLength(0);
    // A, in the background, is allowed and ends there.
    chat.answerApproval(asked.id, "once");
    expect((await sentA)?.end).toBe("done");
    expect(markers()).toHaveLength(1);
    expect(chat.getSnapshot().id).toBe(b);
    expect(chat.getSnapshot().runs.find((run) => run.id === a)).toMatchObject({
      state: "idle",
      unseen: true,
    });
    await chat.flush();
    expect((await chats.load("p1", a))?.entries.at(-1)).toMatchObject({ text: "A 好了" });
    expect((await chats.load("p1", b))?.entries.at(-1)).toMatchObject({ text: "B 好了" });
    // Shown again: seen, with all of it.
    await chat.open(a);
    expect(chat.getSnapshot().id).toBe(a);
    expect(chat.getSnapshot().conversation?.getSnapshot().entries.at(-1)).toMatchObject({
      text: "A 好了",
    });
    expect(chat.getSnapshot().runs.find((run) => run.id === a)?.unseen).toBe(false);
  });

  it("writes each conversation as it goes, also several at once", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const { chat, chats, fake } = setup();
      fake({ fake: [{ text: "一" }], charactersPerSecond: 40 });
      const sentA = chat.send("第一个对话");
      const a = chat.getSnapshot().id as string;
      chat.newConversation();
      fake({ fake: [{ text: "二" }] });
      await chat.send("第二个对话");
      const b = chat.getSnapshot().id as string;
      await vi.advanceTimersByTimeAsync(2000);
      await sentA;
      // Nothing waits: both are written as their tasks ended, neither instead of the other.
      expect((await chats.load("p1", a))?.entries.at(-1)).toMatchObject({ text: "一" });
      expect((await chats.load("p1", b))?.entries.at(-1)).toMatchObject({ text: "二" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("sends what is queued in a conversation and names it, while another is shown", async () => {
    const { chat, chats, fake } = setup({
      chats: memoryChats(),
      ask: async () => ({ ok: true, text: "后台的对话" }),
    });
    fake({ fake: [{ text: "一" }, { text: "二" }], charactersPerSecond: 20 });
    const sent = chat.send("第一句");
    const a = chat.getSnapshot().id as string;
    await vi.waitFor(() => expect(chat.running).toBe(true));
    chat.queue("第二句");
    chat.newConversation();
    await sent;
    await vi.waitFor(() => expect(users(chat, a)).toEqual(["第一句", "第二句"]));
    await vi.waitFor(() => expect(chat.conversationOf(a)?.running).toBe(false));
    await vi.waitFor(() =>
      expect(chat.getSnapshot().runs.find((run) => run.id === a)?.title).toBe("后台的对话"),
    );
    // The one shown is the new one, with nothing of A.
    expect(chat.getSnapshot().title).toBe("");
    expect(chat.getSnapshot().queued).toEqual([]);
    await chat.flush();
    expect(await chats.load("p1", a)).toMatchObject({ title: "后台的对话", titleBy: "auto" });
  });

  it("keeps the model, the switch and what is queued of each conversation to itself", async () => {
    const { chat, fake } = setup();
    fake({ fake: [{ text: "好" }] });
    await chat.send("A");
    const a = chat.getSnapshot().id as string;
    chat.chooseModel({ service: "s", model: "a-model" });
    chat.newConversation();
    expect(chat.getSnapshot().model).toBeUndefined();
    chat.chooseModel({ service: "s", model: "b-model" });
    chat.setPlanFirst(true);
    await chat.open(a);
    expect(chat.getSnapshot()).toMatchObject({
      id: a,
      model: { model: "a-model" },
      planFirst: false,
    });
  });

  const status = { name: "aq_project_status", args: {} };

  it("takes back each conversation's own changes, and says who changed what stayed", async () => {
    const { chat, fake, first } = setup();
    fake({ fake: [{ calls: [status] }, { calls: [rename("甲"), addMarker("1")] }, { text: "A" }] });
    const one = (await chat.send("A 改名并加标记"))?.task as string;
    const a = chat.getSnapshot().id as string;
    chat.newConversation();
    fake({ fake: [{ calls: [status] }, { calls: [rename("乙"), addMarker("2")] }, { text: "B" }] });
    const two = (await chat.send("B 改名并加标记"))?.task as string;
    const b = chat.getSnapshot().id as string;
    expect(first.getState().manifest.name).toBe("乙");
    expect(chat.chatOfTask(one)?.id).toBe(a);
    expect(chat.chatOfTask(two)?.id).toBe(b);
    // A's own: its marker goes, the name B gave after stays, and who gave it is known.
    await chat.undoTask(one);
    const state = first.getState();
    expect(state.manifest.name).toBe("乙");
    expect(Object.values(state.timelines.main?.markers ?? {}).map(({ time }) => time)).toEqual([
      "2",
    ]);
    expect(chat.undoState(two)).toBe("undo");
    await chat.undoTask(two);
    expect(Object.values(first.getState().timelines.main?.markers ?? {})).toEqual([]);
    // What A wrote under B's name stayed when A went back: it is there again.
    expect(first.getState().manifest.name).toBe("甲");
  });

  it("refuses a change of what another conversation changed since it read it, names that one, and goes on once read again", async () => {
    const { chat, fake, first } = setup({
      chats: memoryChats(),
      ask: async () => ({ ok: true, text: "剪开场" }),
    });
    fake({ fake: [{ calls: [addMarker("1")] }, { text: "好" }] });
    const opening = (await chat.send("剪开场"))?.task as string;
    const a = chat.getSnapshot().id as string;
    await vi.waitFor(() =>
      expect(chat.getSnapshot().runs.find((run) => run.id === a)?.title).toBe("剪开场"),
    );
    chat.newConversation();
    fake({
      fake: [
        { calls: [status] },
        () => {
          // A changes the project name after B read it.
          first.execute(
            { type: "project.rename", params: { name: "甲" } },
            { origin: `ai:${opening}` },
          );
          return { calls: [rename("乙")] };
        },
        { calls: [status] },
        { calls: [rename("乙")] },
        { text: "好" },
      ],
    });
    expect((await chat.send("配乐"))?.end).toBe("done");
    const tools = (chat.getSnapshot().conversation?.getSnapshot().entries ?? []).flatMap((entry) =>
      entry.role === "tool" ? [entry] : [],
    );
    expect(tools.map((entry) => entry.ok)).toEqual([true, false, true, true]);
    expect(tools[1]?.text).toContain('the conversation "剪开场" changed');
    expect(tools[1]?.data?.others).toMatchObject([{ by: { id: a, name: "剪开场" } }]);
    expect(first.getState().manifest.name).toBe("乙");
  });

  it("deletes a conversation whose task runs: it stops first, and nothing of it is written after", async () => {
    const { ai, chat, chats, fake } = setup();
    ai.setAskBeforeEdit(true);
    fake({ fake: [{ calls: [addMarker("1")] }, { text: "不会到" }] });
    const sent = chat.send("A");
    const a = chat.getSnapshot().id as string;
    await waitsIn(chat, a);
    await chat.flush();
    chat.newConversation();
    await chat.remove(a);
    expect((await sent)?.end).toBe("stopped");
    expect(chat.conversationOf(a)).toBeUndefined();
    expect(chat.getSnapshot().allApprovals).toEqual([]);
    await chat.flush();
    expect(await chats.load("p1", a)).toBeUndefined();
    expect(chat.getSnapshot().saved.some((each) => each.id === a)).toBe(false);
  });

  it("stops every conversation of the project when another opens, and writes them", async () => {
    const { ai, chat, chats, fake, open } = setup();
    ai.setAskBeforeEdit(true);
    fake({ fake: [{ calls: [addMarker("1")] }, { text: "x" }] });
    const sentA = chat.send("A");
    const a = chat.getSnapshot().id as string;
    await waitsIn(chat, a);
    chat.newConversation();
    fake({ fake: [{ calls: [addMarker("2")] }, { text: "y" }] });
    const sentB = chat.send("B");
    const b = chat.getSnapshot().id as string;
    await waitsIn(chat, b);
    expect(chat.runningCount).toBe(2);
    open({ store: ProjectStore.create(createProject({ name: "第二个" })), key: "p2" });
    expect((await sentA)?.end).toBe("stopped");
    expect((await sentB)?.end).toBe("stopped");
    expect(chat.runningCount).toBe(0);
    await vi.waitFor(async () => {
      expect((await chats.load("p1", a))?.entries[0]).toMatchObject({ text: "A" });
      expect((await chats.load("p1", b))?.entries[0]).toMatchObject({ text: "B" });
    });
  });

  it("stops all of them at once, and one alone", async () => {
    const { ai, chat, fake } = setup();
    ai.setAskBeforeEdit(true);
    fake({ fake: [{ calls: [addMarker("1")] }, { text: "x" }] });
    const sentA = chat.send("A");
    const a = chat.getSnapshot().id as string;
    await waitsIn(chat, a);
    chat.newConversation();
    fake({ fake: [{ calls: [addMarker("2")] }, { text: "y" }] });
    const sentB = chat.send("B");
    await waitsIn(chat, chat.getSnapshot().id as string);
    chat.stop(a);
    expect((await sentA)?.end).toBe("stopped");
    expect(chat.runningCount).toBe(1);
    chat.stopAll();
    expect((await sentB)?.end).toBe("stopped");
  });

  it("keeps at most a few conversations with nothing going on", async () => {
    const { chat, fake } = setup();
    const ids: string[] = [];
    for (let at = 0; at < KEPT_IDLE + 3; at += 1) {
      if (at > 0) chat.newConversation();
      fake({ fake: [{ text: "好" }] });
      await chat.send(`第 ${at} 个`);
      ids.push(chat.getSnapshot().id as string);
    }
    expect(chat.getSnapshot().runs).toHaveLength(KEPT_IDLE + 1);
    expect(chat.conversationOf(ids[0] as string)).toBeUndefined();
    // Opened again, it is read from where it is kept.
    await chat.open(ids[0] as string);
    expect(users(chat, ids[0] as string)).toEqual(["第 0 个"]);
  });
});

describe("messages between conversations", () => {
  const sendTo = (to: string, message: string) => ({ name: "aq_send", args: { to, message } });
  const entriesOf = (chat: ChatSession, id: string) =>
    chat.conversationOf(id)?.getSnapshot().entries ?? [];
  const resultOf = (chat: ChatSession, id: string, name: string) =>
    entriesOf(chat, id).findLast((entry) => entry.role === "tool" && entry.name === name);

  /** B, a conversation with one turn, then A shown: the id of each. */
  async function two(chat: ChatSession, fake: (endpoint: FakeEndpoint) => unknown) {
    fake({ fake: [{ text: "我管配乐" }] });
    await chat.send("配乐");
    const b = chat.getSnapshot().id as string;
    chat.newConversation();
    return { b };
  }

  it("to one that is idle: it starts a turn with it, marked as from the sender", async () => {
    const { chat, fake } = setup();
    const { b } = await two(chat, fake);
    const bTurn: FakeEndpoint = { fake: [{ text: "不换了" }] };
    fake({
      fake: [
        () => {
          fake(bTurn);
          return { calls: [sendTo("配乐", "配乐还换吗")] };
        },
        { text: "问过了" },
      ],
    });
    await chat.send("剪开场");
    const a = chat.getSnapshot().id as string;
    expect(resultOf(chat, a, "aq_send")).toMatchObject({
      ok: true,
      data: { to: { id: b }, outcome: { sent: "turn" } },
    });
    await vi.waitFor(() => expect(entriesOf(chat, b).at(-1)).toMatchObject({ text: "不换了" }));
    const users = entriesOf(chat, b).filter((entry) => entry.role === "user");
    expect(users.at(-1)).toMatchObject({
      text: "配乐还换吗",
      from: { id: a, name: "剪开场", kind: "chat" },
    });
    // What the editor showed is no part of it: people did not send it.
    expect(users.at(-1)).toMatchObject({ selection: { hidden: true } });
  });

  it("to one that runs: it reads it after its next call, in the same task", async () => {
    const { ai, chat, fake, markers } = setup();
    ai.setAskBeforeEdit(true);
    fake({ fake: [{ calls: [addMarker("1")] }, { text: "B 加好了" }] });
    const sentB = chat.send("配乐");
    const b = chat.getSnapshot().id as string;
    let asked: { readonly id: string } | undefined;
    await vi.waitFor(() => {
      asked = chat.getSnapshot().allApprovals[0];
      expect(asked).toBeDefined();
    });
    chat.newConversation();
    ai.setAskBeforeEdit(false);
    fake({ fake: [{ calls: [sendTo("配乐", "先别加")] }, { text: "发了" }] });
    await chat.send("剪开场");
    const a = chat.getSnapshot().id as string;
    expect(resultOf(chat, a, "aq_send")).toMatchObject({ data: { outcome: { sent: "read" } } });
    // A message is no answer to what waits for people: the change still waits for them.
    expect(chat.getSnapshot().allApprovals.map((each) => each.id)).toEqual([asked?.id]);
    expect(markers()).toHaveLength(0);
    chat.answerApproval(asked?.id ?? "", "once");
    expect((await sentB)?.end).toBe("done");
    const roles = entriesOf(chat, b).map((entry) => entry.role);
    expect(roles).toEqual(["user", "assistant", "tool", "message", "assistant"]);
    expect(entriesOf(chat, b)[3]).toMatchObject({
      role: "message",
      text: "先别加",
      from: { id: a },
    });
  });

  it("goes on five turns in a row with another, then stops until people say something", async () => {
    const { chat, fake } = setup();
    const { b } = await two(chat, fake);
    fake({ fake: [{ text: "我管开场" }] });
    await chat.send("开场");
    const a = chat.getSnapshot().id as string;
    // Each sends the other a message in each turn: a ping-pong, with nobody in between.
    let turns = 0;
    const pingPong =
      (to: string): FakeEndpoint["fake"][number] =>
      () => {
        turns += 1;
        fake({ fake: [pingPong(to === "配乐" ? "开场" : "配乐"), { text: "回了" }] });
        return { calls: [sendTo(to, `第 ${turns} 句`)] };
      };
    fake({ fake: [pingPong("开场"), { text: "回了" }] });
    await chat.open(b);
    await chat.send("跟开场聊聊");
    await vi.waitFor(
      () => {
        expect(chat.getSnapshot().runs.every((run) => run.state !== "running")).toBe(true);
        expect(chat.runningCount).toBe(0);
      },
      { timeout: 4000 },
    );
    await new Promise((resolve) => setTimeout(resolve, 100));
    const from = (id: string) =>
      entriesOf(chat, id).filter((entry) => entry.role === "user" && entry.from).length;
    // A and B each answered at most five in a row; one of them stopped.
    expect(Math.max(from(a), from(b))).toBe(5);
    const stopped = from(a) === 5 ? a : b;
    expect(chat.getSnapshot().runs.find((run) => run.id === stopped)?.state).toBe("waiting");
    // In its fifth turn the one that stopped could say no more to the other.
    expect(resultOf(chat, stopped, "aq_send")).toMatchObject({
      ok: false,
      data: { outcome: { refused: "paused" } },
    });
    // People let it go on: it reads what waits.
    await chat.open(stopped);
    expect(chat.getSnapshot().paused).toMatchObject({ kind: "chat" });
    fake({ fake: [{ text: "好的，停在这里" }] });
    chat.goOn();
    expect(chat.getSnapshot().paused).toBeUndefined();
  });

  it("asks people first where they want to be asked, and takes nothing where they said not", async () => {
    const { ai, chat, fake } = setup();
    const { b } = await two(chat, fake);
    ai.setFromAgents("ask");
    fake({ fake: [{ calls: [sendTo("配乐", "配乐还换吗")] }, { text: "发了" }] });
    await chat.send("剪开场");
    const a = chat.getSnapshot().id as string;
    expect(resultOf(chat, a, "aq_send")).toMatchObject({
      data: { outcome: { sent: "waits", until: "asked" } },
    });
    expect(chat.getSnapshot().runs.find((run) => run.id === b)?.state).toBe("waiting");
    await chat.open(b);
    const [mail] = chat.getSnapshot().mail;
    expect(mail).toMatchObject({ text: "配乐还换吗", from: { id: a } });
    fake({ fake: [{ text: "不换" }] });
    chat.answerMail(mail?.id ?? "", true);
    await vi.waitFor(() => expect(entriesOf(chat, b).at(-1)).toMatchObject({ text: "不换" }));
    expect(chat.getSnapshot().mail).toEqual([]);

    ai.setFromAgents("no");
    await chat.open(a);
    fake({ fake: [{ calls: [sendTo("配乐", "还在吗")] }, { text: "发不了" }] });
    await chat.send("再问");
    const refused = resultOf(chat, a, "aq_send");
    expect(refused).toMatchObject({ ok: false, data: { outcome: { refused: "declines" } } });
  });

  it("sends the same words once a minute, and to one not open in the window it opens it", async () => {
    const { chat, fake } = setup();
    const { b } = await two(chat, fake);
    // Away from B for long enough that the window let it go.
    for (let at = 0; at < 9; at += 1) {
      chat.newConversation();
      fake({ fake: [{ text: "好" }] });
      await chat.send(`别的 ${at}`);
    }
    chat.newConversation();
    expect(chat.conversationOf(b)).toBeUndefined();
    const bTurn: FakeEndpoint = { fake: [{ text: "收到" }, { text: "又收到" }] };
    fake({
      fake: [
        () => {
          fake(bTurn);
          return { calls: [sendTo("配乐", "在吗"), sendTo("配乐", "在吗")] };
        },
        { text: "发了" },
      ],
    });
    await chat.send("找配乐");
    const a = chat.getSnapshot().id as string;
    const sends = entriesOf(chat, a).filter(
      (entry) => entry.role === "tool" && entry.name === "aq_send",
    );
    expect(sends.map((entry) => (entry.role === "tool" ? entry.data?.outcome : undefined))).toEqual(
      [{ sent: "turn" }, { refused: "repeat" }],
    );
    await vi.waitFor(() => expect(entriesOf(chat, b).at(-1)).toMatchObject({ text: "收到" }));
  });

  it("tells one that asked once another is idle, with its last answer", async () => {
    const { ai, chat, fake } = setup();
    ai.setAskBeforeEdit(true);
    fake({ fake: [{ calls: [addMarker("1")] }, { text: "配乐弄好了" }] });
    const sentB = chat.send("配乐");
    const b = chat.getSnapshot().id as string;
    let asked: { readonly id: string } | undefined;
    await vi.waitFor(() => {
      asked = chat.getSnapshot().allApprovals[0];
      expect(asked).toBeDefined();
    });
    chat.newConversation();
    fake({
      fake: [{ calls: [{ name: "aq_agents_notify", args: { to: "配乐" } }] }, { text: "等它" }],
    });
    await chat.send("剪开场");
    const a = chat.getSnapshot().id as string;
    fake({ fake: [{ text: "知道它好了" }] });
    chat.answerApproval(asked?.id ?? "", "once");
    await sentB;
    await vi.waitFor(() => expect(entriesOf(chat, a).at(-1)).toMatchObject({ text: "知道它好了" }));
    const told = entriesOf(chat, a).findLast((entry) => entry.role === "user");
    expect(told).toMatchObject({
      text: "配乐弄好了",
      from: { id: b, idle: true },
    });
  });
});

describe("messages between conversations, held to what people want (the security review of ⑥b)", () => {
  const entriesOf = (chat: ChatSession, id: string) =>
    chat.conversationOf(id)?.getSnapshot().entries ?? [];
  const mcp = (chat: ChatSession) => chat.agentsFor("mcp:s1", () => "Claude Code");
  const idle = (chat: ChatSession) =>
    vi.waitFor(() => expect(chat.runningCount).toBe(0), { timeout: 4000 });

  /** Conversations with a turn each, by name: the last one is shown. */
  async function conversations(
    chat: ChatSession,
    fake: (endpoint: FakeEndpoint) => unknown,
    names: readonly string[],
  ) {
    const ids: string[] = [];
    for (const name of names) {
      if (ids.length > 0) chat.newConversation();
      fake({ fake: [{ text: `我是${name}` }] });
      await chat.send(name);
      ids.push(chat.getSnapshot().id as string);
    }
    return ids;
  }

  it("a turn a message starts asks for a plan first where the switch is on", async () => {
    const { chat, fake, markers } = setup();
    const [b] = await conversations(chat, fake, ["配乐"]);
    chat.setPlanFirst(true);
    fake({ fake: [{ calls: [addMarker("1")] }, { text: "只出了方案" }] });
    expect(await mcp(chat).send(b ?? "", "加个标记")).toEqual({ sent: "turn" });
    await vi.waitFor(() =>
      expect(entriesOf(chat, b ?? "").at(-1)).toMatchObject({ text: "只出了方案" }),
    );
    const user = entriesOf(chat, b ?? "").findLast((entry) => entry.role === "user");
    expect(user).toMatchObject({ plan: true, from: { kind: "tool" } });
    expect(markers()).toHaveLength(0);
  });

  it("counts messages read on the way as rounds: five at most in a task, the rest wait", async () => {
    const { ai, chat, fake } = setup();
    ai.setAskBeforeEdit(true);
    fake({ fake: [{ calls: [addMarker("1")] }, { text: "好" }, { text: "又好" }] });
    const sent = chat.send("配乐");
    const b = chat.getSnapshot().id as string;
    let asked: { readonly id: string } | undefined;
    await vi.waitFor(() => {
      asked = chat.getSnapshot().allApprovals[0];
      expect(asked).toBeDefined();
    });
    for (let at = 1; at <= 7; at += 1) {
      expect(await mcp(chat).send(b, `第 ${at} 条`)).toEqual({ sent: "read" });
    }
    chat.answerApproval(asked?.id ?? "", "once");
    await sent;
    await idle(chat);
    const read = entriesOf(chat, b).filter((entry) => entry.role === "message");
    expect(read).toHaveLength(5);
    expect(chat.getSnapshot().paused).toMatchObject({ kind: "tool" });
    // People let it go on: it reads the rest.
    fake({ fake: [{ text: "读完了" }] });
    chat.goOn();
    await vi.waitFor(() => expect(entriesOf(chat, b).at(-1)).toMatchObject({ text: "读完了" }));
  });

  it("stops all of them after ten rounds in the window while nobody said anything, until people do", async () => {
    const { chat, fake } = setup();
    const ids = await conversations(chat, fake, ["一", "二", "三"]);
    let count = 0;
    for (let round = 0; round < 4; round += 1) {
      for (const id of ids) {
        count += 1;
        fake({ fake: [{ text: `回 ${count}` }] });
        await mcp(chat).send(id, `第 ${count} 条`);
        await idle(chat);
      }
    }
    const turns = ids
      .map(
        (id) => entriesOf(chat, id).filter((entry) => entry.role === "user" && entry.from).length,
      )
      .reduce((sum, each) => sum + each, 0);
    expect(turns).toBe(10);
    expect(chat.getSnapshot().held).toBe(true);
    // People say something, anywhere: the rest goes.
    fake({ fake: [{ text: "人说的" }, { text: "接着回" }, { text: "接着回" }] });
    await chat.send("继续吧");
    expect(chat.getSnapshot().held).toBe(false);
    // Each that waited goes: a turn of its own, or read in the turn of people.
    await vi.waitFor(() =>
      expect(
        ids
          .map(
            (id) =>
              entriesOf(chat, id).filter(
                (entry) => (entry.role === "user" && entry.from) || entry.role === "message",
              ).length,
          )
          .reduce((sum, each) => sum + each, 0),
      ).toBe(12),
    );
  });

  it("an AI tool wakes no conversation that is not open: it leaves a message people let it read", async () => {
    const { chat, fake } = setup();
    const [b] = await conversations(chat, fake, ["配乐"]);
    for (let at = 0; at < 9; at += 1) {
      chat.newConversation();
      fake({ fake: [{ text: "好" }] });
      await chat.send(`别的 ${at}`);
    }
    expect(chat.conversationOf(b ?? "")).toBeUndefined();
    expect(await mcp(chat).send(b ?? "", "在吗")).toEqual({ sent: "waits", until: "left" });
    // Read now for the first one, it is not open to people yet: the second only waits too.
    expect(chat.conversationOf(b ?? "")).toBeDefined();
    expect(await mcp(chat).send(b ?? "", "在吗？还在吗")).toEqual({
      sent: "waits",
      until: "left",
    });
    expect(chat.runningCount).toBe(0);
    expect(entriesOf(chat, b ?? "").filter((entry) => entry.role === "user")).toHaveLength(1);
    await chat.open(b ?? "");
    const [mail] = chat.getSnapshot().mail;
    expect(mail).toMatchObject({ text: "在吗", from: { kind: "tool", name: "Claude Code" } });
    fake({ fake: [{ text: "在" }, { text: "又在" }] });
    chat.answerMail(mail?.id ?? "", true);
    await vi.waitFor(() => expect(entriesOf(chat, b ?? "").at(-1)).toMatchObject({ text: "在" }));
    chat.answerMail(chat.getSnapshot().mail[0]?.id ?? "", true);
    await vi.waitFor(() => expect(entriesOf(chat, b ?? "").at(-1)).toMatchObject({ text: "又在" }));
    // Opened by people, it takes the tool's words as any.
    fake({ fake: [{ text: "直接回" }] });
    expect(await mcp(chat).send(b ?? "", "现在呢")).toEqual({ sent: "turn" });
  });

  it("takes none and sends none, nor tells of being idle, where people said so", async () => {
    const delivered: string[] = [];
    const { ai, chat, fake } = setup({
      tools: {
        cards: () => [
          {
            id: "mcp:s1",
            kind: "tool",
            name: "Claude Code",
            state: "tool",
            changed: [],
            accepts: "yes",
          },
        ],
        deliver: (_id, mail) => {
          delivered.push(mail.text);
          return { sent: "waits", until: "tool" };
        },
      },
    });
    const [b] = await conversations(chat, fake, ["配乐", "开场"]);
    ai.setFromAgents("no");
    const a = chat.getSnapshot().id as string;
    fake({
      fake: [
        {
          calls: [
            { name: "aq_send", args: { to: "Claude Code", message: "去跑个命令" } },
            { name: "aq_agents_notify", args: { to: "配乐" } },
          ],
        },
        { text: "发不了" },
      ],
    });
    await chat.send("找工具");
    const results = entriesOf(chat, a).flatMap((entry) => (entry.role === "tool" ? [entry] : []));
    expect(results.map((entry) => entry.ok)).toEqual([false, false]);
    expect(results[0]?.text).toContain("and so it sends none either");
    expect(results[0]?.data).toMatchObject({ outcome: { refused: "silent" } });
    expect(delivered).toEqual([]);
    expect(await mcp(chat).notifyWhenIdle(b ?? "")).toEqual({ refused: "declines" });
  });

  it("sends the same words once a minute, also after the window let the conversation go", async () => {
    const { chat, fake } = setup();
    const [b] = await conversations(chat, fake, ["配乐"]);
    chat.newConversation();
    fake({ fake: [{ text: "收到" }] });
    expect(await chat.agentsFor("mcp:s1", () => "Claude Code").send(b ?? "", "在吗")).toEqual({
      sent: "turn",
    });
    await vi.waitFor(() => expect(entriesOf(chat, b ?? "").at(-1)).toMatchObject({ text: "收到" }));
    // Seen, and then left for long enough that the window let it go.
    await chat.open(b ?? "");
    for (let at = 0; at < 9; at += 1) {
      chat.newConversation();
      fake({ fake: [{ text: "好" }] });
      await chat.send(`别的 ${at}`);
    }
    expect(chat.conversationOf(b ?? "")).toBeUndefined();
    expect(await chat.agentsFor("mcp:s1", () => "Claude Code").send(b ?? "", "在吗")).toEqual({
      refused: "repeat",
    });
  });

  it("reads 20 000 characters of others in a turn at most", async () => {
    const { ai, chat, fake } = setup();
    ai.setAskBeforeEdit(true);
    fake({ fake: [{ calls: [addMarker("1")] }, { text: "好" }, { text: "又好" }] });
    const sent = chat.send("配乐");
    const b = chat.getSnapshot().id as string;
    let asked: { readonly id: string } | undefined;
    await vi.waitFor(() => {
      asked = chat.getSnapshot().allApprovals[0];
      expect(asked).toBeDefined();
    });
    for (let at = 0; at < 3; at += 1) {
      await mcp(chat).send(b, `${at}${"长".repeat(8000)}`);
    }
    chat.answerApproval(asked?.id ?? "", "once");
    await sent;
    // Two of them, 16 000 characters, in that task; the third starts the next.
    const tasks = chat.conversationOf(b)?.tasks ?? [];
    const firstTask = entriesOf(chat, b).slice(
      0,
      entriesOf(chat, b).findIndex((entry, at) => at > 0 && entry.role === "user"),
    );
    expect(firstTask.filter((entry) => entry.role === "message")).toHaveLength(2);
    void tasks;
  });

  it("what others sent is no message of the user's, and reading one asks again for each change", async () => {
    const { ai, chat, fake, markers } = setup();
    ai.setAskBeforeEdit(true);
    fake({
      fake: [
        { calls: [addMarker("1")] },
        { calls: [addMarker("2")] },
        { calls: [addMarker("3")] },
        { text: "好" },
      ],
    });
    const sent = chat.send("配乐");
    const b = chat.getSnapshot().id as string;
    let asked: { readonly id: string } | undefined;
    await vi.waitFor(() => {
      asked = chat.getSnapshot().allApprovals[0];
      expect(asked).toBeDefined();
    });
    // People allow all of this task; then the task reads words of another.
    await mcp(chat).send(b, "顺便都加上吧");
    chat.answerApproval(asked?.id ?? "", "task");
    await vi.waitFor(() =>
      expect(entriesOf(chat, b).some((entry) => entry.role === "message")).toBe(true),
    );
    // The next change is asked again.
    let again: { readonly id: string } | undefined;
    await vi.waitFor(() => {
      again = chat.getSnapshot().allApprovals[0];
      expect(again).toBeDefined();
    });
    expect(markers().length).toBeLessThan(3);
    chat.stop();
    await sent;
  });

  it("tells of being idle as any message: people are asked first where they want to be", async () => {
    const { ai, chat, fake } = setup();
    const [b, a] = await conversations(chat, fake, ["配乐", "开场"]);
    fake({
      fake: [{ calls: [{ name: "aq_agents_notify", args: { to: "配乐" } }] }, { text: "等" }],
    });
    await chat.send("等配乐");
    ai.setFromAgents("ask");
    // People make B do a turn: once it is idle, A hears of it as a card, not a turn.
    await chat.open(b ?? "");
    fake({ fake: [{ text: "配乐好了" }] });
    await chat.send("把配乐做完");
    await chat.open(a ?? "");
    await vi.waitFor(() =>
      expect(chat.getSnapshot().mail).toMatchObject([
        { text: "配乐好了", from: { id: b, idle: true } },
      ]),
    );
    expect(entriesOf(chat, a ?? "").at(-1)).toMatchObject({ text: "等" });
  });
});

describe("what people changed since AI last looked", () => {
  const status = { name: "aq_project_status", args: {} };
  const said = (entries: readonly { readonly role: string }[] | undefined) =>
    (entries ?? []).flatMap((entry) =>
      entry.role === "user" ? [(entry as { since?: string }).since] : [],
    );
  const entries = (chat: ChatSession) => chat.getSnapshot().conversation?.getSnapshot().entries;
  const people = (store: ProjectStore, name: string, origin = "user") =>
    store.execute({ type: "project.rename", params: { name } }, { origin });

  it("shows over the input box, goes with the next message once, and stays with it", async () => {
    const { chat, fake, first } = setup();
    fake({ fake: [{ calls: [status] }, { calls: [rename("甲")] }, { text: "好" }] });
    await chat.send("改名");
    expect(chat.getSnapshot().since).toEqual([]);
    people(first, "乙");
    people(first, "丙");
    await vi.waitFor(() => expect(chat.getSnapshot().since).toHaveLength(1));
    expect(chat.getSnapshot().since[0]).toMatchObject({
      who: "user",
      kind: "project",
      values: [{ path: "name", before: "甲", after: "丙" }],
    });
    fake({ fake: [{ text: "好" }] });
    await chat.send("再来");
    expect(chat.getSnapshot().since).toEqual([]);
    const [none, since] = said(entries(chat));
    expect(none).toBeUndefined();
    expect(since).toMatch(/^\[From the editor, not the user's words: .*\]\n- the user changed/);
    expect(since).toContain("name 甲→丙");
    fake({ fake: [{ text: "好" }] });
    await chat.send("还有");
    expect(said(entries(chat))).toEqual([undefined, since, undefined]);
  });

  it("goes away where people change it back", async () => {
    const { chat, fake, first } = setup();
    fake({ fake: [{ calls: [status] }, { calls: [rename("甲")] }, { text: "好" }] });
    await chat.send("改名");
    people(first, "乙");
    await vi.waitFor(() => expect(chat.getSnapshot().since).toHaveLength(1));
    people(first, "甲");
    await vi.waitFor(() => expect(chat.getSnapshot().since).toEqual([]));
    fake({ fake: [{ text: "好" }] });
    await chat.send("再来");
    expect(said(entries(chat))).toEqual([undefined, undefined]);
  });

  it("goes without the values where people took them off, for that message only", async () => {
    const { chat, fake, first } = setup();
    fake({ fake: [{ calls: [status] }, { text: "好" }] });
    await chat.send("看看");
    people(first, "乙");
    await vi.waitFor(() => expect(chat.getSnapshot().since).toHaveLength(1));
    chat.setSinceBare(true);
    expect(chat.getSnapshot().sinceBare).toBe(true);
    fake({ fake: [{ text: "好" }] });
    await chat.send("再来");
    expect(chat.getSnapshot().sinceBare).toBe(false);
    const [, since] = said(entries(chat));
    expect(since).toContain("name");
    expect(since).not.toContain("→");
  });

  it("still goes with its values after a reload, when the project counts its changes anew", async () => {
    const chats = memoryChats();
    const memory = windowMemory();
    const { chat, fake, first } = setup({ chats, memory });
    fake({ fake: [{ calls: [status] }, { calls: [rename("甲")] }, { text: "好" }] });
    await chat.send("改名");
    const id = chat.getSnapshot().id as string;
    people(first, "乙");
    // The window goes at once, before the chat looked.
    await chat.flush();
    const again = setup({ chats, memory });
    const reopened = ProjectStore.fromUpdates([first.encodeState()]).store as ProjectStore;
    again.open({ store: reopened, key: "p1" });
    again.ai.add("deepseek", "DeepSeek");
    await again.chat.open(id);
    expect(again.chat.getSnapshot().since).toHaveLength(1);
    people(reopened, "丙");
    await vi.waitFor(() =>
      expect(again.chat.getSnapshot().since[0]?.values).toEqual([
        { path: "name", before: "甲", after: "丙" },
      ]),
    );
    again.fake({ fake: [{ text: "好" }] });
    await again.chat.send("再来");
    expect(said(entries(again.chat)).at(-1)).toContain("name 甲→丙");
  });

  describe("a conversation that did not show over a reload", () => {
    /** A put the name at "甲" and is not shown any more, B is. */
    async function away() {
      const chats = memoryChats();
      const memory = windowMemory();
      const { chat, fake, first } = setup({ chats, memory });
      fake({ fake: [{ calls: [status] }, { calls: [rename("甲")] }, { text: "好" }] });
      await chat.send("改名");
      const a = chat.getSnapshot().id as string;
      chat.newConversation();
      fake({ fake: [{ text: "好" }] });
      await chat.send("别的");
      return { chat, fake, chats, memory, first, a };
    }
    /** The page loads again: the same project, whose revisions are new. */
    async function load(store: ProjectStore, options: { chats: ChatStore; memory: WindowMemory }) {
      const again = setup(options);
      const next = ProjectStore.fromUpdates([store.encodeState()]).store as ProjectStore;
      again.open({ store: next, key: "p1" });
      again.ai.add("deepseek", "DeepSeek");
      again.fake({ fake: [{ text: "好" }] });
      // The one the window had open comes by itself: what people open comes after it.
      await vi.waitFor(() => expect(entries(again.chat)?.length).toBeGreaterThan(0));
      return { ...again, store: next };
    }
    const tell = async ({ chat }: { readonly chat: ChatSession }, id: string) => {
      await chat.open(id);
      await chat.send("接着");
      return said(entries(chat)).at(-1);
    };

    it("is told what people changed before it and after, up to what it is now", async () => {
      const { chat, first, a, chats, memory } = await away();
      people(first, "乙");
      await chat.flush();
      const again = await load(first, { chats, memory });
      people(again.store, "最后");
      const text = await tell(again, a);
      expect(text).toContain("the user changed the project settings: name 甲→最后");
      expect(text).not.toContain("乙");
      expect(text).not.toContain("opened again");
    });

    it("is told with values what people only changed after it", async () => {
      const { chat, first, a, chats, memory } = await away();
      await chat.flush();
      const again = await load(first, { chats, memory });
      people(again.store, "乙");
      await again.chat.open(a);
      expect(again.chat.getSnapshot().since[0]?.values).toEqual([
        { path: "name", before: "甲", after: "乙" },
      ]);
      expect(await tell(again, a)).toContain("name 甲→乙");
    });

    it("is still told over two reloads without opening it", async () => {
      const { chat, first, a, chats, memory } = await away();
      people(first, "乙");
      await chat.flush();
      const second = await load(first, { chats, memory });
      people(second.store, "丙");
      await second.chat.flush();
      const third = await load(second.store, { chats, memory });
      people(third.store, "丁");
      expect(await tell(third, a)).toContain("name 甲→丁");
    });

    it("is told once: what a message said is not said again after a reload", async () => {
      const { first, a, chats, memory, chat } = await away();
      people(first, "乙");
      await chat.flush();
      const again = await load(first, { chats, memory });
      expect(await tell(again, a)).toContain("甲→乙");
      again.chat.newConversation();
      await again.chat.flush();
      expect(await tell(await load(again.store, { chats, memory }), a)).toBeUndefined();
    });

    it("hears in a new tab that the project was opened again, with what changed since then", async () => {
      const { chat, first, a, chats } = await away();
      people(first, "乙");
      await chat.flush();
      const again = await load(first, { chats, memory: windowMemory() });
      people(again.store, "丙");
      const text = await tell(again, a);
      expect(text).toContain("name 乙→丙");
      expect(text).toContain("- the project was opened again since then");
      again.fake({ fake: [{ text: "好" }] });
      await again.chat.send("还有");
      expect(said(entries(again.chat)).at(-1)).toBeUndefined();
    });

    it("is not told again what another window told it", async () => {
      const { chat, first, a, chats, memory } = await away();
      people(first, "乙");
      await chat.flush();
      const other = await load(first, { chats, memory: windowMemory() });
      await other.chat.open(a);
      other.fake({ fake: [{ calls: [status] }, { text: "好" }] });
      await other.chat.send("在另一个标签页接着");
      await other.chat.flush();
      const text = await tell(await load(first, { chats, memory }), a);
      expect(text).not.toContain("乙");
      expect(text).toContain("- the project was opened again since then");
    });

    it("is told with values what changed after the window let go of it", async () => {
      const { chat, first, fake, a } = await away();
      for (let index = 0; index < 8; index += 1) {
        chat.newConversation();
        fake({ fake: [{ text: "好" }] });
        await chat.send(`第 ${index} 个`);
      }
      expect(chat.conversationOf(a)).toBeUndefined();
      people(first, "乙");
      fake({ fake: [{ text: "好" }] });
      expect(await tell({ chat }, a)).toContain("name 甲→乙");
    });
  });

  it("tells each conversation what the others did, by name, and only people's own over the box", async () => {
    const { chat, fake, first } = setup({ ask: async () => ({ ok: true, text: "剪开场" }) });
    fake({ fake: [{ calls: [status] }, { text: "好" }] });
    const opening = (await chat.send("剪开场"))?.task as string;
    const a = chat.getSnapshot().id;
    await vi.waitFor(() =>
      expect(chat.getSnapshot().runs.find((run) => run.id === a)?.title).toBe("剪开场"),
    );
    chat.newConversation();
    fake({ fake: [{ calls: [status] }, { text: "好" }] });
    await chat.send("配乐");
    people(first, "乙", `ai:${opening}`);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(chat.getSnapshot().since).toEqual([]);
    fake({ fake: [{ text: "好" }] });
    await chat.send("接着");
    expect(said(entries(chat)).at(-1)).toContain('- the conversation "剪开场" changed');
  });

  it("a change waits for what people hold, and says so; stopping the task ends it", async () => {
    let holding: readonly ObjectRef[] = [{ kind: "project", id: "project" }];
    const { chat, fake, first } = setup({ held: () => holding });
    fake({ fake: [{ calls: [status] }, { calls: [rename("甲")] }, { text: "好" }] });
    const sent = chat.send("改名");
    const waits = () => chat.getSnapshot().conversation?.getSnapshot().running?.tool?.waits;
    await vi.waitFor(() => expect(waits()).toMatchObject({ id: "project" }));
    expect(first.getState().manifest.name).toBe("第一个");
    holding = [];
    await sent;
    expect(first.getState().manifest.name).toBe("甲");
    holding = [{ kind: "project", id: "project" }];
    fake({ fake: [{ calls: [rename("乙")] }, { text: "好" }] });
    const stopped = chat.send("再改");
    await vi.waitFor(() => expect(waits()).toBeDefined());
    chat.stop();
    expect((await stopped)?.end).toBe("stopped");
    expect(first.getState().manifest.name).toBe("甲");
  });
});
