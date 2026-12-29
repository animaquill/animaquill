import {
  ProjectStore,
  clipEnd,
  clipStart,
  effectsOf,
  orderedTracks,
  type ClipState,
  type CommandFailure,
} from "@animaquill/core";
import {
  compare,
  formatTime,
  parseTime,
  toSeconds,
  type ObjectDescriptor,
} from "@animaquill/schema";
import type { SettingsStore } from "@animaquill/host";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryLibrary, memoryAddress, memoryWindow } from "../workbench/memory-library.ts";
import { ProjectSession } from "../workbench/session.ts";
import { ActionRegistry } from "../workbench/actions.ts";
import { createI18n } from "../i18n/i18n.ts";
import { registerTimelineActions } from "./actions.ts";
import {
  FLASH_MS,
  MARKER_TOP,
  RULER_HEIGHT,
  TimelineEditor,
  type SplitTrouble,
  type TransitionChoice,
} from "./editor.ts";
import { frameAt } from "./frames.ts";
import { builtInPick, greysOut, type TransitionPick } from "./transition-place.ts";
import type { Pointer } from "./gestures.ts";
import { fixLength } from "./length-support.ts";
import { blankScene } from "./scene-template.ts";

const WIDTH = 1000;
const HEIGHT = 400;

/** A clock of following that tests move on by hand, frame by frame. */
function handClock() {
  let time = 0;
  const frames: (() => void)[] = [];
  return {
    now: () => time,
    nextFrame(run: () => void) {
      frames.push(run);
      return () => {
        const index = frames.indexOf(run);
        if (index >= 0) frames.splice(index, 1);
      };
    },
    pass(milliseconds: number) {
      const end = time + milliseconds;
      while (time < end) {
        time = Math.min(time + 16, end);
        for (const run of frames.splice(0)) run();
      }
    },
  };
}

async function setup(
  memory = memoryWindow(),
  {
    sized = true,
    clock = handClock(),
  }: { sized?: boolean; clock?: ReturnType<typeof handClock> } = {},
) {
  const session = new ProjectSession(new MemoryLibrary(), memoryAddress(), {
    createFailed: vi.fn(),
    notFound: vi.fn(),
    openFailed: vi.fn(),
    tooNew: vi.fn(),
    damaged: vi.fn(),
    saveFailed: vi.fn(),
    saveRecovered: vi.fn(),
  });
  await session.create("时间轴");
  const store = session.store;
  if (!store) throw new Error("no project");
  fixLength(store);
  const commandFailed = vi.fn<(failure: CommandFailure) => void>();
  const saved = new Map<string, unknown>();
  let fromOtherWindow: (value: unknown) => void = () => {};
  const settings: SettingsStore = {
    load: async (key) => saved.get(key),
    save: async (key, value) => void saved.set(key, value),
    listen: (_, listener) => {
      fromOtherWindow = listener;
      return () => {};
    },
  };
  const joinsRemoved = vi.fn<(count: number) => void>();
  const captionsRemoved = vi.fn<(count: number) => void>();
  const lockedLeft = vi.fn<(count: number) => void>();
  const cannotSplit = vi.fn<(why: SplitTrouble) => void>();
  const rippleBlocked = vi.fn<(failure: CommandFailure, onlyThese: () => void) => void>();
  const editor = new TimelineEditor(
    session,
    memory,
    settings,
    { commandFailed, joinsRemoved, captionsRemoved, lockedLeft, rippleBlocked, cannotSplit },
    clock,
  );
  await editor.load();
  if (sized) editor.setViewport(WIDTH, HEIGHT);

  const main = () => {
    const timeline = store.getState().timelines["main"];
    if (!timeline) throw new Error("no timeline");
    return timeline;
  };
  const video = orderedTracks(main()).find(({ kind }) => kind === "video")?.id as string;
  const audio = orderedTracks(main()).find(({ kind }) => kind === "audio")?.id as string;

  const addClip = (
    id: string,
    start: number | string,
    duration: number | string,
    track = video,
    extra = {},
  ) => {
    const source =
      track === audio
        ? { kind: "audio", media: { asset: "a" } }
        : { kind: "color", color: "#112233" };
    const result = store.execute({
      type: "clip.add",
      params: {
        timeline: "main",
        track,
        id,
        start: String(start),
        duration: String(duration),
        source,
        ...extra,
      },
    });
    if (!result.ok) throw new Error(`${result.error.code}: ${JSON.stringify(result.error.params)}`);
  };

  const rowY = (track: string) => {
    const row = editor.model?.rows.find(({ id }) => id === track);
    if (!row) throw new Error("no row");
    return RULER_HEIGHT - editor.scrollY + row.top + row.height / 2;
  };
  const at = (seconds: number, track = video, keys: Partial<Pointer> = {}): Pointer => ({
    x: editor.xAt(seconds),
    y: rowY(track),
    shift: false,
    alt: false,
    mod: false,
    ...keys,
  });
  const onRuler = (seconds: number, keys: Partial<Pointer> = {}): Pointer => ({
    ...at(seconds),
    y: RULER_HEIGHT / 2,
    ...keys,
  });
  /** A real drag, with the steps the mouse would report. */
  const drag = (from: Pointer, to: Pointer) => {
    editor.press(from);
    editor.drag({ ...from, x: from.x + (to.x - from.x) / 2, y: from.y + (to.y - from.y) / 2 });
    editor.drag(to);
    editor.release(to);
  };
  const clip = (id: string) => main().clips[id] as ClipState;
  const selection = () => [...editor.getSnapshot().selection].toSorted();

  return {
    session,
    store,
    editor,
    video,
    audio,
    commandFailed,
    joinsRemoved,
    captionsRemoved,
    lockedLeft,
    rippleBlocked,
    cannotSplit,
    memory,
    saved,
    settings,
    saveInOtherWindow: (value: unknown) => fromOtherWindow(value),
    clock,
    main,
    addClip,
    at,
    onRuler,
    drag,
    clip,
    selection,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the view", () => {
  it("starts with the whole timeline in view", async () => {
    const { editor } = await setup();
    expect(editor.xAt(10)).toBeGreaterThan(WIDTH * 0.9);
    expect(editor.xAt(10)).toBeLessThanOrEqual(WIDTH);
    expect(editor.scrollX).toBe(0);
  });

  it("starts at the main pictures and the first sound where not all tracks have room", async () => {
    const { editor, store, video, audio } = await setup(undefined, { sized: false });
    for (const kind of ["video", "caption", "audio"])
      for (let count = 0; count < 5; count += 1)
        store.execute({ type: "track.add", params: { timeline: "main", kind } });
    const isInView = (id: string) => {
      const row = editor.model?.rows.find((each) => each.id === id);
      if (!row) throw new Error("no row");
      const top = row.top - editor.scrollY;
      return top >= 0 && top + row.height <= editor.height - RULER_HEIGHT;
    };
    editor.setViewport(WIDTH, 300);
    expect([video, audio].map(isInView)).toEqual([true, true]);
    expect(isInView(editor.model?.rows[0]?.id as string)).toBe(false);
    // Afterwards it stays where people put it.
    editor.setScroll(0, 0);
    editor.setViewport(WIDTH, 280);
    expect(editor.scrollY).toBe(0);
  });

  it("starts at the main pictures where there is room for one track only", async () => {
    const { editor, store, video } = await setup(undefined, { sized: false });
    for (let count = 0; count < 3; count += 1)
      store.execute({ type: "track.add", params: { timeline: "main", kind: "video" } });
    editor.setViewport(WIDTH, RULER_HEIGHT + 70);
    expect(editor.scrollY).toBe(editor.model?.rows.find(({ id }) => id === video)?.top);
  });

  it("zooms around the point under the mouse", async () => {
    const { editor } = await setup();
    const moment = editor.timeAt(600);
    editor.zoomAround(600, 4);
    expect(editor.timeAt(600)).toBeCloseTo(moment, 6);
    expect(editor.pixelsPerSecond).toBeGreaterThan(300);
  });

  it("stops zooming in at a wide frame, and out at the whole timeline", async () => {
    const { editor } = await setup();
    editor.zoomAround(0, 1e9);
    expect(editor.pixelsPerSecond).toBe(30 * 240);
    editor.zoomAround(0, 1e-9);
    expect(editor.pixelsPerSecond * 10).toBeCloseTo(WIDTH * 0.8, 6);
  });

  it("does not scroll past the start or the content", async () => {
    const { editor } = await setup();
    editor.zoomAround(0, 4);
    editor.setScroll(-100, -100);
    expect(editor.scrollX).toBe(0);
    expect(editor.scrollY).toBe(0);
    editor.setScroll(1e9, 1e9);
    expect(editor.scrollX).toBe(editor.contentWidth - WIDTH);
    expect(editor.scrollY).toBe(editor.contentHeight - HEIGHT);
  });

  it("leaves room after the end to put things", async () => {
    const { editor } = await setup();
    expect(editor.contentWidth).toBeGreaterThan(12 * editor.pixelsPerSecond);
  });

  it("fits again on request, and goes back when asked again", async () => {
    const { editor } = await setup();
    editor.zoomAround(500, 8);
    editor.setScroll(300, 0);
    const zoom = editor.pixelsPerSecond;
    editor.zoomToFit();
    expect(editor.xAt(10)).toBeLessThanOrEqual(WIDTH);
    expect(editor.scrollX).toBe(0);
    editor.zoomToFit();
    expect(editor.pixelsPerSecond).toBe(zoom);
    expect(editor.scrollX).toBe(300);
    editor.zoomToFit();
    expect(editor.scrollX).toBe(0);
  });

  it("does not go back to an old view after people moved on from the whole timeline", async () => {
    const { editor } = await setup();
    editor.zoomAround(500, 8);
    editor.zoomToFit();
    editor.zoomAround(500, 2);
    const zoom = editor.pixelsPerSecond;
    editor.zoomToFit();
    editor.zoomToFit();
    expect(editor.pixelsPerSecond).toBe(zoom);
  });

  it("stays put when everything already shows", async () => {
    const { editor } = await setup();
    const zoom = editor.pixelsPerSecond;
    editor.zoomToFit();
    editor.zoomToFit();
    expect(editor.pixelsPerSecond).toBe(zoom);
  });

  it("gives a slider level from 0 to 1 and takes it back", async () => {
    const { editor } = await setup();
    editor.setZoomLevel(1);
    expect(editor.zoomLevel).toBeCloseTo(1, 6);
    editor.setZoomLevel(0);
    expect(editor.zoomLevel).toBeCloseTo(0, 6);
    editor.setZoomLevel(0.5);
    expect(editor.zoomLevel).toBeCloseTo(0.5, 6);
  });

  it("waits with zooming until it has a size, and then shows everything", async () => {
    const { editor } = await setup(undefined, { sized: false });
    editor.zoomIn();
    editor.zoomOut();
    editor.zoomToFit();
    editor.zoomAround(0, 2);
    expect(editor.pixelsPerSecond).toBe(0);
    expect(editor.zoomLevel).toBe(0);
    editor.setViewport(WIDTH, HEIGHT);
    expect(editor.scrollX).toBe(0);
    expect(editor.xAt(10)).toBeGreaterThan(WIDTH * 0.9);
  });

  it("gives a valid zoom level for a timeline of a single frame", async () => {
    const { editor, store, main } = await setup();
    const [section] = Object.keys(main().sections);
    store.execute({
      type: "section.update",
      params: { timeline: "main", section, duration: "1/30" },
    });
    editor.zoomToFit();
    expect(Number.isFinite(editor.zoomLevel)).toBe(true);
  });

  it("copes with a timeline shown before it has a size", async () => {
    const { editor } = await setup();
    editor.setViewport(0, 0);
    editor.setViewport(WIDTH, HEIGHT);
    expect(Number.isFinite(editor.xAt(10))).toBe(true);
  });
});

describe("the playhead", () => {
  it("jumps to where the ruler is pressed, on a frame", async () => {
    const { editor, onRuler } = await setup();
    editor.press(onRuler(2.01));
    editor.release(onRuler(2.01));
    expect(editor.frame).toBe(60);
  });

  it("follows the mouse through every frame, without sticking to clips", async () => {
    const { editor, onRuler, addClip } = await setup();
    addClip("a", 2, 2);
    editor.press(onRuler(1));
    editor.drag(onRuler(2.02));
    expect(editor.frame).toBe(61);
    editor.release(onRuler(2.02));
  });

  it("sticks to clips with Shift held", async () => {
    const { editor, onRuler, addClip } = await setup();
    addClip("a", 2, 2);
    editor.press(onRuler(1));
    editor.drag(onRuler(2.02, { shift: true }));
    expect(editor.frame).toBe(60);
    editor.release(onRuler(2.02, { shift: true }));
  });

  it("goes back to where it was on Escape", async () => {
    const { editor, onRuler } = await setup();
    editor.seek(30);
    editor.press(onRuler(5));
    expect(editor.cancelDrag()).toBe(true);
    expect(editor.frame).toBe(30);
  });

  it("stays on the timeline", async () => {
    const { editor } = await setup();
    editor.seek(-5);
    expect(editor.frame).toBe(0);
    editor.seek(1e6);
    expect(editor.frame).toBe(300);
  });

  it("comes along when the timeline gets shorter", async () => {
    const { editor, store, main } = await setup();
    editor.seekToEnd();
    const [section] = Object.keys(main().sections);
    store.execute({ type: "section.update", params: { timeline: "main", section, duration: "4" } });
    expect(editor.frame).toBe(120);
  });

  it("steps by frames, and keeps itself in view", async () => {
    const { editor } = await setup();
    editor.zoomAround(0, 30);
    editor.seek(0);
    for (let step = 0; step < 200; step++) editor.stepFrames(1);
    expect(editor.frame).toBe(200);
    const x = editor.xAt(200 / 30);
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x).toBeLessThanOrEqual(WIDTH);
    // Not playing, it scrolls just far enough: the playhead stays at the right, what came before in view.
    expect(x).toBeCloseTo(WIDTH - 48, 6);
  });

  it("goes to both ends", async () => {
    const { editor } = await setup();
    editor.seekToEnd();
    expect(editor.frame).toBe(300);
    editor.seekToStart();
    expect(editor.frame).toBe(0);
  });

  it("jumps from edit to edit", async () => {
    const { editor, addClip } = await setup();
    addClip("a", 2, 1);
    addClip("b", 4, 1);
    const stops = [];
    for (let jump = 0; jump < 6; jump++) {
      editor.jumpToEdit(1);
      stops.push(editor.frame);
    }
    expect(stops).toEqual([60, 90, 120, 150, 300, 300]);
    editor.jumpToEdit(-1);
    expect(editor.frame).toBe(150);
  });
});

describe("selecting", () => {
  it("selects a clip by clicking it", async () => {
    const { editor, addClip, at, selection } = await setup();
    addClip("a", 1, 2);
    editor.press(at(2));
    editor.release(at(2));
    expect(selection()).toEqual(["a"]);
  });

  it("adds and removes with Shift or Ctrl", async () => {
    const { editor, addClip, at, selection } = await setup();
    addClip("a", 1, 2);
    addClip("b", 4, 2);
    const click = (pointer: Pointer) => {
      editor.press(pointer);
      editor.release(pointer);
    };
    click(at(2));
    click(at(5, undefined, { shift: true }));
    expect(selection()).toEqual(["a", "b"]);
    click(at(2, undefined, { mod: true }));
    expect(selection()).toEqual(["b"]);
  });

  it("clears the selection when clicking next to a clip", async () => {
    const { editor, addClip, at, selection } = await setup();
    addClip("a", 1, 2);
    editor.press(at(2));
    editor.release(at(2));
    editor.press(at(8));
    editor.release(at(8));
    expect(selection()).toEqual([]);
  });

  it("keeps a group for dragging, and picks one clip of it on a plain click", async () => {
    const { editor, addClip, at, selection } = await setup();
    addClip("a", 1, 2);
    addClip("b", 4, 2);
    editor.selectAll();
    editor.press(at(2));
    expect(selection()).toEqual(["a", "b"]);
    editor.release(at(2));
    expect(selection()).toEqual(["a"]);
  });

  it("selects with a box, across tracks", async () => {
    const { addClip, at, drag, selection, audio } = await setup();
    addClip("a", 1, 2);
    addClip("b", 4, 2);
    addClip("c", 1, 2, audio);
    addClip("d", 8, 1);
    drag(at(0.5), at(5, audio));
    expect(selection()).toEqual(["a", "b", "c"]);
  });

  it("adds to the selection with a box and Shift", async () => {
    const { editor, addClip, at, drag, selection } = await setup();
    addClip("a", 1, 1);
    addClip("b", 4, 1);
    editor.press(at(1.5));
    editor.release(at(1.5));
    drag(at(3, undefined, { shift: true }), at(6, undefined, { shift: true }));
    expect(selection()).toEqual(["a", "b"]);
  });

  it("starts a box below the last track too", async () => {
    const { editor, addClip, at, drag, selection, audio } = await setup();
    addClip("a", 1, 2);
    const below = { ...at(0.5, audio), y: HEIGHT - 10 };
    expect(editor.hitAt(below).kind).toBe("empty");
    drag(below, at(1.5));
    expect(selection()).toEqual(["a"]);
  });

  it("shows the box while it is being drawn, and not after", async () => {
    const { editor, at } = await setup();
    editor.press(at(1));
    editor.drag(at(3));
    expect(editor.preview?.marquee).toBeDefined();
    editor.release(at(3));
    expect(editor.preview).toBeUndefined();
  });

  it("puts the selection back on Escape, also after a plain box", async () => {
    const { editor, addClip, at, selection } = await setup();
    addClip("a", 1, 1);
    addClip("b", 4, 1);
    editor.press(at(1.5));
    editor.release(at(1.5));
    editor.press(at(3));
    editor.drag(at(6));
    expect(selection()).toEqual(["b"]);
    editor.cancelDrag();
    expect(selection()).toEqual(["a"]);
  });

  it("does not bring a clip back into the selection that went away during the box", async () => {
    const { editor, addClip, at, store, selection } = await setup();
    addClip("a", 1, 1);
    addClip("b", 4, 1);
    editor.press(at(4.5));
    editor.release(at(4.5));
    const shift = { shift: true };
    editor.press(at(3, undefined, shift));
    editor.drag(at(3.5, undefined, shift));
    expect(selection()).toEqual(["b"]);
    store.undo();
    editor.drag(at(3.6, undefined, shift));
    expect(selection()).toEqual([]);
    editor.release(at(3.6, undefined, shift));
    editor.deleteSelection();
    expect(editor.model?.boxes.size).toBe(1);
  });

  it("puts the selection back on Escape", async () => {
    const { editor, addClip, at, selection } = await setup();
    addClip("a", 1, 1);
    addClip("b", 4, 1);
    editor.press(at(1.5));
    editor.release(at(1.5));
    editor.press(at(3, undefined, { shift: true }));
    editor.drag(at(6, undefined, { shift: true }));
    expect(selection()).toEqual(["a", "b"]);
    editor.cancelDrag();
    expect(selection()).toEqual(["a"]);
  });

  it("forgets a clip that is gone", async () => {
    const { editor, addClip, store, selection } = await setup();
    addClip("a", 1, 1);
    editor.selectAll();
    store.undo();
    expect(selection()).toEqual([]);
  });

  it("selects everything, and nothing", async () => {
    const { editor, addClip, selection } = await setup();
    addClip("a", 1, 1);
    addClip("b", 3, 1);
    editor.selectAll();
    expect(selection()).toEqual(["a", "b"]);
    editor.clearSelection();
    expect(selection()).toEqual([]);
  });
});

describe("moving", () => {
  it("does not move on a click", async () => {
    const { editor, addClip, at, clip, store } = await setup();
    addClip("a", 2, 2);
    const revision = store.revision;
    editor.press(at(3));
    editor.release(at(3));
    expect(clip("a").start).toBe("2");
    expect(store.revision).toBe(revision);
  });

  it("does not move when the hand shakes a little", async () => {
    const { editor, addClip, at, clip } = await setup();
    addClip("a", 2, 2);
    const press = at(3);
    editor.press(press);
    editor.drag({ ...press, x: press.x + 2 });
    editor.release({ ...press, x: press.x + 2 });
    expect(clip("a").start).toBe("2");
  });

  it("does not touch the project until the drag ends", async () => {
    const { editor, addClip, at, clip, store } = await setup();
    addClip("a", 2, 2);
    const revision = store.revision;
    editor.press(at(3));
    editor.drag(at(6));
    expect(clip("a").start).toBe("2");
    expect(store.revision).toBe(revision);
    expect(editor.preview?.clips?.get("a")?.start).toBeCloseTo(5, 1);
    editor.release(at(6));
    expect(store.revision).toBe(revision + 1);
  });

  it("says that clips are on the move, not that an edge of one is trimmed", async () => {
    const { editor, addClip, at } = await setup();
    addClip("a", 2, 2);
    editor.press(at(3));
    expect(editor.isMovingClips).toBe(false);
    editor.drag(at(6));
    expect(editor.isMovingClips).toBe(true);
    editor.cancelDrag();
    const edge = { ...at(4), x: at(4).x - 2 };
    editor.press(edge);
    editor.drag(at(5));
    expect(editor.preview?.clips?.get("a")?.end).toBeGreaterThan(4.5);
    expect(editor.isMovingClips).toBe(false);
  });

  it("lands on a frame", async () => {
    const { addClip, at, clip, drag, editor } = await setup();
    editor.toggleSnapping();
    addClip("a", 2, 2);
    drag(at(3), at(5.51));
    expect(clip("a").start).toBe("4.5");
  });

  it("keeps the point it was grabbed at under the mouse", async () => {
    const { addClip, at, clip, drag } = await setup();
    addClip("a", 2, 2);
    drag(at(3.5), at(6.5));
    expect(clip("a").start).toBe("5");
  });

  it("stays exact where a frame has no finite decimal", async () => {
    const { addClip, at, clip, drag, editor } = await setup();
    editor.toggleSnapping();
    addClip("a", 0, 2);
    drag(at(1), at(2.034));
    expect(clip("a").start).toBe("31/30");
  });

  it("is one step to undo", async () => {
    const { addClip, at, clip, drag, store } = await setup();
    addClip("a", 2, 2);
    drag(at(3), at(6));
    store.undo();
    expect(clip("a").start).toBe("2");
    store.redo();
    expect(clip("a").start).toBe("5");
  });

  it("writes nothing when the clip ends up where it was", async () => {
    const { addClip, at, drag, store } = await setup();
    addClip("a", 2, 2);
    const revision = store.revision;
    drag(at(3), at(3.001));
    expect(store.revision).toBe(revision);
  });

  it("stops at the start of the timeline", async () => {
    const { addClip, at, clip, drag } = await setup();
    addClip("a", 2, 2);
    const from = at(3);
    drag(from, { ...from, x: from.x - 5000 });
    expect(clip("a").start).toBe("0");
  });

  it("stops a group when its first clip gets to the start", async () => {
    const { editor, addClip, at, clip, drag } = await setup();
    addClip("a", 1, 1);
    addClip("b", 4, 1);
    editor.selectAll();
    const from = at(4.5);
    drag(from, { ...from, x: from.x - 5000 });
    expect(clip("a").start).toBe("0");
    expect(clip("b").start).toBe("3");
  });

  it("leaves everything as it was on Escape", async () => {
    const { editor, addClip, at, clip, store } = await setup();
    addClip("a", 2, 2);
    const revision = store.revision;
    editor.press(at(3));
    editor.drag(at(6));
    expect(editor.cancelDrag()).toBe(true);
    expect(editor.preview).toBeUndefined();
    editor.release(at(6));
    expect(clip("a").start).toBe("2");
    expect(store.revision).toBe(revision);
  });

  it("forgets a drag when the panel goes behind another tab", async () => {
    const { editor, addClip, at, clip } = await setup();
    addClip("a", 2, 2);
    editor.press(at(3));
    editor.drag(at(6));
    editor.setViewport(0, 0);
    expect(editor.isDragging).toBe(false);
    expect(editor.preview).toBeUndefined();
    editor.setViewport(WIDTH, HEIGHT);
    editor.release(at(9));
    expect(clip("a").start).toBe("2");
  });

  it("does not finish an old drag with a new press", async () => {
    const { editor, addClip, at, clip } = await setup();
    addClip("a", 2, 2);
    editor.press(at(3));
    editor.drag(at(6));
    editor.press(at(8));
    expect(editor.preview).toBeUndefined();
    editor.release(at(8));
    expect(clip("a").start).toBe("2");
  });

  it("gives up when the clip goes away during the drag", async () => {
    const { editor, addClip, at, store, commandFailed } = await setup();
    addClip("a", 2, 2);
    editor.press(at(3));
    editor.drag(at(6));
    store.undo();
    expect(editor.preview).toBeUndefined();
    expect(editor.isDragging).toBe(false);
    editor.release(at(6));
    expect(commandFailed).not.toHaveBeenCalled();
  });

  describe("snapping", () => {
    it("sticks the start to the end of another clip, exactly", async () => {
      const { addClip, at, clip, drag } = await setup();
      addClip("a", 1, "1001/300");
      addClip("b", 6, 1);
      const end = 1 + 1001 / 300;
      const from = at(6.5);
      drag(from, { ...from, x: at(end + 0.5).x + 3 });
      expect(clip("b").start).toBe(formatTime(clipEnd(clip("a"))));
    });

    it("sticks the end too", async () => {
      const { addClip, at, clip, drag } = await setup();
      addClip("a", 6, 1);
      addClip("b", 1, 2);
      const from = at(1.5);
      drag(from, { ...from, x: at(4.5).x + 4 });
      expect(clip("b").start).toBe("4");
    });

    it("sticks to the playhead and the ends of the timeline", async () => {
      const { editor, addClip, at, clip, drag } = await setup();
      addClip("a", 1, 2);
      editor.seek(150);
      const from = at(1.5);
      drag(from, { ...from, x: at(5.5).x + 3 });
      expect(clip("a").start).toBe("5");
      const again = at(5.5);
      drag(again, { ...again, x: at(8.5).x + 3 });
      expect(clip("a").start).toBe("8");
    });

    it("shows a line where it snapped", async () => {
      const { editor, addClip, at } = await setup();
      addClip("a", 1, 2);
      addClip("b", 6, 1);
      editor.press(at(6.5));
      editor.drag(at(3.51));
      expect(editor.preview?.snap).toBe(3);
      editor.release(at(3.51));
    });

    it("shows the line at the end of the clip when that is what snapped", async () => {
      const { editor, addClip, at } = await setup();
      addClip("a", 6, 1);
      addClip("b", 1, 2);
      editor.press(at(1.5));
      editor.drag(at(4.51));
      expect(editor.preview?.snap).toBe(6);
      editor.release(at(4.51));
    });

    it("lets go with Alt held", async () => {
      const { addClip, at, clip, drag, editor } = await setup();
      addClip("a", 1, 2);
      addClip("b", 6, 1);
      const from = at(6.5);
      const to = { ...at(3.55), alt: true };
      drag(from, to);
      expect(clip("b").start).not.toBe("3");
      expect(editor.preview).toBeUndefined();
    });

    it("can be turned off", async () => {
      const { addClip, at, clip, drag, editor } = await setup();
      editor.toggleSnapping();
      addClip("a", 1, 2);
      addClip("b", 6, 1);
      drag(at(6.5), at(3.55));
      expect(clip("b").start).not.toBe("3");
    });

    it("reaches further when zoomed out, and the same on the screen", async () => {
      const { editor, addClip, at, clip, drag } = await setup();
      addClip("a", 1, 2);
      addClip("b", 6, 1);
      editor.zoomAround(0, 8);
      const from = at(6.5);
      drag(from, { ...from, x: at(3.5).x + 20 });
      expect(clip("b").start).not.toBe("3");
    });
  });

  describe("across tracks", () => {
    const withSecondTrack = async () => {
      const context = await setup();
      context.store.execute({
        type: "track.add",
        params: { timeline: "main", id: "upper", kind: "video" },
      });
      return context;
    };

    it("moves to another track of its kind", async () => {
      const { addClip, at, clip, drag } = await withSecondTrack();
      addClip("a", 2, 2);
      drag(at(3), at(3, "upper"));
      expect(clip("a").track).toBe("upper");
      expect(clip("a").start).toBe("2");
    });

    it("does not go to a track of another kind", async () => {
      const { addClip, at, clip, drag, audio, video } = await setup();
      addClip("a", 2, 2);
      drag(at(3), at(6, audio));
      expect(clip("a").track).toBe(video);
      expect(clip("a").start).toBe("5");
    });

    it("does not go to a locked track, and still moves along its own", async () => {
      const { addClip, at, clip, drag, editor, video, commandFailed } = await withSecondTrack();
      addClip("a", 2, 2);
      editor.updateTrack("upper", { locked: true });
      drag(at(3), at(6, "upper"));
      expect(clip("a").track).toBe(video);
      expect(clip("a").start).toBe("5");
      expect(commandFailed).not.toHaveBeenCalled();
    });

    it("leaves selected clips of a locked track behind", async () => {
      const { editor, addClip, at, clip, drag, commandFailed } = await withSecondTrack();
      addClip("a", 1, 1);
      addClip("b", 1, 1, "upper");
      editor.selectAll();
      editor.updateTrack("upper", { locked: true });
      drag(at(1.5), at(3.5));
      expect(clip("a").start).toBe("3");
      expect(clip("b").start).toBe("1");
      expect(commandFailed).not.toHaveBeenCalled();
    });

    it("moves clips of several tracks together, keeping the distance between them", async () => {
      const { editor, addClip, at, clip, drag, video } = await withSecondTrack();
      addClip("a", 1, 1);
      addClip("b", 3, 1, "upper");
      editor.selectAll();
      drag(at(1.5), at(2.5));
      expect(clip("a").start).toBe("2");
      expect(clip("b").start).toBe("4");
      expect(clip("a").track).toBe(video);
      expect(clip("b").track).toBe("upper");
    });

    it("does not let a group fall off the last track", async () => {
      const { editor, addClip, at, clip, drag, video } = await withSecondTrack();
      addClip("a", 1, 1);
      addClip("b", 3, 1, "upper");
      editor.selectAll();
      drag(at(1.5), at(1.5, "upper"));
      expect(clip("a").track).toBe(video);
      expect(clip("b").track).toBe("upper");
    });

    it("moves a picture and a sound together, each on its own kind of track", async () => {
      const { editor, addClip, at, clip, drag, audio } = await withSecondTrack();
      addClip("a", 1, 1);
      addClip("s", 1, 1, audio);
      editor.selectAll();
      drag(at(1.5), at(2.5, "upper"));
      expect(clip("a").track).toBe("upper");
      expect(clip("s").track).toBe(audio);
      expect(clip("s").start).toBe("2");
    });
  });

  describe("onto other clips, with overwriting on", () => {
    it("shows what would be overwritten", async () => {
      const { editor, addClip, at } = await setup();
      editor.toggleOverwriting();
      addClip("a", 0, 5);
      addClip("b", 7, 2);
      editor.press(at(8));
      editor.drag(at(5));
      const covered = editor.preview?.covered ?? [];
      expect(covered).toHaveLength(1);
      expect(covered[0]?.from).toBeCloseTo(4, 1);
      expect(covered[0]?.to).toBeCloseTo(5, 1);
      editor.release(at(5));
    });

    it("overwrites when dropped, in one step", async () => {
      const { addClip, at, clip, drag, store, editor } = await setup();
      editor.toggleOverwriting();
      addClip("a", 0, 5);
      addClip("b", 7, 2);
      drag(at(8), at(5));
      expect(clip("a").duration).toBe("4");
      store.undo();
      expect(clip("a").duration).toBe("5");
      expect(clip("b").start).toBe("7");
    });

    it("does not count the clips that move along", async () => {
      const { editor, addClip, at, clip, drag } = await setup();
      editor.toggleOverwriting();
      addClip("a", 1, 2);
      addClip("b", 3, 2);
      editor.selectAll();
      editor.press(at(2));
      editor.drag(at(2.5));
      expect(editor.preview?.covered).toEqual([]);
      editor.release(at(2.5));
      drag(at(3), at(3));
      expect(clip("a").duration).toBe("2");
      expect(clip("b").duration).toBe("2");
    });
  });

  describe("onto other clips, as it is by default", () => {
    it("leaves them alone and goes to the nearest free place, touching exactly", async () => {
      const { addClip, at, clip, drag, editor } = await setup();
      editor.toggleSnapping();
      addClip("a", 0, "1001/300");
      addClip("b", 7, 1);
      // Right on a clip it would go on a new track: here only its start is over it.
      drag(at(7.9), at(3.4));
      expect(clip("a").duration).toBe("1001/300");
      expect(clip("b").start).toBe("1001/300");
    });

    it("goes to the other side when that is closer", async () => {
      const { addClip, at, clip, drag, editor } = await setup();
      editor.toggleSnapping();
      addClip("a", 3, 2);
      addClip("b", 7, 1);
      drag(at(7.1), at(2.8));
      expect(clip("b").start).toBe("2");
      expect(clip("a").start).toBe("3");
    });

    it("does not go in front of the start of the timeline", async () => {
      const { addClip, at, clip, drag, editor } = await setup();
      editor.toggleSnapping();
      addClip("a", 0, 5);
      addClip("b", 7, 3);
      drag(at(9.9), at(5.1));
      expect(clip("b").start).toBe("5");
    });

    it("jumps over a gap that is too small", async () => {
      const { addClip, at, clip, drag, editor } = await setup();
      editor.toggleSnapping();
      addClip("a", 0, 2);
      addClip("c", 3, 2);
      addClip("b", 8, 2);
      drag(at(9), at(2.5));
      expect(clip("b").start).toBe("5");
      expect(clip("c").start).toBe("3");
    });

    it("finds a place for a whole group", async () => {
      const { editor, addClip, at, clip, drag, audio } = await setup();
      editor.toggleSnapping();
      addClip("a", 6, 1);
      addClip("s", 8, 1, audio);
      addClip("blocker", 1, 2, audio);
      editor.selectOnly("a");
      editor.press(at(8.5, audio, { shift: true }));
      editor.release(at(8.5, audio, { shift: true }));
      expect([...editor.getSnapshot().selection].toSorted()).toEqual(["a", "s"]);
      drag(at(6.5), at(1.5));
      // The sound would land on the blocker, so the whole group stops behind it.
      expect(clip("s").start).toBe("3");
      expect(clip("a").start).toBe("1");
    });

    it("shows where it would land, and marks nothing as covered", async () => {
      const { editor, addClip, at } = await setup();
      editor.toggleSnapping();
      addClip("a", 0, 5);
      addClip("b", 7, 1);
      editor.press(at(7.9));
      editor.drag(at(5.1));
      expect(editor.preview?.clips?.get("b")?.start).toBe(5);
      expect(editor.preview?.covered).toEqual([]);
      expect(editor.preview?.snap).toBe(5);
      expect(editor.preview?.besides).toBeUndefined();
      editor.release(at(5.1));
    });

    it("works on another track too", async () => {
      const { addClip, at, clip, drag, editor, store } = await setup();
      editor.toggleSnapping();
      store.execute({
        type: "track.add",
        params: { timeline: "main", id: "upper", kind: "video" },
      });
      addClip("a", 0, 5, "upper");
      addClip("b", 7, 1);
      drag(at(7.9), at(5.1, "upper"));
      expect(clip("b").track).toBe("upper");
      expect(clip("b").start).toBe("5");
    });
  });

  describe("back to where it came from", () => {
    it("sticks there, and that takes the move back", async () => {
      const { editor, addClip, at, store, clip } = await setup();
      addClip("a", 2, 2);
      const revision = store.revision;
      const from = at(3);
      editor.press(from);
      editor.drag(at(6));
      const back = { ...from, x: from.x + 6 };
      editor.drag(back);
      expect(editor.preview?.snap).toBe(2);
      editor.release(back);
      expect(store.revision).toBe(revision);
      expect(clip("a").start).toBe("2");
      expect(store.canUndo).toBe(true);
    });

    it("works for an edge as well", async () => {
      const { editor, addClip, at, store } = await setup();
      addClip("a", 2.01, 2);
      const revision = store.revision;
      const press = { ...at(4.01), x: at(4.01).x - 1 };
      editor.press(press);
      editor.drag({ ...press, x: press.x - 60 });
      editor.drag({ ...press, x: press.x + 5 });
      editor.release({ ...press, x: press.x + 5 });
      expect(store.revision).toBe(revision);
    });

    it("needs snapping", async () => {
      const { editor, addClip, at, clip, drag } = await setup();
      editor.toggleSnapping();
      addClip("a", 2, 2);
      const from = at(3);
      drag(from, { ...from, x: from.x + 6 });
      expect(clip("a").start).not.toBe("2");
    });
  });

  describe("with Ctrl held", () => {
    const ctrl = { mod: true };

    it("leaves the clip where it is and makes a copy, which gets selected", async () => {
      const { addClip, at, clip, drag, main, selection, store } = await setup();
      addClip("a", 1, 2, undefined, { name: "原来的" });
      drag(at(2, undefined, ctrl), at(6, undefined, ctrl));
      expect(clip("a").start).toBe("1");
      const copy = Object.values(main().clips).find(({ id }) => id !== "a");
      expect(copy?.start).toBe("5");
      expect(copy?.name).toBe("原来的");
      expect(selection()).toEqual([copy?.id]);
      store.undo();
      expect(Object.keys(main().clips)).toEqual(["a"]);
    });

    it("shows the copy, and the clip stays bright", async () => {
      const { editor, addClip, at } = await setup();
      addClip("a", 1, 2);
      editor.press(at(2, undefined, ctrl));
      editor.drag(at(6, undefined, ctrl));
      expect(editor.preview?.copying).toBe(true);
      editor.cancelDrag();
    });

    it("does not land on the clip it came from", async () => {
      const { addClip, at, drag, main } = await setup();
      addClip("a", 1, 2);
      // Off the clip: right on it, the copy goes on a new track.
      drag(at(2.9, undefined, ctrl), at(3.1, undefined, ctrl));
      const copy = Object.values(main().clips).find(({ id }) => id !== "a");
      expect(copy?.start).toBe("3");
    });

    it("copies a group, and copies that were linked stay linked to each other", async () => {
      const { editor, addClip, at, drag, main, audio } = await setup();
      addClip("a", 1, 1, undefined, { link: "pair" });
      addClip("b", 1, 1, audio, { link: "pair" });
      editor.selectAll();
      drag(at(1.5, undefined, ctrl), at(5.5, undefined, ctrl));
      const copies = Object.values(main().clips).filter(({ id }) => !["a", "b"].includes(id));
      expect(copies).toHaveLength(2);
      expect(copies[0]?.link).toBe(copies[1]?.link);
      expect(copies[0]?.link).not.toBe("pair");
    });

    it("still adds to the selection on a click, and takes away from it", async () => {
      const { editor, addClip, at, selection } = await setup();
      addClip("a", 1, 1);
      addClip("b", 3, 1);
      const click = (pointer: Pointer) => {
        editor.press(pointer);
        editor.release(pointer);
      };
      click(at(1.5));
      click(at(3.5, undefined, ctrl));
      expect(selection()).toEqual(["a", "b"]);
      click(at(1.5, undefined, ctrl));
      expect(selection()).toEqual(["b"]);
    });
  });

  it("makes the timeline longer when dropped past the end", async () => {
    const { addClip, at, clip, drag, editor, main } = await setup();
    addClip("a", 8, 2);
    const from = at(9);
    drag(from, { ...from, x: at(14).x });
    expect(clip("a").start).toBe("13");
    expect(Object.values(main().sections)[0]?.duration).toBe("15");
    expect(editor.model?.duration).toBe(15);
  });

  it("stays where it is when something is dropped past the end", async () => {
    const { editor, addClip, at } = await setup();
    addClip("a", 8, 2);
    editor.zoomAround(0, 4);
    editor.setScroll(1e9, 0);
    const from = at(9);
    editor.press({ ...from, x: 10 });
    const far = { ...from, x: WIDTH - 10 };
    editor.drag(far);
    for (let step = 0; step < 30; step++) editor.scrollDuringDrag(far, 100, 0);
    const scrolled = editor.scrollX;
    editor.release(far);
    expect(editor.scrollX).toBe(scrolled);
  });

  it("leaves room to scroll while something is dragged past the end", async () => {
    const { editor, addClip, at } = await setup();
    addClip("a", 8, 2);
    const before = editor.contentWidth;
    const from = at(9);
    editor.press(from);
    editor.drag({ ...from, x: at(30).x });
    expect(editor.contentWidth).toBeGreaterThan(before);
    editor.release({ ...from, x: at(30).x });
  });

  it("keeps a drag going while the view scrolls", async () => {
    const { editor, addClip, at, clip } = await setup();
    addClip("a", 1, 1);
    editor.zoomAround(0, 2);
    const press = at(1.5);
    editor.press(press);
    const edge = { ...press, x: WIDTH - 1 };
    editor.drag(edge);
    const before = editor.preview?.clips?.get("a")?.start as number;
    editor.scrollDuringDrag(edge, 100, 0);
    expect(editor.preview?.clips?.get("a")?.start).toBeGreaterThan(before);
    editor.release(edge);
    expect(Number(clip("a").start)).toBeCloseTo(editor.timeAt(WIDTH - 1) - 0.5, 1);
  });

  it("shows what it did before when a drag goes on somewhere else", async () => {
    const { editor, addClip, at, clip } = await setup();
    addClip("a", 1, 1);
    editor.zoomAround(0, 2);
    const view = { scrollX: editor.scrollX, scrollY: editor.scrollY };
    const press = at(1.5);
    editor.press(press);
    const edge = { ...press, x: WIDTH - 1 };
    editor.drag(edge);
    editor.scrollDuringDrag(edge, 100, 0);
    expect(editor.scrollX).toBeGreaterThan(view.scrollX);
    editor.dragBackTo(press, view);
    expect(editor.scrollX).toBe(view.scrollX);
    editor.cancelDrag();
    expect(editor.scrollX).toBe(view.scrollX);
    expect(clip("a").start).toBe("1");
  });

  it("scrolls through the rows for a clip, and not for the playhead", async () => {
    const { editor, addClip, at, onRuler, store } = await setup();
    for (let index = 0; index < 12; index++) {
      store.execute({ type: "track.add", params: { timeline: "main", kind: "video" } });
    }
    addClip("a", 1, 1);
    editor.setScroll(0, 100);
    const press = onRuler(1);
    editor.press(press);
    editor.scrollDuringDrag(press, 0, -50);
    expect(editor.scrollY).toBe(100);
    editor.release(press);
    const grab = at(1.5);
    editor.press(grab);
    editor.drag({ ...grab, y: grab.y - 20 });
    editor.scrollDuringDrag({ ...grab, y: grab.y - 20 }, 0, -50);
    expect(editor.scrollY).toBe(50);
    editor.cancelDrag();
  });

  it("does not move a clip on a locked track", async () => {
    const { editor, addClip, at, clip, drag, video, selection } = await setup();
    addClip("a", 2, 2);
    editor.updateTrack(video, { locked: true });
    drag(at(3), at(6));
    expect(clip("a").start).toBe("2");
    expect(selection()).toEqual([]);
  });

  it("says so when another window changed something it cannot work with", async () => {
    const { editor, addClip, at, store, commandFailed } = await setup();
    addClip("a", 2, 2);
    editor.press(at(3));
    editor.drag(at(6));
    store.execute({
      type: "project.setTags",
      params: { tags: [{ name: "已发布", locked: true }] },
    });
    editor.release(at(6));
    expect(commandFailed).toHaveBeenCalledOnce();
  });
});

describe("onto another clip, with neither overwriting nor inserting", () => {
  /** A pointer in the upper or the lower half of a row. */
  const half = (
    editor: TimelineEditor,
    pointer: Pointer,
    track: string,
    side: "above" | "below",
  ): Pointer => {
    const row = editor.model?.rows.find(({ id }) => id === track);
    if (!row) throw new Error("no row");
    const part = side === "above" ? 0.25 : 0.75;
    return { ...pointer, y: RULER_HEIGHT - editor.scrollY + row.top + row.height * part };
  };
  const order = (main: () => { tracks: object }) =>
    orderedTracks(main() as never).map(({ id }) => id);
  const rowsOf = (editor: TimelineEditor) => editor.model?.rows.map(({ id }) => id) ?? [];
  const dragTo = (
    context: Awaited<ReturnType<typeof setup>>,
    from: Pointer,
    to: Pointer,
    check: () => void = () => {},
  ) => {
    const { editor } = context;
    editor.press(from);
    editor.drag({ ...from, x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 });
    editor.drag(to);
    check();
    editor.release(to);
  };

  it.each(["above", "below"] as const)(
    "goes on a new video track %s the one it lands on, at the time it lands",
    async (side) => {
      const context = await setup();
      const { editor, addClip, at, clip, video, audio, main } = context;
      editor.toggleSnapping();
      addClip("a", 0, 4);
      addClip("b", 6, 1);
      dragTo(context, at(6.5), half(editor, at(2), video, side), () => {
        const { preview } = editor;
        expect(preview?.besides).toEqual([{ key: video, row: video, side, kind: "video" }]);
        expect(preview?.clips?.get("b")).toMatchObject({ start: 1.5, end: 2.5, beside: video });
        expect(preview?.covered).toEqual([]);
      });
      const made = clip("b").track;
      expect(made).not.toBe(video);
      expect(clip("b").start).toBe("1.5");
      expect(clip("a")).toMatchObject({ track: video, start: "0" });
      // Pictures further back in the project show further up.
      expect(order(main)).toEqual(side === "above" ? [video, made, audio] : [made, video, audio]);
      const shown = rowsOf(editor);
      expect(shown.indexOf(made) - shown.indexOf(video)).toBe(side === "above" ? -1 : 1);
      expect(editor.preview).toBeUndefined();
    },
  );

  it.each(["above", "below"] as const)(
    "goes on a new sound track %s, as sound tracks show",
    async (side) => {
      const context = await setup();
      const { editor, addClip, at, clip, audio, main } = context;
      editor.toggleSnapping();
      addClip("s", 0, 4, audio);
      addClip("t", 6, 1, audio);
      dragTo(context, at(6.5, audio), half(editor, at(2, audio), audio, side));
      const made = clip("t").track;
      expect(made).not.toBe(audio);
      expect(main().tracks[made]?.kind).toBe("audio");
      const shown = rowsOf(editor);
      expect(shown.indexOf(made) - shown.indexOf(audio)).toBe(side === "above" ? -1 : 1);
      expect(order(main).indexOf(made) - order(main).indexOf(audio)).toBe(
        side === "above" ? -1 : 1,
      );
    },
  );

  it.each(["above", "below"] as const)("goes on a new caption track %s", async (side) => {
    const context = await setup();
    const { editor, at, clip, main, store } = context;
    editor.toggleSnapping();
    store.execute({
      type: "track.add",
      params: { timeline: "main", id: "words", kind: "caption" },
    });
    const caption = { kind: "text", text: "字幕" };
    for (const [id, start] of [
      ["w", 0],
      ["x", 6],
    ] as const) {
      store.execute({
        type: "clip.add",
        params: {
          timeline: "main",
          track: "words",
          id,
          start: String(start),
          duration: id === "w" ? "4" : "1",
          source: caption,
        },
      });
    }
    dragTo(context, at(6.5, "words"), half(editor, at(2, "words"), "words", side));
    const made = clip("x").track;
    expect(main().tracks[made]?.kind).toBe("caption");
    const shown = rowsOf(editor);
    expect(shown.indexOf(made) - shown.indexOf("words")).toBe(side === "above" ? -1 : 1);
  });

  it("goes to the nearest free place where only its ends are over others", async () => {
    const context = await setup();
    const { editor, addClip, at, clip, video, main } = context;
    editor.toggleSnapping();
    addClip("a", 0, 4);
    addClip("b", 6, 1);
    const tracks = order(main).length;
    dragTo(context, at(6.9), half(editor, at(4.2), video, "above"), () => {
      expect(editor.preview?.besides).toBeUndefined();
    });
    expect(clip("b")).toMatchObject({ track: video, start: "4" });
    expect(order(main)).toHaveLength(tracks);
  });

  it("covers or goes in as before with overwriting, inserting or Shift", async () => {
    for (const how of ["overwrite", "insert", "shift"] as const) {
      const context = await setup();
      const { editor, addClip, at, clip, video, main } = context;
      editor.toggleSnapping();
      if (how === "overwrite") editor.toggleOverwriting();
      if (how === "insert") editor.toggleInserting();
      addClip("a", 0, 4);
      addClip("b", 6, 1);
      const tracks = order(main).length;
      const keys = how === "shift" ? { shift: true } : {};
      dragTo(context, at(6.5, video, keys), half(editor, at(2, video, keys), video, "above"), () =>
        expect(editor.preview?.besides, how).toBeUndefined(),
      );
      expect(clip("b"), how).toMatchObject({ track: video, start: "1.5" });
      expect(order(main), how).toHaveLength(tracks);
    }
  });

  it("puts a copy made with Ctrl right on its original on a new track", async () => {
    const context = await setup();
    const { editor, addClip, at, clip, video, main } = context;
    editor.toggleSnapping();
    addClip("a", 1, 2);
    const ctrl = { mod: true };
    dragTo(context, at(2, video, ctrl), half(editor, at(2.5, video, ctrl), video, "above"));
    const copy = Object.values(main().clips).find(({ id }) => id !== "a");
    expect(copy?.track).not.toBe(video);
    expect(copy?.start).toBe("1.5");
    expect(clip("a")).toMatchObject({ track: video, start: "1" });
  });

  it("makes one new track for each row whose clips land on others, on the same side", async () => {
    const context = await setup();
    const { editor, addClip, at, clip, video, store, main } = context;
    editor.toggleSnapping();
    store.execute({ type: "track.add", params: { timeline: "main", id: "up", kind: "video" } });
    store.execute({ type: "track.add", params: { timeline: "main", id: "top", kind: "video" } });
    addClip("a", 0, 4);
    addClip("u", 0, 4, "up");
    addClip("b", 6, 1);
    addClip("c", 6, 1, "up");
    editor.selectOnly("b");
    editor.press(at(6.5, "up", { shift: true }));
    editor.release(at(6.5, "up", { shift: true }));
    // Both land on clips: each gets a new track right above its row.
    dragTo(context, at(6.5), half(editor, at(2), video, "above"), () =>
      expect(editor.preview?.besides?.map(({ row }) => row).toSorted()).toEqual(
        [video, "up"].toSorted(),
      ),
    );
    const shown = rowsOf(editor);
    expect(shown.indexOf(clip("b").track)).toBe(shown.indexOf(video) - 1);
    expect(shown.indexOf(clip("c").track)).toBe(shown.indexOf("up") - 1);
    // Picture over picture as before: c is still in front of b.
    expect(shown.indexOf(clip("c").track)).toBeLessThan(shown.indexOf(clip("b").track));
    expect(order(main)).toHaveLength(6);
  });

  it("makes a new track only for the clips that land on others", async () => {
    const context = await setup();
    const { editor, addClip, at, clip, video, store } = context;
    editor.toggleSnapping();
    store.execute({ type: "track.add", params: { timeline: "main", id: "up", kind: "video" } });
    addClip("a", 0, 4);
    addClip("b", 6, 1);
    addClip("c", 8, 1, "up");
    editor.selectOnly("b");
    editor.press(at(8.5, "up", { shift: true }));
    editor.release(at(8.5, "up", { shift: true }));
    dragTo(context, at(6.5), half(editor, at(2), video, "below"));
    expect(clip("b").track).not.toBe(video);
    expect(clip("c")).toMatchObject({ track: "up", start: "3.5" });
  });

  it("takes a sound that goes along to a new track only where it lands on another", async () => {
    const context = await setup();
    const { editor, addClip, at, clip, video, audio } = context;
    editor.toggleSnapping();
    addClip("a", 0, 4);
    addClip("v", 6, 1, video, { link: "pair" });
    addClip("s", 6, 1, audio, { link: "pair" });
    dragTo(context, at(6.5), half(editor, at(2), video, "above"));
    expect(clip("v").track).not.toBe(video);
    expect(clip("s")).toMatchObject({ track: audio, start: "1.5" });
  });

  it("takes along the track it emptied, in the same step, which one undo brings back", async () => {
    const context = await setup();
    const { editor, addClip, at, clip, video, store, main } = context;
    store.setTidying({ emptyTracks: true });
    editor.toggleSnapping();
    store.execute({ type: "track.add", params: { timeline: "main", id: "up", kind: "video" } });
    addClip("a", 0, 4);
    addClip("b", 6, 1, "up");
    const before = store.getState();
    dragTo(context, at(6.5, "up"), half(editor, at(2), video, "above"));
    expect(main().tracks["up"]).toBeUndefined();
    expect(main().tracks[clip("b").track]).toBeDefined();
    expect(store.undo().ok).toBe(true);
    expect(store.getState()).toEqual(before);
  });

  it("lets go of a drag when the track it would go to goes away", async () => {
    const context = await setup();
    const { editor, addClip, at, video, store, main } = context;
    editor.toggleSnapping();
    store.execute({ type: "track.add", params: { timeline: "main", id: "up", kind: "video" } });
    addClip("a", 0, 4, "up");
    addClip("b", 6, 1);
    editor.press(at(6.5));
    editor.drag(half(editor, at(2, "up"), "up", "above"));
    expect(editor.preview?.besides).toHaveLength(1);
    store.execute({ type: "track.remove", params: { timeline: "main", track: "up" } });
    expect(editor.preview).toBeUndefined();
    const before = store.getState();
    editor.release(at(2, video));
    expect(store.getState()).toBe(before);
    expect(main().clips["b"]?.start).toBe("6");
  });

  describe("from elsewhere", () => {
    const withFilm = async () => {
      const context = await setup();
      context.store.execute({
        type: "asset.add",
        params: {
          id: "film",
          asset: {
            path: "assets/film",
            name: "影片",
            kind: "video",
            info: { duration: "2", hasAudio: true },
          },
        },
      });
      context.editor.toggleSnapping();
      return context;
    };

    it("shows a new track where it is dropped on a clip, and puts the picture there", async () => {
      const context = await withFilm();
      const { editor, addClip, at, video, audio, main } = context;
      addClip("a", 0, 4);
      const pointer = half(editor, at(1), video, "above");
      editor.showDrop(pointer, [{ kind: "asset", id: "film" }]);
      const { preview } = editor;
      expect(preview?.besides).toEqual([{ key: video, row: video, side: "above", kind: "video" }]);
      expect(
        preview?.adding?.map(({ kind, row, beside, start }) => [kind, row, beside, start]),
      ).toEqual([
        ["video", undefined, video, 1],
        ["audio", audio, undefined, 1],
      ]);
      editor.showDrop(undefined);
      const added = editor.addMedia({ kind: "asset", id: "film" }, editor.dropPlaceAt(pointer));
      expect(added?.tracks).toEqual([
        { kind: "video", number: 2 },
        { kind: "audio", number: 1 },
      ]);
      const [picture, sound] = (added?.clips ?? []).map((id) => main().clips[id]);
      expect(picture?.track).not.toBe(video);
      expect(picture?.start).toBe("1");
      expect(sound?.track).toBe(audio);
      const shown = rowsOf(editor);
      expect(shown.indexOf(picture?.track as string)).toBe(shown.indexOf(video) - 1);
    });

    it("goes below where dropped on the lower half, and numbers the track by where it is", async () => {
      const context = await withFilm();
      const { editor, addClip, at, video, main } = context;
      addClip("a", 0, 4);
      const added = editor.addMedia(
        { kind: "asset", id: "film", only: "video" },
        editor.dropPlaceAt(half(editor, at(1), video, "below")),
      );
      expect(added?.tracks).toEqual([{ kind: "video", number: 1 }]);
      const picture = main().clips[added?.clips[0] as string];
      expect(order(main)[0]).toBe(picture?.track);
    });

    it("goes after what is there where dropped between clips", async () => {
      const context = await withFilm();
      const { editor, addClip, at, video, main } = context;
      addClip("a", 0, 4);
      addClip("b", 5, 4);
      const pointer = half(editor, at(4.5), video, "above");
      editor.showDrop(pointer, [{ kind: "asset", id: "film", only: "video" }]);
      expect(editor.preview?.besides).toBeUndefined();
      const added = editor.addMedia(
        { kind: "asset", id: "film", only: "video" },
        editor.dropPlaceAt(pointer),
      );
      expect(main().clips[added?.clips[0] as string]).toMatchObject({ track: video, start: "9" });
    });
  });
});

describe("transitions at the edges of clips", () => {
  /** Near the top of a track, where the blocks of transitions and their handles are. */
  const near = (editor: TimelineEditor, pointer: Pointer, track: string, by = 0): Pointer => {
    const row = editor.model?.rows.find(({ id }) => id === track);
    if (!row) throw new Error("no row");
    return { ...pointer, x: pointer.x + by, y: RULER_HEIGHT - editor.scrollY + row.top + 4 };
  };
  const seconds = (time: string | undefined) =>
    time === undefined ? 0 : toSeconds(parseTime(time));
  const exactly = (length: number) => parseTime(String(length));
  const fade = (duration: string) => ({ type: "fade", duration });
  const clicker = (editor: TimelineEditor) => (pointer: Pointer) => {
    editor.press(pointer);
    editor.release(pointer);
  };

  it("have handles at the top corners where each ends, and the edges keep the rest", async () => {
    const { editor, addClip, at, video } = await setup();
    addClip("a", 2, 4, video, { exit: fade("1") });
    addClip("b", 7, 2, video, { enter: fade("0.5") });
    const handleAt = (pointer: Pointer) => {
      const found = editor.hitAt(pointer);
      return found.kind === "clip" ? found.handle : "none";
    };
    // Only an edge with a transition has one: they come from the transitions tab.
    expect(handleAt(near(editor, at(2), video, 2))).toBeUndefined();
    expect(handleAt(near(editor, at(7.5), video))).toBe("enter");
    expect(handleAt(near(editor, at(5), video))).toBe("exit");
    expect(handleAt(near(editor, at(6), video, -2))).toBeUndefined();
    expect(handleAt(at(2))).toBeUndefined();
    expect(editor.hover(near(editor, at(7.5), video))).toBe("col-resize");
    const lower = editor.hitAt({ ...at(2), x: at(2).x + 2 });
    expect(lower.kind === "clip" && lower.edge).toBe("start");
    const block = editor.hitAt(near(editor, at(5.5), video));
    expect(block.kind === "clip" && block.transition).toBe("exit");
  });

  it("change how long they are by their handle, by frames, in one step of undo, and select it", async () => {
    const { editor, store, addClip, at, clip, drag, selection, video } = await setup();
    addClip("a", 2, 4, video, { enter: fade("0.5"), exit: fade("0.5") });
    const from = near(editor, at(2.5), video);
    editor.press(from);
    editor.drag(near(editor, at(2.8), video));
    editor.drag(near(editor, at(3), video));
    expect(editor.preview?.transition).toEqual({ clip: "a", edge: "enter", seconds: 1 });
    expect(clip("a").enter).toEqual(fade("0.5"));
    editor.release(near(editor, at(3), video));
    expect(editor.preview).toBeUndefined();
    expect(clip("a").enter).toEqual(fade("1"));
    expect(editor.getSnapshot().transition).toEqual({ clip: "a", edge: "enter" });
    expect(selection()).toEqual([]);
    drag(near(editor, at(5.5), video), near(editor, at(4.5), video));
    expect(seconds(clip("a").exit?.duration)).toBe(1.5);
    expect(editor.getSnapshot().transition).toEqual({ clip: "a", edge: "exit" });
    store.undo();
    expect(clip("a").exit).toEqual(fade("0.5"));
    expect(seconds(clip("a").enter?.duration)).toBe(1);
    store.undo();
    expect(clip("a").enter).toEqual(fade("0.5"));
  });

  it("keep how they go when their handle is dragged", async () => {
    const { editor, addClip, at, clip, drag, video } = await setup();
    const curve = [0.42, 0, 0.58, 1];
    addClip("a", 2, 4, video, { enter: { ...fade("1"), curve } });
    drag(near(editor, at(3), video), near(editor, at(3.5), video));
    expect(clip("a").enter).toEqual({ ...fade("1.5"), curve });
  });

  it("stop at the other one, and back at the edge there is none", async () => {
    const { editor, addClip, at, clip, drag, video } = await setup();
    addClip("a", 2, 4, video, { enter: fade("0.5"), exit: fade("3") });
    drag(near(editor, at(2.5), video), near(editor, at(5.5), video));
    expect(seconds(clip("a").enter?.duration)).toBe(1);
    drag(near(editor, at(3), video), near(editor, at(1), video));
    expect(clip("a").enter).toBeUndefined();
    expect(clip("a").exit).toEqual(fade("3"));
  });

  it("are offered on sound, as fades of sound, and not on a locked track", async () => {
    const { editor, addClip, at, clip, video, audio } = await setup();
    addClip("a", 2, 4);
    addClip("s", 2, 4, audio);
    expect(editor.setTransitionLength("s", "enter", exactly(1))).toBe(true);
    expect(clip("s").enter).toEqual(fade("1"));
    const onSound = editor.hitAt(near(editor, at(3), audio, 2));
    expect(onSound.kind === "clip" && onSound.handle).toBe("enter");
    editor.updateTrack(video, { locked: true });
    const locked = editor.hitAt(near(editor, at(2), video, 2));
    expect(locked.kind === "clip" && locked.handle).toBeUndefined();
    expect(editor.setTransitionLength("a", "enter", exactly(1))).toBe(false);
    expect(clip("a").enter).toBeUndefined();
  });

  it("can be said in numbers, as far as the other one lets them go", async () => {
    const { editor, store, addClip, clip } = await setup();
    addClip("a", 2, 4, undefined, { enter: fade("1") });
    expect(editor.setTransitionLength("a", "exit", exactly(9))).toBe(true);
    expect(clip("a").exit).toEqual(fade("3"));
    // The same again changes nothing, and leaves nothing to undo.
    expect(editor.setTransitionLength("a", "exit", exactly(3))).toBe(false);
    expect(editor.setTransitionLength("a", "enter", exactly(0))).toBe(true);
    expect(clip("a").enter).toBeUndefined();
    store.undo();
    expect(clip("a").enter).toEqual(fade("1"));
  });

  it("are selected with a click on their block, instead of clips, and Delete takes one away", async () => {
    const { editor, store, addClip, at, clip, selection, video } = await setup();
    const click = clicker(editor);
    addClip("a", 2, 4, video, { enter: fade("1"), exit: fade("1") });
    click(at(4));
    expect(selection()).toEqual(["a"]);
    click(near(editor, at(2.4), video));
    expect(editor.getSnapshot().transition).toEqual({ clip: "a", edge: "enter" });
    expect(selection()).toEqual([]);
    expect(editor.canChangeSelection).toBe(true);
    editor.deleteSelection();
    expect(clip("a").enter).toBeUndefined();
    expect(clip("a").exit).toEqual(fade("1"));
    expect(clip("a")).toBeDefined();
    expect(editor.getSnapshot().transition).toBeUndefined();
    store.undo();
    expect(clip("a").enter).toEqual(fade("1"));
    click(near(editor, at(5.6), video));
    expect(editor.getSnapshot().transition).toEqual({ clip: "a", edge: "exit" });
    click(at(4));
    expect(editor.getSnapshot().transition).toBeUndefined();
    expect(selection()).toEqual(["a"]);
  });

  it("move their clip when dragged by their block, and a copy of it with the key held", async () => {
    const { editor, addClip, at, clip, drag, main, video, selection } = await setup();
    addClip("a", 2, 4, video, { enter: fade("2") });
    const block = (time: number) => near(editor, at(time), video, 0);
    // Below the reach of the handles, in the band of the block.
    const inBlock = (time: number) => ({ ...block(time), y: block(time).y + 9 });
    expect(editor.hitAt(inBlock(3))).toMatchObject({ kind: "clip", transition: "enter" });
    editor.selectTransition("a", "enter");
    editor.press(inBlock(3));
    editor.drag({ ...inBlock(4), x: (inBlock(3).x + inBlock(5).x) / 2 });
    expect(editor.preview?.marquee).toBeUndefined();
    editor.drag(inBlock(5));
    editor.release(inBlock(5));
    expect(clip("a").start).toBe("4");
    expect(clip("a").enter).toEqual(fade("2"));
    expect(selection()).toEqual(["a"]);
    drag(inBlock(5), { ...inBlock(9), mod: true });
    expect(clip("a").start).toBe("4");
    const copies = Object.values(main().clips).filter(({ id }) => id !== "a");
    expect(copies.map(({ start, enter }) => [start, enter])).toEqual([["8", fade("2")]]);
  });

  it("are chosen with a click on their block without the clip coming in between", async () => {
    const { editor, addClip, at, video } = await setup();
    addClip("a", 2, 4, video, { enter: fade("2") });
    const point = near(editor, at(3), video, 0);
    const inBlock = { ...point, y: point.y + 9 };
    editor.selectTransition("a", "enter");
    const seen: (TransitionChoice | undefined)[] = [];
    const stop = editor.subscribe(() => seen.push(editor.getSnapshot().transition));
    editor.press(inBlock);
    editor.release(inBlock);
    stop();
    expect(editor.getSnapshot().transition).toEqual({ clip: "a", edge: "enter" });
    expect(
      seen.every((choice) => choice !== undefined && "clip" in choice && choice.clip === "a"),
    ).toBe(true);
  });

  it("cannot be cut or copied: Delete takes one away, and copies go with clips", async () => {
    const { editor, addClip, video } = await setup();
    addClip("a", 2, 4, video, { enter: fade("1") });
    const actions = new ActionRegistry();
    const noKeys = {
      hasSelection: false,
      canChangeSelection: false,
      hasClipboard: false,
      nudge: () => {},
      deleteSelected: () => {},
      copySelected: () => {},
      cutSelected: () => {},
      clearSelection: () => {},
      paste: () => {},
    };
    registerTimelineActions(actions, editor, noKeys, () => {});
    const enabled = (id: string) => actions.get(`timeline.${id}`)?.enabled?.() !== false;
    editor.selectTransition("a", "enter");
    expect(editor.canChangeSelection).toBe(true);
    expect(editor.canCut).toBe(false);
    expect([enabled("cut"), enabled("copy"), enabled("delete")]).toEqual([false, false, true]);
    editor.selectOnly("a");
    expect(editor.canCut).toBe(true);
    expect([enabled("cut"), enabled("copy"), enabled("delete")]).toEqual([true, true, true]);
  });

  it("keep their handles for a finger once a pulled fade is what is selected", async () => {
    const { editor, addClip, at, video } = await setup();
    addClip("a", 2, 4, video, { enter: fade("1") });
    const handle = near(editor, at(3), video);
    editor.selectOnly("a");
    expect(editor.touchAt(handle)).toBe("grab");
    editor.selectTransition("a", "enter");
    expect(editor.touchAt(handle)).toBe("grab");
    // The middle of the clip is still for scrolling, as long as the clip itself is not selected.
    expect(editor.touchAt(at(4))).toBe("plain");
  });

  it("on a locked track can be looked at, not changed", async () => {
    const { editor, addClip, at, clip, video } = await setup();
    const click = clicker(editor);
    addClip("a", 2, 4, video, { enter: fade("1") });
    editor.updateTrack(video, { locked: true });
    click(near(editor, at(2.5), video));
    expect(editor.getSnapshot().transition).toEqual({ clip: "a", edge: "enter" });
    expect(editor.canChangeSelection).toBe(false);
    editor.deleteSelection();
    expect(clip("a").enter).toEqual(fade("1"));
  });

  it("are no longer selected once their clip is gone", async () => {
    const { editor, store, addClip } = await setup();
    addClip("a", 2, 4, undefined, { enter: fade("1") });
    editor.selectTransition("a", "enter");
    expect(editor.getSnapshot().transition).toEqual({ clip: "a", edge: "enter" });
    store.execute({ type: "clip.remove", params: { timeline: "main", clips: ["a"] } });
    expect(editor.getSnapshot().transition).toBeUndefined();
    editor.selectTransition("a", "exit");
    expect(editor.getSnapshot().transition).toBeUndefined();
  });
});

describe("transitions from their tab", () => {
  const pick = (type: string) => builtInPick(type) as TransitionPick;
  const fade = pick("fade");
  const push = pick("push");

  /** a and b one after the other, c alone, and a sound under them. */
  async function clips() {
    const context = await setup();
    const { addClip, video, audio } = context;
    addClip("a", 2, 3, video);
    addClip("b", 5, 3, video);
    addClip("c", 10, 3, video);
    addClip("s", 2, 3, audio);
    return context;
  }

  it("go where they are dropped: the first third comes in, the last goes out, the middle takes none", async () => {
    const { editor, at, main, store, audio } = await clips();
    expect(editor.transitionDropAt(at(10.5), fade)).toMatchObject({ kind: "edge", edge: "enter" });
    expect(editor.transitionDropAt(at(11.5), fade)).toBeUndefined();
    expect(editor.transitionDropAt(at(12.5), fade)).toMatchObject({ kind: "edge", edge: "exit" });
    // Sound takes none of pictures only, and what does not take it lights nothing up.
    expect(editor.showTransitionDrop(at(2.5, audio), push)).toBe(false);
    expect(editor.preview).toBeUndefined();
    expect(editor.showTransitionDrop(at(11.5), fade)).toBe(false);
    expect(editor.preview).toBeUndefined();
    expect(editor.showTransitionDrop(at(10.5), fade)).toBe(true);
    // What it would take of the clip lights up: as long as it comes, from the start.
    expect(editor.preview?.transitionDrop).toMatchObject({ start: 10, end: 10.5 });
    // The picture shows it there already, and the project has nothing of it.
    const tried = editor.tried;
    expect(tried?.state.timelines["main"]?.clips["c"]?.enter).toMatchObject({ type: "fade" });
    expect(tried?.seconds).toBeGreaterThan(10);
    expect(tried?.seconds).toBeLessThan(10.5);
    expect(main().clips["c"]?.enter).toBeUndefined();
    editor.showTransitionDrop(undefined);
    expect(editor.tried).toBeUndefined();
    expect(editor.showTransitionDrop(at(10.5), fade)).toBe(true);
    expect(editor.dropTransition(at(10.5), push)).toBe(true);
    expect(editor.preview).toBeUndefined();
    expect(main().clips["c"]?.enter).toEqual({ type: "push", duration: "0.5" });
    expect(editor.getSnapshot().transition).toEqual({ clip: "c", edge: "enter" });
    expect(editor.dropTransition(at(12.8), fade)).toBe(true);
    expect(main().clips["c"]?.exit).toEqual({ type: "fade", duration: "0.5" });
    store.undo();
    expect(main().clips["c"]?.exit).toBeUndefined();
    expect(main().clips["c"]?.enter).toBeDefined();
  });

  it("take the place of one where they are dropped on it, as long as it is, going as they go", async () => {
    const { editor, at, main, store, video, addClip } = await setup();
    const curve = [0.42, 0, 1, 1];
    addClip("a", 2, 6, video, { enter: { type: "fade", duration: "2.5", curve } });
    // On the block, past the first third.
    expect(editor.transitionDropAt(at(4.2), push)).toMatchObject({
      edge: "enter",
      replacing: true,
    });
    expect(editor.dropTransition(at(4.2), push)).toBe(true);
    expect(main().clips["a"]?.enter).toEqual({ type: "push", duration: "2.5" });
    addClip("b", 8, 2, video);
    store.execute({
      type: "join.add",
      params: { timeline: "main", id: "j", from: "a", to: "b", type: "fade", duration: "1", curve },
    });
    expect(editor.transitionDropAt(at(8.3), push)).toMatchObject({
      kind: "join",
      join: { id: "j" },
    });
    expect(editor.dropTransition(at(8.3), push)).toBe(true);
    expect(main().joins?.["j"]?.transition).toEqual({ type: "push", duration: "1" });
    expect(editor.getSnapshot().transition).toEqual({ join: "j" });
  });

  it("do not go at an edge that a join has, nor where there is no room", async () => {
    const { editor, at, store, addClip, video } = await setup();
    addClip("a", 2, 3, video);
    addClip("b", 5, 3, video);
    addClip("c", 10, 3, video, { exit: { type: "fade", duration: "3" } });
    store.execute({
      type: "join.add",
      params: { timeline: "main", id: "j", from: "a", to: "b", type: "fade", duration: "0.2" },
    });
    // b comes in by the join, so another one at its start would do nothing.
    expect(editor.transitionDropAt(at(5.6), fade)).toBeUndefined();
    // Nor at the end of a, where the same join is.
    expect(editor.transitionDropAt(at(4.95), fade)).toMatchObject({
      kind: "join",
      join: { id: "j" },
    });
    expect(editor.transitionDropAt(at(4.4), fade)).toBeUndefined();
    // The fade at the end of c takes all of it: what is dropped at its start takes its place.
    expect(editor.transitionDropAt(at(10.2), fade)).toMatchObject({
      edge: "exit",
      replacing: true,
    });
  });

  it("go on a selected clip: one that comes in at its start, one that goes out at its end", async () => {
    const { editor, main, store } = await clips();
    editor.selectOnly("c");
    expect(editor.attachContext).toMatchObject({ kind: "clips", pairs: [] });
    expect(editor.attachProblem("enter", fade)).toBeUndefined();
    // One between two clips is never greyed out: a click says how it goes.
    expect(editor.attachProblem("join", fade)).toBe("joinHow");
    expect(greysOut(editor.attachProblem("join", fade))).toBe(false);
    expect(editor.attachTransition(fade, "join")).toBeUndefined();
    expect(editor.attachTransition(push, "enter")).toBeDefined();
    const pushed = { type: "push", duration: "0.5" };
    expect(main().clips["c"]?.enter).toEqual(pushed);
    expect(main().clips["c"]).not.toHaveProperty("exit");
    expect(editor.attachTransition(push, "exit")).toBeDefined();
    expect(main().clips["c"]?.exit).toEqual(pushed);
    // The clip stays selected, so another click puts another one in their place.
    expect([...editor.getSnapshot().selection]).toEqual(["c"]);
    expect(editor.attachTransition(fade, "exit")).toBeDefined();
    expect(main().clips["c"]?.exit).toEqual({ type: "fade", duration: "0.5" });
    store.undo();
    expect(main().clips["c"]?.exit).toEqual(pushed);
    store.undo();
    store.undo();
    expect(main().clips["c"]).not.toHaveProperty("enter");
    expect(main().clips["c"]).not.toHaveProperty("exit");
  });

  it("between two clips go on the cut of one selected clip with the next, or else the one before", async () => {
    const { editor, main, store } = await clips();
    const between = () => Object.values(main().joins ?? {}).map(({ from, to }) => [from, to]);
    for (const id of ["a", "b"]) {
      editor.selectOnly(id);
      expect(editor.attachContext).toMatchObject({ kind: "clips", pairs: [] });
      expect(editor.attachTransition(push, "join")).toMatchObject({ joins: 1 });
      expect(between()).toEqual([["a", "b"]]);
      store.undo();
    }
  });

  it("go on each of several clips, and between those that touch, in one step", async () => {
    const { editor, main, store } = await clips();
    editor.selectOnly("a");
    editor.addToSelection("b");
    editor.addToSelection("c");
    expect(editor.attachContext).toMatchObject({ kind: "clips" });
    expect(editor.attachTransition(fade, "enter")).toEqual({ edges: 3, joins: 0, replaced: false });
    expect(editor.flashOf("edges", "b:enter")).toBe(1);
    expect(editor.flashesOn("b")).toBe(true);
    for (const id of ["a", "b", "c"]) {
      expect(main().clips[id]?.enter).toEqual({ type: "fade", duration: "0.5" });
    }
    store.undo();
    expect(main().clips["b"]).not.toHaveProperty("enter");
    expect(editor.attachTransition(push, "join")).toMatchObject({ edges: 0, joins: 1 });
    const joins = Object.values(main().joins ?? {});
    expect(editor.flashOf("joins", Object.keys(main().joins ?? {})[0] ?? "")).toBe(1);
    expect(joins.map(({ from, to, transition }) => [from, to, transition])).toEqual([
      ["a", "b", { type: "push", duration: "0.5" }],
    ]);
    store.undo();
    expect(main()).not.toHaveProperty("joins");
  });

  it("take the place of a selected one, in its place, or say why they cannot", async () => {
    const { editor, main, addClip, video } = await setup();
    addClip("a", 2, 4, video, { enter: { type: "fade", duration: "1.5", curve: [0.42, 0, 1, 1] } });
    editor.selectTransition("a", "enter");
    expect(editor.attachProblem("exit", fade)).toBe("chosenEnter");
    expect(editor.attachProblem("join", fade)).toBe("joinHow");
    expect(editor.attachTransition(push, "enter")).toBeDefined();
    // In the place of another, it keeps the length and goes with its own defaults.
    expect(main().clips["a"]?.enter).toEqual({ type: "push", duration: "1.5" });
    // The same one again changes nothing.
    expect(editor.attachTransition(push, "enter")).toBeUndefined();
    editor.updateTrack(video, { locked: true });
    expect(editor.attachProblem("enter", fade)).toBe("locked");
    expect(editor.attachTransition(fade, "enter")).toBeUndefined();
  });

  it("go on sound as transitions of sound, as long as sound has them", async () => {
    const { editor, at, main, store, audio } = await clips();
    const linear = pick("fade-linear");
    expect(editor.transitionDropAt(at(2.5, audio), linear)).toMatchObject({
      kind: "edge",
      edge: "enter",
      start: 2,
      end: 2.2,
    });
    expect(editor.transitionDropAt(at(2.5), linear)).toBeUndefined();
    expect(editor.dropTransition(at(2.5, audio), linear)).toBe(true);
    expect(main().clips["s"]?.enter).toEqual({ type: "fade-linear", duration: "0.2" });
    // On pictures and sound selected together, each gets its own length.
    editor.selectOnly("a");
    editor.addToSelection("s");
    expect(editor.attachTransition(fade, "exit")).toMatchObject({ edges: 2 });
    expect(main().clips["a"]?.exit).toEqual({ type: "fade", duration: "0.5" });
    expect(main().clips["s"]?.exit).toEqual({ type: "fade", duration: "0.2" });
    // One for pictures only leaves the sound as it is.
    expect(editor.attachTransition(push, "exit")).toMatchObject({ edges: 1 });
    expect(main().clips["s"]?.exit).toEqual({ type: "fade", duration: "0.2" });
    store.undo();
    store.undo();
    expect(main().clips["s"]).not.toHaveProperty("exit");
  });

  it("between pictures cross-fade their linked sound at the same cut, in the same step", async () => {
    const { editor, at, main, store, video, audio, addClip } = await setup();
    addClip("a", 2, 3, video, { link: "la" });
    addClip("b", 5, 3, video, { link: "lb" });
    addClip("sa", 2, 3, audio, { link: "la" });
    addClip("sb", 5, 3, audio, { link: "lb" });
    expect(editor.dropTransition(at(5), push)).toBe(true);
    const joins = () =>
      Object.values(main().joins ?? {})
        .map(({ from, to, transition }) => [from, to, transition?.type, transition?.duration])
        .toSorted();
    expect(joins()).toEqual([
      ["a", "b", "push", "0.5"],
      ["sa", "sb", "fade", "0.2"],
    ]);
    store.undo();
    expect(main()).not.toHaveProperty("joins");
    // Selected together, the sound gets the one it fits once, and pictures only theirs.
    for (const id of ["a", "b", "sa", "sb"]) editor.addToSelection(id);
    expect(editor.attachTransition(fade, "join")).toMatchObject({ joins: 2 });
    expect(joins()).toEqual([
      ["a", "b", "fade", "0.5"],
      ["sa", "sb", "fade", "0.2"],
    ]);
    store.undo();
    // Sound that is not at the same cut, or already joined, gets nothing.
    addClip("c", 10, 2, video, { link: "lc" });
    addClip("d", 12, 2, video, { link: "ld" });
    addClip("sc", 10, 1.5, audio, { link: "lc" });
    addClip("sd", 11.5, 2.5, audio, { link: "ld" });
    expect(editor.dropTransition(at(12), push)).toBe(true);
    expect(joins()).toEqual([["c", "d", "push", "0.5"]]);
  });

  it("say why they cannot go on what is selected", async () => {
    const { editor, video } = await clips();
    expect(editor.attachProblem("enter", fade)).toBe("nothing");
    expect(editor.attachProblem("join", fade)).toBe("joinHow");
    editor.selectOnly("s");
    expect(editor.attachProblem("enter", fade)).toBeUndefined();
    expect(editor.attachProblem("enter", push)).toBe("pictureOnly");
    editor.selectOnly("a");
    expect(editor.attachProblem("enter", pick("fade-linear"))).toBe("soundOnly");
    editor.updateTrack(video, { locked: true });
    editor.selectOnly("a");
    expect(editor.attachProblem("enter", fade)).toBe("locked");
  });

  it("from the tab of pictures or of sound go on that only, a fade too", async () => {
    const { editor, at, main, video, audio, addClip } = await setup();
    addClip("a", 2, 3, video, { link: "la" });
    addClip("b", 5, 3, video, { link: "lb" });
    addClip("s", 2, 3, audio, { link: "la" });
    addClip("sb", 5, 3, audio, { link: "lb" });
    addClip("c", 10, 3, video);
    addClip("t", 10, 3, audio);
    const pictureFade = builtInPick("fade", "picture") as TransitionPick;
    const soundFade = builtInPick("fade", "sound") as TransitionPick;
    expect(pictureFade.lengths).toEqual({ picture: "0.5" });
    expect(soundFade.lengths).toEqual({ sound: "0.2" });
    editor.selectOnly("t");
    expect(editor.attachProblem("enter", pictureFade)).toBe("pictureOnly");
    expect(editor.attachProblem("enter", soundFade)).toBeUndefined();
    editor.selectOnly("c");
    expect(editor.attachProblem("enter", pictureFade)).toBeUndefined();
    expect(editor.attachProblem("enter", soundFade)).toBe("soundOnly");
    // Dragged, the same: one of sound does not go between two clips of pictures.
    expect(editor.transitionDropAt(at(5), soundFade)).toBeUndefined();
    expect(editor.transitionDropAt(at(5), pictureFade)).toMatchObject({ kind: "join" });
    // A fade of pictures still brings the cross-fade of their sound along.
    expect(editor.dropTransition(at(5), pictureFade)).toBe(true);
    const joins = Object.values(main().joins ?? {}).map(({ from, to, transition }) => [
      from,
      to,
      transition?.type,
      transition?.duration,
    ]);
    expect(joins.toSorted()).toEqual([
      ["a", "b", "fade", "0.5"],
      ["s", "sb", "fade", "0.2"],
    ]);
  });
});

describe("joins", () => {
  /** Near the top of a track, where the blocks of transitions are. */
  const top = (editor: TimelineEditor, pointer: Pointer, track: string, by = 0): Pointer => {
    const row = editor.model?.rows.find(({ id }) => id === track);
    if (!row) throw new Error("no row");
    return { ...pointer, x: pointer.x + by, y: RULER_HEIGHT - editor.scrollY + row.top + 4 };
  };

  /** Clips a and b one after the other, and c after a gap. */
  async function joined() {
    const context = await setup();
    const { addClip, video, editor, at } = context;
    addClip("a", 2, 3, video);
    addClip("b", 5, 3, video);
    addClip("c", 9, 1, video);
    const dissolve = builtInPick("fade") as TransitionPick;
    /** A dissolve dropped on the cut between a and b, as from the transitions tab. */
    const addJoin = () => editor.dropTransition(at(5), dissolve);
    return { ...context, addJoin };
  }

  it("go on the cut between two clips when dropped there, in one step, and get selected", async () => {
    const { editor, at, store, main, addJoin } = await joined();
    const dissolve = builtInPick("fade") as TransitionPick;
    // Where the two clips meet, and nowhere else.
    expect(editor.transitionDropAt(at(5), dissolve)).toMatchObject({
      kind: "join",
      from: { id: "a" },
      to: { id: "b" },
    });
    expect(editor.transitionDropAt(at(4.98), dissolve)).toMatchObject({ kind: "join" });
    expect(editor.transitionDropAt(at(3.5), dissolve)).toBeUndefined();
    expect(editor.transitionDropAt(at(8.5), dissolve)).toBeUndefined();
    expect(addJoin()).toBe(true);
    const [id] = Object.keys(main().joins ?? {});
    expect(main().joins?.[id as string]?.transition).toEqual({ type: "fade", duration: "0.5" });
    expect(editor.getSnapshot().transition).toEqual({ join: id });
    store.undo();
    expect(main()).not.toHaveProperty("joins");
    expect(editor.getSnapshot().transition).toBeUndefined();
  });

  it("are blocks across their cut: a click selects one, its edges change how long it is", async () => {
    const { editor, at, video, store, main } = await joined();
    store.execute({
      type: "join.add",
      params: { timeline: "main", id: "j", from: "a", to: "b", type: "fade", duration: "1" },
    });
    const hit = editor.hitAt(top(editor, at(5.2), video));
    expect(hit.kind === "join" && hit.join.id).toBe("j");
    expect(hit.kind === "join" && hit.edge).toBeUndefined();
    // Below the block the clips are as they were.
    expect(editor.hitAt(at(5.2)).kind).toBe("clip");
    editor.press(top(editor, at(5.2), video));
    editor.release(top(editor, at(5.2), video));
    expect(editor.getSnapshot().transition).toEqual({ join: "j" });
    const edge = editor.hitAt(top(editor, at(5.5), video));
    expect(edge.kind === "join" && edge.edge).toBe("end");
    expect(editor.hover(top(editor, at(5.5), video))).toBe("col-resize");
    // In the middle of its cut, both edges go: a second to the right is two seconds long.
    editor.press(top(editor, at(5.5), video));
    editor.drag(top(editor, at(5.8), video));
    editor.drag(top(editor, at(6), video));
    expect(editor.preview?.join).toEqual({ id: "j", start: 4, end: 6 });
    expect(main().joins?.["j"]?.transition?.duration).toBe("1");
    editor.release(top(editor, at(6), video));
    expect(main().joins?.["j"]?.transition?.duration).toBe("2");
    store.undo();
    expect(main().joins?.["j"]?.transition?.duration).toBe("1");
  });

  it("go no further than the clips on their sides leave room for, and go when made nothing", async () => {
    const { editor, at, video, main, addJoin } = await joined();
    addJoin();
    const id = Object.keys(main().joins ?? {})[0] as string;
    editor.press(top(editor, at(5.25), video));
    editor.drag(top(editor, at(7), video));
    editor.drag(top(editor, at(9.5), video));
    // Half of it after the cut, and three seconds of b: six seconds at most.
    expect(editor.preview?.join).toEqual({ id, start: 2, end: 8 });
    editor.release(top(editor, at(9.5), video));
    expect(main().joins?.[id]?.transition?.duration).toBe("6");
    editor.press(top(editor, at(8), video));
    editor.drag(top(editor, at(6), video));
    editor.drag(top(editor, at(4), video));
    editor.release(top(editor, at(4), video));
    expect(main()).not.toHaveProperty("joins");
  });

  it("are taken away with Delete, and changed to another one in one step", async () => {
    const { editor, main, store, addJoin } = await joined();
    addJoin();
    const id = Object.keys(main().joins ?? {})[0] as string;
    expect(editor.updateJoin(id, { type: "push", values: { direction: "up" } })).toBe(true);
    expect(main().joins?.[id]?.transition).toEqual({
      type: "push",
      values: { direction: "up" },
      duration: "0.5",
    });
    expect(editor.updateJoin(id, { type: "fade" })).toBe(true);
    expect(main().joins?.[id]?.transition).toEqual({ type: "fade", duration: "0.5" });
    expect(editor.canChangeSelection).toBe(true);
    editor.deleteSelection();
    expect(main()).not.toHaveProperty("joins");
    store.undo();
    expect(main().joins?.[id]).toBeDefined();
  });

  it("go when a clip of them moves away, which people hear about, and come back with undo", async () => {
    const { at, store, main, drag, joinsRemoved, addJoin } = await joined();
    addJoin();
    drag(at(6.5), at(7.5));
    expect(main().clips["b"]?.start).toBe("6");
    expect(main()).not.toHaveProperty("joins");
    expect(joinsRemoved).toHaveBeenCalledWith(1);
    store.undo();
    expect(Object.keys(main().joins ?? {})).toHaveLength(1);
    expect(main().clips["b"]?.start).toBe("5");
  });

  it("come along with copies of both of their clips, with ids of their own", async () => {
    const { editor, main, store, at, video } = await joined();
    store.execute({
      type: "join.add",
      params: {
        timeline: "main",
        id: "j",
        from: "a",
        to: "b",
        type: "wipe",
        values: { direction: "up" },
      },
    });
    editor.selectOnly("a");
    editor.addToSelection("b");
    editor.copySelection();
    // At the end of the timeline, which is where the playhead goes no further.
    editor.seekToEnd();
    editor.paste();
    const joins = Object.entries(main().joins ?? {});
    expect(joins).toHaveLength(2);
    const [, copy] = joins.find(([id]) => id !== "j") ?? [];
    expect(copy?.transition).toEqual({
      type: "wipe",
      values: { direction: "up" },
      duration: "0.5",
    });
    expect(copy?.from).not.toBe("a");
    expect(main().clips[copy?.from as string]?.start).toBe("10");
    expect(main().clips[copy?.to as string]?.start).toBe("13");
    store.undo();
    expect(Object.keys(main().joins ?? {})).toEqual(["j"]);
    // A copy of one of them goes without it.
    editor.selectOnly("b");
    editor.copySelection();
    editor.paste();
    expect(Object.keys(main().joins ?? {})).toEqual(["j"]);
    void at;
    void video;
  });

  it("are pasted as they were copied, also when their clips went away since", async () => {
    const { editor, main, store, addClip, video } = await setup();
    addClip("a", 2, 3, video);
    addClip("b", 5, 3, video);
    store.execute({
      type: "join.add",
      params: {
        timeline: "main",
        id: "j",
        from: "a",
        to: "b",
        type: "wipe",
        values: { direction: "up" },
      },
    });
    editor.selectOnly("a");
    editor.addToSelection("b");
    editor.copySelection();
    // Later changes are not what was copied, and nor is the join going with its clips.
    store.execute({
      type: "join.update",
      params: { timeline: "main", join: "j", changes: { type: "fade" } },
    });
    store.execute({ type: "clip.remove", params: { timeline: "main", clips: ["a", "b"] } });
    expect(main()).not.toHaveProperty("joins");
    editor.seekToEnd();
    editor.paste();
    const pasted = Object.values(main().joins ?? {});
    expect(pasted).toHaveLength(1);
    expect(pasted[0]?.transition).toEqual({
      type: "wipe",
      values: { direction: "up" },
      duration: "0.5",
    });
    const [from, to] = [pasted[0]?.from as string, pasted[0]?.to as string];
    // At the end of the timeline, next to each other as they were.
    expect(main().clips[from]?.start).toBe("10");
    expect(main().clips[to]?.start).toBe("13");
  });

  it("are pasted shorter where their copies leave less room, and never stop the paste", async () => {
    const { editor, main, store, addClip, video, commandFailed } = await setup();
    addClip("z", 0, 2, video);
    // a comes in over 1.5 s, which does nothing while the join from z is at its start.
    addClip("a", 2, 2, video, { enter: { type: "fade", duration: "1.5" } });
    addClip("b", 4, 2, video);
    const run = (type: string, params: object) => {
      const result = store.execute({ type, params: { timeline: "main", ...params } });
      if (!result.ok)
        throw new Error(`${result.error.code}: ${JSON.stringify(result.error.params)}`);
    };
    run("join.add", {
      id: "j0",
      from: "z",
      to: "a",
      type: "fade",
      duration: "0.2",
      align: "after",
    });
    run("join.add", { id: "j1", from: "a", to: "b", type: "fade", duration: "2" });
    editor.selectOnly("a");
    editor.addToSelection("b");
    editor.copySelection();
    editor.seekToEnd();
    editor.paste();
    expect(commandFailed).not.toHaveBeenCalled();
    expect(Object.keys(main().clips)).toHaveLength(5);
    const copy = Object.entries(main().joins ?? {}).find(([id]) => id !== "j0" && id !== "j1");
    // Without the join at its start, the copy of a comes in over 1.5 s of its 2: half a second is
    // left for the half of the join before the cut, which stays in the middle of it.
    expect(copy?.[1].transition).toEqual({ type: "fade", duration: "1" });
  });

  it("leave the handles of the edges of their clips to themselves", async () => {
    const { editor, at, video, store } = await joined();
    store.execute({
      type: "join.add",
      params: { timeline: "main", id: "j", from: "a", to: "b", type: "fade", duration: "0.2" },
    });
    // At the cut, a press on the top changes the join, not what the clips have at their edges.
    const hit = editor.hitAt(top(editor, at(5), video, 1));
    expect(hit.kind).toBe("join");
    store.execute({
      type: "clip.setTransition",
      params: { timeline: "main", clip: "a", enter: { type: "fade", duration: "0.5" } },
    });
    const corner = editor.hitAt(top(editor, at(2.5), video));
    expect(corner.kind === "clip" && corner.handle).toBe("enter");
  });
});

describe("trimming", () => {
  const edge = (pointer: Pointer, by: number): Pointer => ({ ...pointer, x: pointer.x + by });

  it("grabs the edges of a clip, and the middle stays for moving", async () => {
    const { editor, addClip, at } = await setup();
    addClip("a", 2, 4);
    const hit = (pointer: Pointer) => {
      const found = editor.hitAt(pointer);
      return found.kind === "clip" ? found.edge : "none";
    };
    expect(hit(edge(at(2), 2))).toBe("start");
    expect(hit(edge(at(6), -2))).toBe("end");
    expect(hit(at(4))).toBeUndefined();
    expect(editor.hover(edge(at(2), 2))).toBe("ew-resize");
    expect(editor.hover(at(4))).toBe("default");
  });

  it("keeps a way to move a clip that is short on screen", async () => {
    const { editor, addClip, at } = await setup();
    addClip("a", 2, 0.1);
    const found = editor.hitAt(at(2.05));
    expect(found.kind === "clip" && found.edge).toBeUndefined();
  });

  it("does not offer the edges of a locked clip", async () => {
    const { editor, addClip, at, video } = await setup();
    addClip("a", 2, 4);
    editor.updateTrack(video, { locked: true });
    const found = editor.hitAt(edge(at(2), 2));
    expect(found.kind === "clip" && found.edge).toBeUndefined();
  });

  it("moves the end", async () => {
    const { addClip, at, clip, drag } = await setup();
    addClip("a", 2, 4);
    drag(edge(at(6), -1), at(5));
    expect(clip("a").duration).toBe("3");
  });

  it("moves the start, and the content stays in place", async () => {
    const { addClip, at, clip, drag } = await setup();
    addClip("a", 2, 4);
    drag(edge(at(2), 1), at(3));
    expect(clip("a").start).toBe("3");
    expect(clip("a").duration).toBe("3");
    expect(clip("a").offset).toBe("1");
  });

  it("selects the clip it trims", async () => {
    const { addClip, at, drag, selection } = await setup();
    addClip("a", 2, 4);
    drag(edge(at(6), -1), at(5));
    expect(selection()).toEqual(["a"]);
  });

  it("shows the change without touching the project", async () => {
    const { editor, addClip, at, store } = await setup();
    addClip("a", 2, 4);
    const revision = store.revision;
    editor.press(edge(at(6), -1));
    editor.drag(at(5));
    expect(store.revision).toBe(revision);
    expect(editor.preview?.clips?.get("a")?.end).toBeCloseTo(5, 1);
    editor.release(at(5));
  });

  it("does not go below one frame", async () => {
    const { addClip, at, clip, drag } = await setup();
    addClip("a", 2, 4);
    drag(edge(at(6), -1), at(1));
    expect(clip("a").duration).toBe("1/30");
    addClip("b", 7, 2);
    drag(edge(at(7), 1), at(9.5));
    expect(clip("b").duration).toBe("1/30");
    expect(clip("b").start).toBe("269/30");
  });

  it("stops at the neighbours, touching them exactly", async () => {
    const { addClip, at, clip, drag } = await setup();
    addClip("a", 1, "1001/300");
    addClip("b", 5, 2);
    addClip("c", 8, 1);
    drag(edge(at(7), -1), at(9));
    expect(clip("b").duration).toBe("3");
    const left = edge(at(5), 1);
    drag(left, { ...left, x: 0 });
    expect(clip("b").start).toBe(formatTime(clipEnd(clip("a"))));
  });

  it("sticks to the playhead", async () => {
    const { editor, addClip, at, clip, drag } = await setup();
    addClip("a", 1, 2);
    editor.seek(150);
    drag(edge(at(3), -1), edge(at(5), 3));
    expect(clip("a").duration).toBe("4");
  });

  it("changes nothing on a click, even next to something it could snap to", async () => {
    const { editor, addClip, at, clip, store } = await setup();
    addClip("a", 1, 2);
    addClip("b", 3.05, 2);
    addClip("c", "6.0123", 1);
    const revision = store.revision;
    for (const pointer of [edge(at(3.05), 2), edge(at(6.0123), 2), edge(at(3), -2)]) {
      editor.press(pointer);
      editor.release(pointer);
    }
    expect(store.revision).toBe(revision);
    expect(clip("b").start).toBe("3.05");
    expect(clip("c").start).toBe("6.0123");
  });

  it("gets a clip longer past the end, and the timeline with it", async () => {
    const { addClip, at, clip, drag, editor } = await setup();
    addClip("a", 8, 2);
    const from = edge(at(10), -1);
    drag(from, { ...from, x: at(13).x });
    expect(clip("a").duration).toBe("5");
    expect(editor.model?.duration).toBe(13);
  });

  it("brings back what was trimmed, up to the beginning of the content", async () => {
    const { addClip, at, clip, drag, audio } = await setup();
    addClip("a", 4, 2, audio, { offset: "1" });
    const left = edge(at(4, audio), 1);
    drag(left, { ...left, x: 0 });
    expect(clip("a").start).toBe("3");
    expect(clip("a").duration).toBe("3");
    expect(clip("a").offset).toBeUndefined();
  });

  it("lets a colour grow forward as far as it likes", async () => {
    const { addClip, at, clip, drag } = await setup();
    addClip("a", 4, 2);
    const left = edge(at(4), 1);
    drag(left, { ...left, x: 0 });
    expect(clip("a").start).toBe("0");
    expect(clip("a").duration).toBe("6");
  });

  it("is one step to undo, and Escape leaves no trace", async () => {
    const { editor, addClip, at, clip, drag, store } = await setup();
    addClip("a", 2, 4);
    drag(edge(at(2), 1), at(3));
    store.undo();
    expect(clip("a").start).toBe("2");
    editor.press(edge(at(2), 1));
    editor.drag(at(3));
    editor.cancelDrag();
    expect(clip("a").start).toBe("2");
    expect(editor.preview).toBeUndefined();
  });

  it("writes nothing when the edge stays where it was", async () => {
    const { addClip, at, drag, store } = await setup();
    addClip("a", 2, 4);
    const revision = store.revision;
    const from = edge(at(6), -1);
    drag(from, from);
    expect(store.revision).toBe(revision);
  });
});

describe("the razor", () => {
  it("cuts where it clicks, on a frame", async () => {
    const { editor, addClip, at, main, drag } = await setup();
    addClip("a", 2, 4);
    editor.setTool("razor");
    drag(at(3.51), at(3.51));
    const clips = Object.values(main().clips);
    expect(clips).toHaveLength(2);
    const lengths = clips.map(({ duration }) => duration);
    expect(lengths).toContain("1.5");
  });

  it("shows where it would cut", async () => {
    const { editor, addClip, at } = await setup();
    addClip("a", 2, 4);
    editor.setTool("razor");
    expect(editor.hover(at(4))).toBe("crosshair");
    expect(editor.razorAt).toBeCloseTo(4, 1);
    editor.hover(at(8));
    expect(editor.razorAt).toBeUndefined();
  });

  it("sticks to the playhead", async () => {
    const { editor, addClip, at, main, drag } = await setup();
    addClip("a", 2, 4);
    editor.seek(90);
    editor.setTool("razor");
    drag(at(3.03), at(3.03));
    const ends = Object.values(main().clips).map(({ start }) => start);
    expect(ends).toContain("3");
  });

  it("does nothing at the edge of a clip", async () => {
    const { editor, addClip, at, main, drag } = await setup();
    addClip("a", 2, 4);
    editor.setTool("razor");
    drag(at(2), at(2));
    expect(Object.keys(main().clips)).toHaveLength(1);
  });

  it("cuts every track with Shift, in one step, leaving locked ones alone", async () => {
    const { editor, addClip, at, main, drag, audio, store } = await setup();
    store.execute({
      type: "track.add",
      params: { timeline: "main", id: "upper", kind: "video" },
    });
    addClip("a", 2, 4);
    addClip("b", 2, 4, audio);
    addClip("c", 2, 4, "upper");
    editor.updateTrack("upper", { locked: true });
    editor.setTool("razor");
    const pointer = at(4, undefined, { shift: true });
    drag(pointer, pointer);
    expect(Object.keys(main().clips)).toHaveLength(5);
    store.undo();
    expect(Object.keys(main().clips)).toHaveLength(3);
  });

  it("does not cut a linked pair twice", async () => {
    const { editor, addClip, at, main, drag, audio } = await setup();
    addClip("a", 2, 4, undefined, { link: "together" });
    addClip("b", 2, 4, audio, { link: "together" });
    editor.setTool("razor");
    const pointer = at(4, undefined, { shift: true });
    drag(pointer, pointer);
    expect(Object.keys(main().clips)).toHaveLength(4);
  });

  it("leaves a linked clip on a locked track whole, also at the playhead", async () => {
    const { editor, addClip, at, main, drag, audio, store } = await setup();
    addClip("a", 2, 4, undefined, { link: "together" });
    addClip("b", 2, 4, audio, { link: "together" });
    editor.updateTrack(audio, { locked: true });
    editor.setTool("razor");
    drag(at(4), at(4));
    expect(Object.keys(main().clips)).toHaveLength(3);
    expect(main().clips["b"]).toMatchObject({ duration: "4", link: "together" });
    store.undo();
    editor.setTool("select");
    editor.selectOnly("a");
    editor.seek(120);
    editor.splitAtPlayhead();
    expect(Object.keys(main().clips)).toHaveLength(3);
    expect(main().clips["b"]?.duration).toBe("4");
  });

  it("goes back to selecting, and keeps out of the way of the ruler", async () => {
    const { editor, addClip, onRuler, at } = await setup();
    addClip("a", 2, 4);
    editor.setTool("razor");
    editor.press(onRuler(4));
    editor.release(onRuler(4));
    expect(editor.frame).toBe(120);
    editor.setTool("select");
    expect(editor.razorAt).toBeUndefined();
    expect(editor.hover(at(4))).toBe("default");
  });
});

describe("a timeline as long as its clips", () => {
  const following = async () => {
    const context = await setup();
    context.editor.setFollowsContent(true);
    return context;
  };
  const written = ({ main }: Awaited<ReturnType<typeof setup>>) =>
    Object.values(main().sections).map(({ duration }) => duration);

  it("is what a new project has", async () => {
    const context = await following();
    const { editor, addClip } = context;
    expect(editor.followsContent).toBe(true);
    expect(editor.model?.duration).toBe(0);
    // Empty, there is still room to see and to drop things on.
    expect(editor.xAt(10)).toBeLessThan(WIDTH);
    expect(editor.xAt(10)).toBeGreaterThan(WIDTH / 2);
    addClip("a", 0, 2);
    expect(editor.model?.duration).toBe(2);
    addClip("b", 5, 1.5);
    expect(editor.model?.duration).toBe(6.5);
    expect(written(context)).toEqual([undefined]);
  });

  it("zooms out past a short clip, for room to put the next ones", async () => {
    const { editor, addClip } = await following();
    addClip("a", 0, 2);
    editor.zoomToFit();
    const fitted = editor.pixelsPerSecond;
    // All of it fills the view, and from there it still zooms out.
    expect(editor.xAt(2)).toBeGreaterThan(WIDTH * 0.9);
    editor.zoomOut();
    expect(editor.pixelsPerSecond).toBeLessThan(fitted);
    for (let step = 0; step < 10; step++) editor.zoomOut();
    expect(editor.zoomLevel).toBe(0);
    expect(editor.timeAt(WIDTH)).toBeGreaterThanOrEqual(10);
  });

  it("does not zoom in when it zooms out right after the first clip", async () => {
    const { editor, addClip } = await following();
    addClip("a", 0, 2);
    const before = editor.pixelsPerSecond;
    editor.zoomOut();
    expect(editor.pixelsPerSecond).toBeLessThanOrEqual(before);
    expect(editor.timeAt(WIDTH)).toBeGreaterThanOrEqual(10);
  });

  it("gets longer and shorter with the clip that is dragged", async () => {
    const { editor, addClip, at } = await following();
    addClip("a", 0, 2);
    addClip("b", 2, 2);
    editor.press(at(3));
    editor.drag(at(5));
    editor.drag(at(7));
    expect(editor.visibleDuration).toBeCloseTo(8, 1);
    editor.release(at(7));
    expect(editor.model?.duration).toBeCloseTo(8, 1);
  });

  it("stays as long as people drag the end, and follows again when they say so", async () => {
    const context = await following();
    const { editor, addClip, onRuler, drag, store } = context;
    addClip("a", 0, 4);
    drag(onRuler(4), onRuler(7));
    expect(written(context)).toEqual(["7"]);
    expect(editor.followsContent).toBe(false);
    addClip("b", 4, 1);
    expect(editor.model?.duration).toBe(7);
    editor.setFollowsContent(true);
    expect(editor.model?.duration).toBe(5);
    expect(written(context)).toEqual([undefined]);
    store.undo();
    expect(editor.model?.duration).toBe(7);
  });

  it("goes on following after a click on the end, and a drag that comes back or goes in front of it", async () => {
    const context = await following();
    const { editor, addClip, onRuler, drag } = context;
    addClip("a", 0, 4);
    editor.press(onRuler(4));
    editor.release(onRuler(4));
    drag(onRuler(4), onRuler(2));
    expect(written(context)).toEqual([undefined]);
    expect(editor.model?.duration).toBe(4);
  });

  it("shows its last frame with the playhead at the end, where it stops", async () => {
    const { editor, addClip } = await following();
    addClip("a", 0, 2);
    editor.seekToEnd();
    expect(editor.frame).toBe(60);
    expect(editor.shownFrame).toBe(59);
    editor.seek(30);
    expect(editor.shownFrame).toBe(30);
    editor.seek(9999);
    expect(editor.frame).toBe(60);
  });

  it("takes the playhead where it stands at the end, and not the end", async () => {
    const { editor, addClip, onRuler } = await following();
    addClip("a", 0, 4);
    editor.seekToEnd();
    expect(editor.hitAt(onRuler(4)).kind).not.toBe("end");
    editor.seekToStart();
    expect(editor.hitAt(onRuler(4)).kind).toBe("end");
  });

  it("has nothing to set by hand while it is empty", async () => {
    const context = await following();
    context.editor.setFollowsContent(false);
    expect(written(context)).toEqual([undefined]);
    context.addClip("a", 0, 3);
    context.editor.setFollowsContent(false);
    expect(written(context)).toEqual(["3"]);
  });
});

describe("the end of the timeline", () => {
  it("can be dragged", async () => {
    const { editor, onRuler, main } = await setup();
    const press = onRuler(10);
    expect(editor.hitAt(press).kind).toBe("end");
    editor.press(press);
    editor.drag(onRuler(6));
    expect(editor.preview?.end).toBeCloseTo(6, 1);
    expect(editor.visibleDuration).toBeCloseTo(6, 1);
    editor.release(onRuler(6));
    expect(Object.values(main().sections)[0]?.duration).toBe("6");
  });

  it("stays where it is on a click, also off the frame grid", async () => {
    const { editor, store, onRuler, main } = await setup();
    editor.toggleSnapping();
    const [section] = Object.keys(main().sections);
    store.execute({
      type: "section.update",
      params: { timeline: "main", section, duration: "9.0123" },
    });
    const revision = store.revision;
    const press = onRuler(9.0123);
    expect(editor.hitAt(press).kind).toBe("end");
    editor.press(press);
    editor.release(press);
    expect(store.revision).toBe(revision);
    expect(Object.values(main().sections)[0]?.duration).toBe("9.0123");
  });

  it("stops at the last clip", async () => {
    const { editor, addClip, onRuler } = await setup();
    addClip("a", 2, 2);
    editor.press(onRuler(10));
    editor.drag(onRuler(1));
    editor.release(onRuler(1));
    expect(editor.model?.duration).toBe(4);
  });

  it("changes only the last section", async () => {
    const { editor, store, onRuler, main } = await setup();
    store.execute({
      type: "section.add",
      params: { timeline: "main", id: "second", duration: "4" },
    });
    editor.zoomToFit();
    editor.press(onRuler(14));
    editor.drag(onRuler(12));
    editor.release(onRuler(12));
    expect(main().sections["second"]?.duration).toBe("2");
    editor.press(onRuler(12));
    editor.drag(onRuler(3));
    editor.release(onRuler(3));
    expect(main().sections["second"]?.duration).toBe("1/30");
  });

  it("is one step to undo, and Escape leaves no trace", async () => {
    const { editor, onRuler, store } = await setup();
    editor.press(onRuler(10));
    editor.drag(onRuler(6));
    editor.release(onRuler(6));
    store.undo();
    expect(editor.model?.duration).toBe(10);
    editor.press(onRuler(10));
    editor.drag(onRuler(6));
    editor.cancelDrag();
    expect(editor.model?.duration).toBe(10);
  });
});

describe("changing the project from the keyboard and menus", () => {
  it("deletes what is selected, in one step", async () => {
    const { editor, addClip, main, store } = await setup();
    addClip("a", 1, 1);
    addClip("b", 3, 1);
    editor.selectAll();
    editor.deleteSelection();
    expect(Object.keys(main().clips)).toEqual([]);
    store.undo();
    expect(Object.keys(main().clips)).toHaveLength(2);
  });

  it("leaves locked clips alone when deleting", async () => {
    const { editor, addClip, main, audio, commandFailed } = await setup();
    addClip("a", 1, 1);
    addClip("b", 1, 1, audio);
    editor.updateTrack(audio, { locked: true });
    editor.selectAll();
    editor.deleteSelection();
    expect(Object.keys(main().clips)).toEqual(["b"]);
    expect(commandFailed).not.toHaveBeenCalled();
  });

  it("does not take a locked track away", async () => {
    const { editor, addClip, main, audio } = await setup();
    addClip("b", 1, 1, audio);
    editor.updateTrack(audio, { locked: true });
    editor.removeTrack(audio);
    expect(main().tracks[audio]).toBeDefined();
    expect(Object.keys(main().clips)).toEqual(["b"]);
  });

  it("has nothing to delete without a selection", async () => {
    const { editor, addClip, store } = await setup();
    addClip("a", 1, 1);
    const revision = store.revision;
    editor.deleteSelection();
    expect(store.revision).toBe(revision);
  });

  it("cuts everything at the playhead when nothing there is selected, except on locked tracks", async () => {
    const { editor, addClip, main, audio, store, at } = await setup();
    addClip("a", 0, 4);
    addClip("b", 0, 4, audio);
    addClip("later", 6, 2);
    editor.press(at(7));
    editor.release(at(7));
    editor.seek(60);
    expect(editor.canSplit).toBe(true);
    editor.splitAtPlayhead();
    expect(Object.keys(main().clips)).toHaveLength(5);
    store.undo();
    expect(Object.keys(main().clips)).toHaveLength(3);
    store.execute({
      type: "track.update",
      params: { timeline: "main", track: audio, changes: { locked: true } },
    });
    editor.splitAtPlayhead();
    expect(Object.keys(main().clips)).toHaveLength(4);
    expect(main().clips["b"]?.duration).toBe("4");
  });

  it("says why there is nothing to cut", async () => {
    const { editor, addClip, store, video, cannotSplit } = await setup();
    addClip("a", 0, 4);
    const revision = store.revision;
    editor.seek(180);
    editor.splitAtPlayhead();
    expect(cannotSplit).toHaveBeenLastCalledWith("nothing");
    for (const frame of [0, 120]) {
      editor.seek(frame);
      editor.splitAtPlayhead();
      expect(cannotSplit).toHaveBeenLastCalledWith("edge");
    }
    expect(store.revision).toBe(revision);
    store.execute({
      type: "track.update",
      params: { timeline: "main", track: video, changes: { locked: true } },
    });
    editor.seek(60);
    expect(editor.canSplit).toBe(false);
    editor.splitAtPlayhead();
    expect(cannotSplit).toHaveBeenLastCalledWith("locked");
    expect(cannotSplit).toHaveBeenCalledTimes(4);
  });

  it("cuts only what is selected", async () => {
    const { editor, addClip, main, audio, at } = await setup();
    addClip("a", 0, 4);
    addClip("b", 0, 4, audio);
    editor.press(at(3));
    editor.release(at(3));
    editor.seek(60);
    editor.splitAtPlayhead();
    expect(Object.keys(main().clips)).toHaveLength(3);
  });

  it("does nothing when the playhead is on an edge or over nothing", async () => {
    const { editor, addClip, store } = await setup();
    addClip("a", 2, 2);
    editor.selectAll();
    const revision = store.revision;
    for (const frame of [0, 60, 120, 200]) {
      editor.seek(frame);
      expect(editor.canSplit).toBe(false);
      editor.splitAtPlayhead();
    }
    expect(store.revision).toBe(revision);
    editor.seek(90);
    expect(editor.canSplit).toBe(true);
  });

  describe("adding a colour", () => {
    // So that it shows, and its color can change right there.
    it("goes to the playhead on the first track, and the playhead stays at its start", async () => {
      const { editor, main, video, selection } = await setup();
      editor.seek(30);
      editor.addColorClip();
      const [added] = Object.values(main().clips);
      expect(added?.track).toBe(video);
      expect(added?.start).toBe("1");
      expect(added?.duration).toBe("5");
      expect(editor.frame).toBe(30);
      expect(selection()).toEqual([added?.id]);
    });

    it("goes on a track above where there is one already, and takes nothing away", async () => {
      const { editor, main } = await setup();
      editor.addColorClip();
      editor.addColorClip();
      const added = Object.values(main().clips);
      expect(added.map(({ start }) => start)).toEqual(["0", "0"]);
      expect(new Set(added.map(({ track }) => track)).size).toBe(2);
    });

    it("changes on all of the selected ones in one step, and shows on the way", async () => {
      const { editor, main, store } = await setup();
      editor.addColorClip();
      editor.addColorClip();
      const ids = Object.keys(main().clips);
      const colors = () =>
        ids.map((id) => {
          const source = main().clips[id]?.source;
          return source?.kind === "color" ? source.color : undefined;
        });
      const before = colors();
      editor.selectAll();
      expect(editor.selectedColors?.clips.toSorted()).toEqual(ids.toSorted());
      expect(editor.selectedColors?.color).toBeUndefined();
      editor.showClipColor(ids, "#123456");
      expect(editor.shownColor?.color).toBe("#123456");
      expect(colors()).toEqual(before);
      editor.setClipColor(ids, "#123456");
      expect(colors()).toEqual(["#123456", "#123456"]);
      expect(editor.shownColor).toBeUndefined();
      expect(editor.selectedColors?.color).toBe("#123456");
      store.undo();
      expect(colors()).toEqual(before);
    });

    it("uses different colours", async () => {
      const { editor, main } = await setup();
      editor.addColorClip();
      editor.addColorClip();
      const colors = Object.values(main().clips).map(({ source }) => JSON.stringify(source));
      expect(new Set(colors).size).toBe(2);
    });

    it("gets shorter to fit a gap, overwriting nothing", async () => {
      const { editor, addClip, main } = await setup();
      addClip("a", 2, 2);
      editor.addColorClip();
      const added = Object.values(main().clips).find(({ id }) => id !== "a");
      expect(added?.duration).toBe("2");
      expect(main().clips["a"]?.duration).toBe("2");
    });

    it("goes to a new track when there is no room at the playhead", async () => {
      const { editor, addClip, main, video } = await setup();
      addClip("a", 0, 5);
      editor.addColorClip();
      const added = Object.values(main().clips).find(({ id }) => id !== "a");
      expect(added?.track).not.toBe(video);
      expect(main().tracks[added?.track as string]?.kind).toBe("video");
    });

    it("skips a locked track", async () => {
      const { editor, main, video } = await setup();
      editor.updateTrack(video, { locked: true });
      editor.addColorClip();
      const [added] = Object.values(main().clips);
      expect(added?.track).not.toBe(video);
    });

    it("is one step to undo, new track and all", async () => {
      const { editor, addClip, main, store } = await setup();
      addClip("a", 0, 5);
      const tracks = Object.keys(main().tracks).length;
      editor.addColorClip();
      store.undo();
      expect(Object.keys(main().tracks)).toHaveLength(tracks);
      expect(Object.keys(main().clips)).toEqual(["a"]);
    });

    it("goes where it was asked to, in the gap that is there", async () => {
      const { editor, addClip, main, video } = await setup();
      addClip("a", 3, 2);
      const row = editor.model?.rows.find(({ id }) => id === video);
      if (!row) throw new Error("no row");
      editor.addColorClip({ row, seconds: 1 });
      const added = Object.values(main().clips).find(({ id }) => id !== "a");
      expect(added?.start).toBe("1");
      expect(added?.duration).toBe("2");
    });
  });

  describe("at the edges of clips, where floats and exact times disagree", () => {
    it("does not try to cut a clip at its very end", async () => {
      const { editor, addClip, main, audio, commandFailed } = await setup();
      addClip("a", "1/30", "31/30");
      addClip("long", 0, 10, audio);
      editor.selectAll();
      editor.seek(32);
      editor.splitAtPlayhead();
      expect(commandFailed).not.toHaveBeenCalled();
      expect(Object.keys(main().clips)).toHaveLength(3);
      expect(main().clips["a"]?.duration).toBe("31/30");
    });

    it("cuts clips added one after the other at any frame", async () => {
      const { editor, commandFailed, store } = await setup();
      for (let frame = 1; frame < 150; frame += 7) {
        editor.seek(frame);
        editor.addColorClip();
        editor.seek(frame + 1);
        editor.splitAtPlayhead();
        editor.seek(frame + 2);
        editor.splitAtPlayhead();
        for (let step = 0; step < 3; step++) store.undo();
      }
      expect(commandFailed).not.toHaveBeenCalled();
    });

    it("the razor does the same", async () => {
      const { editor, addClip, main, audio, commandFailed, onRuler, at, drag } = await setup();
      addClip("a", "1/30", "31/30");
      addClip("long", 0, 10, audio);
      editor.zoomAround(0, 8);
      editor.seek(32);
      editor.setTool("razor");
      const moment = at(32 / 30, undefined, { shift: true });
      drag(moment, moment);
      expect(commandFailed).not.toHaveBeenCalled();
      expect(main().clips["a"]?.duration).toBe("31/30");
      expect(onRuler(0)).toBeDefined();
    });

    it("finds room right after a clip at any frame", async () => {
      const { editor, main, video, store } = await setup();
      for (let frame = 1; frame < 200; frame += 3) {
        editor.seek(frame);
        editor.addColorClip();
        // The playhead stays at the start of the first one, and the next goes to its end.
        editor.seek(frame + 150);
        editor.addColorClip();
        expect(Object.keys(main().tracks)).toHaveLength(2);
        expect(Object.values(main().clips).every(({ track }) => track === video)).toBe(true);
        store.undo();
        store.undo();
      }
    });
  });

  describe("at a rate like 29.97", () => {
    const ntsc = async () => {
      const context = await setup();
      context.store.execute({ type: "project.setFrameRate", params: { fps: "30000/1001" } });
      return context;
    };

    it("notices that the rate changed", async () => {
      const { editor } = await ntsc();
      expect(editor.model?.rate.nominal).toBe(30);
      expect(editor.model?.fps).toBe("30000/1001");
    });

    it("gives a new clip a whole number of frames", async () => {
      const { editor, main } = await ntsc();
      editor.addColorClip();
      const [added] = Object.values(main().clips);
      expect(added?.duration).toBe("5.005");
      editor.seek(150);
      editor.addColorClip();
      const starts = Object.values(main().clips).map(({ start }) => start);
      expect(starts).toContain("5.005");
    });
  });

  describe("clips left behind on a track somebody removed", () => {
    const withLeftBehind = async () => {
      const context = await setup();
      const { store, video } = context;
      const other = ProjectStore.fromUpdates([store.encodeState()]).store;
      if (!other) throw new Error("no copy");
      other.execute({
        type: "track.add",
        params: { timeline: "main", id: "doomed", kind: "video" },
      });
      store.applyUpdates([other.encodeState()]);
      other.execute({
        type: "clip.add",
        params: {
          timeline: "main",
          track: "doomed",
          id: "late",
          start: "20",
          duration: "1",
          source: { kind: "color", color: "#112233" },
        },
      });
      store.execute({ type: "track.remove", params: { timeline: "main", track: "doomed" } });
      store.applyUpdates([other.encodeState()]);
      return { ...context, video };
    };

    it("get a row of their own, so that they can be seen", async () => {
      const { editor } = await withLeftBehind();
      const row = editor.model?.rowOfClip.get("late");
      expect(row?.gone).toBe(true);
      expect(editor.model?.rows.filter(({ gone }) => gone)).toHaveLength(1);
    });

    it("can be deleted along with everything else", async () => {
      const { editor, commandFailed, addClip, main } = await withLeftBehind();
      addClip("a", 1, 1);
      editor.selectAll();
      editor.deleteSelection();
      expect(commandFailed).not.toHaveBeenCalled();
      expect(Object.keys(main().clips)).toEqual([]);
      expect(editor.model?.rows.some(({ gone }) => gone)).toBe(false);
    });

    it("can be dragged to a real track", async () => {
      const { editor, at, clip, video, drag, commandFailed } = await withLeftBehind();
      editor.zoomToFit();
      drag(at(20.5, "doomed"), at(20.5, video));
      expect(commandFailed).not.toHaveBeenCalled();
      expect(clip("late").track).toBe(video);
    });

    it("do not take other clips or new ones", async () => {
      const { editor, addClip, at, clip, video, drag, commandFailed, main } =
        await withLeftBehind();
      addClip("a", 0, 5);
      drag(at(1.5), at(1.5, "doomed"));
      expect(clip("a").track).toBe(video);
      editor.seek(0);
      editor.addColorClip();
      const added = Object.values(main().clips).find(({ id }) => !["a", "late"].includes(id));
      expect(added?.track).not.toBe("doomed");
      expect(commandFailed).not.toHaveBeenCalled();
    });
  });

  describe("copy and paste", () => {
    it("puts copies at the playhead, as far apart as they were", async () => {
      const { editor, addClip, main, selection } = await setup();
      addClip("a", 1, 1);
      addClip("b", 3, 1);
      editor.selectAll();
      editor.copySelection();
      editor.seek(150);
      editor.paste();
      const copies = Object.values(main().clips).filter(({ id }) => !["a", "b"].includes(id));
      expect(copies.map(({ start }) => start).toSorted()).toEqual(["5", "7"]);
      expect(selection().toSorted()).toEqual(copies.map(({ id }) => id).toSorted());
      expect(editor.frame).toBe(150);
    });

    it("puts a text back on a track like the one it was on, or on a new one like it", async () => {
      const { editor, main, store, video } = await setup();
      const run = (type: string, params: object) =>
        store.execute({ type, params: { timeline: "main", ...params } });
      run("track.add", { id: "words", kind: "caption" });
      const text = { duration: "1", source: { kind: "text", text: "字" } };
      run("clip.add", { id: "title", track: video, start: "0", ...text });
      run("clip.add", { id: "line", track: "words", start: "0", ...text });
      editor.selectAll();
      editor.copySelection();
      const kinds = () =>
        Object.values(main().clips)
          .filter(({ id }) => !["title", "line"].includes(id))
          .map(({ track }) => main().tracks[track]?.kind)
          .toSorted();
      editor.seek(150);
      editor.paste();
      expect(kinds()).toEqual(["caption", "video"]);
      store.undo();
      run("track.remove", { track: "words" });
      editor.seek(150);
      editor.paste();
      expect(kinds()).toEqual(["caption", "video"]);
    });

    it("goes after what is there, unless overwriting is on", async () => {
      const { editor, addClip, main, at } = await setup();
      addClip("a", 0, 2);
      addClip("b", 4, 2);
      editor.press(at(1));
      editor.release(at(1));
      editor.copySelection();
      editor.seek(150);
      editor.paste();
      let copy = Object.values(main().clips).find(({ id }) => !["a", "b"].includes(id));
      expect(copy?.start).toBe("6");
      editor.toggleOverwriting();
      editor.seek(150);
      editor.paste();
      expect(main().clips["b"]?.duration).toBe("1");
      copy = Object.values(main().clips).find(({ start }) => start === "5");
      expect(copy).toBeDefined();
    });

    it("keeps what was cut until it is pasted, which is one step to undo", async () => {
      const { editor, addClip, main, store } = await setup();
      addClip("a", 1, 1);
      editor.selectAll();
      const revision = store.revision;
      editor.cutSelection();
      expect(store.revision).toBe(revision);
      expect(main().clips["a"]).toBeDefined();
      expect([...editor.getSnapshot().cut]).toEqual(["a"]);
      editor.seek(150);
      editor.paste();
      expect(main().clips["a"]).toBeUndefined();
      expect(Object.values(main().clips).map(({ start }) => start)).toEqual(["5"]);
      expect(editor.getSnapshot().cut.size).toBe(0);
      store.undo();
      expect(Object.keys(main().clips)).toEqual(["a"]);
    });

    it("says that what was cut goes on as the clip it became, and what was copied does not", async () => {
      const { editor, addClip, main, store } = await setup();
      addClip("a", 1, 1);
      addClip("b", 3, 1);
      const moves: unknown[] = [];
      store.subscribe(() => moves.push(...(store.change?.facts ?? [])));
      editor.selectAll();
      editor.copySelection();
      editor.seek(150);
      editor.paste();
      expect(moves).toEqual([]);

      editor.seek(0);
      editor.selectOnly("a");
      editor.cutSelection();
      editor.seek(300);
      editor.paste();
      const [added] = Object.values(main().clips).filter(({ start }) => start === "10");
      expect(moves).toEqual([{ kind: "moved", from: "a", to: added?.id }]);
    });

    it("can paste what was cut onto its own place", async () => {
      const { editor, addClip, main } = await setup();
      addClip("a", 1, 2);
      editor.selectAll();
      editor.cutSelection();
      editor.seek(45);
      editor.paste();
      expect(Object.values(main().clips).map(({ start }) => start)).toEqual(["1.5"]);
    });

    it("can take a cut back, and then there is nothing to paste", async () => {
      const { editor, addClip, main } = await setup();
      addClip("a", 1, 1);
      editor.selectAll();
      editor.cutSelection();
      expect(editor.cancelCut()).toBe(true);
      expect(editor.cancelCut()).toBe(false);
      expect(editor.hasClipboard).toBe(false);
      editor.paste();
      expect(Object.keys(main().clips)).toEqual(["a"]);
    });

    it("forgets a cut when something else gets copied", async () => {
      const { editor, addClip, main, at } = await setup();
      addClip("a", 1, 1);
      addClip("b", 3, 1);
      editor.selectOnly("a");
      editor.cutSelection();
      editor.selectOnly("b");
      editor.copySelection();
      expect(editor.getSnapshot().cut.size).toBe(0);
      editor.seek(150);
      editor.paste();
      expect(main().clips["a"]).toBeDefined();
      expect(at(0)).toBeDefined();
    });

    it("forgets a clip that is gone from what was cut", async () => {
      const { editor, addClip, store } = await setup();
      addClip("a", 1, 1);
      editor.selectAll();
      editor.cutSelection();
      store.undo();
      expect(editor.getSnapshot().cut.size).toBe(0);
    });

    it("goes to another track when its own is locked, and to a new one when none is left", async () => {
      const { editor, addClip, main, video, commandFailed } = await setup();
      addClip("a", 1, 1);
      editor.selectAll();
      editor.copySelection();
      editor.updateTrack(video, { locked: true });
      editor.paste();
      const copy = Object.values(main().clips).find(({ id }) => id !== "a");
      expect(copy?.track).not.toBe(video);
      expect(commandFailed).not.toHaveBeenCalled();
    });

    it("has nothing to paste at first", async () => {
      const { editor, store } = await setup();
      const revision = store.revision;
      expect(editor.hasClipboard).toBe(false);
      editor.paste();
      expect(store.revision).toBe(revision);
    });
  });

  describe("locked tracks", () => {
    const click = (editor: TimelineEditor, pointer: Pointer) => {
      editor.press(pointer);
      editor.release(pointer);
    };

    it("show what is on them: a click selects the clip, a click next to it does not", async () => {
      const { editor, addClip, at, selection, video } = await setup();
      addClip("a", 1, 2);
      editor.updateTrack(video, { locked: true });
      click(editor, at(2));
      expect(selection()).toEqual(["a"]);
      click(editor, at(5));
      expect(selection()).toEqual([]);
    });

    it("go in and out of a selection with Shift, like any clip", async () => {
      const { editor, addClip, at, selection, video, audio } = await setup();
      addClip("a", 1, 2);
      addClip("b", 1, 2, audio);
      editor.updateTrack(video, { locked: true });
      click(editor, at(2, audio));
      click(editor, at(2, video, { shift: true }));
      expect(selection()).toEqual(["a", "b"]);
      click(editor, at(2, video, { shift: true }));
      expect(selection()).toEqual(["b"]);
    });

    it("stay out of what gets selected all at once", async () => {
      const { editor, addClip, at, drag, selection, video, audio } = await setup();
      addClip("a", 1, 2);
      addClip("b", 1, 2, audio);
      editor.updateTrack(video, { locked: true });
      drag(at(0.5), at(5, audio));
      expect(selection()).toEqual(["b"]);
      editor.selectAll();
      expect(selection()).toEqual(["b"]);
    });

    it("stay selected when they get locked", async () => {
      const { editor, addClip, selection, video } = await setup();
      addClip("a", 1, 2);
      editor.selectAll();
      editor.updateTrack(video, { locked: true });
      expect(selection()).toEqual(["a"]);
    });

    it("start a box when pressed on", async () => {
      const { editor, addClip, at, drag, selection, video, audio } = await setup();
      addClip("a", 1, 2);
      addClip("b", 1, 2, audio);
      editor.updateTrack(video, { locked: true });
      drag(at(2), at(2.5, audio));
      expect(selection()).toEqual(["b"]);
    });

    it("leave the selection alone until it is clear what a press means", async () => {
      const { editor, addClip, at, selection, video, audio } = await setup();
      addClip("a", 1, 2);
      addClip("b", 1, 2, audio);
      editor.updateTrack(video, { locked: true });
      click(editor, at(2, audio));
      editor.press(at(2));
      expect(selection()).toEqual(["b"]);
      editor.release(at(2));
      expect(selection()).toEqual(["a"]);
    });

    it("go back to what was selected when a box from them is cancelled", async () => {
      const { editor, addClip, at, selection, video, audio } = await setup();
      addClip("a", 1, 2);
      addClip("b", 1, 2, audio);
      editor.updateTrack(video, { locked: true });
      click(editor, at(2, audio));
      editor.press(at(2));
      editor.drag(at(2.5, audio));
      editor.cancelDrag();
      expect(selection()).toEqual(["b"]);
    });

    it("cannot be moved, trimmed, cut or deleted while selected", async () => {
      const { editor, store, addClip, at, drag, clip, selection, video, commandFailed } =
        await setup();
      addClip("a", 1, 2);
      editor.selectAll();
      editor.seek(frameAt(2, editor.model?.rate as never));
      editor.updateTrack(video, { locked: true });
      const { revision } = store;

      expect(editor.canChangeSelection).toBe(false);
      expect(editor.canSplit).toBe(false);
      editor.deleteSelection();
      editor.splitAtPlayhead();
      editor.cutSelection();
      expect(editor.getSnapshot().cut.size).toBe(0);
      expect(editor.hasClipboard).toBe(false);
      expect(selection()).toEqual(["a"]);

      drag(at(2), at(4));
      drag(at(1), at(1.5));
      drag(at(3), at(3.5));
      expect(store.revision).toBe(revision);
      expect(clip("a").start).toBe("1");
      expect(clip("a").duration).toBe("2");
      expect(commandFailed).not.toHaveBeenCalled();
    });

    /** One clip that is free and one that is locked, both selected. */
    const withBoth = async () => {
      const context = await setup();
      const { editor, addClip, at, video, audio } = context;
      addClip("a", 1, 2);
      addClip("b", 1, 2, audio);
      editor.updateTrack(audio, { locked: true });
      click(editor, at(2, video));
      click(editor, at(2, audio, { shift: true }));
      expect(context.selection()).toEqual(["a", "b"]);
      return context;
    };

    it("stay behind when the rest of a selection goes", async () => {
      const { editor, main, commandFailed } = await withBoth();
      expect(editor.canChangeSelection).toBe(true);
      editor.deleteSelection();
      expect(Object.keys(main().clips)).toEqual(["b"]);
      expect(commandFailed).not.toHaveBeenCalled();
    });

    it("stay behind when the rest of a selection is cut and pasted", async () => {
      const { editor, main, clip, commandFailed } = await withBoth();
      editor.cutSelection();
      expect([...editor.getSnapshot().cut]).toEqual(["a"]);
      editor.seek(frameAt(5, editor.model?.rate as never));
      editor.paste();
      expect(Object.keys(main().clips)).toHaveLength(2);
      expect(clip("b").start).toBe("1");
      expect(main().clips["a"]).toBeUndefined();
      expect(commandFailed).not.toHaveBeenCalled();
    });

    it("stay whole when the rest of a selection is split", async () => {
      const { editor, main, clip, commandFailed } = await withBoth();
      editor.seek(frameAt(2, editor.model?.rate as never));
      expect(editor.canSplit).toBe(true);
      editor.splitAtPlayhead();
      expect(Object.keys(main().clips)).toHaveLength(3);
      expect(clip("b").duration).toBe("2");
      expect(commandFailed).not.toHaveBeenCalled();
    });

    it("can be copied, because that leaves them as they are", async () => {
      const { editor, addClip, at, main, video, audio, commandFailed } = await setup();
      addClip("a", 1, 2);
      editor.addTrack("video");
      editor.updateTrack(video, { locked: true });
      click(editor, at(2));
      editor.copySelection();
      editor.seek(frameAt(5, editor.model?.rate as never));
      editor.paste();
      const copies = Object.values(main().clips).filter(({ id }) => id !== "a");
      expect(copies).toHaveLength(1);
      expect(copies[0]?.track).not.toBe(video);
      expect(copies[0]?.track).not.toBe(audio);
      expect(commandFailed).not.toHaveBeenCalled();
    });

    it("are not part of what a cut waits to take away, once they get locked", async () => {
      const { editor, addClip, video, selection } = await setup();
      addClip("a", 1, 2);
      editor.selectAll();
      editor.cutSelection();
      editor.updateTrack(video, { locked: true });
      expect(editor.getSnapshot().cut.size).toBe(0);
      expect(selection()).toEqual(["a"]);
    });
  });

  describe("files", () => {
    const withAssets = async () => {
      const context = await setup();
      const add = (id: string, asset: object) =>
        context.store.execute({
          type: "asset.add",
          params: {
            id,
            asset: { path: `assets/${id}`, name: `${id} 文件`, ...asset },
          },
        });
      add("pic", { kind: "image" });
      add("song", { kind: "audio", info: { duration: "3.01" } });
      add("film", { kind: "video", info: { duration: "2", hasAudio: true } });
      add("mute", { kind: "video", info: { duration: "2" } });
      const clips = () => Object.values(context.main().clips);
      return { ...context, clips };
    };

    it("puts a picture on a video track, for a few seconds", async () => {
      const { editor, clips, video } = await withAssets();
      editor.addAsset("pic");
      expect(clips()[0]).toMatchObject({ track: video, duration: "5", name: "pic 文件" });
    });

    it("puts sound on an audio track, whole frames long", async () => {
      const { editor, clips, audio } = await withAssets();
      editor.addAsset("song");
      expect(clips()[0]?.track).toBe(audio);
      expect(clips()[0]?.duration).toBe("3");
    });

    it("makes two linked clips of a video with sound, in one step", async () => {
      const { editor, clips, store, selection } = await withAssets();
      editor.addAsset("film");
      expect(clips()).toHaveLength(2);
      expect(new Set(clips().map(({ link }) => link)).size).toBe(1);
      expect(
        clips()
          .map(({ source }) => source.kind)
          .toSorted(),
      ).toEqual(["audio", "video"]);
      expect(selection()).toHaveLength(2);
      store.undo();
      expect(clips()).toHaveLength(0);
    });

    it("makes one clip of a video without sound", async () => {
      const { editor, clips } = await withAssets();
      editor.addAsset("mute");
      expect(clips()).toHaveLength(1);
    });

    it("goes after what is there, on all its tracks, when it was dropped", async () => {
      const { editor, clips, addClip, audio } = await withAssets();
      addClip("x", 0, 4, audio);
      editor.addAsset("film", { lane: 0, seconds: 0 });
      const added = clips().filter(({ id }) => id !== "x");
      expect(added.map(({ start }) => start)).toEqual(["4", "4"]);
    });

    describe("with a click, right at the playhead", () => {
      const at = (editor: TimelineEditor, seconds: number) =>
        editor.seek(frameAt(seconds, editor.model?.rate as never));
      const added = (clips: () => ClipState[], ...old: string[]) =>
        clips().filter(({ id }) => !old.includes(id));

      it("goes on the track of the selected clip, when nothing is in the way there", async () => {
        const { editor, clips, store, addClip, selection } = await withAssets();
        store.execute({ type: "track.add", params: { timeline: "main", id: "up", kind: "video" } });
        addClip("x", 0, 1, "up");
        editor.selectOnly("x");
        at(editor, 3);
        editor.addAsset("pic");
        const [clip] = added(clips, "x");
        expect(clip).toMatchObject({ track: "up", start: "3" });
        expect(selection()).toEqual([clip?.id]);
      });

      it("goes on the first free track of the kind when that one is in the way", async () => {
        const { editor, clips, store, addClip, video } = await withAssets();
        store.execute({ type: "track.add", params: { timeline: "main", id: "up", kind: "video" } });
        addClip("x", 0, 4, "up");
        editor.selectOnly("x");
        at(editor, 2);
        editor.addAsset("pic");
        expect(added(clips, "x")[0]).toMatchObject({ track: video, start: "2" });
      });

      it("makes a track when every one of the kind is in the way, in one step", async () => {
        const { editor, clips, addClip, video, audio, main, store } = await withAssets();
        addClip("x", 0, 4);
        addClip("y", 3, 4, audio);
        const tracks = Object.keys(main().tracks).length;
        at(editor, 3);
        editor.addAsset("film");
        const both = added(clips, "x", "y");
        expect(both).toHaveLength(2);
        expect(both.map(({ start }) => start)).toEqual(["3", "3"]);
        expect(both.every(({ track }) => track !== video && track !== audio)).toBe(true);
        expect(Object.keys(main().tracks)).toHaveLength(tracks + 2);
        expect(main().clips["x"]?.duration).toBe("4");
        store.undo();
        expect(added(clips, "x", "y")).toEqual([]);
        expect(Object.keys(main().tracks)).toHaveLength(tracks);
      });

      it("fits right where a clip ends, and leaves locked tracks alone", async () => {
        const { editor, clips, store, addClip, video } = await withAssets();
        addClip("x", 0, 2);
        store.execute({ type: "track.add", params: { timeline: "main", id: "up", kind: "video" } });
        editor.updateTrack("up", { locked: true });
        editor.selectOnly("x");
        at(editor, 2);
        editor.addAsset("pic");
        expect(added(clips, "x")[0]).toMatchObject({ track: video, start: "2" });
        at(editor, 1);
        editor.addAsset("mute");
        const track = clips().find(({ start }) => start === "1")?.track;
        expect(track).not.toBe(video);
        expect(track).not.toBe("up");
      });
    });

    it("goes to the track it was dropped on, or else to one that can take it", async () => {
      const { editor, clips, store, audio, video } = await withAssets();
      store.execute({ type: "track.add", params: { timeline: "main", id: "up", kind: "video" } });
      const row = (id: string) => editor.model?.rows.find((item) => item.id === id);
      editor.addAsset("mute", { lane: (row("up")?.top ?? 0) + 2, seconds: 1 });
      expect(clips()[0]).toMatchObject({ track: "up", start: "1" });
      editor.addAsset("pic", { lane: (row(audio)?.top ?? 0) + 2, seconds: 6 });
      expect(clips().find(({ start }) => start === "6")?.track).toBe(video);
    });

    it("shows where a drop lands, snapped, and lands right there", async () => {
      const { editor, clips, addClip, at, audio, video } = await withAssets();
      addClip("x", 0, 4);
      const reach = editor.dropPlaceAt(at(1)).snap ?? 0;
      expect(reach).toBeGreaterThan(0);
      // A little after the end of x: the start snaps to it.
      const near = at(4 + reach / 2);
      editor.showDrop(near, [{ kind: "asset", id: "film" }]);
      const shown = editor.preview?.adding ?? [];
      expect(shown.map(({ kind, row, start, end }) => [kind, row, start, end])).toEqual([
        ["video", video, 4, 6],
        ["audio", audio, 4, 6],
      ]);
      expect(editor.preview?.snap).toBe(4);
      editor.showDrop(undefined);
      expect(editor.preview).toBeUndefined();
      editor.addAsset("film", editor.dropPlaceAt(near));
      expect(
        clips()
          .filter(({ id }) => id !== "x")
          .map(({ start, track }) => [start, track]),
      ).toEqual([
        ["4", video],
        ["4", audio],
      ]);
    });

    it("snaps its end too, and not with Alt, and says what it would overwrite", async () => {
      const { editor, addClip, at, video } = await withAssets();
      addClip("x", 4, 2);
      // A clip of two seconds ending a little before x: its end goes to the start of x.
      const reach = editor.dropPlaceAt(at(1)).snap ?? 0;
      editor.showDrop(at(2 - reach / 2), [{ kind: "asset", id: "mute" }]);
      expect(editor.preview?.adding?.[0]).toMatchObject({ row: video, start: 2, end: 4 });
      editor.showDrop(at(2 - reach / 2, video, { alt: true }), [{ kind: "asset", id: "mute" }]);
      expect(editor.preview?.adding?.[0]?.start).toBeLessThan(2);
      // Overwriting, it stays where it is, over what it would cover.
      if (!editor.getSnapshot().overwriting) editor.toggleOverwriting();
      editor.showDrop(at(5), [{ kind: "asset", id: "mute" }]);
      expect(editor.preview?.adding?.[0]).toMatchObject({ row: video, start: 5, end: 7 });
      expect(editor.preview?.covered?.map(({ from, to }) => [from, to])).toEqual([[5, 6]]);
      // Without one of its kind that can take it, a new track.
      editor.updateTrack(video, { locked: true });
      editor.showDrop(at(8), [{ kind: "asset", id: "mute" }]);
      expect(editor.preview?.adding?.[0]).toMatchObject({ kind: "video", row: undefined });
    });

    it("says where a click put it, lights it up and scrolls to it", async () => {
      const { editor, video } = await withAssets();
      vi.useFakeTimers();
      try {
        // Zoomed in on the start, the end of the timeline is far out of sight.
        for (let step = 0; step < 12; step++) editor.zoomAround(0, 2);
        editor.seek(frameAt(9, editor.model?.rate as never));
        editor.setScroll(0, 0);
        expect(editor.xAt(9)).toBeGreaterThan(editor.width);
        const added = editor.addAsset("pic");
        expect(added).toMatchObject({ start: 9, tracks: [{ kind: "video", number: 1 }] });
        const [clip = ""] = added?.clips ?? [];
        expect(editor.flashOf("clips", clip)).toBe(1);
        expect(editor.flashesOn(clip)).toBe(true);
        expect(editor.model?.rowOfClip.get(clip)?.id).toBe(video);
        // It is in the middle now, and the playhead stayed.
        expect(Math.abs(editor.xAt(11.5) - editor.width / 2)).toBeLessThan(2);
        expect(editor.frame).toBe(frameAt(9, editor.model?.rate as never));
        vi.advanceTimersByTime(FLASH_MS * 2);
        expect(editor.flashesOn(clip)).toBe(false);
      } finally {
        vi.useRealTimers();
      }
    });

    it("makes a track when there is none", async () => {
      const { editor, clips, audio, main } = await withAssets();
      editor.removeTrack(audio);
      editor.addAsset("song");
      expect(main().tracks[clips()[0]?.track as string]?.kind).toBe("audio");
    });

    describe("a scene", () => {
      const withScenes = async () => {
        const context = await withAssets();
        const page = { "index.html": "<p>a</p>" };
        const scene = { name: "片头", entry: "index.html", runtime: 1 };
        context.store.execute({
          type: "scene.add",
          params: { id: "s", manifest: scene, files: page },
        });
        return context;
      };

      it("goes on a video track at the playhead, with the name of the scene", async () => {
        const { editor, clips, video, selection } = await withScenes();
        editor.seek(30);
        editor.addScene("s");
        expect(clips()[0]).toMatchObject({
          track: video,
          start: "1",
          duration: "5",
          name: "片头",
          source: { kind: "scene", scene: "s" },
        });
        expect(selection()).toHaveLength(1);
      });

      it("goes on a free track at the playhead, and never over what is there", async () => {
        const { editor, clips, addClip, video, store } = await withScenes();
        addClip("x", 0, 2);
        editor.toggleOverwriting();
        editor.addScene("s");
        const scene = clips().find(({ id }) => id !== "x");
        expect(scene?.start).toBe("0");
        expect(scene?.track).not.toBe(video);
        expect(clips().find(({ id }) => id === "x")?.duration).toBe("2");
        store.undo();
        expect(clips()).toHaveLength(1);
      });

      const blank = blankScene("Scene 1", { param: "Title", title: "Hello" });

      it("a new one goes to the playhead too, as long as it says", async () => {
        const { editor, clips, addClip, video } = await withScenes();
        addClip("x", 0, 2);
        editor.seek(30);
        editor.addNewScene({ ...blank, duration: 3 });
        const made = clips().find(({ id }) => id !== "x");
        expect(made).toMatchObject({ start: "1", duration: "3" });
        expect(made?.track).not.toBe(video);
      });

      it("a new one after a clip goes on its track, once there is room", async () => {
        const { editor, clips, addClip, video } = await withScenes();
        addClip("x", 0, 2);
        addClip("y", 3, 2);
        editor.addNewScene({ ...blank, duration: 3 }, { after: "x" });
        expect(clips().find(({ name }) => name === "Scene 1")).toMatchObject({
          track: video,
          start: "5",
        });
      });

      it("a new one that shows what is under it goes above all that is there", async () => {
        const { editor, clips, addClip, store } = await withScenes();
        for (const id of ["two", "three"])
          store.execute({ type: "track.add", params: { timeline: "main", id, kind: "video" } });
        addClip("x", 0, 2, "two");
        editor.addNewScene({ ...blank, over: true });
        const made = clips().find(({ name }) => name === "Scene 1");
        expect(made).toMatchObject({ track: "three", start: "0" });
        store.undo();
        addClip("top", 0, 2, "three");
        editor.addNewScene({ ...blank, over: true });
        const track = clips().find(({ name }) => name === "Scene 1")?.track as string;
        expect(["two", "three"]).not.toContain(track);
        expect(editor.model?.rows[0]?.id).toBe(track);
      });

      it("goes to the track it was dropped on", async () => {
        const { editor, clips, store } = await withScenes();
        store.execute({ type: "track.add", params: { timeline: "main", id: "up", kind: "video" } });
        const row = editor.model?.rows.find((item) => item.id === "up");
        editor.addScene("s", { lane: (row?.top ?? 0) + 2, seconds: 1 });
        expect(clips()[0]).toMatchObject({ track: "up", start: "1" });
      });

      it("makes a track when there is none", async () => {
        const { editor, clips, video, main } = await withScenes();
        editor.removeTrack(video);
        editor.addScene("s");
        expect(main().tracks[clips()[0]?.track as string]?.kind).toBe("video");
      });

      it("does nothing for a scene that is not there", async () => {
        const { editor, clips } = await withScenes();
        editor.addScene("nope");
        expect(clips()).toEqual([]);
      });

      it("leaves a locked track alone", async () => {
        const { editor, clips, video, store, commandFailed, main } = await withScenes();
        store.execute({
          type: "track.update",
          params: { timeline: "main", track: video, changes: { locked: true } },
        });
        editor.addScene("s");
        expect(commandFailed).not.toHaveBeenCalled();
        expect(main().tracks[clips()[0]?.track as string]?.locked).toBeUndefined();
      });

      it("a new one comes with its files and a clip, in one step", async () => {
        const { editor, clips, store, selection } = await withAssets();
        const before = store.getState().files;
        editor.addNewScene(blank);
        const clip = clips()[0] as ClipState;
        const id = clip.source["scene" as never] as string;
        expect(clip.name).toBe("Scene 1");
        const { scenes, files } = store.getState();
        expect(scenes[id]).toMatchObject({ name: "Scene 1", entry: "index.html", runtime: 1 });
        expect(files[`scenes/${id}/index.html`]).toContain('data-param="title"');
        expect(selection()).toEqual([clip.id]);
        store.undo();
        expect(clips()).toEqual([]);
        expect(store.getState().scenes).toEqual({});
        expect(store.getState().files).toEqual(before);
      });

      it("the template is what commands take", async () => {
        const { store } = await withAssets();
        const params = { id: "t", ...blank };
        expect(store.execute({ type: "scene.add", params }).ok).toBe(true);
      });
    });

    describe("once on the timeline", () => {
      const linked = async () => {
        const context = await withAssets();
        const { editor, clips, video } = context;
        editor.seek(30);
        editor.addAsset("film");
        editor.clearSelection();
        const picture = clips().find(({ track }) => track === video);
        const sound = clips().find(({ track }) => track !== video);
        if (!picture || !sound) throw new Error("no clips");
        return { ...context, picture: picture.id, sound: sound.id, soundTrack: sound.track };
      };

      it("select and move together", async () => {
        const { editor, at, drag, clip, sound, selection, picture } = await linked();
        editor.press(at(2));
        editor.release(at(2));
        expect(selection()).toEqual([picture, sound].toSorted());
        drag(at(2), at(4));
        expect(clip(sound).start).toBe("3");
        expect(clip(picture).start).toBe("3");
      });

      it("trim together", async () => {
        const { at, drag, clip, sound, picture } = await linked();
        const edge = { ...at(3), x: at(3).x - 2 };
        drag(edge, { ...at(2), x: at(2).x - 2 });
        expect(clip(picture).duration).toBe("1");
        expect(clip(sound).duration).toBe("1");
      });

      it("stop at the end of their content", async () => {
        const { at, drag, clip, picture, commandFailed } = await linked();
        const start = at(1);
        const inward = { ...at(3), x: at(3).x - 2 };
        drag(inward, at(2.5));
        drag({ ...at(2.5), x: at(2.5).x - 2 }, at(9));
        expect(clip(picture).duration).toBe("2");
        expect(commandFailed).not.toHaveBeenCalled();
        expect(start).toBeDefined();
      });

      it("go when one of them is deleted", async () => {
        const { editor, clips, picture } = await linked();
        editor.selectOnly(picture);
        editor.deleteSelection();
        expect(clips()).toHaveLength(0);
      });
    });
  });

  describe("multiple selection", () => {
    it("adds with a click, takes away with another, and an empty click changes nothing", async () => {
      const { editor, addClip, at, selection } = await setup();
      addClip("a", 1, 1);
      addClip("b", 3, 1);
      editor.toggleMultiSelecting();
      const click = (pointer: Pointer) => {
        editor.press(pointer);
        editor.release(pointer);
      };
      click(at(1.5));
      click(at(3.5));
      expect(selection()).toEqual(["a", "b"]);
      click(at(8));
      expect(selection()).toEqual(["a", "b"]);
      click(at(1.5));
      expect(selection()).toEqual(["b"]);
    });

    it("still drags what is selected", async () => {
      const { editor, addClip, at, clip, drag } = await setup();
      addClip("a", 1, 1);
      addClip("b", 3, 1);
      editor.toggleMultiSelecting();
      editor.selectAll();
      drag(at(1.5), at(2.5));
      expect(clip("a").start).toBe("2");
      expect(clip("b").start).toBe("4");
    });
  });

  describe("playing", () => {
    it("moves the playhead with the clock, and stops at the end", async () => {
      const { editor } = await setup();
      editor.togglePlayback();
      editor.tick(1000);
      editor.tick(2000);
      expect(editor.frame).toBe(30);
      editor.tick(20_000);
      expect(editor.frame).toBe(300);
      expect(editor.getSnapshot().playing).toBe(false);
    });

    it("carries on from where people click", async () => {
      const { editor } = await setup();
      editor.togglePlayback();
      editor.tick(0);
      editor.seek(150);
      editor.tick(1000);
      editor.tick(2000);
      expect(editor.frame).toBe(180);
    });

    it("starts over from the end, and pauses", async () => {
      const { editor } = await setup();
      editor.seekToEnd();
      editor.togglePlayback();
      expect(editor.frame).toBe(0);
      editor.togglePlayback();
      editor.tick(5000);
      expect(editor.frame).toBe(0);
    });

    it("goes on when the timeline is not on screen", async () => {
      const { editor } = await setup();
      editor.togglePlayback();
      editor.setViewport(0, 0);
      expect(editor.getSnapshot().playing).toBe(true);
    });
  });

  describe("typing the end of the timeline", () => {
    it("moves it, and not in front of the last clip", async () => {
      const { editor, addClip } = await setup();
      addClip("a", 1, 2);
      editor.setEnd(600);
      expect(editor.model?.duration).toBe(20);
      editor.setEnd(30);
      expect(editor.model?.duration).toBe(3);
    });
  });

  it("keeps the width of the track headers within limits, and remembers it", async () => {
    const { editor, saved } = await setup();
    editor.setHeaderWidth(9999);
    expect(editor.getSnapshot().headerWidth).toBe(360);
    editor.setHeaderWidth(10);
    expect(editor.getSnapshot().headerWidth).toBe(96);
    editor.setHeaderWidth(200);
    editor.saveHeaderWidth();
    await vi.advanceTimersByTimeAsync(0);
    expect(saved.get("timeline")).toMatchObject({ headerWidth: 200 });
  });

  describe("how people like to work", () => {
    it("does not overwrite until told to, and remembers", async () => {
      const { editor, saved } = await setup();
      expect(editor.getSnapshot().overwriting).toBe(false);
      editor.toggleOverwriting();
      await vi.advanceTimersByTimeAsync(0);
      expect(saved.get("timeline")).toMatchObject({ overwriting: true, snapping: true });
    });

    it("comes back with what was saved, and ignores what it cannot read", async () => {
      const { editor, settings, saveInOtherWindow } = await setup();
      await settings.save("timeline", { version: 1, snapping: false, overwriting: true });
      await editor.load();
      expect(editor.getSnapshot()).toMatchObject({ snapping: false, overwriting: true });
      saveInOtherWindow({ version: 9 });
      expect(editor.getSnapshot().overwriting).toBe(true);
      saveInOtherWindow({ version: 1, snapping: true, overwriting: false });
      expect(editor.getSnapshot().overwriting).toBe(false);
    });
  });

  describe("the frame rate", () => {
    it("is the one of the project, not of a format", async () => {
      const { editor, store } = await setup();
      store.execute({ type: "project.setFrameRate", params: { fps: "24" } });
      expect(editor.model?.rate.fps).toBe(24);
      expect(store.getState().manifest.formats[0]?.fps).toBe("30");
    });

    it("keeps the playhead at the same moment when it changes", async () => {
      const { editor, store } = await setup();
      editor.seek(60);
      store.execute({ type: "project.setFrameRate", params: { fps: "24" } });
      expect(editor.frame).toBe(48);
    });

    it("leaves clips where they are, and new ones land on its frames", async () => {
      const { editor, addClip, at, clip, drag, store } = await setup();
      editor.toggleSnapping();
      addClip("a", 1, 2);
      store.execute({ type: "project.setFrameRate", params: { fps: "24" } });
      expect(clip("a").start).toBe("1");
      drag(at(2), at(3.02));
      expect(clip("a").start).toBe("2");
    });
  });

  describe("the height of rows", () => {
    it("grows and shrinks within limits", async () => {
      const { editor } = await setup();
      const before = editor.model?.rows[0]?.height as number;
      editor.rowsTaller();
      expect(editor.model?.rows[0]?.height).toBeGreaterThan(before);
      editor.zoomRowsAround(100, 100);
      expect(editor.rowScale).toBe(3);
      editor.zoomRowsAround(100, 0.001);
      expect(editor.rowScale).toBe(0.6);
    });

    it("keeps the row under the mouse in place", async () => {
      const { editor, store, audio } = await setup();
      for (let index = 0; index < 12; index++) {
        store.execute({ type: "track.add", params: { timeline: "main", kind: "video" } });
      }
      editor.setScroll(0, 200);
      const row = () => editor.model?.rows.find(({ id }) => id === audio);
      const y = 300;
      const share = () => editor.laneAt(y) / (editor.model?.height as number);
      const before = share();
      editor.zoomRowsAround(y, 1.5);
      expect(share()).toBeCloseTo(before, 1);
      expect(row()).toBeDefined();
    });

    it("waits while a clip is being dragged", async () => {
      const { editor, addClip, at } = await setup();
      addClip("a", 1, 1);
      editor.press(at(1.5));
      editor.zoomRowsAround(100, 2);
      expect(editor.rowScale).toBe(1);
      editor.cancelDrag();
    });

    it("comes back after a reload", async () => {
      const memory = memoryWindow();
      const { editor, session, store } = await setup(memory);
      const id = store.getState().manifest.id;
      editor.rowsTaller();
      const scale = editor.rowScale;
      await session.close();
      await session.open(id);
      expect(editor.rowScale).toBe(scale);
    });

    it("tells when something snapped to the playhead", async () => {
      const { editor, addClip, at } = await setup();
      addClip("a", 1, 1);
      editor.seek(150);
      expect(editor.isSnappedToPlayhead).toBe(false);
      editor.press(at(1.5));
      editor.drag(at(5.53));
      expect(editor.preview?.snap).toBe(5);
      expect(editor.isSnappedToPlayhead).toBe(true);
      editor.cancelDrag();
    });
  });

  describe("the order of tracks", () => {
    const withTracks = async () => {
      const context = await setup();
      for (const id of ["v2", "v3"]) {
        context.store.execute({
          type: "track.add",
          params: { timeline: "main", id, kind: "video" },
        });
      }
      context.store.execute({
        type: "track.add",
        params: { timeline: "main", id: "a2", kind: "audio" },
      });
      const order = () => context.editor.model?.rows.map(({ id }) => id) ?? [];
      return { ...context, order };
    };

    it("changes by dragging, top to bottom as people see it", async () => {
      const { editor, order, video, store } = await withTracks();
      expect(order().slice(0, 3)).toEqual(["v3", "v2", video]);
      editor.moveTrack("v3", 2);
      expect(order().slice(0, 3)).toEqual(["v2", video, "v3"]);
      editor.moveTrack("v3", 0);
      expect(order().slice(0, 3)).toEqual(["v3", "v2", video]);
      editor.moveTrack(video, 1);
      expect(order().slice(0, 3)).toEqual(["v3", video, "v2"]);
      store.undo();
      expect(order().slice(0, 3)).toEqual(["v3", "v2", video]);
    });

    it("works for tracks that count downwards too", async () => {
      const { editor, order, audio } = await withTracks();
      expect(order().slice(3)).toEqual([audio, "a2"]);
      editor.moveTrack(audio, 1);
      expect(order().slice(3)).toEqual(["a2", audio]);
      editor.moveTrack(audio, 0);
      expect(order().slice(3)).toEqual([audio, "a2"]);
    });

    it("says where a dragged track would land", async () => {
      const { editor } = await withTracks();
      expect(editor.trackDrop("v3", 0).index).toBe(0);
      const rows = editor.model?.rows ?? [];
      const bottom = (rows[2]?.top ?? 0) + 40;
      expect(editor.trackDrop("v3", bottom).index).toBe(2);
      expect(editor.trackDrop("v3", 1000).index).toBe(2);
    });

    it("stays among tracks of its kind", async () => {
      const { editor, order, audio } = await withTracks();
      const before = order();
      editor.moveTrack(audio, 5);
      expect(order().filter((id) => id === audio || id === "a2")).toEqual(["a2", audio]);
      expect(order().slice(0, 3)).toEqual(before.slice(0, 3));
    });

    it("moves one place from the menu, and stops at the ends", async () => {
      const { editor, order, video } = await withTracks();
      editor.shiftTrack("v2", -1);
      expect(order().slice(0, 3)).toEqual(["v2", "v3", video]);
      editor.shiftTrack("v2", -1);
      expect(order().slice(0, 3)).toEqual(["v2", "v3", video]);
      editor.shiftTrack("v3", 1);
      expect(order().slice(0, 3)).toEqual(["v2", video, "v3"]);
    });

    it("writes nothing when a track stays where it is", async () => {
      const { editor, store } = await withTracks();
      const revision = store.revision;
      editor.moveTrack("v2", 1);
      expect(store.revision).toBe(revision);
    });
  });

  it("adds, changes and removes tracks", async () => {
    const { editor, main } = await setup();
    const before = Object.keys(main().tracks);
    editor.addTrack("caption");
    const added = Object.keys(main().tracks).find((id) => !before.includes(id)) as string;
    expect(main().tracks[added]?.kind).toBe("caption");
    expect(editor.model?.rows[0]?.id).toBe(added);
    editor.updateTrack(added, { name: "字幕" });
    expect(main().tracks[added]?.name).toBe("字幕");
    editor.removeTrack(added);
    expect(main().tracks[added]).toBeUndefined();
  });

  it("says so when a command fails", async () => {
    const { editor, addClip, video, commandFailed, store } = await setup();
    addClip("a", 1, 1);
    store.execute({
      type: "project.setTags",
      params: { tags: [{ name: "已发布", locked: true }] },
    });
    editor.removeTrack(video);
    expect(commandFailed).toHaveBeenCalledOnce();
  });
});

describe("what a window remembers", () => {
  const remembered = (memory: ReturnType<typeof memoryWindow>, id: string) =>
    JSON.parse(memory.read(`timeline.${id}`) ?? "{}") as { frame?: number };

  it("keeps the view a moment after it changes", async () => {
    const memory = memoryWindow();
    const { editor, store } = await setup(memory);
    editor.zoomAround(100, 3);
    editor.seek(45);
    await vi.advanceTimersByTimeAsync(1000);
    expect(remembered(memory, store.getState().manifest.id).frame).toBe(45);
  });

  it("does not wait when the page goes away", async () => {
    const memory = memoryWindow();
    const { editor, store } = await setup(memory);
    editor.seek(45);
    editor.flush();
    expect(remembered(memory, store.getState().manifest.id).frame).toBe(45);
  });

  it("opens with the view of that project", async () => {
    const memory = memoryWindow();
    const { editor, session, store } = await setup(memory);
    const id = store.getState().manifest.id;
    editor.zoomAround(100, 3);
    editor.seek(45);
    const zoom = editor.pixelsPerSecond;
    await session.close();
    await session.create("另一个");
    expect(editor.frame).toBe(0);
    await session.close();
    await session.open(id);
    expect(editor.frame).toBe(45);
    expect(editor.pixelsPerSecond).toBe(zoom);
  });

  it.each([
    ["no JSON", "{oops"],
    ["missing numbers", '{"frame":1}'],
    ["negative numbers", '{"pixelsPerSecond":-1,"scrollX":0,"scrollY":0,"frame":0}'],
  ])("ignores what it cannot use: %s", async (_, text) => {
    const memory = memoryWindow();
    const read = vi.spyOn(memory, "read").mockReturnValue(text);
    const { editor } = await setup(memory);
    expect(read).toHaveBeenCalled();
    expect(editor.pixelsPerSecond).toBeGreaterThan(0);
    expect(editor.frame).toBe(0);
  });
});

describe("without a project", () => {
  it("has nothing to show, and does not mind being asked", async () => {
    const { editor, session } = await setup();
    await session.close();
    expect(editor.model).toBeUndefined();
    editor.seek(10);
    editor.addColorClip();
    editor.deleteSelection();
    editor.splitAtPlayhead();
    editor.press({ x: 10, y: 10, shift: false, alt: false, mod: false });
    expect(editor.frame).toBe(0);
  });

  it("starts over with the next project", async () => {
    const { editor, session, addClip } = await setup();
    addClip("a", 1, 1);
    editor.selectAll();
    editor.seek(100);
    await session.close();
    await session.create("下一个");
    expect(editor.model?.boxes.size).toBe(0);
    expect(editor.getSnapshot().selection.size).toBe(0);
    expect(editor.frame).toBe(0);
  });
});

describe("telling the screen", () => {
  it("does not bother React with what only the canvas needs", async () => {
    const { editor } = await setup();
    const react = vi.fn<() => void>();
    const canvas = vi.fn<() => void>();
    editor.subscribe(react);
    editor.subscribeView(canvas);
    editor.setScroll(1, 0);
    editor.zoomAround(0, 2);
    editor.seek(10);
    expect(react).not.toHaveBeenCalled();
    expect(canvas).toHaveBeenCalledTimes(3);
  });

  it("keeps the snapshot while nothing it holds changes", async () => {
    const { editor } = await setup();
    const before = editor.getSnapshot();
    editor.setScroll(1, 0);
    editor.seek(10);
    expect(editor.getSnapshot()).toBe(before);
  });

  it("keeps the model when another part of the project changes", async () => {
    const { editor, store } = await setup();
    const before = editor.model;
    store.execute({ type: "project.rename", params: { name: "新名字" } });
    expect(editor.model).toBe(before);
  });
});

describe("effects from their tab", () => {
  /** a and b on the picture, a sound under them. */
  async function clips() {
    const context = await setup();
    const { addClip, video, audio } = context;
    addClip("a", 2, 3, video);
    addClip("b", 6, 3, video);
    addClip("s", 2, 3, audio);
    return context;
  }

  const listOf = (clip: ClipState | undefined) =>
    clip
      ? effectsOf(clip).map(({ type, enabled }) => (enabled === false ? `${type} off` : type))
      : [];

  it("go last on the clip they are dropped on, which lights up all of it, and not on sound", async () => {
    const { editor, at, main, audio } = await clips();
    expect(editor.showEffectDrop(at(2.5, audio))).toBe(false);
    expect(editor.preview).toBeUndefined();
    expect(editor.showEffectDrop(at(5.5))).toBe(false);
    expect(editor.showEffectDrop(at(3))).toBe(true);
    expect(editor.preview?.transitionDrop).toMatchObject({ start: 2, end: 5 });
    expect(editor.dropEffect(at(3), "blur")).toBe(true);
    expect(editor.dropEffect(at(4.9), "crop")).toBe(true);
    expect(editor.preview).toBeUndefined();
    expect(listOf(main().clips["a"])).toEqual(["blur", "crop"]);
    expect([...editor.getSnapshot().selection]).toEqual(["a"]);
  });

  it("go on every clip selected with a click, in one step, and say why where they cannot", async () => {
    const { editor, main, store } = await clips();
    expect(editor.effectProblem("blur")).toBe("nothing");
    editor.selectOnly("s");
    expect(editor.effectProblem("blur")).toBe("sound");
    editor.selectOnly("a");
    editor.addToSelection("b");
    editor.addToSelection("s");
    expect(editor.effectProblem("blur")).toBeUndefined();
    expect(editor.effectProblem("plugin.glow")).toBe("unknown");
    expect(editor.attachEffect("brightness")).toBe(2);
    expect(listOf(main().clips["a"])).toEqual(["brightness"]);
    expect(listOf(main().clips["b"])).toEqual(["brightness"]);
    store.undo();
    expect(listOf(main().clips["a"])).toEqual([]);
    expect(listOf(main().clips["b"])).toEqual([]);
  });

  it("go on once more with each click, and say where they went", async () => {
    const { editor, main, store } = await clips();
    vi.useFakeTimers();
    try {
      editor.selectOnly("a");
      editor.addToSelection("b");
      expect(editor.attachEffect("blur")).toBe(2);
      const first = editor.lastAdded;
      expect(editor.attachEffect("blur")).toBe(2);
      // The same effect again is one more, not nothing.
      expect(listOf(main().clips["a"])).toEqual(["blur", "blur"]);
      expect(listOf(main().clips["b"])).toEqual(["blur", "blur"]);
      // The list of each clip goes to the one that is new there.
      const added = editor.lastAdded;
      expect(added?.at).toBe((first?.at ?? 0) + 1);
      for (const clip of ["a", "b"]) {
        const ids = effectsOf(main().clips[clip] as ClipState).map(({ id }) => id);
        expect(added?.effects.get(clip)).toBe(ids[1]);
      }
      // The clips light up for a moment, and the light goes.
      expect(editor.flashOf("bands", "a")).toBe(1);
      expect(editor.flashOf("bands", "s")).toBe(0);
      vi.advanceTimersByTime(FLASH_MS / 2);
      expect(editor.flashOf("bands", "b")).toBeGreaterThan(0);
      expect(editor.flashOf("bands", "b")).toBeLessThan(1);
      vi.advanceTimersByTime(FLASH_MS);
      expect(editor.flashOf("bands", "b")).toBe(0);
      store.undo();
      expect(listOf(main().clips["a"])).toEqual(["blur"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("change when they work in one step, from the start of the clip, and the edges are its own", async () => {
    const { editor, main, store } = await clips();
    editor.selectOnly("a");
    editor.attachEffect("blur");
    const [blur] = effectsOf(main().clips["a"] as ClipState).map(({ id }) => id);
    const id = blur as string;
    const rangeOf = () => {
      const effect = effectsOf(main().clips["a"] as ClipState)[0];
      return [effect?.start, effect?.end];
    };
    expect(editor.setEffectRange("a", id, parseTime("0.5"), parseTime("2"))).toBe(true);
    expect(rangeOf()).toEqual(["0.5", "2"]);
    expect(editor.setEffectRange("a", id, parseTime("0.5"), parseTime("2"))).toBe(false);
    expect(editor.setEffectRange("a", id, undefined, parseTime("2"))).toBe(true);
    expect(rangeOf()).toEqual([undefined, "2"]);
    store.undo();
    store.undo();
    expect(rangeOf()).toEqual([undefined, undefined]);
  });

  it("move, turn off and go from the list of a clip, and not on a locked track", async () => {
    const { editor, main, store, video } = await clips();
    editor.selectOnly("a");
    editor.attachEffect("blur");
    editor.attachEffect("crop");
    const [blur, crop] = effectsOf(main().clips["a"] as ClipState).map(({ id }) => id);
    expect(editor.moveEffect("a", crop as string, 0)).toBe(true);
    expect(listOf(main().clips["a"])).toEqual(["crop", "blur"]);
    expect(editor.setEffectEnabled("a", blur as string, false)).toBe(true);
    expect(listOf(main().clips["a"])).toEqual(["crop", "blur off"]);
    store.execute({
      type: "track.update",
      params: { timeline: "main", track: video, changes: { locked: true } },
    });
    expect(editor.removeEffect("a", crop as string)).toBe(false);
    expect(editor.effectProblem("blur")).toBe("locked");
  });
});

describe("in and out", () => {
  it("marks at the playhead, and the out frame is part of what is marked", async () => {
    const { editor } = await setup();
    editor.seek(30);
    editor.markIn();
    editor.seek(59);
    editor.markOut();
    expect(editor.marks).toEqual({ in: 30, out: 59 });
    expect(editor.markedSpan).toEqual({ from: 1, to: 2 });
  });

  it("marks up to the end without an out, and from the start without an in", async () => {
    const { editor } = await setup();
    editor.seek(60);
    editor.markIn();
    expect(editor.markedSpan).toEqual({ from: 2, to: 10 });
    editor.clearMarks();
    editor.markOut();
    expect(editor.markedSpan).toEqual({ from: 0, to: 61 / 30 });
  });

  it("takes the other end away when one goes past it, as Premiere does", async () => {
    const { editor } = await setup();
    editor.seek(30);
    editor.markIn();
    editor.seek(60);
    editor.markOut();
    editor.seek(10);
    editor.markOut();
    expect(editor.marks).toEqual({ out: 10 });
    editor.seek(20);
    editor.markIn();
    expect(editor.marks).toEqual({ in: 20 });
    editor.seek(20);
    editor.markOut();
    expect(editor.marks).toEqual({ in: 20, out: 20 });
  });

  it("marks what the selected clips cover", async () => {
    const { editor, addClip, audio } = await setup();
    addClip("a", 1, 1);
    addClip("b", 3, 2, audio);
    editor.selectOnly("a");
    editor.addToSelection("b");
    expect(editor.markClip()).toBe(true);
    expect(editor.marks).toEqual({ in: 30, out: 149 });
  });

  it("marks the clip at the playhead on the topmost track that is not locked", async () => {
    const { editor, addClip, store, video, audio } = await setup();
    addClip("a", 1, 2);
    addClip("b", 0, 5, audio);
    editor.seek(45);
    expect(editor.markClip()).toBe(true);
    expect(editor.marks).toEqual({ in: 30, out: 89 });
    const locked = { timeline: "main", track: video, changes: { locked: true } };
    expect(store.execute({ type: "track.update", params: locked }).ok).toBe(true);
    editor.markClip();
    expect(editor.marks).toEqual({ in: 0, out: 149 });
    editor.seek(200);
    expect(editor.markClip()).toBe(false);
    expect(editor.marks).toEqual({ in: 0, out: 149 });
  });

  it("goes to either end, and clears one or both", async () => {
    const { editor } = await setup();
    editor.setMarks({ in: 30, out: 60 });
    editor.goToIn();
    expect(editor.frame).toBe(30);
    editor.goToOut();
    expect(editor.frame).toBe(60);
    editor.clearIn();
    expect(editor.marks).toEqual({ out: 60 });
    editor.setMarks({ in: 30, out: 60 });
    editor.clearOut();
    expect(editor.marks).toEqual({ in: 30 });
    editor.clearMarks();
    expect(editor.marks).toEqual({});
    expect(editor.markedSpan).toBeUndefined();
  });

  it("plays from the in, and stops on the out frame", async () => {
    const { editor } = await setup();
    editor.setMarks({ in: 30, out: 59 });
    editor.seek(200);
    editor.playInToOut();
    expect(editor.frame).toBe(30);
    editor.tick(0);
    editor.tick(900);
    expect(editor.getSnapshot().playing).toBe(true);
    editor.tick(1100);
    expect(editor.frame).toBe(59);
    expect(editor.getSnapshot().playing).toBe(false);
  });

  it("have playing say which frame is the last one that shows, as the end of the timeline does", async () => {
    const { editor } = await setup();
    const end = Math.round(editor.model!.duration * 30);
    expect(editor.lastFrame).toBe(end - 1);
    editor.setMarks({ in: 30, out: 59 });
    const heard: (number | undefined)[] = [];
    const stop = editor.subscribe(() => {
      if (editor.getSnapshot().playing) heard.push(editor.lastFrame);
    });
    editor.playInToOut();
    stop();
    // Whoever hears that it plays has to know by then: with one frame marked there is no more news.
    expect(new Set(heard)).toEqual(new Set([59]));
    editor.tick(0);
    expect(editor.lastFrame).toBe(59);
    editor.tick(1100);
    expect(editor.shownFrame).toBe(59);
    // Just playing goes on past the out, to the end.
    editor.play(1);
    expect(editor.lastFrame).toBe(end - 1);
    editor.tick(2000);
    editor.tick(2000 + (end * 1000) / 30);
    expect(editor.getSnapshot().playing).toBe(false);
    expect(editor.shownFrame).toBe(end - 1);
    // A voice that is recorded along with it goes on past that.
    editor.beginTake();
    expect(editor.lastFrame).toBeUndefined();
    editor.endTake();
    expect(editor.lastFrame).toBe(end - 1);
  });

  it("plays on past the out when people just play", async () => {
    const { editor } = await setup();
    editor.setMarks({ in: 0, out: 10 });
    editor.togglePlayback();
    editor.tick(0);
    editor.tick(2000);
    expect(editor.frame).toBe(60);
  });

  it("are kept by the window for each timeline, and come back after a reload", async () => {
    const memory = memoryWindow();
    const { editor, session, store } = await setup(memory);
    const id = store.getState().manifest.id;
    editor.setMarks({ in: 30, out: 60 });
    expect(memory.read(`timeline.${id}.marks.main`)).toBe('{"in":1,"out":2}');
    await session.close();
    await session.create("另一个");
    expect(editor.marks).toEqual({});
    await session.close();
    await session.open(id);
    expect(editor.marks).toEqual({ in: 30, out: 60 });
    // Not in the project, and nothing to undo.
    expect(JSON.stringify(store.getState())).not.toContain('"in"');
  });

  it("stay at their moment when the frame rate changes", async () => {
    const memory = memoryWindow();
    const { editor, store } = await setup(memory);
    editor.setMarks({ in: 30, out: 60 });
    const result = store.execute({ type: "project.setFrameRate", params: { fps: "60" } });
    expect(result.ok).toBe(true);
    expect(editor.marks).toEqual({ in: 60, out: 120 });
  });

  it.each([
    ["no JSON", "{oops"],
    ["an out before the in", '{"in":2,"out":1}'],
    ["negative numbers", '{"in":-1}'],
  ])("ignores what it cannot use: %s", async (_, text) => {
    const memory = memoryWindow();
    vi.spyOn(memory, "read").mockImplementation((key) =>
      key.includes(".marks.") ? text : undefined,
    );
    const { editor } = await setup(memory);
    expect(editor.marks).toEqual({});
  });

  describe("on the ruler", () => {
    const bottom = RULER_HEIGHT - 3;

    it("drags the in, which snaps to the edge of a clip", async () => {
      const { editor, addClip, onRuler, drag } = await setup();
      addClip("a", 2, 1);
      editor.setMarks({ in: 30, out: 150 });
      drag(onRuler(1), onRuler(2.02));
      expect(editor.marks).toEqual({ in: 60, out: 150 });
      drag(onRuler(2), onRuler(1.02, { alt: true }));
      expect(editor.marks).toEqual({ in: 31, out: 150 });
    });

    it("drags the out by where its frame ends, and not past the in", async () => {
      const { editor, onRuler, drag } = await setup();
      editor.setMarks({ in: 30, out: 59 });
      drag(onRuler(2), onRuler(3));
      expect(editor.marks).toEqual({ in: 30, out: 89 });
      drag(onRuler(3), onRuler(0.2));
      expect(editor.marks).toEqual({ in: 30, out: 30 });
    });

    it("moves both by the band between them, and no further than the ends", async () => {
      const { editor, onRuler, drag } = await setup();
      editor.setMarks({ in: 30, out: 59 });
      drag(onRuler(1.5, { y: bottom }), onRuler(2.5, { y: bottom, alt: true }));
      expect(editor.marks).toEqual({ in: 60, out: 89 });
      drag(onRuler(2.5, { y: bottom }), onRuler(-5, { y: bottom, alt: true }));
      expect(editor.marks).toEqual({ in: 0, out: 29 });
    });

    it("leaves them as they were when dragged back, and as they were when called off", async () => {
      const { editor, onRuler } = await setup();
      editor.setMarks({ in: 30, out: 59 });
      editor.press(onRuler(1));
      editor.drag(onRuler(1.5));
      editor.drag(onRuler(1));
      editor.release(onRuler(1));
      expect(editor.marks).toEqual({ in: 30, out: 59 });
      expect(editor.frame).toBe(0);
      editor.press(onRuler(1));
      editor.drag(onRuler(1.5));
      expect(editor.marks).toEqual({ in: 45, out: 59 });
      editor.cancelDrag();
      expect(editor.marks).toEqual({ in: 30, out: 59 });
    });

    it("moves the playhead on a click on the band, and above it", async () => {
      const { editor, onRuler } = await setup();
      editor.setMarks({ in: 30, out: 89 });
      editor.press(onRuler(2, { y: bottom }));
      editor.release(onRuler(2, { y: bottom }));
      expect(editor.frame).toBe(60);
      expect(editor.marks).toEqual({ in: 30, out: 89 });
      editor.press(onRuler(1.5));
      editor.release(onRuler(1.5));
      expect(editor.frame).toBe(45);
    });
  });
});

describe("playing at other speeds", () => {
  it("goes twice as fast at twice the rate", async () => {
    const { editor } = await setup();
    editor.play(2);
    editor.tick(0);
    editor.tick(1000);
    expect(editor.frame).toBe(60);
    expect(editor.playbackStart?.rate).toBe(2);
  });

  it("goes backwards, and stops at the start", async () => {
    const { editor } = await setup();
    editor.seek(90);
    editor.play(-1);
    editor.tick(0);
    editor.tick(1000);
    expect(editor.frame).toBe(60);
    editor.tick(5000);
    expect(editor.frame).toBe(0);
    expect(editor.getSnapshot().playing).toBe(false);
  });

  it("goes slowly at a quarter of the speed", async () => {
    const { editor } = await setup();
    editor.play(0.25);
    editor.tick(0);
    editor.tick(4000);
    expect(editor.frame).toBe(30);
  });

  it.each([1, -1])(
    "shows each frame for two refreshes of a screen of 60 at a rate of %d",
    async (rate) => {
      const { editor } = await setup();
      editor.seek(60);
      editor.play(rate);
      const shown = new Map<number, number>();
      // Every other refresh is halfway between two frames, and a little to one side or the other.
      for (let count = 0; count < 90; count += 1) {
        editor.tick((count * 1000) / 60 + [0, 0.4, -0.3, 0.2, -0.4][count % 5]!);
        shown.set(editor.frame, (shown.get(editor.frame) ?? 0) + 1);
      }
      expect(new Set([...shown.values()].slice(1, -1))).toEqual(new Set([2]));
      expect(shown.size).toBeGreaterThan(44);
    },
  );

  it.each([
    [1, 60],
    [2, 60],
    [1.5, 60],
    [1, 120],
    [1, 144],
    [2, 75],
  ])(
    "at a rate of %d and on a screen of %d, what counts on from when a frame began is at the same ones",
    async (rate, refreshes) => {
      const { editor } = await setup();
      expect(editor.shownSince).toBeUndefined();
      editor.play(rate);
      let alone = { frame: 0, at: 0 };
      const frames: number[] = [];
      for (let count = 0; count < 2 * refreshes; count += 1) {
        const refresh = 5000 + (count * 1000) / refreshes;
        // The clock of the sound is another one than that of the screen.
        editor.tick(refresh - 4321, refresh);
        const { frame, shownSince } = editor;
        expect(shownSince).toBeLessThanOrEqual(refresh);
        // As scenes hear of it every now and then, and count on by themselves.
        if (count % 15 === 0) alone = { frame, at: shownSince! };
        const gone = ((refresh - alone.at) * 30 * rate) / 1000;
        frames.push(alone.frame + Math.floor(gone) - frame);
      }
      expect(new Set(frames)).toEqual(new Set([0]));
      editor.pause();
      editor.seek(10);
      expect(editor.shownSince).toBeUndefined();
    },
  );

  it.each([1, 2])(
    "at a rate of %d, tells of a frame that begins later because time stood still",
    async (rate) => {
      const { editor } = await setup();
      const told: { frame: number; since: number }[] = [];
      editor.subscribeView(() => told.push({ frame: editor.frame, since: editor.shownSince! }));
      editor.play(rate);
      const refresh = (count: number) => (count * 1000) / 60;
      for (let count = 0; count <= 30; count += 1) editor.tick(refresh(count), refresh(count));
      // While time goes on, that is once for each frame.
      expect(new Set(told.map(({ frame }) => frame)).size).toBe(told.length);
      const { frame } = editor;
      told.length = 0;
      // The sound is on its way to another device for half a second.
      for (let count = 31; count <= 60; count += 1) editor.tick(refresh(30), refresh(count));
      expect(new Set(told.map((each) => each.frame))).toEqual(new Set([frame]));
      expect(told.length).toBeGreaterThan(8);
      expect(told.length).toBeLessThan(17);
      expect(told.at(-1)!.since).toBeGreaterThan(refresh(60) - 60);
    },
  );

  it("starts over from where it is when the rate changes", async () => {
    const { editor } = await setup();
    editor.play(1);
    editor.tick(0);
    editor.tick(1000);
    const first = editor.playbackStart;
    editor.play(4);
    editor.tick(1000);
    expect(editor.playbackStart).not.toBe(first);
    editor.tick(1500);
    expect(editor.frame).toBe(30 + 60);
  });

  it("J, K and L drive it", async () => {
    const { editor } = await setup();
    editor.seek(150);
    const { shuttle } = editor;
    shuttle.forward();
    shuttle.forward();
    expect(editor.getSnapshot()).toMatchObject({ playing: true, rate: 2 });
    shuttle.backward();
    expect(editor.getSnapshot().rate).toBe(-1);
    shuttle.stop();
    expect(editor.getSnapshot().playing).toBe(false);
    shuttle.forward();
    expect(editor.getSnapshot().playing).toBe(false);
    expect(editor.frame).toBe(151);
    shuttle.forwardUp();
    shuttle.stopUp();
    // Space plays at the normal speed again.
    shuttle.forward();
    shuttle.forward();
    editor.togglePlayback();
    editor.togglePlayback();
    expect(editor.getSnapshot().rate).toBe(1);
  });
});

describe("markers", () => {
  /** On the ruler, where flags are, at a moment. */
  const onFlag = (
    editor: TimelineEditor,
    seconds: number,
    keys: Partial<Pointer> = {},
  ): Pointer => ({
    x: editor.xAt(seconds),
    y: MARKER_TOP + 4,
    shift: false,
    alt: false,
    mod: false,
    ...keys,
  });
  const markersOf = (store: ProjectStore) =>
    Object.values(store.getState().timelines["main"]?.markers ?? {}).map(
      ({ time, duration, name }) =>
        [time, duration, name].filter((part) => part !== undefined).join(" "),
    );
  const addMarker = (store: ProjectStore, params: Record<string, string>) => {
    const result = store.execute({ type: "marker.add", params: { timeline: "main", ...params } });
    if (!result.ok) throw new Error(result.error.code);
    return (result.results[0] as { id: string }).id;
  };

  it("M adds one at the playhead, in a step of its own, and opens the one that is there", async () => {
    const { editor, store } = await setup();
    editor.seek(45);
    const id = editor.addMarker();
    expect(markersOf(store)).toEqual(["1.5"]);
    expect(editor.model?.markers.map((box) => box.id)).toEqual([id]);
    expect(editor.getSnapshot().editingMarker).toBeUndefined();
    expect(editor.addMarker()).toBe(id);
    expect(markersOf(store)).toEqual(["1.5"]);
    expect(editor.getSnapshot().editingMarker).toBe(id);
    store.undo();
    expect(markersOf(store)).toEqual([]);
    expect(editor.getSnapshot().editingMarker).toBeUndefined();
  });

  it("goes to the next and to the one before, and says where there is none", async () => {
    const { editor, store } = await setup();
    addMarker(store, { time: "1" });
    addMarker(store, { time: "3", duration: "1" });
    editor.seek(45);
    expect([editor.hasMarkerFrom(1), editor.hasMarkerFrom(-1)]).toEqual([true, true]);
    expect(editor.goToMarker(1)).toBe(true);
    expect(editor.frame).toBe(90);
    expect(editor.hasMarkerFrom(1)).toBe(false);
    expect(editor.goToMarker(1)).toBe(false);
    expect(editor.frame).toBe(90);
    editor.goToMarker(-1);
    expect(editor.frame).toBe(30);
    expect(editor.goToMarker(-1)).toBe(false);
  });

  it("go at the playhead in one step, with Ctrl+Alt+M", async () => {
    const { editor, store } = await setup();
    addMarker(store, { time: "1" });
    addMarker(store, { time: "1", name: "两个" });
    addMarker(store, { time: "2" });
    editor.seek(30);
    expect(editor.hasMarkerHere).toBe(true);
    editor.clearMarkersHere();
    expect(markersOf(store)).toEqual(["2"]);
    store.undo();
    expect(markersOf(store).toSorted()).toEqual(["1", "1 两个", "2"]);
  });

  it("are selected instead of clips, and Delete takes the selected one away", async () => {
    const { editor, store, addClip, selection } = await setup();
    addClip("a", 0, 2);
    const marker = addMarker(store, { time: "3" });
    editor.selectOnly("a");
    editor.press(onFlag(editor, 3));
    editor.release(onFlag(editor, 3));
    expect(editor.selectedMarker).toBe(marker);
    expect(selection()).toEqual([]);
    expect(editor.canChangeSelection).toBe(true);
    editor.selectOnly("a");
    expect(editor.selectedMarker).toBeUndefined();
    editor.selectMarker(marker);
    editor.deleteSelection();
    expect(markersOf(store)).toEqual([]);
    expect(store.getState().timelines["main"]?.clips["a"]).toBeDefined();
  });

  it("move on the ruler, onto frames and what they snap to, in one step", async () => {
    const { editor, store, addClip, drag } = await setup();
    addClip("a", 2, 1);
    addMarker(store, { time: "1" });
    drag(onFlag(editor, 1), onFlag(editor, 1.51, { alt: true }));
    expect(markersOf(store)).toEqual(["1.5"]);
    drag(onFlag(editor, 1.5), onFlag(editor, 2.98));
    expect(markersOf(store)).toEqual(["3"]);
    store.undo();
    expect(markersOf(store)).toEqual(["1.5"]);
  });

  it("stay where they are when dragged back, also between frames, or called off", async () => {
    const { editor, store } = await setup();
    addMarker(store, { time: "0.342" });
    const { revision } = store;
    editor.press(onFlag(editor, 0.342));
    editor.drag(onFlag(editor, 1, { alt: true }));
    expect(editor.preview?.marker?.time).toBeCloseTo(1, 5);
    editor.drag(onFlag(editor, 0.342, { alt: true }));
    editor.release(onFlag(editor, 0.342, { alt: true }));
    expect(markersOf(store)).toEqual(["0.342"]);
    expect(store.revision).toBe(revision);
    editor.press(onFlag(editor, 0.342));
    editor.drag(onFlag(editor, 2));
    editor.cancelDrag();
    expect(markersOf(store)).toEqual(["0.342"]);
    expect(editor.preview).toBeUndefined();
  });

  it("get longer and shorter by the end of a duration, a frame long at least", async () => {
    const { editor, store, drag } = await setup();
    addMarker(store, { time: "1", duration: "1" });
    drag(onFlag(editor, 2), onFlag(editor, 3.5, { alt: true }));
    expect(markersOf(store)).toEqual(["1 2.5"]);
    drag(onFlag(editor, 3.5), onFlag(editor, 0, { alt: true }));
    expect(markersOf(store)).toEqual(["1 1/30"]);
  });

  it("are what clips, the playhead and in and out snap to", async () => {
    const { editor, store, addClip, at, drag, clip, onRuler } = await setup();
    addClip("a", 0, 1);
    addMarker(store, { time: "137/30" });
    addMarker(store, { time: "6", duration: "1/3" });
    drag(at(0.5), at(0.5 + 137 / 30 + 0.02));
    expect(clip("a").start).toBe("137/30");
    drag(at(5), at(5 + 19 / 3 - (137 / 30 + 1) + 0.02));
    expect(clipEnd(clip("a"))).toEqual(parseTime("19/3"));
    // Above the flags, where the ruler moves the playhead.
    editor.press(onRuler(5.98, { shift: true, y: 5 }));
    editor.release(onRuler(5.98, { shift: true, y: 5 }));
    expect(editor.frame).toBe(180);
    editor.setMarks({ in: 30, out: 300 });
    drag(onRuler(1, { y: RULER_HEIGHT - 3 }), onRuler(137 / 30 + 0.02, { y: RULER_HEIGHT - 3 }));
    expect(editor.marks.in).toBe(137);
  });

  it("say their name and note under the pointer, and their time without", async () => {
    const { editor, store } = await setup();
    addMarker(store, { time: "1", name: "钩子", note: "第一句话" });
    addMarker(store, { time: "3" });
    expect(editor.markerTextAt(onFlag(editor, 1))).toBe("钩子\n第一句话");
    expect(editor.markerTextAt(onFlag(editor, 3))).toBe("0:03/00");
    expect(editor.markerTextAt(onFlag(editor, 2))).toBeUndefined();
    expect(editor.hover(onFlag(editor, 1))).toBe("grab");
  });

  it("change what they say, a step for each, and take fields away", async () => {
    const { editor, store } = await setup();
    const id = addMarker(store, { time: "1", name: "a", note: "n", duration: "2" });
    expect(editor.updateMarker(id, { name: "b" })).toBe(true);
    expect(editor.updateMarker(id, { name: "b" })).toBe(false);
    expect(editor.updateMarker(id, {}, ["note", "duration"])).toBe(true);
    expect(store.getState().timelines["main"]?.markers[id]).toEqual({ id, time: "1", name: "b" });
    store.undo();
    expect(store.getState().timelines["main"]?.markers[id]?.note).toBe("n");
  });

  it("are in the menu, greyed out where they cannot go", async () => {
    const { editor, store } = await setup();
    const actions = new ActionRegistry();
    const noKeys = {
      hasSelection: false,
      canChangeSelection: false,
      hasClipboard: false,
      nudge: () => {},
      deleteSelected: () => {},
      copySelected: () => {},
      cutSelected: () => {},
      clearSelection: () => {},
      paste: () => {},
    };
    registerTimelineActions(actions, editor, noKeys, () => {});
    const enabled = (id: string) => actions.get(`timeline.${id}`)?.enabled?.() !== false;
    expect(actions.get("timeline.addMarker")?.keys).toEqual(["m"]);
    expect(actions.get("timeline.nextMarker")?.keys).toEqual(["shift+m"]);
    expect(actions.get("timeline.previousMarker")?.keys).toEqual(["alt+shift+m"]);
    expect(actions.get("timeline.clearMarkersHere")?.keys).toEqual(["mod+alt+m"]);
    expect(["nextMarker", "previousMarker", "clearMarkersHere"].map(enabled)).toEqual([
      false,
      false,
      false,
    ]);
    addMarker(store, { time: "1" });
    expect(["nextMarker", "previousMarker", "clearMarkersHere"].map(enabled)).toEqual([
      true,
      false,
      false,
    ]);
    editor.seek(30);
    expect(enabled("clearMarkersHere")).toBe(true);
  });
});

describe("sections", () => {
  const layoutOf = (editor: TimelineEditor) =>
    editor.model?.sections.map(({ name, startExact, endExact }) =>
      [name ?? "-", formatTime(startExact), formatTime(endExact)].join(" "),
    );
  /** Two sections of five seconds, and a clip across the boundary. */
  async function twoSections() {
    const setting = await setup();
    const { store, main, addClip } = setting;
    const [first] = Object.keys(main().sections);
    const results = store.executeBatch([
      { type: "section.update", params: { timeline: "main", section: first, duration: "5" } },
      {
        type: "section.add",
        params: { timeline: "main", id: "second", duration: "5", name: "后" },
      },
    ]);
    if (!results.ok) throw new Error(results.error.code);
    addClip("a", 4, 2);
    return { ...setting, first: first as string };
  }
  /** Where a boundary is on the band of sections, which spans the timeline as the stage does. */
  const onBand = (editor: TimelineEditor, seconds: number, keys: Partial<Pointer> = {}) => ({
    x: editor.xAt(seconds),
    y: 4,
    shift: false,
    alt: false,
    mod: false,
    ...keys,
  });

  it("show with more than one, or one with a name", async () => {
    const { editor, store, main } = await setup();
    expect(editor.showsSections).toBe(false);
    const [first] = Object.keys(main().sections);
    store.execute({
      type: "section.update",
      params: { timeline: "main", section: first, name: "开头" },
    });
    expect(editor.showsSections).toBe(true);
    editor.renameSection(first as string, "  ");
    expect(main().sections[first as string]?.name).toBeUndefined();
    expect(editor.showsSections).toBe(false);
  });

  it("split at the playhead, inside a section only, and the length stays", async () => {
    const { editor, main, clip } = await twoSections();
    const before = JSON.stringify(clip("a"));
    editor.seek(150);
    expect(editor.canSplitSection).toBe(false);
    editor.seek(210);
    expect(editor.canSplitSection).toBe(true);
    editor.splitSectionAtPlayhead();
    expect(layoutOf(editor)).toEqual(["- 0 5", "后 5 7", "- 7 10"]);
    expect(JSON.stringify(clip("a"))).toBe(before);
    expect(Object.keys(main().sections)).toHaveLength(3);
    editor.seek(300);
    expect(editor.canSplitSection).toBe(false);
  });

  it("merge into the one before, the first into the next, and the last stays", async () => {
    const { editor, store, first } = await twoSections();
    editor.removeSection("second");
    expect(layoutOf(editor)).toEqual(["- 0 10"]);
    store.undo();
    editor.removeSection(first);
    expect(layoutOf(editor)).toEqual(["后 0 10"]);
    editor.removeSection("second");
    expect(layoutOf(editor)).toEqual(["后 0 10"]);
  });

  it("move their boundary by a drag, onto frames and what it snaps to, in one step", async () => {
    const { editor, store, first, clip } = await twoSections();
    const before = JSON.stringify(clip("a"));
    const press = (seconds: number) => editor.pressBoundary(first, onBand(editor, seconds));
    press(5);
    editor.drag(onBand(editor, 4.6, { alt: true }));
    expect(editor.preview?.boundary).toEqual({ section: first, seconds: 4.6 });
    editor.release(onBand(editor, 4.6, { alt: true }));
    expect(layoutOf(editor)).toEqual(["- 0 4.6", "后 4.6 10"]);
    // The end of the clip is something to stick to.
    press(4.6);
    editor.drag(onBand(editor, 5.98));
    editor.release(onBand(editor, 5.98));
    expect(layoutOf(editor)).toEqual(["- 0 6", "后 6 10"]);
    expect(JSON.stringify(clip("a"))).toBe(before);
    store.undo();
    expect(layoutOf(editor)).toEqual(["- 0 4.6", "后 4.6 10"]);
  });

  it("keep a frame each, and stay when the boundary goes back to where it was", async () => {
    const { editor, store, first } = await twoSections();
    editor.pressBoundary(first, onBand(editor, 5));
    editor.drag(onBand(editor, 20, { alt: true }));
    editor.release(onBand(editor, 20, { alt: true }));
    expect(layoutOf(editor)).toEqual(["- 0 299/30", "后 299/30 10"]);
    const { revision } = store;
    editor.pressBoundary(first, onBand(editor, 299 / 30));
    editor.drag(onBand(editor, 3, { alt: true }));
    editor.drag(onBand(editor, 299 / 30, { alt: true }));
    editor.release(onBand(editor, 299 / 30, { alt: true }));
    expect(store.revision).toBe(revision);
    editor.pressBoundary(first, onBand(editor, 299 / 30));
    editor.drag(onBand(editor, 3, { alt: true }));
    editor.cancelDrag();
    expect(store.revision).toBe(revision);
    expect(editor.preview).toBeUndefined();
  });

  it("are in the menu: splitting at the playhead", async () => {
    const { editor } = await twoSections();
    const actions = new ActionRegistry();
    const noKeys = {
      hasSelection: false,
      canChangeSelection: false,
      hasClipboard: false,
      nudge: () => {},
      deleteSelected: () => {},
      copySelected: () => {},
      cutSelected: () => {},
      clearSelection: () => {},
      paste: () => {},
    };
    registerTimelineActions(actions, editor, noKeys, () => {});
    const split = actions.get("timeline.splitSection");
    expect(split?.keys).toBeUndefined();
    editor.seek(150);
    expect(split?.enabled?.()).toBe(false);
    editor.seek(60);
    expect(split?.enabled?.()).toBe(true);
    split?.run();
    expect(layoutOf(editor)).toEqual(["- 0 2", "- 2 5", "后 5 10"]);
  });

  it("are what clips snap to", async () => {
    const { store, addClip, at, drag, clip } = await twoSections();
    store.execute({ type: "clip.remove", params: { timeline: "main", clips: ["a"] } });
    addClip("b", 0, 1);
    drag(at(0.5), at(4.5 + 0.02));
    expect(clip("b").start).toBe("4");
  });
});

describe("linked clips taken apart and put together again", () => {
  /** The picture and the sound of one file from 2 to 6 seconds, linked as a video brings them. */
  const pair = async () => {
    const context = await setup();
    const { addClip, video, audio } = context;
    const media = { asset: "a" };
    addClip("v", 2, 4, video, { link: "pair", source: { kind: "video", media } });
    addClip("s", 2, 4, audio, { link: "pair", source: { kind: "audio", media } });
    const actions = new ActionRegistry();
    registerTimelineActions(
      actions,
      context.editor,
      {
        hasSelection: false,
        canChangeSelection: false,
        hasClipboard: false,
        nudge: () => {},
        deleteSelected: () => {},
        copySelected: () => {},
        cutSelected: () => {},
        clearSelection: () => {},
        paste: () => {},
      },
      () => {},
    );
    const action = actions.get("timeline.toggleLink");
    const press = (pointer: Pointer) => {
      context.editor.press(pointer);
      context.editor.release(pointer);
    };
    const frames = (seconds: number) => Math.round(seconds * (context.editor.model?.rate.fps ?? 0));
    return { ...context, action, press, frames };
  };

  it("unlink with Ctrl+L, after which each moves alone, and link again", async () => {
    const { editor, action, at, drag, clip, selection, audio, store } = await pair();
    expect(action?.keys).toEqual(["mod+l"]);
    editor.selectOnly("v");
    expect(selection()).toEqual(["s", "v"]);
    expect([editor.canUnlink, editor.canLink]).toEqual([true, false]);
    action?.run();
    expect([clip("v").link, clip("s").link]).toEqual([undefined, undefined]);
    // Selected as they were, and now one of them goes by itself.
    expect(selection()).toEqual(["s", "v"]);
    editor.clearSelection();
    drag(at(3), at(4));
    expect([clip("v").start, clip("s").start]).toEqual(["3", "2"]);
    drag(at(3, audio), at(3.5, audio));
    expect([clip("v").start, clip("s").start]).toEqual(["3", "2.5"]);
    editor.selectOnly("v");
    editor.addToSelection("s");
    expect([editor.canUnlink, editor.canLink]).toEqual([false, true]);
    action?.run();
    expect(clip("v").link).toBeDefined();
    expect(clip("v").link).toBe(clip("s").link);
    editor.clearSelection();
    drag(at(4), at(5));
    expect([clip("v").start, clip("s").start]).toEqual(["4", "3.5"]);
    store.undo();
    store.undo();
    expect([clip("v").link, clip("s").link]).toEqual([undefined, undefined]);
  });

  it("cut and delete one of them alone once they are apart", async () => {
    const { editor, action, clip, main, frames } = await pair();
    editor.selectOnly("s");
    action?.run();
    editor.selectOnly("s");
    expect([...editor.getSnapshot().selection]).toEqual(["s"]);
    editor.seek(frames(8));
    editor.cutSelection();
    editor.paste();
    const sound = Object.values(main().clips).find(({ track }) => track !== clip("v").track);
    expect([clip("v").start, sound?.start, main().clips["s"]]).toEqual(["2", "8", undefined]);
    editor.selectOnly("v");
    editor.deleteSelection();
    expect(Object.keys(main().clips)).toHaveLength(1);
    expect(main().clips["v"]).toBeUndefined();
    expect(clip(Object.keys(main().clips)[0] as string).source.kind).toBe("audio");
  });

  it("selects one of them alone with Alt, which then moves, trims and goes alone", async () => {
    const { editor, press, at, drag, clip, selection, main } = await pair();
    press(at(3, undefined, { alt: true }));
    expect(selection()).toEqual(["v"]);
    // Alt still keeps it from snapping while it moves.
    drag(at(3, undefined, { alt: true }), at(3.5, undefined, { alt: true }));
    expect([clip("v").start, clip("s").start]).toEqual(["2.5", "2"]);
    expect(clip("v").link).toBe("pair");
    // A plain click takes both again; Alt on a selected clip takes it out of the group.
    press(at(4));
    expect(selection()).toEqual(["s", "v"]);
    press(at(4, undefined, { alt: true }));
    expect(selection()).toEqual(["v"]);
    // Its end goes alone too, for the sound to go on after the picture.
    const end = { ...at(6.5), x: at(6.5).x - 2, alt: true };
    drag(end, { ...at(6), x: at(6).x - 2, alt: true });
    expect([clip("v").duration, clip("s").duration]).toEqual(["3.5", "4"]);
    press(at(3, undefined, { alt: true }));
    editor.deleteSelection();
    expect(Object.keys(main().clips)).toEqual(["s"]);
  });

  it("are in step when only the picture was cut and its sound went back with the part after the cut", async () => {
    const { editor, store, clip, main } = await pair();
    // Overwritten in the picture only, the part after the cut stays in the group with the sound.
    store.execute({
      type: "clip.add",
      params: {
        timeline: "main",
        track: clip("v").track,
        start: "3",
        duration: "1",
        source: { kind: "color", color: "#00ff00" },
        overlap: "overwrite",
      },
    });
    const piece = Object.values(main().clips).find(
      ({ id, start }) => start === "4" && id !== "s" && id !== "v",
    )!;
    expect([clip("v").link, piece.link, clip("s").link]).toEqual(["pair", "pair", "pair"]);
    // The two parts of the picture show different parts of the file: nothing is out of step.
    expect(editor.model?.outOfSync.size).toBe(0);
    // The sound alone a little later is out of step with both of them, each by as much.
    store.execute({
      type: "clip.move",
      params: { timeline: "main", clips: [{ clip: "s", start: "2.4" }] },
    });
    expect(["v", piece.id]).toContain(editor.outOfSync("s")?.with);
    expect(editor.outOfSync(piece.id)?.frames).toBe(editor.outOfSync("v")?.frames);
  });

  it("say how many frames they are out of step, and move back into step", async () => {
    const { editor, action, at, drag, clip, frames, audio } = await pair();
    expect(editor.outOfSync("v")).toBeUndefined();
    drag(at(3, undefined, { alt: true }), at(3.4, undefined, { alt: true }));
    expect([clip("v").start, clip("s").start]).toEqual(["2.4", "2"]);
    // The same file: their clocks are 0.4 seconds apart, as each of them says.
    expect(editor.outOfSync("v")?.frames).toBe(frames(0.4));
    expect(editor.outOfSync("s")?.frames).toBe(-frames(0.4));
    expect(editor.outOfSync("s")?.with).toBe("v");
    expect(editor.model?.outOfSync.size).toBe(2);
    // Clips that are not linked are on their own, and nothing is out of step with anything.
    editor.selectOnly("v");
    action?.run();
    expect(editor.model?.outOfSync.size).toBe(0);
    editor.selectOnly("v");
    editor.addToSelection("s");
    action?.run();
    expect(editor.outOfSync("v")?.frames).toBe(frames(0.4));
    expect(editor.moveIntoSync("s")).toBe(true);
    expect(clip("s").start).toBe("2.4");
    expect(editor.outOfSync("v")).toBeUndefined();
    expect(editor.outOfSync("s")).toBeUndefined();
    // Only the clip itself moved.
    expect(clip("v").start).toBe("2.4");
    drag(at(3.4, audio, { alt: true }), at(5.4, audio, { alt: true }));
    expect(editor.outOfSync("s")?.frames).toBe(frames(2));
    expect(editor.moveIntoSync("v")).toBe(true);
    expect(clip("v").start).toBe("4.4");
    expect(editor.model?.outOfSync.size).toBe(0);
  });

  it("measure the clock, not the start, and only of the same file", async () => {
    const { editor, addClip, video, audio, store, clip, frames } = await pair();
    // Trimmed at the start, both: start − offset stays, so they are in step.
    for (const id of ["v", "s"]) {
      expect(
        store.execute({ type: "clip.trim", params: { timeline: "main", clip: id, start: "3" } }).ok,
      ).toBe(true);
    }
    expect(clip("v").offset).toBe("1");
    expect(editor.outOfSync("v")).toBeUndefined();
    // Another file in the same group says nothing about these two.
    addClip("m", 10, 2, audio, { link: "pair", source: { kind: "audio", media: { asset: "b" } } });
    addClip("w", 10, 2, video, { link: "other", source: { kind: "video", media: { asset: "a" } } });
    expect(editor.model?.outOfSync.size).toBe(0);
    store.execute({
      type: "clip.move",
      params: { timeline: "main", clips: [{ clip: "s", start: "3.5" }] },
    });
    expect(editor.outOfSync("s")?.frames).toBe(frames(0.5));
    expect(editor.outOfSync("m")).toBeUndefined();
    expect(editor.outOfSync("w")).toBeUndefined();
  });

  it("leave a partner on a locked track where it is, out of step, which only the other moves back", async () => {
    const { editor, action, at, drag, clip, audio, frames, commandFailed } = await pair();
    editor.updateTrack(audio, { locked: true });
    drag(at(3), at(4));
    expect([clip("v").start, clip("s").start]).toEqual(["3", "2"]);
    expect(editor.outOfSync("v")?.frames).toBe(frames(1));
    expect(editor.moveIntoSync("s")).toBe(false);
    expect(clip("s").start).toBe("2");
    // Ctrl+L leaves out what is locked; the one clip left of the group is linked to nothing.
    editor.selectOnly("v");
    expect(editor.getSnapshot().selection.has("s")).toBe(true);
    action?.run();
    expect([clip("v").link, clip("s").link]).toEqual([undefined, undefined]);
    editor.selectOnly("v");
    editor.addToSelection("s");
    expect(editor.canLink).toBe(false);
    editor.updateTrack(audio, { locked: false });
    expect(editor.canLink).toBe(true);
    action?.run();
    expect(editor.moveIntoSync("v")).toBe(true);
    expect(clip("v").start).toBe("2");
    expect(commandFailed).not.toHaveBeenCalled();
  });

  it("say what Ctrl+L does in words of the picture and its sound, where it is about them", async () => {
    const { editor, addClip, video, audio } = await pair();
    editor.selectOnly("v");
    expect(editor.linkAction).toBe("unlinkSound");
    editor.toggleLink();
    editor.selectOnly("v");
    editor.addToSelection("s");
    expect(editor.linkAction).toBe("linkSound");
    addClip("c", 10, 2, video);
    editor.addToSelection("c");
    expect(editor.linkAction).toBe("link");
    editor.toggleLink();
    editor.selectOnly("c");
    expect(editor.linkAction).toBe("unlink");
    editor.clearSelection();
    expect(editor.linkAction).toBeUndefined();
    // The sound alone with a picture of another file is no picture and its sound.
    editor.selectOnly("s");
    editor.addToSelection("c");
    expect(editor.linkAction).toBe("unlink");
    expect(audio).toBeDefined();
  });

  it("say how many partners on locked tracks stayed when the rest of their group went", async () => {
    const { editor, audio, main, lockedLeft } = await pair();
    editor.selectOnly("v");
    editor.cutSelection();
    expect(lockedLeft).not.toHaveBeenCalled();
    editor.cancelCut();
    editor.updateTrack(audio, { locked: true });
    editor.selectOnly("v");
    editor.cutSelection();
    expect(lockedLeft).toHaveBeenLastCalledWith(1);
    editor.cancelCut();
    editor.selectOnly("v");
    editor.deleteSelection();
    expect(Object.keys(main().clips)).toEqual(["s"]);
    expect(lockedLeft).toHaveBeenCalledTimes(2);
  });

  it("move back into step only where there is room", async () => {
    const { editor, addClip, audio, store, clip, commandFailed } = await pair();
    store.execute({
      type: "clip.move",
      params: { timeline: "main", clips: [{ clip: "s", start: "8" }] },
    });
    addClip("x", 3, 1, audio);
    expect(editor.moveIntoSync("s")).toBe(false);
    expect(commandFailed).toHaveBeenCalledWith(expect.objectContaining({ code: "overlap" }));
    expect(clip("s").start).toBe("8");
  });
});

describe("only the picture or only the sound of a video", () => {
  const withFilm = async () => {
    const context = await setup();
    context.store.execute({
      type: "asset.add",
      params: {
        id: "film",
        asset: {
          path: "assets/film",
          kind: "video",
          info: { duration: "2", hasAudio: true },
        },
      },
    });
    const clips = () => Object.values(context.main().clips);
    return { ...context, clips };
  };

  it("makes one clip of either, linked to nothing", async () => {
    const { editor, clips, video, audio, store } = await withFilm();
    editor.addMedia({ kind: "asset", id: "film", only: "audio" });
    expect(clips()).toHaveLength(1);
    expect(clips()[0]).toMatchObject({ track: audio, source: { kind: "audio" } });
    expect(clips()[0]?.link).toBeUndefined();
    store.undo();
    editor.addMedia({ kind: "asset", id: "film", only: "video" }, { seconds: 4 });
    expect(clips()).toHaveLength(1);
    expect(clips()[0]).toMatchObject({ track: video, source: { kind: "video" }, start: "4" });
    expect(clips()[0]?.link).toBeUndefined();
    expect(editor.model?.outOfSync.size).toBe(0);
  });

  it("is all of it where there is no such half", async () => {
    const { editor, clips, store } = await withFilm();
    store.execute({
      type: "asset.add",
      params: { id: "song", asset: { path: "assets/song", kind: "audio" } },
    });
    editor.addMedia({ kind: "asset", id: "song", only: "video" });
    expect(clips().map(({ source }) => source.kind)).toEqual(["audio"]);
  });
});

describe("taking a clip out of what is selected", () => {
  it("takes out what is linked to it as well, and leaves the rest", async () => {
    const { editor, addClip, audio } = await setup();
    addClip("a", 0, 2);
    addClip("b", 2, 2, undefined, { link: "film" });
    addClip("sb", 2, 2, audio, { link: "film" });
    editor.selectAll();
    expect(editor.getSnapshot().selection).toEqual(new Set(["a", "b", "sb"]));
    editor.removeFromSelection("b");
    expect(editor.getSnapshot().selection).toEqual(new Set(["a"]));
    // One that is not selected changes nothing.
    editor.removeFromSelection("b");
    expect(editor.getSnapshot().selection).toEqual(new Set(["a"]));
  });
});

describe("a press on a clip", () => {
  it("is heard of also where it chooses nothing, as a drag of a selected one does", async () => {
    const { editor, addClip, at, drag, onRuler } = await setup();
    addClip("a", 0, 2);
    addClip("b", 4, 2);
    editor.selectOnly("a");
    const pressed = vi.fn();
    const chosen = vi.fn();
    editor.subscribePresses(pressed);
    editor.subscribeChoices(chosen);
    drag(at(1), at(2));
    editor.selectForMenu("a");
    expect([pressed.mock.calls.length, chosen.mock.calls.length]).toEqual([2, 0]);
    // The menu of another one selects that.
    editor.selectForMenu("b");
    expect([pressed.mock.calls.length, chosen.mock.calls.length]).toEqual([3, 1]);
    expect(editor.getSnapshot().selection).toEqual(new Set(["b"]));
    // The playhead goes where people press the ruler, and that is about no clip.
    editor.press(onRuler(1));
    editor.release(onRuler(1));
    expect(pressed).toHaveBeenCalledTimes(3);
  });
});

describe("something in the scene of the selected clip, on the picture", () => {
  /** Delete on the timeline, with keys selected or not, and with something in a scene or not. */
  async function withDelete() {
    const context = await setup();
    const { editor, addClip } = context;
    addClip("c", 0, 4);
    const actions = new ActionRegistry();
    const keys = {
      hasSelection: false,
      canChangeSelection: false,
      hasClipboard: false,
      nudge: () => {},
      deleteSelected: vi.fn(),
      copySelected: () => {},
      cutSelected: () => {},
      clearSelection: () => {},
      paste: () => {},
    };
    const inScene = {
      described: undefined as ObjectDescriptor | undefined,
      canReset: true,
      reset: vi.fn(),
    };
    registerTimelineActions(actions, editor, keys, () => {}, undefined, inScene);
    editor.selectOnly("c");
    const press = () => void actions.get("timeline.delete")?.run();
    const isEnabled = (id = "delete") => actions.get(`timeline.${id}`)?.enabled?.() !== false;
    return { ...context, actions, keys, inScene, press, isEnabled };
  }
  const HE: ObjectDescriptor = { id: "object.he", name: "他", properties: [] };

  it("is what Delete is about, so its clip stays", async () => {
    const { clip, inScene, press, isEnabled, store } = await withDelete();
    inScene.described = HE;
    const { revision } = store;
    expect([isEnabled(), isEnabled("rippleDelete")]).toEqual([true, false]);
    press();
    expect(inScene.reset).toHaveBeenCalledTimes(1);
    expect(clip("c")).toBeDefined();
    expect(store.revision).toBe(revision);
    // With nothing changed on it there is nothing to do.
    inScene.canReset = false;
    expect(isEnabled()).toBe(false);
    // With all of the clip selected again that goes, as always.
    inScene.described = undefined;
    expect([isEnabled(), isEnabled("rippleDelete")]).toEqual([true, true]);
    press();
    expect(clip("c")).toBeUndefined();
  });

  it("is not while keys are selected, which go first", async () => {
    const { clip, keys, inScene, press } = await withDelete();
    inScene.described = HE;
    keys.hasSelection = true;
    press();
    expect(keys.deleteSelected).toHaveBeenCalledTimes(1);
    expect(inScene.reset).not.toHaveBeenCalled();
    expect(clip("c")).toBeDefined();
  });

  it("is named in the menu, which says that it does not delete the clip", async () => {
    const { t } = await createI18n();
    const { actions, inScene } = await withDelete();
    const said = () => {
      const item = actions
        .menu("edit")
        .flat()
        .find(({ id }) => id === "timeline.delete");
      return item?.menu.title?.(t);
    };
    expect(said()).toBe("删除");
    inScene.described = HE;
    expect(said()).toBe("“他”恢复默认");
  });
});

describe("ripple edits", () => {
  /** Shift+Delete and the rest, as the keys and the menu run them. */
  function actionsOf(editor: TimelineEditor) {
    const actions = new ActionRegistry();
    const noKeys = {
      hasSelection: false,
      canChangeSelection: false,
      hasClipboard: false,
      nudge: () => {},
      deleteSelected: () => {},
      copySelected: () => {},
      cutSelected: () => {},
      clearSelection: () => {},
      paste: () => {},
    };
    registerTimelineActions(actions, editor, noKeys, () => {});
    return {
      run: (id: string) => actions.get(`timeline.${id}`)?.run(),
      enabled: (id: string) => actions.get(`timeline.${id}`)?.enabled?.() !== false,
      keys: (id: string) => actions.get(`timeline.${id}`)?.keys,
    };
  }

  it("closes what a clip and its sound leave on every track, in one step, with Shift+Delete", async () => {
    const { editor, addClip, audio, video, clip, store, main } = await setup();
    editor.addTrack("video");
    const upper = orderedTracks(main()).find(
      ({ id, kind }) => kind === "video" && id !== video,
    )!.id;
    addClip("a", 0, 2);
    addClip("b", 2, 2, undefined, { link: "film" });
    addClip("sb", 2, 2, audio, { link: "film" });
    addClip("c", 4, 2);
    addClip("sc", 4, 2, audio);
    // On a track of its own, which moves along as every track that is not locked does.
    addClip("title", 5, 1, upper);
    const { run, enabled, keys } = actionsOf(editor);
    expect(keys("rippleDelete")).toEqual(["shift+delete", "shift+backspace"]);
    expect(enabled("rippleDelete")).toBe(false);
    editor.selectOnly("b");
    expect(editor.getSnapshot().selection).toEqual(new Set(["b", "sb"]));
    expect(enabled("rippleDelete")).toBe(true);
    run("rippleDelete");
    expect([clip("c").start, clip("sc").start, clip("a").start]).toEqual(["2", "2", "0"]);
    expect(clip("title").start).toBe("3");
    expect([clip("b"), clip("sb")]).toEqual([undefined, undefined]);
    store.undo();
    expect([clip("b").start, clip("c").start, clip("sc").start]).toEqual(["2", "4", "4"]);
  });

  it("selects the empty time between two clips with a click, and Delete closes it", async () => {
    const { editor, addClip, audio, clip, at, video } = await setup();
    addClip("a", 0, 2);
    addClip("c", 5, 2);
    addClip("s", 6, 1, audio);
    editor.selectOnly("a");
    editor.press(at(3.5));
    editor.release(at(3.5));
    expect(editor.selectedGap).toEqual({ track: video, from: "2", to: "5" });
    expect(editor.getSnapshot().selection.size).toBe(0);
    expect(editor.canChangeSelection).toBe(true);
    editor.deleteSelection();
    expect([clip("c").start, clip("s").start]).toEqual(["2", "3"]);
    // It is no gap any more.
    expect(editor.selectedGap).toBeUndefined();
  });

  it("still selects clips with a drag from the empty time, and selects no gap after the last clip", async () => {
    const { editor, addClip, at, drag, selection } = await setup();
    addClip("a", 0, 2);
    addClip("c", 5, 2);
    drag(at(3), at(6));
    expect(selection()).toEqual(["c"]);
    expect(editor.selectedGap).toBeUndefined();
    editor.press(at(8));
    editor.release(at(8));
    expect(editor.selectedGap).toBeUndefined();
    expect(selection()).toEqual([]);
  });

  it("selects the time before the first clip, gives up the gap for a clip, and the clip for a gap", async () => {
    const { editor, addClip, at } = await setup();
    addClip("a", 1, 1);
    addClip("c", 5, 2);
    editor.press(at(0.5));
    editor.release(at(0.5));
    expect(editor.selectedGap?.to).toBe("1");
    editor.selectOnly("c");
    expect(editor.selectedGap).toBeUndefined();
    editor.press(at(3));
    editor.release(at(3));
    expect(editor.selectedGap).toMatchObject({ from: "2", to: "5" });
    expect(editor.getSnapshot().selection.size).toBe(0);
  });

  it("does nothing when another track has something in that time, lights it up, and can move only that track", async () => {
    const { editor, addClip, audio, clip, at, rippleBlocked, commandFailed, store, video } =
      await setup();
    addClip("a", 0, 2);
    addClip("c", 5, 2);
    addClip("s", 1, 3, audio);
    const before = structuredClone(store.getState());
    editor.press(at(3));
    editor.release(at(3));
    editor.rippleDelete();
    expect(store.getState()).toEqual(before);
    expect(commandFailed).not.toHaveBeenCalled();
    expect(rippleBlocked).toHaveBeenCalledTimes(1);
    const [failure, onlyThese] = rippleBlocked.mock.calls[0]!;
    expect(failure).toMatchObject({
      code: "ripple-blocked",
      params: { clips: [{ id: "s" }], tracks: [audio] },
    });
    expect(editor.flashOf("blocked", "s")).toBeGreaterThan(0);
    vi.advanceTimersByTime(FLASH_MS + 100);
    expect(editor.flashOf("blocked", "s")).toBe(0);
    onlyThese();
    expect([clip("c").start, clip("s").start]).toEqual(["2", "1"]);
    expect(video).toBeDefined();
  });

  it("takes captions along, which are never in the way, and says how many went", async () => {
    const { editor, addClip, clip, store, main, captionsRemoved, rippleBlocked } = await setup();
    addClip("a", 0, 2);
    addClip("b", 2, 4);
    addClip("c", 6, 2);
    store.execute({
      type: "track.add",
      params: { timeline: "main", id: "captions", kind: "caption" },
    });
    const says = (text: string) => ({ source: { kind: "text", text } });
    addClip("one", 0, 3, "captions", says("第一句"));
    addClip("two", 3, 2, "captions", says("第二句"));
    addClip("three", 5, 3, "captions", says("第三句"));
    editor.selectOnly("b");
    editor.rippleDelete();
    expect(rippleBlocked).not.toHaveBeenCalled();
    expect(captionsRemoved).toHaveBeenCalledWith(1);
    expect(main().clips["two"]).toBeUndefined();
    expect([clip("one"), clip("three")].map(({ start, duration }) => [start, duration])).toEqual([
      ["0", "2"],
      ["2", "2"],
    ]);
    expect(clip("c").start).toBe("2");
    store.undo();
    expect(clip("two").start).toBe("3");
  });

  it("leaves a locked track where it is, and says when a partner stays behind there", async () => {
    const { editor, addClip, audio, clip, lockedLeft } = await setup();
    addClip("b", 2, 2, undefined, { link: "film" });
    addClip("sb", 2, 2, audio, { link: "film" });
    addClip("c", 4, 2);
    addClip("sc", 4, 2, audio);
    editor.updateTrack(audio, { locked: true });
    editor.selectOnly("b");
    editor.rippleDelete();
    // The sound stays, and so its time is not empty: on the unlocked track it closes.
    expect([clip("b"), clip("c").start, clip("sb").start, clip("sc").start]).toEqual([
      undefined,
      "2",
      "2",
      "4",
    ]);
    expect(lockedLeft).toHaveBeenCalledWith(1);
  });

  it("lifts with ; and extracts with ' between in and out, on tracks that are not locked", async () => {
    const { editor, addClip, audio, clip, main, store } = await setup();
    addClip("v", 0, 6);
    addClip("s", 0, 6, audio);
    addClip("w", 7, 2);
    const { run, enabled, keys } = actionsOf(editor);
    expect([keys("lift"), keys("extract")]).toEqual([[";"], ["'"]]);
    expect([enabled("lift"), enabled("extract")]).toEqual([false, false]);
    const fps = editor.model!.rate.fps;
    editor.setMarks({ in: 2 * fps, out: 4 * fps - 1 });
    expect([enabled("lift"), enabled("extract")]).toEqual([true, true]);
    run("lift");
    const pieces = () =>
      Object.values(main().clips)
        .map(
          ({ id, start, duration, track }) =>
            `${track === audio ? "A" : "V"}${start}+${duration}${id === "v" || id === "s" || id === "w" ? `:${id}` : ""}`,
        )
        .toSorted();
    expect(pieces()).toEqual(["A0+2:s", "A4+2", "V0+2:v", "V4+2", "V7+2:w"]);
    // The marks went with what they marked, and the playhead is where it was cut.
    expect(editor.marks).toEqual({});
    expect(enabled("extract")).toBe(false);
    store.undo();
    editor.setMarks({ in: 2 * fps, out: 4 * fps - 1 });
    editor.updateTrack(audio, { locked: true });
    run("extract");
    expect(pieces()).toEqual(["A0+6:s", "V0+2:v", "V2+2", "V5+2:w"]);
    expect(clip("w").start).toBe("5");
  });
});

describe("inserting and ripple trims", () => {
  function actionsOf(editor: TimelineEditor) {
    const actions = new ActionRegistry();
    const noKeys = {
      hasSelection: false,
      canChangeSelection: false,
      hasClipboard: false,
      nudge: () => {},
      deleteSelected: () => {},
      copySelected: () => {},
      cutSelected: () => {},
      clearSelection: () => {},
      paste: () => {},
    };
    registerTimelineActions(actions, editor, noKeys, () => {});
    return {
      run: (id: string) => actions.get(`timeline.${id}`)?.run(),
      enabled: (id: string) => actions.get(`timeline.${id}`)?.enabled?.() !== false,
      keys: (id: string) => actions.get(`timeline.${id}`)?.keys,
    };
  }
  const edge = (pointer: Pointer, by: number): Pointer => ({ ...pointer, x: pointer.x + by });
  const seekTo = (editor: TimelineEditor, seconds: number) =>
    editor.seek(frameAt(seconds, editor.model?.rate as never));

  it("has a switch for inserting, which is never on with overwriting, and is remembered", async () => {
    const { editor, saved } = await setup();
    const { keys, run } = actionsOf(editor);
    expect(keys("toggleInserting")).toBeUndefined();
    editor.toggleOverwriting();
    run("toggleInserting");
    expect(editor.getSnapshot()).toMatchObject({ inserting: true, overwriting: false });
    editor.toggleOverwriting();
    expect(editor.getSnapshot()).toMatchObject({ inserting: false, overwriting: true });
    editor.toggleInserting();
    await vi.runAllTimersAsync();
    expect(saved.get("timeline")).toMatchObject({ inserting: true, overwriting: false });
  });

  it("inserts while Shift is held during a drag, and goes back to the free place when it is let go", async () => {
    const { editor, addClip, at, clip, audio, store } = await setup();
    addClip("a", 0, 2);
    addClip("b", 2, 2);
    addClip("c", 4, 2);
    addClip("s", 3, 2, audio);
    const from = at(1);
    editor.press(from);
    editor.drag({ ...at(2.5), shift: true });
    // Where c lands, what follows moves on, on every track; b and the sound are cut at the moment.
    expect(editor.preview?.shift).toMatchObject({ at: 1.5, by: 2 });
    expect(editor.preview?.shift?.rows.has(audio)).toBe(true);
    editor.drag({ ...at(2.5), shift: false });
    expect(editor.preview?.shift).toBeUndefined();
    editor.drag({ ...at(4.5), shift: true });
    editor.release({ ...at(4.5), shift: true });
    // a lands at 3.5 inside b, which is cut there; where a was stays empty.
    expect(clip("a").start).toBe("3.5");
    expect([clip("b").start, clip("b").duration, clip("c").start]).toEqual(["2", "1.5", "6"]);
    expect(clip("s").duration).toBe("0.5");
    store.undo();
    expect([clip("a").start, clip("c").start, clip("c").duration]).toEqual(["0", "4", "2"]);
  });

  it("inserts with the switch on, without Shift", async () => {
    const { editor, addClip, at, clip, drag } = await setup();
    addClip("a", 0, 2);
    addClip("b", 3, 2);
    editor.toggleInserting();
    drag(at(1), at(4));
    expect([clip("a").start, clip("b").start]).toEqual(["3", "5"]);
  });

  it("pastes in at the playhead with Ctrl+Shift+V, pushing what follows and cutting what is across", async () => {
    const { editor, addClip, clip, main, store } = await setup();
    addClip("a", 0, 4);
    addClip("b", 4, 2);
    const { keys, run, enabled } = actionsOf(editor);
    expect(keys("pasteInsert")).toEqual(["mod+shift+v"]);
    expect(enabled("pasteInsert")).toBe(false);
    editor.selectOnly("b");
    editor.copySelection();
    seekTo(editor, 1);
    run("pasteInsert");
    const pieces = Object.values(main().clips)
      .map(({ start, duration }) => `${start}+${duration}`)
      .toSorted();
    expect(pieces).toEqual(["0+1", "1+2", "3+3", "6+2"]);
    expect(clip("b").start).toBe("6");
    store.undo();
    expect(Object.keys(main().clips).toSorted()).toEqual(["a", "b"]);
  });

  describe("what is chosen in the assets tab", () => {
    const withFilm = async () => {
      const context = await setup();
      context.store.execute({
        type: "asset.add",
        params: {
          id: "film",
          asset: {
            path: "assets/film",
            name: "film",
            kind: "video",
            info: { duration: "4", hasAudio: true },
          },
        },
      });
      return context;
    };

    it("goes in at the playhead with , and over what is there with .", async () => {
      const { editor, addClip, clip, main } = await withFilm();
      addClip("a", 0, 6);
      const { run, enabled, keys } = actionsOf(editor);
      expect([keys("insertChosen"), keys("overwriteChosen")]).toEqual([[","], ["."]]);
      expect(enabled("insertChosen")).toBe(false);
      editor.chooseMedia({ kind: "asset", id: "film" });
      expect(enabled("insertChosen")).toBe(true);
      seekTo(editor, 2);
      run("insertChosen");
      const film = () =>
        Object.values(main().clips).filter(({ source }) => source.kind !== "color");
      expect(film().map(({ start, duration }) => `${start}+${duration}`)).toEqual(["2+4", "2+4"]);
      expect(clip("a").duration).toBe("2");
      expect(editor.frame).toBe(frameAt(6, editor.model?.rate as never));
      run("overwriteChosen");
      // Over the part of a after the cut, which went to 6.
      expect(film()).toHaveLength(4);
      expect(Object.values(main().clips).filter(({ start }) => start === "6")).toHaveLength(2);
    });

    it("goes in where it is dropped with Shift, or anywhere with the switch on", async () => {
      const { editor, addClip, clip, main, audio } = await withFilm();
      addClip("a", 0, 6);
      addClip("s", 1, 4, audio);
      editor.addAsset("film", { seconds: 2, insert: true });
      expect([clip("a").duration, clip("s").duration]).toEqual(["2", "1"]);
      const after = Object.values(main().clips).filter(({ start }) => start === "6");
      expect(after).toHaveLength(2);
      editor.toggleInserting();
      seekTo(editor, 0);
      editor.addAsset("film");
      expect(clip("a").start).toBe("4");
    });

    it("goes from in for as long as in to out, or the file where that is shorter, and uses up the marks", async () => {
      const { editor, addClip, main } = await withFilm();
      addClip("a", 0, 10);
      editor.chooseMedia({ kind: "asset", id: "film" });
      const rate = editor.model?.rate as never;
      editor.setMarks({ in: frameAt(1, rate), out: frameAt(3, rate) - 1 });
      editor.putChosen("insert");
      const film = () =>
        Object.values(main().clips).filter(({ source }) => source.kind !== "color");
      expect(film().map(({ start, duration }) => `${start}+${duration}`)).toEqual(["1+2", "1+2"]);
      expect(editor.marks).toEqual({});
      editor.setMarks({ in: frameAt(5, rate), out: frameAt(15, rate) });
      editor.putChosen("overwrite");
      expect(
        film()
          .filter(({ start }) => start === "5")
          .map(({ duration }) => duration),
      ).toEqual(["4", "4"]);
    });
  });

  it("trims with Q and W from the playhead and closes the time, on the clip there", async () => {
    const { editor, addClip, clip, audio } = await setup();
    addClip("a", 0, 4);
    addClip("b", 4, 2);
    const { run, enabled, keys } = actionsOf(editor);
    expect([keys("rippleTrimStart"), keys("rippleTrimEnd")]).toEqual([["q"], ["w"]]);
    seekTo(editor, 3);
    expect(enabled("rippleTrimEnd")).toBe(true);
    run("rippleTrimEnd");
    expect([clip("a").duration, clip("b").start]).toEqual(["3", "3"]);
    seekTo(editor, 3.5);
    run("rippleTrimStart");
    // b stays where it starts and shows from half a second in; the playhead goes to it.
    expect([clip("b").start, clip("b").duration, clip("b").offset]).toEqual(["3", "1.5", "0.5"]);
    expect(editor.frame).toBe(frameAt(3, editor.model?.rate as never));
    // Something on another track in the time that would go stops it and says so.
    addClip("s", 1, 4, audio);
    seekTo(editor, 2);
    run("rippleTrimEnd");
    expect(clip("a").duration).toBe("3");
    seekTo(editor, 10);
    expect(enabled("rippleTrimEnd")).toBe(false);
  });

  it("trims with ripple with the tool B: what follows moves along, in one step, also back", async () => {
    const { editor, addClip, at, clip, store } = await setup();
    addClip("a", 0, 4);
    addClip("b", 6, 2);
    const { keys, run } = actionsOf(editor);
    expect(keys("toolRipple")).toEqual(["b"]);
    run("toolRipple");
    expect(editor.getSnapshot().tool).toBe("ripple");
    const grab = edge(at(4), -2);
    const found = editor.hitAt(grab);
    expect(found.kind === "clip" && found.edge).toBe("end");
    editor.press(grab);
    editor.drag(edge(at(3.5), -2));
    editor.drag(edge(at(3), -2));
    expect(editor.preview?.clips?.get("a")).toMatchObject({ start: 0, end: 3 });
    expect(editor.preview?.shift).toMatchObject({ at: 4, by: -1 });
    editor.release(edge(at(3), -2));
    expect([clip("a").duration, clip("b").start]).toEqual(["3", "5"]);
    store.undo();
    expect([clip("a").duration, clip("b").start]).toEqual(["4", "6"]);
    // Past the next clip: it moves on instead of stopping the edge.
    editor.press(grab);
    editor.drag(edge(at(7), -2));
    editor.release(edge(at(7), -2));
    expect([clip("a").duration, clip("b").start]).toEqual(["7", "9"]);
    store.undo();
    // At the start, the clip stays where it starts.
    editor.press(edge(at(6), 2));
    editor.drag(edge(at(6.5), 2));
    editor.drag(edge(at(7), 2));
    expect(editor.preview?.clips?.get("b")).toMatchObject({ start: 6, end: 7 });
    editor.release(edge(at(7), 2));
    expect([clip("b").start, clip("b").duration, clip("b").offset]).toEqual(["6", "1", "1"]);
  });

  describe("captions while it is dragged", () => {
    /** Captions of 2, 2, 1/2 and 3 seconds from 1 on, with words, over clips from 0 to 4 and 4 to 8. */
    const withCaptions = async () => {
      const context = await setup();
      const { store, addClip, main, editor } = context;
      const run = (type: string, params: object) => {
        const result = store.execute({ type, params: { timeline: "main", ...params } });
        if (!result.ok) throw new Error(result.error.code);
      };
      run("track.add", { id: "words", kind: "caption" });
      addClip("a", 0, 4);
      addClip("b", 4, 4);
      const lines = { one: ["1", "2"], two: ["3", "2"], three: ["5", "0.5"], four: ["5.5", "3"] };
      for (const [id, [start, duration]] of Object.entries(lines)) {
        const words = [
          { text: "天", time: "0" },
          { text: "空", time: "0.25" },
        ];
        const source = { kind: "text", text: "天空", words };
        run("clip.add", { id, track: "words", start, duration, source });
      }
      editor.toggleSnapping();
      const written = () =>
        Object.fromEntries(
          Object.keys(lines).flatMap((id) => {
            const found = main().clips[id];
            if (!found) return [];
            return [[id, [toSeconds(clipStart(found)), toSeconds(clipEnd(found))]]];
          }),
        );
      /** Where the timeline shows them, as its painter places them. */
      const shown = () => {
        const shift = editor.preview?.shift;
        if (!shift) throw new Error("nothing moves");
        return Object.fromEntries(
          Object.entries(written()).flatMap(([id, [start = 0, end = 0]]) => {
            if (shift.captions.has(id)) {
              const caption = shift.captions.get(id);
              return caption ? [[id, [caption.start, caption.end]]] : [];
            }
            const by = start >= shift.at - 1e-9 ? shift.by : 0;
            return [[id, [start + by, end + by]]];
          }),
        );
      };
      return { ...context, written, shown };
    };

    /** The place of each, to a frame of rounding that no eye sees. */
    const rounded = (places: Record<string, unknown>) =>
      Object.fromEntries(
        Object.entries(places).map(([id, place]) => [
          id,
          (place as number[]).map((seconds) => Math.round(seconds * 1e6) / 1e6),
        ]),
      );

    it.each([
      ["the end, shorter", 4, -2, 2.5],
      ["the end, longer", 4, -2, 6],
      ["the end, longer than the clip there", 4, -2, 9],
      ["the start, later, over all of a caption", 4, 2, 5.6],
    ])("shows them where a ripple trim puts them: %s", async (_, from, by, to) => {
      const { editor, at, shown, written, main } = await withCaptions();
      const before = written();
      editor.setTool("ripple");
      editor.press(edge(at(from), by));
      editor.drag(edge(at((from + to) / 2), by));
      editor.drag(edge(at(to), by));
      const preview = rounded(shown());
      const held = new Map(editor.preview?.held?.clips);
      editor.release(edge(at(to), by));
      expect(written()).not.toEqual(before);
      expect(preview).toEqual(rounded(written()));
      // And so does the picture, down to the words.
      for (const [id, { gone, start, duration, source }] of held) {
        const now = main().clips[id];
        expect(gone === true).toBe(now === undefined);
        if (now)
          expect({ start, duration }).toMatchObject({ start: now.start, duration: now.duration });
        if (now && source) expect(source).toEqual(now.source);
      }
    });

    it("keeps one whole where something goes in, on the side it is on for longer", async () => {
      const { editor, at, shown, written, addClip, store } = await withCaptions();
      addClip("c", 9, 1);
      for (const to of [3.4, 4.6]) {
        const before = written();
        editor.press(at(9.5));
        editor.drag({ ...at(to), shift: true });
        editor.drag({ ...at(to + 0.5), shift: true });
        const preview = rounded(shown());
        // Those that go are held, for AI to wait.
        expect(editor.heldObjects.map(({ id }) => id)).toEqual(
          expect.arrayContaining(["two", "three", "four"]),
        );
        editor.release({ ...at(to + 0.5), shift: true });
        expect(written()).not.toEqual(before);
        expect(preview).toEqual(rounded(written()));
        store.undo();
      }
    });

    it("shows the same for a file that is dropped in", async () => {
      const { editor, at, shown, written, store } = await withCaptions();
      const info = { duration: "2", hasAudio: false };
      const asset = { path: "assets/film", name: "影片", kind: "video", info };
      store.execute({ type: "asset.add", params: { id: "film", asset } });
      editor.toggleInserting();
      const pick = { kind: "asset", id: "film" } as const;
      editor.showDrop(at(3.5), [pick]);
      const preview = rounded(shown());
      editor.showDrop(undefined);
      editor.addMedia(pick, editor.dropPlaceAt(at(3.5)));
      expect(preview).toEqual(rounded(written()));
      expect(preview).toMatchObject({ one: [1, 3], two: [5.5, 7] });
    });
  });

  it("snaps with the tool, and back where it came from is no change", async () => {
    const { editor, addClip, at, clip, store } = await setup();
    addClip("a", 0, 4);
    addClip("b", 6, 2);
    editor.setTool("ripple");
    seekTo(editor, 3);
    const grab = edge(at(4), -2);
    editor.press(grab);
    editor.drag(at(3.5));
    editor.drag(edge(at(3), 3));
    editor.release(edge(at(3), 3));
    expect(clip("a").duration).toBe("3");
    store.undo();
    const before = structuredClone(store.getState());
    editor.press(grab);
    editor.drag(at(3));
    editor.drag(edge(at(4), -1));
    editor.release(edge(at(4), -1));
    expect(store.getState()).toEqual(before);
    expect(store.undo().ok).toBe(true);
    expect(clip("a").duration).toBe("4");
  });

  it("trims a sound longer or shorter than its picture by as much, so that they stay in step", async () => {
    const { editor, addClip, at, clip, audio, store } = await setup();
    addClip("v", 0, 4, undefined, { link: "L" });
    addClip("s", 0, 6, audio, { link: "L" });
    addClip("n", 7, 1);
    seekTo(editor, 3);
    actionsOf(editor).run("rippleTrimEnd");
    expect([clip("v").duration, clip("s").duration, clip("n").start]).toEqual(["3", "5", "6"]);
    store.undo();
    // With the tool: the end of the picture, and the sound goes along.
    editor.setTool("ripple");
    editor.press(edge(at(4), -2));
    editor.drag(edge(at(3.5), -2));
    expect(editor.preview?.clips?.get("s")).toMatchObject({ start: 0, end: 5.5 });
    editor.release(edge(at(3), -2));
    expect([clip("v").duration, clip("s").duration, clip("n").start]).toEqual(["3", "5", "6"]);
    // With Alt the picture goes alone, and the sound across the time that would go stops it.
    store.undo();
    editor.press({ ...edge(at(4), -2), alt: true });
    editor.drag({ ...edge(at(3.5), -2), alt: true });
    editor.release({ ...edge(at(3), -2), alt: true });
    expect(clip("v").duration).toBe("4");
  });

  it("forgets what was chosen in the assets tab with another project", async () => {
    const { editor, store, session } = await setup();
    store.execute({
      type: "asset.add",
      params: {
        id: "pic",
        asset: { path: "assets/pic", name: "pic", kind: "image" },
      },
    });
    editor.chooseMedia({ kind: "asset", id: "pic" });
    expect(editor.hasChosenMedia).toBe(true);
    await session.create("另一个");
    // The same id in the new project is not what was chosen.
    session.store?.execute({
      type: "asset.add",
      params: {
        id: "pic",
        asset: { path: "assets/pic", name: "pic", kind: "image" },
      },
    });
    expect(editor.hasChosenMedia).toBe(false);
    editor.chooseMedia({ kind: "asset", id: "pic" });
    expect(editor.hasChosenMedia).toBe(true);
    editor.chooseMedia(undefined);
    expect(editor.hasChosenMedia).toBe(false);
  });

  it("tells what is in the way of a ripple trim, and offers to do it on its own tracks", async () => {
    const { editor, addClip, at, clip, audio, rippleBlocked } = await setup();
    addClip("a", 0, 4);
    addClip("b", 6, 2);
    addClip("s", 2, 4, audio);
    editor.setTool("ripple");
    editor.press(edge(at(4), -2));
    editor.drag(edge(at(3.5), -2));
    editor.release(edge(at(3), -2));
    expect(clip("a").duration).toBe("4");
    expect(rippleBlocked).toHaveBeenCalledTimes(1);
    const [failure, onlyThese] = rippleBlocked.mock.calls[0]!;
    expect(failure.params["clips"]).toEqual([{ id: "s" }]);
    onlyThese();
    expect([clip("a").duration, clip("b").start, clip("s").start]).toEqual(["3", "5", "2"]);
  });
});

describe("nudging, slipping, sliding and rolling", () => {
  function actionsOf(
    editor: TimelineEditor,
    keys: Partial<Parameters<typeof registerTimelineActions>[2]> = {},
  ) {
    const actions = new ActionRegistry();
    registerTimelineActions(
      actions,
      editor,
      {
        hasSelection: false,
        canChangeSelection: false,
        hasClipboard: false,
        nudge: () => {},
        deleteSelected: () => {},
        copySelected: () => {},
        cutSelected: () => {},
        clearSelection: () => {},
        paste: () => {},
        ...keys,
      },
      () => {},
    );
    return {
      run: (id: string) => actions.get(`timeline.${id}`)?.run(),
      enabled: (id: string) => actions.get(`timeline.${id}`)?.enabled?.() !== false,
      keys: (id: string) => actions.get(`timeline.${id}`)?.keys,
    };
  }
  const edge = (pointer: Pointer, by: number): Pointer => ({ ...pointer, x: pointer.x + by });
  /** A video of 10 seconds, with clips of it on the first video track. */
  const withFilm = async () => {
    const context = await setup();
    context.store.execute({
      type: "asset.add",
      params: {
        id: "film",
        asset: { path: "assets/film", kind: "video", info: { duration: "10" } },
      },
    });
    const film = (id: string, start: number, duration: number, offset = 0, extra = {}) =>
      context.addClip(id, start, duration, context.video, {
        source: { kind: "video", media: { asset: "film" } },
        ...(offset > 0 && { offset: String(offset) }),
        ...extra,
      });
    return { ...context, film };
  };
  const span = (clip: ClipState) => `${clip.start}+${clip.duration}@${clip.offset ?? "0"}`;

  it("nudges the selected clips a frame or five with Alt and the arrows, in one step each", async () => {
    const { editor, addClip, clip, store, commandFailed } = await setup();
    addClip("a", 1, 2);
    addClip("b", 4, 1);
    const { run, keys, enabled } = actionsOf(editor);
    expect([keys("nudgeLeft"), keys("nudgeRight")]).toEqual([["alt+left"], ["alt+right"]]);
    expect([keys("nudgeLeftFive"), keys("nudgeRightFive")]).toEqual([
      ["alt+shift+left"],
      ["alt+shift+right"],
    ]);
    // Nothing selected: the key stays taken, so that the browser does not go back, and does nothing.
    expect(enabled("nudgeLeft")).toBe(true);
    run("nudgeLeft");
    expect(clip("a").start).toBe("1");
    editor.selectOnly("a");
    run("nudgeRight");
    expect(clip("a").start).toBe(formatTime(parseTime("31/30")));
    run("nudgeRightFive");
    expect(clip("a").start).toBe("1.2");
    store.undo();
    expect(clip("a").start).toBe(formatTime(parseTime("31/30")));
    // In the way without overwriting: nothing moves, it lights up, and no message.
    run("nudgeRightFive");
    for (let index = 0; index < 30; index++) run("nudgeRight");
    const stopped = clip("a").start;
    expect(compare(parseTime(stopped), parseTime("2"))).toBeLessThanOrEqual(0);
    run("nudgeRight");
    expect(clip("a").start).toBe(stopped);
    expect(editor.flashOf("blocked", "b")).toBeGreaterThan(0);
    expect(commandFailed).not.toHaveBeenCalled();
    // With overwriting, it covers what is there.
    editor.toggleOverwriting();
    run("nudgeRight");
    expect(clip("a").start).not.toBe(stopped);
    expect(clip("b").start).not.toBe("4");
  });

  it("nudges selected keys first, and a linked group together, apart from what is locked", async () => {
    const { editor, addClip, clip, audio, lockedLeft, store } = await setup();
    const nudged: number[] = [];
    addClip("v", 1, 2, undefined, { link: "L" });
    addClip("s", 1, 2, audio, { link: "L" });
    const withKeys = actionsOf(editor, {
      canChangeSelection: true,
      nudge: (frames) => void nudged.push(frames),
    });
    editor.selectOnly("v");
    withKeys.run("nudgeLeftFive");
    expect(nudged).toEqual([-5]);
    expect(clip("v").start).toBe("1");
    const { run } = actionsOf(editor);
    run("nudgeLeftFive");
    expect([clip("v").start, clip("s").start]).toEqual(["5/6", "5/6"]);
    store.execute({
      type: "track.update",
      params: { timeline: "main", track: audio, changes: { locked: true } },
    });
    run("nudgeRightFive");
    expect([clip("v").start, clip("s").start]).toEqual(["1", "5/6"]);
    expect(lockedLeft).toHaveBeenCalledWith(1);
  });

  it("moves clips to the next track of their kind with Alt up and down, and no further", async () => {
    const { editor, addClip, clip, video, main, store } = await setup();
    editor.addTrack("video");
    const tracks = editor.model!.rows.filter(({ track }) => track.kind === "video");
    const [top, bottom] = tracks.map(({ id }) => id);
    expect(bottom).toBe(video);
    addClip("a", 1, 2);
    editor.selectOnly("a");
    const { run, keys, enabled } = actionsOf(editor);
    expect([keys("moveTrackUp"), keys("moveTrackDown")]).toEqual([["alt+up"], ["alt+down"]]);
    run("moveTrackUp");
    expect(clip("a").track).toBe(top);
    run("moveTrackUp");
    expect(clip("a").track).toBe(top);
    run("moveTrackDown");
    expect(clip("a").track).toBe(bottom);
    store.undo();
    expect(main().clips["a"]?.track).toBe(top);
    editor.selectOnly("none");
    expect(enabled("moveTrackUp")).toBe(false);
  });

  it("slips with Ctrl+Alt and the arrows: to the right shows what is earlier, up to the start of the file", async () => {
    const { editor, film, clip, commandFailed } = await withFilm();
    film("f", 1, 2, 0.1);
    editor.selectOnly("f");
    const { run, keys } = actionsOf(editor);
    expect([keys("slipLeft"), keys("slipRight")]).toEqual([["mod+alt+left"], ["mod+alt+right"]]);
    expect([keys("slipLeftFive"), keys("slipRightFive")]).toEqual([
      ["mod+alt+shift+left"],
      ["mod+alt+shift+right"],
    ]);
    run("slipLeft");
    expect(span(clip("f"))).toBe(`1+2@${formatTime(parseTime("2/15"))}`);
    run("slipRight");
    expect(span(clip("f"))).toBe("1+2@0.1");
    // Five frames earlier would be before the file starts.
    run("slipRightFive");
    expect(span(clip("f"))).toBe("1+2@0.1");
    expect(editor.flashOf("blocked", "f")).toBeGreaterThan(0);
    expect(commandFailed).not.toHaveBeenCalled();
  });

  it("slides with Alt and the comma or the full stop, between what is right next to it", async () => {
    const { editor, addClip, clip } = await setup();
    addClip("a", 0, 2);
    addClip("b", 2, 1);
    addClip("c", 3, 2);
    editor.selectOnly("b");
    const { run, keys } = actionsOf(editor);
    expect([keys("slideLeft"), keys("slideRight")]).toEqual([["alt+,"], ["alt+."]]);
    expect([keys("slideLeftFive"), keys("slideRightFive")]).toEqual([
      ["alt+shift+,"],
      ["alt+shift+."],
    ]);
    run("slideRightFive");
    expect([clip("a").duration, clip("b").start, clip("c").start, clip("c").duration]).toEqual([
      "13/6",
      "13/6",
      "19/6",
      "11/6",
    ]);
    run("slideLeft");
    expect(clip("b").start).toBe("32/15");
  });

  it("has keys for the three tools, and their own cursors over what they change", async () => {
    const { editor, addClip, at } = await setup();
    addClip("a", 0, 2);
    addClip("b", 2, 2);
    const { run, keys } = actionsOf(editor);
    expect([keys("toolRoll"), keys("toolSlip"), keys("toolSlide")]).toEqual([
      ["n"],
      ["y"],
      ["shift+y"],
    ]);
    run("toolRoll");
    expect(editor.getSnapshot().tool).toBe("roll");
    expect(editor.hover(edge(at(2), -2))).toMatch(/^url\("data:image\/svg\+xml,.+ew-resize$/);
    expect(editor.hover(at(1))).toBe("default");
    run("toolSlip");
    const slip = editor.hover(at(1));
    expect(slip).toMatch(/^url\(/);
    run("toolSlide");
    const slide = editor.hover(at(1));
    expect(slide).toMatch(/^url\(/);
    expect(slide).not.toBe(slip);
  });

  it("slips with the tool: the clip stays, what it shows follows the pointer, and the picture shows its ends", async () => {
    const { editor, film, at, clip, store, audio, addClip } = await withFilm();
    film("f", 2, 2, 1, { link: "L" });
    addClip("s", 2, 2, audio, { link: "L", offset: "1" });
    editor.setTool("slip");
    editor.press(at(2.5));
    editor.drag(at(2.3));
    editor.drag(at(2.0));
    // Half a second to the left shows half a second later in the file, the sound too.
    expect(editor.held?.clips.get("f")).toEqual({ start: "2", duration: "2", offset: "1.5" });
    expect(editor.held?.clips.get("s")).toEqual({ start: "2", duration: "2", offset: "1.5" });
    expect(editor.held?.seconds).toBe(2);
    expect(editor.preview?.delta).toMatchObject({ frames: -15, of: "content", now: 45 });
    // Over the second half, the last frame.
    editor.drag(at(3.5));
    expect(editor.held?.seconds).toBeCloseTo(4 - 1 / 30, 6);
    // Nothing is written yet.
    expect(span(clip("f"))).toBe("2+2@1");
    editor.drag(at(2.0));
    editor.release(at(2.0));
    expect([span(clip("f")), span(clip("s"))]).toEqual(["2+2@1.5", "2+2@1.5"]);
    expect(editor.held).toBeUndefined();
    store.undo();
    expect(span(clip("f"))).toBe("2+2@1");
    // It goes no further than the file: from its start.
    editor.press(at(2.5));
    editor.drag(at(9));
    expect(editor.held?.clips.get("f")).toEqual({ start: "2", duration: "2" });
    expect(editor.preview?.delta?.frames).toBe(30);
    // Back where it started is no change.
    const before = structuredClone(store.getState());
    editor.drag(at(2.5));
    editor.release(at(2.5));
    expect(store.getState()).toEqual(before);
    // With Alt, the picture alone.
    editor.press({ ...at(2.5), alt: true });
    editor.drag({ ...at(2.0), alt: true });
    editor.release({ ...at(2.0), alt: true });
    expect([span(clip("f")), span(clip("s"))]).toEqual(["2+2@1.5", "2+2@1"]);
  });

  it("slides with the tool between its neighbours, which snap and stop at what they have", async () => {
    const { editor, film, at, clip, store, addClip } = await withFilm();
    addClip("a", 0, 2);
    film("b", 2, 1, 3);
    film("c", 3, 2, 3);
    editor.setTool("slide");
    editor.press(at(2.5));
    editor.drag(at(2.7));
    editor.drag(at(3.0));
    expect(editor.preview?.clips?.get("b")).toMatchObject({ start: 2.5, end: 3.5 });
    expect(editor.preview?.clips?.get("a")).toMatchObject({ start: 0, end: 2.5 });
    expect(editor.preview?.clips?.get("c")).toMatchObject({ start: 3.5, end: 5 });
    expect(editor.held?.clips.get("c")).toEqual({ start: "3.5", duration: "1.5", offset: "3.5" });
    expect(editor.held?.seconds).toBe(2.5);
    expect(editor.preview?.delta).toMatchObject({ frames: 15, of: "start", now: 75 });
    editor.release(at(3.0));
    expect([span(clip("a")), span(clip("b")), span(clip("c"))]).toEqual([
      "0+2.5@0",
      "2.5+1@3",
      "3.5+1.5@3.5",
    ]);
    store.undo();
    // Earlier, c starts no earlier than its file lets it: 3 seconds in.
    editor.press(at(2.5));
    editor.drag(at(0.5));
    editor.drag(at(0.1));
    expect(editor.preview?.clips?.get("b")?.start).toBeCloseTo(1 / 30, 6);
    editor.release(at(0.1));
    expect(span(clip("c"))).toBe(
      `${formatTime(parseTime("31/30"))}+${formatTime(parseTime("119/30"))}@${formatTime(parseTime("31/30"))}`,
    );
  });

  it("rolls the cut with the tool: one side longer, the other shorter, the partner by as much", async () => {
    const { editor, addClip, at, clip, store, audio } = await setup();
    addClip("a", 0, 2, undefined, { link: "L" });
    addClip("b", 2, 2);
    addClip("sa", 0, 3, audio, { link: "L" });
    addClip("sb", 3, 2, audio);
    editor.setTool("roll");
    const grab = edge(at(2), -2);
    editor.press(grab);
    editor.drag(edge(at(2.2), -2));
    editor.drag(edge(at(2.5), -2));
    expect(editor.preview?.clips?.get("a")).toMatchObject({ start: 0, end: 2.5 });
    expect(editor.preview?.clips?.get("b")).toMatchObject({ start: 2.5, end: 4 });
    expect(editor.preview?.clips?.get("sb")).toMatchObject({ start: 3.5, end: 5 });
    expect(editor.held?.seconds).toBe(2.5);
    expect(editor.preview?.delta).toMatchObject({ frames: 15, of: "cut", now: 75 });
    editor.release(edge(at(2.5), -2));
    expect([span(clip("a")), span(clip("b")), span(clip("sa")), span(clip("sb"))]).toEqual([
      "0+2.5@0",
      "2.5+1.5@0.5",
      "0+3.5@0",
      "3.5+1.5@0.5",
    ]);
    store.undo();
    expect([span(clip("a")), span(clip("b"))]).toEqual(["0+2@0", "2+2@0"]);
    // The other side keeps a frame at least.
    editor.press(grab);
    editor.drag(edge(at(3), -2));
    editor.drag(edge(at(9), -2));
    expect(editor.preview?.clips?.get("b")?.start).toBeCloseTo(4 - 1 / 30, 6);
    editor.release(edge(at(9), -2));
    expect(clip("b").duration).toBe(formatTime(parseTime("1/30")));
    store.undo();
    // With Alt the picture alone, and back where it started is nothing.
    const before = structuredClone(store.getState());
    editor.press({ ...grab, alt: true });
    editor.drag({ ...edge(at(2.5), -2), alt: true });
    editor.drag({ ...grab, alt: true });
    editor.release({ ...grab, alt: true });
    expect(store.getState()).toEqual(before);
  });

  it("snaps the cut and the slid clip to the playhead, and leaves partners on locked tracks", async () => {
    const { editor, addClip, at, clip, store, audio, lockedLeft } = await setup();
    addClip("a", 0, 2, undefined, { link: "L" });
    addClip("b", 2, 2);
    addClip("s", 0, 2, audio, { link: "L" });
    addClip("t", 2, 2, audio);
    store.execute({
      type: "track.update",
      params: { timeline: "main", track: audio, changes: { locked: true } },
    });
    editor.seek(frameAt(2.5, editor.model!.rate));
    editor.setTool("roll");
    editor.press(edge(at(2), -2));
    editor.drag(edge(at(2.3), -2));
    editor.drag(edge(at(2.52), -2));
    expect(editor.preview?.snap).toBe(2.5);
    editor.release(edge(at(2.52), -2));
    expect([span(clip("a")), span(clip("b"))]).toEqual(["0+2.5@0", "2.5+1.5@0.5"]);
    expect([span(clip("s")), span(clip("t"))]).toEqual(["0+2@0", "2+2@0"]);
    // Said, as with the keys.
    expect(lockedLeft).toHaveBeenCalledTimes(1);
    expect(lockedLeft).toHaveBeenLastCalledWith(1);
    store.undo();
    // Back where it started is nothing to say; with Alt, the clip alone is what people asked for.
    editor.press(edge(at(2), -2));
    editor.drag(edge(at(2.3), -2));
    editor.drag(edge(at(2), -2));
    editor.release(edge(at(2), -2));
    editor.press({ ...edge(at(2), -2), alt: true });
    editor.drag({ ...edge(at(2.3), -2), alt: true });
    editor.release({ ...edge(at(2.3), -2), alt: true });
    expect(lockedLeft).toHaveBeenCalledTimes(1);
    store.undo();
    editor.seek(frameAt(1.5, editor.model!.rate));
    editor.setTool("slide");
    editor.press(at(3));
    editor.drag(at(2.8));
    editor.drag(at(2.52));
    expect(editor.preview?.snap).toBe(1.5);
    editor.release(at(2.52));
    expect([span(clip("a")), span(clip("b"))]).toEqual(["0+1.5@0", "1.5+2@0"]);
  });

  it("shows the picture at the edit while a ripple trim is dragged, and the playhead afterwards", async () => {
    const { editor, addClip, at } = await setup();
    addClip("a", 0, 4);
    addClip("b", 4, 2);
    editor.setTool("ripple");
    editor.press(edge(at(4), -2));
    editor.drag(edge(at(3.5), -2));
    editor.drag(edge(at(3), -2));
    expect(editor.held?.clips.get("a")).toEqual({ start: "0", duration: "3" });
    // What moved along is not at the edit, so it can stay as it is for the picture.
    expect(editor.held?.clips.has("b")).toBe(false);
    expect(editor.held?.seconds).toBeCloseTo(3 - 1 / 30, 6);
    expect(editor.preview?.delta?.frames).toBe(-30);
    editor.release(edge(at(3), -2));
    expect(editor.held).toBeUndefined();
  });
});

describe("what a drag says next to the pointer", () => {
  it("is how far a clip moved and where it starts now", async () => {
    const { editor, addClip, at } = await setup();
    addClip("a", 1, 2);
    editor.press(at(2));
    editor.drag(at(3));
    const to = at(4);
    editor.drag(to);
    expect(editor.preview?.delta).toEqual({ frames: 60, of: "start", now: 90, x: to.x, y: to.y });
    editor.release(to);
    expect(editor.preview).toBeUndefined();
  });

  it("is how much longer or shorter a clip gets, and how long it is now", async () => {
    const { editor, addClip, at } = await setup();
    addClip("a", 1, 2);
    const grab = { ...at(3), x: at(3).x - 2 };
    editor.press(grab);
    editor.drag({ ...grab, x: at(2.5).x - 2 });
    editor.drag({ ...grab, x: at(2).x - 2 });
    expect(editor.preview?.delta).toMatchObject({ frames: -30, of: "length", now: 30 });
    editor.cancelDrag();
    // At its start, dragging to the right makes it shorter.
    const start = { ...at(1), x: at(1).x + 2 };
    editor.press(start);
    editor.drag({ ...start, x: at(1.3).x + 2 });
    editor.drag({ ...start, x: at(1.5).x + 2 });
    expect(editor.preview?.delta).toMatchObject({ frames: -15, of: "length", now: 45 });
    editor.cancelDrag();
  });
});

describe("names of clips, and turning them off", () => {
  it("names a clip and its partner, and takes the name away again", async () => {
    const { editor, addClip, clip, audio, store } = await setup();
    addClip("v", 0, 2, undefined, { link: "L" });
    addClip("s", 0, 2, audio, { link: "L" });
    editor.selectOnly("v");
    editor.renameClip(editor.clipToRename);
    expect(editor.getSnapshot().renaming).toBe("v");
    editor.nameClip("v", "  开场 ");
    expect([clip("v").name, clip("s").name]).toEqual(["开场", "开场"]);
    store.undo();
    expect([clip("v").name, clip("s").name]).toEqual([undefined, undefined]);
    store.redo();
    editor.nameClip("v", " ");
    expect([clip("v").name, clip("s").name]).toEqual([undefined, undefined]);
  });

  it("closes the name of a clip that goes", async () => {
    const { editor, addClip, store } = await setup();
    addClip("a", 0, 2);
    editor.renameClip("a");
    store.execute({ type: "clip.remove", params: { timeline: "main", clips: ["a"] } });
    expect(editor.getSnapshot().renaming).toBeUndefined();
  });

  it("does not rename on a locked track, nor several clips that are not one thing", async () => {
    const { editor, addClip, store, video } = await setup();
    addClip("a", 0, 2);
    addClip("b", 2, 2);
    editor.selectAll();
    expect(editor.clipToRename).toBeUndefined();
    store.execute({
      type: "track.update",
      params: { timeline: "main", track: video, changes: { locked: true } },
    });
    editor.renameClip("a");
    expect(editor.getSnapshot().renaming).toBeUndefined();
    expect(editor.enableAction).toBeUndefined();
  });

  it("turns all of them off where some are on, in one step", async () => {
    const { editor, addClip, clip, store } = await setup();
    addClip("a", 0, 2, undefined, { hidden: true });
    addClip("b", 2, 2);
    editor.selectAll();
    editor.toggleEnabled();
    expect([clip("a").hidden, clip("b").hidden]).toEqual([true, true]);
    store.undo();
    expect([clip("a").hidden, clip("b").hidden]).toEqual([true, undefined]);
    editor.selectOnly("a");
    editor.toggleEnabled();
    expect(clip("a").hidden).toBeUndefined();
  });
});

describe("the trimming tool used last", () => {
  it("stays on the button, also in the next window", async () => {
    const { editor, saved } = await setup();
    expect(editor.getSnapshot().trimTool).toBe("ripple");
    editor.setTool("slip");
    editor.setTool("select");
    expect(editor.getSnapshot().trimTool).toBe("slip");
    expect([...saved.values()]).toContainEqual(expect.objectContaining({ trimTool: "slip" }));
  });
});

describe("where the menu key opens a menu", () => {
  it("is on what is selected, or at the playhead", async () => {
    const { editor, addClip, onRuler } = await setup();
    addClip("a", 0, 2);
    addClip("b", 4, 2);
    editor.selectOnly("b");
    expect(editor.hitAt(editor.menuPlace())).toMatchObject({ kind: "clip", box: { id: "b" } });
    editor.clearSelection();
    editor.goTo(90);
    expect(editor.hitAt(editor.menuPlace())).toMatchObject({ kind: "lane" });
    editor.selectGapAt({ ...onRuler(3), y: editor.menuPlace().y });
    expect(editor.getSnapshot().gap).toBeDefined();
    expect(editor.hitAt(editor.menuPlace())).toMatchObject({ kind: "lane" });
    editor.selectMarker(editor.addMarker(200));
    expect(editor.hitAt(editor.menuPlace())).toMatchObject({ kind: "marker" });
  });
});

describe("following the playhead", () => {
  /** Where the playhead is on screen. */
  const playheadX = (editor: TimelineEditor) => editor.xAt(editor.frame / 30);

  /** 380 pixels a second, so that the ten seconds of the timeline are almost four views. */
  async function zoomed(options?: Parameters<typeof setup>[1]) {
    const tools = await setup(undefined, options);
    tools.editor.zoomAround(0, 4);
    return tools;
  }

  it("is on and turns pages by default, and people can change both", async () => {
    const { editor, saved } = await setup();
    expect(editor.getSnapshot().follow).toEqual({ on: true, mode: "page" });
    editor.setFollowMode("center");
    expect(saved.get("timeline")).toMatchObject({ follow: true, followMode: "center" });
    editor.toggleFollow();
    expect(editor.getSnapshot().follow).toEqual({ on: false, mode: "center" });
    expect(saved.get("timeline")).toMatchObject({ follow: false, followMode: "center" });
    // Choosing a way turns it back on.
    editor.setFollowMode("page");
    expect(editor.getSnapshot().follow).toEqual({ on: true, mode: "page" });
  });

  it("reads what was saved before there was following as on, a page at a time", async () => {
    const { editor, saveInOtherWindow } = await setup();
    const before = { version: 1, snapping: false, overwriting: false, multiSelecting: false };
    saveInOtherWindow({ ...before, headerWidth: 180 });
    expect(editor.getSnapshot().follow).toEqual({ on: true, mode: "page" });
    expect(editor.getSnapshot().snapping).toBe(false);
    saveInOtherWindow({ ...before, headerWidth: 180, follow: false, followMode: "center" });
    expect(editor.getSnapshot().follow).toEqual({ on: false, mode: "center" });
    saveInOtherWindow({ ...before, headerWidth: 180, follow: "yes", followMode: "sideways" });
    expect(editor.getSnapshot().follow).toEqual({ on: true, mode: "page" });
  });

  it("has commands that say which way it follows", async () => {
    const { editor } = await setup();
    const actions = new ActionRegistry();
    registerTimelineActions(
      actions,
      editor,
      {
        hasSelection: false,
        canChangeSelection: false,
        hasClipboard: false,
        nudge: () => {},
        deleteSelected: () => {},
        copySelected: () => {},
        cutSelected: () => {},
        clearSelection: () => {},
        paste: () => {},
      },
      () => {},
    );
    const selected = (id: string) => actions.get(`timeline.${id}`)?.selected?.();
    expect([selected("toggleFollow"), selected("followPage"), selected("followCenter")]).toEqual([
      true,
      true,
      false,
    ]);
    actions.get("timeline.followCenter")?.run();
    expect([selected("followPage"), selected("followCenter")]).toEqual([false, true]);
    actions.get("timeline.toggleFollow")?.run();
    // Off, the way it was set still shows.
    expect([selected("toggleFollow"), selected("followPage"), selected("followCenter")]).toEqual([
      false,
      false,
      true,
    ]);
  });

  describe("a page at a time", () => {
    it("turns the page at the right edge while playing, and the playhead goes to the left", async () => {
      const { editor } = await zoomed();
      editor.play(1);
      editor.tick(0);
      editor.tick(2400);
      expect(editor.scrollX).toBe(0);
      editor.tick(2600);
      expect(playheadX(editor)).toBeCloseTo(48, 6);
    });

    it("turns back at the left edge playing backwards", async () => {
      const { editor } = await zoomed();
      editor.seek(150);
      editor.setScroll(editor.scrollX + playheadX(editor) - 48, 0);
      expect(playheadX(editor)).toBeCloseTo(48, 6);
      editor.play(-1);
      editor.tick(0);
      editor.tick(100);
      expect(playheadX(editor)).toBeCloseTo(WIDTH - 48, 6);
    });

    it("lands right when playing fast crossed more than a page", async () => {
      const { editor } = await zoomed();
      editor.play(4);
      editor.tick(0);
      editor.tick(2000);
      expect(editor.frame).toBe(240);
      expect(playheadX(editor)).toBeCloseTo(48, 6);
    });

    it("scrolls just far enough for a jump while it does not play, and not for one in sight", async () => {
      const { editor, addClip } = await zoomed();
      addClip("a", 0, 7);
      editor.jumpToEdit(1);
      expect(editor.frame).toBe(210);
      expect(playheadX(editor)).toBeCloseTo(WIDTH - 48, 6);
      editor.stepFrames(-5);
      expect(playheadX(editor)).toBeLessThan(WIDTH - 48);
      const scrolled = editor.scrollX;
      editor.stepFrames(-5);
      expect(editor.scrollX).toBe(scrolled);
      editor.seekToStart();
      expect(editor.scrollX).toBe(0);
      // A clip added at the playhead: it goes to its end, and the clip stays in view.
      editor.seek(200);
      editor.addColorClip();
      expect(playheadX(editor)).toBeCloseTo(WIDTH - 48, 6);
    });

    it("leaves the view where it is when a change from elsewhere takes the playhead", async () => {
      const { editor, store, main } = await zoomed();
      editor.setFollowMode("center");
      editor.seekToEnd();
      const scrolled = editor.scrollX;
      const [section] = Object.keys(main().sections);
      store.execute({
        type: "section.update",
        params: { timeline: "main", section, duration: "4" },
      });
      expect(editor.frame).toBe(120);
      expect(editor.scrollX).toBe(scrolled);
    });

    it("stops following this round when people scroll the playhead away, until it is back", async () => {
      const { editor, clock } = await zoomed();
      editor.play(1);
      editor.tick(0);
      editor.tick(100);
      clock.pass(16);
      editor.setScroll(2000, 0);
      editor.tick(2600);
      expect(editor.scrollX).toBe(2000);
      // Playing from here again follows again.
      editor.pause();
      clock.pass(16);
      editor.play(1);
      editor.tick(3000);
      editor.tick(3100);
      expect(playheadX(editor)).toBeGreaterThanOrEqual(0);
      expect(playheadX(editor)).toBeLessThanOrEqual(WIDTH);
    });

    it("zooms around the playhead while playing, and around the mouse when not", async () => {
      const { editor } = await zoomed();
      editor.seek(30);
      const x = playheadX(editor);
      editor.zoomAround(900, 2);
      expect(playheadX(editor)).not.toBeCloseTo(x, 1);
      editor.zoomAround(900, 0.5);
      editor.seek(30);
      editor.play(1);
      const playing = playheadX(editor);
      editor.zoomAround(900, 2);
      expect(playheadX(editor)).toBeCloseTo(playing, 6);
    });
  });

  describe("turned off", () => {
    it("does not scroll for playing or for keys", async () => {
      const { editor, addClip } = await zoomed();
      addClip("a", 0, 7);
      editor.setFollow(false);
      editor.play(1);
      editor.tick(0);
      editor.tick(5000);
      expect(editor.scrollX).toBe(0);
      editor.pause();
      editor.jumpToEdit(1);
      editor.seekToEnd();
      expect(editor.scrollX).toBe(0);
    });

    it("still brings what people asked to see into view, with what comes after it", async () => {
      const { editor, addClip } = await zoomed();
      addClip("a", 8, 1);
      editor.setFollow(false);
      expect(editor.revealClip("a")).toBe(true);
      expect(playheadX(editor)).toBeCloseTo(48, 6);
      editor.setScroll(0, 0);
      editor.goTo(240);
      expect(playheadX(editor)).toBeCloseTo(48, 6);
    });
  });

  describe("held in the middle", () => {
    it("keeps the playhead in the middle while playing, also backwards", async () => {
      const { editor } = await zoomed();
      editor.setFollowMode("center");
      editor.play(1);
      for (const time of [0, 400, 1300, 2500]) {
        editor.tick(time);
        expect(playheadX(editor)).toBeCloseTo(WIDTH / 2, 6);
      }
      editor.play(-2);
      editor.tick(3000);
      editor.tick(5000);
      expect(editor.frame).toBe(0);
      // 0 is in the middle too, with the room before it on the left.
      expect(playheadX(editor)).toBeCloseTo(WIDTH / 2, 6);
      expect(editor.scrollX).toBeLessThan(0);
    });

    it("glides to a far jump, and goes right to a near one", async () => {
      const { editor, clock } = await zoomed();
      editor.setFollowMode("center");
      clock.pass(300);
      editor.seek(200);
      expect(playheadX(editor)).not.toBeCloseTo(WIDTH / 2, 1);
      clock.pass(100);
      expect(Math.abs(playheadX(editor) - WIDTH / 2)).toBeGreaterThan(1);
      clock.pass(150);
      expect(playheadX(editor)).toBeCloseTo(WIDTH / 2, 6);
      editor.stepFrames(1);
      expect(playheadX(editor)).toBeCloseTo(WIDTH / 2, 6);
    });

    it("moves the playhead when people scroll across, and pauses playing first", async () => {
      const { editor, clock } = await zoomed();
      editor.setFollowMode("center");
      clock.pass(300);
      editor.seek(30);
      clock.pass(300);
      const before = editor.scrollX;
      // 380 pixels a second: 38 pixels are three frames.
      editor.setScroll(before + 38, 0);
      expect(editor.frame).toBe(33);
      expect(playheadX(editor)).toBeCloseTo(WIDTH / 2, 6);
      clock.pass(16);
      editor.play(1);
      editor.tick(0);
      clock.pass(16);
      editor.setScroll(editor.scrollX - 38, 0);
      expect(editor.getSnapshot().playing).toBe(false);
      expect(editor.frame).toBe(30);
    });

    it("lets what was left of a movement from before playing pass by", async () => {
      const { editor, clock } = await zoomed();
      editor.setFollowMode("center");
      clock.pass(300);
      const since = clock.now();
      clock.pass(100);
      editor.play(1);
      editor.tick(0);
      editor.setScroll(editor.scrollX + 100, 0, since);
      expect(editor.getSnapshot().playing).toBe(true);
    });

    it("never moves the playhead when the editor scrolls by itself", async () => {
      const { editor, clock, addClip, at } = await zoomed();
      addClip("a", 1, 2);
      editor.setFollowMode("center");
      clock.pass(300);
      editor.seek(45);
      clock.pass(300);
      const steps: [string, () => void][] = [
        ["zoomIn", () => editor.zoomIn()],
        ["zoomAround", () => editor.zoomAround(100, 0.7)],
        ["zoomToFit", () => editor.zoomToFit()],
        ["zoomToFit back", () => editor.zoomToFit()],
        ["narrower", () => editor.setViewport(WIDTH - 200, HEIGHT)],
        ["wider", () => editor.setViewport(WIDTH, HEIGHT)],
        ["rowsTaller", () => editor.rowsTaller()],
        ["down", () => editor.setScroll(editor.scrollX, 30)],
      ];
      for (const [name, step] of steps) {
        step();
        expect(editor.frame, name).toBe(45);
      }
      // A new clip goes at the playhead, which stays at its start.
      editor.addColorClip();
      expect(editor.frame).toBe(45);
      // Dragging a clip into the edge scrolls only the view, and nothing else while it lasts.
      const press = at(1.5);
      editor.press(press);
      editor.drag({ ...press, x: WIDTH - 5 });
      for (let step = 0; step < 10; step += 1) editor.scrollDuringDrag(press, 50, 0);
      expect(editor.frame).toBe(45);
      clock.pass(300);
      expect(editor.frame).toBe(45);
    });

    it("leaves the view where a drag took it, with the playhead in its middle", async () => {
      const { editor, clock, addClip, at } = await zoomed();
      addClip("a", 1, 2);
      editor.setFollowMode("center");
      clock.pass(300);
      const press = at(2);
      editor.press(press);
      for (let step = 0; step < 10; step += 1) editor.scrollDuringDrag(press, 50, 0);
      const scrolled = editor.scrollX;
      editor.release(press);
      expect(Math.abs(playheadX(editor) - WIDTH / 2)).toBeLessThan(380 / 30);
      clock.pass(300);
      expect(playheadX(editor)).toBeCloseTo(WIDTH / 2, 6);
      expect(Math.abs(editor.scrollX - scrolled)).toBeLessThan(380 / 30);
    });

    it("glides back after a click on the ruler", async () => {
      const { editor, clock, onRuler } = await zoomed();
      editor.setFollowMode("center");
      clock.pass(300);
      editor.seek(60);
      clock.pass(300);
      const ruler = onRuler(editor.timeAt(800));
      editor.press(ruler);
      editor.release(ruler);
      expect(playheadX(editor)).toBeCloseTo(800, -1);
      clock.pass(300);
      expect(playheadX(editor)).toBeCloseTo(WIDTH / 2, 6);
    });

    it("zooms around the playhead, wherever the mouse is", async () => {
      const { editor, clock } = await zoomed();
      editor.setFollowMode("center");
      editor.seek(100);
      clock.pass(300);
      editor.zoomAround(900, 2);
      expect(playheadX(editor)).toBeCloseTo(WIDTH / 2, 6);
      editor.zoomAround(50, 0.25);
      expect(playheadX(editor)).toBeCloseTo(WIDTH / 2, 6);
    });

    it("shows all of the timeline with the playhead at either end", async () => {
      const { editor, clock } = await zoomed();
      editor.setFollowMode("center");
      clock.pass(300);
      editor.seekToStart();
      editor.zoomToFit();
      expect(playheadX(editor)).toBeCloseTo(WIDTH / 2, 6);
      expect(editor.xAt(10)).toBeLessThanOrEqual(WIDTH);
      editor.seekToEnd();
      clock.pass(300);
      expect(playheadX(editor)).toBeCloseTo(WIDTH / 2, 6);
      expect(editor.xAt(0)).toBeGreaterThanOrEqual(0);
    });

    it("goes before 0 and past the end, and no further", async () => {
      const { editor, clock } = await zoomed();
      editor.setFollowMode("center");
      clock.pass(300);
      expect(editor.scrollRange).toEqual({ min: -WIDTH / 2, max: 3800 - WIDTH / 2 });
      editor.setScroll(-1e9, 0);
      expect(editor.frame).toBe(0);
      expect(editor.scrollX).toBe(-WIDTH / 2);
      editor.setScroll(1e9, 0);
      expect(editor.frame).toBe(300);
      expect(editor.scrollX).toBeCloseTo(3800 - WIDTH / 2, 6);
    });

    it("comes back in the middle of what was remembered", async () => {
      const memory = memoryWindow();
      const { editor, session, store, clock } = await setup(memory);
      const id = store.getState().manifest.id;
      editor.setFollowMode("center");
      clock.pass(300);
      editor.flush();
      expect(editor.scrollX).toBeLessThan(0);
      await session.close();
      await session.open(id);
      expect(editor.scrollX).toBeLessThan(0);
      expect(playheadX(editor)).toBeCloseTo(WIDTH / 2, 6);
    });
  });
});

describe("what a drag holds, which AI waits for", () => {
  const held = (editor: TimelineEditor) =>
    editor.heldObjects.map(({ kind, id }) => `${kind} ${id}`);

  it("is the clips it moves, from the first move until people let go or press Escape", async () => {
    const { editor, addClip, at } = await setup();
    addClip("a", 1, 2);
    addClip("b", 5, 2);
    editor.press(at(2));
    expect(held(editor)).toEqual([]);
    editor.drag(at(2.5));
    editor.drag(at(3));
    expect(held(editor)).toEqual(["clip a"]);
    expect(editor.heldObjects[0]).toMatchObject({ timeline: "main" });
    editor.release(at(3));
    expect(held(editor)).toEqual([]);
    editor.press(at(6));
    editor.drag(at(6.5));
    editor.drag(at(7));
    expect(held(editor)).toEqual(["clip b"]);
    editor.cancelDrag();
    expect(held(editor)).toEqual([]);
  });

  it("is nothing while a box is drawn or the playhead moves", async () => {
    const { editor, addClip, at } = await setup();
    addClip("a", 1, 2);
    editor.press(at(4));
    editor.drag(at(3));
    editor.drag(at(2));
    expect(editor.preview?.marquee).toBeDefined();
    expect(held(editor)).toEqual([]);
    editor.release(at(2));
    editor.press({ ...at(2), y: RULER_HEIGHT / 2 });
    editor.drag({ ...at(3), y: RULER_HEIGHT / 2 });
    expect(held(editor)).toEqual([]);
    editor.release({ ...at(3), y: RULER_HEIGHT / 2 });
  });
});

describe("where AI is", () => {
  const mark = (id: string, extra = {}) => ({
    ref: { kind: "clip" as const, id, timeline: "main" },
    worker: "a",
    label: "AI",
    doing: "changing" as const,
    ...extra,
  });
  const place = (worker: string, ...clips: string[]) => ({
    worker,
    label: worker,
    timeline: "main",
    clips: new Set(clips),
  });

  it("leads to what AI changes out of sight, and only moves the view when people ask", async () => {
    const { editor, addClip } = await setup();
    addClip("near", 1, 2);
    addClip("late", 80, 2);
    addClip("later", 120, 2);
    editor.zoomAround(0, 10);
    const { scrollX, frame } = editor;
    editor.setAi(new Map(), [place("a", "near", "late"), place("b", "later", "late")]);
    // One of them has something in sight; of the other, the nearest.
    expect(editor.aiAway).toMatchObject([
      { worker: "b", clip: "late", seconds: 80, side: "right" },
    ]);
    expect([editor.scrollX, editor.frame]).toEqual([scrollX, frame]);
    editor.goToAi("late");
    expect(editor.frame).toBe(80 * 30);
    expect(editor.aiAway).toEqual([]);
    editor.setAi(new Map(), [place("a", "near")]);
    expect(editor.aiAway).toMatchObject([{ clip: "near", side: "left" }]);
    editor.setAi(new Map(), [{ ...place("a", "near"), timeline: "other" }]);
    expect(editor.aiAway).toEqual([]);
  });

  it("knows what AI does with the clip under the pointer", async () => {
    const { editor, addClip, at } = await setup();
    addClip("one", 1, 2);
    addClip("two", 5, 2);
    editor.setAi(new Map([["one", mark("one")]]), []);
    expect(editor.aiAt(at(2))?.label).toBe("AI");
    expect(editor.aiAt(at(6))).toBeUndefined();
    editor.setAi(new Map(), []);
    expect(editor.aiAt(at(2))).toBeUndefined();
  });

  it("lights up what was written once, and goes dark by itself", async () => {
    const { editor, addClip } = await setup();
    addClip("one", 1, 2);
    const canvas = vi.fn();
    const view = vi.fn();
    editor.subscribeLight(canvas);
    editor.subscribeView(view);
    editor.flashAi(new Set(["one"]));
    expect(editor.aiFlashOf("one")).toBe(1);
    vi.advanceTimersByTime(FLASH_MS / 2);
    expect(editor.aiFlashOf("one")).toBeLessThan(0.7);
    vi.advanceTimersByTime(FLASH_MS);
    expect(editor.aiFlashOf("one")).toBe(0);
    // Only the canvas draws for it: the list of clips and the panels have nothing new.
    expect(canvas.mock.calls.length).toBeGreaterThan(5);
    expect(view).not.toHaveBeenCalled();
  });
});
