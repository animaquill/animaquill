import { describeClip, orderedTracks, type ClipState } from "@animaquill/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { trackClipId } from "../mixer/track-clip.ts";
import { TrialSession } from "../properties/trial.ts";
import { PropertyWriter } from "../properties/writer.ts";
import { TimelineEditor } from "../timeline/editor.ts";
import {
  MemoryLibrary,
  MemoryTrials,
  memoryAddress,
  memoryWindow,
} from "../workbench/memory-library.ts";
import { ProjectSession } from "../workbench/session.ts";
import { NUDGE_PAUSE, PositionNudge } from "./nudge.ts";

const X = "transform.x";
const Y = "transform.y";

async function setup() {
  const session = new ProjectSession(new MemoryLibrary(), memoryAddress(), {
    createFailed: vi.fn(),
    notFound: vi.fn(),
    openFailed: vi.fn(),
    tooNew: vi.fn(),
    damaged: vi.fn(),
    saveFailed: vi.fn(),
    saveRecovered: vi.fn(),
  });
  await session.create("微调");
  const store = session.store;
  if (!store) throw new Error("no project");
  const settings = { load: async () => undefined, save: async () => {}, listen: () => () => {} };
  const commandFailed = vi.fn();
  const timeline = new TimelineEditor(session, memoryWindow(), settings, { commandFailed });
  await timeline.load();
  const trials = new TrialSession(session, timeline, new MemoryTrials(), settings, {
    commandFailed,
    overwrote: vi.fn(),
    discarded: vi.fn(),
    setAside: vi.fn(),
    back: vi.fn(),
    asideDropped: vi.fn(),
    unsure: vi.fn(),
    restored: vi.fn(),
    dropped: vi.fn(),
    readFailed: vi.fn(),
    keepFailed: vi.fn(),
    keepRecovered: vi.fn(),
  });
  await trials.load();
  await trials.settle();
  const properties = new PropertyWriter(session, timeline, trials, {
    commandFailed,
    comparing: vi.fn(),
  });
  const nudge = new PositionNudge({
    session,
    timeline,
    properties,
    trials,
    describe: (clip) => describeClip(store.getState(), clip, undefined),
  });
  const main = () => {
    const found = store.getState().timelines["main"];
    if (!found) throw new Error("no timeline");
    return found;
  };
  const run = (type: string, params: object) => {
    const result = store.execute({ type, params: { timeline: "main", ...params } });
    if (!result.ok) throw new Error(`${result.error.code}: ${JSON.stringify(result.error.params)}`);
  };
  const video = orderedTracks(main()).find(({ kind }) => kind === "video")?.id as string;
  const add = (id: string, extra: object = {}) =>
    run("clip.add", {
      id,
      track: video,
      start: "0",
      duration: "4",
      source: { kind: "color", color: "#112233" },
      ...extra,
    });
  const set = (clip: string, path: string, value: unknown) =>
    run("property.edit", { edits: [{ owner: { clip }, path, op: "set", value }] });
  const clipOf = (id: string) => main().clips[id] as ClipState;
  const property = (clip: string, path: string) => main().clips[clip]?.properties?.[path];
  const shown = (clip: string, path: string) => properties.getPreviewed().get(clip)?.get(path);
  return {
    store,
    timeline,
    properties,
    nudge,
    main,
    run,
    add,
    set,
    clipOf,
    property,
    shown,
    video,
  };
}

beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
afterEach(() => void vi.useRealTimers());

describe("moving what is selected with keys", () => {
  it("shows every press at once, and writes them as one step once the keys rest", async () => {
    const { store, timeline, nudge, add, set, clipOf, property, shown } = await setup();
    add("c");
    set("c", X, 100.5);
    timeline.selectOnly("c");
    const { revision } = store;
    nudge.press(1, 0);
    nudge.press(1, 0);
    vi.advanceTimersByTime(NUDGE_PAUSE - 1);
    nudge.press(0, -10);
    expect(shown("c", X)).toBe(102.5);
    expect(shown("c", Y)).toBe(-10);
    // The numbers in the properties go along.
    expect(nudge.lookOf(undefined)?.apply(clipOf("c")).properties).toMatchObject({ [X]: 102.5 });
    expect(store.revision).toBe(revision);
    vi.advanceTimersByTime(NUDGE_PAUSE);
    expect(property("c", X)).toBe(102.5);
    expect(property("c", Y)).toBe(-10);
    expect(shown("c", X)).toBeUndefined();
    expect(nudge.lookOf(undefined)).toBeUndefined();
    // After a rest the next key is a step of its own.
    nudge.press(1, 0);
    nudge.finish();
    store.undo();
    expect(property("c", X)).toBe(102.5);
    store.undo();
    expect(property("c", X)).toBe(100.5);
    expect(property("c", Y)).toBeUndefined();
  });

  it("leaves nothing to undo when it ends where it began", async () => {
    const { store, timeline, nudge, add, shown } = await setup();
    add("c");
    timeline.selectOnly("c");
    const { revision } = store;
    nudge.press(1, 0);
    nudge.press(-1, 0);
    nudge.finish();
    expect(store.revision).toBe(revision);
    expect(shown("c", X)).toBeUndefined();
  });

  it("moves several clips from where each is, and none on a locked track", async () => {
    const { timeline, nudge, run, add, set, property } = await setup();
    add("a");
    set("a", X, 40);
    add("b", { start: "4" });
    run("track.add", { id: "top", kind: "video" });
    add("held", { track: "top" });
    timeline.selectOnly("a");
    timeline.addToSelection("b");
    timeline.addToSelection("held");
    run("track.update", { track: "top", changes: { locked: true } });
    nudge.press(10, 0);
    nudge.finish();
    expect([property("a", X), property("b", X), property("held", X)]).toEqual([50, 10, undefined]);
  });

  it("writes a key at the playhead where the position has keys, for both directions", async () => {
    const { timeline, nudge, add, set, property } = await setup();
    add("c");
    const keys = (from: number, to: number) => ({
      keys: [
        { time: "0", value: from },
        { time: "2", value: to },
      ],
    });
    set("c", X, keys(0, 200));
    set("c", Y, keys(0, 100));
    timeline.selectOnly("c");
    timeline.seek(timeline.model?.rate.fps ?? 0);
    nudge.press(1, 0);
    nudge.press(1, 0);
    nudge.finish();
    expect(property("c", X)).toMatchObject({
      keys: [{ value: 0 }, { time: "1", value: 102 }, { value: 200 }],
    });
    expect(property("c", Y)).toMatchObject({
      keys: [{ value: 0 }, { time: "1", value: 50 }, { value: 100 }],
    });
  });

  it("starts another step for another selection or another frame", async () => {
    const { store, timeline, nudge, add, property } = await setup();
    add("a");
    add("b", { start: "4" });
    timeline.selectOnly("a");
    nudge.press(1, 0);
    timeline.selectOnly("b");
    nudge.press(1, 0);
    expect(property("a", X)).toBe(1);
    timeline.seek(3);
    nudge.press(1, 0);
    expect(property("b", X)).toBe(1);
    nudge.finish();
    expect(property("b", X)).toBe(2);
    store.undo();
    expect(property("b", X)).toBe(1);
  });

  it("moves all captions of a track, or only the one, as chosen in the properties", async () => {
    const { timeline, nudge, main, run, add, property, properties } = await setup();
    run("track.add", { id: "cap", kind: "caption" });
    for (const [id, start] of [
      ["one", "0"],
      ["two", "2"],
    ]) {
      add(id as string, {
        track: "cap",
        start,
        duration: "2",
        source: { kind: "text", text: "字幕" },
      });
    }
    const ofTrack = () =>
      (main().tracks["cap"] as { properties?: Record<string, unknown> }).properties;
    timeline.selectOnly("one");
    nudge.press(0, -10);
    expect(properties.getPreviewed().get(trackClipId("cap"))?.get(Y)).toBe(-10);
    // The captions show it as well.
    expect(properties.getPreviewed().get("one")?.get(Y)).toBe(-10);
    nudge.finish();
    expect(ofTrack()?.[Y]).toBe(-10);
    expect(property("one", Y)).toBeUndefined();
    timeline.setCaptionScope("item");
    nudge.press(0, -1);
    nudge.finish();
    // It goes on from where its track has it.
    expect(property("one", Y)).toBe(-11);
    expect(property("two", Y)).toBeUndefined();
    expect(ofTrack()?.[Y]).toBe(-10);
  });

  it("leaves alone what has no place, and what somebody drags right now", async () => {
    const { store, timeline, nudge, properties, run, add, shown } = await setup();
    run("track.add", { id: "sound", kind: "audio" });
    add("c");
    timeline.clearSelection();
    const { revision } = store;
    nudge.press(1, 0);
    timeline.selectOnly("c");
    const edit = { owner: { clip: "c" }, path: X, op: "write", time: "0", value: 300 } as const;
    properties.preview([edit]);
    nudge.press(1, 0);
    nudge.finish();
    expect(shown("c", X)).toBe(300);
    expect(store.revision).toBe(revision);
  });
});
