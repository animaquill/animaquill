import {
  USER,
  aiTask,
  type CommandCall,
  type ObjectRef,
  type ProjectStore,
} from "@animaquill/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApproveRequest } from "./approve.ts";
import { HANDS_MS, touched } from "./hands.ts";
import { testHost, toolsOn, type TestHost } from "./test-support.ts";
import type { ToolResult } from "./types.ts";

/** What people hold in the editor is theirs until they let go: AI waits for it, and only for it. */

const clip = (id: string): ObjectRef => ({ kind: "clip", id, timeline: "main" });
const TITLE = clip("clip_title");
const LOGO = clip("clip_logo");

const move = (id: string, y: number) => ({
  operations: [
    {
      op: "property.edit",
      timeline: "main",
      edits: [{ owner: { clip: id }, path: "transform.y", op: "set", value: y }],
    },
  ],
});
const yOf = (store: ProjectStore, id: string) =>
  store.getState().timelines.main?.clips[id]?.properties?.["transform.y"];
const userMoves = (store: ProjectStore, id: string, value: number) => {
  const [operation] = move(id, value).operations;
  const { op, ...params } = operation as { op: string };
  const done = store.execute({ type: op, params } as unknown as CommandCall, { origin: USER });
  expect(done.ok, JSON.stringify(done)).toBe(true);
};

/** An editor whose people hold what the test says, and what a tool told it of waiting. */
async function editor(host: TestHost = testHost()) {
  const store = host.store() as ProjectStore;
  let holding: readonly ObjectRef[] = [];
  let looked = 0;
  const waiting: (readonly ObjectRef[] | undefined)[] = [];
  const tools = toolsOn(
    Object.assign(host, {
      held: () => {
        looked += 1;
        return holding;
      },
      waiting: (objects: readonly ObjectRef[] | undefined) => void waiting.push(objects),
    }),
  );
  await tools.call("aq_timeline_read", { timeline: "main" });
  await tools.call("aq_object_read", { timeline: "main", ids: ["clip_title", "clip_logo"] });
  return {
    ...tools,
    host,
    store,
    waiting,
    looked: () => looked,
    hold: (...objects: ObjectRef[]) => (holding = objects),
  };
}

/** Whether a call answered yet, and its answer once it did. */
function follow(call: Promise<ToolResult>) {
  const at: { result?: ToolResult } = {};
  void call.then((result) => (at.result = result));
  return at;
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

describe("a change of what people hold", () => {
  it("waits until they let go, and then goes by what they made of it: they win, and AI reads again", async () => {
    const { call, caller, store, hold, waiting } = await editor();
    hold(TITLE);
    const change = follow(call("aq_edit", move("clip_title", -300)));
    await pass(3_000);
    expect(change.result).toBeUndefined();
    expect(yOf(store, "clip_title")).toBeUndefined();
    expect(waiting).toEqual([[TITLE]]);
    // The drag writes as the hand lets go.
    userMoves(store, "clip_title", -180);
    hold();
    await pass(100);
    expect(change.result?.text).toContain('error conflict: the user changed clip_title "标题"');
    expect(change.result?.data?.conflict).toEqual([
      {
        who: "user",
        kind: "clip",
        id: "clip_title",
        timeline: "main",
        name: "标题",
        fields: ["properties.transform.y"],
      },
    ]);
    expect(change.result?.text).toContain("properties.transform.y none→-180");
    expect(yOf(store, "clip_title")).toBe(-180);
    expect(waiting).toEqual([[TITLE], undefined]);
    // It reads again and goes on from what they chose.
    caller.beginAnswer();
    await call("aq_object_read", { timeline: "main", ids: ["clip_title"] });
    const again = await call("aq_edit", move("clip_title", -200));
    expect(again.isError, again.text).toBe(false);
    expect(yOf(store, "clip_title")).toBe(-200);
  });

  it("is made once they let go without changing anything, as after Escape or once the window is left", async () => {
    const { call, store, hold } = await editor();
    hold(TITLE);
    const change = follow(call("aq_edit", move("clip_title", -300)));
    await pass(1_000);
    expect(change.result).toBeUndefined();
    hold();
    await pass(100);
    expect(change.result?.isError, change.result?.text).toBe(false);
    expect(yOf(store, "clip_title")).toBe(-300);
  });

  it("does not wait where people hold something else", async () => {
    const { call, store, hold, waiting } = await editor();
    hold(LOGO);
    const change = follow(call("aq_edit", move("clip_title", -300)));
    await pass(0);
    expect(change.result?.isError, change.result?.text).toBe(false);
    expect(yOf(store, "clip_title")).toBe(-300);
    expect(waiting).toEqual([]);
  });

  it("gives up after ten seconds with busy, which names what they hold, and writes nothing", async () => {
    const { call, caller, store, hold, waiting } = await editor();
    hold(TITLE);
    const change = follow(call("aq_edit", move("clip_title", -300)));
    await pass(HANDS_MS - 200);
    expect(change.result).toBeUndefined();
    await pass(400);
    expect(change.result?.isError).toBe(true);
    expect(change.result?.text).toMatch(/^error busy: the user is changing clip_title "标题"/);
    expect(change.result?.text).toContain("Other objects can be changed meanwhile");
    expect(change.result?.data?.busy).toEqual([{ ...TITLE, name: "标题" }]);
    expect(yOf(store, "clip_title")).toBeUndefined();
    expect(waiting.at(-1)).toBeUndefined();
    // Something else goes on meanwhile.
    caller.beginAnswer();
    const other = follow(call("aq_edit", move("clip_logo", 0)));
    await pass(0);
    expect(other.result?.isError, other.result?.text).toBe(false);
  });

  it("stops waiting as the task stops", async () => {
    const host = testHost();
    let stopped = false;
    host.stopped = () => stopped;
    const { call, store, hold, waiting } = await editor(host);
    hold(TITLE);
    const change = follow(call("aq_edit", move("clip_title", -300)));
    await pass(1_000);
    stopped = true;
    await pass(100);
    expect(change.result?.text).toMatch(/^error stopped:/);
    expect(yOf(store, "clip_title")).toBeUndefined();
    expect(waiting.at(-1)).toBeUndefined();
  });

  it("ends as the project closes, and the change goes nowhere", async () => {
    const { call, host, store, hold } = await editor();
    hold(TITLE);
    const change = follow(call("aq_edit", move("clip_title", -300)));
    await pass(500);
    host.open(undefined);
    hold();
    await pass(100);
    expect(change.result?.isError).toBe(true);
    expect(yOf(store, "clip_title")).toBeUndefined();
  });

  it("waits for each it touches in turn, ten seconds in all", async () => {
    const { call, hold, waiting } = await editor();
    hold(TITLE);
    const both = {
      operations: [...move("clip_title", -300).operations, ...move("clip_logo", 0).operations],
    };
    const change = follow(call("aq_edit", both));
    await pass(6_000);
    hold(LOGO);
    await pass(3_000);
    expect(waiting).toEqual([[TITLE], [LOGO]]);
    expect(change.result).toBeUndefined();
    await pass(1_200);
    expect(change.result?.data?.busy).toEqual([{ ...LOGO, name: "logo.svg" }]);
  });

  it("does not hold back a dry run, a read, or a batch that fails anyway", async () => {
    const { call, hold } = await editor();
    hold(TITLE);
    const dry = follow(call("aq_edit", { ...move("clip_title", -300), dry_run: true }));
    const read = follow(call("aq_timeline_read", { timeline: "main" }));
    await pass(0);
    expect(dry.result?.isError).toBe(false);
    expect(read.result?.isError).toBe(false);
    const wrong = follow(call("aq_edit", move("clip_nobody", 1)));
    await pass(0);
    expect(wrong.result?.isError).toBe(true);
    expect(wrong.result?.text).not.toContain("busy");
  });

  it("also waits once people allowed it, and for those of a task they allowed all of", async () => {
    const host = testHost();
    const asked: ((answer: "once" | "task") => void)[] = [];
    host.approve = (_request: ApproveRequest) => new Promise((answer) => void asked.push(answer));
    const { call, store, hold } = await editor(host);
    const change = follow(call("aq_edit", move("clip_title", -300)));
    await pass(50);
    expect(asked).toHaveLength(1);
    hold(TITLE);
    asked[0]?.("task");
    await pass(1_000);
    expect(change.result).toBeUndefined();
    hold();
    await pass(100);
    expect(change.result?.isError, change.result?.text).toBe(false);
    hold(TITLE);
    const next = follow(call("aq_edit", move("clip_title", -310)));
    await pass(1_000);
    expect(next.result).toBeUndefined();
    hold();
    await pass(100);
    expect(yOf(store, "clip_title")).toBe(-310);
  });

  it("costs one look where nothing is held", async () => {
    const { call, looked, waiting } = await editor();
    const before = looked();
    const change = follow(call("aq_edit", move("clip_title", -300)));
    await pass(0);
    expect(change.result?.isError).toBe(false);
    expect(looked() - before).toBe(1);
    expect(waiting).toEqual([]);
  });

  it("waits with a file that is typed in, and not with another", async () => {
    const { call, store, hold } = await editor();
    store.execute(
      { type: "file.write", params: { path: "code/a.js", text: "let a = 1;\n" } } as never,
      { origin: aiTask("t1") },
    );
    await call("aq_file_read", { path: "code/a.js" });
    hold({ kind: "file", id: "code/a.js" });
    const edit = { path: "code/a.js", edits: [{ old_text: "a = 1", new_text: "a = 2" }] };
    const change = follow(call("aq_file_edit", edit));
    const other = follow(call("aq_file_write", { path: "code/b.js", text: "let b;\n" }));
    // Checking the first script loads its parser, which takes real time: the clock of the test alone does not wait for it.
    await vi.waitFor(() => expect(other.result?.isError, other.result?.text).toBe(false));
    await pass(500);
    expect(change.result).toBeUndefined();
    hold();
    await pass(100);
    expect(change.result?.isError, change.result?.text).toBe(false);
  });
});

describe("what a change touches", () => {
  const paths = (...found: string[]) => found.map((path) => path.split("/"));
  it("is an object at, in or above what it writes; a timeline only as itself", () => {
    const main: ObjectRef = { kind: "timeline", id: "main" };
    expect(touched([TITLE], paths("timelines/main/clips/clip_title/start"))).toEqual([TITLE]);
    expect(touched([TITLE], paths("timelines/main/clips/clip_logo/start"))).toEqual([]);
    expect(touched([TITLE], paths("timelines/main"))).toEqual([TITLE]);
    expect(touched([main], paths("timelines/main/clips/clip_title/start"))).toEqual([]);
    expect(touched([main], paths("timelines/main/name"))).toEqual([main]);
  });
});
