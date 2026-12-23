import { createProject, writeProject } from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import { handleOf } from "./joins.ts";
import { canLoop, clockRange, isTimeless } from "./clip-time.ts";
import { isMovingImage, type ClipState } from "./model.ts";
import { unsupportedProblems } from "./problems/unsupported.ts";
import { buildRenderPlan, type RenderLayer } from "./render-plan.ts";
import { ProjectStore } from "./store.ts";
import { mediaTimeOf } from "./view.ts";

/** An image that moves has a length, and is edited as a video is; one that stands still has none. */

const MAIN = "timelines/main/timeline.json";

function open(clip: object, info: object = { duration: "1" }) {
  const files = writeProject(createProject({ name: "动图" }));
  const timeline = JSON.parse(files.get(MAIN) as string);
  timeline.sections = [{ id: "s1", duration: "20" }];
  const gif = {
    id: "gif",
    start: "2",
    duration: "1",
    source: { kind: "image", media: { asset: "a" } },
  };
  timeline.tracks = [{ id: "V1", kind: "video", clips: [{ ...gif, ...clip }] }];
  files.set(MAIN, JSON.stringify(timeline));
  const asset = { kind: "image", path: "assets/a.gif", storage: "local", hash: "sha256-g", info };
  files.set("assets.json", JSON.stringify({ assets: { a: asset } }));
  const { store } = ProjectStore.open(files);
  if (!store) throw new Error("Not a project");
  const trim = (edges: { start?: string; end?: string }) => {
    const result = store.execute({
      type: "clip.trim",
      params: { timeline: "main", clip: "gif", ...edges },
    });
    return result.ok ? "ok" : result.error.code;
  };
  const now = () => store.getState().timelines["main"]?.clips["gif"] as ClipState;
  return { store, trim, now };
}

const layerOf = (store: ProjectStore) =>
  buildRenderPlan(store.getState(), "main")?.layers[0] as RenderLayer;

describe("an image that moves", () => {
  it("cannot go before its start, and stays on its last frame past its end", () => {
    const { store, trim, now } = open({});
    expect(isMovingImage(store.getState(), now())).toBe(true);
    expect(isTimeless(store.getState(), now())).toBe(false);
    expect(trim({ start: "1.5" })).toBe("source-start");
    // Its last frame shows as long as anybody wants, so there is no end to run into.
    expect(trim({ end: "3.5" })).toBe("ok");
    expect(trim({ start: "2.5" })).toBe("ok");
    expect(now().offset).toBe("0.5");
  });

  it("can be edited while it is longer than its file, as once loop is switched off", () => {
    const run = (type: string, params: object) => {
      const { store, now } = open({ duration: "4", offset: "0.5" });
      const command = { type, params: { timeline: "main", ...params } };
      const result = store.execute(command as Parameters<typeof store.execute>[0]);
      return result.ok ? [now().start, now().duration, now().offset] : result.error.code;
    };
    expect(run("clip.trim", { clip: "gif", end: "5" })).toEqual(["2", "3", "0.5"]);
    expect(run("clip.trim", { clip: "gif", start: "3" })).toEqual(["3", "3", "1.5"]);
    expect(run("clip.trim", { clip: "gif", end: "5", ripple: true })).toEqual(["2", "3", "0.5"]);
    expect(run("clip.slip", { clips: ["gif"], by: "0.1" })).toEqual(["2", "4", "0.6"]);
    expect(run("clip.slip", { clips: ["gif"], by: "-1" })).toBe("source-start");
  });

  it("has as much for a join as its file does, so that the join shows movement", () => {
    const { store, now } = open({ duration: "0.6" });
    expect(handleOf(store.getState(), now(), "after")).toEqual({ n: 2n, d: 5n });
    const looping = open({ duration: "0.6", loop: true });
    expect(handleOf(looping.store.getState(), looping.now(), "after")).toBeUndefined();
  });

  it("goes on with the same frame where it is cut", () => {
    const { store } = open({});
    const cut = {
      type: "clip.split",
      params: { timeline: "main", clip: "gif", at: "2.4" },
    } as const;
    expect(store.execute(cut).ok).toBe(true);
    const parts = Object.values(store.getState().timelines["main"]?.clips ?? {});
    expect(parts.map(({ start, duration, offset }) => [start, duration, offset ?? "0"])).toEqual([
      ["2", "0.4", "0"],
      ["2.4", "0.6", "0.4"],
    ]);
  });

  it("goes on past its end with loop, and its layer says so", () => {
    const { store, trim, now } = open({ loop: true });
    expect(trim({ end: "9" })).toBe("ok");
    expect(clockRange(store.getState(), now()).to).toBeUndefined();
    expect(layerOf(store).time).toEqual({ zero: 0, direction: 1, speed: 1, loop: 1 });
  });

  it("goes faster, and starts over then also", () => {
    const { store, trim, now } = open({ duration: "4", loop: true });
    const run = (type: string, params: object) =>
      store.execute({ type, params: { timeline: "main", ...params } } as Parameters<
        typeof store.execute
      >[0]);
    // Which second of the file shows at these moments, over all clips there are.
    const shown = (...moments: number[]) =>
      moments.map((moment) => {
        const layers = buildRenderPlan(store.getState(), "main")?.layers ?? [];
        const layer = layers.find(({ start, end }) => moment >= start && moment < end);
        return layer && Number(mediaTimeOf(layer, moment).toFixed(6));
      });
    expect(run("clip.setSpeed", { clips: ["gif"], speed: 2 }).ok).toBe(true);
    expect(now()).toMatchObject({ duration: "2", time: { speed: 2 }, loop: true });
    expect(trim({ end: "10" })).toBe("ok");
    expect(shown(2, 2.1, 2.45, 2.5, 3.2, 9.9)).toEqual([0, 0.2, 0.9, 0, 0.4, 0.8]);
    // To the left of its start the end of the time around before shows.
    expect(trim({ start: "1.8" })).toBe("ok");
    expect(shown(1.8, 2, 9.9)).toEqual([0.6, 0, 0.8]);
    expect(run("clip.split", { clip: "gif", at: "2.7" }).ok).toBe(true);
    expect(shown(1.8, 2.45, 2.7, 9.9)).toEqual([0.6, 0.9, 0.4, 0.8]);
    expect(run("clip.slip", { clips: ["gif"], by: "0.1" }).ok).toBe(true);
    expect(shown(1.8, 2.7)).toEqual([0.8, 0.4]);
    expect(unsupportedProblems(store.getState())).toEqual([]);
  });

  it("goes slower without loop, and stays on its last frame however long it is", () => {
    const { store, trim, now } = open({});
    const slower = { timeline: "main", clips: ["gif"], speed: 0.5 };
    expect(store.execute({ type: "clip.setSpeed", params: slower }).ok).toBe(true);
    expect(now().duration).toBe("2");
    expect(trim({ start: "1.5" })).toBe("source-start");
    expect(trim({ end: "9" })).toBe("ok");
    expect(mediaTimeOf(layerOf(store), 3)).toBe(0.5);
    expect(handleOf(store.getState(), now(), "after")).toEqual({ n: 0n, d: 1n });
  });

  it("is something else than one that stands still, which has no end", () => {
    const { store, trim, now } = open({}, { width: 4, height: 3 });
    expect(isTimeless(store.getState(), now())).toBe(true);
    expect(trim({ start: "0", end: "9" })).toBe("ok");
    const faster = { timeline: "main", clips: ["gif"], speed: 2 };
    const failed = store.execute({ type: "clip.setSpeed", params: faster });
    expect(!failed.ok && failed.error.params).toMatchObject({ rule: "speed-kind", kind: "image" });
    expect(canLoop(store.getState(), now())).toBe(false);
    expect(canLoop(open({}).store.getState(), now())).toBe(true);
    // One that says so anyway stands still all the same, and that is no problem.
    const looping = open({ loop: true }, { width: 4, height: 3 });
    expect(layerOf(looping.store)).not.toHaveProperty("time");
    expect(unsupportedProblems(looping.store.getState())).toEqual([]);
  });
});
