import type { Registration } from "@animaquill/core";
import { describe, expect, it, vi } from "vitest";
import { SceneHandles } from "./scene-handles.ts";

const registration: Registration = {
  objects: [{ id: "arm", properties: [{ path: "x", type: "number", default: 0 }] }],
  elements: [],
  complete: true,
  params: {},
};

const move = { kind: "move", id: "m", at: [1, 2], bind: { x: "x" } };
const raw = [
  { object: "arm", handles: [move, { kind: "move", id: "n", at: [0, 0], bind: { x: "y" } }] },
];

describe("the handles scenes say their objects have", () => {
  it("only count from the clip that was asked", () => {
    const handles = new SceneHandles({ schedule: (run) => (run(), () => {}) });
    const changed = vi.fn();
    handles.subscribe(changed);
    expect(handles.of("c", "r", 0, registration)).toEqual([]);
    handles.note("c", "r", 0, raw);
    expect(changed).not.toHaveBeenCalled();
    handles.want(["c"]);
    handles.note("c", "r", 0, raw);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(handles.of("c", "r", 0, registration)).toEqual([{ object: "arm", handles: [move] }]);
  });

  it("are only true of the clip, the state of its scene and the frame they were said of", () => {
    const handles = new SceneHandles();
    handles.want(["c"]);
    handles.note("c", "r", 3, raw);
    expect(handles.of("d", "r", 3, registration)).toEqual([]);
    expect(handles.of("c", "other", 3, registration)).toEqual([]);
    expect(handles.of("c", "r", 4, registration)).toEqual([]);
    expect(handles.of("c", "r", 3, undefined)).toEqual([]);
    expect(handles.of("c", "r", 3, registration)).toHaveLength(1);
  });

  it("are read once for what the scene registered, and again when that changes", () => {
    const handles = new SceneHandles();
    handles.want(["c"]);
    handles.note("c", "r", 0, raw);
    const first = handles.of("c", "r", 0, registration);
    expect(handles.of("c", "r", 0, registration)).toBe(first);
    const more: Registration = {
      ...registration,
      objects: [{ id: "arm", properties: [{ path: "y", type: "number" }] }],
    };
    expect(handles.of("c", "r", 0, more)).toEqual([
      { object: "arm", handles: [{ kind: "move", id: "n", at: [0, 0], bind: { x: "y" } }] },
    ]);
  });

  it("say who to ask whenever that changes, and only then", () => {
    const handles = new SceneHandles();
    const asked = vi.fn();
    handles.subscribeWanted(asked);
    handles.want(["c"]);
    handles.want(["c"]);
    handles.want([]);
    expect(asked).toHaveBeenCalledTimes(2);
    expect(handles.wanted).toEqual([]);
    handles.want(["c", "d"]);
    handles.want(["d", "c"]);
    expect(asked).toHaveBeenCalledTimes(3);
  });

  it("are kept for each clip, also while another one is asked", () => {
    const handles = new SceneHandles({ schedule: (run) => (run(), () => {}) });
    handles.want(["c", "d"]);
    handles.note("c", "r", 0, raw);
    handles.note("d", "s", 7, raw);
    expect(handles.of("c", "r", 0, registration)).toHaveLength(1);
    expect(handles.of("d", "s", 7, registration)).toHaveLength(1);
    // The pointer goes off one and comes back: what it said is there, without another answer.
    handles.want(["c"]);
    handles.note("d", "s", 7, []);
    expect(handles.of("d", "s", 7, registration)).toHaveLength(1);
    handles.want(["c", "d"]);
    expect(handles.of("d", "s", 7, registration)).toHaveLength(1);
    const changed = vi.fn();
    handles.subscribe(changed);
    handles.note("d", "s", 7, []);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(handles.of("d", "s", 7, registration)).toEqual([]);
    expect(handles.of("c", "r", 0, registration)).toHaveLength(1);
  });

  it("are forgotten once many other clips were asked since", () => {
    const handles = new SceneHandles();
    handles.want(["old"]);
    handles.note("old", "r", 0, raw);
    handles.want(["c"]);
    handles.note("c", "r", 0, raw);
    for (let index = 0; index < 20; index += 1) handles.want(["c", `d${index}`]);
    expect(handles.of("old", "r", 0, registration)).toEqual([]);
    expect(handles.of("c", "r", 0, registration)).toHaveLength(1);
  });
});

describe("a scene that answers a lot", () => {
  function scheduled() {
    const runs: (() => void)[] = [];
    const schedule = vi.fn((run: () => void) => {
      runs.push(run);
      return () => runs.splice(runs.indexOf(run), 1);
    });
    const flush = () => {
      for (const run of runs.splice(0)) run();
    };
    return { schedule, flush, pending: () => runs.length };
  }

  it("makes nothing look again with answers of another frame or state, and keeps the last", () => {
    const { schedule } = scheduled();
    // Slow enough to be no flood.
    let now = 0;
    const handles = new SceneHandles({ schedule, now: () => (now += 1000) });
    const changed = vi.fn();
    handles.subscribe(changed);
    handles.want(["c"]);
    expect(handles.of("c", "r", 5, registration)).toEqual([]);
    for (let index = 0; index < 1000; index += 1) handles.note("c", "r", 6 + (index % 3), raw);
    for (let index = 0; index < 1000; index += 1) handles.note("c", "other", 5, raw);
    expect(schedule).not.toHaveBeenCalled();
    expect(changed).not.toHaveBeenCalled();
    // The playhead got there after the answer: it is still there to be read.
    handles.note("c", "r", 9, raw);
    expect(handles.of("c", "r", 9, registration)).toHaveLength(1);
  });

  it("looks at answers for what shows once a frame of the screen, however many came", () => {
    const { schedule, flush, pending } = scheduled();
    const handles = new SceneHandles({ schedule });
    const changed = vi.fn();
    handles.subscribe(changed);
    handles.want(["c"]);
    handles.of("c", "r", 0, registration);
    for (let index = 0; index < 10; index += 1) handles.note("c", "r", 0, raw);
    expect(pending()).toBe(1);
    expect(changed).not.toHaveBeenCalled();
    flush();
    expect(changed).toHaveBeenCalledTimes(1);
    expect(handles.of("c", "r", 0, registration)).toHaveLength(1);
  });

  it("says that there is something new as soon as there is, for who looks before that", () => {
    const { schedule } = scheduled();
    const handles = new SceneHandles({ schedule });
    handles.want(["c"]);
    handles.of("c", "r", 0, registration);
    const before = handles.getVersion();
    expect(handles.hasSaid("c")).toBe(false);
    handles.note("c", "r", 0, raw);
    expect(handles.hasSaid("c")).toBe(true);
    const said = handles.getVersion();
    expect(said).not.toBe(before);
    handles.noteCover("c", "r", 0, { columns: 1, rows: 1, cells: Uint8Array.of(0) });
    expect(handles.getVersion()).not.toBe(said);
  });

  it("knows whether there is a picture of the code as it is now, on whichever frame", () => {
    const { schedule } = scheduled();
    const handles = new SceneHandles({ schedule });
    const cover = { columns: 1, rows: 1, cells: Uint8Array.of(0) };
    handles.want(["c"]);
    handles.of("c", "r", 3, registration);
    // What the scene says itself comes before its first picture as well.
    handles.note("c", "r", 3, raw);
    expect(handles.hasPicture("c", "r")).toBe(false);
    let last = handles.getVersion();
    const isNew = () => last !== (last = handles.getVersion());
    handles.noteCover("c", "r", 0, cover);
    expect([handles.hasPicture("c", "r"), isNew()]).toEqual([true, true]);
    // Another one of a frame that is not on the picture is no news.
    handles.noteCover("c", "r", 1, cover);
    expect(isNew()).toBe(false);
    expect(handles.hasPicture("c", "other")).toBe(false);
    handles.noteCover("c", "other", 0, cover);
    expect(["r", "other"].map((state) => handles.hasPicture("c", state))).toEqual([false, true]);
    expect(isNew()).toBe(true);
    handles.noteCover("c", "other", 0, undefined);
    expect([handles.hasPicture("c", "other"), isNew()]).toEqual([false, true]);
  });

  it("says once that a scene says too much, and leaves out what is too much", () => {
    let now = 0;
    const tooMany = vi.fn();
    const { schedule } = scheduled();
    const handles = new SceneHandles({ schedule, now: () => now, tooMany });
    handles.want(["c"]);
    handles.of("c", "r", 0, registration);
    const other = [{ object: "arm", handles: [] }];
    for (let index = 0; index < 200; index += 1)
      handles.note("c", "r", 0, index < 100 ? raw : other);
    expect(tooMany).toHaveBeenCalledTimes(1);
    expect(tooMany).toHaveBeenCalledWith("c", "r");
    // What came while it said too much did not count.
    expect(handles.of("c", "r", 0, registration)).toHaveLength(1);
    now += 10_000;
    handles.note("c", "r", 0, other);
    expect(handles.of("c", "r", 0, registration)).toEqual([]);
    expect(tooMany).toHaveBeenCalledTimes(1);
  });

  it("leaves the room of the scenes of other clips alone", () => {
    const tooMany = vi.fn();
    const { schedule } = scheduled();
    const handles = new SceneHandles({ schedule, now: () => 0, tooMany });
    handles.want(["c", "d"]);
    for (let index = 0; index < 200; index += 1) handles.note("c", "r", 0, raw);
    expect(tooMany).toHaveBeenCalledTimes(1);
    handles.note("d", "r", 0, raw);
    expect(tooMany).toHaveBeenCalledTimes(1);
    expect(handles.of("d", "r", 0, registration)).toHaveLength(1);
  });
});
