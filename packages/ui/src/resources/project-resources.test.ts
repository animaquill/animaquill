import { ProjectStore } from "@animaquill/core";
import { createProject } from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import { placeOfResource } from "./library-state.ts";
import {
  parseProjectResourceId,
  parseTags,
  projectResourceId,
  projectResources,
} from "./project-resources.ts";
import { browse } from "./resources.ts";

function project() {
  const store = ProjectStore.create(createProject({ name: "资源" }));
  const run = (type: string, params: object) => {
    const result = store.execute({ type, params } as never);
    if (!result.ok) throw new Error(`${result.error.code}: ${JSON.stringify(result.error.params)}`);
  };
  const asset = (id: string, kind: string, name?: string, tags?: string[]) =>
    run("asset.add", {
      id,
      asset: {
        ...(name && { name }),
        kind,
        path: `assets/${id}.bin`,
        ...(tags && { tags }),
      },
    });
  asset("video", "video", "采访.mp4", ["片头"]);
  asset("logo", "image");
  asset("voice", "audio", "配音.wav");
  asset("sans", "font", "思源黑体");
  asset("model", "model", "模型");
  run("scene.add", {
    id: "title",
    manifest: { name: "标题", entry: "index.html", runtime: 1, tags: ["片头", "文字"] },
    files: { "index.html": "<h1>标题</h1>" },
  });
  return store;
}

describe("the resources of a project", () => {
  it("are its assets, scenes and sounds, by their types, with their names and tags", () => {
    const state = project().getState();
    const resources = projectResources(state, "p1");
    const byName = Object.fromEntries(resources.map((each) => [each.name, each]));
    expect(byName["采访.mp4"]).toMatchObject({
      id: "project:p1:asset:video",
      type: "media.video",
      tags: ["片头"],
      source: { kind: "project" },
    });
    // Without a name, a file is called by its own.
    expect(byName["logo.bin"]).toMatchObject({ type: "media.image", tags: [] });
    expect(byName["思源黑体"]?.type).toBe("font");
    expect(byName["模型"]?.type).toBe("file");
    expect(byName["标题"]).toMatchObject({ type: "scene", tags: ["片头", "文字"] });
  });

  it("stay the same objects until they change themselves", () => {
    const store = project();
    const before = projectResources(store.getState(), "p1");
    store.execute({ type: "asset.update", params: { asset: "logo", changes: { name: "标志" } } });
    store.execute({
      type: "asset.add",
      params: { id: "new", asset: { kind: "image", path: "assets/new.png" } },
    });
    const after = projectResources(store.getState(), "p1");
    const same = after.filter((each) => before.includes(each)).map(({ data }) => data.id);
    expect(same.toSorted()).toEqual(["model", "sans", "title", "video", "voice"]);
    // The same asset in a copy of the project is another resource.
    expect(projectResources(store.getState(), "p2")[0]?.id).toBe("project:p2:asset:video");
  });

  it("are found by their tags, and group by them", () => {
    const resources = projectResources(project().getState(), "p1");
    const found = browse(resources, { query: "片头", grouping: "tag", recent: [] });
    expect(found.map(({ key }) => key)).toEqual([
      { kind: "tag", tag: "片头" },
      { kind: "tag", tag: "文字" },
    ]);
    expect(found[0]?.items.map(({ name }) => name).toSorted()).toEqual(["标题", "采访.mp4"]);
  });

  it("have ids that say which project they are of, and where the assets tab lists them", () => {
    const id = projectResourceId("p1", "asset", "a:b");
    expect(parseProjectResourceId(id)).toEqual({ project: "p1", kind: "asset", id: "a:b" });
    expect(parseProjectResourceId("transition:built-in:fade:enter")).toBeUndefined();
    const place = (kind: "asset" | "scene" | "sound") =>
      placeOfResource(projectResourceId("p1", kind, "x"));
    expect([place("asset"), place("scene"), place("sound")]).toEqual([
      { side: "project" },
      { side: "project" },
      { side: "project" },
    ]);
    const builtIn = (each: string) => placeOfResource(each)?.category;
    expect(builtIn("transition:built-in:fade:enter")).toBe("transitions");
    expect(builtIn("effect:built-in:blur")).toBe("effects");
    expect(builtIn("effect:built-in:eq")).toBe("soundEffects");
    expect(builtIn("effect:built-in:limiter")).toBe("soundEffects");
    expect(placeOfResource("something else")).toBeUndefined();
  });
});

describe("tags as people type them", () => {
  it("are split by 、, commas and spaces, each once", () => {
    expect(parseTags("片头、 竖屏可用,科技风，片头  ")).toEqual(["片头", "竖屏可用", "科技风"]);
    expect(parseTags("  ")).toEqual([]);
  });
});
