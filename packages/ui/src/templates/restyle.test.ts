import { ProjectStore } from "@animaquill/core";
import { createProject } from "@animaquill/schema";
import type { SceneTemplate } from "@animaquill/scene-kit";
import { describe, expect, it } from "vitest";
import { filesOfScene, isChanged, restyled, type Kept } from "./restyle.ts";

type Param = SceneTemplate["manifest"]["params"][number];
const text = (id: string, start: string): Param => ({ id, name: id, type: "text", default: start });

const template = (id: string, name: string, params: readonly Param[]): SceneTemplate => ({
  id,
  name,
  group: "title",
  about: "",
  duration: 5,
  cover: 1,
  files: ["index.html"],
  manifest: { name, entry: "index.html", runtime: 1, params },
});
const theme = (options: readonly string[]): Param => ({
  id: "theme",
  name: "主题",
  type: "choice",
  options,
  default: options[0],
});

const hero = template("hero", "标题开场", [
  text("title", "例子"),
  text("sub", "小字"),
  theme(["ink", "paper"]),
]);
const bars = template("bars", "条形图", [
  text("title", "图的例子"),
  text("data", "a,1\nb,2"),
  theme(["ink", "mint"]),
]);

/** A project with one clip of the first template, and what happened to it since. */
function setup(manifest: object = {}, properties?: object) {
  const store = ProjectStore.create(createProject({ name: "样子" }));
  const run = (type: string, params: object) => {
    const result = store.execute({ type, params });
    if (!result.ok) throw new Error(JSON.stringify(result.error));
  };
  run("scene.add", {
    id: "s",
    manifest: { ...hero.manifest, template: "hero", ...manifest },
    files: { "index.html": "hero", "old.css": "old" },
  });
  const [timeline] = Object.keys(store.getState().timelines) as [string];
  const track = Object.values(store.getState().timelines[timeline]!.tracks).find(
    ({ kind }) => kind === "video",
  )!.id;
  const add = (id: string, start: string, more: object = {}) =>
    run("clip.add", {
      timeline,
      track,
      id,
      start,
      duration: "3",
      source: { kind: "scene", scene: "s" },
      ...more,
    });
  add("c", "0", { name: "标题开场", ...(properties && { properties }) });
  const change = (from: SceneTemplate, to: SceneTemplate, kept?: Kept) => {
    const files = { "index.html": to.id, "art.css": to.id };
    const state = store.getState();
    const found = restyled({ state, timeline, clip: "c", from, to, files, kept });
    if (!found) throw new Error("nothing to change");
    const result = store.executeBatch(found.calls);
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    return found.kept;
  };
  const clip = () => store.getState().timelines[timeline]!.clips["c"]!;
  return { store, change, clip, add, run };
}

describe("another look for a clip", () => {
  it("is another code in the same scene, called as its template, in one step", () => {
    const { store, change, clip } = setup();
    const before = store.getState();
    change(hero, bars);
    const { scenes } = store.getState();
    expect(scenes["s"]).toMatchObject({ name: "条形图", template: "bars" });
    expect(filesOfScene(store.getState(), "s")).toEqual({
      "index.html": "bars",
      "art.css": "bars",
    });
    expect(clip().name).toBe("条形图");
    store.undo();
    expect(store.getState().scenes).toEqual(before.scenes);
    expect(store.getState().files).toEqual(before.files);
    expect(clip().name).toBe("标题开场");
  });

  it("keeps what people put in where the new one has it, and shows its own examples else", () => {
    const { store, change, clip } = setup({}, { "param.title": "我的标题", "param.theme": "ink" });
    change(hero, bars);
    expect(clip().properties).toEqual({ "param.title": "我的标题", "param.theme": "ink" });
    const title = store.getState().scenes["s"]?.params?.find(({ id }) => id === "title");
    expect(title?.default).toBe("图的例子");
  });

  it("keeps what AI wrote into the scene itself", () => {
    const { store, change } = setup({
      params: [text("title", "AI 写的"), text("sub", "小字"), theme(["ink", "paper"])],
    });
    change(hero, bars);
    const { params } = store.getState().scenes["s"]!;
    expect(params?.find(({ id }) => id === "title")?.default).toBe("AI 写的");
  });

  it("gives back what a look had no place for, once there is one again", () => {
    const { change, clip } = setup(
      {},
      { "param.title": "标题", "param.sub": "我的小字", "param.theme": "paper" },
    );
    const kept = change(hero, bars);
    // It has no words below the title, and no such theme.
    expect(clip().properties).toEqual({ "param.title": "标题" });
    change(bars, hero, kept);
    expect(clip().properties).toEqual({
      "param.title": "标题",
      "param.sub": "我的小字",
      "param.theme": "paper",
    });
  });

  it("keeps the name people gave", () => {
    const { store, change, run, clip } = setup();
    run("scene.update", { scene: "s", changes: { name: "第一章" } });
    change(hero, bars);
    expect(store.getState().scenes["s"]?.name).toBe("第一章");
    expect(clip().name).toBe("条形图");
  });

  it("leaves other clips of the same scene as they are", () => {
    const { store, change, clip, add } = setup();
    add("other", "5");
    change(hero, bars);
    const { source } = clip();
    const own = "scene" in source ? String(source.scene) : "";
    expect(own).not.toBe("s");
    expect(store.getState().scenes[own]).toMatchObject({ template: "bars" });
    expect(store.getState().scenes["s"]).toMatchObject({ template: "hero" });
  });
});

it("tells code that somebody changed from the one of the template", () => {
  expect(isChanged({ a: "1" }, { a: "1" })).toBe(false);
  expect(isChanged({ a: "2" }, { a: "1" })).toBe(true);
  expect(isChanged({ a: "1", b: "" }, { a: "1" })).toBe(true);
});
