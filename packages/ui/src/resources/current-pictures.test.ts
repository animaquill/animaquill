import { ProjectStore, type CommandCall } from "@animaquill/core";
import { createProject } from "@animaquill/schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CurrentPictures, picturesPlan, type WhereNow } from "./current-pictures.ts";

/** Red and green one after the other, blue after a gap, and a small white one on top of green. */
function project() {
  const store = ProjectStore.create(createProject({ name: "小图" }));
  const [timeline] = Object.keys(store.getState().timelines) as [string];
  const run = (type: string, params: object) => {
    const result = store.execute({ type, params: { timeline, ...params } } as CommandCall);
    if (!result.ok) throw new Error(JSON.stringify(result.error));
  };
  const [bottom] = Object.entries(store.getState().timelines[timeline]!.tracks)
    .filter(([, { kind }]) => kind === "video")
    .map(([id]) => id) as [string];
  run("track.add", { id: "top", kind: "video", name: "上面" });
  const add = (id: string, track: string, start: string, duration: string, color: string) =>
    run("clip.add", { id, track, start, duration, source: { kind: "color", color } });
  add("red", bottom, "0", "3", "#ff0000");
  add("green", bottom, "3", "3", "#00ff00");
  add("blue", bottom, "8", "2", "#0000ff");
  add("white", "top", "4", "1", "#ffffff");
  run("effect.add", { clip: "red", type: "blur" });
  run("property.edit", {
    edits: [{ owner: { clip: "red" }, path: "opacity", op: "set", value: 0.2 }],
  });
  const at = (seconds: number, ...selection: string[]): WhereNow => ({
    state: store.getState(),
    timeline,
    selection: new Set(selection),
    seconds,
  });
  return { store, at };
}

const clips = (where: WhereNow) => picturesPlan(where)?.plan.layers.map(({ id }) => id);

describe("which clips the small pictures are of", () => {
  it("is the one selected and the one after it, or the one in front at the playhead", () => {
    const { at } = project();
    expect(clips(at(1))).toEqual(["red", "green"]);
    expect(clips(at(4.5))).toEqual(["white"]);
    expect(clips(at(4.5, "red"))).toEqual(["red", "green"]);
    // The last of two that follow each other goes with the one before.
    expect(clips(at(4.5, "green"))).toEqual(["red", "green"]);
    expect(clips(at(7, "blue"))).toEqual(["blue"]);
  });

  it("shows them at the playhead or in their middle, without what is on them", () => {
    const { at } = project();
    const plan = picturesPlan(at(1));
    expect(plan).toMatchObject({ from: 1, to: 4.5 });
    const [red] = plan!.plan.layers;
    expect(red?.effects).toBeUndefined();
    expect(red?.channels["opacity"]).toBeUndefined();
    expect(red?.fit).toBe("cover");
    expect(plan?.clip).toBe("from");
    // The last of two that follow each other is the one after the cut, and the one people are at.
    const last = picturesPlan(at(4.5, "green"));
    expect(last).toMatchObject({ clip: "to", from: 1.5, to: 4.5 });
    expect(last?.key).not.toBe(plan?.key);
    // Moving on within a clip is no reason to draw it again.
    expect(picturesPlan(at(2))?.key).toBe(plan?.key);
    expect(picturesPlan(at(4))?.key).not.toBe(plan?.key);
  });
});

describe("drawing them", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("gives the clip people are at, also the last of a row, and none once there is no clip", async () => {
    vi.useFakeTimers();
    const context = { drawImage: vi.fn() };
    vi.stubGlobal(
      "OffscreenCanvas",
      class {
        getContext() {
          return context;
        }
      },
    );
    vi.stubGlobal("createImageBitmap", async () => ({ width: 160, height: 90, close: () => {} }));
    const { at } = project();
    let where = at(4.5, "green");
    let changed = () => {};
    const pictures = new CurrentPictures({
      subscribe: (listener) => {
        changed = listener;
        return () => {};
      },
      now: () => where,
      views: async (_state, _plan, seconds) => seconds.map(() => new Blob()),
    });
    pictures.watch({ isConnected: true } as Element);
    await vi.advanceTimersByTimeAsync(1000);
    const last = pictures.getSnapshot();
    expect(last.clip).toBeDefined();
    expect(last.clip).toBe(last.to);
    expect(last.from).not.toBe(last.to);
    where = at(1, "red");
    changed();
    await vi.advanceTimersByTimeAsync(1000);
    const first = pictures.getSnapshot();
    expect(first.clip).toBeDefined();
    expect(first.clip).toBe(first.from);
    // Another project, with nothing on it yet.
    const empty = ProjectStore.create(createProject({ name: "空" })).getState();
    where = {
      state: empty,
      timeline: Object.keys(empty.timelines)[0]!,
      selection: new Set(),
      seconds: 0,
    };
    changed();
    await vi.advanceTimersByTimeAsync(1000);
    expect(pictures.getSnapshot()).toEqual({});
  });

  it("waits for a moment, draws a clip once, and nothing while no tab shows them", async () => {
    vi.useFakeTimers();
    const { at } = project();
    let where: WhereNow | undefined = at(1);
    const views = vi.fn(async () => [undefined, undefined]);
    let changed = () => {};
    const pictures = new CurrentPictures({
      subscribe: (listener) => {
        changed = listener;
        return () => {};
      },
      now: () => where,
      views,
    });
    const element = { isConnected: true } as Element;
    const stop = pictures.watch(element);
    changed();
    changed();
    expect(views).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(views).toHaveBeenCalledTimes(1);
    where = at(2);
    changed();
    await vi.advanceTimersByTimeAsync(1000);
    expect(views).toHaveBeenCalledTimes(1);
    where = undefined;
    changed();
    await vi.advanceTimersByTimeAsync(1000);
    expect(views).toHaveBeenCalledTimes(1);
    where = at(9);
    changed();
    await vi.advanceTimersByTimeAsync(1000);
    expect(views).toHaveBeenCalledTimes(2);
    where = at(1);
    changed();
    stop();
    await vi.advanceTimersByTimeAsync(1000);
    expect(views).toHaveBeenCalledTimes(2);
  });
});
