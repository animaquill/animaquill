import {
  AI_CLOSE,
  AI_PAGE_PROTOCOL,
  AI_RELAY_PROTOCOL,
  type FromAiRelay,
  type ToAiPage,
} from "@animaquill/tools/ai-page";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { AiRelay, EDITOR_RESTARTING } from "./relay.ts";
import type { TaskView } from "./workrooms.ts";

/**
 * The relay of cloud AI as both ends see it (relay.ts): calls of tasks go to the page of their
 * workroom and back, wait for a page, are answered when it goes, once when they come again, and
 * end with their task and workroom. Links in memory, a clock of vitest's.
 */

const quiet = { info() {}, warn() {}, error() {} };

class Link<T> {
  readonly sent: T[] = [];
  closed: { code: number; reason: string } | undefined;
  send(message: T) {
    this.sent.push(message);
  }
  close(code: number, reason: string) {
    this.closed = { code, reason };
  }
  take(): T[] {
    return this.sent.splice(0);
  }
}

const ROOM = { workroom: "room-1", projectId: "project-1" };
const task = (id: string): TaskView => ({
  id,
  workroom: ROOM.workroom,
  project: ROOM.projectId,
  kind: "probe",
  tool: "probe",
  state: "running",
  reason: null,
  memoryMb: 256,
  turn: 0,
  createdAt: "",
  startedAt: null,
  endedAt: null,
});
const HELLO: { t: "hello"; protocol: number; toolset: string; list: string } = {
  t: "hello",
  protocol: 1,
  toolset: "t1",
  list: "l1",
};
const ok = (text: string) => ({ text, isError: false });

describe("the relay of cloud AI", () => {
  let relay: AiRelay;
  beforeEach(() => {
    vi.useFakeTimers();
    relay = new AiRelay({ log: quiet, now: () => Date.now() });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const page = () => {
    const link = new Link<ToAiPage>();
    const end = relay.pageConnected(ROOM, link, [task("task-a"), task("task-b")]);
    end.receive({
      t: "hello",
      protocol: AI_PAGE_PROTOCOL,
      editor: "test",
      toolset: "t1",
      list: "l1",
    });
    return { link, end };
  };
  const tool = (id = "task-a", hello = HELLO) => {
    const link = new Link<FromAiRelay>();
    const end = relay.toolConnected({ task: id, workroom: ROOM.workroom }, link, {
      id: ROOM.projectId,
      name: "片子",
    });
    end.receive(hello);
    return { link, end };
  };
  const calls = (link: Link<ToAiPage>) =>
    link
      .take()
      .filter((message): message is Extract<ToAiPage, { t: "call" }> => message.t === "call");

  test("a call of a task goes to the page of its workroom, as the task's, and its result back", () => {
    const p = page();
    expect(p.link.take()).toEqual([
      expect.objectContaining({ t: "welcome", workroom: "room-1", project: "project-1" }),
    ]);
    const a = tool("task-a");
    expect(a.link.take()).toEqual([
      {
        t: "welcome",
        protocol: AI_RELAY_PROTOCOL,
        task: "task-a",
        project: { id: "project-1", name: "片子" },
      },
    ]);
    const b = tool("task-b");
    b.link.take();
    a.end.receive({ t: "call", call: "s1-1", answer: "1", tool: "aq_project_status", args: {} });
    b.end.receive({ t: "call", call: "s1-1", answer: "1", tool: "aq_timeline_read", args: {} });
    const sent = calls(p.link);
    expect(sent.map(({ call, task: of, tool: name }) => ({ call, of, name }))).toEqual([
      { call: "task-a.s1-1", of: "task-a", name: "aq_project_status" },
      { call: "task-b.s1-1", of: "task-b", name: "aq_timeline_read" },
    ]);
    p.end.receive({ t: "result", call: "task-b.s1-1", result: ok("b's") });
    p.end.receive({ t: "result", call: "task-a.s1-1", result: ok("a's") });
    expect(a.link.take()).toEqual([{ t: "answer", call: "s1-1", result: ok("a's") }]);
    expect(b.link.take()).toEqual([{ t: "answer", call: "s1-1", result: ok("b's") }]);
    // A result for a call it does not have, or another task's, goes nowhere.
    p.end.receive({ t: "result", call: "task-a.nothing", result: ok("?") });
    expect(a.link.take()).toEqual([]);
  });

  test("waits a minute for a page, which gets it as it says hello; then says the editor restarts", () => {
    const a = tool();
    a.end.receive({ t: "call", call: "c1", answer: "1", tool: "aq_project_status", args: {} });
    expect(a.link.take().map((message) => message.t)).toEqual(["welcome", "progress"]);
    const p = page();
    expect(calls(p.link)).toHaveLength(1);
    p.end.closed();
    // What the page had is answered at once: whether it ran is not known here.
    expect(a.link.take()).toEqual([
      { t: "answer", call: "c1", result: { text: EDITOR_RESTARTING, isError: true } },
    ]);
    a.end.receive({ t: "call", call: "c2", answer: "2", tool: "aq_project_status", args: {} });
    a.link.take();
    vi.advanceTimersByTime(59_000);
    expect(a.link.take()).toEqual([]);
    vi.advanceTimersByTime(2_000);
    expect(a.link.take()).toEqual([
      { t: "answer", call: "c2", result: { text: EDITOR_RESTARTING, isError: true } },
    ]);
  });

  test("the same call again: waits for the same answer, or gets the one it got, or goes as one that comes again", () => {
    const p = page();
    p.link.take();
    const first = tool();
    first.end.receive({
      t: "call",
      call: "c1",
      answer: "1",
      tool: "aq_file_write",
      args: { n: 1 },
    });
    // The tool's connection went, and it sends it again on another.
    first.end.closed();
    const second = tool();
    second.link.take();
    second.end.receive({
      t: "call",
      call: "c1",
      answer: "1",
      tool: "aq_file_write",
      args: { n: 1 },
      again: true,
    });
    expect(calls(p.link)).toHaveLength(1);
    p.end.receive({ t: "result", call: "task-a.c1", result: ok("written") });
    expect(second.link.take()).toEqual([{ t: "answer", call: "c1", result: ok("written") }]);
    second.end.receive({
      t: "call",
      call: "c1",
      answer: "1",
      tool: "aq_file_write",
      args: { n: 1 },
      again: true,
    });
    expect(second.link.take()).toEqual([{ t: "answer", call: "c1", result: ok("written") }]);
    expect(calls(p.link)).toEqual([]);
    // One it knows nothing of goes to the page, saying it comes again.
    second.end.receive({
      t: "call",
      call: "c9",
      answer: "3",
      tool: "aq_file_write",
      args: {},
      again: true,
    });
    expect(calls(p.link)).toEqual([expect.objectContaining({ call: "task-a.c9", again: true })]);
  });

  test("a task has at most 8 calls at once, and 600 a minute", () => {
    page();
    const a = tool();
    a.link.take();
    for (let n = 0; n < 9; n += 1)
      a.end.receive({ t: "call", call: `c${n}`, answer: "1", tool: "aq_guide", args: {} });
    expect(a.link.take()).toEqual([
      {
        t: "answer",
        call: "c8",
        result: expect.objectContaining({
          isError: true,
          text: expect.stringMatching(/^error busy: /),
        }),
      },
    ]);
    // Another task of the workroom is not held up.
    const b = tool("task-b");
    b.link.take();
    b.end.receive({ t: "call", call: "c0", answer: "1", tool: "aq_guide", args: {} });
    expect(b.link.take()).toEqual([]);
  });

  test("tools of another version than the page's get nothing run", () => {
    const p = page();
    p.link.take();
    const a = tool("task-a", { ...HELLO, list: "l2" });
    a.link.take();
    a.end.receive({ t: "call", call: "c1", answer: "1", tool: "aq_guide", args: {} });
    expect(calls(p.link)).toEqual([]);
    expect(a.link.take()).toEqual([
      {
        t: "answer",
        call: "c1",
        result: expect.objectContaining({
          text: expect.stringMatching(/^error editor-outdated: /),
        }),
      },
    ]);
  });

  test("a task has at most 4 connections of its tool at once", () => {
    const four = [tool(), tool(), tool(), tool()];
    const fifth = tool();
    expect(fifth.link.closed?.code).toBe(AI_CLOSE.tooMany);
    expect(four.every((each) => each.link.closed === undefined)).toBe(true);
    four[0]!.end.closed();
    expect(tool().link.closed).toBeUndefined();
  });

  test("the answers kept to give again take 32 MB at most, the oldest going first", () => {
    const p = page();
    p.link.take();
    const a = tool();
    const big = "x".repeat(200 * 1024);
    for (let n = 0; n < 200; n += 1) {
      a.end.receive({ t: "call", call: `c${n}`, answer: "1", tool: "aq_file_read", args: {} });
      p.end.receive({ t: "result", call: `task-a.c${n}`, result: ok(big) });
    }
    expect(relay.keptBytes).toBeLessThanOrEqual(32 * 1024 * 1024);
    expect(relay.keptBytes).toBeGreaterThan(30 * 1024 * 1024);
    // The newest is there to give again; the first is not, and goes to the page again.
    p.link.take();
    a.link.take();
    a.end.receive({
      t: "call",
      call: "c199",
      answer: "1",
      tool: "aq_file_read",
      args: {},
      again: true,
    });
    expect(a.link.take()).toEqual([{ t: "answer", call: "c199", result: ok(big) }]);
    a.end.receive({
      t: "call",
      call: "c0",
      answer: "1",
      tool: "aq_file_read",
      args: {},
      again: true,
    });
    expect(calls(p.link)).toEqual([expect.objectContaining({ call: "task-a.c0" })]);
  });

  test("a call before hello closes the tool's connection", () => {
    const link = new Link<FromAiRelay>();
    const end = relay.toolConnected({ task: "task-a", workroom: ROOM.workroom }, link, {
      id: "p",
      name: "",
    });
    end.receive({ t: "call", call: "c1", answer: "1", tool: "aq_guide", args: {} });
    expect(link.closed?.code).toBe(AI_CLOSE.protocol);
  });

  test("a new page of the workroom takes the place of the one before", () => {
    const first = page();
    const a = tool();
    a.end.receive({ t: "call", call: "c1", answer: "1", tool: "aq_guide", args: {} });
    a.link.take();
    const second = page();
    expect(first.link.closed?.code).toBe(AI_CLOSE.replaced);
    expect(a.link.take()).toEqual([
      { t: "answer", call: "c1", result: { text: EDITOR_RESTARTING, isError: true } },
    ]);
    // The one before going does not take the new one away.
    first.end.closed();
    a.end.receive({ t: "call", call: "c2", answer: "2", tool: "aq_guide", args: {} });
    expect(calls(second.link)).toHaveLength(1);
  });

  test("the page hears of the tasks as they change", () => {
    const p = page();
    p.link.take();
    relay.tasksChanged(ROOM.workroom, [task("task-a"), task("task-b")]);
    expect(p.link.take()).toEqual([]);
    relay.tasksChanged(ROOM.workroom, [task("task-a")]);
    expect(p.link.take()).toEqual([
      { t: "tasks", tasks: [{ task: "task-a", tool: "probe", turn: 0, project: "project-1" }] },
    ]);
  });

  test("a task that ended, and a workroom that closed, answer what waits and close", () => {
    const p = page();
    p.link.take();
    const a = tool("task-a");
    const b = tool("task-b");
    a.link.take();
    b.link.take();
    a.end.receive({ t: "call", call: "c1", answer: "1", tool: "aq_guide", args: {} });
    relay.taskGone("task-a");
    expect(a.link.take()).toEqual([
      {
        t: "answer",
        call: "c1",
        result: expect.objectContaining({ text: expect.stringMatching(/^error task-ended: /) }),
      },
    ]);
    expect(a.link.closed?.code).toBe(AI_CLOSE.ended);
    expect(p.link.take()).toEqual([
      expect.objectContaining({ t: "call", call: "task-a.c1" }),
      { t: "cancel", call: "task-a.c1" },
    ]);
    b.end.receive({ t: "call", call: "c1", answer: "1", tool: "aq_guide", args: {} });
    relay.workroomGone(ROOM.workroom);
    expect(b.link.take()).toEqual([
      {
        t: "answer",
        call: "c1",
        result: expect.objectContaining({
          text: expect.stringMatching(/^error workroom-closed: /),
        }),
      },
    ]);
    expect(b.link.closed?.code).toBe(AI_CLOSE.ended);
    expect(p.link.closed?.code).toBe(AI_CLOSE.ended);
    expect(relay.size).toEqual({ pages: 0, tools: 0, calls: 0 });
  });
});
