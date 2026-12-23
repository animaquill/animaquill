import { ProblemSet, ProjectStore, aiTask } from "@animaquill/core";
import { createProject } from "@animaquill/schema";
import { CallerState, createToolset } from "@animaquill/tools";
import { toolSpecsOf } from "./assistant.ts";
import { describe, expect, it } from "vitest";
import { Conversation, type TaskTarget } from "./conversation.ts";
import { PLAN_FIRST_LINE, promptOf, readEntry } from "./entries.ts";
import type { Inbox, Mail } from "./inbox.ts";
import type { FakeEndpoint } from "./pi.ts";

function setup(fake: FakeEndpoint["fake"], maxToolCalls = 50) {
  const store = ProjectStore.create(createProject({ name: "对话" }));
  let count = 0;
  const caller = new CallerState();
  /** How long each try again waited: a clock of its own, which goes on right away. */
  const waited: number[] = [];
  const conversation = new Conversation({
    newTask: () => `t${++count}`,
    onAnswer: () => caller.beginAnswer(),
    wait: async (ms) => {
      waited.push(ms);
    },
  });
  const endpoint: FakeEndpoint = { fake };
  const target: TaskTarget = {
    endpoint,
    key: async () => undefined,
    maxToolCalls,
    system: "test",
    tools: (task) =>
      toolSpecsOf(
        createToolset(
          { store: () => store, origin: () => aiTask(task), problems: () => new ProblemSet() },
          caller,
        ),
      ),
  };
  const markers = () => Object.values(store.getState().timelines.main?.markers ?? {});
  return { store, conversation, target, endpoint, markers, waited };
}

const addMarker = (time: string) => ({
  name: "aq_edit",
  args: { operations: [{ op: "marker.add", timeline: "main", time }] },
});

describe("a message that asks for a plan first", () => {
  it("goes to the model with the line that says so, is kept with it, and its task writes nothing", async () => {
    const heard: unknown[][] = [];
    const store = ProjectStore.create(createProject({ name: "方案" }));
    const caller = new CallerState();
    const conversation = new Conversation({
      newTask: (() => {
        let count = 0;
        return () => `t${++count}`;
      })(),
      onAnswer: () => caller.beginAnswer(),
    });
    const entries = () => conversation.getSnapshot().entries;
    // As the chat does: by the message the task started with.
    const plan = (task: string) =>
      entries().some((entry) => entry.role === "user" && entry.task === task && entry.plan);
    const target: TaskTarget = {
      endpoint: {
        fake: [
          { calls: [addMarker("1")] },
          {
            calls: [
              {
                name: "aq_propose",
                args: {
                  kind: "plan",
                  title: "片头",
                  steps: [{ text: "淡入", from: "0", to: "4" }],
                },
              },
            ],
          },
          { calls: [addMarker("2")] },
          { text: "做好了" },
        ],
        heard: (messages) => heard.push([...messages]),
      },
      key: async () => undefined,
      maxToolCalls: 50,
      system: "test",
      tools: (task) =>
        toolSpecsOf(
          createToolset(
            {
              store: () => store,
              origin: () => aiTask(task),
              problems: () => new ProblemSet(),
              planFirst: () => plan(task),
            },
            caller,
          ),
        ),
    };
    await conversation.send("做个片头", target, [], undefined, { plan: true });
    expect(JSON.stringify(heard[0]?.at(-1))).toContain(
      JSON.stringify(PLAN_FIRST_LINE).slice(1, -1),
    );
    const [user, , blocked] = entries();
    expect(user).toMatchObject({ role: "user", text: "做个片头", plan: true });
    expect(blocked).toMatchObject({ role: "tool", name: "aq_edit", ok: false });
    expect(store.getState().timelines.main?.markers ?? {}).toEqual({});
    expect(entries().at(-1)).toMatchObject({ role: "tool", name: "aq_propose", ok: true });
    // Read back as it was kept.
    expect(readEntry(JSON.parse(JSON.stringify(user)))).toEqual(user);
    const accepted = { ...(user as object), plan: undefined, fromPlan: "call-1" };
    expect(readEntry(JSON.parse(JSON.stringify(accepted)))).toMatchObject({ fromPlan: "call-1" });
    expect(readEntry(JSON.parse(JSON.stringify(accepted)))).not.toHaveProperty("plan");
    // A message edited and sent again says which one it rewrites, as kept.
    const edited = { ...(user as object), rewrites: "task-1" };
    expect(readEntry(JSON.parse(JSON.stringify(edited)))).toMatchObject({ rewrites: "task-1" });
    expect(readEntry({ ...(user as object), rewrites: 3 })).not.toHaveProperty("rewrites");
    expect(promptOf({ text: "做个片头" })).toBe("做个片头");
    // The plan accepted: that turn's model reads the earlier message without the line, and writes.
    await conversation.send("按这个做：片头", target, [], undefined, { fromPlan: "call-1" });
    const line = JSON.stringify(PLAN_FIRST_LINE).slice(1, -1);
    expect(JSON.stringify(heard.at(-1))).toContain("做个片头");
    expect(JSON.stringify(heard.at(-1))).not.toContain(line);
    expect(Object.keys(store.getState().timelines.main?.markers ?? {})).toHaveLength(1);
  });
});

describe("a conversation", () => {
  it("changes the project with a task that can be taken back as a whole", async () => {
    const { store, conversation, target, markers } = setup([
      { calls: [{ name: "aq_project_status", args: {} }] },
      { calls: [addMarker("1"), addMarker("2")] },
      {
        calls: [
          {
            name: "aq_edit",
            args: { operations: [{ op: "project.rename", name: "AI 起的名字" }] },
          },
        ],
      },
      { text: "加了两个标记，也改了名字。" },
    ]);
    const outcome = await conversation.send("加两个标记", target);
    expect(outcome).toEqual({ task: "t1", end: "done" });
    expect(markers()).toHaveLength(2);
    expect(store.getState().manifest.name).toBe("AI 起的名字");
    const { entries, running } = conversation.getSnapshot();
    expect(running).toBeUndefined();
    expect(entries.map((entry) => entry.role)).toEqual([
      "user",
      "assistant",
      "tool",
      "assistant",
      "tool",
      "tool",
      "assistant",
      "tool",
      "assistant",
    ]);
    expect(conversation.resultsOf("t1").size).toBe(4);

    expect(store.undoOrigin(aiTask("t1")).ok).toBe(true);
    expect(markers()).toHaveLength(0);
    expect(store.getState().manifest.name).toBe("对话");
  });

  it("stops a task that calls more tools than it may", async () => {
    const forever = () => ({ calls: [addMarker("1")] });
    const { conversation, target, markers, endpoint } = setup(
      Array.from({ length: 20 }, () => forever),
      3,
    );
    const outcome = await conversation.send("一直加", target);
    expect(outcome?.end).toBe("limit");
    expect(markers()).toHaveLength(3);
    expect(endpoint.requests).toBe(3);
  });

  it("counts the calls of one answer against the limit too", async () => {
    const { conversation, target, markers } = setup(
      [{ calls: [addMarker("1"), addMarker("2"), addMarker("3"), addMarker("4")] }, { text: "x" }],
      2,
    );
    const outcome = await conversation.send("加四个", target);
    expect(outcome?.end).toBe("limit");
    expect(markers()).toHaveLength(2);
    const results = [...conversation.resultsOf("t1").values()];
    expect(results.map((result) => result.ok)).toEqual([true, true, false, false]);
    expect(results[2]?.text).toMatch(/^error limit: this task has called tools 2 times/);
  });

  it("runs one task at a time, and stops when asked", async () => {
    const { conversation, target } = setup([{ text: "慢慢说。".repeat(300) }]);
    (target.endpoint as FakeEndpoint).charactersPerSecond = 200;
    const sending = conversation.send("说点什么", target);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(conversation.running).toBe(true);
    expect(await conversation.send("再说", target)).toBeUndefined();
    conversation.stop();
    expect((await sending)?.end).toBe("stopped");
    expect(conversation.running).toBe(false);
  });

  it("tells a failure of the service by its kind", async () => {
    const { conversation, target } = setup(
      Array.from({ length: 6 }, () => ({ error: "TypeError: Failed to fetch" })),
    );
    const outcome = await conversation.send("你好", target);
    expect(outcome?.end).toBe("failed");
    expect(outcome?.failure?.kind).toBe("network");
  });

  it("tries a busy service again by itself, waiting longer each time", async () => {
    const { conversation, target, endpoint, waited } = setup([
      { error: "429 rate_limit_error: too many requests" },
      { error: "529 overloaded_error: Overloaded" },
      { text: "好了。" },
    ]);
    const outcome = await conversation.send("你好", target);
    expect(outcome).toEqual({ task: "t1", end: "done" });
    expect(waited).toEqual([2000, 4000]);
    expect(endpoint.requests).toBe(3);
    // The failures that passed are not kept: the task reads as if it went through at once.
    const roles = conversation.getSnapshot().entries.map((entry) => entry.role);
    expect(roles).toEqual(["user", "assistant"]);
  });

  it("asks again for an answer that broke off on its way", async () => {
    const { conversation, target, waited } = setup([
      { error: "network error" },
      { error: "Anthropic stream ended before message_stop" },
      { text: "好了。" },
    ]);
    expect(await conversation.send("你好", target)).toEqual({ task: "t1", end: "done" });
    expect(waited).toEqual([2000, 4000]);
  });

  it("tries again after an answer that broke off in the middle of a call", async () => {
    const cut = { calls: [addMarker("1")], error: "401 cut" };
    const { conversation, target, markers } = setup([
      cut,
      { calls: [addMarker("1")] },
      { text: "好。" },
    ]);
    expect((await conversation.send("加一个标记", target))?.end).toBe("failed");
    expect(markers()).toHaveLength(0);
    expect(await conversation.retry(target)).toEqual({ task: "t1", end: "done" });
    expect(markers()).toHaveLength(1);
  });

  it("gives up after a minute of tries again, and keeps the last failure", async () => {
    const busy = { error: "503 service unavailable" };
    const { conversation, target, endpoint, waited } = setup(Array.from({ length: 7 }, () => busy));
    const outcome = await conversation.send("你好", target);
    expect(outcome?.end).toBe("failed");
    expect(outcome?.failure?.kind).toBe("server");
    expect(waited).toEqual([2000, 4000, 8000, 16_000, 30_000]);
    expect(endpoint.requests).toBe(6);
    const answers = conversation
      .getSnapshot()
      .entries.filter((entry) => entry.role === "assistant");
    expect(answers).toHaveLength(1);
    expect(conversation.failedTask()).toBe("t1");
  });

  it("goes on by itself after the connection dropped", async () => {
    const { conversation, target, waited } = setup([
      { error: "TypeError: Failed to fetch" },
      { error: "terminated" },
      { text: "好了。" },
    ]);
    expect(await conversation.send("你好", target)).toEqual({ task: "t1", end: "done" });
    expect(waited).toEqual([2000, 4000]);
  });

  it("waits as long as the service asks", async () => {
    const { conversation, target, waited } = setup([
      { error: "429 Too Many Requests, retry-after: 7" },
      { text: "好。" },
    ]);
    await conversation.send("你好", target);
    expect(waited).toEqual([7000]);
  });

  it("does not try a wrong key or an account out of credit again", async () => {
    const { conversation, target, waited } = setup([
      { error: "401 authentication_error: invalid x-api-key" },
    ]);
    expect((await conversation.send("你好", target))?.failure?.kind).toBe("key");
    const second = setup([{ error: "429 insufficient_quota: You exceeded your current quota" }]);
    expect((await second.conversation.send("你好", second.target))?.end).toBe("failed");
    expect([...waited, ...second.waited]).toEqual([]);
  });

  it("tries a failed task again as the same task, from where it was", async () => {
    const { store, conversation, target, markers } = setup([
      { calls: [addMarker("1")] },
      { error: "401 invalid x-api-key" },
      { text: "接着做完了。" },
    ]);
    expect((await conversation.send("加一个标记", target))?.end).toBe("failed");
    expect(markers()).toHaveLength(1);
    const outcome = await conversation.retry(target);
    expect(outcome).toEqual({ task: "t1", end: "done" });
    expect(conversation.tasks).toEqual(["t1"]);
    expect(conversation.failedTask()).toBeUndefined();
    // Still one task: all of it goes back at once.
    expect(store.undoOrigin(aiTask("t1")).ok).toBe(true);
    expect(markers()).toHaveLength(0);
    expect(await conversation.retry(target)).toBeUndefined();
  });

  it("keeps how many tokens each answer took, without a price for a model pi does not list", async () => {
    const { conversation, target } = setup([{ text: "说了一句。" }]);
    await conversation.send("说一句", target);
    const answer = conversation.getSnapshot().entries.find((entry) => entry.role === "assistant");
    expect(answer?.role === "assistant" && answer.usage?.output).toBeGreaterThan(0);
    expect(answer?.role === "assistant" && answer.usage?.cost).toBeUndefined();
    expect(answer?.role === "assistant" && answer.endedAt).toBeGreaterThanOrEqual(answer?.at ?? 0);
  });

  it("streams the words of an answer outside the snapshot", async () => {
    const { conversation, target } = setup([{ text: "一个字一个字地说。".repeat(20) }]);
    (target.endpoint as FakeEndpoint).charactersPerSecond = 2000;
    let snapshots = 0;
    let pieces = 0;
    conversation.subscribe(() => (snapshots += 1));
    conversation.live.subscribe(() => (pieces += 1));
    await conversation.send("说话", target);
    expect(pieces).toBeGreaterThan(20);
    expect(snapshots).toBeLessThan(6);
  });
});

describe("messages of other conversations", () => {
  /** An inbox as the chat keeps one: what is put in goes to the task that runs. */
  function inboxOf() {
    let waiting: Mail[] = [];
    const listeners = new Set<() => void>();
    const inbox: Inbox & { put(text: string): void; waiting: () => readonly Mail[] } = {
      take: () => {
        const taken = waiting;
        waiting = [];
        return taken;
      },
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      putBack: (mails) => {
        waiting = [...mails, ...waiting];
      },
      put: (text) => {
        waiting = [
          ...waiting,
          { id: text, from: { id: "c2", name: "配乐", kind: "chat" }, text, at: Date.now() },
        ];
        for (const listener of listeners) listener();
      },
      waiting: () => waiting,
    };
    return inbox;
  }

  it("a task that runs reads one after its next call, marked as not the user's, and goes on with it", async () => {
    const heard: unknown[][] = [];
    const inbox = inboxOf();
    const { conversation, target } = setup([
      () => {
        inbox.put("配乐换成钢琴版了");
        return { calls: [addMarker("1")] };
      },
      { text: "知道了" },
    ]);
    const outcome = await conversation.send("加个标记", {
      ...target,
      inbox,
      endpoint: { ...(target.endpoint as FakeEndpoint), heard: (m) => heard.push([...m]) },
    });
    expect(outcome?.end).toBe("done");
    const entries = conversation.getSnapshot().entries;
    expect(entries.map((entry) => entry.role)).toEqual([
      "user",
      "assistant",
      "tool",
      "message",
      "assistant",
    ]);
    expect(entries[3]).toMatchObject({
      role: "message",
      from: { name: "配乐" },
      text: "配乐换成钢琴版了",
    });
    // The second request has it, after the result of the call, marked as another's words.
    const second = JSON.stringify(heard[1]);
    expect(second).toContain('Message from the conversation \\"配乐\\"');
    expect(second).toContain("It is not the user");
    // Read back, it goes the same way.
    expect(readEntry(JSON.parse(JSON.stringify(entries[3])))).toEqual(entries[3]);
  });

  it("one that comes as the task ends is not lost: it waits again", async () => {
    const inbox = inboxOf();
    const { conversation, target } = setup([
      {
        calls: [
          {
            name: "aq_propose",
            args: {
              kind: "question",
              question: "哪个？",
              options: [{ label: "甲" }, { label: "乙" }],
            },
          },
        ],
      },
    ]);
    let put = false;
    const outcome = await conversation.send("问我", {
      ...target,
      inbox,
      tools: (task, signal) => {
        const specs = target.tools(task, signal);
        return specs.map((spec) =>
          spec.name === "aq_propose"
            ? {
                ...spec,
                run: async (args: Record<string, unknown>) => {
                  const out = await spec.run(args);
                  if (!put) {
                    put = true;
                    inbox.put("迟到的");
                  }
                  return out;
                },
              }
            : spec,
        );
      },
    });
    // It asked people: the turn ends with its tools.
    expect(outcome?.end).toBe("tools");
    expect(conversation.getSnapshot().entries.some((entry) => entry.role === "message")).toBe(
      false,
    );
    expect(inbox.waiting().map((mail) => mail.text)).toEqual(["迟到的"]);
  });

  it("a turn started by one goes to the model marked as another's, and is kept so", async () => {
    const heard: unknown[][] = [];
    const { conversation, target } = setup([{ text: "好" }]);
    await conversation.send(
      "你那边的配乐还换吗",
      {
        ...target,
        endpoint: { ...(target.endpoint as FakeEndpoint), heard: (m) => heard.push([...m]) },
      },
      [],
      undefined,
      { from: { id: "c2", name: "配乐", kind: "chat" } },
    );
    const [user] = conversation.getSnapshot().entries;
    expect(user).toMatchObject({ role: "user", from: { id: "c2", name: "配乐", kind: "chat" } });
    expect(JSON.stringify(heard[0])).toContain("It is not the user");
    expect(promptOf(user as never)).toContain('[Message from the conversation "配乐"');
    expect(readEntry(JSON.parse(JSON.stringify(user)))).toEqual(user);
  });
});

describe("what the editor says with a message", () => {
  const SINCE =
    "[From the editor, not the user's words: what changed in the project since your last turn]\n- the user changed clip_a: start 1→2";

  it("goes after the words, is kept with them, and reads the same in every request after", async () => {
    const heard: string[] = [];
    const made = setup([{ text: "好" }, { text: "好" }]);
    const { conversation } = made;
    const endpoint: FakeEndpoint = {
      ...made.endpoint,
      heard: (messages) => {
        const first = (messages as { role?: string; content?: unknown }[]).find(
          ({ role }) => role === "user",
        );
        heard.push(JSON.stringify(first?.content));
      },
    };
    const target: TaskTarget = { ...made.target, endpoint };
    await conversation.send("把它放大", target, [], undefined, { since: SINCE });
    const entry = conversation.getSnapshot().entries[0];
    expect(entry).toMatchObject({ role: "user", text: "把它放大", since: SINCE });
    if (entry?.role !== "user") throw new Error("no message");
    expect(promptOf(entry)).toBe(`把它放大\n\n${SINCE}`);
    // Read back from where it is kept, it is the same message to the byte.
    const back = readEntry(JSON.parse(JSON.stringify(entry)));
    expect(back).toEqual(entry);
    await conversation.send("再来", target);
    expect(heard).toHaveLength(2);
    expect(heard[0]).toContain("start 1→2");
    expect(heard[1]).toBe(heard[0]);
  });

  it("is left out of a message without it, and what is no text is not read", () => {
    const entry = { role: "user", id: "e1", task: "t1", at: 1, text: "你好" };
    expect(promptOf(readEntry(entry) as never)).toBe("你好");
    expect(readEntry({ ...entry, since: 5 })).not.toHaveProperty("since");
  });
});

describe("a tool that waits for people to let go", () => {
  it("says of what while it does, and no longer", async () => {
    const seen: unknown[] = [];
    const { conversation, target } = setup([{ calls: [addMarker("1")] }, { text: "好" }]);
    const waits = { id: "clip_a", timeline: "main" };
    conversation.subscribe(() => {
      const tool = conversation.getSnapshot().running?.tool;
      if (tool) seen.push(tool.waits);
    });
    await conversation.send("加标记", {
      ...target,
      tools: (task) =>
        target.tools(task).map((spec) => ({
          ...spec,
          run: async (...args: Parameters<typeof spec.run>) => {
            conversation.setWaits(waits);
            conversation.setWaits(waits);
            conversation.setWaits(undefined);
            return spec.run(...args);
          },
        })),
    });
    expect(seen.filter((each) => each !== undefined)).toEqual([waits]);
    expect(seen.at(-1)).toBeUndefined();
    conversation.setWaits(waits);
    expect(conversation.getSnapshot().running).toBeUndefined();
  });
});
