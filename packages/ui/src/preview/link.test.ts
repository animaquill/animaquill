import type { MediaLibrary } from "../media/library.ts";
import type { StandIn, StandIns } from "../proxy/proxies.ts";
import {
  ProjectStore,
  orderedTracks,
  sceneSourceOf,
  type CommandCall,
  type RenderPlan,
  type SceneSource,
} from "@animaquill/core";
import type { FromCompositor, SceneStatus, ToCompositor } from "@animaquill/render";
import type { ProjectLibrary } from "@animaquill/host";
import { createProject } from "@animaquill/schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DiagnosticsRecorder } from "../diagnostics/recorder.ts";
import { freshPageGraphics } from "../graphics/page-graphics-support.ts";
import { SceneHandles } from "../overlay/scene-handles.ts";
import { SceneRegistrations } from "../properties/registrations.ts";
import type { PropertyWriter } from "../properties/writer.ts";
import type { TimelineEditor } from "../timeline/editor.ts";
import { Emitter } from "../workbench/emitter.ts";
import { editorBuiltIns } from "./built-in.ts";
import { PreviewLink } from "./link.ts";
import { PreviewFrameRate } from "./frame-rate.ts";
import { PreviewQuality } from "./quality.ts";
import { fixLength } from "../timeline/length-support.ts";
import { PreviewStatus, type PreviewMessages } from "./status.ts";

vi.mock("./built-in.ts", () => ({
  editorBuiltIns: vi.fn(() => Promise.reject(new Error("There is no network"))),
}));

type Listener = (event: { data: unknown; source: unknown; ports?: unknown[] }) => void;

let listeners: Listener[] = [];
/** What hears that there is a network again. */
let online: (() => void)[] = [];
const links: PreviewLink[] = [];

/** The page around, which people can put away. */
const tab = {
  visibilityState: "visible",
  listeners: new Set<() => void>(),
  addEventListener: (type: string, listener: () => void) => {
    if (type === "visibilitychange") tab.listeners.add(listener);
  },
  removeEventListener: (_type: string, listener: () => void) => void tab.listeners.delete(listener),
  show: (on: boolean) => {
    tab.visibilityState = on ? "visible" : "hidden";
    for (const listener of tab.listeners) listener();
  },
};

beforeEach(() => {
  listeners = [];
  online = [];
  vi.stubGlobal("addEventListener", (type: string, listener: Listener & (() => void)) => {
    if (type === "message") listeners.push(listener);
    if (type === "online") online.push(listener);
  });
  vi.stubGlobal("removeEventListener", () => {});
  tab.visibilityState = "visible";
  tab.listeners.clear();
  vi.stubGlobal("document", tab);
});

afterEach(() => {
  for (const link of links.splice(0)) link.dispose();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function setup(
  hearsFirst?: (store: ProjectStore) => void,
  {
    files = new Map<string, Blob>(),
    registrations,
    handles,
    diagnostics = new DiagnosticsRecorder("test"),
    standIns,
    onSlowVideo,
  }: {
    files?: Map<string, Blob>;
    registrations?: SceneRegistrations;
    handles?: SceneHandles;
    diagnostics?: DiagnosticsRecorder;
    standIns?: StandIns;
    onSlowVideo?: (hash: string) => void;
  } = {},
) {
  const restored: ((hash: string) => void)[] = [];
  const store = ProjectStore.create(createProject({ name: "预览" }));
  fixLength(store);
  hearsFirst?.(store);
  const main = () => store.getState().timelines["main"];
  const track = orderedTracks(main() as never).find(({ kind }) => kind === "video")?.id;
  const run = (call: CommandCall) => {
    const result = store.execute(call);
    if (!result.ok) throw new Error(`${result.error.code}: ${JSON.stringify(result.error.params)}`);
  };
  const clip = (id: string, extra = {}) =>
    run({
      type: "clip.add",
      params: {
        timeline: "main",
        track,
        id,
        start: "0",
        duration: "5",
        source: { kind: "color", color: "#ff0000" },
        ...extra,
      },
    });
  clip("c", { properties: { opacity: 0.5 } });

  const sent: ToCompositor[] = [];
  const contentWindow = { postMessage: (message: ToCompositor) => sent.push(message) };
  const frame = { contentWindow } as unknown as HTMLIFrameElement;
  const emitter = new Emitter();
  let previewed = new Map<string, Map<string, unknown>>();
  const preview = (values: Map<string, Map<string, unknown>>) => {
    previewed = values;
    emitter.emit();
  };
  const dragged = { on: new Set<string>() };
  const writer = {
    subscribe: emitter.subscribe,
    getPreviewed: () => previewed,
    draggedOn: (path: string) => (path === "text.speaking.pop" ? dragged.on : new Set()),
  } as unknown as PropertyWriter;
  const view: (() => void)[] = [];
  const clock = {
    playing: false,
    rate: 1,
    frame: 0,
    playbackStart: undefined as { frame: number; since: number; rate: number } | undefined,
    shownSince: undefined as number | undefined,
    lastFrame: undefined as number | undefined,
    held: undefined as TimelineEditor["held"],
  };
  const clockSays = new Emitter();
  const model = { id: "main", rate: { fps: 30 } };
  const timeline = {
    subscribe: clockSays.subscribe,
    subscribeView: (listener: () => void) => {
      view.push(listener);
      return () => {};
    },
    getSnapshot: () => ({ playing: clock.playing, rate: clock.rate, model }),
    model,
    get shownFrame() {
      return clock.frame;
    },
    get frame() {
      return clock.frame;
    },
    get playbackStart() {
      return clock.playbackStart;
    },
    get shownSince() {
      return clock.shownSince;
    },
    get lastFrame() {
      return clock.lastFrame;
    },
    get held() {
      return clock.held;
    },
  } as unknown as TimelineEditor;
  /** The playhead got here. */
  const tick = (to: number) => {
    clock.frame = to;
    for (const listener of view) listener();
  };
  const frameRate = new PreviewFrameRate(timeline);
  const settings = {
    load: () => Promise.resolve(undefined),
    save: () => Promise.resolve(),
    listen: () => () => {},
  };
  const quality = new PreviewQuality(settings, frameRate);
  const status = new PreviewStatus({
    problem: () => {},
    stopped: () => {},
    revisions: () => {},
    restarted: () => {},
  });
  const reports: string[] = [];
  const link = new PreviewLink(
    frame,
    timeline,
    writer,
    store,
    {
      media: () => ({ get: (id: string) => Promise.resolve(files.get(id)) }),
    } as unknown as ProjectLibrary,
    () => {},
    diagnostics,
    {
      onRestored: (listener: (hash: string) => void) => {
        restored.push(listener);
        return () => {};
      },
    } as unknown as MediaLibrary,
    status,
    { origins: ["https://scene.example"], compositor: "https://box.example", run: true },
    frameRate,
    quality,
    registrations,
    handles,
    standIns,
    onSlowVideo,
    undefined,
    {
      played: ({ from }) => reports.push(`played ${from}`),
      cannotDecode: (file) => reports.push(`cannot decode ${file}`),
      restored: (file) => reports.push(`restored ${file}`),
    },
  );
  links.push(link);
  /** The compositor says hello, with the other end of a line of its own if it has one. */
  const hello = (port?: unknown) => {
    const ports = port ? [port] : [];
    for (const listener of listeners) {
      listener({ data: { type: "ready" }, source: contentWindow, ports });
    }
  };
  const ofType = <T extends ToCompositor["type"]>(type: T) =>
    sent.filter((message): message is Extract<ToCompositor, { type: T }> => message.type === type);
  const fromCompositor = (data: FromCompositor) => {
    for (const listener of listeners) listener({ data, source: contentWindow });
  };
  const restore = (hash: string) => {
    for (const listener of restored) listener(hash);
  };
  return {
    reports,
    store,
    run,
    clip,
    restore,
    sent,
    preview,
    dragged,
    hello,
    link,
    ofType,
    clock,
    tick,
    /** Playing starts or stops, whatever `clock` says. */
    play: () => clockSays.emit(),
    frameRate,
    status,
    quality,
    contentWindow,
    frame,
    fromCompositor,
  };
}

const set = (clip: string, path: string, value: unknown) => ({
  type: "property.edit",
  params: { timeline: "main", edits: [{ owner: { clip }, path, op: "set", value }] },
});

const showing = (values: Record<string, unknown>) =>
  new Map([["c", new Map(Object.entries(values))]]);

it("gets another compositor when this one lost the graphics card", () => {
  const { hello, fromCompositor, status } = setup();
  hello();
  fromCompositor({ type: "graphics-lost" });
  expect(status.getSnapshot()).toMatchObject({ compositor: "running", generation: 1 });
});

it("has scenes send pictures from memory after compositors were cut off twice", () => {
  const { pass } = freshPageGraphics();
  try {
    const { hello, fromCompositor, ofType } = setup();
    for (let time = 0; time < 3; time += 1) {
      hello();
      fromCompositor({ type: "graphics-lost" });
      pass(5000);
    }
    expect(ofType("setup").map((message) => message.picturesInMemory)).toEqual([
      undefined,
      undefined,
      true,
    ]);
  } finally {
    vi.restoreAllMocks();
  }
});

describe("problems of a scene", () => {
  /** A scene on the timeline, with what the compositor gets to hear. */
  function withScene() {
    const context = setup();
    const noted = vi.fn<PreviewMessages["problem"]>();
    const kept: ReadonlyMap<string, string>[] = [];
    const { status, run, hello, ofType, fromCompositor } = context;
    vi.spyOn(status, "noteProblem").mockImplementation((clip, revision, problem) =>
      noted(clip, revision, problem, true),
    );
    vi.spyOn(status, "noteRevisions").mockImplementation((revisions) => kept.push(revisions));
    run({
      type: "scene.add",
      params: {
        id: "s",
        manifest: { name: "场景", entry: "index.html", runtime: 1 },
        files: { "index.html": "one" },
      },
    });
    context.clip("sc", { start: "5", source: { kind: "scene", scene: "s" } });
    hello();
    const current = () => {
      const { source } =
        ofType("plan")
          .at(-1)
          ?.plan.layers.find(({ id }) => id === "sc") ?? {};
      return (source as { revision: string }).revision;
    };
    const say = (revision: string) =>
      fromCompositor({
        type: "scene-problem",
        layer: "sc",
        revision,
        problem: { kind: "error", message: "oops", frame: 0 },
      });
    return { ...context, noted, kept, current, say };
  }

  it("get through from what the plan shows", () => {
    const { noted, current, say } = withScene();
    say(current());
    expect(noted).toHaveBeenCalledOnce();
  });

  it("stay out from a state of the scene that is on its way out", () => {
    const { noted, current, run, say } = withScene();
    const old = current();
    run({ type: "file.write", params: { path: "scenes/s/index.html", text: "two" } });
    say(old);
    expect(noted).not.toHaveBeenCalled();
    say(current());
    expect(noted).toHaveBeenCalledOnce();
  });

  it("stay out from a clip that is gone", () => {
    const { noted, fromCompositor, current } = withScene();
    const problem = { kind: "error", message: "oops", frame: 0 } as const;
    fromCompositor({ type: "scene-problem", layer: "nope", revision: current(), problem });
    expect(noted).not.toHaveBeenCalled();
  });

  it("say which code of a scene ran: once it is ready, says something, or registers", () => {
    const { status, fromCompositor, current, run, say } = withScene();
    const ran = vi.spyOn(status, "noteRan");
    // Only planned, not run.
    run({ type: "file.write", params: { path: "scenes/s/index.html", text: "two" } });
    expect(ran).not.toHaveBeenCalled();
    fromCompositor({ type: "scene-status", layer: "sc", status: { state: "opening" } });
    expect(ran).not.toHaveBeenCalled();
    const version = { scene: "s", revision: current(), params: [] };
    fromCompositor({
      type: "scene-status",
      layer: "sc",
      status: { state: "ready" },
      ran: version,
    });
    expect(ran).toHaveBeenLastCalledWith("s", current());
    say(current());
    expect(ran).toHaveBeenCalledTimes(2);
  });

  it("say which states are current with every new plan", () => {
    const { kept, current, run } = withScene();
    run({ type: "file.write", params: { path: "scenes/s/index.html", text: "two" } });
    expect(kept.at(-1)).toEqual(new Map([["sc", current()]]));
  });
});

describe("the plan", () => {
  it("goes over once, and again only when something changed", () => {
    const { run, hello, store, ofType } = setup();
    hello();
    expect(ofType("plan")).toHaveLength(1);
    store.execute({ type: "project.rename", params: { name: "别的名字" } });
    expect(ofType("plan")).toHaveLength(1);
    run(set("c", "opacity", 0.25));
    expect(ofType("plan")).toHaveLength(2);
  });

  it("goes over again when a change is taken back", () => {
    const { run, hello, store, ofType } = setup();
    hello();
    run(set("c", "opacity", 0.25));
    store.undo();
    expect(ofType("plan")).toHaveLength(3);
    expect(ofType("plan").at(-1)?.plan.layers[0]?.channels["opacity"]).toMatchObject({
      value: 0.5,
    });
  });
});

describe("the quality of the preview", () => {
  it("draws the same world on fewer pixels, and says how large it would be", () => {
    const { hello, quality, ofType } = setup();
    hello();
    const full = ofType("plan")[0]?.plan;
    if (!full) throw new Error("no plan");
    expect(quality.getSnapshot().size).toEqual({
      shown: { width: full.width, height: full.height },
      full: { width: full.width, height: full.height },
    });
    quality.choose("half");
    const half = ofType("plan")[1];
    expect(half?.plan).toEqual({
      ...full,
      width: Math.round(full.width / 2),
      height: Math.round(full.height / 2),
    });
    // The stage is the world, and that does not change: scenes capture onto fewer pixels for it.
    expect(half?.plan.stage).toEqual(full.stage);
    expect(half?.full).toEqual({ width: full.width, height: full.height });
    expect(quality.getSnapshot().size?.shown).toEqual({
      width: half?.plan.width,
      height: half?.plan.height,
    });
    quality.choose("half");
    expect(ofType("plan")).toHaveLength(2);
  });

  it("keeps what is being tried out on top of a smaller plan", () => {
    const { hello, preview, quality, ofType } = setup();
    hello();
    preview(showing({ opacity: 0.25 }));
    quality.choose("quarter");
    const sent = ofType("plan").at(-1);
    expect(sent?.plan.layers[0]?.channels["opacity"]).toMatchObject({ value: 0.25 });
    expect(sent?.settled?.layers[0]?.channels["opacity"]).toMatchObject({ value: 0.5 });
    expect(sent?.settled?.width).toBe(sent?.plan.width);
  });

  it("puts the picture where the editor says, before the first plan and at any quality", () => {
    const { hello, link, quality, sent, ofType, clock, tick } = setup();
    clock.playing = true;
    link.setViewport(1000, 700);
    expect(sent).toEqual([]);
    hello();
    const types = sent.map(({ type }) => type);
    expect(types.indexOf("view")).toBeLessThan(types.indexOf("plan"));
    expect(ofType("view")).toHaveLength(1);
    const { picture, outside } = ofType("view")[0] ?? {};
    expect(outside).toBe("#000");
    // From the middle of the frame, on whole pixels of the screen.
    expect(picture).toEqual({ x: -500, y: -281, width: 1000, height: 563 });
    tick(0);
    quality.choose("quarter");
    // A tab behind another one has no size, and comes back with the one it had.
    link.setViewport(0, 0);
    link.setViewport(1000, 700);
    expect(ofType("view")).toHaveLength(1);
    link.setViewport(500, 700);
    expect(ofType("view").at(-1)?.picture.width).toBeCloseTo(500);
    expect(ofType("plan")).toHaveLength(2);
    // One that loaded again fills its frame until it hears of it.
    hello();
    expect(ofType("view")).toHaveLength(3);
  });

  it("draws the pixels of the screen, and no more than the quality says while it plays", () => {
    vi.useFakeTimers();
    const { hello, link, quality, ofType, clock, tick } = setup();
    const widths = () => ofType("plan").map(({ plan }) => plan.width);
    link.setViewport(800, 700, 2);
    hello();
    // The picture is 800 wide there, and two pixels of the screen go into each.
    expect(widths()).toEqual([1600]);
    expect(quality.getSnapshot().size).toMatchObject({ room: 1600 / 1920, ratio: 2 });
    expect(ofType("plan")[0]).not.toHaveProperty("moving");
    quality.choose("half");
    // It looks the same. How large it will be tells what to have ready for playing.
    expect(widths()).toEqual([1600, 1600]);
    expect(ofType("plan").at(-1)).toMatchObject({ moving: { width: 960, height: 540 } });
    clock.playing = true;
    tick(0);
    expect(widths()).toEqual([1600, 1600, 960]);
    expect(ofType("plan").at(-1)).toMatchObject({ still: { width: 1600, height: 900 } });
    expect(ofType("plan").at(-1)).not.toHaveProperty("moving");
    clock.playing = false;
    tick(10);
    vi.advanceTimersByTime(149);
    expect(widths()).toEqual([1600, 1600, 960]);
    vi.advanceTimersByTime(1);
    expect(widths()).toEqual([1600, 1600, 960, 1600]);
    expect(ofType("plan").at(-1)).toMatchObject({ moving: { width: 960, height: 540 } });
    expect(ofType("plan").at(-1)).not.toHaveProperty("still");
  });

  it("draws a drag of a handle or a slider as it plays, and is sharp once it stays or lets go", () => {
    vi.useFakeTimers();
    const { hello, link, quality, preview, ofType } = setup();
    const last = () => ofType("plan").at(-1)?.plan;
    link.setViewport(1600, 900);
    hello();
    const drag = (value: number) => {
      vi.advanceTimersByTime(20);
      preview(showing({ "transform.x": value }));
    };
    // With all pixels it is the same picture either way.
    drag(1);
    drag(2);
    expect(ofType("plan")).toHaveLength(1);
    preview(new Map());
    vi.advanceTimersByTime(200);
    quality.choose("quarter");
    // One new value is no drag yet.
    drag(3);
    expect(last()?.width).toBe(1600);
    drag(4);
    expect(last()?.width).toBe(480);
    expect(last()?.layers[0]?.channels["transform.x"]).toMatchObject({ value: 4 });
    drag(5);
    expect(ofType("channels").at(-1)?.channels).toMatchObject({ "transform.x": { value: 5 } });
    vi.advanceTimersByTime(150);
    expect(last()?.width).toBe(1600);
    drag(6);
    drag(7);
    expect(last()?.width).toBe(480);
    preview(new Map());
    expect(last()?.width).toBe(480);
    vi.advanceTimersByTime(150);
    expect(last()?.width).toBe(1600);
  });

  it("stays as sharp as it is for a drag that changes nothing on the picture", () => {
    vi.useFakeTimers();
    const { hello, link, quality, preview, ofType } = setup();
    link.setViewport(1600, 900);
    hello();
    quality.choose("quarter");
    const before = ofType("plan").length;
    // Of the clip, of its sound, and of an effect of its sound.
    for (const path of ["audio.volume", "audio.pan", "effect.echo.time"]) {
      for (const value of [1, 2, 3]) {
        vi.advanceTimersByTime(20);
        preview(showing({ opacity: 0.3, [path]: value }));
      }
      vi.advanceTimersByTime(200);
    }
    expect(ofType("plan")).toHaveLength(before);
  });

  it("stays as large as it is for a drag where nobody lowered the quality, on a dense screen too", () => {
    vi.useFakeTimers();
    const { hello, link, preview, ofType, clock, tick } = setup();
    link.setViewport(1600, 900, 2);
    hello();
    const widths = () => ofType("plan").map(({ plan }) => plan.width);
    expect(widths()).toEqual([3200]);
    for (const value of [1, 2, 3]) {
      vi.advanceTimersByTime(20);
      preview(showing({ "transform.x": value }));
    }
    expect(widths()).toEqual([3200]);
    preview(new Map());
    vi.advanceTimersByTime(200);
    // Playing has no more pixels than the export, as ever.
    clock.playing = true;
    tick(0);
    expect(widths()).toEqual([3200, 1920]);
  });

  it("says how large it gets once it stands still, also where only that changes", () => {
    vi.useFakeTimers();
    const { hello, link, quality, ofType, clock, tick } = setup();
    link.setViewport(1600, 900);
    hello();
    quality.choose("half");
    clock.playing = true;
    tick(0);
    expect(ofType("plan").at(-1)).toMatchObject({
      plan: { width: 960 },
      still: { width: 1600, height: 900 },
    });
    // The panel gets just as small as it plays.
    link.setViewport(960, 540);
    vi.advanceTimersByTime(200);
    expect(ofType("plan").at(-1)).toMatchObject({ plan: { width: 960 } });
    expect(ofType("plan").at(-1)).not.toHaveProperty("still");
    expect(ofType("plan").at(-1)).not.toHaveProperty("moving");
  });

  it("stays as sharp as it was while nobody can see it, without any room or in a hidden page", () => {
    vi.useFakeTimers();
    const { hello, link, quality, fromCompositor, clock, tick, play, frameRate } = setup();
    /** Seconds of playing, with so many frames each. */
    const seconds = (count: number, frames: number) => {
      for (let second = 0; second < count; second += 1) {
        vi.advanceTimersByTime(1000);
        if (frames > 0) {
          const ago = Array.from({ length: frames }, (_, index) => (index * 1000) / frames);
          fromCompositor({ type: "painted", ago });
        }
      }
    };
    link.setViewport(1920, 1080);
    hello();
    clock.playing = true;
    play();
    tick(0);
    seconds(4, 30);
    for (const hide of [
      (hidden: boolean) => link.setViewport(hidden ? 0 : 1920, hidden ? 0 : 1080),
      (hidden: boolean) => tab.show(!hidden),
    ]) {
      hide(true);
      seconds(20, 0);
      expect(quality.getSnapshot().scale).toBe(1);
      expect(frameRate.getSnapshot()).toEqual({ state: "playing", reading: undefined });
      hide(false);
      // Coming back is a start: the first two seconds say nothing yet.
      seconds(2, 5);
      expect(quality.getSnapshot().scale).toBe(1);
      seconds(4, 30);
    }
    // Seen and slow, it goes down as ever.
    seconds(6, 5);
    expect(quality.getSnapshot().scale).toBeLessThan(1);
  });

  it("stays as sharp as it was in slow motion, and under a drag that holds the picture", () => {
    vi.useFakeTimers();
    const { hello, link, quality, fromCompositor, clock, tick, play, frameRate } = setup();
    const seconds = (count: number, frames: number) => {
      for (let second = 0; second < count; second += 1) {
        vi.advanceTimersByTime(1000);
        if (frames === 0) continue;
        const ago = Array.from({ length: frames }, (_, index) => (index * 1000) / frames);
        fromCompositor({ type: "painted", ago });
      }
    };
    link.setViewport(1920, 1080);
    hello();
    clock.playing = true;
    clock.rate = 0.25;
    play();
    tick(0);
    seconds(20, 8);
    expect(quality.getSnapshot().scale).toBe(1);
    clock.rate = 1;
    play();
    tick(1);
    seconds(4, 30);
    // A clip that a drag holds shows where it is held, while the playhead goes on.
    clock.held = { clips: new Map(), seconds: 1, key: "drag" } as unknown as typeof clock.held;
    tick(2);
    seconds(20, 0);
    expect(quality.getSnapshot().scale).toBe(1);
    expect(frameRate.getSnapshot()).toEqual({ state: "playing", reading: undefined });
    clock.held = undefined;
    tick(3);
    seconds(4, 30);
    expect(frameRate.getSnapshot()).toMatchObject({ reading: { painted: 30 } });
    expect(quality.getSnapshot().scale).toBe(1);
  });

  it("draws as while it plays from the first plan on, in a compositor that comes in the middle", () => {
    const { hello, link, quality, ofType, clock, tick } = setup();
    link.setViewport(800, 700, 2);
    quality.choose("half");
    clock.playing = true;
    tick(0);
    hello();
    expect(ofType("plan").map(({ plan }) => plan.width)).toEqual([960]);
    expect(ofType("plan")[0]?.still).toEqual({ width: 1600, height: 900 });
  });

  it("changes nothing for playing where the quality is enough for the screen", () => {
    vi.useFakeTimers();
    const { hello, link, ofType, clock, tick } = setup();
    link.setViewport(800, 700);
    hello();
    clock.playing = true;
    tick(0);
    clock.playing = false;
    tick(10);
    vi.advanceTimersByTime(1000);
    expect(ofType("plan").map(({ plan }) => plan.width)).toEqual([800]);
  });

  it("stays sharp for one step to another frame, and not while the playhead is dragged", () => {
    vi.useFakeTimers();
    const { hello, link, quality, sent, ofType, tick } = setup();
    link.setViewport(800, 700);
    quality.choose("quarter");
    hello();
    tick(1);
    vi.advanceTimersByTime(200);
    tick(2);
    expect(ofType("plan").map(({ plan }) => plan.width)).toEqual([800]);
    tick(3);
    expect(ofType("plan").map(({ plan }) => plan.width)).toEqual([800, 480]);
    // The smaller picture first, or the frame would be drawn large once more.
    expect(sent.slice(-2).map(({ type }) => type)).toEqual(["plan", "seek"]);
    vi.advanceTimersByTime(150);
    expect(ofType("plan").map(({ plan }) => plan.width)).toEqual([800, 480, 800]);
  });

  it("moves with the edge of the panel, and gets other pixels once that stays", () => {
    vi.useFakeTimers();
    const { hello, link, quality, ofType } = setup();
    link.setViewport(800, 700);
    hello();
    for (const width of [790, 780, 770]) {
      link.setViewport(width, 700);
      vi.advanceTimersByTime(100);
    }
    expect(ofType("view").map(({ picture }) => picture.width)).toEqual([800, 790, 780, 770]);
    expect(ofType("plan")).toHaveLength(1);
    vi.advanceTimersByTime(50);
    expect(ofType("plan").map(({ plan }) => plan.width)).toEqual([800, 770]);
    // On another screen the handles go by its pixels at once, as the picture does.
    link.setViewport(770, 700, 2);
    expect(quality.getSnapshot().size?.ratio).toBe(2);
    vi.advanceTimersByTime(150);
    expect(ofType("plan").at(-1)?.plan.width).toBe(1540);
    // Nobody hears of a preview that is gone.
    link.setViewport(300, 700);
    link.dispose();
    vi.advanceTimersByTime(1000);
    expect(ofType("plan")).toHaveLength(3);
  });

  it("is nothing to show once the preview leaves, either", () => {
    const { hello, link, quality } = setup();
    hello();
    link.leave(() => {});
    expect(quality.getSnapshot().size).toBeUndefined();
  });

  it("is nothing to show once the preview is gone", () => {
    const { hello, link, quality } = setup();
    hello();
    link.dispose();
    expect(quality.getSnapshot().size).toBeUndefined();
  });
});

describe("a preview that nobody needs any more", () => {
  it("can be told so once it said hello, and hears nothing else of the project", () => {
    expect(setup().link.leave(() => {})).toBeUndefined();
    const { hello, link, sent, preview } = setup();
    hello();
    const send = link.leave(() => {});
    const before = sent.length;
    preview(showing({ "transform.x": 5 }));
    expect(sent).toHaveLength(before);
    send?.({ type: "leave", nonce: 1 });
    expect(sent.at(-1)).toEqual({ type: "leave", nonce: 1 });
  });

  it("does not keep the keyboard until it is out of the page", () => {
    vi.useFakeTimers();
    const blurs = new Set<() => void>();
    vi.stubGlobal("addEventListener", (type: string, listener: () => void) => {
      if (type === "blur") blurs.add(listener);
    });
    vi.stubGlobal("removeEventListener", (_: string, listener: () => void) => {
      blurs.delete(listener);
    });
    const { link, frame, ofType } = setup();
    Object.assign(document, { activeElement: frame });
    const onLateFocus = vi.fn();
    link.leave(onLateFocus);
    expect(blurs.size).toBe(1);
    for (const blur of blurs) blur();
    expect(onLateFocus).toHaveBeenCalledOnce();
    expect(ofType("focus-taken")).toEqual([]);
    link.dispose();
    expect(blurs.size).toBe(0);
    vi.useRealTimers();
  });
});

describe("a preview", () => {
  it("only sends what changed, and no plan", () => {
    const { hello, preview, ofType } = setup();
    hello();
    preview(showing({ "transform.x": 10 }));
    expect(ofType("plan")).toHaveLength(1);
    expect(ofType("channels")).toEqual([
      {
        type: "channels",
        layer: "c",
        channels: { "transform.x": { kind: "still", value: 10 } },
      },
    ]);
  });

  it("sends keys the way a plan has them", () => {
    const { hello, preview, ofType } = setup();
    hello();
    const keys = {
      keys: [
        { time: "0", value: 0 },
        { time: "1", value: 100 },
      ],
    };
    preview(showing({ "transform.x": keys }));
    expect(ofType("channels")[0]?.channels["transform.x"]).toMatchObject({ kind: "curve" });
  });

  it("has the file of an effect that people try out, and gives it to the compositor", async () => {
    const hash = `sha256-${"A".repeat(43)}=`;
    const file = new Blob(["LUT"]);
    const { hello, preview, ofType, run, fromCompositor } = setup(undefined, {
      files: new Map([[hash, file]]),
    });
    run({
      type: "asset.add",
      params: { id: "film", asset: { kind: "other", path: "assets/film.cube", hash } },
    } as CommandCall);
    const add = { timeline: "main", clip: "c", id: "fx", type: "lut" };
    run({ type: "effect.add", params: add } as CommandCall);
    hello();
    // Nothing of the project goes to the code in there before something takes it.
    fromCompositor({ type: "needs", id: hash });
    preview(showing({ "effect.fx.file": { asset: "film" } }));
    expect(ofType("channels").at(-1)).toEqual({
      type: "channels",
      layer: "c",
      channels: {},
      files: { "effect.fx.file": hash },
    });
    await Promise.resolve();
    expect(ofType("file")).toEqual([]);
    fromCompositor({ type: "needs", id: hash });
    await vi.waitFor(() => expect(ofType("file")).toEqual([{ type: "file", id: hash, file }]));
    preview(new Map());
    expect(ofType("channels").at(-1)?.files).toEqual({ "effect.fx.file": null });
  });

  it("takes a property away that the preview takes away", () => {
    const { hello, preview, ofType } = setup();
    hello();
    preview(showing({ opacity: undefined }));
    expect(ofType("channels")[0]?.channels).toEqual({ opacity: null });
  });

  it("gives back what the plan says when it ends", () => {
    const { hello, preview, ofType } = setup();
    hello();
    preview(showing({ opacity: 1, "transform.x": 10 }));
    preview(new Map());
    expect(ofType("channels").at(-1)).toEqual({
      type: "channels",
      layer: "c",
      channels: { opacity: { kind: "still", value: 0.5 }, "transform.x": null },
    });
  });

  it("gives back only what is not shown any more", () => {
    const { hello, preview, ofType } = setup();
    hello();
    preview(showing({ opacity: 1, "transform.x": 10 }));
    preview(showing({ "transform.x": 20 }));
    const after = ofType("channels").slice(1);
    expect(after).toHaveLength(1);
    expect(after[0]?.channels).toEqual({
      "transform.x": { kind: "still", value: 20 },
      opacity: { kind: "still", value: 0.5 },
    });
  });

  it("is part of a new plan that comes in the middle of it, so that it never leaves the picture", () => {
    const { hello, preview, run, sent, ofType } = setup();
    hello();
    preview(showing({ "transform.x": 10 }));
    sent.length = 0;
    run(set("c", "opacity", 0.25));
    expect(sent.map(({ type }) => type)).toEqual(["plan"]);
    expect(ofType("plan")[0]?.plan.layers[0]?.channels).toMatchObject({
      "transform.x": { value: 10 },
      opacity: { value: 0.25 },
    });
  });

  it("says what the project has underneath, so that nothing gets laid out for what is only shown", () => {
    const { hello, preview, run, ofType } = setup();
    hello();
    preview(showing({ "transform.width": 400 }));
    run(set("c", "opacity", 0.25));
    const [message] = ofType("plan").slice(-1);
    expect(message?.plan.layers[0]?.channels["transform.width"]).toMatchObject({ value: 400 });
    expect(message?.settled?.layers[0]?.channels["transform.width"]).toBeUndefined();
    expect(message?.settled?.layers[0]?.channels["opacity"]).toMatchObject({ value: 0.25 });
  });

  it("has nothing to say about that when nothing is shown", () => {
    const { hello, run, ofType } = setup();
    hello();
    run(set("c", "opacity", 0.25));
    expect(ofType("plan").at(-1)).not.toHaveProperty("settled");
  });

  it("says that again to a compositor that loaded in the middle of it", () => {
    const { hello, preview, ofType } = setup();
    hello();
    preview(showing({ "transform.width": 400 }));
    hello();
    const message = ofType("plan").at(-1);
    expect(message?.plan.layers[0]?.channels["transform.width"]).toMatchObject({ value: 400 });
    expect(message?.settled?.layers[0]?.channels["transform.width"]).toBeUndefined();
  });

  it("wins over what a new plan says about the same property", () => {
    const { hello, preview, run, ofType } = setup();
    hello();
    preview(showing({ opacity: 1 }));
    run(set("c", "opacity", 0.25));
    expect(ofType("plan").at(-1)?.plan.layers[0]?.channels["opacity"]).toMatchObject({ value: 1 });
  });

  it("goes on from what the new plan has when it ends", () => {
    const { hello, preview, run, ofType } = setup();
    hello();
    preview(showing({ opacity: 1 }));
    run(set("c", "opacity", 0.25));
    preview(new Map());
    expect(ofType("channels").at(-1)?.channels).toEqual({
      opacity: { kind: "still", value: 0.25 },
    });
  });

  it("does not send what is the same as before, however much else is shown", () => {
    const { hello, preview, ofType } = setup();
    hello();
    preview(showing({ opacity: 1, "transform.x": 10 }));
    const before = ofType("channels").length;
    preview(showing({ opacity: 1, "transform.x": 10 }));
    expect(ofType("channels")).toHaveLength(before);
    preview(showing({ opacity: 1, "transform.x": 20 }));
    expect(ofType("channels").at(-1)?.channels).toEqual({
      "transform.x": { kind: "still", value: 20 },
    });
  });

  it("sends the way of fitting the media, which is no curve", () => {
    const { hello, preview, ofType } = setup();
    hello();
    preview(showing({ fit: "cover" }));
    expect(ofType("channels").at(-1)).toEqual({
      type: "channels",
      layer: "c",
      channels: {},
      fit: "cover",
    });
    preview(new Map());
    expect(ofType("channels").at(-1)?.fit).toBe("contain");
  });

  it("gives back the way of fitting that the plan has", () => {
    const { hello, preview, run, ofType } = setup();
    hello();
    run(set("c", "fit", "fixed"));
    preview(showing({ fit: "cover" }));
    preview(new Map());
    expect(ofType("channels").at(-1)?.fit).toBe("fixed");
  });

  it("has the way of fitting in a new plan too", () => {
    const { hello, preview, run, ofType } = setup();
    hello();
    preview(showing({ fit: "fixed" }));
    run(set("c", "opacity", 0.25));
    expect(ofType("plan").at(-1)?.plan.layers[0]?.fit).toBe("fixed");
  });

  it("ending with the project taking over does not bring back the old value for a moment", () => {
    // What is being tried hears about a change before the link does, and ends the preview with it.
    let onChange = () => {};
    const { hello, preview, store, sent, ofType } = setup((early) => {
      early.subscribe(() => onChange());
    });
    hello();
    preview(showing({ opacity: 0.25 }));
    sent.length = 0;
    onChange = () => {
      onChange = () => {};
      preview(new Map());
    };
    store.execute(set("c", "opacity", 0.25));
    expect(sent.map(({ type }) => type)).toEqual(["plan"]);
    expect(ofType("plan")[0]?.plan.layers[0]?.channels["opacity"]).toMatchObject({ value: 0.25 });
  });

  it("has nothing to give back for a clip that left, and does not stumble over it", () => {
    const { hello, preview, run, ofType } = setup();
    hello();
    preview(showing({ "transform.x": 10 }));
    run({ type: "clip.remove", params: { timeline: "main", clips: ["c"] } });
    const before = ofType("channels").length;
    preview(new Map());
    expect(ofType("channels")).toHaveLength(before);
  });

  it("waits for the compositor", () => {
    const { preview, sent } = setup();
    preview(showing({ "transform.x": 10 }));
    expect(sent).toEqual([]);
  });

  it("has a word all the way up while people drag how far words pop, and as ever after", () => {
    const { hello, preview, dragged, clip, run, ofType } = setup();
    const words = [{ text: "一", time: "1" }];
    for (const [id, more] of [
      ["said", { words }],
      ["plain", {}],
    ] as const) {
      clip(id, {
        start: id === "said" ? "10" : "20",
        source: { kind: "text", text: "一二", ...more },
      });
    }
    hello();
    const drag = (pop: number) => {
      dragged.on = new Set(["said", "plain"]);
      const values = new Map([["text.speaking.pop", pop]]);
      preview(new Map([...dragged.on].map((id) => [id, values])));
    };
    const texts = () =>
      ofType("channels").flatMap(({ layer, text }) =>
        text ? [[layer, text.source.popped, text.source.words]] : [],
      );
    drag(0.1);
    expect(texts()).toContainEqual(["said", 1, words]);
    const told = texts().length;
    // Said once, and not with every move.
    drag(0.2);
    expect(texts()).toHaveLength(told);
    expect(ofType("channels").at(-1)?.channels).toHaveProperty("text.speaking.pop");

    // Whatever comes in meanwhile has it as well.
    run(set("c", "opacity", 0.25));
    const plan = ofType("plan").at(-1);
    const sourceIn = (which: "plan" | "settled") =>
      plan?.[which]?.layers.find(({ id }) => id === "said")?.source;
    expect(sourceIn("plan")).toMatchObject({ popped: 1 });
    expect(sourceIn("settled")).not.toHaveProperty("popped");

    dragged.on = new Set();
    preview(new Map());
    const last = texts().findLast(([id]) => id === "said");
    expect(last).toEqual(["said", undefined, words]);
  });

  it("starts over when the compositor loads again", () => {
    const { hello, preview, ofType } = setup();
    hello();
    preview(showing({ "transform.x": 10 }));
    hello();
    expect(ofType("plan")).toHaveLength(2);
    expect(ofType("plan").at(-1)?.plan.layers[0]?.channels["transform.x"]).toEqual({
      kind: "still",
      value: 10,
    });
  });
});

describe("who gets read", () => {
  /** A message that goes off when somebody looks at what is in it. */
  const trap = (source: unknown) => {
    let reads = 0;
    const event = {
      source,
      get data() {
        reads += 1;
        return { type: "ready" };
      },
    };
    return { event, reads: () => reads };
  };

  it("nobody but the compositor, because reading is what builds a message", () => {
    const { sent } = setup();
    const stranger = { parent: undefined };
    const { event, reads } = trap(stranger);
    for (const listener of listeners) listener(event);
    expect(reads()).toBe(0);
    expect(sent).toEqual([]);
  });

  it("a message of the compositor, once", () => {
    const { contentWindow } = setup();
    const { event, reads } = trap(contentWindow);
    for (const listener of listeners) listener(event);
    expect(reads()).toBe(1);
  });

  /** A scene in the compositor writes to this page far more often than anything may. */
  const flood = (contentWindow: object) => {
    const scene = {} as { parent: unknown };
    const page = Object.assign(contentWindow, { 0: scene, length: 1 });
    scene.parent = page;
    const { event, reads } = trap(scene);
    for (let message = 0; message < 40; message += 1) {
      for (const listener of listeners) listener(event);
    }
    return reads;
  };

  const newPort = () => ({ postMessage: vi.fn<(message: unknown) => void>(), close: vi.fn() });

  it("not even when there is a whole flood of it, and the sender goes", () => {
    const { contentWindow, ofType } = setup();
    const reads = flood(contentWindow);
    expect(reads()).toBe(0);
    expect(ofType("evict")).toEqual([{ type: "evict", index: 0, frames: 1, sender: 1 }]);
  });

  it("has the sender taken away by the port of the hello, past all that waits", () => {
    const { contentWindow, hello, tick, clip, ofType } = setup();
    const port = newPort();
    hello(port);
    flood(contentWindow);
    expect(port.postMessage.mock.calls).toEqual([
      [{ type: "evict", index: 0, frames: 1, sender: 1 }],
    ]);
    expect(ofType("evict")).toEqual([]);
    // What the compositor has to hear before it draws stays in the one line of its window.
    tick(30);
    clip("later", { start: "6" });
    expect(ofType("seek").at(-1)?.seconds).toBe(1);
    expect(ofType("plan")).toHaveLength(2);
    expect(port.postMessage).toHaveBeenCalledOnce();
  });

  it("closes the port of a page that is gone, when another one says hello", () => {
    const { hello } = setup();
    const [first, second] = [newPort(), newPort()];
    hello(first);
    hello(second);
    expect(first.close).toHaveBeenCalledOnce();
    expect(second.close).not.toHaveBeenCalled();
  });

  it("closes the port when it is over, and can still tell the compositor to leave", () => {
    const { hello, link, ofType } = setup();
    const port = newPort();
    hello(port);
    const tell = link.leave(() => {});
    expect(port.close).not.toHaveBeenCalled();
    link.dispose();
    expect(port.close).toHaveBeenCalledOnce();
    tell?.({ type: "pause" });
    expect(ofType("pause")).toEqual([{ type: "pause" }]);
  });
});

describe("a compositor that said hello", () => {
  it("first hears where scenes run", () => {
    const { hello, sent } = setup();
    hello();
    expect(sent[0]).toEqual({
      type: "setup",
      origins: ["https://scene.example"],
      compositor: "https://box.example",
      run: true,
      retired: [],
      last: "https://scene.example",
    });
    expect(sent[1]).toEqual({ type: "seek", seconds: 0, jump: true });
    expect(sent[2]?.type).toBe("plan");
  });

  it("hears where the playhead is before the first plan, and a ping behind all the rest", () => {
    const handles = new SceneHandles();
    handles.want(["c"]);
    const { hello, tick, sent } = setup(undefined, { handles });
    tick(3 * 30);
    hello();
    expect(sent.map(({ type }) => type)).toEqual(["setup", "seek", "plan", "handles", "ping"]);
    expect(sent[1]).toEqual({ type: "seek", seconds: 3, jump: true });
  });

  it("hears that time goes on before the first plan too", () => {
    const { hello, clock, tick, sent } = setup();
    clock.playing = true;
    clock.playbackStart = { frame: 3 * 30, since: 0, rate: 1 };
    tick(3 * 30);
    hello();
    expect(sent.map(({ type }) => type)).toEqual(["setup", "seek", "play", "plan", "ping"]);
  });

  it("hears where a compositor before it saw something hang, which it cannot know", () => {
    const { hello, ofType, fromCompositor } = setup();
    hello();
    fromCompositor({ type: "origin-retired", origin: "https://scene.example" });
    hello();
    expect(ofType("setup").at(-1)?.retired).toEqual(["https://scene.example"]);
  });

  it("knows nothing, so the same goes for one that loaded again", () => {
    const { hello, ofType, status } = setup();
    hello();
    status.noteScene("c", { state: "stopped", reason: "flood" });
    hello();
    expect(ofType("setup")).toHaveLength(2);
    expect(status.getSnapshot().scenes.size).toBe(0);
  });
});

describe("a preview on its way to its first picture", () => {
  /** The number of the ping that went behind all that was said at hello. */
  const asked = (sent: readonly ToCompositor[]) => {
    const last = sent.at(-1);
    if (last?.type !== "ping") throw new Error(`Not a ping: ${last?.type}`);
    return last.nonce;
  };

  it("is coming up from the moment the link is made until it answers what went with hello", () => {
    const { status, hello, fromCompositor, sent } = setup();
    expect(status.isComingUp).toBe(true);
    hello();
    expect(status.isComingUp).toBe(true);
    fromCompositor({ type: "pong", nonce: asked(sent) });
    expect(status.isComingUp).toBe(false);
  });

  it("is not there yet with the answer to another ping", () => {
    const { status, hello, fromCompositor, sent } = setup();
    hello();
    fromCompositor({ type: "pong", nonce: (asked(sent) + 1) % 2 ** 32 });
    expect(status.isComingUp).toBe(true);
  });

  it("waits for the scenes it said it opens before that answer", () => {
    const { status, hello, fromCompositor, sent } = setup();
    hello();
    fromCompositor({ type: "scene-status", layer: "c", status: { state: "opening" } });
    fromCompositor({ type: "pong", nonce: asked(sent) });
    expect(status.isComingUp).toBe(true);
    fromCompositor({ type: "scene-status", layer: "c", status: { state: "ready" } });
    expect(status.isComingUp).toBe(false);
  });

  it("is not waited for any more once the link leaves", () => {
    const { status, hello, link } = setup();
    hello();
    link.leave(() => {});
    expect(status.isComingUp).toBe(false);
  });

  it("starts anew with a compositor that says hello again", () => {
    const { status, hello, fromCompositor, sent } = setup();
    hello();
    const first = asked(sent);
    fromCompositor({ type: "pong", nonce: first });
    hello();
    expect(status.isComingUp).toBe(true);
    fromCompositor({ type: "pong", nonce: asked(sent) });
    expect(status.isComingUp).toBe(false);
  });
});

describe("how time goes over", () => {
  const start = { frame: 0, since: 0, rate: 1 };

  it("while paused, as a jump for every move", () => {
    const { hello, tick, ofType } = setup();
    hello();
    tick(30);
    expect(ofType("seek").at(-1)).toEqual({ type: "seek", seconds: 1, jump: true });
    expect(ofType("play")).toEqual([]);
  });

  it("starting to play goes on from the picture there is, also once it is known since when", () => {
    const { hello, clock, tick, ofType } = setup();
    hello();
    tick(30);
    clock.playing = true;
    tick(30);
    expect(ofType("play")).toHaveLength(1);
    expect(ofType("play")[0]).toMatchObject({ seconds: 1, rate: 1, jump: false });
    // The first refresh of the screen after that. It is not on the next frame yet.
    clock.playbackStart = { frame: 30, since: 0, rate: 1 };
    tick(31);
    expect(ofType("seek").at(-1)).toEqual({ type: "seek", seconds: 31 / 30, jump: false });
    expect(ofType("play")).toHaveLength(2);
    expect(ofType("play")[1]).toMatchObject({ seconds: 31 / 30, rate: 1, jump: false });
  });

  it("starting to play where the playhead just got moved to is a jump", () => {
    const { hello, clock, tick, ofType } = setup();
    hello();
    clock.playing = true;
    tick(30);
    expect(ofType("play")).toHaveLength(1);
    expect(ofType("play")[0]).toMatchObject({ seconds: 1, rate: 1, jump: true });
    clock.playbackStart = { frame: 30, since: 0, rate: 1 };
    tick(31);
    expect(ofType("play")[1]).toMatchObject({ seconds: 31 / 30, jump: false });
  });

  it("playing on at another speed says so at once, and moves nothing", () => {
    const { hello, clock, tick, ofType } = setup();
    hello();
    clock.playing = true;
    clock.playbackStart = start;
    for (const frame of [1, 2]) {
      clock.shownSince = (frame * 1000) / 30;
      tick(frame);
    }
    clock.rate = 2;
    clock.playbackStart = undefined;
    tick(2);
    expect(ofType("play")).toHaveLength(2);
    expect(ofType("play")[1]).toMatchObject({ seconds: 2 / 30, rate: 2, jump: false });
  });

  it("while playing, does not say so with every frame", () => {
    const { hello, clock, tick, ofType } = setup();
    hello();
    clock.playing = true;
    clock.playbackStart = start;
    for (let frame = 1; frame < 10; frame += 1) {
      clock.shownSince = (frame * 1000) / 30;
      tick(frame);
    }
    expect(ofType("play")).toHaveLength(1);
  });

  it.each([1, 2])(
    "at a speed of %d, says so at once where the sound stood still or leapt",
    (rate) => {
      const { hello, clock, tick, ofType } = setup();
      hello();
      clock.playing = true;
      clock.rate = rate;
      clock.playbackStart = { ...start, rate };
      const at = (frame: number, later = 0) => {
        clock.shownSince = (frame * 1000) / 30 / rate + later;
        tick(frame);
      };
      at(1);
      at(2);
      // A little is what it is off when the picture is led to the sound.
      at(3, 8);
      expect(ofType("play")).toHaveLength(1);
      // It is still the same frame, 40 ms later.
      at(3, 40);
      expect(ofType("play")).toHaveLength(2);
      const said = ofType("play").at(-1)!;
      expect(said).toMatchObject({ seconds: 0.1, jump: false });
      expect(said.at - performance.timeOrigin).toBeCloseTo(100 / rate + 40, 3);
      // From there on it goes by that.
      at(4, 40);
      at(5, 38);
      expect(ofType("play")).toHaveLength(2);
      at(9, 0);
      expect(ofType("play")).toHaveLength(3);
      expect(ofType("play").at(-1)).toMatchObject({ seconds: 0.3, jump: false });
    },
  );

  it("corrects itself every now and then, which is not a jump", () => {
    vi.useFakeTimers();
    const { hello, clock, tick, ofType } = setup();
    hello();
    clock.playing = true;
    clock.playbackStart = start;
    for (const frame of [1, 2, 33]) {
      if (frame > 2) vi.advanceTimersByTime(1033);
      clock.shownSince = (frame * 1000) / 30;
      tick(frame);
    }
    vi.useRealTimers();
    expect(ofType("play")).toHaveLength(2);
    expect(ofType("play").at(-1)).toMatchObject({ seconds: 1.1, jump: false });
  });

  it("says when the frame that shows began, not when it says so", () => {
    vi.useFakeTimers();
    const { hello, clock, tick, ofType } = setup();
    hello();
    clock.playing = true;
    tick(1);
    // Nothing has begun before the first refresh of the screen.
    expect(ofType("play").at(-1)?.at).toBe(performance.timeOrigin + performance.now());
    clock.playbackStart = start;
    clock.shownSince = performance.now() - 12.5;
    tick(2);
    expect(ofType("play").at(-1)?.at).toBe(performance.timeOrigin + performance.now() - 12.5);
    vi.advanceTimersByTime(300);
    clock.shownSince = performance.now() - 7.5;
    tick(3);
    expect(ofType("play")).toHaveLength(3);
    const { at, seconds, jump } = ofType("play").at(-1)!;
    expect({ at, seconds, jump }).toEqual({
      at: performance.timeOrigin + performance.now() - 7.5,
      seconds: 0.1,
      jump: false,
    });
    vi.useRealTimers();
  });

  it("says which moment is the last that shows, where there is one", () => {
    const { hello, clock, tick, ofType } = setup();
    hello();
    clock.playing = true;
    clock.lastFrame = 149;
    tick(1);
    expect(ofType("play").at(-1)?.until).toBe(149 / 30);
    // As while a voice is recorded along with it.
    clock.lastFrame = undefined;
    clock.playbackStart = start;
    tick(2);
    expect(ofType("play")).toHaveLength(2);
    expect(ofType("play").at(-1)).not.toHaveProperty("until");
  });

  it("shows the edit while a drag holds clips, and jumps back to the playhead once it lets go", () => {
    const { hello, clock, tick, ofType } = setup();
    hello();
    clock.playing = true;
    clock.playbackStart = start;
    tick(1);
    tick(2);
    // A slip that starts while playing: the picture stops at the edit.
    clock.held = { clips: new Map(), seconds: 5 };
    tick(3);
    expect(ofType("seek").at(-1)).toEqual({ type: "seek", seconds: 5, jump: true });
    expect(ofType("pause")).toHaveLength(1);
    tick(4);
    // Let go: back to where playing got to, as a jump, and playing again from there.
    clock.held = undefined;
    tick(5);
    expect(ofType("seek").at(-1)).toEqual({ type: "seek", seconds: 5 / 30, jump: true });
    expect(ofType("play").at(-1)).toMatchObject({ seconds: 5 / 30, jump: true });
    // Also where the edit was at the moment that playing had started from.
    clock.held = { clips: new Map(), seconds: 0 };
    tick(6);
    clock.held = undefined;
    tick(7);
    expect(ofType("seek").at(-1)).toEqual({ type: "seek", seconds: 7 / 30, jump: true });
    expect(ofType("play").at(-1)).toMatchObject({ seconds: 7 / 30, jump: true });
  });

  it("moving the playhead while playing is a jump again", () => {
    const { hello, clock, tick, ofType } = setup();
    hello();
    clock.playing = true;
    clock.playbackStart = start;
    tick(1);
    tick(2);
    clock.playbackStart = { frame: 90, since: 500, rate: 1 };
    tick(90);
    expect(ofType("play").at(-1)).toMatchObject({ seconds: 3, jump: true });
  });

  it("stopping says so, once", () => {
    const { hello, clock, tick, ofType } = setup();
    hello();
    clock.playing = true;
    clock.playbackStart = start;
    tick(1);
    clock.playing = false;
    tick(1);
    tick(1);
    expect(ofType("pause")).toHaveLength(1);
  });

  it("never says that it stopped without having started", () => {
    const { hello, tick, ofType } = setup();
    hello();
    tick(1);
    tick(2);
    expect(ofType("pause")).toEqual([]);
  });

  it("faster, tells how fast, for scenes to follow by themselves", () => {
    const { hello, clock, tick, ofType } = setup();
    hello();
    clock.playing = true;
    clock.rate = 2;
    clock.playbackStart = { ...start, rate: 2 };
    tick(60);
    expect(ofType("play")).toHaveLength(1);
    expect(ofType("play")[0]).toMatchObject({ seconds: 2, rate: 2, jump: false });
  });

  for (const rate of [-1, -8, 0.25, -0.25]) {
    it(`at ${rate} times, moves the picture frame by frame, as a drag would`, () => {
      const { hello, clock, tick, ofType } = setup();
      hello();
      clock.playing = true;
      clock.rate = rate;
      clock.playbackStart = { ...start, rate };
      tick(30);
      tick(29);
      tick(28);
      expect(ofType("play")).toEqual([]);
      expect(ofType("seek").slice(-3)).toEqual([
        { type: "seek", seconds: 1, jump: true },
        { type: "seek", seconds: 29 / 30, jump: true },
        { type: "seek", seconds: 28 / 30, jump: true },
      ]);
    });
  }

  it("going from fast to backwards stops scenes running by themselves", () => {
    const { hello, clock, tick, ofType } = setup();
    hello();
    clock.playing = true;
    clock.rate = 2;
    clock.playbackStart = { ...start, rate: 2 };
    tick(30);
    clock.rate = -1;
    clock.playbackStart = { frame: 30, since: 100, rate: -1 };
    tick(29);
    expect(ofType("play")).toHaveLength(1);
    expect(ofType("pause")).toHaveLength(1);
  });

  it("a compositor that loaded again starts over", () => {
    const { hello, clock, tick, ofType } = setup();
    hello();
    clock.playing = true;
    clock.playbackStart = start;
    clock.shownSince = 1000 / 30;
    tick(1);
    hello();
    clock.shownSince = 2000 / 30;
    tick(2);
    expect(ofType("play")).toHaveLength(2);
  });
});

/** A clip with a scene that the compositor can ask for. The file of its asset is not there. */
function withAsking(html = `<script>aq.asset("logo")</script>`) {
  const files = new Map<string, Blob>();
  const context = setup(undefined, { files });
  const asset = { kind: "image", path: "assets/logo.png", hash: "sha256-a" };
  context.run({ type: "asset.add", params: { id: "logo", asset } });
  const manifest = { name: "标题", entry: "index.html", runtime: 1 };
  context.run({ type: "scene.add", params: { id: "s", manifest, files: { "index.html": html } } });
  context.clip("scene", { start: "6", source: { kind: "scene", scene: "s" } });
  context.hello();
  /** The compositor asks for the scene that the last plan has. */
  const asks = () => {
    const layers = context.ofType("plan").at(-1)?.plan.layers ?? [];
    const source = layers.find(({ id }) => id === "scene")?.source as SceneSource | undefined;
    const revision = source?.revision ?? "";
    context.fromCompositor({ type: "needs-scene", scene: "s", revision });
  };
  /** What it got for that by then. */
  const answers = async (count: number) => {
    await vi.waitFor(() => expect(context.ofType("scene-files")).toHaveLength(count));
    return context.ofType("scene-files");
  };
  return { ...context, files, asks, answers };
}

describe("a library that a scene could not have", () => {
  const FILE = "aq-lib/d3/index.js";
  const scene = (more = "") =>
    withAsking(`<script type="module">import * as d3 from "d3"; ${more}</script>`);

  afterEach(() => void vi.mocked(editorBuiltIns).mockReset());

  it("has it start again once that comes with an answer, and with no other", async () => {
    const { asks, answers } = scene();
    asks();
    const [without] = await answers(1);
    expect(without?.files.has(FILE)).toBe(false);
    expect(without).not.toHaveProperty("more");
    vi.mocked(editorBuiltIns).mockResolvedValue(new Map([[FILE, new Blob(["x"])]]));
    asks();
    const [, whole] = await answers(2);
    expect(whole?.files.has(FILE)).toBe(true);
    expect(whole).toHaveProperty("more", true);
    asks();
    expect((await answers(3))[2]).not.toHaveProperty("more");
  });

  it("goes to what runs when the network is back, also where another one is still missing", async () => {
    const { asks, answers } = scene(`import * as THREE from "three";`);
    asks();
    await answers(1);
    vi.mocked(editorBuiltIns).mockImplementation(async (id) => {
      if (id.startsWith("three")) throw new Error("Not yet");
      return new Map([[FILE, new Blob(["x"])]]);
    });
    for (const hear of online) hear();
    const [, some] = await answers(2);
    expect(some?.files.has(FILE)).toBe(true);
    expect(some).toHaveProperty("more", true);
    // The one that is missing did not come this time, so nothing has to start again.
    for (const hear of online) hear();
    expect((await answers(3))[2]).not.toHaveProperty("more");
  });

  it("has it start again with an answer that still goes without another one", async () => {
    const { asks, answers } = scene(`import * as THREE from "three";`);
    asks();
    await answers(1);
    vi.mocked(editorBuiltIns).mockImplementation(async (id) => {
      if (id.startsWith("three")) throw new Error("Not yet");
      return new Map([[FILE, new Blob(["x"])]]);
    });
    asks();
    expect((await answers(2))[1]).toHaveProperty("more", true);
    asks();
    expect((await answers(3))[2]).not.toHaveProperty("more");
  });
});

describe("an asset whose file comes back", () => {
  it("goes to the scenes that ask for it, all of it again", async () => {
    const { restore, answers, files } = withAsking();
    files.set("sha256-a", new Blob(["png"]));
    restore("sha256-a");
    const [message] = await answers(1);
    expect(message?.assets.has("logo")).toBe(true);
    expect(message).toHaveProperty("more", true);
  });

  it("goes to the scenes that have a font from it", async () => {
    const { run, restore, asks, answers, files } = withAsking(`<p style="font-family: 品牌体">`);
    const font = { family: "品牌体", weight: [400, 400], style: "normal" };
    const asset = { kind: "font", path: "assets/brand.woff2", hash: "sha256-font", font };
    run({ type: "asset.add", params: { id: "brand", asset } });
    asks();
    const isThere = async ({ files: given }: { files: ReadonlyMap<string, Blob> }) =>
      (await Promise.all([...given.values()].map((file) => file.text()))).includes("woff2");
    const [without] = await answers(1);
    expect(without && (await isThere(without))).toBe(false);
    files.set("sha256-font", new Blob(["woff2"]));
    restore("sha256-font");
    const [, whole] = await answers(2);
    expect(whole && (await isThere(whole))).toBe(true);
    expect(whole).toHaveProperty("more", true);
  });

  it("is off the list of problems as the font that it is, and one that did not come stays", async () => {
    const html = `<p style="font-family: 品牌体"><p style="font-family: 另一款">`;
    const { run, restore, asks, answers, files, status } = withAsking(html);
    for (const [id, family] of [
      ["one", "品牌体"],
      ["two", "另一款"],
    ]) {
      const font = { family, weight: [400, 400], style: "normal" };
      const asset = { kind: "font", path: `assets/${id}.woff2`, hash: `sha256-${id}`, font };
      run({ type: "asset.add", params: { id, asset } });
    }
    const said: unknown[] = [];
    vi.spyOn(status, "noteArrived").mockImplementation(() => void said.push("came"));
    vi.spyOn(status, "noteProblem").mockImplementation(
      (_clip, _revision, problem) => void said.push("target" in problem && problem.target),
    );
    asks();
    await answers(1);
    expect(said).toEqual(expect.arrayContaining(["品牌体", "另一款"]));
    said.length = 0;
    files.set("sha256-one", new Blob(["woff2"]));
    restore("sha256-one");
    await answers(2);
    expect(said[0]).toBe("came");
    expect(said).toContain("另一款");
    expect(said).not.toContain("品牌体");
  });

  it("goes only once to a scene that has several of those that come at once", async () => {
    const { run, restore, answers, files } = withAsking(
      `<script>aq.asset("logo"), aq.asset("photo")</script>`,
    );
    const asset = { kind: "image", path: "assets/photo.png", hash: "sha256-b" };
    run({ type: "asset.add", params: { id: "photo", asset } });
    for (const hash of ["sha256-a", "sha256-b"]) files.set(hash, new Blob(["png"]));
    // The first one is of nothing in this scene.
    for (const hash of ["sha256-other", "sha256-a", "sha256-b"]) restore(hash);
    const [message] = await answers(1);
    expect([...(message?.assets.keys() ?? [])].toSorted()).toEqual(["logo", "photo"]);
    await new Promise((done) => setTimeout(done, 50));
    expect(await answers(1)).toHaveLength(1);
    // Those after them are another time.
    restore("sha256-a");
    await answers(2);
  });

  it("is no more than before to a scene that only asks twice", async () => {
    const { asks, answers } = withAsking();
    asks();
    asks();
    for (const answer of await answers(2)) expect(answer).not.toHaveProperty("more");
  });

  it("is nothing to a scene that does not ask for it", async () => {
    const { restore, sent } = withAsking();
    restore("sha256-other");
    // Long enough for an answer that would be on its way.
    await new Promise((done) => setTimeout(done, 50));
    expect(sent.some(({ type }) => type === "scene-files")).toBe(false);
  });
});

describe("a file that is missing", () => {
  const hash = `sha256-${"A".repeat(43)}=`;
  type Context = ReturnType<typeof setup>;

  it.each([
    [
      "of an image",
      ({ run, clip }: Context) => {
        const asset = { kind: "image", path: "assets/logo.png", hash };
        run({ type: "asset.add", params: { id: "file", asset } });
        clip("image", { start: "6", source: { kind: "image", media: { asset: "file" } } });
      },
    ],
    [
      "of an effect",
      ({ run }: Context) => {
        const asset = { kind: "other", path: "assets/film.cube", hash };
        run({ type: "asset.add", params: { id: "file", asset } });
        run({ type: "effect.add", params: { timeline: "main", clip: "c", id: "fx", type: "lut" } });
        run(set("c", "effect.fx.file", { asset: "file" }));
      },
    ],
  ])("%s is looked for once, and goes over by itself when it comes back", async (_, use) => {
    const files = new Map<string, Blob>();
    const get = vi.spyOn(files, "get");
    const context = setup(undefined, { files });
    const { hello, fromCompositor, ofType, restore } = context;
    use(context);
    hello();
    fromCompositor({ type: "needs", id: hash });
    // The compositor does not ask again after this.
    const missing = { type: "no-file", id: hash, sendsLater: true };
    await vi.waitFor(() => expect(ofType("no-file")).toEqual([missing]));
    expect(get).toHaveBeenCalledTimes(1);
    const file = new Blob(["one"]);
    files.set(hash, file);
    restore(hash);
    await vi.waitFor(() => expect(ofType("file")).toEqual([{ type: "file", id: hash, file }]));
    // Gone again: the compositor asks the next time it needs it.
    files.clear();
    restore(hash);
    await vi.waitFor(() => expect(ofType("no-file")).toHaveLength(2));
    expect(ofType("no-file")[1]).toEqual({ type: "no-file", id: hash });
  });
});

describe("what the compositor says about scenes", () => {
  it("goes to the status of the preview", () => {
    const { hello, fromCompositor, status } = setup();
    hello();
    fromCompositor({ type: "scene-status", layer: "c", status: { state: "unsupported" } });
    expect(status.getSnapshot().scenes.get("c")).toEqual({ state: "unsupported" });
  });

  it("gets a retry through", () => {
    const { hello, link, ofType } = setup();
    hello();
    link.retryScene("c");
    expect(ofType("scene-retry")).toEqual([{ type: "scene-retry", layer: "c" }]);
  });
});

describe("what a scene works out itself", () => {
  it("holds a scene that hung back everywhere else until a retry of it goes well", () => {
    const { fromCompositor, link, status, ofType } = withScene();
    const ran = shownIn(ofType("plan"));
    const say = (state: SceneStatus, of?: SceneSource) =>
      fromCompositor({ type: "scene-status", layer: "sc", status: state, ...(of && { ran: of }) });
    const hung = { state: "stopped", reason: "silent", phase: "running" } as const;
    say(hung, ran);
    expect(status.runsByItself(ran)).toBe(false);
    link.retryScene("sc");
    say({ state: "opening" });
    expect(status.runsByItself(ran)).toBe(false);
    say({ state: "ready" }, ran);
    expect(status.runsByItself(ran)).toBe(true);
    // One that is only known to have hung before did not run now, and that is no news.
    say(hung);
    expect(status.runsByItself(ran)).toBe(true);
  });

  it("holds against a scene what its code did as it ran, and not what the code is by then", () => {
    const { fromCompositor, status, ofType, run } = withScene();
    const noteRan = vi.spyOn(status, "noteRan");
    const old = shownIn(ofType("plan"));
    run({ type: "file.write", params: { path: "scenes/s/index.html", text: "fixed" } });
    const fixed = shownIn(ofType("plan"));
    expect(fixed.revision).not.toBe(old.revision);
    const flood = { state: "stopped", reason: "flood", phase: "running" } as const;
    fromCompositor({ type: "scene-status", layer: "sc", status: flood, ran: old });
    expect(status.runsByItself(fixed)).toBe(true);
    expect(status.runsByItself(old)).toBe(false);
    // Nor did the new code run by that.
    expect(noteRan.mock.calls).toEqual([["s", old.revision]]);
  });

  /** The scene of the clip as the compositor got it last. */
  const shownIn = (plans: readonly { readonly plan: RenderPlan }[]): SceneSource => {
    const found = plans.at(-1)?.plan.layers.find(({ id }) => id === "sc")?.source;
    if (found?.kind !== "scene") throw new Error("No scene");
    return found;
  };

  function withScene(registrations?: SceneRegistrations) {
    const context = setup(undefined, registrations ? { registrations } : {});
    context.run({
      type: "scene.add",
      params: {
        id: "s",
        manifest: { name: "场景", entry: "index.html", runtime: 1 },
        files: { "index.html": "one" },
      },
    });
    context.clip("sc", {
      start: "5",
      source: { kind: "scene", scene: "s" },
      properties: { "param.size": 10, opacity: 0.5 },
    });
    context.hello();
    return context;
  }
  const onScene = (values: Record<string, unknown>) =>
    new Map([["sc", new Map(Object.entries(values))]]);
  const keys = { keys: [{ time: "0", value: 1 }] };

  it("goes in the plan as the clip stores it", () => {
    const { ofType } = withScene();
    const layer = ofType("plan")[0]?.plan.layers.find(({ id }) => id === "sc");
    expect(layer?.content).toEqual({ "param.size": 10 });
  });

  it("goes with a preview as the clip would store it, and back to what it stores", () => {
    const { preview, ofType } = withScene();
    preview(onScene({ "param.size": keys, "object.arm.x": 3, "transform.x": 5 }));
    expect(ofType("channels").at(-1)).toEqual({
      type: "channels",
      layer: "sc",
      channels: { "transform.x": { kind: "still", value: 5 } },
      content: { "param.size": keys, "object.arm.x": 3 },
    });
    preview(new Map());
    expect(ofType("channels").at(-1)?.content).toEqual({ "param.size": 10, "object.arm.x": null });
  });

  it("registers what it says about itself, for the state it came from", () => {
    const registrations = new SceneRegistrations();
    registrations.open("p");
    const { fromCompositor } = withScene(registrations);
    const registration = JSON.stringify({
      objects: [{ id: "arm", properties: [] }],
      elements: [],
      complete: true,
    });
    fromCompositor({ type: "scene-objects", layer: "sc", revision: "r9", registration });
    const found = () => registrations.registrationOf("r9", () => "null")?.registration;
    expect(found()?.objects).toEqual([{ id: "arm", properties: [] }]);
    expect(found()?.complete).toBe(true);
    fromCompositor({ type: "scene-objects-unsure", layer: "sc", revision: "r8" });
    expect(found()?.complete).toBe(true);
    fromCompositor({ type: "scene-objects-unsure", layer: "sc", revision: "r9" });
    expect(found()?.complete).toBe(false);
  });
});

describe("where the objects of a scene are", () => {
  it("is asked of the clip that wants it, once the compositor is there, and only when that changes", () => {
    const handles = new SceneHandles();
    handles.want(["c"]);
    const { hello, ofType } = setup(undefined, { handles });
    expect(ofType("handles")).toEqual([]);
    hello();
    expect(ofType("handles")).toEqual([{ type: "handles", layers: ["c"] }]);
    handles.want(["c"]);
    handles.want([]);
    expect(ofType("handles")).toEqual([
      { type: "handles", layers: ["c"] },
      { type: "handles", layers: [] },
    ]);
    // A compositor that loaded again knows nothing.
    handles.want(["c"]);
    hello();
    expect(ofType("handles").at(-1)).toEqual({ type: "handles", layers: ["c"] });
    expect(ofType("handles")).toHaveLength(4);
    handles.want(["c", "d"]);
    expect(ofType("handles").at(-1)).toEqual({ type: "handles", layers: ["c", "d"] });
  });

  it("goes where the handles are kept, as raw as it came", () => {
    const handles = new SceneHandles({ schedule: (run) => (run(), () => {}) });
    handles.want(["c"]);
    const registration = {
      objects: [{ id: "arm", properties: [{ path: "x", type: "number" as const }] }],
      elements: [],
      complete: true,
      params: {},
    };
    expect(handles.of("c", "r1", 4, registration)).toEqual([]);
    const { hello, fromCompositor } = setup(undefined, { handles });
    hello();
    const move = { kind: "move", id: "m", at: [0, 0], bind: { x: "x" } };
    const raw = [{ object: "arm", handles: [move] }];
    fromCompositor({ type: "scene-handles", layer: "c", revision: "r1", frame: 4, handles: raw });
    expect(handles.getVersion()).toBe(1);
    expect(handles.of("c", "r1", 4, registration)).toEqual([{ object: "arm", handles: [move] }]);
  });

  it("comes with where its picture has something, of the frame that shows and in its size", () => {
    const handles = new SceneHandles({ schedule: (run) => (run(), () => {}) });
    handles.want(["c"]);
    const { hello, fromCompositor } = setup(undefined, { handles });
    hello();
    const cover = { columns: 2, rows: 1, cells: Uint8Array.of(0, 255) };
    const said = { type: "scene-cover", layer: "c", revision: "r1", frame: 4 } as const;
    expect(handles.coverOf("c", "r1", 4)).toBeUndefined();
    fromCompositor({ ...said, cover });
    expect(handles.getVersion()).toBe(1);
    expect(handles.coverOf("c", "r1", 4)).toMatchObject(cover);
    // Of another frame, another state of the scene or another clip it says nothing.
    expect(handles.coverOf("c", "r1", 5)).toBeUndefined();
    expect(handles.coverOf("c", "r2", 4)).toBeUndefined();
    expect(handles.coverOf("d", "r1", 4)).toBeUndefined();
    // One of a frame that does not show is no reason to look again.
    expect(handles.coverOf("c", "r1", 4)).toMatchObject(cover);
    fromCompositor({ ...said, frame: 5, cover });
    expect(handles.getVersion()).toBe(1);
    fromCompositor({ ...said, cover });
    // What is no cover is no better than none, and neither is one without a picture.
    for (const wrong of [{ ...cover, rows: 2 }, undefined]) {
      expect(handles.coverOf("c", "r1", 4)).toMatchObject(cover);
      fromCompositor({ ...said, cover: wrong });
      expect(handles.coverOf("c", "r1", 4)).toBeUndefined();
      fromCompositor({ ...said, cover });
    }
    // Only a clip that is asked.
    fromCompositor({ ...said, layer: "d", cover });
    expect(handles.coverOf("d", "r1", 4)).toBeUndefined();
  });
});

describe("timings for a report", () => {
  function recording() {
    const diagnostics = new DiagnosticsRecorder(
      "test",
      () => () => {},
      () => ({}),
    );
    const context = setup(undefined, { diagnostics });
    context.hello();
    diagnostics.start();
    return { ...context, diagnostics };
  }

  const frame = {
    seconds: 6.9,
    ms: 3300,
    decodeMs: 3290,
    gettingReady: true,
    cold: 2,
    behindMs: 3300,
    abandoned: 0,
  };

  it("say which clips a decoder started for, by id and size only", () => {
    const { diagnostics, fromCompositor } = recording();
    fromCompositor({
      type: "frames",
      frames: [
        {
          ...frame,
          coldClips: [
            { layer: "clip_a", kind: "video", width: 3840, height: 2160 },
            { layer: "我的 秘密.mp4", kind: "video" },
          ],
        },
      ],
    });
    const [event] = diagnostics.finish({}).events;
    expect(event).toEqual({
      kind: "frame",
      t: expect.any(Number),
      seconds: 6.9,
      ms: 3300,
      cold: 2,
      behindMs: 3300,
      decodeMs: 3290,
      gettingReady: true,
      abandoned: 0,
      coldClips: "clip_a video 3840x2160, ? video ?x?",
    });
  });

  it("have the long tasks of the compositor, which the page cannot see", () => {
    const { diagnostics, fromCompositor } = recording();
    fromCompositor({ type: "long-tasks", tasks: [{ ms: 120.4, ago: 30 }] });
    expect(diagnostics.finish({}).events).toEqual([
      { kind: "compositor.longtask", ms: 120, t: expect.any(Number) },
    ]);
  });
});

describe("a video with a stand-in", () => {
  const asset = {
    kind: "video",
    path: "assets/4k.mp4",
    hash: "sha256-v",
    info: { width: 3840, height: 2160 },
  };

  function withVideo() {
    const files = new Map([["sha256-v", new Blob(["原片"])]]);
    const emitter = new Emitter();
    let standIn: StandIn | undefined;
    const failed: string[] = [];
    const standIns: StandIns = {
      standInFor: (hash) => (hash === "sha256-v" ? standIn : undefined),
      failed: (hash) => void failed.push(hash),
      subscribe: emitter.subscribe,
    };
    // Without watching a page, which there is none of here.
    const diagnostics = new DiagnosticsRecorder(
      "test",
      () => () => {},
      () => ({}),
    );
    const slow: string[] = [];
    const onSlowVideo = (hash: string) => void slow.push(hash);
    const context = setup(undefined, { files, standIns, diagnostics, onSlowVideo });
    context.run({ type: "asset.add", params: { id: "v", asset } });
    context.clip("vc", { start: "6", source: { kind: "video", media: { asset: "v" } } });
    context.hello();
    const give = (next: StandIn | undefined) => {
      standIn = next;
      emitter.emit();
    };
    const lastFile = () => context.ofType("file").at(-1);
    const asks = () => context.fromCompositor({ type: "needs", id: "sha256-v" });
    return { ...context, files, give, failed, lastFile, asks, diagnostics, slow };
  }

  const proxy = new Blob(["代理"]);
  const size = { width: 3840, height: 2160 };
  /** Which stand-in the compositor got with a file, which it says when it cannot read it. */
  const serialOf = (message: Extract<ToCompositor, { type: "file" }> | undefined) =>
    (message?.standIn as { serial?: number } | undefined)?.serial ?? -1;

  it("is decoded in place of the video at its size, unless the quality is full", async () => {
    const { give, lastFile, asks, quality } = withVideo();
    give({ file: proxy, ...size });
    asks();
    await vi.waitFor(() => expect(lastFile()).toMatchObject({ file: proxy, standIn: size }));
    quality.choose("full");
    await vi.waitFor(() => expect(lastFile()?.file).not.toBe(proxy));
    expect(lastFile()).not.toHaveProperty("standIn");
    expect(await lastFile()?.file.text()).toBe("原片");
    quality.choose("quarter");
    await vi.waitFor(() => expect(lastFile()?.file).toBe(proxy));
    quality.choose("auto");
    await new Promise((done) => setTimeout(done, 20));
    // Nothing new: what the compositor has is what it should have.
    expect(lastFile()?.file).toBe(proxy);
  });

  it("takes the place of the video once it is made, and gives it back once it goes", async () => {
    const { give, lastFile, asks, ofType } = withVideo();
    asks();
    await vi.waitFor(() => expect(lastFile()).toBeDefined());
    expect(lastFile()).not.toHaveProperty("standIn");
    give({ file: proxy, ...size });
    await vi.waitFor(() => expect(lastFile()?.file).toBe(proxy));
    give(undefined);
    await vi.waitFor(() => expect(lastFile()?.file).not.toBe(proxy));
    expect(ofType("file")).toHaveLength(3);
  });

  it("goes in place of the video that was on its way when it came", async () => {
    const { give, lastFile, asks, ofType } = withVideo();
    asks();
    // While the video is being read for the compositor.
    give({ file: proxy, ...size });
    await vi.waitFor(() => expect(lastFile()?.file).toBe(proxy));
    await new Promise((done) => setTimeout(done, 20));
    expect(ofType("file").map(({ file }) => file)).toEqual([proxy]);
  });

  it("gives way to the video when the compositor cannot read it, until another one comes", async () => {
    const { give, lastFile, asks, failed, fromCompositor } = withVideo();
    give({ file: proxy, ...size });
    asks();
    await vi.waitFor(() => expect(lastFile()?.file).toBe(proxy));
    fromCompositor({ type: "stand-in-failed", id: "sha256-v", serial: serialOf(lastFile()) });
    expect(failed).toEqual(["sha256-v"]);
    await vi.waitFor(() => expect(lastFile()?.file).not.toBe(proxy));
    // The same one again is not taken.
    give({ file: proxy, ...size });
    await new Promise((done) => setTimeout(done, 20));
    expect(lastFile()?.file).not.toBe(proxy);
    const made = new Blob(["新的代理"]);
    give({ file: made, ...size });
    await vi.waitFor(() => expect(lastFile()?.file).toBe(made));
  });

  it("passes on that the video decodes too slowly, and nothing of that about a stand-in", async () => {
    const { give, lastFile, asks, fromCompositor, slow } = withVideo();
    asks();
    await vi.waitFor(() => expect(lastFile()).toBeDefined());
    fromCompositor({ type: "slow-video", id: "sha256-v" });
    expect(slow).toEqual(["sha256-v"]);
    give({ file: proxy, ...size });
    await vi.waitFor(() => expect(lastFile()?.file).toBe(proxy));
    fromCompositor({ type: "slow-video", id: "sha256-v" });
    // And nothing about a file the compositor never got.
    fromCompositor({ type: "slow-video", id: "sha256-other" });
    expect(slow).toEqual(["sha256-v"]);
  });

  it("passes on how it played, and which files cannot be decoded until they come again", () => {
    const { fromCompositor, restore, reports } = withVideo();
    const second = { from: 3, to: 4, judged: 1, due: 30, asked: 30, drawn: 12 };
    fromCompositor({ type: "health", second: { ...second, slow: [], scenes: [] } });
    fromCompositor({ type: "cannot-decode", id: "sha256-v" });
    restore("sha256-v");
    expect(reports).toEqual(["played 3", "cannot decode sha256-v", "restored sha256-v"]);
  });

  it("hears nothing about a stand-in that the compositor does not decode any more", async () => {
    const { give, lastFile, asks, failed, fromCompositor } = withVideo();
    give({ file: proxy, ...size });
    asks();
    await vi.waitFor(() => expect(lastFile()?.file).toBe(proxy));
    const before = serialOf(lastFile());
    const made = new Blob(["新的代理"]);
    give({ file: made, ...size });
    await vi.waitFor(() => expect(lastFile()?.file).toBe(made));
    // About the one before, which the compositor had while the new one was on its way.
    fromCompositor({ type: "stand-in-failed", id: "sha256-v", serial: before });
    await new Promise((done) => setTimeout(done, 20));
    expect(failed).toEqual([]);
    expect(lastFile()?.file).toBe(made);
    fromCompositor({ type: "stand-in-failed", id: "sha256-v", serial: serialOf(lastFile()) });
    expect(failed).toEqual(["sha256-v"]);
  });

  it("is not sent for what the compositor did not ask for, nor for pictures", async () => {
    const { give, ofType } = withVideo();
    give({ file: proxy, ...size });
    await new Promise((done) => setTimeout(done, 20));
    expect(ofType("file")).toEqual([]);
  });

  it("is in a recording, with whether the video itself was decoded, and no names", async () => {
    const { give, lastFile, asks, diagnostics, quality, fromCompositor } = withVideo();
    diagnostics.start();
    give({ file: proxy, ...size });
    asks();
    await vi.waitFor(() => expect(lastFile()?.file).toBe(proxy));
    quality.choose("full");
    await vi.waitFor(() => expect(lastFile()?.file).not.toBe(proxy));
    fromCompositor({
      type: "frames",
      frames: [
        {
          seconds: 1,
          ms: 40,
          decodeMs: 30,
          gettingReady: false,
          cold: 1,
          behindMs: 0,
          abandoned: 0,
          coldClips: [{ layer: "vc", kind: "video", width: 960, height: 540, standIn: true }],
        },
      ],
    });
    const { events } = diagnostics.finish({});
    expect(events.filter(({ kind }) => kind === "video.file")).toEqual([
      { kind: "video.file", t: expect.any(Number), proxy: true, ...size },
      { kind: "video.file", t: expect.any(Number), proxy: false, ...size },
    ]);
    expect(events.find(({ kind }) => kind === "frame")?.["coldClips"]).toBe(
      "vc video 960x540 proxy",
    );
  });
});

describe("scenes that may take the page down", () => {
  function withScene() {
    const context = setup();
    const { status, run, clip, sent } = context;
    /** What was written down, with how much the compositor had heard by then. */
    const starting: { readonly scenes: readonly string[]; readonly after: string[] }[] = [];
    vi.spyOn(status, "noteStarting").mockImplementation((scenes) =>
      starting.push({ scenes: [...scenes], after: sent.map(({ type }) => type) }),
    );
    run({
      type: "scene.add",
      params: {
        id: "s",
        manifest: { name: "场景", entry: "index.html", runtime: 1 },
        files: { "index.html": "one" },
      },
    });
    clip("sc", { start: "5", source: { kind: "scene", scene: "s" } });
    const key = () => `s@${sceneSourceOf(context.store.getState(), "s")?.revision}`;
    return { ...context, starting, key };
  }

  it("are written down before the compositor hears of the moment they start at", () => {
    const { hello, tick, starting, key } = withScene();
    hello();
    expect(starting).toEqual([]);
    // A little before its clip it gets ready.
    tick(4 * 30);
    expect(starting.map(({ scenes }) => scenes)).toEqual([[key()]]);
    expect(starting[0]?.after.filter((type) => type === "seek")).toHaveLength(1);
  });

  it("are written down again when playing starts, before the compositor plays", () => {
    const { hello, tick, clock, starting, key } = withScene();
    hello();
    tick(6 * 30);
    starting.length = 0;
    // Time has not moved yet.
    clock.playing = true;
    clock.playbackStart = { frame: 6 * 30, since: 0, rate: 1 };
    tick(6 * 30);
    expect(starting[0]?.scenes).toEqual([key()]);
    expect(starting[0]?.after).not.toContain("play");
  });

  it("are written down again with other code, before the plan with it", () => {
    const { hello, tick, run, starting, key } = withScene();
    hello();
    tick(6 * 30);
    run({ type: "file.write", params: { path: "scenes/s/index.html", text: "two" } });
    expect(starting.at(-1)?.scenes).toEqual([key()]);
    expect(starting.at(-1)?.after.filter((type) => type === "plan")).toHaveLength(1);
  });

  it("are left out while they are held back, and open without a new compositor", async () => {
    const { hello, tick, status, starting, key, ofType } = withScene();
    const snapshot = status.getSnapshot();
    const now = vi.spyOn(status, "getSnapshot").mockReturnValue({ ...snapshot, skip: [key()] });
    hello();
    tick(6 * 30);
    expect(ofType("setup")[0]?.skip).toEqual([key()]);
    expect(starting).toEqual([]);
    now.mockRestore();
    status.openAll();
    expect(ofType("skip")).toEqual([{ type: "skip", scenes: [] }]);
    expect(ofType("setup")).toHaveLength(1);
    expect(starting.map(({ scenes }) => scenes)).toEqual([[key()]]);
  });

  it("are only those near the playhead at hello, not those at the start of the timeline", () => {
    const { run, clip, hello, tick, status, store } = setup();
    const starting = vi.spyOn(status, "noteStarting");
    run({ type: "track.add", params: { timeline: "main", id: "v2", kind: "video" } });
    for (const [id, start] of [
      ["early", "0"],
      ["late", "20"],
    ] as const) {
      const manifest = { name: id, entry: "index.html", runtime: 1 } as const;
      run({ type: "scene.add", params: { id, manifest, files: { "index.html": id } } });
      clip(`on-${id}`, { track: "v2", start, source: { kind: "scene", scene: id } });
    }
    tick(20 * 30);
    hello();
    const late = `late@${sceneSourceOf(store.getState(), "late")?.revision}`;
    expect(starting.mock.calls.map(([scenes]) => [...scenes])).toEqual([[late]]);
  });

  it("are over once the link goes", () => {
    const { link, status } = withScene();
    const gone = vi.spyOn(status, "noteGone");
    link.dispose();
    expect(gone).toHaveBeenCalled();
  });
});
