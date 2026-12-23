import { describe, expect, it } from "vitest";
import { createProject, type PropertyValue } from "@animaquill/schema";
import { sample } from "./curve.ts";
import { orderedTracks, type ClipState, type ProjectState, type TrackState } from "./model.ts";
import {
  buildAudioPlan,
  buildMixPlan,
  buildRenderPlan,
  channelOf,
  effectiveProperties,
  samePlan,
} from "./render-plan.ts";
import {
  SILENT_DECIBELS,
  audibleTracks,
  clockOfSound,
  gainAt,
  gainOfDecibels,
  trackGainAt,
  type MixSound,
  type MixTrack,
} from "./mix-plan.ts";
import { ProjectStore } from "./store.ts";
import { clockOf, opacityAt } from "./view.ts";

function setup() {
  const store = ProjectStore.create(createProject({ name: "计划" }));
  const run = (type: string, params: object) => {
    const result = store.execute({ type, params });
    if (!result.ok) throw new Error(`${result.error.code}: ${JSON.stringify(result.error.params)}`);
  };
  const main = store.getState().timelines["main"];
  const lower = main && orderedTracks(main).find(({ kind }) => kind === "video");
  if (!lower) throw new Error("no video track");
  run("track.add", { timeline: "main", id: "upper", kind: "video" });
  run("asset.add", {
    id: "a",
    asset: { kind: "video", path: "assets/a.mp4", hash: "sha256-a" },
  });
  const addClip = (id: string, track: string, extra: object) =>
    run("clip.add", {
      timeline: "main",
      track,
      id,
      start: "1",
      duration: "2",
      ...extra,
    });
  const plan = () => {
    const result = buildRenderPlan(store.getState(), "main");
    if (!result) throw new Error("no plan");
    return result;
  };
  return { run, addClip, plan, store, lower: lower.id };
}

const red = { source: { kind: "color", color: "#ff0000" } };

describe("the render plan", () => {
  it("has the size of the first format, and black behind everything", () => {
    const { plan } = setup();
    expect(plan()).toMatchObject({ width: 1920, height: 1080, background: "#000000", layers: [] });
  });

  it("goes back to front: the first track is furthest back", () => {
    const { addClip, plan, lower } = setup();
    addClip("front", "upper", red);
    addClip("back", lower, red);
    expect(plan().layers.map(({ id }) => id)).toEqual(["back", "front"]);
  });

  it("points at a file by its content, and keeps the time in the file", () => {
    const { addClip, plan, lower } = setup();
    addClip("c", lower, { offset: "1/2", source: { kind: "video", media: { asset: "a" } } });
    expect(plan().layers[0]).toMatchObject({
      start: 1,
      end: 3,
      offset: 0.5,
      source: { kind: "video", file: "sha256-a" },
    });
  });

  it("leaves out what does not show", () => {
    const { addClip, run, plan, lower } = setup();
    addClip("gone", lower, { ...red, hidden: true });
    addClip("shown", "upper", red);
    run("track.update", { timeline: "main", track: "upper", changes: { hidden: true } });
    expect(plan().layers).toEqual([]);
  });

  it("skips a clip whose file is unknown instead of failing", () => {
    const { addClip, plan, lower } = setup();
    addClip("c", lower, { source: { kind: "video", media: { asset: "missing" } } });
    expect(plan().layers).toEqual([]);
  });
});

describe("a render plan with clips that a drag holds", () => {
  it("draws them where the drag has them, and keeps the project and every other layer as it is", () => {
    const { addClip, plan, store, lower } = setup();
    addClip("c", lower, { offset: "1/2", source: { kind: "video", media: { asset: "a" } } });
    addClip("other", "upper", red);
    const before = plan();
    const held = new Map([["c", { start: "2", duration: "1", offset: "1" }]]);
    const holding = buildRenderPlan(store.getState(), "main", undefined, held);
    expect(holding?.layers.find(({ id }) => id === "c")).toMatchObject({
      start: 2,
      end: 3,
      offset: 1,
    });
    expect(holding?.layers.find(({ id }) => id === "other")).toBe(
      before.layers.find(({ id }) => id === "other"),
    );
    expect(store.getState().timelines["main"]?.clips["c"]).toMatchObject({ start: "1" });
    // Without an offset there, the clip starts at the start of its file.
    const none = buildRenderPlan(
      store.getState(),
      "main",
      undefined,
      new Map([["c", { start: "1", duration: "2" }]]),
    );
    expect(none?.layers.find(({ id }) => id === "c")?.offset).toBe(0);
    // Let go, the plan is what it was: the same layers, so nothing is sent again.
    expect(samePlan(plan(), before)).toBe(true);
  });
});

describe("a layer of the render plan", () => {
  const keys = (...times: readonly string[]): PropertyValue => ({
    keys: times.map((time, index) => ({ time, value: index * 10 })),
  });

  function withClip(extra: object) {
    const context = setup();
    context.addClip("c", context.lower, { ...red, ...extra });
    const layer = () => {
      const found = context.plan().layers[0];
      if (!found) throw new Error("no layer");
      return found;
    };
    return { ...context, layer };
  }

  it("has its properties as channels, and nothing for what it does not have", () => {
    const { layer } = withClip({
      properties: { opacity: 0.5, "transform.x": keys("0", "1"), "audio.volume": -6 },
    });
    expect(Object.keys(layer().channels).toSorted()).toEqual(["opacity", "transform.x"]);
    expect(layer().channels["opacity"]).toEqual({ kind: "still", value: 0.5 });
    expect(layer().channels["transform.x"]).toMatchObject({ kind: "curve", type: "number" });
  });

  it("has the kind of value of the property", () => {
    const { layer } = withClip({ properties: { "transform.rotation": keys("0", "1") } });
    expect(layer().channels["transform.rotation"]).toMatchObject({ type: "angle" });
  });

  it.each([
    [{}, "contain"],
    [{ fit: "contain" }, "contain"],
    [{ fit: "cover" }, "cover"],
    [{ fit: "stretch" }, "stretch"],
    [{ fit: "fixed" }, "fixed"],
  ])("with properties %j fits by %s", (properties, fit) => {
    expect(withClip({ properties }).layer().fit).toBe(fit);
  });

  it("goes by the first key of a fit that has keys, which only a hand-written project can", () => {
    const { layer, store } = withClip({});
    const state = store.getState();
    const main = state.timelines["main"];
    const added = main?.clips["c"] as ClipState;
    const curve = {
      keys: [
        { time: "0", value: "cover" },
        { time: "1", value: "fixed" },
      ],
    };
    const handWritten = { ...added, properties: { fit: curve } };
    const next = {
      ...state,
      timelines: { ...state.timelines, main: { ...main, clips: { c: handWritten } } },
    } as ProjectState;
    expect(buildRenderPlan(next, "main")?.layers[0]?.fit).toBe("cover");
    expect(layer().fit).toBe("contain");
  });

  it("has its enter and exit in seconds, also the ones that are no decimal", () => {
    const enter = { type: "fade", duration: "1/2" };
    const exit = { type: "fade", duration: "1/3", curve: [0.42, 0, 1, 1] };
    const { layer } = withClip({ start: "1", duration: "2", enter, exit });
    const how = { kind: "built-in", type: "fade" };
    expect(layer().enter).toEqual({ how, start: 1, end: 1.5, duration: 0.5 });
    expect(layer().exit).toEqual({
      how,
      start: 3 - 1 / 3,
      end: 3,
      duration: 1 / 3,
      curve: [0.42, 0, 1, 1],
    });
  });

  it("has no transitions without any", () => {
    const { layer } = withClip({});
    expect(layer()).not.toHaveProperty("enter");
    expect(layer()).not.toHaveProperty("exit");
  });

  it("makes a transition no longer than its clip, and a fade of what this editor cannot do", () => {
    const { layer, store } = withClip({ start: "1", duration: "2" });
    const state = store.getState();
    const clip = state.timelines["main"]?.clips["c"] as ClipState;
    const hand = (changes: Partial<ClipState>) =>
      ({
        ...state,
        timelines: {
          ...state.timelines,
          main: { ...state.timelines["main"], clips: { c: { ...clip, ...changes } } },
        },
      }) as ProjectState;
    const planned = (changes: Partial<ClipState>) =>
      buildRenderPlan(hand(changes), "main")?.layers[0];
    const enter = planned({ enter: { type: "fade", duration: "5" } })?.enter;
    expect(enter).toMatchObject({ start: 1, end: 3, duration: 2 });
    expect(enter).not.toHaveProperty("missing");
    const star = planned({ exit: { type: "plugin.star", duration: "1" } })?.exit;
    expect(star).toMatchObject({
      how: { kind: "built-in", type: "fade" },
      start: 2,
      missing: true,
    });
    // What comes with the editor is drawn as it says, with what its code gets.
    const values = { direction: "up", softness: 0.1 };
    const wipe = planned({ exit: { type: "wipe", values, duration: "1" } })?.exit;
    expect(wipe).toEqual({
      how: { kind: "built-in", type: "wipe", values },
      start: 2,
      end: 3,
      duration: 1,
    });
    // What it does not set is the default.
    const push = planned({ enter: { type: "push", duration: "1" } })?.enter;
    expect(push).toMatchObject({
      how: { type: "push", values: { direction: "left" } },
      overshoot: true,
    });
    const typo = planned({ exit: { type: "fdae", duration: "1" } })?.exit;
    expect(typo).toMatchObject({ how: { type: "fade" }, missing: true });
    expect(layer()).not.toHaveProperty("enter");
  });

  it("leaves out the end of a clip where a join is, while joins are not drawn yet", () => {
    const { store, lower } = withClip({
      start: "1",
      duration: "2",
      exit: { type: "fade", duration: "1" },
    });
    const state = store.getState();
    const main = state.timelines["main"];
    if (!main) throw new Error("no timeline");
    const next = {
      id: "d",
      start: "3",
      duration: "2",
      source: red.source,
      track: lower,
      enter: { type: "fade", duration: "1" },
    };
    const join = { track: lower, from: "c", to: "d", transition: { type: "fade", duration: "1" } };
    const joined = (joins: object, hidden = false) =>
      buildRenderPlan(
        {
          ...state,
          timelines: {
            main: {
              ...main,
              clips: { ...main.clips, d: { ...next, ...(hidden && { hidden }) } },
              joins,
            },
          },
        } as ProjectState,
        "main",
      )?.layers;
    const [before, after] = joined({ j: join }) ?? [];
    expect(before).not.toHaveProperty("exit");
    expect(after).not.toHaveProperty("enter");
    // A join somewhere else, or with a side that does not show, is as if it were not there.
    const [apart] = joined({ j: { ...join, to: "gone" } }) ?? [];
    expect(apart?.exit).toBeDefined();
    const [alone] = joined({ j: join }, true) ?? [];
    expect(alone?.exit).toBeDefined();
    const [partly] = joined({ j: { from: "c", to: "d", track: lower } }) ?? [];
    expect(partly?.exit).toBeDefined();
  });

  it("shows keys in the same place on the timeline after cutting and trimming", () => {
    const { run, plan, layer } = withClip({
      id: "c",
      start: "2",
      duration: "8",
      offset: "1",
      properties: {
        "transform.x": {
          keys: [
            { time: "1", value: 0 },
            { time: "9", value: 80 },
          ],
        },
      },
    });
    const xOn = (seconds: number) => {
      const shown = plan().layers.find(({ start, end }) => seconds >= start && seconds < end);
      const channel = shown?.channels["transform.x"];
      return shown && channel && sample(channel, clockOf(shown, seconds));
    };
    const moments = [2.5, 3, 5, 6.25, 9.75];
    const before = moments.map(xOn);
    expect(before[1]).toBeCloseTo(10, 9);
    expect(layer().offset).toBe(1);

    run("clip.split", { timeline: "main", clip: "c", at: "5" });
    expect(moments.map(xOn)).toEqual(before);

    run("clip.trim", { timeline: "main", clip: "c", start: "3" });
    expect(moments.slice(1).map(xOn)).toEqual(before.slice(1));
  });

  it("shows keys in the same place when a picture grows past the start of its clock", () => {
    const { run, plan } = withClip({
      start: "5",
      duration: "2",
      properties: {
        opacity: {
          keys: [
            { time: "0", value: 0 },
            { time: "2", value: 1 },
          ],
        },
      },
    });
    const opacity = (seconds: number) => {
      const [shown] = plan().layers;
      return shown && opacityAt(shown, seconds);
    };
    const before = opacity(6);
    run("clip.trim", { timeline: "main", clip: "c", start: "3" });
    expect(opacity(6)).toBe(before);
  });
});

describe("a render plan for a version", () => {
  function twoFormats() {
    const project = createProject({ name: "画幅" });
    const vertical = { id: "vertical", name: "竖屏", width: 1080, height: 1920, fps: "30" };
    const formats = [...project.manifest.formats, vertical];
    const manifest = { ...project.manifest, formats };
    return ProjectStore.create({ ...project, manifest }).getState();
  }

  it("uses the first format by itself", () => {
    expect(buildRenderPlan(twoFormats(), "main")).toMatchObject({ width: 1920, height: 1080 });
  });

  it("can be for another format, which has its own stage", () => {
    expect(buildRenderPlan(twoFormats(), "main", { format: "vertical" })).toMatchObject({
      width: 1080,
      height: 1920,
      stage: { width: 1080, height: 1920 },
    });
  });

  it("is not there for a format that is not", () => {
    expect(buildRenderPlan(twoFormats(), "main", { format: "nothing" })).toBeUndefined();
  });

  it("gets its properties from one place", () => {
    const { addClip, store, lower } = setup();
    addClip("c", lower, { ...red, properties: { opacity: 0.5 } });
    const clip = store.getState().timelines["main"]?.clips["c"] as ClipState;
    expect(effectiveProperties(clip, { format: "landscape" })).toBe(clip.properties);
  });
});

describe("comparing render plans", () => {
  const opacity = (value: number) => ({
    timeline: "main",
    edits: [{ owner: { clip: "b" }, path: "opacity", op: "set", value }],
  });

  function twoClips() {
    const context = setup();
    context.addClip("a", context.lower, red);
    context.addClip("b", "upper", red);
    return context;
  }

  it("finds nothing new when nothing changed", () => {
    const { plan } = twoClips();
    expect(samePlan(plan(), plan())).toBe(true);
  });

  it("finds a changed value, and a change that was taken back again", () => {
    const { run, plan, store } = twoClips();
    const before = plan();
    run("property.edit", opacity(0.5));
    const after = plan();
    expect(samePlan(before, after)).toBe(false);
    store.undo();
    expect(samePlan(after, plan())).toBe(false);
  });

  it("builds again only what changed", () => {
    const { run, plan } = twoClips();
    const before = plan();
    run("property.edit", opacity(0.5));
    const after = plan();
    expect(after.layers[0]).toBe(before.layers[0]);
    expect(after.layers[1]).not.toBe(before.layers[1]);
  });

  it("finds what changed elsewhere than in a layer", () => {
    const { plan, run } = twoClips();
    const before = plan();
    run("track.update", { timeline: "main", track: "upper", changes: { hidden: true } });
    expect(samePlan(before, plan())).toBe(false);
  });

  it.each([
    ["the width", { width: 1280 }],
    ["the height", { height: 720 }],
    ["the background", { background: "#ffffff" }],
    ["the camera", { camera: {} }],
  ])("finds another %s", (_, change) => {
    const { plan } = twoClips();
    const before = plan();
    expect(samePlan(before, { ...before, ...change })).toBe(false);
  });

  it("finds a layer more or less, and another order", () => {
    const { plan } = twoClips();
    const before = plan();
    expect(samePlan(before, { ...before, layers: before.layers.slice(1) })).toBe(false);
    expect(samePlan(before, { ...before, layers: before.layers.toReversed() })).toBe(false);
  });

  it("finds a file that changed under a clip", () => {
    const { addClip, lower, store } = setup();
    addClip("c", lower, { source: { kind: "image", media: { asset: "a" } } });
    const state = store.getState();
    const before = buildRenderPlan(state, "main");
    const asset = state.assets?.["a"];
    const next = { ...state, assets: { a: { ...asset, hash: "sha256-b" } } } as ProjectState;
    const after = buildRenderPlan(next, "main");
    expect(after?.layers[0]?.source).toEqual({ kind: "image", file: "sha256-b" });
    expect(before && after && samePlan(before, after)).toBe(false);
  });

  it("prepares keys once, however often a plan is built", () => {
    const value: PropertyValue = {
      keys: [
        { time: "0", value: 0 },
        { time: "1", value: 1 },
      ],
    };
    expect(channelOf(value, "number")).toBe(channelOf(value, "number"));
    expect(channelOf(value, "number")).not.toBe(channelOf(value, "angle"));
  });
});

describe("a large project", () => {
  const CLIPS = 5000;
  const KEYS_PER_CLIP = 10;

  /** Straight into the state, because going through 5000 commands is not what is being measured. */
  function large() {
    const { addClip, store, lower } = setup();
    addClip("seed", lower, red);
    const state = store.getState();
    const main = state.timelines["main"];
    const seed = main?.clips["seed"] as ClipState;
    const keys = Array.from({ length: KEYS_PER_CLIP }, (_, index) => ({
      time: String(index / 2),
      value: index,
    }));
    const clips = Object.fromEntries(
      Array.from({ length: CLIPS }, (_, index) => {
        const id = `clip${index}`;
        const clip: ClipState = {
          ...seed,
          id,
          start: String(index * 5),
          duration: "5",
          properties: { "transform.x": { keys } },
        };
        return [id, clip] as const;
      }),
    );
    const timelines = { ...state.timelines, main: { ...main, clips } };
    return { ...state, timelines } as ProjectState;
  }

  it("a change to one clip leaves all the others as they were", () => {
    const state = large();
    const first = buildRenderPlan(state, "main");
    if (!first) throw new Error("no plan");
    expect(first.layers).toHaveLength(CLIPS);
    const main = state.timelines["main"];
    const changed = {
      ...main?.clips["clip2500"],
      properties: { "transform.x": 5 },
    } as ClipState;
    const clips = { ...main?.clips, clip2500: changed };
    const next = {
      ...state,
      timelines: { ...state.timelines, main: { ...main, clips } },
    } as ProjectState;
    const second = buildRenderPlan(next, "main");
    if (!second) throw new Error("no plan");
    expect(samePlan(first, second)).toBe(false);
    // Doing nothing again for all of them is what makes this cheap. A clock would only tell how
    // busy the machine is.
    const rebuilt = second.layers.filter((layer, index) => layer !== first.layers[index]);
    expect(rebuilt.map(({ id }) => id)).toEqual(["clip2500"]);
  });
});

describe("the audio plan", () => {
  function withSound() {
    const context = setup();
    const { run, addClip } = context;
    run("track.add", { timeline: "main", id: "one", kind: "audio" });
    run("track.add", { timeline: "main", id: "two", kind: "audio" });
    const source = { kind: "audio", media: { asset: "a" } };
    addClip("first", "one", { source, offset: "1/2" });
    addClip("second", "two", { source, properties: { "audio.volume": -20 } });
    const sounds = () => buildAudioPlan(context.store.getState(), "main").sounds;
    return { ...context, sounds };
  }

  it("has every audio clip, with its place in the file and its volume", () => {
    const { sounds } = withSound();
    expect(sounds()).toHaveLength(2);
    expect(sounds()[0]).toMatchObject({ file: "sha256-a", start: 1, end: 3, offset: 0.5, gain: 1 });
    expect(sounds()[1]?.gain).toBeCloseTo(0.1);
  });

  it("leaves out muted tracks", () => {
    const { run, sounds } = withSound();
    run("track.update", { timeline: "main", track: "one", changes: { muted: true } });
    expect(sounds().map(({ id }) => id)).toEqual(["second"]);
  });

  it("plays only the solo track, even over a mute", () => {
    const { run, sounds } = withSound();
    run("track.update", { timeline: "main", track: "two", changes: { solo: true, muted: true } });
    expect(sounds().map(({ id }) => id)).toEqual(["second"]);
  });

  it("is empty for a timeline that is gone", () => {
    const { store } = withSound();
    expect(buildAudioPlan(store.getState(), "nothing").sounds).toEqual([]);
    expect(buildMixPlan(store.getState(), "nothing")).toEqual({ sounds: [], tracks: [] });
  });
});

describe("the plan of the mix engine", () => {
  /** Two tracks of sound, the first with a volume of its own, as only a file can have it so far. */
  function withTracks() {
    const context = setup();
    const { run, addClip } = context;
    run("track.add", { timeline: "main", id: "one", kind: "audio" });
    run("track.add", { timeline: "main", id: "two", kind: "audio" });
    const source = { kind: "audio", media: { asset: "a" } };
    addClip("first", "one", { source, offset: "1/2", properties: { "audio.volume": -3 } });
    addClip("second", "two", { source, properties: { "audio.volume": -20 } });
    const louder = (state: ProjectState): ProjectState => {
      const main = state.timelines.main;
      if (!main) throw new Error("no timeline");
      const one = { ...main.tracks.one, properties: { "audio.volume": -6 } } as TrackState;
      const tracks = { ...main.tracks, one };
      return { ...state, timelines: { ...state.timelines, main: { ...main, tracks } } };
    };
    return { ...context, louder };
  }

  it("has the gains of clip and track apart, and the audio plan is what of it is heard", () => {
    const { store, louder, run } = withTracks();
    const state = louder(store.getState());
    const mix = buildMixPlan(state, "main");
    // After the track of sound that a new project has.
    expect(mix.tracks.slice(-2)).toEqual([
      { id: "one", gain: 10 ** (-6 / 20), muted: false, solo: false },
      { id: "two", gain: 1, muted: false, solo: false },
    ]);
    expect(mix.sounds.map(({ track }) => track)).toEqual(["one", "two"]);
    expect(mix.sounds[0]?.gain).toBeCloseTo(10 ** (-3 / 20), 12);
    expect(buildAudioPlan(state, "main")).toEqual(mix);
    run("track.update", { timeline: "main", track: "one", changes: { muted: true } });
    const heard = buildAudioPlan(store.getState(), "main");
    expect(heard.sounds.map(({ id }) => id)).toEqual(["second"]);
    expect(buildAudioPlan(store.getState(), "main", "one").sounds.map(({ id }) => id)).toEqual([
      "first",
    ]);
  });

  it("keeps muted tracks and their sounds, which the engine leaves out", () => {
    const { run, store } = withTracks();
    run("track.update", { timeline: "main", track: "one", changes: { muted: true } });
    const mix = buildMixPlan(store.getState(), "main");
    expect(mix.sounds.map(({ id }) => id)).toEqual(["first", "second"]);
    expect(audibleTracks(mix.tracks).has("one")).toBe(false);
    expect(audibleTracks(mix.tracks).has("two")).toBe(true);
    run("track.update", { timeline: "main", track: "one", changes: { solo: true } });
    expect([...audibleTracks(buildMixPlan(store.getState(), "main").tracks)]).toEqual(["one"]);
  });

  it("says how high a sound is only where that is not as in its file", () => {
    const { store, addClip } = withTracks();
    const source = { kind: "audio", media: { asset: "a" } };
    const add = (id: string, start: string, more: object) =>
      addClip(id, "one", { source, start, ...more });
    const slow = { time: { speed: 0.5 } };
    add("kept", "20", slow);
    add("tape", "30", { ...slow, properties: { "audio.preservePitch": false } });
    add("own", "40", { properties: { "audio.preservePitch": false, "audio.pitch": -3 } });
    const state = store.getState();
    const own = state.timelines["main"]?.clips["own"];
    if (!own) throw new Error("no clip");
    // As a file written by hand can have it: the first of its keys counts, up to two octaves.
    const written = { "audio.pitch": { keys: [{ time: "0", value: 90 }] } };
    const plan = (clip: typeof own) => {
      const main = state.timelines["main"] as NonNullable<(typeof state.timelines)["main"]>;
      const timeline = { ...main, clips: { ...main.clips, own: clip } };
      const timelines = { ...state.timelines, main: timeline };
      return Object.fromEntries(
        buildMixPlan({ ...state, timelines }, "main").sounds.map(({ id, pitch, tape }) => [
          id,
          { ...(pitch !== undefined && { pitch }), ...(tape && { tape }) },
        ]),
      );
    };
    expect(plan(own)).toMatchObject({ first: {}, kept: {}, tape: { tape: true } });
    expect(plan(own)["own"]).toEqual({ pitch: -3 });
    expect(plan(own)["kept"]).toEqual({});
    expect(plan({ ...own, properties: written } as typeof own)["own"]).toEqual({ pitch: 24 });
  });

  it("has what people try out", () => {
    const { store } = withTracks();
    const mix = buildMixPlan(
      store.getState(),
      "main",
      new Map([["second", new Map([["audio.volume", 0]])]]),
    );
    expect(mix.sounds[1]?.gain).toBe(1);
  });
});

describe("the volume and the pan in the mix", () => {
  const keys = (...pairs: readonly (readonly [string, number])[]) => ({
    keys: pairs.map(([time, value]) => ({ time, value })),
  });

  /** A clip of sound at 2 s on the timeline whose file starts at 0.5 s, on a track of its own. */
  function withClip(properties: Record<string, PropertyValue>, track?: Record<string, unknown>) {
    const context = setup();
    const { run, addClip } = context;
    run("track.add", { timeline: "main", id: "one", kind: "audio" });
    const source = { kind: "audio", media: { asset: "a" } };
    addClip("c", "one", { source, start: "2", offset: "1/2", properties });
    if (track) {
      const edits = Object.entries(track).map(([path, value]) => ({
        owner: { track: "one" },
        path,
        op: "set",
        value,
      }));
      run("property.edit", { timeline: "main", edits });
    }
    const plan = () => buildMixPlan(context.store.getState(), "main");
    const sound = () => plan().sounds[0] as MixSound;
    const track1 = () => plan().tracks.find(({ id }) => id === "one") as MixTrack;
    return { ...context, plan, sound, track: track1 };
  }

  it("goes evenly in decibels between keys, on the clock of the clip", () => {
    // Keys at 1 and 2 on the clock of the clip, which is at 0.5 when the clip starts at 2 s.
    const { sound } = withClip({ "audio.volume": keys(["1", 0], ["2", -20]) });
    const one = sound();
    expect(one.volume?.kind).toBe("curve");
    expect(gainAt(one, 2.5)).toBe(1);
    expect(gainAt(one, 3.5)).toBeCloseTo(0.1, 12);
    // Halfway in decibels, not halfway in gain (which would be 0.55, −5.2 dB).
    expect(gainAt(one, 3)).toBeCloseTo(10 ** (-10 / 20), 12);
    expect(clockOfSound(one, 3)).toBe(1.5);
  });

  it("is silent from −96 dB down, and has no lower limit for what is written", () => {
    expect(gainOfDecibels(-96)).toBe(0);
    expect(gainOfDecibels(-200)).toBe(0);
    expect(gainOfDecibels(-95.9)).toBeGreaterThan(0);
    expect(gainOfDecibels(SILENT_DECIBELS)).toBe(0);
    const { sound } = withClip({ "audio.volume": -120 });
    expect(sound().gain).toBe(0);
    expect(sound().volume).toBeUndefined();
    const keyed = withClip({ "audio.volume": keys(["0", -96], ["2", 0]) }).sound();
    // Its clock reads 0 at 1.5 s on the timeline.
    expect(gainAt(keyed, 1.5)).toBe(0);
    expect(gainAt(keyed, 3.5)).toBeGreaterThan(0);
  });

  it("has the keys of a track on the timeline's time", () => {
    const { track } = withClip({}, { "audio.volume": keys(["1", 0], ["2", -20]) });
    const one = track();
    expect(trackGainAt(one, 1)).toBe(1);
    expect(trackGainAt(one, 1.5)).toBeCloseTo(10 ** (-10 / 20), 12);
    expect(trackGainAt(one, 2)).toBeCloseTo(0.1, 12);
  });

  it("has a pan only where it is not the middle, still or with keys", () => {
    expect(withClip({ "audio.pan": 0 }).sound().pan).toBeUndefined();
    expect(withClip({}).sound().pan).toBeUndefined();
    expect(withClip({ "audio.pan": -1 }).sound().pan).toEqual({ kind: "still", value: -1 });
    const keyed = withClip({ "audio.pan": keys(["0", -1], ["1", 1]) }).sound().pan;
    expect(keyed && keyed.kind === "curve" && sample(keyed, 0.5)).toBe(0);
    const { track } = withClip({}, { "audio.pan": 0.5 });
    expect(track().pan).toEqual({ kind: "still", value: 0.5 });
  });

  it("takes keys that people try out", () => {
    const { store } = withClip({ "audio.volume": -6 });
    const tried = new Map([["c", new Map([["audio.volume", keys(["0", 0], ["1", -20])]])]]);
    const tryingNothing = new Map([["c", new Map([["audio.volume", undefined]])]]);
    const sound = buildMixPlan(store.getState(), "main", tried).sounds[0] as MixSound;
    expect(sound.volume?.kind).toBe("curve");
    expect(buildMixPlan(store.getState(), "main", tryingNothing).sounds[0]?.gain).toBe(1);
  });
});
