import { ProjectStore, USER, aiTask, type CommandCall, type Origin } from "@animaquill/core";
import { createProject } from "@animaquill/schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AiPresence,
  PLACE_MS,
  SHOWN_MS,
  TOOL_REST_MS,
  changeKey,
  clipMarksOn,
  toolWorker,
} from "./ai-presence.ts";

/**
 * Where AI is in the project, over the time of a turn: what it looks at and changes stays through
 * its thinking, shows long enough to be seen, goes at once when people stop it, and what it changed
 * stays until people touch it, it goes back or a later turn changes something.
 */

const TURN = aiTask("one");
const LATER = aiTask("two");
const COUNT = 6;

const run = (store: ProjectStore, origin: Origin, ...calls: CommandCall[]) => {
  const result = store.executeBatch(calls, { origin });
  if (!result.ok) throw new Error(`${result.error.code} ${JSON.stringify(result.error.params)}`);
};

const set = (clip: string, path: string, value: unknown): CommandCall => ({
  type: "property.edit",
  params: { timeline: "main", edits: [{ owner: { clip }, path, op: "set", value }] },
});

const editOf = (clip: string, path = "opacity") => ({
  operations: [
    {
      op: "property.edit",
      timeline: "main",
      edits: [{ owner: { clip }, path, op: "set", value: 1 }],
    },
  ],
});

/** Clips c0, c1… of a second each on one track. */
function setup(count = COUNT) {
  const store = ProjectStore.create(createProject({ name: "在哪里" }));
  run(
    store,
    "setup",
    { type: "track.add", params: { timeline: "main", id: "v", kind: "video" } },
    ...Array.from({ length: count }, (_, index) => ({
      type: "clip.add",
      params: {
        timeline: "main",
        track: "v",
        id: `c${index}`,
        start: String(index),
        duration: "1",
        source: { kind: "color", color: "#112233" },
      },
    })),
  );
  const titles = new Map([
    ["a", "剪开场"],
    ["b", "配字幕"],
  ]);
  const presence = new AiPresence({
    view: () => ({ timeline: "main", seconds: 0 }),
    labelOf: (worker, alone) =>
      worker.startsWith("mcp:") ? "Claude Code" : alone ? "AI" : (titles.get(worker) ?? "?"),
  });
  presence.follow(store);
  /** What each clip shows: `looking`, `changing`, `changed`, with who. */
  const shown = () =>
    Object.fromEntries(
      [...clipMarksOn(presence.getSnapshot().marks, "main")].map(([id, mark]) => [
        id,
        `${mark.doing ?? "changed"} ${mark.label}`,
      ]),
    );
  return { store, presence, shown };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("where AI is in the project", () => {
  it("stays where it looked while it thinks, until the next call about something", () => {
    const { presence, shown } = setup();
    presence.start("a", TURN);
    presence.call("a", TURN, "aq_object_read", { ids: ["c1"] });
    expect(shown()).toEqual({ c1: "looking AI" });
    vi.advanceTimersByTime(60_000);
    // About nothing in particular.
    presence.call("a", TURN, "aq_timeline_read", { timeline: "main" });
    expect(shown()).toEqual({ c1: "looking AI" });
    presence.call("a", TURN, "aq_object_read", { ids: ["c2"] });
    expect(shown()).toEqual({ c2: "looking AI" });
  });

  it("shows a step for long enough to be seen, however fast the next one comes", () => {
    const { presence, shown } = setup();
    presence.start("a", TURN);
    presence.call("a", TURN, "aq_object_read", { ids: ["c1"] });
    vi.advanceTimersByTime(5);
    presence.call("a", TURN, "aq_object_read", { ids: ["c2"] });
    expect(shown()).toEqual({ c1: "looking AI", c2: "looking AI" });
    vi.advanceTimersByTime(SHOWN_MS - 10);
    expect(Object.keys(shown())).toEqual(["c1", "c2"]);
    vi.advanceTimersByTime(10);
    expect(shown()).toEqual({ c2: "looking AI" });
  });

  it("goes from changing to changed when the turn ends, and says what it wrote once", () => {
    const { store, presence, shown } = setup();
    presence.start("a", TURN);
    presence.call("a", TURN, "aq_edit", editOf("c1"));
    // Nothing is written yet.
    expect(shown()).toEqual({ c1: "looking AI" });
    const { serial } = presence.getSnapshot().written;
    run(store, TURN, set("c1", "opacity", 0.5));
    expect(presence.getSnapshot().written).toEqual({ clips: new Set(["c1"]), serial: serial + 1 });
    expect(shown()).toEqual({ c1: "changing AI" });
    presence.end("a");
    expect(shown()).toEqual({ c1: "changing AI" });
    vi.advanceTimersByTime(SHOWN_MS);
    expect(shown()).toEqual({ c1: "changed AI" });
    expect(presence.getSnapshot().changes.get(changeKey("c1", "opacity"))?.origin).toBe(TURN);
  });

  it("only looks at what it wants to change while people are asked, or where it is refused", () => {
    const { store, presence, shown } = setup();
    presence.start("a", TURN);
    presence.call("a", TURN, "aq_edit", editOf("c1"));
    vi.advanceTimersByTime(60_000);
    expect(shown()).toEqual({ c1: "looking AI" });
    // People allow it.
    run(store, TURN, set("c1", "opacity", 0.5));
    expect(shown()).toEqual({ c1: "changing AI" });
    // It wants to go on there, which is no reason to flicker, but nothing comes of it.
    vi.advanceTimersByTime(30_000);
    presence.call("a", TURN, "aq_edit", editOf("c1"));
    expect(shown()).toEqual({ c1: "changing AI" });
    vi.advanceTimersByTime(SHOWN_MS);
    expect(shown()).toEqual({ c1: "looking AI" });
    // This time it is written, and stays.
    presence.call("a", TURN, "aq_edit", editOf("c1"));
    run(store, TURN, set("c1", "opacity", 0.6));
    vi.advanceTimersByTime(30_000);
    expect(shown()).toEqual({ c1: "changing AI" });
  });

  it("only looks at what an AI tool on this computer was refused to change", () => {
    const { presence, shown } = setup();
    const worker = toolWorker("s1");
    presence.call(worker, "ai:mcp-s1-x-1", "aq_edit", editOf("c1"));
    presence.rest(worker);
    vi.advanceTimersByTime(SHOWN_MS);
    expect(shown()).toEqual({ c1: "looking Claude Code" });
    vi.advanceTimersByTime(TOOL_REST_MS + SHOWN_MS);
    expect(shown()).toEqual({});
  });

  it("says where it wrote, also where the call did not say it", () => {
    const { store, presence, shown } = setup();
    presence.start("a", TURN);
    run(store, TURN, set("c4", "opacity", 0.5));
    expect(shown()).toEqual({ c4: "changing AI" });
    expect(presence.getSnapshot().places).toMatchObject([
      { worker: "a", timeline: "main", clips: new Set(["c4"]) },
    ]);
    presence.end("a");
    vi.advanceTimersByTime(PLACE_MS);
    expect(presence.getSnapshot().places).toEqual([]);
  });

  it("is gone at once where people stop it, and what it changed stays marked", () => {
    const { store, presence, shown } = setup();
    presence.start("a", TURN);
    presence.call("a", TURN, "aq_edit", editOf("c1"));
    run(store, TURN, set("c1", "opacity", 0.5));
    presence.call("a", TURN, "aq_object_read", { ids: ["c2"] });
    presence.end("a", true);
    expect(shown()).toEqual({ c1: "changed AI" });
    expect(presence.getSnapshot().places).toEqual([]);
  });

  it("gives two conversations at once their own names, and one of them AI again after", () => {
    const { store, presence, shown } = setup();
    presence.start("a", TURN);
    presence.start("b", LATER);
    run(store, TURN, set("c1", "opacity", 0.5));
    presence.call("b", LATER, "aq_object_read", { ids: ["c2"] });
    expect(shown()).toEqual({ c1: "changing 剪开场", c2: "looking 配字幕" });
    presence.end("b", true);
    expect(shown()).toEqual({ c1: "changing AI" });
  });

  it("follows an AI tool on this computer by its calls, and lets go of it after a while", () => {
    const { store, presence, shown } = setup();
    const worker = toolWorker("s1");
    const batch = "ai:mcp-s1-x-1";
    presence.call(worker, batch, "aq_edit", editOf("c1"));
    run(store, batch, set("c1", "opacity", 0.5));
    presence.rest(worker);
    vi.advanceTimersByTime(TOOL_REST_MS - 1);
    expect(shown()).toEqual({ c1: "changing Claude Code" });
    vi.advanceTimersByTime(1);
    expect(shown()).toEqual({ c1: "changed Claude Code" });
  });

  it("forgets what people change after it, one property at a time", () => {
    const { store, presence, shown } = setup();
    presence.start("a", TURN);
    run(
      store,
      TURN,
      set("c1", "opacity", 0.5),
      set("c1", "transform.x", 9),
      set("c2", "opacity", 0.5),
    );
    presence.end("a", true);
    run(store, USER, set("c1", "opacity", 0.7));
    expect(shown()).toEqual({ c2: "changed AI" });
    expect([...presence.getSnapshot().changes.keys()]).toEqual([
      changeKey("c1", "transform.x"),
      changeKey("c2", "opacity"),
    ]);
  });

  it("forgets what goes back, whole or in part, and knows it again after a redo", async () => {
    const { store, presence, shown } = setup();
    presence.start("a", TURN);
    run(store, TURN, set("c1", "opacity", 0.5), set("c2", "opacity", 0.5));
    presence.end("a", true);
    expect(store.undoOriginPart(TURN, { kind: "clip", id: "c1", timeline: "main" }).ok).toBe(true);
    await Promise.resolve();
    expect(shown()).toEqual({ c2: "changed AI" });
    expect(presence.getSnapshot().changes.has(changeKey("c1", "opacity"))).toBe(false);
    expect(store.undoOrigin(TURN).ok).toBe(true);
    await Promise.resolve();
    expect(shown()).toEqual({});
    expect(store.redoOrigin(TURN).ok).toBe(true);
    await Promise.resolve();
    expect(Object.keys(shown())).toContain("c2");
  });

  it("keeps what the last turn changed until a later one changes something", () => {
    const { store, presence, shown } = setup();
    presence.start("a", TURN);
    run(store, TURN, set("c1", "opacity", 0.5));
    presence.end("a", true);
    presence.start("a", LATER);
    presence.call("a", LATER, "aq_object_read", { ids: ["c2"] });
    expect(shown()).toEqual({ c1: "changed AI", c2: "looking AI" });
    // The picture is quiet about it from the next message on.
    expect(presence.getSnapshot().quiet).toBe(true);
    run(store, LATER, set("c3", "opacity", 0.5));
    expect(shown()).toEqual({ c2: "looking AI", c3: "changing AI" });
    expect(presence.getSnapshot().quiet).toBe(false);
    presence.end("a", true);
    presence.goOn();
    expect(presence.getSnapshot().quiet).toBe(true);
    expect(shown()).toEqual({ c3: "changed AI" });
  });

  it("keeps what one changed while another that ran along with it goes on", () => {
    const { store, presence, shown } = setup();
    presence.start("a", TURN);
    presence.start("b", LATER);
    run(store, TURN, set("c0", "opacity", 0.5));
    presence.end("a");
    vi.advanceTimersByTime(20_000);
    run(store, LATER, set("c1", "opacity", 0.5));
    expect(shown()).toEqual({ c0: "changed 剪开场", c1: "changing AI" });
    expect(presence.getSnapshot().changes.has(changeKey("c0", "opacity"))).toBe(true);
    // The next turn of the first takes the place of its own, and not of the one that still runs.
    const NEXT = aiTask("three");
    presence.start("a", NEXT);
    run(store, NEXT, set("c2", "opacity", 0.5));
    expect(Object.keys(shown()).toSorted()).toEqual(["c1", "c2"]);
    presence.end("a", true);
    presence.end("b", true);
    // One that begins once all are over takes the place of all.
    const LAST = aiTask("four");
    presence.start("b", LAST);
    run(store, LAST, set("c3", "opacity", 0.5));
    expect(Object.keys(shown())).toEqual(["c3"]);
  });

  it("keeps what a conversation changed while a tool that began before it was over goes on", () => {
    const { store, presence, shown } = setup();
    const worker = toolWorker("s1");
    const batch = "ai:mcp-s1-x-1";
    presence.start("a", TURN);
    run(store, TURN, set("c0", "opacity", 0.5));
    presence.call(worker, batch, "aq_object_read", { ids: ["c1"] });
    presence.end("a", true);
    run(store, batch, set("c1", "opacity", 0.5));
    expect(shown()).toEqual({ c0: "changed AI", c1: "changing Claude Code" });
    // Its next batch is a later turn, for its own last one and for the conversation.
    const next = "ai:mcp-s1-x-2";
    presence.call(worker, next, "aq_edit", editOf("c2"));
    run(store, next, set("c2", "opacity", 0.5));
    vi.advanceTimersByTime(SHOWN_MS);
    expect(Object.keys(shown())).toEqual(["c2"]);
  });

  it("knows every property of a change of very many places, and which people changed", async () => {
    const { store, presence, shown } = setup(300);
    const ids = Array.from({ length: 300 }, (_, index) => `c${index}`);
    const has = (clip: string, property: string) =>
      presence.getSnapshot().changes.has(changeKey(clip, property));
    presence.start("a", TURN);
    run(
      store,
      TURN,
      ...ids.flatMap((id) => [set(id, "element.title.x", 5), set(id, "opacity", 0.5)]),
    );
    expect(Object.keys(shown())).toHaveLength(300);
    await Promise.resolve();
    expect(presence.getSnapshot().changes.size).toBe(600);
    expect([has("c0", "element.title.x"), has("c0", "opacity")]).toEqual([true, true]);
    // Not only the element: all of the clip was changed.
    const mark = clipMarksOn(presence.getSnapshot().marks, "main").get("c0");
    expect(mark?.doing).toBe("changing");
    expect(mark?.elements).toBeUndefined();
    presence.end("a", true);
    run(
      store,
      USER,
      ...ids.slice(0, 299).flatMap((id) => [set(id, "transform.y", 7), set(id, "opacity", 0.7)]),
    );
    await Promise.resolve();
    expect([has("c0", "opacity"), has("c298", "opacity"), has("c299", "opacity")]).toEqual([
      false,
      false,
      true,
    ]);
    expect(has("c0", "element.title.x")).toBe(true);
    expect(shown()).toEqual({ c299: "changed AI" });
  });

  it("is about an element while only that is changed", () => {
    const { store, presence } = setup();
    const at = () => clipMarksOn(presence.getSnapshot().marks, "main").get("c1")?.elements;
    presence.start("a", TURN);
    presence.call("a", TURN, "aq_edit", editOf("c1", "element.title.x"));
    expect(at()).toEqual(["title"]);
    run(store, TURN, set("c1", "element.title.x", 5));
    expect(at()).toEqual(["title"]);
    run(store, TURN, set("c1", "opacity", 0.4));
    expect(at()).toBeUndefined();
  });

  it("knows what the last turn changed when the page opens again", () => {
    const { store, presence, shown } = setup();
    run(store, TURN, set("c1", "opacity", 0.5));
    presence.follow(undefined);
    expect(shown()).toEqual({});
    presence.follow(store);
    presence.restore(TURN, "a");
    expect(shown()).toEqual({ c1: "changed AI" });
    expect(presence.getSnapshot().quiet).toBe(true);
  });

  it("says nothing of what people and other pages change", () => {
    const { store, presence, shown } = setup();
    run(store, USER, set("c1", "opacity", 0.5));
    expect(shown()).toEqual({});
    expect(presence.getSnapshot().written.serial).toBe(0);
  });

  it("takes hundreds of clips changed at once without holding the page up", () => {
    vi.useRealTimers();
    const { store, presence, shown } = setup(500);
    presence.start("a", TURN);
    run(
      store,
      TURN,
      ...Array.from({ length: 500 }, (_, index) => set(`c${index}`, "opacity", 0.5)),
    );
    expect(Object.keys(shown())).toHaveLength(500);
    // One more change goes over all that is marked, well within a frame.
    const began = performance.now();
    for (let index = 0; index < 20; index++) run(store, TURN, set("c0", "opacity", index / 20));
    expect((performance.now() - began) / 20).toBeLessThan(40);
    presence.dispose();
  });
});
