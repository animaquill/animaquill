import { ProjectStore, buildMixPlan, buildRenderPlan } from "@animaquill/core";
import { createProject } from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import { AUDITION_SECONDS, auditionPlan, auditionScale, auditionVersion } from "./plan.ts";

const HASH = `sha256-${"0".repeat(64)}`;

function projectStore() {
  const store = ProjectStore.create(createProject({ name: "试听" }));
  const run = (type: string, params: object) => {
    const result = store.execute({ type, params } as never);
    if (!result.ok) throw new Error(`${result.error.code}: ${JSON.stringify(result.error.params)}`);
  };
  const asset = (id: string, kind: string, info: object) =>
    run("asset.add", { id, asset: { kind, path: `assets/${id}`, hash: HASH, info } });
  asset("film", "video", { duration: "7.5", width: 1080, height: 1920, hasAudio: true });
  asset("quiet", "video", { duration: "3", width: 640, height: 360 });
  asset("small", "video", { duration: "3", width: 160, height: 90 });
  asset("voice", "audio", { duration: "12" });
  asset("sans", "font", {});
  run("scene.add", {
    id: "title",
    manifest: { name: "标题", entry: "index.html", runtime: 1 },
    files: { "index.html": "<h1>标题</h1>" },
  });
  run("sound.add", {
    id: "beep",
    manifest: {
      name: "嘀",
      entry: "main.js",
      runtime: 1,
      params: [{ id: "duration", name: "时长", type: "number", default: 2 }],
    },
    files: { "main.js": "aq.sound(() => new Float32Array(1))" },
  });
  return store;
}

const project = () => projectStore().getState();

describe("what something plays as", () => {
  const targets = [
    { kind: "asset", id: "film" },
    { kind: "scene", id: "title" },
    { kind: "sound", id: "beep" },
  ] as const;
  const versions = (store: ProjectStore) =>
    targets.map((target) => auditionVersion(store.getState(), target));
  /** Which of the film, the scene and the sound are others after a change. */
  const changedBy = (type: string, params: object) => {
    const store = projectStore();
    const before = versions(store);
    expect(store.execute({ type, params } as never).ok).toBe(true);
    const after = versions(store);
    return targets.flatMap(({ id }, index) => (before[index] === after[index] ? [] : [id]));
  };

  it("is another with other code or another file, and only for what that is of", () => {
    const text = "<h1>新的</h1>";
    expect(changedBy("file.write", { path: "scenes/title/index.html", text })).toEqual(["title"]);
    const code = "aq.sound(() => new Float32Array(2))";
    expect(changedBy("file.write", { path: "sounds/beep/main.js", text: code })).toEqual(["beep"]);
    const hash = `sha256-${"1".repeat(64)}`;
    expect(changedBy("asset.update", { asset: "film", changes: { hash } })).toEqual(["film"]);
    expect(changedBy("asset.update", { asset: "film", changes: { name: "片子" } })).toEqual([]);
  });

  it("is another with another start of a parameter", () => {
    const params = [{ id: "duration", name: "时长", type: "number", default: 3 }];
    expect(changedBy("sound.update", { sound: "beep", changes: { params } })).toEqual(["beep"]);
  });
});

describe("something of the project on its own", () => {
  const state = project();

  it("is the whole video, in its own shape, with its sound", () => {
    const plan = auditionPlan(state, { kind: "asset", id: "film" });
    if (!plan) throw new Error("No plan");
    expect(plan).toMatchObject({
      seconds: 7.5,
      picture: { width: 1080, height: 1920 },
      hasSound: true,
    });
    // The compositor and the mixer play it as they play any timeline.
    const render = buildRenderPlan(plan.state, plan.timeline);
    expect(render).toMatchObject({ width: 1080, height: 1920 });
    expect(render?.layers).toHaveLength(1);
    expect(buildMixPlan(plan.state, plan.timeline)).toBeDefined();
  });

  it("shows a small video as large as its card", () => {
    // A compositor shows nothing larger than it is, so the picture has to be.
    expect(auditionPlan(state, { kind: "asset", id: "small" })?.picture).toEqual({
      width: 640,
      height: 360,
    });
  });

  it("has only what there is: no sound in a quiet video, no picture for a sound", () => {
    expect(auditionPlan(state, { kind: "asset", id: "quiet" })?.hasSound).toBe(false);
    expect(auditionPlan(state, { kind: "asset", id: "voice" })).toMatchObject({
      seconds: 12,
      picture: undefined,
      hasSound: true,
    });
  });

  it("plays a scene for a while and a sound made by code for as long as it says", () => {
    expect(auditionPlan(state, { kind: "scene", id: "title" })).toMatchObject({
      seconds: AUDITION_SECONDS,
      hasSound: false,
    });
    expect(auditionPlan(state, { kind: "sound", id: "beep" })?.seconds).toBe(2);
  });

  it("is nothing for what does not play or is not there", () => {
    expect(auditionPlan(state, { kind: "asset", id: "sans" })).toBeUndefined();
    expect(auditionPlan(state, { kind: "asset", id: "gone" })).toBeUndefined();
    expect(auditionPlan(state, { kind: "scene", id: "gone" })).toBeUndefined();
  });

  it("leaves the project alone", () => {
    const before = state.timelines;
    auditionPlan(state, { kind: "asset", id: "film" });
    expect(state.timelines).toBe(before);
    expect(auditionScale({ width: 3840, height: 2160 })).toBe(0.25);
    expect(auditionScale({ width: 320, height: 180 })).toBe(1);
  });
});
