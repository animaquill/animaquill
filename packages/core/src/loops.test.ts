import { createProject, writeProject } from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import { clockRange, loopSeams, mediaMapOf } from "./clip-time.ts";
import { buildAudioPlan, buildRenderPlan } from "./render-plan.ts";
import { ProjectStore, type CommandResult } from "./store.ts";
import {
  lapAt,
  loopedMedia,
  mapOfLap,
  mapOfTime,
  mediaAt,
  positionOfFrame,
  seamsOf,
  stretchesOf,
  type TimeMap,
} from "./time-map.ts";
import { mediaTimeOf, sceneTimeOf, scenePositionAt } from "./view.ts";

/** Clips whose media starts over at its end: what they show, where, and what commands do to them. */

const MAIN = "timelines/main/timeline.json";

function open(video: object[], sound: object[] = []) {
  const files = writeProject({
    ...createProject({ name: "循环" }),
    scenes: new Map([
      [
        "spin",
        {
          name: "转",
          entry: "index.html",
          runtime: 1,
          params: [{ id: "duration", name: "时长", type: "number" as const, default: 2 }],
        },
      ],
      ["plain", { name: "没有时长", entry: "index.html", runtime: 1 }],
    ]),
  });
  for (const id of ["spin", "plain"]) files.set(`scenes/${id}/index.html`, "<p></p>");
  const timeline = JSON.parse(files.get(MAIN) as string);
  Object.assign(timeline, {
    sections: [{ id: "s", duration: "60" }],
    tracks: [
      { id: "V", kind: "video", clips: video },
      { id: "A", kind: "audio", clips: sound },
    ],
  });
  files.set(MAIN, JSON.stringify(timeline));
  const asset = (kind: string) => ({
    kind,
    path: `assets/${kind}.mp4`,
    storage: "local",
    hash: `sha256-${kind}`,
    info: { duration: "3" },
  });
  files.set("assets.json", JSON.stringify({ assets: { v: asset("video"), a: asset("audio") } }));
  const { store, problems } = ProjectStore.open(files);
  if (!store) throw new Error(JSON.stringify(problems));
  const state = () => store.getState();
  if (!state().timelines["main"]) throw new Error(JSON.stringify(problems));
  const clip = (id = "c") => state().timelines["main"]!.clips[id]!;
  const run = (type: string, params: Record<string, unknown>) =>
    store.execute({ type, params: { timeline: "main", ...params } });
  const layer = (id = "c") => {
    const found = buildRenderPlan(state(), "main")?.layers.find((one) => one.id === id);
    if (!found) throw new Error(`no layer ${id}`);
    return found;
  };
  return { store, state, clip, run, layer };
}

const ok = (result: CommandResult) => {
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.results[0];
};
const film = (more: object = {}) => ({
  id: "c",
  start: "1",
  duration: "3",
  source: { kind: "video", media: { asset: "v" } },
  loop: true,
  ...more,
});

describe("media that starts over", () => {
  it("is at the rest of its length, either way", () => {
    expect([0, 1, 2.9, 3, 4.5, 9, -1, -3].map((at) => loopedMedia(at, 3))).toEqual([
      0, 1, 2.9, 0, 1.5, 0, 2, 0,
    ]);
    // Backwards the end shows, and not the start.
    expect([3, 6, 4.5, 0].map((at) => loopedMedia(at, 3, true))).toEqual([3, 3, 1.5, 3]);
  });

  it("is on the right side of a seam, whatever floats make of it", () => {
    for (let lap = 0; lap < 500; lap += 1) {
      const at = lap * 0.1;
      expect(lapAt(at, 0.1)).toBe(lap);
      expect(loopedMedia(at - 1e-9, 0.1)).toBeLessThan(1e-7);
      expect(loopedMedia(at + 1e-9, 0.1, true)).toBeGreaterThan(0.1 - 1e-7);
    }
  });

  it("has its seams where its clock gets to a whole number of lengths", () => {
    const loop = (map: TimeMap): TimeMap => ({ ...map, loop: 3 });
    expect(seamsOf(loop(mapOfTime({ speed: 1 })), 0, 9)).toEqual([3, 6]);
    expect(seamsOf(loop(mapOfTime({ speed: 2, zero: "1" })), 0, 4)).toEqual([1, 2.5]);
    expect(seamsOf(loop(mapOfTime({ speed: 1, reverse: true, zero: "4" })), 0, 8)).toEqual([
      1, 4, 7,
    ]);
    expect(seamsOf(loop(mapOfTime({ speed: 0 })), 0, 8)).toEqual([]);
    expect(seamsOf(mapOfTime({ speed: 1 }), 0, 9)).toEqual([]);
    const curve = loop(
      mapOfTime({
        speed: [
          { at: "0", speed: 1 },
          { at: "6", speed: 3 },
        ],
      }),
    );
    for (const seam of seamsOf(curve, 0, 9)) {
      expect(Math.min(mediaAt(curve, seam), 3 - mediaAt(curve, seam))).toBeLessThan(1e-6);
    }
    expect(seamsOf(curve, 0, 9)).toHaveLength(7);
  });

  it("goes by in one stretch, in two over a seam, and as a whole", () => {
    const map: TimeMap = { ...mapOfTime({ speed: 1 }), loop: 3 };
    expect(stretchesOf(map, 1, 2)).toEqual([[1, 2]]);
    expect(stretchesOf(map, 4, 6)).toEqual([[1, 3]]);
    expect(stretchesOf(map, 2.5, 3.5)).toEqual([
      [0, 0.5],
      [2.5, 3],
    ]);
    expect(stretchesOf(map, 2, 7)).toEqual([[0, 3]]);
    expect(stretchesOf(undefined, 2, 7)).toEqual([[2, 7]]);
    expect(stretchesOf(mapOfTime({ speed: 2, reverse: true, zero: "9" }), 1, 2)).toEqual([[5, 7]]);
  });

  it("is, one time around at a time, what it is as a whole", () => {
    for (const time of [
      { speed: 1.5, zero: "0.7" },
      { speed: 0.7, reverse: true, zero: "9" },
      {
        speed: [
          { at: "0", speed: 1 },
          { at: "6", speed: 3 },
        ],
      },
    ]) {
      const map: TimeMap = { ...mapOfTime(time), loop: 3 };
      for (let clock = 0.013; clock < 10; clock += 0.17) {
        const { loop: _loop, ...once } = map;
        const lap = lapAt(mediaAt(once, clock), 3, map.direction === -1);
        expect(mediaAt(mapOfLap(map, lap), clock)).toBeCloseTo(mediaAt(map, clock), 9);
      }
    }
  });
});

describe("a clip that loops", () => {
  it("shows its media again and again, in the picture and in the sound", () => {
    const { layer, state } = open(
      [film({ duration: "10", offset: "0.5" })],
      [
        {
          ...film({ id: "heard", duration: "10" }),
          source: { kind: "audio", media: { asset: "a" } },
        },
      ],
    );
    expect([1, 3, 3.5, 4, 9.75].map((at) => mediaTimeOf(layer(), at))).toEqual([
      0.5, 2.5, 0, 0.5, 0.25,
    ]);
    expect(buildAudioPlan(state(), "main").sounds[0]?.time).toMatchObject({ speed: 1, loop: 3 });
  });

  it("says when it starts over, on the timeline, also only for a part of it", () => {
    const { state, clip, run } = open([film({ duration: "10", offset: "0.5" })]);
    expect(loopSeams(state(), clip())).toEqual([3.5, 6.5, 9.5]);
    expect(loopSeams(state(), clip(), 4, 7)).toEqual([6.5]);
    ok(run("clip.setSpeed", { clips: ["c"], speed: 2 }));
    expect(loopSeams(state(), clip())).toEqual([2.25, 3.75, 5.25]);
    ok(run("clip.update", { clip: "c", changes: { loop: false } }));
    expect(loopSeams(state(), clip())).toEqual([]);
  });

  it("can be as long as people like, and start before its media does", () => {
    const { run, clip, state, layer, store } = open([film({ start: "5" })]);
    expect(clockRange(state(), clip())).toEqual({});
    ok(run("clip.trim", { clip: "c", end: "30" }));
    const before = state();
    ok(run("clip.trim", { clip: "c", start: "4" }));
    // It is at the end of the time before, and everything else stays where it was.
    expect(mediaTimeOf(layer(), 4)).toBeCloseTo(2, 9);
    expect(mediaTimeOf(layer(), 5)).toBeCloseTo(0, 9);
    expect(mediaTimeOf(layer(), 9.5)).toBeCloseTo(1.5, 9);
    expect(clip().offset ?? "0").toBe("0");
    store.undo();
    expect(state()).toEqual(before);
    ok(run("clip.update", { clip: "c", changes: { loop: false } }));
    const result = run("clip.trim", { clip: "c", start: "4", end: "7.5" });
    expect(result.ok || result.error.code).toBe("source-start");
  });

  it("takes its keys along when its clock moves for that", () => {
    const keys = [
      { time: "0", value: 0 },
      { time: "1", value: 1 },
    ];
    const { run, clip } = open([film({ start: "5", properties: { opacity: { keys } } })]);
    ok(run("clip.trim", { clip: "c", start: "3.5" }));
    expect(clip().properties?.["opacity"]).toMatchObject({
      keys: [{ time: "1.5" }, { time: "2.5" }],
    });
  });

  it("shows the same after a cut, a slip there and back, and a change of speed there and back", () => {
    const { run, layer, store, state } = open([film({ duration: "10", offset: "0.5" })]);
    const shows = (id: string, at: number) => mediaTimeOf(layer(id), at);
    const moments = [1, 2.2, 3.4, 3.6, 8.1, 10.9];
    const was = moments.map((at) => shows("c", at));
    const before = state();
    ok(run("clip.split", { clip: "c", at: "3.5", piece: "d" }));
    moments.forEach((at, index) => {
      expect(shows(at < 3.5 ? "c" : "d", at)).toBeCloseTo(was[index] as number, 9);
    });
    store.undo();
    ok(run("clip.slip", { clips: ["c"], by: "-7" }));
    expect(shows("c", 1)).toBeCloseTo(loopedMedia(0.5 - 7, 3), 9);
    ok(run("clip.slip", { clips: ["c"], by: "7" }));
    moments.forEach((at, index) => expect(shows("c", at)).toBeCloseTo(was[index] as number, 9));
    store.undo();
    store.undo();
    expect(state()).toEqual(before);
    ok(run("clip.setSpeed", { clips: ["c"], speed: 3.7 }));
    ok(run("clip.setSpeed", { clips: ["c"], speed: 1 }));
    expect(state()).toEqual(before);
  });

  it("with a scene goes by its parameter, and says so when there is none", () => {
    const scene = (id: string, more: object = {}) =>
      film({ id, source: { kind: "scene", scene: "spin" }, duration: "7", ...more });
    const { layer, state } = open([
      scene("c"),
      scene("own", { start: "10", properties: { "param.duration": 1.5 } }),
      scene("none", { start: "20", source: { kind: "scene", scene: "plain" } }),
    ]);
    expect(loopSeams(state(), state().timelines["main"]!.clips["c"]!)).toEqual([3, 5, 7]);
    expect(loopSeams(state(), state().timelines["main"]!.clips["own"]!)).toEqual([
      11.5, 13, 14.5, 16,
    ]);
    expect(mediaMapOf(state(), state().timelines["main"]!.clips["none"]!)).toBeUndefined();

    const fps = { num: 30, den: 1 };
    const spin = layer();
    expect([1, 2.9, 3, 3.5, 7.9].map((at) => scenePositionAt(spin, at, fps))).toEqual([
      0, 57, 0, 15, 27,
    ]);
    // It only knows of the time around it is in, and waits for whoever starts it over.
    const time = sceneTimeOf(spin, 3.5)!;
    expect(time).toMatchObject({ clock: 0, end: 2 });
    expect([60, 75, 119, 120, 150].map((frame) => positionOfFrame(time, frame, fps))).toEqual([
      0, 15, 59, 59, 59,
    ]);
  });
});
