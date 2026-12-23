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
import { describe, expect, it, vi } from "vitest";
import { TrialSession } from "../properties/trial.ts";
import { PropertyWriter } from "../properties/writer.ts";
import type { QualitySnapshot } from "../preview/quality.ts";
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
  // Answers of scenes count right away here: the page waits for its next frame for them.
  const handles = new SceneHandles({ schedule: (run: () => void) => (run(), () => {}) });
  let registration: Registration | undefined;
  const gone = vi.fn();
  const registrations = {
    registrationOf: () => registration && { registration, exact: true },
    subscribe: () => () => {},
    getVersion: () => 0,
  };
  let presence: Partial<AiPresenceSnapshot> = {};
  const aiListeners = new Set<() => void>();
  const ai = {
    getSnapshot: () => ({ marks: new Map(), quiet: false, ...presence }) as AiPresenceSnapshot,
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
    presence = { marks: new Map(marks), quiet };
    for (const listener of aiListeners) listener();
  };
  const typing = {
    getSnapshot: () => undefined,
    getTyped: () => new Map(),
    subscribe: () => () => {},
    start: vi.fn(() => true),
  };
  const elements = new ElementBoxes();
  const aiMarks = () =>
    overlay.getSnapshot().scene.marks.flatMap((mark) => (mark.kind === "ai" ? [mark] : []));
  const overlay = new OverlayEditor({
    session,
    timeline,
    properties: writer,
    trials,
    quality: sizes,
    handles,
    ai,
    elements,
    registrations,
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
  };
  return {
    session,
    store,
    timeline,
    trials,
    writer,
    overlay,
    handles,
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
      expect.objectContaining({ kind: "outline", style: "locked" }),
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
    const { addClip, run, main, drag, pointer, property, timeline } = await setup();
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
    timeline.clearSelection();
    drag(pointer(700, 400), pointer(750, 400));
    expect([...timeline.getSnapshot().selection]).toEqual(["front"]);
    expect(property("front", "transform.x")).toBe(100);
    expect(property("back", "transform.x")).toBeUndefined();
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

async function withScene() {
  const context = await setup();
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
    expect(handles.wanted).toBe("c");
    timeline.togglePlayback();
    overlay.getSnapshot();
    expect(handles.wanted).toBeUndefined();
    timeline.pause();
    timeline.clearSelection();
    overlay.getSnapshot();
    expect(handles.wanted).toBeUndefined();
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
