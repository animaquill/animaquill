import {
  ProjectStore,
  buildRenderPlan,
  orderedTracks,
  type RenderLayer,
  type RenderPlan,
  type SceneSource,
} from "@animaquill/core";
import { RUNTIME_VERSION } from "@animaquill/scene";
import { CURRENT_SCENE_RUNTIME, createProject } from "@animaquill/schema";
import { describe, expect, it, vi } from "vitest";
import { sceneContent } from "./content.ts";

function setup() {
  const store = ProjectStore.create(createProject({ name: "内容" }));
  const run = (type: string, params: object) => {
    const result = store.execute({ type, params });
    if (!result.ok) throw new Error(`${result.error.code}: ${JSON.stringify(result.error.params)}`);
  };
  const scene = { name: "a", entry: "index.html", runtime: 1 };
  const asset = (hash: string) => ({ kind: "image", path: "a.png", hash });
  run("asset.add", { id: "logo", asset: asset("sha256-logo") });
  run("asset.add", { id: "secret", asset: asset("sha256-secret") });
  run("scene.add", {
    id: "a",
    manifest: scene,
    files: { "index.html": `<p>a</p><script>aq.asset("logo")</script>`, "b.js": "1" },
  });
  run("scene.add", { id: "other", manifest: scene, files: { "index.html": "secret" } });
  run("file.write", { path: "code/shared.js", text: "2" });
  const main = store.getState().timelines["main"];
  const track = main && orderedTracks(main).find(({ kind }) => kind === "video")?.id;
  const source = { kind: "scene", scene: "a" };
  const clip = { id: "c", start: "0", duration: "1", source };
  run("clip.add", { timeline: "main", track, ...clip });
  const plan = buildRenderPlan(store.getState(), "main");
  const [layer] = (plan as RenderPlan).layers;
  const { revision } = (layer as RenderLayer).source as SceneSource;
  const media = vi.fn(async (hash: string) => new Blob([hash]));
  return { store, plan, revision, media };
}

describe("the runtime", () => {
  it("is the one projects get written for", () => {
    expect(RUNTIME_VERSION).toBe(CURRENT_SCENE_RUNTIME);
  });
});

describe("what a scene gets", () => {
  it("is its own files, shared code and the assets it names", async () => {
    const { store, plan, revision, media } = setup();
    const content = await sceneContent(store.getState(), plan, { scene: "a", revision }, media);
    expect([...(content?.message.files.keys() ?? [])]).toEqual([
      "code/shared.js",
      "scenes/a/b.js",
      "scenes/a/index.html",
    ]);
    expect([...(content?.message.assets.keys() ?? [])]).toEqual(["logo"]);
    expect(await content?.message.files.get("scenes/a/b.js")?.text()).toBe("1");
    expect(media).toHaveBeenCalledTimes(1);
    expect(media).toHaveBeenCalledWith("sha256-logo");
  });

  it("comes with the built-in libraries its code imports, and says which it could not have", async () => {
    const { store, media } = setup();
    const text = 'import { timeline } from "aq/kit"; import * as d3 from "d3";';
    store.execute({ type: "file.write", params: { path: "scenes/a/b.js", text } });
    const plan = buildRenderPlan(store.getState(), "main");
    const [layer] = (plan as RenderPlan).layers;
    const { revision } = (layer as RenderLayer).source as SceneSource;
    const builtIns = vi.fn(async (id: string) => {
      if (id.startsWith("d3")) throw new TypeError("offline");
      return new Map([[`aq-lib/${id}/index.js`, new Blob(["kit"])]]);
    });
    const asked = { scene: "a", revision };
    const content = await sceneContent(store.getState(), plan, asked, media, builtIns);
    expect(await content?.message.files.get("aq-lib/aq/kit@1/index.js")?.text()).toBe("kit");
    expect(content?.missing).toEqual(["d3@7.9.2"]);
  });

  it("is nothing for a scene the plan does not show, however it asks", async () => {
    const { store, plan, revision, media } = setup();
    const asked = { scene: "other", revision };
    expect(await sceneContent(store.getState(), plan, asked, media)).toBeUndefined();
    expect(media).not.toHaveBeenCalled();
  });

  it("is nothing for a state the plan is not about", async () => {
    const { store, plan, media } = setup();
    const asked = { scene: "a", revision: "something else" };
    expect(await sceneContent(store.getState(), plan, asked, media)).toBeUndefined();
  });

  it("is nothing without a plan", async () => {
    const { store, revision, media } = setup();
    const asked = { scene: "a", revision };
    expect(await sceneContent(store.getState(), undefined, asked, media)).toBeUndefined();
  });

  it("goes without an asset that cannot be read", async () => {
    const { store, plan, revision } = setup();
    const asked = { scene: "a", revision };
    const broken = () => Promise.reject(new Error("no such file"));
    const content = await sceneContent(store.getState(), plan, asked, broken);
    expect(content?.message.assets.size).toBe(0);
  });

  it("goes without an asset that is not there", async () => {
    const { store, plan, revision } = setup();
    const asked = { scene: "a", revision };
    const content = await sceneContent(store.getState(), plan, asked, async () => undefined);
    expect(content?.message.assets.size).toBe(0);
    expect(content?.message.files.size).toBe(3);
  });
});
