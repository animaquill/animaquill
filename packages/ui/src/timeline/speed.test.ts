import {
  ProjectStore,
  orderedTracks,
  type ClipState,
  type CommandCall,
  type CommandFailure,
  type ShortClip,
} from "@animaquill/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryLibrary, memoryAddress, memoryWindow } from "../workbench/memory-library.ts";
import { ProjectSession } from "../workbench/session.ts";
import { TimelineEditor } from "./editor.ts";
import type { Row } from "./model.ts";
import { formatSpeed, formatTimes, isFrozen, speedMark } from "./speed.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const VIDEO = { kind: "video", media: { asset: "v" } };
const AUDIO = { kind: "audio", media: { asset: "a" } };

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
  await session.create("变速");
  const store = session.store as ProjectStore;
  const commandFailed = vi.fn<(failure: CommandFailure) => void>();
  const lockedLeft = vi.fn<(count: number) => void>();
  const clipsShort = vi.fn<(clips: readonly ShortClip[]) => void>();
  const lockedTracks = vi.fn<(rows: readonly Row[]) => void>();
  const noRoom = vi.fn<(failure: CommandFailure, goAlong: () => void) => void>();
  const frames: (() => void)[] = [];
  const saved = new Map<string, unknown>();
  const settings = {
    load: async (key: string) => saved.get(key),
    save: async (key: string, value: unknown) => void saved.set(key, value),
    listen: () => () => {},
  };
  const editor = new TimelineEditor(
    session,
    memoryWindow(),
    settings,
    { commandFailed, lockedLeft, clipsShort, lockedTracks, noRoom },
    {
      now: () => 0,
      nextFrame(run) {
        frames.push(run);
        return () => {
          const at = frames.indexOf(run);
          if (at >= 0) frames.splice(at, 1);
        };
      },
    },
  );
  await editor.load();
  editor.setViewport(1000, 400);
  const run = (type: string, params: object) => {
    const result = store.execute({ type, params: { timeline: "main", ...params } });
    if (!result.ok) throw new Error(`${result.error.code}: ${JSON.stringify(result.error.params)}`);
  };
  const main = () => store.getState().timelines["main"]!;
  const trackOf = (kind: string) =>
    orderedTracks(main()).find((track) => track.kind === kind)?.id as string;
  run("track.add", { id: "captions", kind: "caption" });
  const [video, audio, caption] = [trackOf("video"), trackOf("audio"), "captions"];
  const add = (
    id: string,
    track: string,
    start: number,
    duration: number,
    source: object,
    extra: object = {},
  ) =>
    run("clip.add", {
      track,
      id,
      start: String(start),
      duration: String(duration),
      source,
      ...extra,
    });
  const spanOf = (clip: ClipState | undefined) => clip && [clip.start, clip.duration];
  return {
    store,
    editor,
    run,
    main,
    video,
    audio,
    caption,
    add,
    commandFailed,
    lockedLeft,
    clipsShort,
    lockedTracks,
    noRoom,
    saved,
    settings,
    /** One picture of the screen goes by. */
    draw: () => {
      for (const next of frames.splice(0)) next();
    },
    clip: (id: string) => main().clips[id] as ClipState,
    span: (id: string) => spanOf(main().clips[id]),
    shown: (id: string) => spanOf(editor.shownModel?.boxes.get(id)?.clip),
  };
}

/** A voice with a caption under it, a picture on it and another clip after it. */
async function voice() {
  const all = await setup();
  const { add, video, audio, caption, editor } = all;
  add("voice", audio, 0, 10, AUDIO);
  add("words", caption, 4, 2, { kind: "caption", text: "字" });
  add("drawing", video, 6, 2, { kind: "color", color: "#112233" });
  add("next", audio, 10, 5, AUDIO);
  editor.selectOnly("voice");
  return all;
}

describe("trying a speed", () => {
  it("shows everything where it would be and writes nothing until people let go", async () => {
    const { editor, store, shown, span, draw } = await voice();
    const before = store.getState();
    const { speed } = editor;
    speed.preview({ speed: 1.6 });
    speed.preview({ speed: 2 });
    draw();
    expect(store.getState()).toBe(before);
    expect(shown("voice")).toEqual(["0", "5"]);
    expect(shown("words")).toEqual(["2", "1"]);
    expect(shown("drawing")).toEqual(["3", "1"]);
    expect(shown("next")).toEqual(["5", "5"]);
    // What edits go by is still what the project has.
    expect(editor.model?.state).toBe(before.timelines["main"]);
    expect(editor.visibleClips(10).find(({ box }) => box.id === "next")?.box.start).toBe(5);
    expect(editor.heldObjects.map(({ id }) => id).toSorted()).toEqual([
      "drawing",
      "next",
      "voice",
      "words",
    ]);

    expect(speed.letGo({ speed: 2 })).toBe(true);
    expect(speed.tried).toBeUndefined();
    expect(span("next")).toEqual(["5", "5"]);
    expect(span("words")).toEqual(["2", "1"]);
    expect(editor.heldObjects).toEqual([]);
    store.undo();
    expect(store.getState().timelines).toEqual(before.timelines);
  });

  it("works it out once for each time the screen draws", async () => {
    const { editor, store, draw } = await voice();
    const tries = vi.spyOn(store, "executeBatch");
    for (let step = 1; step <= 50; step += 1) editor.speed.preview({ speed: 1 + step / 50 });
    expect(tries).toHaveBeenCalledTimes(1);
    draw();
    expect(tries).toHaveBeenCalledTimes(2);
    expect(editor.speed.tried?.change).toEqual({ speed: 2 });
    draw();
    draw();
    expect(tries).toHaveBeenCalledTimes(2);
  });

  it("goes back to what there was", async () => {
    const { editor, store, shown } = await voice();
    const before = store.getState();
    editor.speed.preview({ speed: 2 });
    editor.speed.cancel();
    expect(shown("next")).toEqual(["10", "5"]);
    expect(store.getState()).toBe(before);
    expect(editor.shownModel).toBe(editor.model);
  });

  it("writes nothing when a drag ends where it started", async () => {
    const { editor, store, draw } = await voice();
    const before = store.getState();
    editor.speed.preview({ speed: 2 });
    editor.speed.preview({ speed: 1 });
    draw();
    expect(editor.speed.tried).toBeUndefined();
    expect(editor.speed.letGo({ speed: 1 })).toBe(false);
    expect(store.getState()).toBe(before);
  });

  it("stops where the next clip is while nothing goes along", async () => {
    const { editor, span, shown, draw, commandFailed, noRoom } = await setup().then((all) => {
      all.add("a", all.audio, 0, 4, AUDIO);
      all.add("b", all.audio, 6, 2, AUDIO);
      all.editor.setSpeedRipple(false);
      all.editor.selectOnly("a");
      return all;
    });
    editor.speed.preview({ speed: 0.8 });
    expect(shown("a")).toEqual(["0", "5"]);
    editor.speed.preview({ speed: 0.2 });
    draw();
    expect(shown("a")).toEqual(["0", "6"]);
    expect(editor.speed.letGo({ speed: 0.2 })).toBe(true);
    expect(span("a")).toEqual(["0", "6"]);
    expect(span("b")).toEqual(["6", "2"]);
    expect(commandFailed).not.toHaveBeenCalled();
    // Typed, it is not something else than people typed.
    expect(editor.speed.apply({ speed: 0.2 })).toBe(false);
    expect(noRoom.mock.lastCall?.[0].code).toBe("overlap");
    expect(commandFailed).not.toHaveBeenCalled();
  });

  it("offers to let what follows go along where a speed that was typed does not fit", async () => {
    const { editor, store, span, noRoom } = await voice();
    editor.setSpeedRipple(false);
    const before = store.getState();
    expect(editor.speed.apply({ speed: 0.5 })).toBe(false);
    expect(store.getState()).toBe(before);
    expect(noRoom).toHaveBeenCalledOnce();
    // Also once people selected something else.
    editor.selectOnly("next");
    noRoom.mock.lastCall?.[1]();
    expect(editor.getSnapshot().speedRipple).toBe(true);
    expect(span("voice")).toEqual(["0", "20"]);
    expect(span("words")).toEqual(["8", "4"]);
    expect(span("next")).toEqual(["20", "5"]);
    store.undo();
    expect(store.getState().timelines).toEqual(before.timelines);
  });

  it("stays at the last one that fits when a clip would vanish", async () => {
    const { editor, add, video, span, shown, draw } = await voice();
    add("blink", video, 2, 0.1, { kind: "color", color: "#112233" });
    editor.speed.preview({ speed: 2 });
    editor.speed.preview({ speed: 10 });
    draw();
    expect(shown("voice")).toEqual(["0", "5"]);
    expect(editor.speed.letGo({ speed: 10 })).toBe(true);
    expect(span("voice")).toEqual(["0", "5"]);
  });

  it("goes on from what somebody else did in the meantime, or gives up", async () => {
    const { editor, run, shown, store } = await voice();
    editor.speed.preview({ speed: 2 });
    run("clip.move", { clips: [{ clip: "next", start: "12" }] });
    expect(shown("next")).toEqual(["7", "5"]);
    run("clip.remove", { clips: ["voice"] });
    expect(editor.speed.tried).toBeUndefined();
    const before = store.getState();
    expect(editor.speed.letGo({ speed: 2 })).toBe(false);
    expect(store.getState()).toBe(before);
  });

  it("keeps the playhead on a timeline that gets shorter", async () => {
    const { editor } = await voice();
    editor.goTo(450);
    expect(editor.frame).toBe(450);
    editor.speed.preview({ speed: 2 });
    expect(editor.frame).toBe(editor.model!.rate.fps * editor.shownModel!.duration);
    editor.speed.cancel();
    expect(editor.frame).toBe(450);
  });
});

describe("changing the speed of several clips", () => {
  const two = async () => {
    const all = await setup();
    all.add("a", all.audio, 0, 4, AUDIO);
    all.add("b", all.audio, 4, 4, AUDIO, { time: { speed: 2 } });
    all.editor.selectOnly("a");
    all.editor.addToSelection("b");
    return all;
  };
  const speeds = ({ clip }: Awaited<ReturnType<typeof two>>) =>
    ["a", "b"].map((id) => clip(id).time?.speed ?? 1);

  it("gives all of them the same, or so many times their own", async () => {
    const all = await two();
    expect(all.editor.speed.shared).toBeUndefined();
    all.editor.speed.apply({ by: 1.5 });
    expect(speeds(all)).toEqual([1.5, 3]);
    all.store.undo();
    expect(speeds(all)).toEqual([1, 2]);
    all.editor.speed.apply({ speed: 1.25 });
    expect(speeds(all)).toEqual([1.25, 1.25]);
    expect(all.editor.speed.shared).toBe(1.25);
    all.editor.speed.apply({ reset: true });
    expect(speeds(all)).toEqual([1, 1]);
    expect(all.editor.speed.changes({ reset: true })).toBe(false);
  });

  it("makes them as long as people say", async () => {
    const all = await two();
    all.editor.speed.apply({ duration: "2" });
    expect(speeds(all)).toEqual([2, 4]);
    expect(all.span("b")).toEqual(["2", "2"]);
  });
});

describe("what a change of speed says", () => {
  it("leaves a linked partner on a locked track and says so", async () => {
    const { editor, add, run, video, audio, span, lockedLeft } = await setup();
    add("picture", video, 0, 4, VIDEO, { link: "l" });
    add("sound", audio, 0, 4, AUDIO, { link: "l" });
    run("track.update", { track: audio, changes: { locked: true } });
    editor.selectOnly("picture");
    expect(editor.speed.targets.map(({ id }) => id)).toEqual(["picture"]);
    editor.speed.preview({ speed: 2 });
    editor.speed.letGo({ speed: 2 });
    expect(span("picture")).toEqual(["0", "2"]);
    expect(span("sound")).toEqual(["0", "4"]);
    expect(lockedLeft).toHaveBeenCalledExactlyOnceWith(1);
  });

  it("says which locked tracks did not go along", async () => {
    const { editor, run, caption, video, span, lockedTracks, lockedLeft, store } = await voice();
    run("track.update", { track: caption, changes: { locked: true } });
    editor.speed.preview({ speed: 0.5 });
    expect(lockedTracks).not.toHaveBeenCalled();
    editor.speed.letGo({ speed: 0.5 });
    expect(span("words")).toEqual(["4", "2"]);
    expect(span("drawing")).toEqual(["12", "4"]);
    expect(lockedTracks).toHaveBeenCalledOnce();
    expect(lockedTracks.mock.lastCall?.[0].map(({ id }) => id)).toEqual([caption]);
    expect(lockedLeft).not.toHaveBeenCalled();
    store.undo();
    run("track.update", { track: video, changes: { locked: true } });
    // So fast that the caption would be gone if it went along.
    editor.speed.apply({ speed: 100 });
    expect(lockedTracks.mock.lastCall?.[0].map(({ id }) => id).toSorted()).toEqual(
      [caption, video].toSorted(),
    );
  });

  it("says nothing of locked tracks that would have stayed anyway", async () => {
    const { editor, run, add, caption, audio, lockedTracks } = await setup();
    add("before", caption, 0, 2, { kind: "caption", text: "字" });
    add("voice", audio, 2, 4, AUDIO);
    run("track.update", { track: caption, changes: { locked: true } });
    editor.selectOnly("voice");
    editor.speed.apply({ speed: 2 });
    editor.setSpeedRipple(false);
    add("after", caption, 5, 2, { kind: "caption", text: "字" });
    editor.speed.apply({ speed: 4 });
    expect(lockedTracks).not.toHaveBeenCalled();
  });

  it("tells of music that ends too early once, after people let go", async () => {
    const { editor, clipsShort, draw, add, audio, video } = await setup();
    add("voice", video, 0, 10, VIDEO);
    add("music", audio, 0, 10, AUDIO);
    editor.setEnd(300);
    editor.selectOnly("voice");
    editor.speed.preview({ speed: 0.8 });
    draw();
    expect(clipsShort).not.toHaveBeenCalled();
    editor.speed.letGo({ speed: 0.5 });
    expect(clipsShort).toHaveBeenCalledExactlyOnceWith([{ id: "music", by: "10" }]);
  });

  it("remembers whether the rest goes along", async () => {
    const { editor, saved } = await setup();
    expect(editor.getSnapshot().speedRipple).toBe(true);
    editor.setSpeedRipple(false);
    expect(saved.get("timeline")).toMatchObject({ speedRipple: false });
  });

  it("is about clips that have a speed only", async () => {
    const { editor, add, video, caption } = await setup();
    add("words", caption, 0, 2, { kind: "caption", text: "字" });
    add("plain", video, 0, 2, { kind: "color", color: "#112233" });
    add("still", video, 2, 2, VIDEO, { time: { speed: 0, zero: "1" } });
    editor.selectAll();
    expect(editor.speed.targets).toEqual([]);
    editor.speed.ask();
    expect(editor.speed.isAsking()).toBe(false);
  });
});

describe("what the engine does with it", () => {
  /** Commands go to a list instead of the project. */
  const told = (all: Awaited<ReturnType<typeof setup>>, results: readonly unknown[] = [{}]) => {
    const calls: CommandCall[] = [];
    vi.spyOn(all.store, "executeBatch").mockImplementation((given) => {
      calls.push(...given);
      return { ok: true, revision: 1, results, patches: [], state: all.store.getState() };
    });
    return calls;
  };

  it("turns clips around at the speed they have", async () => {
    const all = await setup();
    all.add("a", all.audio, 0, 4, AUDIO);
    all.add("b", all.audio, 4, 4, AUDIO, { time: { speed: 2, reverse: true, zero: "8" } });
    all.editor.selectOnly("a");
    all.editor.addToSelection("b");
    const calls = told(all);
    expect(all.editor.speed.reversed).toBe(false);
    all.editor.speed.turnAround();
    expect(calls).toMatchObject([
      { type: "clip.setSpeed", params: { clips: ["a"], speed: 1, reverse: true } },
    ]);
    calls.length = 0;
    all.editor.speed.apply({ reset: true });
    expect(calls).toMatchObject([
      { type: "clip.setSpeed", params: { clips: ["b"], speed: 1, reverse: false } },
    ]);
  });

  it("turns a clip around whose speed changes on the way, as long as it is", async () => {
    const all = await setup();
    const speed = [
      { at: "0", speed: 1 },
      { at: "4", speed: 3 },
    ];
    all.add("ramp", all.video, 0, 4, VIDEO, { time: { speed } });
    all.editor.selectOnly("ramp");
    expect(all.editor.speed.turnAround()).toBe(true);
    expect(all.commandFailed).not.toHaveBeenCalled();
    expect(all.span("ramp")).toEqual(["0", "4"]);
    expect(all.clip("ramp").time?.reverse).toBe(true);
  });

  it("freezes the selected picture at the playhead with its sound, and selects the still", async () => {
    const all = await setup();
    const { editor, add, video, audio } = all;
    add("picture", video, 0, 4, VIDEO, { link: "l" });
    add("sound", audio, 0, 4, AUDIO, { link: "l" });
    add("still", video, 6, 2, { kind: "color", color: "#112233" });
    editor.selectOnly("picture");
    expect(editor.speed.canFreezeAt()).toBe(false);
    editor.goTo(60);
    expect(editor.speed.canFreezeAt()).toBe(true);
    const calls = told(all, [{ id: "still" }]);
    editor.speed.freeze("insert");
    expect(calls).toMatchObject([
      {
        type: "clip.freeze",
        params: {
          timeline: "main",
          clip: "picture",
          at: "2",
          duration: "3",
          mode: "insert",
          together: ["sound"],
          ripple: true,
        },
      },
    ]);
    expect([...editor.getSnapshot().selection]).toEqual(["still"]);
    editor.selectOnly("picture");
    calls.length = 0;
    editor.speed.freeze("rest", 30);
    expect(calls).toEqual([
      {
        type: "clip.freeze",
        params: { timeline: "main", clip: "picture", at: "1", mode: "rest", together: ["sound"] },
      },
    ]);
  });
});

describe("what a clip says about its speed", () => {
  const source = VIDEO as ClipState["source"];
  it("says how fast and which way, and nothing at its own speed", () => {
    expect(speedMark({ source })).toBeUndefined();
    expect(speedMark({ source, time: { speed: 1.5 } })).toBe("1.5×");
    expect(speedMark({ source, time: { speed: 1.5, reverse: true } })).toBe("◀ 1.5×");
    expect(speedMark({ source, time: { speed: 1, reverse: true } })).toBe("◀ 1×");
    expect(speedMark({ source, time: { speed: 0, zero: "1" } })).toBeUndefined();
    expect(isFrozen({ source, time: { speed: 0, zero: "1" } })).toBe(true);
    expect([0.333333, 1, 1.5].map(formatTimes)).toEqual(["×0.333", "×1", "×1.5"]);
    expect(formatSpeed(1.333333)).toBe("1.33×");
    expect(formatSpeed(0.333333)).toBe("0.333×");
  });
});
