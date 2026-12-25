import {
  describeClip,
  layoutStyleIn,
  layoutText,
  orderedTracks,
  sceneSourceOf,
  type ClipDescription,
  type ClipState,
  type ClipPropertyEdit,
  type Registration,
  type CommandFailure,
  objectKey,
} from "@animaquill/core";
import { BUILT_IN_PROPERTIES, type Animation, type PropertySpec } from "@animaquill/schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TrialSession } from "../properties/trial.ts";
import { PropertyWriter } from "../properties/writer.ts";
import type { QualitySnapshot } from "../preview/quality.ts";
import type { PreviewSnapshot } from "../preview/status.ts";
import { TimelineEditor } from "../timeline/editor.ts";
import {
  MemoryLibrary,
  MemoryTrials,
  memoryAddress,
  memoryWindow,
} from "../workbench/memory-library.ts";
import { ProjectSession } from "../workbench/session.ts";
import { OverlayEditor, ROTATE_REACH, type Grip } from "./editor.ts";
import type { OverlayPointer } from "./gestures.ts";
import { fixLength } from "../timeline/length-support.ts";
import { SceneHandles } from "./scene-handles.ts";
import type { AiMark, AiPresenceSnapshot } from "../workbench/ai-presence.ts";
import { ElementBoxes } from "./element-boxes.ts";
import { clickedClip, elementOf, framedBy } from "./pick.ts";

interface Size {
  readonly width: number;
  readonly height: number;
}

const HD = { width: 1920, height: 1080 };

async function setup({
  trying = false,
  viewport = { width: 960, height: 540 } as Size,
  shown = HD as Size,
  /** Stands in for what describes clips, for what it would get wrong. */
  describing = undefined as ((clip: ClipState) => ClipDescription | undefined) | undefined,
  /** The box of every text. */
  textSize = undefined as Size | undefined,
  /** Answers of scenes count right away: the page looks at them before its next frame. */
  schedule = (run: () => void): (() => void) => (run(), () => {}),
} = {}) {
  const session = new ProjectSession(new MemoryLibrary(), memoryAddress(), {
    createFailed: vi.fn(),
    notFound: vi.fn(),
    openFailed: vi.fn(),
    tooNew: vi.fn(),
    damaged: vi.fn(),
    saveFailed: vi.fn(),
    saveRecovered: vi.fn(),
  });
  await session.create("手柄");
  const store = session.store;
  if (!store) throw new Error("no project");
  fixLength(store);
  const settings = {
    load: async (key: string) => (key === "trial" ? { version: 1, enabled: trying } : undefined),
    save: async () => {},
    listen: () => () => {},
  };
  const commandFailed = vi.fn<(failure: CommandFailure) => void>();
  const timeline = new TimelineEditor(session, memoryWindow(), settings, { commandFailed });
  await timeline.load();
  timeline.setViewport(1000, 400);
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
  const writer = new PropertyWriter(session, timeline, trials, {
    commandFailed,
    comparing: vi.fn(),
  });
  let quality: QualitySnapshot = { choice: "full", scale: 1, size: { shown, full: HD } };
  const qualityListeners = new Set<() => void>();
  const sizes = {
    getSnapshot: () => quality,
    subscribe: (listener: () => void) => {
      qualityListeners.add(listener);
      return () => qualityListeners.delete(listener);
    },
  };
  const setShown = (size: Size) => {
    quality = { ...quality, size: { shown: size, full: HD } };
    for (const listener of qualityListeners) listener();
  };
  const handles = new SceneHandles({ schedule });
  let registration: Registration | undefined;
  let registered = 0;
  const registrationListeners = new Set<() => void>();
  const gone = vi.fn();
  const registrations = {
    registrationOf: () => registration && { registration, exact: true },
    subscribe: (listener: () => void) => {
      registrationListeners.add(listener);
      return () => registrationListeners.delete(listener);
    },
    getVersion: () => registered,
  };
  let scenes: PreviewSnapshot["scenes"] = new Map();
  const previewListeners = new Set<() => void>();
  const preview = {
    getSnapshot: () => ({ scenes }),
    subscribe: (listener: () => void) => {
      previewListeners.add(listener);
      return () => previewListeners.delete(listener);
    },
  };
  /** How the scene of a clip is doing. */
  const setScene = (clip: string, state: "opening" | "retrying" | "ready" | "stopped" | "off") => {
    scenes = new Map([[clip, { state }]]);
    for (const listener of previewListeners) listener();
  };
  /** The same until it changes, as the real one: what is worked out from it is kept as long. */
  let presence = { marks: new Map(), quiet: false } as unknown as AiPresenceSnapshot;
  const aiListeners = new Set<() => void>();
  const ai = {
    getSnapshot: () => presence,
    subscribe: (listener: () => void) => {
      aiListeners.add(listener);
      return () => aiListeners.delete(listener);
    },
  };
  /** Where AI is: what it does with each clip, and at which elements. */
  const setAi = (clips: Record<string, Partial<AiMark>>, quiet = false) => {
    const marks = Object.entries(clips).map(([id, mark]): [string, AiMark] => {
      const ref = { kind: "clip" as const, id, timeline: "main" };
      return [objectKey(ref), { ref, worker: "a", label: "AI", ...mark }];
    });
    presence = { ...presence, marks: new Map(marks), quiet };
    for (const listener of aiListeners) listener();
  };
  const typed = new Map();
  const typing = {
    getSnapshot: () => undefined,
    getTyped: () => typed,
    subscribe: () => () => {},
    start: vi.fn(() => true),
  };
  const elements = new ElementBoxes();
  const aiMarks = () =>
    overlay.getSnapshot().scene.marks.flatMap((mark) => (mark.kind === "ai" ? [mark] : []));
  const show = vi.fn();
  const overlay = new OverlayEditor({
    show,
    session,
    timeline,
    properties: writer,
    trials,
    quality: sizes,
    handles,
    preview,
    ai,
    elements,
    registrations,
    nameOf: ({ name, id }) => name ?? id,
    describe: describing ?? ((clip) => describeClip(store.getState(), clip, registrations)),
    typing,
    textSizes: {
      sizeOf: ({ source }) => (source.kind === "text" ? textSize : undefined),
      // Every character is as wide as it is high.
      layoutOf: ({ source, channels }) =>
        source.kind === "text" && textSize
          ? layoutText(source, layoutStyleIn(channels), {
              measure: (text, { size }) => [...text].length * size,
            })
          : undefined,
      subscribe: () => () => {},
      getVersion: () => 0,
    },
    messages: { gone },
  });
  overlay.setViewport(viewport.width, viewport.height);

  const main = () => {
    const found = store.getState().timelines["main"];
    if (!found) throw new Error("no timeline");
    return found;
  };
  const video = orderedTracks(main()).find(({ kind }) => kind === "video")?.id as string;
  const run = (type: string, params: object) => {
    const result = store.execute({ type, params });
    if (!result.ok) throw new Error(`${result.error.code}: ${JSON.stringify(result.error.params)}`);
    return result;
  };
  const addClip = (
    id: string,
    extra: object = {},
    source: object = { kind: "color", color: "#112233" },
  ) => {
    const clip = { id, start: "0", duration: "4", source, ...extra };
    run("clip.add", { timeline: "main", track: video, ...clip });
    timeline.selectOnly(id);
  };
  const edit = (...edits: ClipPropertyEdit[]) => run("property.edit", { timeline: "main", edits });
  const set = (clip: string, values: Readonly<Record<string, number>>) =>
    edit(
      ...Object.entries(values).map(([path, value]): ClipPropertyEdit => ({
        owner: { clip },
        path,
        op: "set",
        value,
      })),
    );
  const property = (clip: string, path: string) => main().clips[clip]?.properties?.[path];
  const grips = () => overlay.getSnapshot().scene.grips;
  const grip = (id: string): Grip => {
    const found = grips().find((one) => one.id === id);
    if (!found)
      throw new Error(
        `no ${id} in ${grips()
          .map((one) => one.id)
          .join(", ")}`,
      );
    return found;
  };
  const pointer = (x: number, y: number, extra: Partial<OverlayPointer> = {}): OverlayPointer => ({
    x,
    y,
    shift: false,
    alt: false,
    ...extra,
  });
  const drag = (from: OverlayPointer, ...to: OverlayPointer[]) => {
    overlay.press(from);
    for (const place of to) overlay.drag(place);
    overlay.release(to.at(-1) ?? from);
  };
  /** People are in the row of the anchor, so that the pointer can take it, until they leave. */
  const inAnchorRow = () => {
    const [clip] = timeline.getSnapshot().selection;
    if (clip === undefined) throw new Error("nothing selected");
    const spec = BUILT_IN_PROPERTIES["transform.anchorX"] as PropertySpec;
    const row = [{ clip, spec }];
    writer.enter(row);
    return () => writer.leave(row);
  };
  const setRegistration = (next: Registration | undefined) => {
    registration = next;
    registered += 1;
    for (const listener of registrationListeners) listener();
  };
  return {
    session,
    store,
    timeline,
    trials,
    writer,
    overlay,
    handles,
    show,
    gone,
    main,
    video,
    run,
    addClip,
    edit,
    set,
    property,
    grips,
    grip,
    pointer,
    drag,
    inAnchorRow,
    setShown,
    setRegistration,
    setScene,
    setAi,
    elements,
    aiMarks,
    typing,
  };
}

const expectAt = (found: { readonly x: number; readonly y: number }, x: number, y: number) => {
  expect(found.x).toBeCloseTo(x, 6);
  expect(found.y).toBeCloseTo(y, 6);
};

describe("where the handles are", () => {
  it("are where the compositor draws the clip, whatever the quality", async () => {
    const { addClip, grip, setShown } = await setup();
    addClip("c");
    expectAt(grip("c scale nw").at, 0, 0);
    expectAt(grip("c scale se").at, 960, 540);
    expectAt(grip("c anchor").at, 480, 270);
    for (const shown of [
      { width: 960, height: 540 },
      { width: 480, height: 270 },
    ]) {
      setShown(shown);
      expectAt(grip("c scale nw").at, 0, 0);
      expectAt(grip("c scale e").at, 960, 270);
      expectAt(grip("c anchor").at, 480, 270);
    }
  });

  it("keep to the middle of a frame that has more room than the full resolution", async () => {
    const { addClip, grip } = await setup({ viewport: { width: 2400, height: 1400 } });
    addClip("c");
    expectAt(grip("c scale nw").at, 240, 160);
    expectAt(grip("c scale se").at, 2160, 1240);
  });

  it("keep to a frame of another shape than the picture", async () => {
    const { addClip, grip } = await setup({ viewport: { width: 800, height: 900 } });
    addClip("c");
    expectAt(grip("c scale nw").at, 0, 225);
    expectAt(grip("c scale se").at, 800, 675);
  });

  it("turn, scale and move with the clip, around its anchor", async () => {
    const { addClip, set, grip } = await setup();
    addClip("c");
    set("c", { "transform.rotation": 90, "transform.scale": 0.5, "transform.x": 100 });
    // The top left corner: half as far from the anchor, turned clockwise, and moved.
    expectAt(grip("c scale nw").at, 665, 30);
    expectAt(grip("c anchor").at, 530, 270);
    set("c", { "transform.anchorX": 0, "transform.anchorY": 0 });
    expectAt(grip("c scale nw").at, 530, 270);
    expectAt(grip("c anchor").at, 530, 270);
  });

  it("put the rotate handle above the box, or inside it where there is no room", async () => {
    const { addClip, set, grip } = await setup();
    addClip("c");
    expectAt(grip("c rotate").at, 480, ROTATE_REACH);
    set("c", { "transform.scale": 0.5 });
    expectAt(grip("c rotate").at, 480, 135 - ROTATE_REACH);
  });

  it("are not there while it plays, outside the clip, or with more than one clip selected", async () => {
    const { addClip, overlay, timeline, grips } = await setup();
    addClip("c");
    expect(grips().length).toBeGreaterThan(0);
    timeline.togglePlayback();
    expect(overlay.getSnapshot().scene.grips).toEqual([]);
    timeline.pause();
    timeline.seek(Math.round(5 * (timeline.model?.rate.fps ?? 30)));
    expect(grips()).toEqual([]);
    timeline.seek(0);
    addClip("later", { start: "5" });
    timeline.selectAll();
    expect(grips()).toEqual([]);
  });

  it("only show the box of a locked clip, and change nothing", async () => {
    const { addClip, run, video, overlay, grips, drag, pointer, property } = await setup();
    addClip("c");
    run("track.update", { timeline: "main", track: video, changes: { locked: true } });
    expect(grips()).toEqual([]);
    expect(overlay.getSnapshot().scene.marks).toContainEqual(
      expect.objectContaining({ kind: "outline", style: "stays" }),
    );
    drag(pointer(700, 400), pointer(800, 450));
    expect(property("c", "transform.x")).toBeUndefined();
  });
});

describe("the safe area", () => {
  it("is a frame inside the picture where the master has one, also with nothing selected", async () => {
    const { store, run, overlay } = await setup();
    const safe = () => overlay.getSnapshot().scene.marks.find(({ kind }) => kind === "safe");
    expect(safe()).toBeUndefined();
    const [master] = store.getState().manifest.formats;
    run("project.setFormats", {
      formats: [{ ...master, safeArea: { top: 0.1, right: 0.05, bottom: 0.2, left: 0 } }],
    });
    // The picture is 960 × 540 in a viewport of that size.
    expect(safe()).toEqual({
      kind: "safe",
      corners: [
        { x: 0, y: 54 },
        { x: 912, y: 54 },
        { x: 912, y: 432 },
        { x: 0, y: 432 },
      ],
    });
    run("project.setFormats", { formats: [master] });
    expect(safe()).toBeUndefined();
  });
});

describe("a text", () => {
  /** At the bottom of the picture: 6% of its height from there, half as large on the screen. */
  const BOTTOM = 507.6;

  async function caption() {
    const context = await setup({ textSize: { width: 400, height: 100 } });
    const source = { kind: "text", text: "字幕" };
    context.addClip("t", { properties: { "text.place": "bottom" } }, source);
    return context;
  }

  it("has its handles around its box, where its place puts it", async () => {
    const { grip, grips } = await caption();
    expectAt(grip("t scale sw").at, 380, BOTTOM);
    expectAt(grip("t scale nw").at, 380, BOTTOM - 50);
    expectAt(grip("t anchor").at, 480, BOTTOM);
    // The box is as high as its lines, so nothing above and below could change that.
    const roles = grips().map(({ role, detail }) => `${role} ${detail}`);
    expect(roles).toEqual([
      "scale nw",
      "scale ne",
      "width e",
      "scale se",
      "scale sw",
      "width w",
      "rotate rotate",
      "anchor anchor",
    ]);
  });

  it("says where its lines are in a wider box, unless there is a background behind them", async () => {
    const { set, edit, overlay } = await caption();
    set("t", { "transform.width": 400 });
    const [body] = overlay.getSnapshot().scene.bodies;
    // Two characters in the middle of a box of 400, all of it half as large here.
    expect(body?.corners.map(({ x }) => Math.round(x))).toEqual([380, 580, 580, 380]);
    expect(body?.lines?.map((line) => line.map(({ x }) => Math.round(x)))).toEqual([
      [444, 516, 516, 444],
    ]);
    edit({ owner: { clip: "t" }, path: "text.background.color", op: "set", value: "#000000" });
    expect(overlay.getSnapshot().scene.bodies[0]?.lines).toBeUndefined();
  });

  it("gets a width from its sides, and the other side stays where it is", async () => {
    const { drag, pointer, property, grip, store } = await caption();
    const { x, y } = grip("t width e").at;
    drag(pointer(x, y), pointer(x - 50, y));
    expect(property("t", "transform.width")).toBe(300);
    // The anchor is in the middle of the bottom, which goes half as far.
    expect(property("t", "transform.x")).toBe(-50);
    expect(property("t", "transform.height")).toBeUndefined();
    expect(property("t", "transform.scale")).toBeUndefined();
    store.undo();
    expect(property("t", "transform.width")).toBeUndefined();
    // Not narrower than one of its characters.
    drag(pointer(x, y), pointer(x - 400, y));
    expect(property("t", "transform.width")).toBe(72);
  });

  it("goes by its words again after a double click on a handle that gave it a width", async () => {
    const { overlay, pointer, property, grip, typing, set } = await caption();
    set("t", { "transform.width": 200 });
    const again = grip("t width w").at;
    overlay.doubleClick(pointer(again.x, again.y));
    expect(property("t", "transform.width")).toBeUndefined();
    expect(typing.start).not.toHaveBeenCalled();
  });

  it("is typed into after a double click, at the character there", async () => {
    // Two characters of 72 as the layout here has them, half as large on the screen.
    const context = await setup({ textSize: { width: 144, height: 97.2 } });
    const { overlay, pointer, typing, addClip } = context;
    addClip("t", { properties: { "text.place": "center" } }, { kind: "text", text: "字幕" });
    overlay.doubleClick(pointer(480 - 30, 270));
    expect(typing.start).toHaveBeenLastCalledWith("t", { at: { second: false, at: 0 } });
    overlay.doubleClick(pointer(480 + 4, 270));
    expect(typing.start).toHaveBeenLastCalledWith("t", { at: { second: false, at: 1 } });
    // Nothing for a click beside it, or on what is no text.
    typing.start.mockClear();
    overlay.doubleClick(pointer(100, 100));
    addClip("c", { start: "4" });
    context.timeline.seek(130);
    overlay.doubleClick(pointer(480, 270));
    expect(typing.start).not.toHaveBeenCalled();
  });

  it("moves from its place, and grows away from there", async () => {
    const { drag, pointer, property, grip } = await caption();
    drag(pointer(480, BOTTOM - 25), pointer(530, BOTTOM - 45));
    expect(property("t", "transform.x")).toBe(100);
    expect(property("t", "transform.y")).toBe(-40);
    const { x, y } = grip("t scale nw").at;
    drag(pointer(x, y), pointer(x - 100, y - 50));
    expect(property("t", "transform.scale")).toBeCloseTo(2);
    expectAt(grip("t scale sw").at, 330, BOTTOM - 20);
  });

  it("stays where it is while its anchor goes somewhere else", async () => {
    const { inAnchorRow, drag, pointer, property, grip } = await caption();
    inAnchorRow();
    drag(pointer(480, BOTTOM), pointer(480, BOTTOM - 50));
    expect(property("t", "transform.anchorY")).toBe(0);
    expect(property("t", "transform.y")).toBeCloseTo(-100);
    expectAt(grip("t scale se").at, 580, BOTTOM);
    expectAt(grip("t scale nw").at, 380, BOTTOM - 50);
  });

  it("has its keys on the path it takes", async () => {
    const { set, edit, grip } = await caption();
    set("t", { "transform.y": -100 });
    edit(
      { owner: { clip: "t" }, path: "transform.x", op: "setKey", time: "0", value: 0 },
      { owner: { clip: "t" }, path: "transform.x", op: "setKey", time: "2", value: 200 },
    );
    expectAt(grip("t key 0").at, 480, BOTTOM - 50);
    expectAt(grip("t key 2").at, 580, BOTTOM - 50);
  });

  it("has no handles while nobody knows its size", async () => {
    const { addClip, grips } = await setup();
    addClip("t", {}, { kind: "text", text: "字幕" });
    expect(grips()).toEqual([]);
  });
});

describe("dragging", () => {
  it("the box moves the clip, and only shows that until letting go", async () => {
    const { addClip, overlay, writer, property, pointer, store } = await setup();
    addClip("c");
    overlay.press(pointer(700, 400));
    overlay.drag(pointer(730, 410));
    overlay.drag(pointer(750, 420));
    expect(property("c", "transform.x")).toBeUndefined();
    expect(writer.getPreviewed().get("c")?.get("transform.x")).toBe(100);
    overlay.release(pointer(750, 420));
    expect(property("c", "transform.x")).toBe(100);
    expect(property("c", "transform.y")).toBe(40);
    expect(writer.getPreviewed().size).toBe(0);
    store.undo();
    expect(property("c", "transform.x")).toBeUndefined();
    expect(property("c", "transform.y")).toBeUndefined();
  });

  it("with Shift keeps to the direction it went further in", async () => {
    const { addClip, drag, pointer, property } = await setup();
    addClip("c");
    drag(pointer(700, 400), pointer(750, 420, { shift: true }));
    expect(property("c", "transform.x")).toBe(100);
    expect(property("c", "transform.y")).toBe(0);
  });

  it("writes nothing for a click, or for a drag that ends where it started", async () => {
    const { addClip, drag, pointer, property, store } = await setup();
    addClip("c");
    drag(pointer(700, 400), pointer(702, 401));
    drag(pointer(700, 400), pointer(760, 400), pointer(700, 400));
    expect(property("c", "transform.x")).toBeUndefined();
    store.undo();
    expect(store.getState().timelines["main"]?.clips["c"]).toBeUndefined();
  });

  it("Escape takes it all back", async () => {
    const { addClip, overlay, writer, pointer, property } = await setup();
    addClip("c");
    overlay.press(pointer(700, 400));
    overlay.drag(pointer(760, 400));
    expect(writer.getPreviewed().size).toBe(1);
    overlay.cancel();
    expect(writer.getPreviewed().size).toBe(0);
    overlay.release(pointer(760, 400));
    expect(property("c", "transform.x")).toBeUndefined();
  });

  it("stops when the playhead moves away under it", async () => {
    const { addClip, overlay, writer, pointer, property, timeline } = await setup();
    addClip("c");
    overlay.press(pointer(700, 400));
    overlay.drag(pointer(760, 400));
    timeline.seek(10);
    expect(writer.getPreviewed().size).toBe(0);
    overlay.release(pointer(760, 400));
    expect(property("c", "transform.x")).toBeUndefined();
  });

  it("goes into what is being tried, as one step", async () => {
    const { addClip, drag, pointer, property, trials, writer } = await setup({ trying: true });
    addClip("c");
    drag(pointer(700, 400), pointer(720, 400), pointer(750, 400));
    expect(property("c", "transform.x")).toBeUndefined();
    expect(trials.getSnapshot().count).toBe(2);
    expect(writer.getPreviewed().get("c")?.get("transform.x")).toBe(100);
    trials.undo();
    expect(writer.getPreviewed().size).toBe(0);
  });

  it("a scale handle scales around the anchor", async () => {
    const { addClip, drag, pointer, property, grip } = await setup();
    addClip("c");
    drag(pointer(960, 270), pointer(720, 270));
    expect(property("c", "transform.scale")).toBe(0.5);
    // A corner goes by how far along its diagonal the pointer got, wherever it is beside it.
    const corner = grip("c scale se").at;
    expectAt(corner, 720, 405);
    drag(pointer(corner.x, corner.y), pointer(573, 385.5));
    expect(property("c", "transform.scale")).toBeCloseTo(0.25, 6);
  });

  it("the rotate handle turns around the anchor, and by steps with Shift", async () => {
    const { addClip, drag, pointer, property } = await setup();
    addClip("c");
    const reach = 270 - ROTATE_REACH;
    drag(
      pointer(480, ROTATE_REACH),
      pointer(480 + reach * Math.SQRT1_2, 270 - reach * Math.SQRT1_2),
      pointer(480 + reach, 270),
    );
    expect(property("c", "transform.rotation")).toBeCloseTo(90, 6);
  });

  it("goes round more than once", async () => {
    const { addClip, overlay, pointer, property } = await setup();
    addClip("c");
    const reach = 270 - ROTATE_REACH;
    overlay.press(pointer(480, ROTATE_REACH));
    for (let step = 1; step <= 12; step += 1) {
      const angle = -Math.PI / 2 + (step * Math.PI) / 3;
      overlay.drag(pointer(480 + reach * Math.cos(angle), 270 + reach * Math.sin(angle)));
    }
    overlay.release(pointer(480, ROTATE_REACH));
    expect(property("c", "transform.rotation")).toBeCloseTo(720, 6);
  });

  it("with Shift turns in steps of 15 degrees", async () => {
    const { addClip, drag, pointer, property } = await setup();
    addClip("c");
    const reach = 270 - ROTATE_REACH;
    const angle = -Math.PI / 2 + (50 * Math.PI) / 180;
    drag(
      pointer(480, ROTATE_REACH),
      pointer(480 + reach * Math.cos(angle), 270 + reach * Math.sin(angle), { shift: true }),
    );
    expect(property("c", "transform.rotation")).toBe(45);
  });
});

describe("a picture that stretches", () => {
  /** A 4:3 picture in a 1920 by 1080 picture, which is 960 by 540 on the overlay. */
  async function stretched(fit = "stretch", info: object | null = NATURAL) {
    const context = await setup();
    const hash = "sha256-47DEQpj8HBSa-_TImW-5JCeuQeRkm5NMpJWZG3hSuFU=";
    const asset = {
      kind: "image",
      path: "assets/p.png",
      hash,
      ...(info && { info }),
    };
    context.run("asset.add", { id: "p", asset });
    const source = { kind: "image", media: { asset: "p" } };
    context.addClip("c", { properties: { fit } }, source);
    return context;
  }
  const NATURAL = { width: 400, height: 300 };

  it("has handles on its sides that stretch it and corners that scale it", async () => {
    const { grips, grip } = await stretched();
    const ids = grips().map(({ id }) => id);
    for (const side of ["n", "e", "s", "w"]) {
      expect(ids).toContain(`c stretch ${side}`);
      expect(ids).not.toContain(`c scale ${side}`);
    }
    for (const corner of ["nw", "ne", "se", "sw"]) expect(ids).toContain(`c scale ${corner}`);
    // The whole picture, out of the shape of the media.
    expectAt(grip("c stretch e").at, 960, 270);
    expectAt(grip("c stretch n").at, 480, 0);
    expect(grip("c stretch e").cursor).toBe("ew-resize");
    expect(grip("c stretch n").cursor).toBe("ns-resize");
  });

  it("only scales while the size of its media is not known, which places it as contained", async () => {
    const { grips, run } = await stretched("stretch", null);
    const ids = () => grips().map(({ id }) => id);
    expect(ids().filter((id) => id.includes("stretch"))).toEqual([]);
    for (const side of ["nw", "n", "ne", "e", "se", "s", "sw", "w"]) {
      expect(ids()).toContain(`c scale ${side}`);
    }
    run("asset.update", { asset: "p", changes: { info: NATURAL } });
    expect(ids()).toContain("c stretch e");
    expect(ids()).not.toContain("c scale e");
  });

  it.each(["contain", "cover", "fixed"])("with %s only scales, as before", async (fit) => {
    const { grips } = await stretched(fit);
    const ids = grips().map(({ id }) => id);
    expect(ids.filter((id) => id.includes("stretch"))).toEqual([]);
    for (const side of ["nw", "n", "ne", "e", "se", "s", "sw", "w"]) {
      expect(ids).toContain(`c scale ${side}`);
    }
  });

  it("a side changes the width and keeps the side across where it is", async () => {
    const { drag, pointer, property, grip, store } = await stretched();
    // 100 pixels of the overlay are 200 units.
    drag(pointer(960, 270), pointer(900, 280), pointer(860, 290));
    // Neither was written: both are, as the box was, and from then on only the one dragged.
    expect(property("c", "transform.width")).toBe(1720);
    expect(property("c", "transform.height")).toBe(1080);
    expect(property("c", "transform.x")).toBe(-100);
    expect(property("c", "transform.y")).toBeUndefined();
    expect(property("c", "transform.scale")).toBeUndefined();
    expectAt(grip("c stretch w").at, 0, 270);
    expectAt(grip("c stretch e").at, 860, 270);
    // The top: the bottom stays, which takes the anchor in the middle along.
    drag(pointer(430, 0), pointer(430, 100));
    expect(property("c", "transform.height")).toBe(880);
    expect(property("c", "transform.width")).toBe(1720);
    expect(property("c", "transform.y")).toBe(100);
    expectAt(grip("c stretch s").at, 430, 540);
    store.undo();
    expect(property("c", "transform.height")).toBe(1080);
    expect(property("c", "transform.y")).toBeUndefined();
    store.undo();
    expect(property("c", "transform.width")).toBeUndefined();
    expect(property("c", "transform.height")).toBeUndefined();
    expect(property("c", "transform.x")).toBeUndefined();
  });

  it("the left side keeps the right one where it is", async () => {
    const { drag, pointer, property, grip } = await stretched();
    drag(pointer(0, 270), pointer(100, 270));
    expect(property("c", "transform.width")).toBe(1720);
    expect(property("c", "transform.x")).toBe(100);
    expectAt(grip("c stretch e").at, 960, 270);
  });

  it("with Alt goes around the middle, which leaves the position as it is", async () => {
    const { drag, pointer, property, grip } = await stretched();
    drag(pointer(960, 270), pointer(860, 270, { alt: true }));
    expect(property("c", "transform.width")).toBe(1520);
    expect(property("c", "transform.x")).toBeUndefined();
    expectAt(grip("c stretch w").at, 100, 270);
  });

  it("keeps the side across where it is, turned, scaled and with the anchor elsewhere", async () => {
    const { set, drag, pointer, grip, property } = await stretched();
    set("c", {
      "transform.width": 800,
      "transform.height": 600,
      "transform.rotation": 30,
      "transform.scale": 0.5,
      "transform.anchorX": 0.2,
      "transform.anchorY": 0.9,
    });
    const before = ["nw", "sw"].map((corner) => grip(`c scale ${corner}`).at);
    const side = grip("c stretch e").at;
    // Along the box, which is turned by 30 degrees.
    const along = { x: Math.cos(Math.PI / 6), y: Math.sin(Math.PI / 6) };
    drag(pointer(side.x, side.y), pointer(side.x + along.x * 50, side.y + along.y * 50));
    // 50 pixels are 100 units of the world, which are 200 of a box at half its size.
    expect(property("c", "transform.width")).toBeCloseTo(1000, 3);
    expect(property("c", "transform.height")).toBe(600);
    ["nw", "sw"].forEach((corner, index) => {
      const was = before[index] as { x: number; y: number };
      const now = grip(`c scale ${corner}`).at;
      expect(now.x).toBeCloseTo(was.x, 2);
      expect(now.y).toBeCloseTo(was.y, 2);
    });
  });

  it("a corner still scales, and keeps the shape it has", async () => {
    const { drag, pointer, property, grip } = await stretched();
    const corner = grip("c scale se").at;
    drag(pointer(corner.x, corner.y), pointer(720, 405));
    expect(property("c", "transform.scale")).toBeCloseTo(0.5, 6);
    expect(property("c", "transform.width")).toBeUndefined();
    expect(property("c", "transform.height")).toBeUndefined();
  });

  it("writes a key at the playhead where the size has keys", async () => {
    const { edit, drag, pointer, property, timeline } = await stretched();
    edit(
      { owner: { clip: "c" }, path: "transform.width", op: "setKey", time: "0", value: 1920 },
      { owner: { clip: "c" }, path: "transform.width", op: "setKey", time: "2", value: 1920 },
    );
    timeline.seek(Math.round(timeline.model?.rate.fps ?? 30));
    drag(pointer(960, 270), pointer(860, 270));
    const keys = (property("c", "transform.width") as Animation).keys;
    expect(keys.map(({ time, value }) => [time, value])).toEqual([
      ["0", 1920],
      ["1", 1720],
      ["2", 1920],
    ]);
    // Written already, with keys: the height is not.
    expect(property("c", "transform.height")).toBeUndefined();
  });

  it("writes nothing for a drag that ends where it started", async () => {
    const { drag, pointer, property, store } = await stretched();
    drag(pointer(960, 270), pointer(860, 270), pointer(960, 270));
    expect(property("c", "transform.width")).toBeUndefined();
    expect(property("c", "transform.height")).toBeUndefined();
    store.undo();
    expect(store.getState().timelines["main"]?.clips["c"]).toBeUndefined();
  });

  it("does not go past the side across", async () => {
    const { drag, pointer, property } = await stretched();
    drag(pointer(960, 270), pointer(-200, 270));
    expect(property("c", "transform.width")).toBe(1);
    expect(property("c", "transform.x")).toBeCloseTo(-959.5, 6);
  });
});

describe("the anchor", () => {
  it("moves without moving the picture: the position goes along", async () => {
    const { addClip, inAnchorRow, set, drag, pointer, property, grip } = await setup();
    addClip("c");
    inAnchorRow();
    set("c", { "transform.scale": 0.5, "transform.rotation": 30 });
    const corners = ["nw", "ne", "se", "sw"].map((side) => grip(`c scale ${side}`).at);
    drag(pointer(480, 270), pointer(530, 250, { alt: true }));
    expect(property("c", "transform.anchorX")).not.toBe(0.5);
    // As close as the six digits that get written of a share of the box.
    ["nw", "ne", "se", "sw"].forEach((side, index) => {
      const before = corners[index] as { x: number; y: number };
      const after = grip(`c scale ${side}`).at;
      expect(after.x).toBeCloseTo(before.x, 2);
      expect(after.y).toBeCloseTo(before.y, 2);
    });
    expectAt(grip("c anchor").at, 530, 250);
    expect(property("c", "transform.x")).toBeCloseTo(100, 6);
    expect(property("c", "transform.y")).toBeCloseTo(-40, 6);
  });

  it("lets go of the pointer again once people leave its row", async () => {
    const { addClip, inAnchorRow, drag, pointer, property, overlay, writer } = await setup();
    addClip("c");
    const leave = inAnchorRow();
    overlay.hover(pointer(480, 270));
    expect(overlay.getSnapshot().hovered).toBe("c anchor");
    leave();
    // Still the one that a key for keyframes is about.
    expect(writer.lastProperty?.spec.path).toBe("transform.anchorX");
    overlay.hover(pointer(480, 270));
    expect(overlay.getSnapshot().hovered).toBe("body c");
    drag(pointer(480, 270), pointer(530, 250));
    expect(property("c", "transform.x")).toBeCloseTo(100, 6);
    expect(property("c", "transform.anchorX")).toBeUndefined();
    // Pressing on the picture is what takes the keyboard out of the row.
    overlay.press(pointer(530, 250), true);
    overlay.drag(pointer(560, 250));
    overlay.release(pointer(560, 250));
    expect(property("c", "transform.anchorX")).not.toBe(0.5);
    expect(property("c", "transform.anchorX")).toBeDefined();
  });

  it("stops at corners, middles of sides and the middle, unless Alt says not to", async () => {
    const { addClip, inAnchorRow, set, drag, pointer, property } = await setup();
    addClip("c");
    inAnchorRow();
    set("c", { "transform.scale": 0.5 });
    drag(pointer(480, 270), pointer(243, 138));
    expect(property("c", "transform.anchorX")).toBe(0);
    expect(property("c", "transform.anchorY")).toBe(0);
    expect(property("c", "transform.x")).toBe(-480);
    expect(property("c", "transform.y")).toBe(-270);
    drag(pointer(240, 135), pointer(475, 266, { alt: true }));
    expect(property("c", "transform.anchorX")).not.toBe(0.5);
  });

  it("moves every key of a position without keys on the anchor, so the path goes along", async () => {
    const { addClip, inAnchorRow, edit, drag, pointer, property } = await setup();
    addClip("c");
    inAnchorRow();
    edit(
      { owner: { clip: "c" }, path: "transform.x", op: "setKey", time: "0", value: 0 },
      { owner: { clip: "c" }, path: "transform.x", op: "setKey", time: "2", value: 100 },
    );
    drag(pointer(480, 270), pointer(380, 270, { alt: true }));
    const keys = (property("c", "transform.x") as Animation).keys;
    expect(keys.map(({ time, value }) => [time, value])).toEqual([
      ["0", -200],
      ["2", -100],
    ]);
    expect(property("c", "transform.anchorX")).toBeCloseTo(0.5 - 200 / 1920, 6);
  });

  it("writes the anchor at the playhead where it has keys, and the position on every frame", async () => {
    const { addClip, inAnchorRow, edit, drag, pointer, property, timeline } = await setup();
    addClip("c");
    inAnchorRow();
    edit(
      { owner: { clip: "c" }, path: "transform.anchorX", op: "setKey", time: "0", value: 0.5 },
      { owner: { clip: "c" }, path: "transform.x", op: "setKey", time: "0", value: 0 },
      { owner: { clip: "c" }, path: "transform.x", op: "setKey", time: "2", value: 100 },
    );
    timeline.seek(30);
    // At 1 second x is 50, which is 25 pixels to the right.
    drag(pointer(505, 270), pointer(405, 270, { alt: true }));
    const anchor = (property("c", "transform.anchorX") as Animation).keys;
    expect(anchor.map(({ time }) => time)).toEqual(["0", "1"]);
    // The anchor changes from its key at 0 on, so the position does too, and stays changed after.
    const x = (property("c", "transform.x") as Animation).keys;
    expect(x.map(({ time, value }) => [time, value])).toEqual([
      ["0", 0],
      ["1", -150],
      ["2", -100],
    ]);
  });

  it("lets the pointer through to the picture, except with Alt", async () => {
    const { addClip, drag, overlay, pointer, property } = await setup();
    addClip("c");
    expect(overlay.hover(pointer(480, 270))).toBe("move");
    drag(pointer(480, 270), pointer(530, 250));
    expect(property("c", "transform.x")).toBe(100);
    expect(property("c", "transform.anchorX")).toBeUndefined();
    // Held to take the anchor, Alt does not keep it from stopping at a corner as well.
    expect(overlay.hover(pointer(530, 250, { alt: true }))).toBe("crosshair");
    drag(pointer(530, 250, { alt: true }), pointer(53, -17, { alt: true }));
    expect(property("c", "transform.anchorX")).toBe(0);
    expect(property("c", "transform.anchorY")).toBe(0);
  });
});

describe("the path of the position", () => {
  it("shows where keys take the anchor, and a key goes where it is dragged", async () => {
    const { addClip, edit, drag, pointer, property, grip, grips, overlay } = await setup();
    addClip("c");
    edit(
      { owner: { clip: "c" }, path: "transform.x", op: "setKey", time: "0", value: -400 },
      { owner: { clip: "c" }, path: "transform.x", op: "setKey", time: "2", value: 400 },
    );
    expect(overlay.getSnapshot().scene.marks).toContainEqual(
      expect.objectContaining({ kind: "path" }),
    );
    expect(grips().filter(({ role }) => role === "key")).toHaveLength(2);
    const last = grip("c key 2").at;
    expectAt(last, 680, 270);
    // Y has no keys. It gets them along the path, so that only this end of it moves.
    drag(pointer(last.x, last.y), pointer(last.x - 50, last.y + 30));
    const keysOf = (path: string) =>
      (property("c", path) as Animation).keys.map(({ time, value }) => [time, value]);
    expect(keysOf("transform.x")).toEqual([
      ["0", -400],
      ["2", 300],
    ]);
    expect(keysOf("transform.y")).toEqual([
      ["0", 0],
      ["2", 60],
    ]);
  });

  it("gets no keys in a direction that a drag does not go in", async () => {
    const { addClip, edit, drag, pointer, property, grip } = await setup();
    addClip("c");
    edit(
      { owner: { clip: "c" }, path: "transform.x", op: "setKey", time: "0", value: -400 },
      { owner: { clip: "c" }, path: "transform.x", op: "setKey", time: "2", value: 400 },
    );
    const last = grip("c key 2").at;
    drag(pointer(last.x, last.y), pointer(last.x - 50, last.y + 10, { shift: true }));
    expect(property("c", "transform.y")).toBeUndefined();
  });

  it("is not there without keys on the position", async () => {
    const { addClip, set, overlay } = await setup();
    addClip("c");
    set("c", { "transform.x": 10 });
    expect(overlay.getSnapshot().scene.marks.some(({ kind }) => kind === "path")).toBe(false);
  });
});

describe("selecting on the picture", () => {
  it("a click on a clip selects it, and one on nothing selects nothing", async () => {
    const { addClip, set, overlay, pointer, timeline } = await setup();
    addClip("c");
    set("c", { "transform.scale": 0.5 });
    overlay.press(pointer(10, 10));
    overlay.release(pointer(10, 10));
    expect(timeline.getSnapshot().selection.size).toBe(0);
    overlay.press(pointer(400, 250));
    overlay.release(pointer(400, 250));
    expect([...timeline.getSnapshot().selection]).toEqual(["c"]);
  });

  it("picks the clip in front, and drags it right away", async () => {
    const { addClip, run, set, main, drag, pointer, property, timeline } = await setup();
    addClip("back");
    run("track.add", { timeline: "main", kind: "video", id: "upper" });
    const clip = {
      id: "front",
      start: "0",
      duration: "4",
      source: { kind: "color", color: "#ffffff" },
    };
    run("clip.add", { timeline: "main", track: "upper", ...clip });
    expect(main().clips["front"]).toBeDefined();
    // One that covers the picture is selected first, see "a frame dragged over the picture".
    set("front", { "transform.scale": 0.9 });
    timeline.clearSelection();
    drag(pointer(700, 400), pointer(750, 400));
    expect([...timeline.getSnapshot().selection]).toEqual(["front"]);
    expect(property("front", "transform.x")).toBe(100);
    expect(property("back", "transform.x")).toBeUndefined();
  });

  it("a click goes to what is over the clip with handles, and a drag there moves that clip", async () => {
    const { addClip, run, set, drag, overlay, pointer, property, timeline } = await setup();
    addClip("back");
    run("track.add", { timeline: "main", kind: "video", id: "upper" });
    const source = { kind: "color", color: "#ffffff" };
    const front = { id: "front", start: "0", duration: "4", source };
    run("clip.add", { timeline: "main", track: "upper", ...front });
    set("front", { "transform.scale": 0.25 });
    const click = (x: number, y: number, keys = {}) => {
      overlay.press(pointer(x, y, keys));
      overlay.release(pointer(x, y, keys));
      return [...timeline.getSnapshot().selection];
    };
    // One that is only a part of the picture.
    set("back", { "transform.scale": 0.8 });
    timeline.selectOnly("back");
    drag(pointer(480, 270), pointer(480, 320));
    expect([...timeline.getSnapshot().selection]).toEqual(["back"]);
    expect(property("back", "transform.y")).toBe(100);
    expect(click(480, 270)).toEqual(["front"]);
    expect(click(200, 400)).toEqual(["back"]);
    expect(click(480, 270, { shift: true }).toSorted()).toEqual(["back", "front"]);
    // One that covers the whole picture may be clear there.
    set("front", { "transform.scale": 1 });
    timeline.selectOnly("back");
    expect(click(480, 270)).toEqual(["back"]);
  });

  it("a press goes to what is in front of the clip with handles where that covers the picture", async () => {
    const { addClip, run, set, drag, overlay, pointer, property, timeline } = await setup();
    addClip("back");
    run("track.add", { timeline: "main", kind: "video", id: "upper" });
    addClip("front", { track: "upper", name: "标题" });
    set("front", { "transform.scale": 0.25 });
    timeline.selectOnly("back");
    expect(overlay.hover(pointer(480, 270))).toBe("move");
    const { hovered, scene } = overlay.getSnapshot();
    expect(framedBy(scene, hovered)?.name).toBe("标题");
    drag(pointer(480, 270), pointer(480, 320));
    expect([...timeline.getSnapshot().selection]).toEqual(["front"]);
    expect(property("front", "transform.y")).toBe(100);
    expect(property("back", "transform.y")).toBeUndefined();
    // Beside it the one that covers the picture moves, and its handles go first everywhere.
    timeline.selectOnly("back");
    drag(pointer(200, 400), pointer(200, 450));
    expect(property("back", "transform.y")).toBe(100);
  });

  it("shows what a press takes hold of before it does, but not what covers the picture", async () => {
    const { addClip, run, set, overlay, pointer, timeline } = await setup();
    addClip("back");
    run("track.add", { timeline: "main", kind: "video", id: "upper" });
    addClip("front", { track: "upper", name: "标题" });
    set("front", { "transform.scale": 0.25 });
    const over = (x: number, y: number) => {
      const cursor = overlay.hover(pointer(x, y));
      const { hovered, scene } = overlay.getSnapshot();
      return [cursor, framedBy(scene, hovered)?.name];
    };
    timeline.clearSelection();
    expect(over(480, 270)).toEqual(["move", "标题"]);
    expect(over(200, 400)).toEqual(["default", undefined]);
    // What is selected shows already.
    timeline.selectOnly("front");
    expect(over(450, 260)).toEqual(["move", undefined]);
    // And a drag takes all of it along, also from where only what covers the picture is.
    timeline.selectAll();
    expect(over(480, 270)).toEqual(["move", undefined]);
    expect(over(200, 400)).toEqual(["move", undefined]);
    timeline.clearSelection();
    timeline.togglePlayback();
    expect(over(480, 270)).toEqual(["default", undefined]);
    timeline.pause();
    expect(over(480, 270)).toEqual(["move", "标题"]);
    run("track.update", { timeline: "main", track: "upper", changes: { locked: true } });
    expect(over(480, 270)).toEqual(["default", undefined]);
  });

  it("a click while it plays leaves the selection alone", async () => {
    const { addClip, overlay, pointer, timeline } = await setup();
    addClip("c");
    const click = () => {
      overlay.press(pointer(480, 100));
      overlay.release(pointer(480, 100));
    };
    timeline.togglePlayback();
    click();
    expect([...timeline.getSnapshot().selection]).toEqual(["c"]);
    timeline.pause();
    click();
    expect([...timeline.getSnapshot().selection]).toEqual(["c"]);
  });

  it("a double click types into a text in front of the selected clip that covers the picture", async () => {
    const context = await setup({ textSize: { width: 144, height: 97.2 } });
    const { addClip, run, overlay, pointer, timeline, typing } = context;
    addClip("back");
    run("track.add", { timeline: "main", kind: "video", id: "upper" });
    const center = { properties: { "text.place": "center" } };
    addClip("t", { track: "upper", ...center }, { kind: "text", text: "字幕" });
    timeline.selectOnly("back");
    for (let click = 0; click < 2; click += 1) {
      overlay.press(pointer(484, 270));
      overlay.release(pointer(484, 270));
    }
    overlay.doubleClick(pointer(484, 270));
    expect(typing.start).toHaveBeenCalledWith("t", { at: { second: false, at: 1 } });
  });

  it("a double click types into the selected text, also where something else is over it", async () => {
    const { addClip, run, set, overlay, pointer, timeline, typing } = await setup({
      textSize: { width: 144, height: 97.2 },
    });
    addClip("t", { properties: { "text.place": "center" } }, { kind: "text", text: "字幕" });
    run("track.add", { timeline: "main", kind: "video", id: "upper" });
    const source = { kind: "color", color: "#ffffff" };
    const front = { id: "front", start: "0", duration: "4", source };
    run("clip.add", { timeline: "main", track: "upper", ...front });
    set("front", { "transform.scale": 0.5 });
    const click = () => {
      overlay.press(pointer(484, 270));
      overlay.release(pointer(484, 270));
      return [...timeline.getSnapshot().selection];
    };
    const doubleClick = () => {
      const selected = [click(), click()];
      overlay.doubleClick(pointer(484, 270));
      return selected;
    };
    timeline.selectOnly("t");
    expect(doubleClick()).toEqual([["front"], ["front"]]);
    expect(typing.start).toHaveBeenLastCalledWith("t", { at: { second: false, at: 1 } });
    // With the one in front selected before it, a double click is on that one.
    typing.start.mockClear();
    doubleClick();
    expect(typing.start).not.toHaveBeenCalled();
  });

  it("the menu is of what a click selects there", async () => {
    const { addClip, run, set, overlay, pointer, timeline } = await setup();
    addClip("back");
    run("track.add", { timeline: "main", kind: "video", id: "upper" });
    const source = { kind: "color", color: "#ffffff" };
    const front = { id: "front", start: "0", duration: "4", source };
    run("clip.add", { timeline: "main", track: "upper", ...front });
    set("front", { "transform.scale": 0.25 });
    const at = (x: number, y: number) => {
      overlay.hover(pointer(x, y));
      const { hovered, scene } = overlay.getSnapshot();
      return clickedClip(scene, pointer(x, y), hovered);
    };
    timeline.selectOnly("back");
    expect(at(480, 270)).toBe("front");
    expect(at(200, 400)).toBe("back");
    // On a handle it is the clip that has it.
    expect(at(960, 540)).toBe("back");
    timeline.clearSelection();
    expect(at(480, 270)).toBe("front");
    expect(at(-50, -50)).toBeUndefined();
  });

  it("goes through a locked track to the clip below, also when the locked one is selected", async () => {
    const { addClip, run, drag, pointer, property, timeline } = await setup();
    addClip("back");
    run("track.add", { timeline: "main", kind: "video", id: "upper" });
    const source = { kind: "color", color: "#ffffff" };
    const front = { id: "front", start: "0", duration: "4", source };
    run("clip.add", { timeline: "main", track: "upper", ...front });
    run("track.update", { timeline: "main", track: "upper", changes: { locked: true } });
    timeline.selectOnly("front");
    drag(pointer(700, 400));
    expect([...timeline.getSnapshot().selection]).toEqual(["back"]);
    drag(pointer(700, 400), pointer(750, 400));
    expect(property("back", "transform.x")).toBe(100);
    expect(property("front", "transform.x")).toBeUndefined();
  });
});

describe("several selected on the picture", () => {
  /**
   * Two small clips on tracks of their own, both selected: "a" with its middle at 180, 270 on the
   * overlay, "b" at 780, 270. Each is 240 × 135 there, and a pixel there is two of the project.
   */
  async function withTwo(extra: { readonly a?: object; readonly b?: object } = {}) {
    const context = await setup();
    const { run, addClip, set, timeline, store, main, overlay } = context;
    addClip("a", extra.a);
    run("track.add", { timeline: "main", kind: "video", id: "upper" });
    addClip("b", { track: "upper", ...extra.b });
    set("a", { "transform.scale": 0.25, "transform.x": -600 });
    set("b", { "transform.scale": 0.25, "transform.x": 600 });
    timeline.selectAll();
    const selected = () => [...timeline.getSnapshot().selection].toSorted();
    const places = (...clips: string[]) =>
      clips.map((id) => {
        const { "transform.x": x, "transform.y": y } = main().clips[id]?.properties ?? {};
        return [x, y];
      });
    const outlines = () =>
      Object.fromEntries(
        overlay
          .getSnapshot()
          .scene.marks.flatMap((mark) =>
            mark.kind === "outline" ? [[mark.clip, mark.style]] : [],
          ),
      );
    /** How many steps people can take back until "a" and "b" are where they were at first. */
    const stepsBack = () => {
      let steps = 0;
      while (steps < 9 && (places("a")[0]?.[0] !== -600 || places("b")[0]?.[0] !== 600)) {
        store.undo();
        steps += 1;
      }
      return steps;
    };
    return { ...context, selected, places, outlines, stepsBack };
  }

  it("go together from wherever people take hold of one, as one step", async () => {
    const { overlay, pointer, drag, selected, places, stepsBack } = await withTwo();
    expect(overlay.hover(pointer(780, 270))).toBe("move");
    drag(pointer(780, 270), pointer(790, 280), pointer(800, 290));
    expect(places("a", "b")).toEqual([
      [-560, 40],
      [640, 40],
    ]);
    expect(selected()).toEqual(["a", "b"]);
    // From the other one as well.
    drag(pointer(200, 290), pointer(190, 290));
    expect(places("a", "b")).toEqual([
      [-580, 40],
      [620, 40],
    ]);
    expect(stepsBack()).toBe(2);
    expect(places("a", "b")).toEqual([
      [-600, undefined],
      [600, undefined],
    ]);
  });

  it("all show where they go, and Escape takes all of them back", async () => {
    const { overlay, pointer, places, store, writer } = await withTwo();
    const { revision } = store;
    overlay.press(pointer(780, 270));
    overlay.drag(pointer(830, 270));
    const shown = (clip: string) => writer.getPreviewed().get(clip)?.get("transform.x");
    expect([shown("a"), shown("b")]).toEqual([-500, 700]);
    overlay.cancel();
    overlay.release(pointer(830, 270));
    expect([shown("a"), shown("b")]).toEqual([undefined, undefined]);
    expect(places("a", "b").map(([x]) => x)).toEqual([-600, 600]);
    expect(store.revision).toBe(revision);
  });

  it("are one again after a click on one of them, without a step", async () => {
    const { pointer, drag, selected, store, grips } = await withTwo();
    const { revision } = store;
    expect(grips().every(({ clip }) => clip === undefined)).toBe(true);
    drag(pointer(180, 270));
    expect(selected()).toEqual(["a"]);
    expect(grips().map(({ clip }) => clip)).toContain("a");
    expect(store.revision).toBe(revision);
  });

  it("Shift takes another one in and goes on to drag them all, in one direction", async () => {
    const { pointer, drag, selected, places, timeline, overlay } = await withTwo();
    timeline.selectOnly("a");
    overlay.getSnapshot();
    drag(pointer(780, 270, { shift: true }), pointer(820, 275, { shift: true }));
    expect(selected()).toEqual(["a", "b"]);
    expect(places("a", "b")).toEqual([
      [-520, 0],
      [680, 0],
    ]);
  });

  it("Shift takes one out again as people let go, and what is linked to it", async () => {
    const { run, main, pointer, drag, overlay, timeline, selected, places } = await withTwo({
      b: { link: "pair" },
    });
    const track = orderedTracks(main()).find(({ kind }) => kind === "audio")?.id;
    const hash = "sha256-47DEQpj8HBSa-_TImW-5JCeuQeRkm5NMpJWZG3hSuFU=";
    const asset = { kind: "audio", path: "assets/s.mp3", hash, info: { duration: "9" } };
    run("asset.add", { id: "s", asset });
    const source = { kind: "audio", media: { asset: "s" } };
    const sound = { id: "sound", track, link: "pair", start: "0", duration: "4", source };
    run("clip.add", { timeline: "main", ...sound });
    const shift = { shift: true };
    timeline.selectAll();
    expect(selected()).toEqual(["a", "b", "sound"]);
    overlay.press(pointer(780, 270, shift));
    // Until then it may be a drag of all of them.
    expect(selected()).toEqual(["a", "b", "sound"]);
    overlay.release(pointer(780, 270, shift));
    expect(selected()).toEqual(["a"]);
    // One and its sound are one clip here: it has handles, and Shift lets go of that as well.
    drag(pointer(780, 270));
    expect(selected()).toEqual(["b", "sound"]);
    expect(overlay.getSnapshot().scene.target?.clip).toBe("b");
    drag(pointer(780, 270, shift));
    expect(selected()).toEqual([]);
    expect(places("a", "b").map(([x]) => x)).toEqual([-600, 600]);
  });

  it("stay selected where Shift finds nothing to add", async () => {
    const { pointer, drag, selected } = await withTwo();
    drag(pointer(480, 30, { shift: true }));
    expect(selected()).toEqual(["a", "b"]);
    drag(pointer(480, 30));
    expect(selected()).toEqual([]);
  });

  it("are added and taken out by a finger while the timeline says that it selects several", async () => {
    const { overlay, pointer, drag, timeline, selected, places } = await withTwo();
    overlay.setTouchInput(true);
    timeline.clearSelection();
    timeline.toggleMultiSelecting();
    drag(pointer(180, 270));
    expect(selected()).toEqual(["a"]);
    drag(pointer(780, 270));
    expect(selected()).toEqual(["a", "b"]);
    drag(pointer(480, 30));
    expect(selected()).toEqual(["a", "b"]);
    drag(pointer(180, 270), pointer(200, 270));
    expect(places("a", "b").map(([x]) => x)).toEqual([-560, 640]);
    drag(pointer(200, 270));
    expect(selected()).toEqual(["b"]);
    timeline.toggleMultiSelecting();
    drag(pointer(200, 270));
    expect(selected()).toEqual(["a"]);
  });

  it("leave where it is what is locked or not at the playhead, and drag the rest", async () => {
    const { run, addClip, set, pointer, drag, places, timeline, outlines, overlay } =
      await withTwo();
    run("track.add", { timeline: "main", kind: "video", id: "held" });
    addClip("locked", { track: "held" });
    set("locked", { "transform.scale": 0.25, "transform.y": 400 });
    run("track.update", { timeline: "main", track: "held", changes: { locked: true } });
    addClip("later", { start: "5" });
    for (const id of ["a", "b", "locked"]) timeline.addToSelection(id);
    timeline.seek(0);
    expect(timeline.getSnapshot().selection.size).toBe(4);
    expect(outlines()).toEqual({ a: "selected", b: "selected", locked: "stays" });
    drag(pointer(180, 270), pointer(200, 270));
    expect(places("a", "b", "locked", "later")).toEqual([
      [-560, 0],
      [640, 0],
      [undefined, 400],
      [undefined, undefined],
    ]);
    // Nothing is to be taken hold of where only the locked one is.
    expect(overlay.isOver(pointer(480, 470))).toBe(false);
  });

  it("leave one where it is that a transition carries, until that is over", async () => {
    const enter = { type: "push", duration: "1" };
    const { pointer, drag, places, timeline, outlines, selected, stepsBack } = await withTwo({
      b: { enter },
    });
    timeline.seek(15);
    expect(outlines()).toEqual({ a: "selected", b: "stays" });
    drag(pointer(180, 270), pointer(200, 270));
    expect(places("a", "b").map(([x]) => x)).toEqual([-560, 600]);
    // With Shift it goes out of what is selected, and never moves.
    drag(pointer(780, 270, { shift: true }), pointer(800, 270, { shift: true }));
    expect(places("a", "b").map(([x]) => x)).toEqual([-560, 600]);
    expect(selected()).toEqual(["a", "b"]);
    drag(pointer(780, 270, { shift: true }));
    expect(selected()).toEqual(["a"]);
    expect(stepsBack()).toBe(1);
    timeline.selectAll();
    timeline.seek(45);
    expect(outlines()).toEqual({ a: "selected", b: "selected" });
    drag(pointer(180, 270), pointer(200, 270));
    expect(places("a", "b").map(([x]) => x)).toEqual([-560, 640]);
  });

  it("write a key at the playhead where the position has keys, and a value elsewhere", async () => {
    const { edit, pointer, drag, property, places, timeline, stepsBack, overlay } = await withTwo();
    edit(
      { owner: { clip: "b" }, path: "transform.x", op: "setKey", time: "0", value: 600 },
      { owner: { clip: "b" }, path: "transform.x", op: "setKey", time: "2", value: 800 },
    );
    timeline.seek(30);
    overlay.getSnapshot();
    drag(pointer(180, 270), pointer(190, 270));
    expect(places("a")).toEqual([[-580, 0]]);
    const keys = (property("b", "transform.x") as Animation).keys;
    expect(keys.map(({ time, value }) => [time, value])).toEqual([
      ["0", 600],
      ["1", 720],
      ["2", 800],
    ]);
    // One step for both.
    expect(stepsBack()).toBeGreaterThan(0);
  });

  it("go on without one that somebody else deletes on the way", async () => {
    const { overlay, pointer, places, gone, run } = await withTwo();
    overlay.press(pointer(780, 270));
    overlay.drag(pointer(790, 270));
    run("clip.remove", { timeline: "main", clips: ["a"] });
    overlay.drag(pointer(800, 270));
    overlay.release(pointer(800, 270));
    expect(places("b")).toEqual([[640, 0]]);
    expect(gone).not.toHaveBeenCalled();
  });

  it("stop with a word when it is the one in people's hands that goes away", async () => {
    const { overlay, pointer, places, gone, run } = await withTwo();
    overlay.press(pointer(780, 270));
    overlay.drag(pointer(790, 270));
    run("clip.remove", { timeline: "main", clips: ["b"] });
    overlay.drag(pointer(800, 270));
    overlay.release(pointer(800, 270));
    expect(places("a")).toEqual([[-600, undefined]]);
    expect(gone).toHaveBeenCalledTimes(1);
  });
});

describe("the frame around several clips", () => {
  /**
   * "a" with its middle at 180, 270 on the overlay and "b" at 780, 270, both 240 × 135 there and
   * selected, on tracks of their own: a frame from 60, 202.5 to 900, 337.5 around 480, 270.
   */
  async function framed(options: Parameters<typeof setup>[0] = {}) {
    const context = await setup(options);
    const { run, addClip, set, timeline, main, overlay, store } = context;
    addClip("a");
    run("track.add", { timeline: "main", kind: "video", id: "upper" });
    addClip("b", { track: "upper" });
    set("a", { "transform.scale": 0.25, "transform.x": -600 });
    set("b", { "transform.scale": 0.25, "transform.x": 600 });
    timeline.selectAll();
    overlay.getSnapshot();
    const values = (clip: string) => {
      const properties = main().clips[clip]?.properties ?? {};
      return ["x", "y", "scale", "rotation"].map((name) => properties[`transform.${name}`]);
    };
    const corners = () => {
      const mark = overlay.getSnapshot().scene.marks.find(({ kind }) => kind === "group");
      return mark?.kind === "group" ? mark.corners : undefined;
    };
    /** How far one place is from another on the overlay, over all the corners that show. */
    const shape = () =>
      overlay
        .getSnapshot()
        .scene.bodies.toSorted((one, other) => one.clip.localeCompare(other.clip))
        .flatMap(({ corners: own }) => own);
    return { ...context, values, corners, shape, start: store.revision };
  }
  const handles = ["nw", "ne", "se", "sw"].map((side) => `group scale ${side}`);

  it("is there for two that can change, with a handle at each corner and one that turns", async () => {
    const { grips, corners, timeline, run, addClip, overlay } = await framed();
    expect(grips().map(({ id }) => id)).toEqual([...handles, "group rotate"]);
    expect(corners()).toEqual([
      { x: 60, y: 202.5 },
      { x: 900, y: 202.5 },
      { x: 900, y: 337.5 },
      { x: 60, y: 337.5 },
    ]);
    expectAt(grips().at(-1)?.at ?? { x: 0, y: 0 }, 480, 202.5 - ROTATE_REACH);
    expect(grips().map(({ cursor }) => cursor)).toEqual([
      "ew-resize",
      "ew-resize",
      "ew-resize",
      "ew-resize",
      "grab",
    ]);
    // One that is locked stays out of it, and with only one left there is none.
    run("track.add", { timeline: "main", kind: "video", id: "held" });
    addClip("locked", { track: "held" });
    run("track.update", { timeline: "main", track: "held", changes: { locked: true } });
    for (const id of ["a", "b"]) timeline.addToSelection(id);
    expect(corners()?.[0]).toEqual({ x: 60, y: 202.5 });
    run("track.update", { timeline: "main", track: "upper", changes: { locked: true } });
    expect(corners()).toBeUndefined();
    expect(grips()).toEqual([]);
    run("track.update", { timeline: "main", track: "upper", changes: { locked: false } });
    expect(corners()).toBeDefined();
    timeline.togglePlayback();
    expect(overlay.getSnapshot().scene.marks).toEqual([]);
  });

  it("scales them around its middle, as one step", async () => {
    const { drag, pointer, values, store, corners, overlay } = await framed();
    overlay.press(pointer(900, 337.5));
    overlay.drag(pointer(690, 303.75));
    // It goes along, and nothing is written before they let go.
    expectAt(corners()?.[2] ?? { x: 0, y: 0 }, 690, 303.75);
    expect(values("a")).toEqual([-600, undefined, 0.25, undefined]);
    overlay.release(pointer(690, 303.75));
    expect(values("a")).toEqual([-300, undefined, 0.125, undefined]);
    expect(values("b")).toEqual([300, undefined, 0.125, undefined]);
    store.undo();
    expect([values("a"), values("b")]).toEqual([
      [-600, undefined, 0.25, undefined],
      [600, undefined, 0.25, undefined],
    ]);
    // Through the middle it stops, and turns nothing over.
    drag(pointer(900, 337.5), pointer(60, 202.5));
    expect(values("b")).toEqual([6, undefined, 0.0025, undefined]);
  });

  it("turns them around its middle and is turned until they let go, by steps with Shift", async () => {
    const { overlay, grip, pointer, values, corners, store } = await framed();
    const { at } = grip("group rotate");
    overlay.press(pointer(at.x, at.y));
    // A quarter of a turn, clockwise.
    overlay.drag(pointer(480 + 80, 270));
    expectAt(corners()?.[0] ?? { x: 0, y: 0 }, 547.5, -150);
    // Its handle is on the side that was the top.
    expect(grip("group rotate").at.x).toBeGreaterThan(547);
    expect(grip("group rotate").at.y).toBeCloseTo(270, 6);
    overlay.release(pointer(480 + 80, 270));
    const [x, y, , rotation] = values("a") as number[];
    expect([x, y, rotation]).toEqual([0, -600, 90]);
    expect(values("b")).toEqual([0, 600, 0.25, 90]);
    expect(corners()?.[0]?.x).toBeCloseTo(412.5, 6);
    expect(corners()?.[0]?.y).toBeCloseTo(-150, 6);
    store.undo();
    const back = grip("group rotate").at;
    overlay.press(pointer(back.x, back.y));
    overlay.drag(pointer(480 + 20, 200, { shift: true }));
    overlay.release(pointer(480 + 20, 200, { shift: true }));
    expect(values("a")[3]).toBe(15);
  });

  it("keeps how they are to each other, wherever their anchors are and however they are turned", async () => {
    const { set, overlay, grip, pointer, shape, values, corners } = await framed();
    set("a", { "transform.anchorX": 0, "transform.anchorY": 1, "transform.rotation": 30 });
    set("b", { "transform.anchorX": 0.8, "transform.scale": -0.4, "transform.y": 90 });
    const middleOf = () => {
      const [nw, , se] = corners() ?? [];
      return { x: ((nw?.x ?? 0) + (se?.x ?? 0)) / 2, y: ((nw?.y ?? 0) + (se?.y ?? 0)) / 2 };
    };
    for (const kind of ["scale se", "rotate"]) {
      const before = shape();
      const center = middleOf();
      const { at } = grip(`group ${kind}`);
      const to =
        kind === "rotate"
          ? { x: center.x + 90, y: center.y - 40 }
          : { x: center.x + (at.x - center.x) * 0.6, y: center.y + (at.y - center.y) * 0.6 };
      overlay.press(pointer(at.x, at.y));
      overlay.drag(pointer(to.x, to.y));
      overlay.release(pointer(to.x, to.y));
      const factor = kind === "rotate" ? 1 : 0.6;
      const angle = kind === "rotate" ? Math.atan2(-40, 90) + Math.PI / 2 : 0;
      for (const [index, { x, y }] of shape().entries()) {
        const { x: fromX, y: fromY } = before[index] ?? { x: 0, y: 0 };
        const [dx, dy] = [fromX - center.x, fromY - center.y];
        expect(x).toBeCloseTo(center.x + factor * (dx * Math.cos(angle) - dy * Math.sin(angle)), 3);
        expect(y).toBeCloseTo(center.y + factor * (dx * Math.sin(angle) + dy * Math.cos(angle)), 3);
      }
    }
    // What was turned over stays so.
    expect(values("b")[2]).toBeCloseTo(-0.24, 6);
  });

  it("writes at the playhead what has keys, and leaves what does not change without a new one", async () => {
    const { edit, drag, pointer, property, timeline, values, store } = await framed();
    const key = (clip: string, path: string, time: string, value: number) =>
      ({ owner: { clip }, path, op: "setKey", time, value }) as const;
    edit(
      key("b", "transform.scale", "0", 0.25),
      key("b", "transform.scale", "2", 0.25),
      key("b", "transform.y", "0", 0),
      key("b", "transform.y", "2", 0),
    );
    timeline.seek(30);
    drag(pointer(900, 337.5), pointer(690, 303.75));
    const keysOf = (path: string) =>
      (property("b", path) as Animation).keys.map(({ time, value }) => [time, value]);
    expect(keysOf("transform.scale")).toEqual([
      ["0", 0.25],
      ["1", 0.125],
      ["2", 0.25],
    ]);
    // It is as high as the middle of the frame, so that it only goes sideways.
    expect(keysOf("transform.y")).toEqual([
      ["0", 0],
      ["2", 0],
    ]);
    expect(property("b", "transform.x")).toBe(300);
    expect(values("a")).toEqual([-300, undefined, 0.125, undefined]);
    store.undo();
    expect(keysOf("transform.scale")).toHaveLength(2);
  });

  it("stops all of them where the smallest one is as small as it gets", async () => {
    const { set, drag, grip, pointer, values } = await framed();
    set("a", { "transform.scale": 0.01 });
    const { at } = grip("group scale se");
    const other = grip("group scale nw").at;
    drag(pointer(at.x, at.y), pointer(other.x, other.y));
    expect([values("a")[2], values("b")[2]]).toEqual([0.001, 0.025]);
  });

  it("goes on without one that goes away, and stops with a word when all have", async () => {
    const { overlay, pointer, run, values, gone } = await framed();
    overlay.press(pointer(900, 337.5));
    overlay.drag(pointer(800, 320));
    run("clip.remove", { timeline: "main", clips: ["a"] });
    overlay.drag(pointer(690, 303.75));
    overlay.release(pointer(690, 303.75));
    expect(values("b")).toEqual([300, undefined, 0.125, undefined]);
    expect(gone).not.toHaveBeenCalled();
  });

  it("goes when all of them do on the way", async () => {
    const { overlay, pointer, run, gone, corners } = await framed();
    overlay.press(pointer(900, 337.5));
    overlay.drag(pointer(800, 320));
    run("clip.remove", { timeline: "main", clips: ["a", "b"] });
    overlay.drag(pointer(690, 303.75));
    expect(gone).toHaveBeenCalledTimes(1);
    overlay.release(pointer(690, 303.75));
    expect(corners()).toBeUndefined();
  });

  it("takes all of it back with Escape, and writes nothing for a click on a handle", async () => {
    const { overlay, pointer, start, store, writer, drag, timeline, corners } = await framed();
    overlay.press(pointer(900, 337.5));
    overlay.drag(pointer(690, 303.75));
    expect(overlay.escape()).toBe(true);
    overlay.release(pointer(690, 303.75));
    expect(writer.getPreviewed().size).toBe(0);
    expectAt(corners()?.[2] ?? { x: 0, y: 0 }, 900, 337.5);
    for (const shift of [false, true]) drag(pointer(900, 337.5, { shift }));
    drag(pointer(900, 337.5), pointer(800, 320), pointer(900, 337.5));
    expect(store.revision).toBe(start);
    expect(timeline.getSnapshot().selection.size).toBe(2);
    expect(clickedClip(overlay.getSnapshot().scene, pointer(900, 337.5), "group scale se")).toBe(
      undefined,
    );
  });

  it("keeps its handles in sight where it is larger than the picture", async () => {
    const { set, grip, corners, pointer, values, overlay } = await framed();
    set("a", { "transform.scale": 1 });
    set("b", { "transform.scale": 1 });
    // From -300 to 1260 across, and all of the picture down: every corner is out of sight.
    set("b", { "transform.y": 200 });
    set("a", { "transform.y": -200 });
    expect(corners()?.[0]).toEqual({ x: -300, y: -100 });
    const at = Object.fromEntries(
      [...handles, "group rotate"].map((id) => [id, grip(id).at] as const),
    );
    expect(at).toEqual({
      "group scale nw": { x: 7, y: 7 },
      "group scale ne": { x: 953, y: 7 },
      "group scale se": { x: 953, y: 533 },
      "group scale sw": { x: 7, y: 533 },
      "group rotate": { x: 480, y: 7 + ROTATE_REACH },
    });
    // Half the way to the middle is half of all of it, and the handle is on its corner again.
    overlay.press(pointer(953, 533));
    overlay.drag(pointer(716.5, 401.5));
    expectAt(corners()?.[2] ?? { x: 0, y: 0 }, 870, 455);
    expectAt(grip("group scale se").at, 870, 455);
    overlay.release(pointer(716.5, 401.5));
    expect(values("a")).toEqual([-300, -100, 0.5, undefined]);
    expect(values("b")).toEqual([300, 100, 0.5, undefined]);
  });

  it("leaves where it is one that a transition carries", async () => {
    const { run, timeline, corners, grips, values, drag, pointer, addClip, set } = await framed();
    run("track.add", { timeline: "main", kind: "video", id: "third" });
    addClip("c", { track: "third", enter: { type: "push", duration: "1" } });
    set("c", { "transform.scale": 0.25, "transform.y": 400 });
    timeline.selectAll();
    timeline.seek(15);
    expect(corners()?.[2]).toEqual({ x: 900, y: 337.5 });
    expect(grips()).toHaveLength(5);
    drag(pointer(900, 337.5), pointer(690, 303.75));
    expect(values("b")).toEqual([300, undefined, 0.125, undefined]);
    expect(values("c")).toEqual([undefined, 400, 0.25, undefined]);
  });

  it("goes into what is being tried, as one step", async () => {
    const { drag, pointer, trials, values, start, store, corners } = await framed({ trying: true });
    drag(pointer(900, 337.5), pointer(690, 303.75));
    expect(store.revision).toBe(start);
    expect(values("b")).toEqual([600, undefined, 0.25, undefined]);
    expect(trials.getSnapshot().count).toBeGreaterThan(0);
    expectAt(corners()?.[2] ?? { x: 0, y: 0 }, 690, 303.75);
    trials.undo();
    expectAt(corners()?.[2] ?? { x: 0, y: 0 }, 900, 337.5);
  });

  it("animates all of them with automatic keys on, and only what changes", async () => {
    const { drag, pointer, property, timeline, writer } = await framed();
    writer.setRecording(true);
    timeline.seek(30);
    drag(pointer(900, 337.5), pointer(690, 303.75));
    const keysOf = (clip: string, path: string) =>
      (property(clip, path) as Animation).keys.map(({ time, value }) => [time, value]);
    for (const [clip, x] of [
      ["a", -600],
      ["b", 600],
    ] as const) {
      expect(keysOf(clip, "transform.scale")).toEqual([
        ["0", 0.25],
        ["1", 0.125],
      ]);
      expect(keysOf(clip, "transform.x")).toEqual([
        ["0", x],
        ["1", x / 2],
      ]);
      expect(property(clip, "transform.y")).toBeUndefined();
    }
  });
});

describe("a frame dragged over the picture", () => {
  /**
   * A background that fills the picture, and in front of it "a" with its middle at 180, 270 on the
   * overlay, "b" at 480, 270 and "c" at 780, 270, each 96 × 54 there. Nothing is selected.
   */
  async function scattered() {
    const context = await setup();
    const { run, addClip, set, timeline, overlay, main } = context;
    addClip("back");
    for (const [id, x] of [
      ["a", -600],
      ["b", 0],
      ["c", 600],
    ] as const) {
      run("track.add", { timeline: "main", kind: "video", id: `on-${id}` });
      addClip(id, { track: `on-${id}` });
      set(id, { "transform.scale": 0.1, "transform.x": x });
    }
    timeline.clearSelection();
    overlay.getSnapshot();
    const selected = () => [...timeline.getSnapshot().selection].toSorted();
    const caught = () =>
      overlay
        .getSnapshot()
        .marquee?.caught.map(({ clip }) => clip)
        .toSorted();
    const xOf = (id: string) => main().clips[id]?.properties?.["transform.x"];
    return { ...context, selected, caught, xOf };
  }

  it("selects what it touches as people let go, and never what is all over the picture", async () => {
    const { overlay, pointer, selected, caught, store } = await scattered();
    const { revision } = store;
    overlay.press(pointer(100, 200));
    expect(selected()).toEqual([]);
    overlay.drag(pointer(102, 201));
    expect(overlay.getSnapshot().marquee).toBeUndefined();
    overlay.drag(pointer(440, 280));
    expect(caught()).toEqual(["a", "b"]);
    expect(overlay.getSnapshot().marquee?.frame).toEqual({
      x: 100,
      y: 200,
      width: 340,
      height: 80,
    });
    expect(selected()).toEqual([]);
    // Back again, "b" is out of it.
    overlay.drag(pointer(400, 280));
    expect(caught()).toEqual(["a"]);
    overlay.drag(pointer(800, 280));
    overlay.release(pointer(800, 280));
    expect(selected()).toEqual(["a", "b", "c"]);
    expect(overlay.getSnapshot().marquee).toBeUndefined();
    expect(store.revision).toBe(revision);
  });

  it("begins on a background that nobody selected, which a click selects, and a drag moves then", async () => {
    const { overlay, pointer, drag, selected, xOf, timeline } = await scattered();
    expect(overlay.hover(pointer(300, 450))).toBe("default");
    overlay.press(pointer(300, 450));
    expect(selected()).toEqual([]);
    overlay.release(pointer(300, 450));
    expect(selected()).toEqual(["back"]);
    drag(pointer(300, 450), pointer(310, 450));
    expect(xOf("back")).toBe(20);
    expect(selected()).toEqual(["back"]);
    // What lights up under the pointer is dragged right away.
    timeline.clearSelection();
    drag(pointer(180, 270), pointer(190, 270));
    expect(selected()).toEqual(["a"]);
    expect(xOf("a")).toBe(-580);
  });

  it("begins beside the picture too, and selects nothing where it touches nothing", async () => {
    const { pointer, drag, selected, timeline } = await scattered();
    drag(pointer(-30, 240), pointer(200, 300));
    expect(selected()).toEqual(["a"]);
    timeline.selectOnly("b");
    drag(pointer(300, 400), pointer(400, 500));
    expect(selected()).toEqual([]);
  });

  it("adds with Shift, or while the timeline selects several, and takes nothing out", async () => {
    const { pointer, drag, selected, timeline, overlay } = await scattered();
    const shift = { shift: true };
    timeline.selectOnly("a");
    drag(pointer(700, 200, shift), pointer(800, 300, shift));
    expect(selected()).toEqual(["a", "c"]);
    drag(pointer(100, 200, shift), pointer(800, 300, shift));
    expect(selected()).toEqual(["a", "b", "c"]);
    drag(pointer(300, 400, shift), pointer(400, 500, shift));
    expect(selected()).toEqual(["a", "b", "c"]);
    timeline.selectOnly("a");
    timeline.toggleMultiSelecting();
    overlay.setTouchInput(true);
    drag(pointer(700, 200), pointer(800, 300));
    expect(selected()).toEqual(["a", "c"]);
    // The background comes in by a click.
    drag(pointer(300, 450));
    expect(selected()).toEqual(["a", "back", "c"]);
  });

  it("takes the sound that is linked to a clip along, as a click does", async () => {
    const { run, main, pointer, drag, selected } = await scattered();
    const hash = "sha256-47DEQpj8HBSa-_TImW-5JCeuQeRkm5NMpJWZG3hSuFU=";
    const asset = { kind: "audio", path: "assets/s.mp3", hash, info: { duration: "9" } };
    run("asset.add", { id: "s", asset });
    const track = orderedTracks(main()).find(({ kind }) => kind === "audio")?.id;
    const placed = { start: "0", duration: "4", link: "pair" };
    const color = { kind: "color", color: "#ffffff" };
    const small = { "transform.scale": 0.1, "transform.y": 400 };
    run("track.add", { timeline: "main", kind: "video", id: "on-d" });
    const seen = { id: "d", track: "on-d", source: color, properties: small };
    const heard = { id: "sound", track, source: { kind: "audio", media: { asset: "s" } } };
    for (const clip of [seen, heard]) run("clip.add", { timeline: "main", ...placed, ...clip });
    drag(pointer(400, 430), pointer(560, 500));
    expect(selected()).toEqual(["d", "sound"]);
  });

  it("goes by where turned clips are, and leaves out what is locked, clear or carried away", async () => {
    const { set, run, edit, pointer, drag, selected, timeline } = await scattered();
    set("a", { "transform.rotation": 45 });
    // In the corner of the box around it, where it has nothing.
    drag(pointer(100, 200), pointer(140, 230));
    expect(selected()).toEqual([]);
    drag(pointer(100, 200), pointer(160, 250));
    expect(selected()).toEqual(["a"]);
    run("track.update", { timeline: "main", track: "on-a", changes: { locked: true } });
    set("b", { opacity: 0 });
    const enter = { type: "push", duration: "1" };
    run("clip.setTransition", { timeline: "main", clip: "c", enter });
    timeline.seek(15);
    drag(pointer(100, 200), pointer(800, 300));
    expect(selected()).toEqual([]);
    timeline.seek(45);
    edit({ owner: { clip: "b" }, path: "opacity", op: "clear" });
    drag(pointer(100, 200), pointer(800, 300));
    expect(selected()).toEqual(["b", "c"]);
  });

  it("goes with Escape, and what was selected stays", async () => {
    const { overlay, pointer, selected, timeline } = await scattered();
    timeline.selectOnly("a");
    overlay.press(pointer(300, 400));
    overlay.drag(pointer(800, 200));
    expect(overlay.escape()).toBe(true);
    expect(overlay.getSnapshot().marquee).toBeUndefined();
    overlay.drag(pointer(810, 200));
    overlay.release(pointer(810, 200));
    expect(selected()).toEqual(["a"]);
    // One more lets go of the clip, which a background needs: there is no place beside it to click.
    expect(overlay.escape()).toBe(true);
    expect(selected()).toEqual([]);
    expect(overlay.escape()).toBe(false);
  });
});

const ARM: Registration = {
  objects: [
    {
      id: "arm",
      name: "手臂",
      properties: [
        { path: "x", type: "number", default: 0 },
        { path: "turn", type: "angle", default: 0 },
        { path: "tint", type: "color", default: "#ffffff" },
      ],
    },
  ],
  elements: [],
  complete: true,
  params: {},
};

async function withScene(options: Parameters<typeof setup>[0] = {}) {
  const context = await setup(options);
  context.run("scene.add", {
    id: "s",
    manifest: { name: "场景", entry: "index.html", runtime: 1 },
    files: { "index.html": "<p>场景</p>" },
  });
  context.addClip("c", {}, { kind: "scene", scene: "s" });
  context.setRegistration(ARM);
  const revision = sceneSourceOf(context.store.getState(), "s")?.revision as string;
  // That is what asks the scene: it only answers then.
  context.overlay.getSnapshot();
  return { ...context, revision };
}

describe("handles of code objects", () => {
  const raw = [
    {
      object: "arm",
      bounds: [-50, -50, 100, 100],
      handles: [
        { kind: "move", id: "tip", at: [0, 0], bind: { x: "x" } },
        { kind: "rotate", id: "spin", at: [0, 0], radius: 100, bind: "turn" },
        { kind: "move", id: "sneaky", at: [100, 0], bind: { x: "transform.x" } },
        { kind: "rotate", id: "paint", at: [0, 0], radius: 50, bind: "tint" },
      ],
    },
    { object: "leg", handles: [{ kind: "move", id: "m", at: [0, 0], bind: { x: "x" } }] },
  ];

  it("are only asked of the scene of the selected clip, while nothing plays", async () => {
    const { handles, overlay, timeline } = await withScene();
    overlay.getSnapshot();
    expect(handles.wanted).toEqual(["c"]);
    timeline.togglePlayback();
    overlay.getSnapshot();
    expect(handles.wanted).toEqual([]);
    timeline.pause();
    timeline.clearSelection();
    overlay.getSnapshot();
    expect(handles.wanted).toEqual([]);
  });

  it("only bind numbers of their own object, and show on top of the clip", async () => {
    const { handles, revision, grips, grip } = await withScene();
    handles.note("c", revision, 0, raw);
    const ids = grips().map(({ id }) => id);
    expect(ids).toContain("c object arm tip");
    expect(ids).toContain("c object arm spin");
    expect(ids.filter((id) => id.includes("object"))).toHaveLength(2);
    expect(ids.at(-1)).toBe("c object arm spin");
    // The middle of the scene is the middle of its box.
    expectAt(grip("c object arm tip").at, 480, 270);
    expectAt(grip("c object arm spin").at, 530, 270);
  });

  it("change what they bind on the clip, and nothing else", async () => {
    const { handles, revision, drag, pointer, property } = await withScene();
    handles.note("c", revision, 0, raw);
    drag(pointer(480, 270), pointer(520, 280));
    expect(property("c", "object.arm.x")).toBe(80);
    expect(property("c", "transform.x")).toBeUndefined();
  });

  /** The arm, which has one handle that moves it, with its frame and what else is there. */
  const frames = (bounds: readonly number[], ...others: readonly object[]) => [
    {
      object: "arm",
      bounds,
      handles: [{ kind: "move", id: "tip", at: [0, 0], bind: { x: "x" } }],
    },
    ...others,
  ];
  const LEG = {
    object: "leg",
    bounds: [100, -100, 300, 200],
    handles: [{ kind: "move", id: "m", at: [250, 0], bind: { x: "x" } }],
  };

  it("move something by all of its frame, which says its name under the pointer", async () => {
    const { handles, revision, overlay, drag, pointer, property } = await withScene();
    handles.note("c", revision, 0, frames([-100, -100, 200, 200]));
    expect(overlay.hover(pointer(440, 300))).toBe("move");
    const { hovered, scene } = overlay.getSnapshot();
    expect(elementOf(scene, hovered)).toMatchObject({ id: "object.arm", clip: "c" });
    // As far as the pointer goes, wherever in the frame it takes hold.
    drag(pointer(440, 300), pointer(480, 310));
    expect(property("c", "object.arm.x")).toBe(80);
    expect(property("c", "transform.x")).toBeUndefined();
    // Beside it, all of the clip.
    handles.noteCover("c", revision, 0, { columns: 1, rows: 1, cells: Uint8Array.of(255) });
    drag(pointer(300, 300), pointer(340, 300));
    expect(property("c", "object.arm.x")).toBe(80);
    expect(property("c", "transform.x")).toBe(80);
  });

  it("leave the press to the clip where none of them is all of something", async () => {
    const { handles, revision, overlay, pointer } = await withScene();
    const over = (objects: unknown) => {
      handles.note("c", revision, 0, objects);
      overlay.hover(pointer(440, 300));
      return overlay.getSnapshot().hovered;
    };
    const [arm] = frames([-100, -100, 200, 200]) as [{ handles: readonly object[] }];
    expect(over([arm])).toBe("element c object.arm");
    const end = { kind: "move", id: "end", at: [50, 0], bind: { x: "turn" } };
    expect(over([{ ...arm, handles: [...arm.handles, end] }])).toBe("body c");
    expect(over([{ ...arm, handles: [] }])).toBe("body c");
    expect(over(frames([-100, 50, 200, 100]))).toBe("body c");
    // What goes around all of the clip, as a background does, is moved by its handle.
    expect(over(frames([-960, -540, 1920, 1080]))).toBe("body c");
    expect(over(frames([-960, -540, 1900, 1080]))).toBe("element c object.arm");
  });

  it("tell things apart where their frames overlap", async () => {
    const { handles, revision, overlay, setRegistration, pointer } = await withScene();
    const [first] = ARM.objects;
    if (!first) throw new Error("no object");
    setRegistration({ ...ARM, objects: [first, { ...first, id: "leg", name: "腿" }] });
    const over = (x: number, y: number) => {
      overlay.hover(pointer(x, y));
      return overlay.getSnapshot().hovered;
    };
    // Side by side: the one in front, which is the later one, but for corners that are rounded.
    const arm = frames([-200, -100, 400, 200]);
    handles.note("c", revision, 0, [...arm, LEG]);
    expect(over(560, 280)).toBe("element c object.leg");
    expect(over(532, 318)).toBe("element c object.leg");
    // More than there can be is as round as it gets.
    for (const radius of [100, 5000]) {
      const round = { ...LEG, bounds: [...LEG.bounds, radius] };
      handles.note("c", revision, 0, [...arm, round]);
      expect(over(532, 270)).toBe("element c object.leg");
      expect(over(532, 318)).toBe("element c object.arm");
    }
    handles.note("c", revision, 0, [LEG, ...arm]);
    expect(over(560, 280)).toBe("element c object.arm");
    // One within the frame of a larger one, in front of it or not, unless the scene says that it is
    // behind that.
    const large = frames([-500, -500, 1000, 1000]);
    for (const objects of [
      [...large, LEG],
      [LEG, ...large],
    ]) {
      handles.note("c", revision, 0, objects);
      expect(over(560, 250)).toBe("element c object.leg");
      expect(over(500, 240)).toBe("element c object.arm");
    }
    handles.note("c", revision, 0, [LEG, { ...large[0], zIndex: 1 }]);
    expect(over(560, 250)).toBe("element c object.arm");
  });

  it("show the properties of what was clicked, and those of a clip over it by that clip", async () => {
    const context = await withScene();
    const { handles, revision, overlay, drag, pointer, property, show, timeline } = context;
    handles.note("c", revision, 0, frames([-100, -100, 200, 200]));
    drag(pointer(440, 300));
    expect(show).toHaveBeenLastCalledWith("c", "object.arm");
    drag(pointer(480, 270));
    expect(show).toHaveBeenCalledTimes(2);
    drag(pointer(300, 300));
    expect(show).toHaveBeenCalledTimes(2);
    // Something small on a track in front of a scene that covers the picture goes first.
    context.run("track.add", { timeline: "main", kind: "video", id: "V9" });
    context.addClip("front", { track: "V9" });
    context.set("front", { "transform.scale": 0.2 });
    timeline.selectOnly("c");
    overlay.getSnapshot();
    handles.note("c", revision, 0, frames([-100, -100, 200, 200]));
    drag(pointer(440, 300));
    expect(show).toHaveBeenCalledTimes(2);
    expect([...timeline.getSnapshot().selection]).toEqual(["front"]);
    expect(property("c", "object.arm.x")).toBeUndefined();
  });

  /** Another scene on a track in front, a tenth as large, away from the middle and selected. */
  async function withTwoScenes() {
    const context = await withScene();
    const { run, addClip, set, store, overlay } = context;
    run("scene.add", {
      id: "s2",
      manifest: { name: "红笔", entry: "index.html", runtime: 1 },
      files: { "index.html": "<p>红笔</p>" },
    });
    run("track.add", { timeline: "main", kind: "video", id: "V9" });
    addClip("pen", { track: "V9" }, { kind: "scene", scene: "s2" });
    // On the overlay its middle is at 200, 100, and it is 96 × 54 there.
    set("pen", { "transform.scale": 0.1, "transform.x": -560, "transform.y": -340 });
    overlay.getSnapshot();
    const penRevision = sceneSourceOf(store.getState(), "s2")?.revision as string;
    return { ...context, penRevision };
  }

  describe("under a frame that people drag over the picture", () => {
    /** Nothing selected, and nothing known of what either scene shows. */
    async function covered() {
      const context = await withTwoScenes();
      const { timeline, overlay } = context;
      timeline.clearSelection();
      overlay.getSnapshot();
      vi.useFakeTimers();
      const selected = () => [...timeline.getSnapshot().selection].toSorted();
      return { ...context, selected };
    }
    const FULL = { columns: 1, rows: 1, cells: Uint8Array.of(255) };
    /** The left half. */
    const LEFT = { columns: 2, rows: 1, cells: Uint8Array.of(255, 0) };
    afterEach(() => vi.useRealTimers());

    it("are asked what they show, and count as soon as they have said it", async () => {
      const context = await covered();
      const { overlay, pointer, handles, revision, penRevision, selected } = context;
      overlay.press(pointer(-20, 20));
      overlay.drag(pointer(230, 160));
      overlay.getSnapshot();
      expect(handles.wanted.toSorted()).toEqual(["c", "pen"]);
      const caught = () => overlay.getSnapshot().marquee?.caught.map(({ clip }) => clip);
      expect(caught()).toEqual([]);
      handles.noteCover("pen", penRevision, 0, FULL);
      handles.note("pen", penRevision, 0, []);
      handles.noteCover("c", revision, 0, FULL);
      handles.note("c", revision, 0, []);
      expect(caught()).toEqual(["pen"]);
      overlay.release(pointer(230, 160));
      expect(selected()).toEqual(["pen"]);
      expect(vi.getTimerCount()).toBe(0);
    });

    it("get to say it after people let go, for half a second", async () => {
      for (const says of [true, false]) {
        const context = await covered();
        const { overlay, pointer, handles, revision, penRevision, selected } = context;
        // The right half of the pen, where it has nothing.
        overlay.press(pointer(300, -20));
        overlay.drag(pointer(210, 160));
        overlay.release(pointer(210, 160));
        overlay.cancel();
        expect(overlay.getSnapshot().marquee).toBeUndefined();
        expect(selected()).toEqual([]);
        handles.noteCover("c", revision, 0, FULL);
        handles.note("c", revision, 0, []);
        expect(selected()).toEqual([]);
        if (says) {
          handles.noteCover("pen", penRevision, 0, LEFT);
          handles.note("pen", penRevision, 0, []);
        }
        vi.advanceTimersByTime(500);
        expect(selected()).toEqual(says ? [] : ["pen"]);
        expect(vi.getTimerCount()).toBe(0);
      }
    });

    it("are forgotten with Escape before they have said it, and by what people do next", async () => {
      const { overlay, pointer, timeline, selected } = await covered();
      const drag = () => {
        overlay.press(pointer(-20, 20));
        overlay.drag(pointer(230, 160));
        overlay.release(pointer(230, 160));
      };
      drag();
      expect(overlay.undoesFirst).toBe(false);
      expect(overlay.escape()).toBe(true);
      vi.runAllTimers();
      expect(selected()).toEqual([]);
      drag();
      timeline.selectOnly("c");
      vi.runAllTimers();
      expect(selected()).toEqual(["c"]);
    });

    it("keep who is selected in one where the frame is taken back", async () => {
      const { overlay, pointer, timeline, handles, revision, drag } = await covered();
      timeline.selectOnly("c");
      overlay.getSnapshot();
      handles.note("c", revision, 0, frames([-100, -100, 200, 200]));
      drag(pointer(440, 300));
      expect(overlay.focused?.id).toBe("object.arm");
      handles.noteCover("c", revision, 0, FULL);
      overlay.press(pointer(-20, 20));
      overlay.drag(pointer(230, 160));
      overlay.escape();
      expect(overlay.focused?.id).toBe("object.arm");
      // One thing at a time after that.
      expect(overlay.escape()).toBe(true);
      expect(overlay.focused).toBeUndefined();
      expect(timeline.getSnapshot().selection.size).toBe(1);
      expect(overlay.escape()).toBe(true);
      expect(timeline.getSnapshot().selection.size).toBe(0);
    });
  });

  it("move something in a scene also while another scene is selected", async () => {
    const context = await withTwoScenes();
    const { handles, revision, penRevision, overlay, drag, pointer, property } = context;
    expect(handles.wanted).toEqual(["pen"]);
    handles.note("pen", penRevision, 0, raw);
    overlay.hover(pointer(440, 300));
    overlay.getSnapshot();
    expect(handles.wanted.toSorted()).toEqual(["c", "pen"]);
    handles.note("c", revision, 0, frames([-100, -100, 200, 200]));
    const { hovered, scene } = overlay.getSnapshot();
    expect(hovered).toBe("element c object.arm");
    // Only the selected one has handles, and they stay.
    expect(new Set(scene.grips.map(({ clip }) => clip))).toEqual(new Set(["pen"]));
    expect(scene.grips.some(({ id }) => id === "pen object arm tip")).toBe(true);
    // Off it and back: it shows at once.
    overlay.hover(pointer(200, 100));
    expect(overlay.getSnapshot().scene.ahead).toEqual([]);
    overlay.hover(pointer(440, 300));
    expect(overlay.getSnapshot().hovered).toBe("element c object.arm");
    drag(pointer(440, 300), pointer(480, 310));
    expect(property("c", "object.arm.x")).toBe(80);
    expect(property("c", "transform.x")).toBeUndefined();
    expect(property("pen", "object.arm.x")).toBeUndefined();
  });

  it("move something behind a scene that has nothing there, with the one behind selected", async () => {
    const context = await withTwoScenes();
    const { handles, revision, penRevision, overlay, drag, pointer, property, timeline } = context;
    // Now the one in front is half as large as the picture, in the middle.
    context.set("pen", { "transform.scale": 0.5, "transform.x": 0, "transform.y": 0 });
    timeline.selectOnly("c");
    overlay.getSnapshot();
    handles.note("c", revision, 0, frames([-100, -100, 200, 200]));
    const over = () => {
      overlay.hover(pointer(440, 300));
      return overlay.getSnapshot().hovered;
    };
    // Until its picture is known, all of it is in front.
    expect(over()).toBe("body pen");
    expect(handles.wanted).toEqual(["c", "pen"]);
    const tip = { kind: "move", id: "tip", at: [400, 200], bind: { x: "x" } };
    const line = { object: "arm", bounds: [300, 100, 200, 200], handles: [tip] };
    handles.note("pen", penRevision, 0, [line]);
    expect(overlay.getSnapshot().hovered).toBe("body pen");
    handles.noteCover("pen", penRevision, 0, CLEAR);
    expect(overlay.getSnapshot().hovered).toBe("element c object.arm");
    // It is still asked, or that would go back and forth.
    expect(over()).toBe("element c object.arm");
    expect(handles.wanted).toEqual(["c", "pen"]);
    drag(pointer(440, 300), pointer(480, 310));
    expect([...timeline.getSnapshot().selection]).toEqual(["c"]);
    expect(property("c", "object.arm.x")).toBe(80);
    expect(property("pen", "transform.x")).toBe(0);
    // On what is in it, that.
    overlay.hover(pointer(580, 320));
    expect(overlay.getSnapshot().hovered).toBe("element pen object.arm");
  });

  describe("selected by a click on the picture", () => {
    /** The arm of the only scene, 100 × 100 around the middle of the overlay, and the clip selected. */
    async function withArm() {
      const context = await withScene();
      const { handles, revision, overlay, timeline } = context;
      /** What the scene says of the frame that shows: where the arm is, and that it is all over. */
      const note = () => {
        overlay.getSnapshot();
        handles.note("c", revision, timeline.shownFrame, frames(ARM_FRAME));
        handles.noteCover("c", revision, timeline.shownFrame, FULL);
      };
      note();
      const focused = () => overlay.focus.getSnapshot()?.id;
      const outline = () =>
        overlay
          .getSnapshot()
          .scene.marks.flatMap((mark) => (mark.kind === "outline" ? [mark.style] : []));
      return { ...context, note, focused, outline };
    }
    const ARM_FRAME = [-100, -100, 200, 200];

    it("is what the keys are about, which its frame says, until the clip is selected", async () => {
      const { overlay, drag, pointer, focused, outline, timeline } = await withArm();
      expect([focused(), outline()]).toEqual([undefined, ["target"]]);
      drag(pointer(440, 300));
      expect(focused()).toBe("object.arm");
      expect(overlay.getSnapshot().scene.focused?.corners).toHaveLength(4);
      expect(overlay.focused).toMatchObject({ clip: "c", place: { x: "object.arm.x" } });
      // The clip has handles as before, but the line without gaps goes to the arm.
      expect(outline()).toEqual(["selected"]);
      expect(overlay.getSnapshot().scene.grips.some(({ role }) => role === "scale")).toBe(true);
      // Beside it is all of the clip, and so is a click on it on the timeline.
      drag(pointer(300, 300));
      expect([focused(), outline()]).toEqual([undefined, ["target"]]);
      drag(pointer(440, 300));
      timeline.selectOnly("c");
      expect([focused(), outline()]).toEqual([undefined, ["target"]]);
    });

    it("is also what somebody drags, by its frame or its handle", async () => {
      const { drag, pointer, focused, property, note, timeline } = await withArm();
      drag(pointer(440, 300), pointer(460, 300));
      expect([focused(), property("c", "object.arm.x")]).toEqual(["object.arm", 40]);
      timeline.selectOnly("c");
      note();
      drag(pointer(480, 270), pointer(490, 270));
      expect([focused(), property("c", "object.arm.x")]).toEqual(["object.arm", 60]);
      // A handle of the clip is about the clip again.
      note();
      drag(pointer(960, 540), pointer(950, 534));
      expect(focused()).toBeUndefined();
    });

    it("stays selected where the playhead goes, and not once something else is", async () => {
      const { overlay, drag, pointer, focused, outline, timeline, addClip, note } = await withArm();
      drag(pointer(440, 300));
      timeline.seek(30);
      // It is not on this frame, as far as its scene has said, but it is still what is selected.
      expect(overlay.getSnapshot().scene.focused).toBeUndefined();
      expect([focused(), outline()]).toEqual(["object.arm", ["selected"]]);
      expect(overlay.focused?.place?.x).toBe("object.arm.x");
      note();
      expect(overlay.getSnapshot().scene.focused?.id).toBe("object.arm");
      addClip("other", { start: "4" });
      expect(focused()).toBeUndefined();
      timeline.selectOnly("c");
      expect(focused()).toBeUndefined();
    });

    it("leaves the keys to all of its clip where it does not show, until it does", async () => {
      const context = await withArm();
      const { overlay, drag, pointer, focused, outline, timeline, addClip, note, set } = context;
      const { handles, revision, run, video } = context;
      addClip("later", { start: "6" });
      timeline.selectOnly("c");
      set("c", { "object.arm.x": 30 });
      note();
      drag(pointer(440, 300));
      const ARMS = ["object.arm", ["selected"]];
      const NOBODY = [undefined, ["target"]];
      expect([focused(), outline(), overlay.focus.canReset]).toEqual([...ARMS, true]);
      // Its scene says who is there on this frame, and the arm is not.
      const isGoneAt = (frame: number) => {
        timeline.seek(frame);
        overlay.getSnapshot();
        handles.note("c", revision, frame, []);
      };
      isGoneAt(30);
      expect([focused(), outline(), overlay.focus.canReset]).toEqual([...NOBODY, false]);
      expect([overlay.focused, overlay.focus.described]).toEqual([undefined, undefined]);
      // Until its scene has said it of the next frame it is as it was, also while that plays.
      timeline.seek(31);
      expect([focused(), outline()]).toEqual(NOBODY);
      timeline.togglePlayback();
      expect(focused()).toBeUndefined();
      timeline.pause();
      expect([focused(), outline()]).toEqual(NOBODY);
      timeline.seek(40);
      note();
      expect([focused(), outline(), overlay.focus.canReset]).toEqual([...ARMS, true]);
      timeline.seek(41);
      expect([focused(), outline()]).toEqual(ARMS);
      // Nor is it once the playhead left its clip, also while that plays.
      timeline.seek(180);
      expect([focused(), outline(), overlay.focus.canReset]).toEqual([undefined, [], false]);
      timeline.togglePlayback();
      expect(focused()).toBeUndefined();
      timeline.pause();
      timeline.seek(40);
      expect(focused()).toBe("object.arm");
      run("track.update", { timeline: "main", track: video, changes: { hidden: true } });
      expect(focused()).toBeUndefined();
      run("track.update", { timeline: "main", track: video, changes: { hidden: false } });
      expect(focused()).toBe("object.arm");
      // Escape there is about the clip, and it is not selected again after that.
      isGoneAt(30);
      expect(overlay.focus.leave()).toBe(false);
      timeline.seek(40);
      note();
      expect([focused(), outline()]).toEqual(NOBODY);
    });

    it("shows on the first frame of its clip, also where floats have that before its start", async () => {
      const { overlay, drag, pointer, focused, timeline, handles, revision, store, run } =
        await withArm();
      store.execute({ type: "project.setFrameRate", params: { fps: "24000/1001" } });
      run("clip.move", { timeline: "main", clips: [{ clip: "c", start: "3003/8000" }] });
      timeline.seek(9);
      expect(9 / (24000 / 1001)).toBeLessThan(3003 / 8000);
      overlay.getSnapshot();
      handles.note("c", revision, 0, frames(ARM_FRAME));
      handles.noteCover("c", revision, 0, FULL);
      drag(pointer(440, 300));
      expect(focused()).toBe("object.arm");
      timeline.seek(8);
      expect(focused()).toBeUndefined();
    });

    it("is over once people take hold of its clip on the timeline, or ask for the menu of that", async () => {
      const { drag, pointer, focused, timeline } = await withArm();
      drag(pointer(440, 300));
      timeline.selectForMenu("c");
      expect(focused()).toBeUndefined();
      expect([...timeline.getSnapshot().selection]).toEqual(["c"]);
    });

    it("waits for its scene while AI changes the code of that, and is gone if that has none", async () => {
      const { drag, pointer, focused, setRegistration } = await withArm();
      drag(pointer(440, 300));
      const [arm] = ARM.objects;
      setRegistration({ ...ARM, objects: [] });
      expect(focused()).toBeUndefined();
      setRegistration({ ...ARM, objects: arm ? [arm] : [] });
      expect(focused()).toBe("object.arm");
    });

    it("goes back to its clip with Escape, one thing at a time", async () => {
      const { overlay, drag, pointer, focused, property } = await withArm();
      drag(pointer(440, 300));
      overlay.press(pointer(440, 300));
      overlay.drag(pointer(500, 300));
      overlay.cancel();
      expect([focused(), property("c", "object.arm.x")]).toEqual(["object.arm", undefined]);
      expect(overlay.focus.leave()).toBe(true);
      expect(focused()).toBeUndefined();
      expect(overlay.focus.leave()).toBe(false);
    });

    it("has only what was changed on it taken back by Delete, in one step", async () => {
      const { overlay, drag, pointer, set, property, store, main, note } = await withArm();
      set("c", { "object.arm.x": 30, "object.arm.turn": 12, "transform.x": 5 });
      note();
      drag(pointer(440, 300));
      overlay.focus.reset();
      expect(property("c", "object.arm.x")).toBeUndefined();
      expect(property("c", "object.arm.turn")).toBeUndefined();
      expect(property("c", "transform.x")).toBe(5);
      // Without anything changed on it there is nothing to do, and nothing to undo.
      const { revision } = store;
      overlay.focus.reset();
      expect(store.revision).toBe(revision);
      expect(main().clips["c"]).toBeDefined();
      store.undo();
      expect(property("c", "object.arm.x")).toBe(30);
      expect(property("c", "object.arm.turn")).toBe(12);
    });

    it("is not changed on a locked track", async () => {
      const { overlay, drag, pointer, set, property, run, video } = await withArm();
      set("c", { "object.arm.x": 30 });
      drag(pointer(440, 300));
      run("track.update", { timeline: "main", track: video, changes: { locked: true } });
      overlay.focus.reset();
      expect(property("c", "object.arm.x")).toBe(30);
    });

    it("goes out of what is selected with its clip, wherever on it people click with Shift", async () => {
      const { drag, pointer, focused, property, note, timeline } = await withArm();
      const selected = () => [...timeline.getSnapshot().selection];
      const shift = { shift: true };
      // On its frame, on the handle in the middle of that, and on one of the clip.
      for (const place of [
        pointer(440, 300, shift),
        pointer(480, 270, shift),
        pointer(960, 540, shift),
      ]) {
        timeline.selectOnly("c");
        note();
        drag(place);
        expect([selected(), focused()]).toEqual([[], undefined]);
      }
      // A drag from there is one, and leaves the clip selected.
      timeline.selectOnly("c");
      note();
      drag(pointer(480, 270, shift), pointer(500, 270, shift));
      expect([selected(), property("c", "object.arm.x")]).toEqual([["c"], 40]);
      note();
      timeline.toggleMultiSelecting();
      drag(pointer(500, 270));
      expect(selected()).toEqual([]);
    });

    it("is left alone while its clip is one of several, which go as a whole", async () => {
      const context = await withArm();
      const { overlay, drag, pointer, focused, property, timeline, addClip, note, run } = context;
      run("track.add", { timeline: "main", kind: "video", id: "upper" });
      addClip("title", { track: "upper", properties: { "transform.scale": 0.1 } });
      context.set("title", { "transform.x": 700 });
      timeline.selectOnly("c");
      note();
      drag(pointer(440, 300));
      expect(focused()).toBe("object.arm");
      timeline.addToSelection("title");
      expect(focused()).toBeUndefined();
      note();
      expect(overlay.hover(pointer(440, 300))).toBe("move");
      expect(overlay.getSnapshot().hovered).toBe("body c");
      drag(pointer(440, 300), pointer(460, 300));
      expect(property("c", "object.arm.x")).toBeUndefined();
      expect([property("c", "transform.x"), property("title", "transform.x")]).toEqual([40, 740]);
      // A click still goes to what is there, as with nothing selected.
      note();
      drag(pointer(470, 300));
      expect([...timeline.getSnapshot().selection]).toEqual(["c"]);
      expect(focused()).toBe("object.arm");
    });
  });

  it("drag something in a scene that is not selected while several others are", async () => {
    const context = await withTwoScenes();
    const { handles, revision, overlay, drag, pointer, property, timeline, addClip, run } = context;
    run("track.add", { timeline: "main", kind: "video", id: "V10" });
    addClip("title", { track: "V10" });
    context.set("title", { "transform.scale": 0.1, "transform.x": 700, "transform.y": 300 });
    timeline.selectOnly("pen");
    timeline.addToSelection("title");
    overlay.hover(pointer(440, 300));
    overlay.getSnapshot();
    handles.note("c", revision, 0, frames([-100, -100, 200, 200]));
    drag(pointer(440, 300), pointer(480, 300));
    expect(property("c", "object.arm.x")).toBe(80);
    expect([...timeline.getSnapshot().selection]).toEqual(["c"]);
    expect(overlay.focus.getSnapshot()?.id).toBe("object.arm");
    expect([property("pen", "transform.x"), property("title", "transform.x")]).toEqual([-560, 700]);
  });

  it("move what a finger came down on, once the scene said what is there", async () => {
    const { handles, revision, overlay, timeline, pointer, property, show } = await withScene();
    timeline.clearSelection();
    overlay.getSnapshot();
    // The middle, where the clip gets handles of its own as it is selected.
    const middle = pointer(480, 270);
    overlay.setTouchInput(true);
    overlay.press(middle);
    overlay.getSnapshot();
    expect(handles.wanted).toEqual(["c"]);
    const spin = { kind: "rotate", id: "spin", at: [0, 0], radius: 10, bind: "turn" };
    const [arm] = frames([-100, -100, 200, 200]) as [{ handles: readonly object[] }];
    handles.note("c", revision, 0, [{ ...arm, handles: [...arm.handles, spin] }]);
    overlay.drag(pointer(482, 270));
    // Nothing is taken hold of until it moves: what is there may still turn out to be clear.
    expect(overlay.getSnapshot().dragging).toBeUndefined();
    overlay.drag(pointer(520, 270));
    expect(overlay.getSnapshot().dragging).toBe("element c object.arm");
    overlay.release(pointer(520, 270));
    expect(property("c", "object.arm.x")).toBe(80);
    expect(property("c", "object.arm.turn")).toBeUndefined();
    expect(property("c", "transform.x")).toBeUndefined();
    // Letting go without moving shows its properties as well.
    timeline.clearSelection();
    overlay.getSnapshot();
    overlay.press(middle);
    overlay.release(middle);
    expect(show).toHaveBeenLastCalledWith("c", "object.arm");
  });

  /** A scene in front of all of the other one, of which nothing is known yet, and nothing selected. */
  async function withClearInFront() {
    const context = await withTwoScenes();
    const { timeline, overlay, handles, revision } = context;
    context.set("pen", { "transform.scale": 1, "transform.x": 0, "transform.y": 0 });
    timeline.clearSelection();
    overlay.getSnapshot();
    const noteArm = () => handles.note("c", revision, 0, frames([-100, -100, 200, 200]));
    /** What the one in front shows, and that there is nothing to grab in it. */
    const notePen = (cover = CLEAR, frame = 0) => {
      handles.noteCover("pen", context.penRevision, frame, cover);
      handles.note("pen", context.penRevision, frame, []);
    };
    return { ...context, noteArm, notePen };
  }
  const CLEAR = { columns: 1, rows: 1, cells: Uint8Array.of(0) };
  const FULL = { columns: 1, rows: 1, cells: Uint8Array.of(255) };

  it("are reached through one in front that is clear there, with nothing selected", async () => {
    const context = await withClearInFront();
    const { handles, overlay, drag, pointer, property, timeline, noteArm, notePen } = context;
    overlay.hover(pointer(440, 300));
    expect(overlay.getSnapshot().hovered).toBe("body pen");
    expect(handles.wanted.toSorted()).toEqual(["c", "pen"]);
    // Something in the right half of it.
    const cover = { columns: 2, rows: 1, cells: Uint8Array.of(0, 255) };
    notePen(cover);
    noteArm();
    expect(overlay.getSnapshot().hovered).toBe("element c object.arm");
    // Off all of it and back, it shows at once, and so does the cursor.
    overlay.leave();
    overlay.getSnapshot();
    expect(overlay.hover(pointer(440, 300))).toBe("move");
    overlay.hover(pointer(500, 300));
    expect(overlay.getSnapshot().hovered).toBe("body pen");
    drag(pointer(440, 300), pointer(480, 310));
    expect([...timeline.getSnapshot().selection]).toEqual(["c"]);
    expect(property("c", "object.arm.x")).toBe(80);
    timeline.clearSelection();
    drag(pointer(600, 300));
    expect([...timeline.getSnapshot().selection]).toEqual(["pen"]);
  });

  it("are behind all of a scene that does not run, which shows where that is", async () => {
    const context = await withClearInFront();
    const { overlay, pointer, drag, timeline, noteArm, setScene, set } = context;
    const hovered = () => {
      const { scene, hovered: what } = overlay.getSnapshot();
      return [what, framedBy(scene, what)?.name];
    };
    set("pen", { "transform.scale": 0.5 });
    overlay.hover(pointer(440, 300));
    noteArm();
    // It may still turn out to be clear there.
    expect(hovered()).toEqual(["body pen", undefined]);
    setScene("pen", "opening");
    expect(hovered()).toEqual(["body pen", undefined]);
    for (const state of ["stopped", "off"] as const) {
      setScene("pen", state);
      expect(hovered()).toEqual(["body pen", "pen"]);
    }
    // There is nothing to wait for before it is taken hold of.
    overlay.press(pointer(440, 300));
    expect([...timeline.getSnapshot().selection]).toEqual(["pen"]);
    overlay.release(pointer(440, 300));
    drag(pointer(440, 300), pointer(480, 310));
    expect([...timeline.getSnapshot().selection]).toEqual(["pen"]);
  });

  it("give a scene that covers the picture a frame around what it shows there", async () => {
    const context = await withClearInFront();
    const { overlay, drag, pointer, property, timeline, noteArm, notePen } = context;
    const framed = () => framedBy(overlay.getSnapshot().scene, overlay.getSnapshot().hovered);
    overlay.hover(pointer(700, 300));
    expect(framed()).toBeUndefined();
    // A word in the last quarter of the first of two rows.
    const word = Uint8Array.of(0, 0, 0, 255, 0, 0, 0, 0);
    notePen({ columns: 4, rows: 2, cells: word });
    noteArm();
    expect(framed()).toBeUndefined();
    overlay.hover(pointer(800, 100));
    expect(framed()?.name).toBe("pen");
    expect(framed()?.corners.map(({ x, y }) => [Math.round(x), Math.round(y)])).toEqual([
      [720, 0],
      [960, 0],
      [960, 270],
      [720, 270],
    ]);
    // With the one behind selected as well, where a click used to stay on that.
    timeline.selectOnly("c");
    overlay.getSnapshot();
    overlay.hover(pointer(801, 100));
    expect(framed()?.name).toBe("pen");
    drag(pointer(800, 100));
    expect([...timeline.getSnapshot().selection]).toEqual(["pen"]);
    // Now that one has the handles, and what shows through it can still be moved right away.
    notePen({ columns: 4, rows: 2, cells: word });
    overlay.hover(pointer(440, 300));
    noteArm();
    expect(overlay.getSnapshot().hovered).toBe("element c object.arm");
    drag(pointer(440, 300), pointer(480, 310));
    expect(property("c", "object.arm.x")).toBe(80);
    expect(property("pen", "transform.x")).toBe(0);
    expect([...timeline.getSnapshot().selection]).toEqual(["c"]);
  });

  it("know a clip that is most of the picture from one that is a part of it", async () => {
    const context = await withClearInFront();
    const sizeOf = (properties: Readonly<Record<string, number>>) => {
      context.set("pen", {
        "transform.scale": 1,
        "transform.x": 0,
        "transform.y": 0,
        ...properties,
      });
      const [pen] = context.overlay.getSnapshot().scene.bodies;
      return [pen?.clip, pen?.fills, pen?.isLarge];
    };
    expect(sizeOf({})).toEqual(["pen", true, true]);
    expect(sizeOf({ "transform.y": -300 })).toEqual(["pen", false, true]);
    expect(sizeOf({ "transform.scale": 0.8 })).toEqual(["pen", false, true]);
    expect(sizeOf({ "transform.x": 1200 })).toEqual(["pen", false, false]);
    expect(sizeOf({ "transform.scale": 0.5 })).toEqual(["pen", false, false]);
  });

  it("ask again for a pointer that rests as it stops playing, on the frame it stopped at", async () => {
    const { handles, overlay, pointer, timeline, noteArm, notePen } = await withClearInFront();
    overlay.hover(pointer(440, 300));
    notePen();
    noteArm();
    timeline.togglePlayback();
    overlay.getSnapshot();
    overlay.hover(pointer(441, 300));
    expect(handles.wanted).toEqual([]);
    timeline.pause();
    timeline.seek(3);
    // Where it is clear on another frame says nothing about this one.
    expect(overlay.getSnapshot().hovered).toBe("body pen");
    expect(handles.wanted.toSorted()).toEqual(["c", "pen"]);
    notePen(CLEAR, 3);
    expect(overlay.getSnapshot().hovered).toBe("body c");
  });

  it("wait for what is behind a finger, until it moves or goes up", async () => {
    const context = await withClearInFront();
    const { handles, overlay, pointer, property, timeline, noteArm, notePen } = context;
    overlay.setTouchInput(true);
    const selected = () => [...timeline.getSnapshot().selection];
    const answer = () => {
      expect(handles.wanted.toSorted()).toEqual(["c", "pen"]);
      notePen();
      noteArm();
    };
    overlay.press(pointer(440, 300));
    expect(selected()).toEqual([]);
    answer();
    overlay.drag(pointer(480, 300));
    expect(selected()).toEqual(["c"]);
    overlay.release(pointer(480, 300));
    expect(property("c", "object.arm.x")).toBe(80);
    expect(property("pen", "transform.x")).toBe(0);
  });

  it("wait for what is behind a finger that only taps", async () => {
    const context = await withClearInFront();
    const { overlay, pointer, timeline, show, noteArm, notePen } = context;
    overlay.setTouchInput(true);
    overlay.press(pointer(440, 300));
    notePen();
    noteArm();
    overlay.release(pointer(440, 300));
    expect([...timeline.getSnapshot().selection]).toEqual(["c"]);
    expect(show).toHaveBeenLastCalledWith("c", "object.arm");
  });

  describe("with a click that is over before the scenes have said what is there", () => {
    async function clicked({ touch = false } = {}) {
      const context = await withClearInFront();
      const { overlay, pointer, timeline, noteArm, notePen } = context;
      const selected = () => [...timeline.getSnapshot().selection];
      const answer = () => {
        notePen();
        noteArm();
      };
      const click = (x: number, y: number) => {
        if (!touch) overlay.hover(pointer(x, y));
        overlay.press(pointer(x, y));
        overlay.release(pointer(x, y));
        // As the browser says it: the pointer is let go, and a finger is gone.
        overlay.cancel();
        if (touch) overlay.leave();
        overlay.getSnapshot();
      };
      overlay.setTouchInput(touch);
      vi.useFakeTimers();
      return { ...context, selected, answer, click };
    }
    afterEach(() => vi.useRealTimers());

    it.each([{ touch: true }, { touch: false }])("take it once they have, %o", async (options) => {
      const { click, selected, answer, show } = await clicked(options);
      click(440, 300);
      expect(selected()).toEqual([]);
      vi.advanceTimersByTime(200);
      answer();
      expect(selected()).toEqual(["c"]);
      expect(show).toHaveBeenLastCalledWith("c", "object.arm");
      // Once is enough.
      vi.runAllTimers();
      expect(selected()).toEqual(["c"]);
    });

    it.each([
      { says: "pen", said: frames([-100, -100, 200, 200]) },
      { says: "c", said: [] },
    ])("ask one in front that shows nothing there as well, which gives $says", async (options) => {
      const { click, selected, noteArm, handles, revision, penRevision, show } = await clicked();
      const { says, said } = options;
      handles.want(["c", "pen"]);
      handles.noteCover("pen", penRevision, 0, CLEAR);
      handles.noteCover("c", revision, 0, FULL);
      noteArm();
      click(440, 300);
      expect(selected()).toEqual([]);
      handles.note("pen", penRevision, 0, said);
      expect(selected()).toEqual([says]);
      expect(show).toHaveBeenLastCalledWith(says, "object.arm");
      expect(vi.getTimerCount()).toBe(0);
    });

    it.each([
      { said: [], takes: [] },
      { said: frames([-100, -100, 200, 200]), takes: ["c"] },
    ])("wait where nothing shows as well, as between two letters, %o", async ({ said, takes }) => {
      const { click, selected, handles, revision, set, timeline } = await clicked();
      set("pen", { "transform.scale": 0.1, "transform.x": 800 });
      timeline.selectOnly("pen");
      handles.want(["c"]);
      handles.noteCover("c", revision, 0, CLEAR);
      click(440, 300);
      // As anywhere else where nothing shows, until something turns up there.
      expect(selected()).toEqual([]);
      handles.note("c", revision, 0, said);
      expect(selected()).toEqual(takes);
      expect(vi.getTimerCount()).toBe(0);
    });

    it("show what was clicked in the one they took hold of at once", async () => {
      const { click, selected, noteArm, handles, revision, show, notePen } = await clicked();
      handles.want(["c", "pen"]);
      notePen();
      handles.noteCover("c", revision, 0, FULL);
      click(440, 300);
      expect(selected()).toEqual(["c"]);
      expect(show).not.toHaveBeenCalled();
      vi.advanceTimersByTime(200);
      noteArm();
      expect(show).toHaveBeenLastCalledWith("c", "object.arm");
      vi.runAllTimers();
      expect(show).toHaveBeenCalledTimes(1);
      expect(selected()).toEqual(["c"]);
    });

    it.each([{ touch: true }, { touch: false }])(
      "show it behind one that is clear there, wherever the pointer has gone, %o",
      async (options) => {
        const context = await clicked(options);
        const { click, selected, answer, timeline, overlay, pointer, show, set } = context;
        // Its frame shows, so that it is not one that is all over the picture.
        set("pen", { "transform.scale": 0.8 });
        timeline.selectOnly("c");
        click(440, 300);
        if (!options.touch) overlay.hover(pointer(-50, 300));
        overlay.getSnapshot();
        vi.advanceTimersByTime(200);
        answer();
        expect(selected()).toEqual(["c"]);
        expect(show).toHaveBeenLastCalledWith("c", "object.arm");
        vi.runAllTimers();
        expect(selected()).toEqual(["c"]);
        expect(show).toHaveBeenCalledTimes(1);
      },
    );

    it("take the one in front without an answer", async () => {
      const { click, selected, overlay } = await clicked({ touch: true });
      click(440, 300);
      vi.advanceTimersByTime(499);
      expect(selected()).toEqual([]);
      vi.advanceTimersByTime(1);
      expect(selected()).toEqual(["pen"]);
      expect(overlay.isDragging).toBe(false);
    });

    it("ask for it also when the pointer has gone on", async () => {
      const { click, selected, answer, overlay, pointer, handles } = await clicked();
      click(440, 300);
      overlay.hover(pointer(-50, 300));
      overlay.getSnapshot();
      expect(handles.wanted.toSorted()).toEqual(["c", "pen"]);
      answer();
      expect(selected()).toEqual(["c"]);
      overlay.getSnapshot();
      expect(handles.wanted).toEqual(["c"]);
    });

    it("leave it at what people do next", async () => {
      const { click, selected, answer, timeline, overlay, pointer } = await clicked();
      click(440, 300);
      timeline.selectOnly("pen");
      timeline.clearSelection();
      answer();
      vi.runAllTimers();
      expect(selected()).toEqual([]);
      timeline.seek(3);
      click(440, 300);
      timeline.seek(4);
      vi.runAllTimers();
      expect(selected()).toEqual([]);
      click(440, 300);
      overlay.press(pointer(-50, 300));
      vi.runAllTimers();
      expect(selected()).toEqual([]);
      overlay.release(pointer(-50, 300));
    });

    it("count both clicks of a double click by what is known then", async () => {
      const { click, selected, overlay, pointer } = await clicked();
      click(440, 300);
      click(440, 300);
      overlay.doubleClick(pointer(440, 300));
      expect(selected()).toEqual(["pen"]);
      vi.runAllTimers();
      expect(selected()).toEqual(["pen"]);
    });
  });

  it("count a finger where it is, wherever a mouse was left", async () => {
    const context = await withClearInFront();
    const { handles, overlay, pointer, property, noteArm, notePen } = context;
    overlay.hover(pointer(-50, 300));
    overlay.setTouchInput(true);
    overlay.press(pointer(440, 300));
    overlay.getSnapshot();
    expect(handles.wanted.toSorted()).toEqual(["c", "pen"]);
    notePen();
    noteArm();
    overlay.drag(pointer(480, 300));
    overlay.release(pointer(480, 300));
    expect(property("c", "object.arm.x")).toBe(80);
    expect(property("pen", "transform.x")).toBe(0);
    // Nothing is under it once it is gone.
    expect(overlay.getSnapshot().hovered).toBeUndefined();
  });

  describe("with a drag that begins before the scenes have said what is there", () => {
    async function dragged(options: Parameters<typeof withScene>[0] = {}) {
      const context = await withScene(options);
      const { handles, revision, overlay, pointer, property, timeline, writer } = context;
      // It has been there for a while, on another frame.
      handles.noteCover("c", revision, 60, FULL);
      timeline.clearSelection();
      overlay.getSnapshot();
      vi.useFakeTimers();
      /** Presses, and goes 40 pixels to the right. */
      const begin = () => {
        overlay.press(pointer(440, 300));
        overlay.drag(pointer(470, 300));
        overlay.drag(pointer(480, 300));
      };
      const answer = () => {
        overlay.getSnapshot();
        handles.note("c", revision, timeline.shownFrame, frames([-100, -100, 200, 200]));
      };
      /** What it shows on the way. */
      const shown = () => writer.getPreviewed().size;
      const moved = () => [property("c", "object.arm.x"), property("c", "transform.x")];
      return { ...context, begin, answer, shown, moved };
    }
    afterEach(() => vi.useRealTimers());

    it("go on from where the pointer is once they have", async () => {
      const { begin, answer, shown, moved, overlay, pointer } = await dragged();
      begin();
      vi.advanceTimersByTime(200);
      expect(shown()).toBe(0);
      expect(overlay.getSnapshot().dragging).toBeUndefined();
      answer();
      expect(overlay.getSnapshot().dragging).toBe("element c object.arm");
      expect(shown()).toBeGreaterThan(0);
      // Later answers are about what it did.
      overlay.drag(pointer(490, 300));
      answer();
      vi.runAllTimers();
      overlay.release(pointer(490, 300));
      expect(moved()).toEqual([100, undefined]);
    });

    it.each([{ selected: false }, { selected: true }])(
      "go by what they have said, also before the page has looked at it, %o",
      async ({ selected }) => {
        const told: (() => void)[] = [];
        const schedule = (run: () => void) => (told.push(run), () => {});
        const context = await dragged({ schedule });
        const { begin, answer, moved, overlay, pointer, timeline, session, show } = context;
        const { handles, revision } = context;
        const look = () => {
          for (const run of told.splice(0)) run();
        };
        /** Presses on a frame that nothing is known of yet, which then says where it is clear. */
        const beginOn = (second: number, press: () => void) => {
          if (moved()[0] !== undefined) session.store?.undo();
          timeline.seek(second);
          if (selected) timeline.selectOnly("c");
          else timeline.clearSelection();
          overlay.getSnapshot();
          press();
          handles.noteCover("c", revision, timeline.shownFrame, FULL);
          look();
          answer();
          expect(told).toHaveLength(1);
        };
        beginOn(1, begin);
        overlay.drag(pointer(490, 300));
        expect(overlay.getSnapshot().dragging).toBe("element c object.arm");
        look();
        overlay.release(pointer(490, 300));
        expect(moved()).toEqual([100, undefined]);
        // The same where it goes up in between, moved or not.
        beginOn(2, begin);
        overlay.release(pointer(490, 300));
        expect(moved()).toEqual([100, undefined]);
        look();
        beginOn(3, () => overlay.press(pointer(440, 300)));
        overlay.release(pointer(440, 300));
        expect(show).toHaveBeenLastCalledWith("c", "object.arm");
        expect(moved()).toEqual([undefined, undefined]);
      },
    );

    it("do so in the scene of the clip with handles as well", async () => {
      const { begin, answer, moved, overlay, pointer, timeline } = await dragged();
      timeline.selectOnly("c");
      overlay.getSnapshot();
      begin();
      answer();
      overlay.release(pointer(480, 300));
      expect(moved()).toEqual([80, undefined]);
    });

    it("wait for what is in the one that is not clear there", async () => {
      const { begin, answer, shown, moved, handles, revision, overlay, pointer } = await dragged();
      begin();
      handles.noteCover("c", revision, 0, FULL);
      expect(shown()).toBe(0);
      answer();
      overlay.release(pointer(480, 300));
      expect(moved()).toEqual([80, undefined]);
    });

    it("wait for what is behind the clip with handles too, where that is clear", async () => {
      const context = await withClearInFront();
      const { handles, revision, overlay, pointer, property, timeline } = context;
      vi.useFakeTimers();
      timeline.selectOnly("pen");
      overlay.hover(pointer(440, 300));
      overlay.getSnapshot();
      context.notePen();
      // Something all over the picture, which leaves the drag to the clip with handles.
      handles.noteCover("c", revision, 0, FULL);
      overlay.press(pointer(440, 300));
      overlay.drag(pointer(480, 300));
      expect(overlay.getSnapshot().dragging).toBeUndefined();
      context.noteArm();
      expect(overlay.getSnapshot().dragging).toBe("element c object.arm");
      overlay.release(pointer(480, 300));
      expect([property("c", "object.arm.x"), property("pen", "transform.x")]).toEqual([80, 0]);
      expect(vi.getTimerCount()).toBe(0);
    });

    it.each([
      { known: "before", held: true },
      { known: "before", held: false },
      { known: "since", held: true },
      { known: "since", held: false },
    ])("wait where nothing shows as well, %o", async ({ known, held }) => {
      const { begin, answer, moved, overlay, pointer, handles, revision } = await dragged();
      overlay.hover(pointer(440, 300));
      overlay.getSnapshot();
      if (known === "before") handles.noteCover("c", revision, 0, CLEAR);
      begin();
      if (!held) overlay.release(pointer(480, 300));
      if (known === "since") handles.noteCover("c", revision, 0, CLEAR);
      vi.advanceTimersByTime(200);
      answer();
      if (held) overlay.release(pointer(480, 300));
      expect(moved()).toEqual([80, undefined]);
      expect(vi.getTimerCount()).toBe(0);
    });

    it("move the selected clip where they say nothing", async () => {
      const { begin, shown, moved, overlay, pointer, answer, timeline } = await dragged();
      timeline.selectOnly("c");
      overlay.getSnapshot();
      begin();
      vi.advanceTimersByTime(499);
      expect(shown()).toBe(0);
      vi.advanceTimersByTime(1);
      expect(overlay.getSnapshot().dragging).toBe("body c");
      // Too late for this one.
      answer();
      overlay.drag(pointer(490, 300));
      overlay.release(pointer(490, 300));
      expect(moved()).toEqual([undefined, 100]);
    });

    it("draw a frame to select with where they say nothing, on one that nobody selected", async () => {
      const { begin, shown, moved, overlay, pointer, timeline } = await dragged();
      begin();
      vi.advanceTimersByTime(499);
      expect(overlay.getSnapshot().marquee).toBeUndefined();
      vi.advanceTimersByTime(1);
      const frame = { x: 440, y: 300, width: 40, height: 0 };
      expect(overlay.getSnapshot().marquee).toMatchObject({ frame, caught: [] });
      expect(shown()).toBe(0);
      overlay.release(pointer(490, 300));
      vi.runAllTimers();
      expect(moved()).toEqual([undefined, undefined]);
      expect(timeline.getSnapshot().selection.size).toBe(0);
    });

    it("count when they were over by then", async () => {
      const { begin, answer, moved, overlay, pointer, session, timeline } = await dragged();
      begin();
      overlay.release(pointer(490, 300));
      // As the browser says it: the pointer is let go.
      overlay.cancel();
      expect(moved()).toEqual([undefined, undefined]);
      answer();
      expect(moved()).toEqual([100, undefined]);
      expect(overlay.isDragging).toBe(false);
      expect([...timeline.getSnapshot().selection]).toEqual(["c"]);
      vi.runAllTimers();
      session.store?.undo();
      expect(moved()).toEqual([undefined, undefined]);
    });

    it("count by what is known then when they were over and nothing was said", async () => {
      const { begin, moved, overlay, pointer, timeline } = await dragged();
      timeline.selectOnly("c");
      overlay.getSnapshot();
      begin();
      overlay.release(pointer(490, 300));
      overlay.cancel();
      vi.advanceTimersByTime(500);
      expect(moved()).toEqual([undefined, 100]);
      expect(overlay.isDragging).toBe(false);
    });

    it.each([{ held: true }, { held: false }])(
      "never take a handle that shows only since, %o",
      async ({ held }) => {
        for (const selected of [true, false]) {
          const context = await dragged();
          const { begin, moved, overlay, pointer, timeline, handles, revision } = context;
          const { property } = context;
          if (selected) timeline.selectOnly("c");
          overlay.getSnapshot();
          // The middle of the picture is where the one that turns the arm is going to be.
          const at = (x: number) => pointer(x, 270);
          overlay.press(at(530));
          overlay.drag(at(570));
          if (!held) overlay.release(at(570));
          overlay.getSnapshot();
          handles.noteCover("c", revision, 0, FULL);
          handles.note("c", revision, 0, raw);
          if (held) overlay.release(at(570));
          // On one that nobody selected it draws a frame to select with.
          expect(moved()).toEqual([undefined, selected ? 80 : undefined]);
          expect(property("c", "object.arm.turn")).toBeUndefined();
          timeline.selectOnly("c");
          overlay.getSnapshot();
          // Once it shows, that is what is there.
          begin();
          overlay.cancel();
          // The clip went 40 pixels along where it was dragged.
          const middle = selected ? 520 : 480;
          overlay.press(at(middle + 50));
          overlay.drag(pointer(middle, 320));
          overlay.release(pointer(middle, 320));
          expect(property("c", "object.arm.turn")).toBeCloseTo(90, 6);
        }
      },
    );

    it.each([
      { held: true, state: "opening" as const },
      { held: false, state: "opening" as const },
      { held: true, state: "retrying" as const },
    ])("wait for a scene that is not there yet for as long as it takes, %o", async (options) => {
      const { begin, answer, shown, moved, overlay, pointer, setScene } = await dragged();
      const { held, state } = options;
      setScene("c", state);
      begin();
      if (!held) overlay.release(pointer(480, 300));
      vi.advanceTimersByTime(9900);
      expect([shown(), ...moved()]).toEqual([0, undefined, undefined]);
      // From then on it has as long as any other one.
      setScene("c", "ready");
      vi.advanceTimersByTime(499);
      expect([shown(), ...moved()]).toEqual([0, undefined, undefined]);
      answer();
      if (held) overlay.release(pointer(480, 300));
      expect(moved()).toEqual([80, undefined]);
      vi.runAllTimers();
      expect(moved()).toEqual([80, undefined]);
    });

    it.each([{ before: undefined }, { before: "code before" }])(
      "wait for the first picture of the code that a scene has now, however long that takes, %o",
      async ({ before }) => {
        for (const held of [true, false]) {
          const context = await dragged();
          const { begin, answer, shown, moved, overlay, pointer, handles, revision } = context;
          begin();
          handles.noteCover("c", before ?? revision, 0, before && FULL);
          if (!held) overlay.release(pointer(480, 300));
          vi.advanceTimersByTime(2900);
          expect([shown(), ...moved()]).toEqual([0, undefined, undefined]);
          handles.noteCover("c", revision, 0, FULL);
          // It has as long from then on as any other one.
          vi.advanceTimersByTime(499);
          expect([shown(), ...moved()]).toEqual([0, undefined, undefined]);
          answer();
          if (held) overlay.release(pointer(480, 300));
          expect(moved()).toEqual([80, undefined]);
          expect(vi.getTimerCount()).toBe(0);
        }
      },
    );

    // What it registered goes by a message of its own, which can come after its picture.
    it.each([{ held: true }, { held: false }])(
      "wait for what the scene registered as well, without which its places mean nothing, %o",
      async ({ held }) => {
        const context = await dragged();
        const { begin, answer, shown, moved, overlay, pointer, setRegistration } = context;
        const { handles, revision } = context;
        setRegistration(undefined);
        begin();
        if (!held) overlay.release(pointer(480, 300));
        answer();
        handles.noteCover("c", revision, 0, FULL);
        expect([shown(), ...moved()]).toEqual([0, undefined, undefined]);
        // At once, without another answer.
        setRegistration(ARM);
        if (held) overlay.release(pointer(480, 300));
        expect(moved()).toEqual([80, undefined]);
        expect(vi.getTimerCount()).toBe(0);
      },
    );

    it("move the clip in the end where it never opens", async () => {
      const { begin, moved, overlay, setScene, timeline } = await dragged();
      timeline.selectOnly("c");
      overlay.getSnapshot();
      setScene("c", "opening");
      begin();
      vi.advanceTimersByTime(20_000);
      expect(overlay.getSnapshot().dragging).toBeUndefined();
      vi.advanceTimersByTime(500);
      expect(overlay.getSnapshot().dragging).toBe("body c");
      overlay.cancel();
      expect(moved()).toEqual([undefined, undefined]);
      expect(vi.getTimerCount()).toBe(0);
    });

    it.each(["ready", "stopped"] as const)(
      "move the clip where a scene that was opening says nothing, then %s",
      async (state) => {
        const { begin, moved, overlay, pointer, setScene, timeline } = await dragged();
        timeline.selectOnly("c");
        overlay.getSnapshot();
        setScene("c", "opening");
        begin();
        overlay.release(pointer(480, 300));
        vi.advanceTimersByTime(3000);
        setScene("c", state);
        vi.advanceTimersByTime(1000);
        expect(moved()).toEqual([undefined, 80]);
        expect(vi.getTimerCount()).toBe(0);
      },
    );

    it.each(["is changed", "is being changed"])(
      "give way where a value %s before the scene is there",
      async (how) => {
        const context = await dragged();
        const { begin, answer, moved, overlay, pointer, setScene, set, writer } = context;
        setScene("c", "opening");
        begin();
        overlay.release(pointer(480, 300));
        expect(overlay.undoesFirst).toBe(true);
        if (how === "is changed") set("c", { "transform.x": 500 });
        else {
          writer.preview([{ owner: { clip: "c" }, path: "transform.x", op: "set", value: 500 }]);
        }
        expect(overlay.undoesFirst).toBe(false);
        setScene("c", "ready");
        answer();
        vi.runAllTimers();
        writer.cancel();
        expect(moved()).toEqual([undefined, how === "is changed" ? 500 : undefined]);
      },
    );

    it("stay for the scene while AI goes on", async () => {
      const { begin, answer, moved, overlay, pointer, setScene, store } = await dragged();
      setScene("c", "opening");
      begin();
      overlay.release(pointer(480, 300));
      const edits = [{ owner: { clip: "c" }, path: "opacity", op: "set", value: 0.5 }];
      const call = { type: "property.edit", params: { timeline: "main", edits } };
      expect(store.execute(call, { origin: "ai:task" }).ok).toBe(true);
      expect(overlay.undoesFirst).toBe(true);
      setScene("c", "ready");
      answer();
      expect(moved()).toEqual([80, undefined]);
    });

    it("go back before anything else does", async () => {
      const { begin, answer, moved, overlay, pointer, timeline } = await dragged();
      expect([overlay.undoesFirst, overlay.undo()]).toEqual([false, false]);
      begin();
      // In somebody's hands it is not over yet: that is what Esc is for.
      expect([overlay.undoesFirst, overlay.undo()]).toEqual([false, false]);
      overlay.release(pointer(480, 300));
      expect(overlay.undoesFirst).toBe(true);
      expect(overlay.undo()).toBe(true);
      expect([overlay.undoesFirst, overlay.undo()]).toEqual([false, false]);
      answer();
      vi.runAllTimers();
      expect(moved()).toEqual([undefined, undefined]);
      // A click changes nothing that could go back.
      timeline.seek(2);
      timeline.clearSelection();
      overlay.getSnapshot();
      overlay.press(pointer(440, 300));
      overlay.release(pointer(440, 300));
      expect([overlay.undoesFirst, overlay.undo()]).toEqual([false, false]);
      vi.runAllTimers();
      expect([...timeline.getSnapshot().selection]).toEqual(["c"]);
    });

    it("leave undoing to what was before one that began where nothing shows", async () => {
      const { begin, answer, moved, overlay, pointer, handles, revision } = await dragged();
      overlay.hover(pointer(440, 300));
      overlay.getSnapshot();
      handles.noteCover("c", revision, 0, CLEAR);
      begin();
      overlay.release(pointer(480, 300));
      expect(vi.getTimerCount()).toBe(1);
      expect([overlay.undoesFirst, overlay.undo()]).toEqual([false, false]);
      expect(vi.getTimerCount()).toBe(0);
      answer();
      expect(moved()).toEqual([undefined, undefined]);
    });

    it("leave it at what people do next", async () => {
      const context = await dragged();
      const { begin, answer, shown, moved, overlay, pointer, timeline, handles, revision } =
        context;
      begin();
      overlay.cancel();
      answer();
      vi.runAllTimers();
      expect([shown(), ...moved()]).toEqual([0, undefined, undefined]);
      timeline.seek(3);
      begin();
      timeline.seek(4);
      vi.runAllTimers();
      expect(overlay.isDragging).toBe(false);
      begin();
      overlay.release(pointer(480, 300));
      timeline.seek(5);
      vi.runAllTimers();
      expect([shown(), ...moved()]).toEqual([0, undefined, undefined]);
      // The same of one that is selected, which it took hold of at once.
      timeline.selectOnly("c");
      overlay.getSnapshot();
      handles.noteCover("c", revision, timeline.shownFrame, FULL);
      begin();
      expect(overlay.getSnapshot().dragging).toBe("body c");
      overlay.release(pointer(480, 300));
      timeline.seek(6);
      expect(overlay.getSnapshot().dragging).toBeUndefined();
      vi.runAllTimers();
      expect([shown(), ...moved()]).toEqual([0, undefined, undefined]);
    });
  });

  it("say whether they scale both directions alike anyway", async () => {
    const { handles, revision, grip } = await withScene();
    const scale = { kind: "scale", at: [50, 50], center: [0, 0] };
    const uniform = { ...scale, id: "one", bind: "x" };
    const both = { ...scale, id: "two", bind: { x: "x", y: "turn" } };
    handles.note("c", revision, 0, [{ object: "arm", handles: [uniform, both] }]);
    expect(grip("c object arm one").isUniform).toBe(true);
    expect(grip("c object arm two").isUniform).toBe(false);
  });

  it("are known of the clip under the pointer before it is selected", async () => {
    const context = await withScene();
    const { handles, revision, overlay, drag, pointer, property, show, timeline } = context;
    timeline.clearSelection();
    overlay.getSnapshot();
    expect(handles.wanted).toEqual([]);
    expect(overlay.hover(pointer(440, 300))).toBe("default");
    overlay.getSnapshot();
    expect(handles.wanted).toEqual(["c"]);
    handles.note("c", revision, 0, frames([-100, -100, 200, 200]));
    // Without the pointer moving again. Only what it is on shows, and nothing to grab.
    const { hovered, scene } = overlay.getSnapshot();
    expect(hovered).toBe("element c object.arm");
    expect(scene).toMatchObject({ grips: [], elements: [], ahead: [{ id: "object.arm" }] });
    drag(pointer(440, 300), pointer(480, 310));
    expect(property("c", "object.arm.x")).toBe(80);
    expect(property("c", "transform.x")).toBeUndefined();
    expect([...timeline.getSnapshot().selection]).toEqual(["c"]);
    timeline.clearSelection();
    overlay.hover(pointer(480, 310));
    overlay.getSnapshot();
    handles.note("c", revision, 0, frames([-20, -100, 200, 200]));
    drag(pointer(480, 310));
    expect([...timeline.getSnapshot().selection]).toEqual(["c"]);
    expect(show).toHaveBeenLastCalledWith("c", "object.arm");
    timeline.clearSelection();
    overlay.leave();
    overlay.getSnapshot();
    expect(handles.wanted).toEqual([]);
  });

  it("turn what a rotate handle binds by how far it went around", async () => {
    const { handles, revision, drag, pointer, property } = await withScene();
    handles.note("c", revision, 0, raw);
    drag(
      pointer(530, 270),
      pointer(480 + 50 * Math.SQRT1_2, 270 + 50 * Math.SQRT1_2),
      pointer(480, 320),
    );
    expect(property("c", "object.arm.turn")).toBeCloseTo(90, 6);
  });

  it("are only there for the frame and the state of the scene they were said of", async () => {
    const { handles, revision, grips } = await withScene();
    const objectGrips = () => grips().filter(({ role }) => role === "object");
    handles.note("c", revision, 3, raw);
    expect(objectGrips()).toEqual([]);
    handles.note("c", "another", 0, raw);
    expect(objectGrips()).toEqual([]);
    handles.note("c", revision, 0, raw);
    expect(objectGrips()).toHaveLength(2);
  });

  it("are not there before the scene registered its objects", async () => {
    const { handles, revision, grips, setRegistration } = await withScene();
    setRegistration(undefined);
    handles.note("c", revision, 0, raw);
    expect(grips().filter(({ role }) => role === "object")).toEqual([]);
  });
});

/** Where the corners of the picture of a clip are on the overlay, at frames of the timeline. */
function cornersAt(
  context: Awaited<ReturnType<typeof setup>>,
  clip: string,
  frames: readonly number[],
): (readonly { readonly x: number; readonly y: number }[])[] {
  const { timeline, grip } = context;
  const was = timeline.frame;
  const found = frames.map((frame) => {
    timeline.seek(frame);
    return ["nw", "ne", "se", "sw"].map((side) => grip(`${clip} scale ${side}`).at);
  });
  timeline.seek(was);
  return found;
}

const expectSamePlaces = (
  after: readonly (readonly { readonly x: number; readonly y: number }[])[],
  before: readonly (readonly { readonly x: number; readonly y: number }[])[],
) => {
  after.forEach((corners, frame) =>
    corners.forEach((corner, index) => {
      const wanted = before[frame]?.[index] as { x: number; y: number };
      expect(Math.abs(corner.x - wanted.x), `frame ${frame} corner ${index} x`).toBeLessThan(0.01);
      expect(Math.abs(corner.y - wanted.y), `frame ${frame} corner ${index} y`).toBeLessThan(0.01);
    }),
  );
};

const FRAMES = [0, 10, 30, 45, 60, 75, 110];

describe("where AI is", () => {
  const corners = (mark: { corners: readonly { x: number; y: number }[] } | undefined) =>
    mark?.corners.map(({ x, y }) => [Math.round(x), Math.round(y)]);

  it("is marked around the clip, not while it plays, and not once people went on", async () => {
    const { addClip, setAi, aiMarks, timeline, set } = await setup();
    addClip("c");
    set("c", { "transform.scale": 0.5 });
    setAi({ c: { doing: "changing" } });
    expect(aiMarks()).toHaveLength(1);
    expect(corners(aiMarks()[0])).toEqual([
      [240, 135],
      [720, 135],
      [720, 405],
      [240, 405],
    ]);
    timeline.togglePlayback();
    expect(aiMarks()).toEqual([]);
    timeline.pause();
    setAi({ c: { changed: true } });
    expect(aiMarks()).toHaveLength(1);
    setAi({ c: { changed: true } }, true);
    expect(aiMarks()).toEqual([]);
    // What it does now shows all the same.
    setAi({ c: { doing: "looking", changed: true } }, true);
    expect(aiMarks()).toHaveLength(1);
  });

  it("is only on what the playhead shows", async () => {
    const { addClip, setAi, aiMarks, timeline } = await setup();
    addClip("c");
    addClip("later", { start: "10" });
    setAi({ later: { doing: "changing" } });
    expect(aiMarks()).toEqual([]);
    timeline.seek(11 * 30);
    expect(aiMarks()).toHaveLength(1);
  });

  it("is around an element of a scene once the scene says where that is", async () => {
    const { setAi, aiMarks, elements, revision, timeline } = await withScene();
    setAi({ c: { doing: "changing", elements: ["title"] } });
    // The clip, until then.
    expect(corners(aiMarks()[0])?.[0]).toEqual([0, 0]);
    expect([...elements.wanted]).toEqual([["c", ["title"]]]);
    elements.note("c", revision, [{ id: "title", box: [960, 540, 200, 100] }]);
    expect(corners(aiMarks()[0])).toEqual([
      [480, 270],
      [580, 270],
      [580, 320],
      [480, 320],
    ]);
    // Of another state of the scene it says nothing.
    elements.note("c", "another", [{ id: "title", box: [0, 0, 1, 1] }]);
    expect(corners(aiMarks()[0])?.[2]).toEqual([960, 540]);
    timeline.togglePlayback();
    aiMarks();
    expect(elements.wanted.size).toBe(0);
    elements.note("c", revision, [{ id: "title", box: [0, 0, 1, 1] }]);
    expect(elements.of("c", revision)).toEqual([]);
  });

  it("says a mark takes nothing from the pointer", async () => {
    const { addClip, setAi, overlay } = await setup();
    addClip("c");
    const before = overlay.getSnapshot().scene.grips.length;
    setAi({ c: { doing: "changing" } });
    expect(overlay.getSnapshot().scene.grips).toHaveLength(before);
  });
});

describe("the anchor, as it is when it moves", () => {
  it("is worked out from the keys as they are now, and keeps what others did to them", async () => {
    const { addClip, inAnchorRow, edit, overlay, pointer, property } = await setup();
    addClip("c");
    inAnchorRow();
    edit(
      { owner: { clip: "c" }, path: "transform.x", op: "setKey", time: "0", value: 0 },
      { owner: { clip: "c" }, path: "transform.x", op: "setKey", time: "2", value: 100 },
    );
    overlay.press(pointer(480, 270));
    overlay.drag(pointer(430, 270, { alt: true }));
    // Somebody else, meanwhile: the key at 2 goes to 500 and holds, one at 3 comes in.
    edit(
      { owner: { clip: "c" }, path: "transform.x", op: "setKey", time: "2", value: 500 },
      { owner: { clip: "c" }, path: "transform.x", op: "setKey", time: "3", value: 900 },
      {
        owner: { clip: "c" },
        path: "transform.x",
        op: "setInterp",
        times: ["2"],
        ease: { interp: "hold" },
      },
    );
    overlay.drag(pointer(380, 270, { alt: true }));
    overlay.release(pointer(380, 270, { alt: true }));
    const keys = (property("c", "transform.x") as Animation).keys;
    expect(keys.map(({ time, value, interp }) => [time, value, interp])).toEqual([
      ["0", -200, undefined],
      ["2", 300, "hold"],
      ["3", 700, undefined],
    ]);
  });

  it("stops and says so when what it moves went away on the way", async () => {
    const { addClip, inAnchorRow, overlay, pointer, property, run, gone, writer } = await setup();
    addClip("c");
    inAnchorRow();
    overlay.press(pointer(480, 270));
    overlay.drag(pointer(430, 270, { alt: true }));
    run("clip.remove", { timeline: "main", clips: ["c"] });
    overlay.drag(pointer(380, 270, { alt: true }));
    overlay.release(pointer(380, 270, { alt: true }));
    expect(gone).toHaveBeenCalledTimes(1);
    expect(writer.getPreviewed().size).toBe(0);
    expect(property("c", "transform.anchorX")).toBeUndefined();
  });

  it("goes as far as the pointer went, wherever it was grabbed", async () => {
    const { addClip, inAnchorRow, set, drag, pointer, grip } = await setup();
    addClip("c");
    inAnchorRow();
    set("c", { "transform.scale": 0.5 });
    drag(pointer(486, 270), pointer(481, 270, { alt: true }), pointer(476, 270, { alt: true }));
    expectAt(grip("c anchor").at, 470, 270);
  });

  it("keeps the picture where it is on every frame, with keys on the anchor and none on the position", async () => {
    const context = await setup();
    const { addClip, inAnchorRow, edit, drag, pointer, property } = context;
    addClip("c");
    inAnchorRow();
    edit(
      { owner: { clip: "c" }, path: "transform.scale", op: "set", value: 0.5 },
      { owner: { clip: "c" }, path: "transform.anchorX", op: "setKey", time: "0", value: 0.3 },
      { owner: { clip: "c" }, path: "transform.anchorX", op: "setKey", time: "2", value: 0.7 },
      {
        owner: { clip: "c" },
        path: "transform.anchorX",
        op: "setInterp",
        times: ["0"],
        ease: { interp: "bezier", out: [0.4, 0], in: [0.2, 1] },
      },
    );
    context.timeline.seek(30);
    const before = cornersAt(context, "c", FRAMES);
    const anchor = context.grip("c anchor").at;
    drag(pointer(anchor.x, anchor.y), pointer(anchor.x - 70, anchor.y - 40, { alt: true }));
    expectSamePlaces(cornersAt(context, "c", FRAMES), before);
    // A key of the position for each key of the anchor, which go the same way.
    const anchorKeys = (property("c", "transform.anchorX") as Animation).keys;
    const keys = (property("c", "transform.x") as Animation).keys;
    expect(keys.map(({ time }) => time)).toEqual(anchorKeys.map(({ time }) => time));
  });

  it("keeps it on every frame of a turned clip with keys on both sides of the anchor", async () => {
    const context = await setup();
    const { addClip, inAnchorRow, edit, drag, pointer } = context;
    addClip("c");
    inAnchorRow();
    edit(
      { owner: { clip: "c" }, path: "transform.scale", op: "set", value: 0.5 },
      { owner: { clip: "c" }, path: "transform.rotation", op: "set", value: 30 },
      { owner: { clip: "c" }, path: "transform.anchorX", op: "setKey", time: "0", value: 0.2 },
      { owner: { clip: "c" }, path: "transform.anchorX", op: "setKey", time: "3", value: 0.6 },
      { owner: { clip: "c" }, path: "transform.anchorY", op: "setKey", time: "0", value: 0.5 },
      { owner: { clip: "c" }, path: "transform.anchorY", op: "setKey", time: "3", value: 0.9 },
    );
    context.timeline.seek(30);
    const before = cornersAt(context, "c", FRAMES);
    const anchor = context.grip("c anchor").at;
    drag(pointer(anchor.x, anchor.y), pointer(anchor.x + 50, anchor.y + 20, { alt: true }));
    expectSamePlaces(cornersAt(context, "c", FRAMES), before);
  });

  it("keeps it on every frame with keys on the anchor and on the position, all of them straight", async () => {
    const context = await setup();
    const { addClip, inAnchorRow, edit, drag, pointer } = context;
    addClip("c");
    inAnchorRow();
    edit(
      { owner: { clip: "c" }, path: "transform.scale", op: "set", value: 0.5 },
      { owner: { clip: "c" }, path: "transform.anchorX", op: "setKey", time: "0", value: 0.3 },
      { owner: { clip: "c" }, path: "transform.anchorX", op: "setKey", time: "2", value: 0.7 },
      { owner: { clip: "c" }, path: "transform.x", op: "setKey", time: "1/2", value: -100 },
      { owner: { clip: "c" }, path: "transform.x", op: "setKey", time: "3", value: 200 },
    );
    context.timeline.seek(30);
    const before = cornersAt(context, "c", FRAMES);
    const anchor = context.grip("c anchor").at;
    drag(pointer(anchor.x, anchor.y), pointer(anchor.x + 60, anchor.y + 25, { alt: true }));
    expectSamePlaces(cornersAt(context, "c", FRAMES), before);
  });
});

describe("the anchor, where only a key on every frame keeps the picture still", () => {
  it("writes those, and only where the anchor changed", async () => {
    const context = await setup();
    const { addClip, inAnchorRow, edit, drag, pointer, property } = context;
    addClip("c");
    inAnchorRow();
    edit(
      { owner: { clip: "c" }, path: "transform.scale", op: "set", value: 0.5 },
      { owner: { clip: "c" }, path: "transform.anchorX", op: "setKey", time: "0", value: 0.3 },
      { owner: { clip: "c" }, path: "transform.anchorX", op: "setKey", time: "2", value: 0.7 },
      {
        owner: { clip: "c" },
        path: "transform.anchorX",
        op: "setInterp",
        times: ["0"],
        ease: { interp: "bezier", out: [0.4, 0], in: [0.2, 1] },
      },
      { owner: { clip: "c" }, path: "transform.x", op: "setKey", time: "1/2", value: -100 },
      { owner: { clip: "c" }, path: "transform.x", op: "setKey", time: "3", value: 200 },
    );
    context.timeline.seek(30);
    const frames = Array.from({ length: 12 }, (_, index) => index * 10);
    const before = cornersAt(context, "c", frames);
    const anchor = context.grip("c anchor").at;
    drag(pointer(anchor.x, anchor.y), pointer(anchor.x - 40, anchor.y, { alt: true }));
    expectSamePlaces(cornersAt(context, "c", frames), before);
    const keys = (property("c", "transform.x") as Animation).keys;
    // Two seconds of frames where the anchor changed, and the key that was there after them.
    expect(keys.length).toBeLessThanOrEqual(63);
    expect(keys.at(-1)).toMatchObject({ time: "3" });
  });
});

describe("a path of many keys", () => {
  const many = async (count: number) => {
    const context = await setup();
    context.addClip("c", { duration: String(count) });
    // Most of them take the clip off the picture.
    const keys = Array.from({ length: count }, (_, index) => ({
      time: String(index),
      value: (index % 100) * 30,
    }));
    context.edit({ owner: { clip: "c" }, path: "transform.x", op: "set", value: { keys } });
    context.timeline.selectOnly("c");
    return context;
  };

  it("has handles only for the keys on the screen, and not too many of them", async () => {
    const { grips, overlay } = await many(20000);
    const keys = grips().filter(({ role }) => role === "key");
    expect(keys.length).toBeGreaterThan(0);
    expect(keys.length).toBeLessThanOrEqual(200);
    for (const { at } of keys) {
      expect(at.x).toBeGreaterThanOrEqual(-1);
      expect(at.x).toBeLessThanOrEqual(961);
    }
    expect(overlay.getSnapshot().scene.marks.some(({ kind }) => kind === "path")).toBe(true);
  });
});

describe("handles that reach another object by an older name", () => {
  const ARM_AND_LEG: Registration = {
    objects: [
      { id: "arm", aliases: ["leg"], properties: [{ path: "x", type: "number", default: 0 }] },
      { id: "leg", properties: [{ path: "x", type: "number", default: 0 }] },
    ],
    elements: [],
    complete: true,
    params: {},
  };

  async function armAndLeg(describing?: (clip: ClipState) => ClipDescription | undefined) {
    const context = await setup(describing ? { describing } : {});
    context.run("scene.add", {
      id: "s",
      manifest: { name: "场景", entry: "index.html", runtime: 1 },
      files: { "index.html": "<p>场景</p>" },
    });
    context.addClip("c", {}, { kind: "scene", scene: "s" });
    context.edit({ owner: { clip: "c" }, path: "object.leg.x", op: "set", value: 7 });
    context.setRegistration(ARM_AND_LEG);
    const revision = sceneSourceOf(context.store.getState(), "s")?.revision as string;
    context.overlay.getSnapshot();
    context.handles.note("c", revision, 0, [
      { object: "arm", handles: [{ kind: "move", id: "m", at: [0, 0], bind: { x: "x" } }] },
    ]);
    return context;
  }

  it("write their own object, since an older name that is another object counts for nothing", async () => {
    const context = await armAndLeg();
    context.drag(context.pointer(480, 270), context.pointer(520, 270));
    expect(context.property("c", "object.arm.x")).toBe(80);
    expect(context.property("c", "object.leg.x")).toBe(7);
  });

  it("are not there where what describes the clip says it is another object's", async () => {
    // As if the older name counted: the property of the arm would be where the leg has its own.
    const wrong: ClipDescription = {
      objects: [
        {
          id: "object.arm",
          properties: [{ path: "object.leg.x", type: "number", default: 0 }],
        },
      ],
      ran: "complete",
    };
    const context = await armAndLeg((clip) => (clip.source.kind === "scene" ? wrong : undefined));
    expect(context.grips().filter(({ role }) => role === "object")).toEqual([]);
    context.drag(context.pointer(480, 270), context.pointer(520, 270));
    expect(context.property("c", "object.leg.x")).toBe(7);
  });
});

describe("a caption", () => {
  async function captioned() {
    const context = await setup({ textSize: { width: 400, height: 80 } });
    const { store, timeline } = context;
    const run = (type: string, params: object) => {
      const result = store.execute({ type, params: { timeline: "main", ...params } });
      if (!result.ok) throw new Error(result.error.code);
    };
    run("track.add", { id: "cap", kind: "caption" });
    const source = { kind: "text", text: "字幕" };
    run("clip.add", { track: "cap", id: "k", start: "0", duration: "4", source });
    timeline.seek(0);
    timeline.selectOnly("k");
    const main = () => store.getState().timelines["main"]!;
    const ofTrack = () => (main().tracks["cap"] as { properties?: object }).properties ?? {};
    const ofClip = () => main().clips["k"]?.properties ?? {};
    return { ...context, ofTrack, ofClip };
  }

  it("moves with all of its track, or by itself, as people chose in the properties", async () => {
    const { drag, pointer, timeline, ofTrack, ofClip } = await captioned();
    drag(pointer(480, 480), pointer(480, 430));
    expect(ofTrack()).toMatchObject({ "transform.y": -100 });
    expect(ofClip()).toEqual({});
    timeline.setCaptionScope("item");
    drag(pointer(480, 430), pointer(480, 380));
    expect(ofTrack()).toMatchObject({ "transform.y": -100 });
    expect(ofClip()).toMatchObject({ "transform.y": -200 });
    // From then on it goes its own way.
    timeline.setCaptionScope("track");
    drag(pointer(480, 380), pointer(480, 330));
    expect(ofTrack()).toMatchObject({ "transform.y": -100 });
    expect(ofClip()).toMatchObject({ "transform.y": -300 });
  });

  it.each(["track", "item"] as const)(
    "scales and turns with other clips, from the place its text has, for the %s",
    async (scope) => {
      const context = await captioned();
      const { overlay, pointer, grip, timeline, store, ofTrack, ofClip, addClip, set } = context;
      addClip("a");
      set("a", { "transform.scale": 0.25, "transform.x": -400, "transform.y": -200 });
      timeline.selectAll();
      timeline.setCaptionScope(scope);
      const shape = () => overlay.getSnapshot().scene.bodies.flatMap(({ corners }) => corners);
      const moved = (properties: object) =>
        Object.keys(properties)
          .filter((path) => path.startsWith("transform."))
          .toSorted();
      const frame = () => {
        const mark = overlay.getSnapshot().scene.marks.find(({ kind }) => kind === "group");
        return mark?.kind === "group" ? mark.corners : [];
      };
      const before = shape();
      expect(before).toHaveLength(8);
      const [nw, , se] = frame();
      if (!nw || !se) throw new Error("no frame");
      const center = { x: (nw.x + se.x) / 2, y: (nw.y + se.y) / 2 };
      const { at } = grip("group scale se");
      const half = pointer((at.x + center.x) / 2, (at.y + center.y) / 2);
      const { revision } = store;
      overlay.press(pointer(at.x, at.y));
      overlay.drag(half);
      overlay.release(half);
      for (const [index, { x, y }] of shape().entries()) {
        expect(x).toBeCloseTo((center.x + (before[index]?.x ?? 0)) / 2, 3);
        expect(y).toBeCloseTo((center.y + (before[index]?.y ?? 0)) / 2, 3);
      }
      const [written, other] = scope === "track" ? [ofTrack(), ofClip()] : [ofClip(), ofTrack()];
      expect(moved(written)).toEqual(["transform.scale", "transform.x", "transform.y"]);
      expect(moved(other)).toEqual([]);
      expect(store.revision).not.toBe(revision);
      store.undo();
      expect([moved(ofTrack()), moved(ofClip())]).toEqual([[], []]);
      expect(shape()).toEqual(before);
    },
  );
});

describe("with automatic keys on", () => {
  const timesAndValues = (value: unknown) =>
    (value as Animation).keys.map(({ time, value: v }) => [time, v]);

  it("moving a clip at one second animates it from where it was at its start", async () => {
    const { addClip, drag, pointer, property, timeline, writer, store } = await setup();
    addClip("c");
    writer.setRecording(true);
    timeline.seek(30);
    drag(pointer(480, 270), pointer(580, 270));
    expect(timesAndValues(property("c", "transform.x"))).toEqual([
      ["0", 0],
      ["1", 200],
    ]);
    // Keys only for what the drag changed.
    expect(property("c", "transform.y")).toBe(0);
    store.undo();
    expect(property("c", "transform.x")).toBeUndefined();
  });

  it("the anchor keeps the picture where it is on every frame, without keys anywhere", async () => {
    const context = await setup();
    const { addClip, inAnchorRow, set, drag, pointer, property, writer, timeline } = context;
    addClip("c");
    inAnchorRow();
    set("c", { "transform.scale": 0.5, "transform.rotation": 30 });
    writer.setRecording(true);
    timeline.seek(30);
    const before = cornersAt(context, "c", FRAMES);
    const anchor = context.grip("c anchor").at;
    drag(pointer(anchor.x, anchor.y), pointer(anchor.x - 70, anchor.y - 40, { alt: true }));
    expectSamePlaces(cornersAt(context, "c", FRAMES), before);
    expect((property("c", "transform.anchorX") as Animation).keys.map(({ time }) => time)).toEqual([
      "0",
      "1",
    ]);
  });

  it("the anchor keeps it there too with keys on one side of it only, turned", async () => {
    const context = await setup();
    const { addClip, inAnchorRow, edit, drag, pointer, writer, timeline } = context;
    addClip("c");
    inAnchorRow();
    edit(
      { owner: { clip: "c" }, path: "transform.scale", op: "set", value: 0.5 },
      { owner: { clip: "c" }, path: "transform.rotation", op: "set", value: 30 },
      { owner: { clip: "c" }, path: "transform.anchorX", op: "setKey", time: "0", value: 0.3 },
      { owner: { clip: "c" }, path: "transform.anchorX", op: "setKey", time: "2", value: 0.7 },
    );
    writer.setRecording(true);
    timeline.seek(30);
    const before = cornersAt(context, "c", FRAMES);
    const anchor = context.grip("c anchor").at;
    drag(pointer(anchor.x, anchor.y), pointer(anchor.x - 70, anchor.y - 40, { alt: true }));
    expectSamePlaces(cornersAt(context, "c", FRAMES), before);
  });

  it("the anchor moved sideways leaves what did not move alone", async () => {
    const { addClip, inAnchorRow, set, drag, pointer, property, writer, timeline, grip } =
      await setup();
    addClip("c");
    inAnchorRow();
    set("c", { "transform.scale": 0.37, "transform.rotation": 90 });
    writer.setRecording(true);
    timeline.seek(30);
    // Turned a quarter, along the width of the box is down the screen.
    const anchor = grip("c anchor").at;
    drag(pointer(anchor.x, anchor.y), pointer(anchor.x, anchor.y + 33.3, { alt: true }));
    expect((property("c", "transform.anchorX") as Animation).keys).toHaveLength(2);
    expect((property("c", "transform.y") as Animation).keys).toHaveLength(2);
    // Written as it was, as without automatic keys: no keys for what did not change.
    expect(property("c", "transform.anchorY")).toBe(0.5);
    expect(property("c", "transform.x")).toBeUndefined();
  });

  it("write one key on the first frame of a clip that starts between frames", async () => {
    const { addClip, drag, pointer, property, timeline, writer } = await setup();
    addClip("c", { start: "0.01" });
    writer.setRecording(true);
    timeline.seek(1);
    drag(pointer(480, 270), pointer(580, 270));
    expect((property("c", "transform.x") as Animation).keys.map(({ value }) => value)).toEqual([
      200,
    ]);
  });

  it("change nothing on a locked track", async () => {
    const { addClip, run, video, drag, pointer, property, writer, timeline } = await setup();
    addClip("c");
    writer.setRecording(true);
    timeline.seek(30);
    run("track.update", { timeline: "main", track: video, changes: { locked: true } });
    drag(pointer(700, 400), pointer(800, 450));
    expect(property("c", "transform.x")).toBeUndefined();
  });
});
