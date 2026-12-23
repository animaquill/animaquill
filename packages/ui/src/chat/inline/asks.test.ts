import type { ChatEntry, ConversationSnapshot } from "@animaquill/agent";
import { describe, expect, it } from "vitest";
import { Drafts } from "../drafts.ts";
import { WITHHELD, type AskState, type ChatHold } from "../session.ts";
import { InlineAsks, QUIET_MS, draftOf, fixing, type Ask, type AskChat } from "./asks.ts";
import type { AskTarget } from "./targets.ts";

const ref = (id: string) => ({
  ref: { label: `片段「${id}」`, href: `aq://object/${id}?timeline=main` },
});
const target = (...ids: string[]): AskTarget => ({
  key: ids.join(" "),
  verb: "change",
  about: ids.map(ref),
});
const anchor = () => ({ left: 0, top: 0, width: 10, height: 10 });

const user = (task: string, text = task): ChatEntry => ({ role: "user", text, at: 1, task });
const answer = (text: string): ChatEntry =>
  ({
    role: "assistant",
    text,
    calls: [],
    at: 1,
    end: "done",
    service: "x",
    protocol: "x",
    model: "x",
  }) as ChatEntry;

/** The chat as the box needs it, moved on by the test. */
function setup() {
  const listeners = new Set<() => void>();
  const setupListeners = new Set<() => void>();
  const drafts = new Drafts(undefined);
  const states = new Map<string, AskState>();
  const sent: { text: string; chat: string | undefined }[] = [];
  const opened: ChatHold[] = [];
  const timers: { run: () => void; ms: number; off: boolean }[] = [];
  const gone = new Set<string>();
  let settingUp = false;
  let pictures: "working" | "failed" | undefined;
  const cleared: string[] = [];
  let hold: ChatHold | undefined;
  let project: string | undefined = "p";
  let talk: ConversationSnapshot = { entries: [], running: undefined, last: undefined };
  const tell = () => {
    for (const listener of listeners) listener();
  };
  const chat: AskChat = {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    get projectKey() {
      return project;
    },
    drafts,
    attachments: {
      holdsBack: () => pictures,
      ready: () => [],
      clear: (_, draft) => void cleared.push(draft),
      restore: () => {},
    },
    ask: (text, _images, where) => {
      const ticket = `t${sent.length + 1}`;
      sent.push({ text, chat: where.chat });
      states.set(ticket, { kind: "starting" });
      return { chat: where.chat ?? "c1", ticket };
    },
    askState: (ticket) => states.get(ticket) ?? { kind: "lost" },
    unask: (ticket) => {
      const was = states.get(ticket)?.kind === "queued";
      states.delete(ticket);
      return was ? { text: "x" } : undefined;
    },
    askNow: (ticket) => states.set(ticket, { kind: "starting" }),
    holdFor: async () => hold,
    conversationOf: () => ({ getSnapshot: () => talk }),
    waiting: () => false,
  };
  const asks = new InlineAsks({
    chat,
    watchSetup: (listener) => {
      setupListeners.add(listener);
      return () => setupListeners.delete(listener);
    },
    setUp: (why) => opened.push(why),
    settingUp: () => settingUp,
    selection: () => WITHHELD,
    gone: (href) => gone.has(href),
    later: (run, ms) => {
      const timer = { run, ms, off: false };
      timers.push(timer);
      return () => (timer.off = true);
    },
  });
  return {
    asks,
    drafts,
    sent,
    opened,
    gone,
    timers,
    cleared,
    pictures: (state: typeof pictures) => (pictures = state),
    settingUp: (on: boolean) => (settingUp = on),
    tell,
    state: (ticket: string, state: AskState) => {
      states.set(ticket, state);
      tell();
    },
    talk: (entries: readonly ChatEntry[], running?: string) => {
      talk = {
        entries,
        running:
          running === undefined
            ? undefined
            : { task: running, startedAt: 0, tool: undefined, retry: undefined },
        last: undefined,
      };
      tell();
    },
    hold: (why: ChatHold | undefined) => (hold = why),
    setupChanged: () => {
      for (const listener of setupListeners) listener();
    },
    close: () => {
      project = "other";
      tell();
    },
    /** Runs what waits for time to pass. */
    wait: () => {
      for (const timer of timers.splice(0)) if (!timer.off) timer.run();
    },
    one: () => asks.getSnapshot().asks[0] as Ask,
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe("asking AI beside an object", () => {
  it("keeps what was written as a draft of the object, with what people added", () => {
    const { asks } = setup();
    asks.open(target("a"), anchor);
    asks.write(target("a"), "调亮一点");
    asks.add([ref("b"), ref("a")]);
    expect(asks.getSnapshot().box?.about).toHaveLength(2);
    asks.close();
    expect(asks.getSnapshot().box).toBeUndefined();

    asks.open(target("c"), anchor);
    expect(asks.draft(target("c"))).toBe("");
    expect(asks.getSnapshot().box?.about).toHaveLength(1);

    asks.open(target("a"), anchor);
    expect(asks.draft(target("a"))).toBe("调亮一点");
    expect(asks.getSnapshot().box?.about.map(({ ref: each }) => each?.label)).toEqual([
      "片段「a」",
      "片段「b」",
    ]);
  });

  it("adds nothing for next time where no words were left", () => {
    const { asks } = setup();
    asks.open(target("a"), anchor);
    asks.add([ref("b")]);
    asks.close();
    asks.open(target("a"), anchor);
    expect(asks.getSnapshot().box?.about).toHaveLength(1);
  });

  it("sends blocks before the words, and follows the task to its answer", async () => {
    const { asks, sent, state, talk, one, drafts } = setup();
    asks.open(target("a", "b"), anchor);
    asks.remove(1);
    asks.write(target("a", "b"), "调亮一点 ");
    expect(asks.send()).toBe(true);
    expect(asks.getSnapshot().box).toBeUndefined();
    expect(drafts.read("p", draftOf(target("a", "b")))).toBe("");
    await settle();
    expect(sent).toEqual([
      { text: "[片段「a」](aq://object/a?timeline=main) 调亮一点", chat: undefined },
    ]);
    expect(one().stage).toEqual({ kind: "starting" });
    state("t1", { kind: "task", task: "x" });
    talk([user("x")], "x");
    expect(one().stage).toEqual({ kind: "running", task: "x" });
    talk([user("x"), answer("**调亮了**，现在是 1.2。另外……")]);
    expect(one().stage).toMatchObject({ kind: "done", words: "调亮了，现在是 1.2。" });
  });

  it("does not send nothing", () => {
    const { asks, sent } = setup();
    asks.open(target("a"), anchor);
    asks.write(target("a"), "  \n");
    expect(asks.send()).toBe(false);
    expect(sent).toEqual([]);
    expect(asks.getSnapshot().box).toBeDefined();
  });

  it("says its place in the queue, and gives the words back where people take it out", async () => {
    const { asks, state, one } = setup();
    asks.open(target("a"), anchor);
    asks.write(target("a"), "放大");
    asks.send();
    await settle();
    state("t1", { kind: "queued", place: 2, held: false });
    expect(one().stage).toEqual({ kind: "queued", place: 2, held: false });
    asks.cancel(one().id);
    expect(asks.getSnapshot().asks).toEqual([]);
    expect(asks.draft(target("a"))).toBe("放大");
  });

  it("goes away where people took it out of the queue in the chat", async () => {
    const { asks, state } = setup();
    asks.open(target("a"), anchor);
    asks.write(target("a"), "放大");
    asks.send();
    await settle();
    state("t1", { kind: "lost" });
    expect(asks.getSnapshot().asks).toEqual([]);
  });

  it("opens what is missing, and sends by itself once it is there", async () => {
    const { asks, hold, opened, sent, setupChanged, settingUp, one } = setup();
    hold("noService");
    asks.open(target("a"), anchor);
    asks.write(target("a"), "调亮");
    asks.send();
    await settle();
    expect(one().stage).toEqual({ kind: "setup", why: "noService" });
    expect(opened).toEqual(["noService"]);
    // A service, and no model of it yet: still nothing goes, and nothing opens again.
    hold("noModel");
    setupChanged();
    await settle();
    expect([sent.length, opened.length]).toEqual([0, 1]);
    // All there, and people still at it, as with the key to come.
    hold(undefined);
    settingUp(true);
    setupChanged();
    await settle();
    expect(sent).toHaveLength(0);
    settingUp(false);
    setupChanged();
    setupChanged();
    await settle();
    expect(sent).toHaveLength(1);
  });

  it("is quiet after a while, unless somebody is on it, and opens again", async () => {
    const { asks, state, talk, one, wait, timers } = setup();
    asks.open(target("a"), anchor);
    asks.write(target("a"), "调亮");
    asks.send();
    await settle();
    state("t1", { kind: "task", task: "x" });
    talk([user("x"), answer("好了")]);
    expect(timers.at(-1)?.ms).toBe(QUIET_MS);
    asks.hold(one().id, true);
    wait();
    expect(one().folded).toBe(false);
    asks.hold(one().id, false);
    wait();
    expect(one().folded).toBe(true);
    asks.fold(one().id, false);
    expect(one().folded).toBe(false);
    wait();
    expect(one().folded).toBe(true);
    // Another message: it is over with.
    talk([user("x"), answer("好了"), user("y")]);
    expect(asks.getSnapshot().asks).toEqual([]);
  });

  it("shows an answer also where the next message goes right after it, for as long as any", async () => {
    const { asks, state, talk, one, wait } = setup();
    asks.open(target("a"), anchor);
    asks.write(target("a"), "一");
    asks.send();
    await settle();
    state("t1", { kind: "task", task: "x" });
    talk([user("x"), answer("好了"), user("y")], "y");
    expect(one().stage.kind).toBe("done");
    talk([user("x"), answer("好了"), user("y"), answer("也好了"), user("z")], "z");
    expect(one().stage.kind).toBe("done");
    wait();
    expect(asks.getSnapshot().asks).toEqual([]);
  });

  it("goes away with what it is about, once it was read", async () => {
    const { asks, state, talk, one, wait, gone, tell } = setup();
    asks.open(target("a"), anchor);
    asks.write(target("a"), "删掉");
    asks.send();
    await settle();
    state("t1", { kind: "task", task: "x" });
    gone.add(ref("a").ref.href);
    talk([user("x"), answer("删了")]);
    tell();
    expect(one().stage).toMatchObject({ kind: "done", words: "删了" });
    wait();
    expect(asks.getSnapshot().asks).toEqual([]);
  });

  it("goes on in the same conversation, and one thing has one line beside it", async () => {
    const { asks, state, talk, sent, one } = setup();
    asks.open(target("a"), anchor);
    asks.write(target("a"), "一");
    asks.send();
    await settle();
    state("t1", { kind: "task", task: "x" });
    talk([user("x"), answer("好了")]);
    asks.again(one().id);
    expect(asks.getSnapshot().box?.chat).toBe("c1");
    asks.write(target("a"), "再亮一点");
    asks.send();
    await settle();
    expect(sent[1]?.chat).toBe("c1");
    expect(asks.getSnapshot().asks).toHaveLength(1);
  });

  it("keeps the words as a draft while it waits for a model, and they are written on in the box", async () => {
    const { asks, drafts, hold, sent, setupChanged, one } = setup();
    hold("noModel");
    asks.open(target("a"), anchor);
    asks.write(target("a"), "调亮");
    asks.send();
    await settle();
    expect(one().stage.kind).toBe("setup");
    // The page may go now: the words are still there.
    expect(drafts.read("p", draftOf(target("a")))).toBe("调亮");
    asks.open(target("a"), anchor);
    expect(asks.getSnapshot().asks).toEqual([]);
    hold(undefined);
    setupChanged();
    await settle();
    expect(sent).toHaveLength(0);
    asks.write(target("a"), "调亮一点");
    hold("noModel");
    asks.send();
    await settle();
    hold(undefined);
    setupChanged();
    await settle();
    expect(sent.map(({ text }) => text)).toEqual([
      "[片段「a」](aq://object/a?timeline=main) 调亮一点",
    ]);
    expect(asks.draft(target("a"))).toBe("");
  });

  it("taken back while it waits for a model, its words are there once", async () => {
    const { asks, hold, one } = setup();
    hold("noModel");
    asks.open(target("a"), anchor);
    asks.write(target("a"), "调亮");
    asks.send();
    await settle();
    asks.cancel(one().id);
    expect(asks.getSnapshot().asks).toEqual([]);
    expect(asks.draft(target("a"))).toBe("调亮");
  });

  it("does not send about what is gone: not at all where nothing is left, else about the rest", async () => {
    const { asks, gone, sent } = setup();
    asks.open(target("a", "b"), anchor);
    asks.write(target("a", "b"), "暖一点");
    gone.add(ref("a").ref.href);
    expect(asks.isStranded).toBe(false);
    gone.add(ref("b").ref.href);
    expect(asks.isStranded).toBe(true);
    expect(asks.send()).toBe(false);
    expect(asks.getSnapshot().box).toBeDefined();
    gone.delete(ref("b").ref.href);
    expect(asks.send()).toBe(true);
    await settle();
    expect(sent.map(({ text }) => text)).toEqual([
      "[片段「b」](aq://object/b?timeline=main) 暖一点",
    ]);
  });

  it("goes away at once where people take away what it is about, not where AI did", async () => {
    const { asks, state, talk, gone, tell, one } = setup();
    const ask = async (id: string, ticket: string) => {
      asks.open(target(id), anchor);
      asks.write(target(id), "改");
      asks.send();
      await settle();
      state(ticket, { kind: "task", task: ticket });
    };
    await ask("a", "t1");
    talk([user("t1"), answer("好了")]);
    gone.add(ref("a").ref.href);
    tell();
    expect(asks.getSnapshot().asks).toEqual([]);

    await ask("b", "t2");
    gone.add(ref("b").ref.href);
    talk([user("t1"), answer("好了"), user("t2"), answer("删了")]);
    tell();
    expect(one().stage).toMatchObject({ kind: "done", words: "删了" });
    // Going on about it, the conversation knows what it was.
    asks.again(one().id);
    expect(asks.getSnapshot().box?.about).toEqual([]);
    asks.write(target("b"), "加回来");
    expect(asks.send()).toBe(true);
  });

  it("keeps the line of what is not over yet beside the same thing", async () => {
    const { asks, state, talk } = setup();
    for (const [at, text] of ["第一句", "第二句"].entries()) {
      asks.open(target("a"), anchor);
      asks.write(target("a"), text);
      asks.send();
      await settle();
      if (at === 0) {
        state("t1", { kind: "task", task: "x" });
        talk([user("x")], "x");
      } else state("t2", { kind: "queued", place: 2, held: false });
    }
    expect(asks.getSnapshot().asks.map(({ stage }) => stage.kind)).toEqual(["running", "queued"]);
  });

  it("asks to fix a problem once, however often people press; again once it is over", async () => {
    const { asks, sent, state, talk, hold, opened, setupChanged } = setup();
    const problem: AskTarget = { ...target("a"), verb: "fix", fixes: ["p1"] };
    hold("noModel");
    asks.sendNow(problem, anchor, "修好它");
    await settle();
    asks.sendNow(problem, anchor, "修好它");
    await settle();
    // What it waits for opens again.
    expect(opened).toEqual(["noModel", "noModel"]);
    hold(undefined);
    setupChanged();
    await settle();
    asks.sendNow(problem, anchor, "修好它");
    await settle();
    expect(sent).toHaveLength(1);
    expect([...fixing(asks.getSnapshot().asks)]).toEqual(["p1"]);
    state("t1", { kind: "task", task: "x" });
    talk([user("x"), answer("修好了")]);
    expect(fixing(asks.getSnapshot().asks).size).toBe(0);
    asks.sendNow(problem, anchor, "修好它");
    await settle();
    expect(sent).toHaveLength(2);
  });

  it("takes what the box has to the chat, blocks and words", () => {
    const { asks } = setup();
    asks.open(target("a"), anchor);
    asks.write(target("a"), "慢一点");
    expect(asks.take()?.message).toBe("[片段「a」](aq://object/a?timeline=main) 慢一点");
    expect(asks.getSnapshot().box).toBeUndefined();
    expect(asks.draft(target("a"))).toBe("");
  });

  it.each(["working", "failed"] as const)(
    "goes nowhere while a picture is %s, and keeps all it has",
    async (state) => {
      const { asks, cleared, pictures, sent } = setup();
      asks.open(target("a"), anchor);
      asks.write(target("a"), "照这张图");
      pictures(state);
      expect(asks.take()).toBeUndefined();
      expect(asks.send()).toBe(false);
      await settle();
      expect(asks.getSnapshot().box).toBeDefined();
      expect(asks.draft(target("a"))).toBe("照这张图");
      expect([cleared, sent]).toEqual([[], []]);
      pictures(undefined);
      expect(asks.take()?.message).toContain("照这张图");
    },
  );

  it("starts over with another project", () => {
    const { asks, close } = setup();
    asks.open(target("a"), anchor);
    close();
    expect(asks.getSnapshot()).toEqual({ box: undefined, asks: [] });
  });
});
