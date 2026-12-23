import { compare, createProject, parseTime } from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import { clipFileOf, clipStart, orderedTracks } from "./model.ts";
import { buildRenderPlan, type HeldClip } from "./render-plan.ts";
import { madeSoundOf } from "./sound-plan.ts";
import { ProjectStore, type CommandCall } from "./store.ts";
import { lastMediaIn, mediaAt } from "./time-map.ts";
import { clockOf } from "./view.ts";

const FPS = 30;

function setup() {
  const store = ProjectStore.create(createProject({ name: "切开" }));
  const run = (type: string, params: object) => {
    const result = store.execute({ type, params } as CommandCall);
    if (!result.ok) throw new Error(`${result.error.code}: ${JSON.stringify(result.error.params)}`);
  };
  const main = () => store.getState().timelines["main"]!;
  const trackOf = (kind: string) => orderedTracks(main()).find((each) => each.kind === kind)!.id;
  const manifest = { name: "标题", entry: "index.html", runtime: 1 };
  run("scene.add", { id: "title", manifest, files: { "index.html": "<p>a</p>" } });
  const scene = { kind: "scene", scene: "title" };
  const add = (extra: object = {}) =>
    run("clip.add", {
      timeline: "main",
      track: trackOf("video"),
      id: "c",
      start: "1",
      duration: "8",
      offset: "0.5",
      source: scene,
      ...extra,
    });
  const split = (at: string) => {
    const [clip] = Object.values(main().clips).filter((each) => {
      const from = clipStart(each);
      return compare(from, parseTime(at)) < 0 && Number(each.start) + Number(each.duration) > +at;
    });
    run("clip.split", { timeline: "main", clip: clip!.id, at });
  };
  /** What the scene is told on each frame: its moment, and where the clip ends on that clock. */
  const frames = (held?: ReadonlyMap<string, HeldClip>) => {
    const layers = buildRenderPlan(store.getState(), "main", undefined, held)!.layers;
    return Array.from({ length: 10 * FPS }, (_, frame) => {
      const seconds = frame / FPS;
      const layer = layers.find(({ start, end }) => seconds >= start && seconds < end);
      if (!layer) return undefined;
      const now = clockOf(layer, seconds);
      const last = lastMediaIn(layer.time, clockOf(layer, layer.start), clockOf(layer, layer.end));
      return [mediaAt(layer.time, now), layer.sourceEnd ?? last].map((each) => each.toFixed(5));
    });
  };
  const clip = (id = "c") => main().clips[id]!;
  return { store, run, main, trackOf, add, split, frames, clip };
}

describe("a scene that is cut", () => {
  it("shows the same on every frame, however often and in whatever order", () => {
    const { store, add, split, frames, main } = setup();
    add();
    const whole = frames();
    for (const at of ["5", "3", "7"]) {
      split(at);
      expect(frames()).toEqual(whole);
    }
    expect(Object.keys(main().clips)).toHaveLength(4);
    for (let step = 0; step < 3; step++) {
      expect(store.undo().ok).toBe(true);
      expect(frames()).toEqual(whole);
    }
    expect(Object.keys(main().clips)).toHaveLength(1);
    expect(store.redo().ok).toBe(true);
    expect(frames()).toEqual(whole);
  });

  it("ends where people drag the end of a part, and only then", () => {
    const { store, run, add, split, clip, frames } = setup();
    add();
    split("5");
    expect(clip().sourceEnd).toBe("8.5");
    run("clip.move", { timeline: "main", clips: [{ clip: "c", start: "0.5" }] });
    run("clip.trim", { timeline: "main", clip: "c", start: "2" });
    expect(clip().sourceEnd).toBe("8.5");
    // While it is dragged the preview shows what will be.
    const held = { start: "2", duration: "2", offset: "2" };
    const during = frames(new Map([["c", held]])).slice(2 * FPS, 4 * FPS);
    run("clip.trim", { timeline: "main", clip: "c", end: "4" });
    expect(clip().sourceEnd).toBeUndefined();
    expect(frames().slice(2 * FPS, 4 * FPS)).toEqual(during);
    expect(store.undo().ok).toBe(true);
    expect(clip().sourceEnd).toBe("8.5");
  });

  it("ends anew with another length or another scene, and when told to", () => {
    const { store, run, add, split, clip } = setup();
    add();
    split("5");
    const changes = [
      { changes: { duration: "3" } },
      { changes: { source: { kind: "color", color: "#ff0000" } } },
      { changes: {}, clear: ["sourceEnd"] },
    ];
    for (const change of changes) {
      run("clip.update", { timeline: "main", clip: "c", ...change });
      expect(clip().sourceEnd, JSON.stringify(change)).toBeUndefined();
      store.undo();
    }
    run("clip.update", { timeline: "main", clip: "c", changes: { name: "前半段" } });
    expect(clip().sourceEnd).toBe("8.5");
  });

  it.each([
    ["faster", { time: { speed: 2 } }],
    ["backwards", { time: { speed: 1, reverse: true, zero: "9" } }],
    [
      "slower on the way",
      {
        time: {
          speed: [
            { at: "2", speed: 2 },
            { at: "6", speed: 0.5 },
          ],
        },
      },
    ],
    ["standing still", { time: { speed: 0, zero: "3" } }],
    ["starting over", { loop: true, properties: { "param.duration": 3 } }],
  ])("shows the same on every frame with a time of its own: %s", (_name, extra) => {
    const { add, split, frames } = setup();
    add(extra);
    const whole = frames();
    for (const at of ["5", "3", "7"]) {
      split(at);
      expect(frames()).toEqual(whole);
    }
  });

  it("stays on the very frame it is frozen on, however long the still is made", () => {
    const { run, add, frames, clip } = setup();
    add();
    const moment = frames()[8.5 * FPS];
    run("clip.freeze", { timeline: "main", clip: "c", at: "8.5", id: "still", duration: "2" });
    expect(frames()[9 * FPS]).toEqual(moment);
    expect(clip("still").sourceEnd).toBe("8.5");
    run("clip.trim", { timeline: "main", clip: "still", end: "9.5" });
    expect(frames()[9 * FPS]).toEqual(moment);
  });

  it("keeps where it ended when a part gets another speed", () => {
    const { run, add, split, clip } = setup();
    add();
    split("5");
    run("clip.setSpeed", { timeline: "main", clips: ["c"], speed: 2 });
    expect(clip().sourceEnd).toBe("8.5");
  });

  it("goes on the same in what is left under a clip that is put on it", () => {
    const { run, add, frames, trackOf } = setup();
    add();
    const whole = frames();
    const color = { kind: "color", color: "#ff0000" };
    const on = { timeline: "main", track: trackOf("video"), source: color, overlap: "overwrite" };
    run("clip.add", { ...on, start: "4", duration: "1" });
    run("clip.add", { ...on, start: "8", duration: "1" });
    const now = frames();
    for (const [from, to] of [
      [0, 4],
      [5, 8],
    ] as const) {
      expect(now.slice(from * FPS, to * FPS)).toEqual(whole.slice(from * FPS, to * FPS));
    }
  });

  it("brings where it ended along when a part is copied, and into its file and back", () => {
    const { store, run, add, split, clip, trackOf } = setup();
    add();
    split("5");
    const { start: _start, id: _id, ...copy } = clipFileOf(clip());
    run("clip.add", {
      timeline: "main",
      track: trackOf("video"),
      ...copy,
      id: "copy",
      start: "20",
    });
    expect(clip("copy").sourceEnd).toBe(clip().sourceEnd);
    const again = ProjectStore.open(store.exportFiles().files).store!;
    expect(again.getState().timelines["main"]!.clips).toEqual(
      store.getState().timelines["main"]!.clips,
    );
  });

  it("leaves clips alone that no code draws", () => {
    const { add, split, clip } = setup();
    add({ source: { kind: "color", color: "#ff0000" } });
    split("5");
    expect(clip().sourceEnd).toBeUndefined();
  });
});

describe("a sound of code that is cut", () => {
  it("plays the same sound in both parts, also when nothing says how long it is", () => {
    const { store, run, add, main, trackOf, split } = setup();
    const manifest = { name: "声音", entry: "a.js", runtime: 1 };
    run("sound.add", { id: "hit", manifest, files: { "a.js": "1" } });
    if (!orderedTracks(main()).some(({ kind }) => kind === "audio"))
      run("track.add", { timeline: "main", kind: "audio" });
    add({ source: { kind: "sound", sound: "hit" }, track: trackOf("audio") });
    const [whole] = Object.values(main().clips).map((each) => madeSoundOf(store.getState(), each));
    split("5");
    const parts = Object.values(main().clips).map((each) => madeSoundOf(store.getState(), each));
    expect(parts.map((each) => each?.file)).toEqual([whole?.file, whole?.file]);
  });
});
