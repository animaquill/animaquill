import {
  BUILT_IN_PROPERTIES,
  CLIP_SOUND,
  CLIP_VISUAL,
  SCENE_VISUAL,
  createProject,
  TEXT_STYLE,
  TEXT_VISUAL,
} from "@animaquill/schema";
import type { ObjectDescriptor, PropertySpec } from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import type { ClipState } from "./model.ts";
import {
  SCENE_OBJECT_TYPES,
  describeClip,
  nameKeyOf,
  naturalSizeOf,
  objectsOf,
  valueWithout,
  type SceneRegistry,
} from "./objects.ts";
import type { Registration } from "./registration.ts";
import { ProjectStore } from "./store.ts";

const spec = (path: string) => BUILT_IN_PROPERTIES[path] as PropertySpec;

const clip = (source: object, extra: object = {}) =>
  ({ id: "c", start: "2", duration: "5", track: "t", source, ...extra }) as ClipState;

function state(info?: object) {
  const store = ProjectStore.create(createProject({ name: "对象" }));
  const asset = {
    kind: "image",
    path: "assets/a.png",
    ...(info ? { info } : {}),
  };
  store.execute({ type: "asset.add", params: { id: "a", asset } });
  return store.getState();
}

const image = { kind: "image", media: { asset: "a" } };
const color = { kind: "color", color: "#000000" };

describe("what a clip offers", () => {
  it.each(["video", "image", "color"])("a %s has a picture to place", (kind) => {
    expect(objectsOf(clip({ kind }))).toEqual([CLIP_VISUAL]);
  });

  it("a scene has a picture to place, and nothing has to fit in its box", () => {
    expect(objectsOf(clip({ kind: "scene" }))).toEqual([SCENE_VISUAL]);
    const paths = SCENE_VISUAL.properties.map(({ path }) => path);
    expect(paths).toEqual(
      CLIP_VISUAL.properties.map(({ path }) => path).filter((p) => p !== "fit"),
    );
  });

  it.each(["sound", "audio"])("a %s has its volume and its pan, both with keys", (kind) => {
    expect(objectsOf(clip({ kind }))).toEqual([CLIP_SOUND]);
    expect(CLIP_SOUND.properties.map(({ path, animatable }) => [path, animatable])).toEqual([
      ["audio.volume", undefined],
      ["audio.pan", undefined],
    ]);
  });

  it.each(["timeline", "plugin.lottie"])("a %s has nothing to place yet", (kind) => {
    expect(objectsOf(clip({ kind }))).toEqual([]);
  });
});

describe("a text", () => {
  it("has a place without a height, and its look", () => {
    const objects = objectsOf(clip({ kind: "text", text: "字" }));
    expect(objects).toEqual([TEXT_VISUAL, TEXT_STYLE]);
    const paths = objects.flatMap(({ properties }) => properties.map(({ path }) => path));
    expect(paths).toContain("text.size");
    expect(paths).toContain("transform.width");
    expect(paths).not.toContain("transform.height");
    expect(paths).not.toContain("fit");
    expect(paths.toSorted()).toEqual([...new Set(paths)].toSorted());
  });
});

describe("the size of media", () => {
  it("is what the project knows about the file", () => {
    expect(naturalSizeOf(state({ width: 640, height: 480 }), clip(image))).toEqual({
      width: 640,
      height: 480,
    });
  });

  it.each([
    ["no facts about the file", state(), image],
    ["only half of them", state({ width: 640 }), image],
    ["a file it does not know", state(), { kind: "image", media: { asset: "nope" } }],
    ["no file at all", state(), color],
  ])("is not known with %s", (_, project, source) => {
    expect(naturalSizeOf(project, clip(source))).toBeUndefined();
  });
});

describe("a property without a value", () => {
  it("uses its default", () => {
    expect(valueWithout(state(), clip(color), spec("transform.scale"), 3)).toBe(1);
    expect(valueWithout(state(), clip(color), spec("fit"), 3)).toBe("contain");
  });

  it("has a clip box that follows the stage", () => {
    expect(valueWithout(state(), clip(color), spec("transform.width"), 3)).toBe(1920);
    expect(valueWithout(state(), clip(color), spec("transform.height"), 3)).toBe(1080);
  });

  it("has a clip box that follows the media with fixed", () => {
    const fixed = clip(image, { properties: { fit: "fixed" } });
    const project = state({ width: 640, height: 480 });
    expect(valueWithout(project, fixed, spec("transform.width"), 3)).toBe(640);
  });

  it("follows the other side at this moment, on the clock of the clip", () => {
    const keys = [
      { time: "1", value: 100 },
      { time: "3", value: 300 },
    ];
    const moving = clip(color, { offset: "1", properties: { "transform.width": { keys } } });
    // At 3 on the timeline the clock reads 2, so the width is 200, and the stage is 16 by 9.
    expect(valueWithout(state(), moving, spec("transform.height"), 3)).toBeCloseTo(112.5, 9);
  });

  it("follows the stage of the version being looked at", () => {
    const project = createProject({ name: "画幅" });
    const vertical = { id: "vertical", name: "竖屏", width: 1080, height: 1920, fps: "30" };
    const manifest = { ...project.manifest, formats: [...project.manifest.formats, vertical] };
    const twoFormats = ProjectStore.create({ ...project, manifest }).getState();
    const version = { format: "vertical" };
    const width = spec("transform.width");
    const height = spec("transform.height");
    expect(valueWithout(twoFormats, clip(color), width, 3, version)).toBe(1080);
    expect(valueWithout(twoFormats, clip(color), height, 3, version)).toBe(1920);
    expect(valueWithout(twoFormats, clip(color), width, 3)).toBe(1920);
  });

  it("is nothing for a version that is not there", () => {
    const version = { format: "nothing" };
    expect(valueWithout(state(), clip(color), spec("transform.width"), 3, version)).toBeUndefined();
  });

  it("is nothing where there is nothing to go on", () => {
    const open = { path: "param.size", type: "number" } as const;
    expect(valueWithout(state(), clip(color), open, 3)).toBeUndefined();
  });
});

describe("what a clip with a scene offers", () => {
  it("has the parameters of a sound, which take one value and no keys", () => {
    const store = ProjectStore.create(createProject({ name: "声音" }));
    const mood = { id: "mood", name: "情绪", type: "choice", options: ["静", "快"], default: "静" };
    const manifest = { name: "配乐", entry: "a.js", runtime: 1, params: [mood] };
    const files = { "a.js": "" };
    store.execute({ type: "sound.add", params: { id: "bgm", manifest, files } });
    const playing = clip({ kind: "sound", sound: "bgm" });
    const { objects } = describeClip(store.getState(), playing, undefined);
    expect(objects.map(({ type }) => type)).toEqual(["clip.sound", SCENE_OBJECT_TYPES.params]);
    const { id: _id, ...rest } = mood;
    expect(objects[1]?.properties).toEqual([{ ...rest, path: "param.mood", animatable: false }]);
    expect(describeClip(store.getState(), playing, undefined).objects[0]).toBe(objects[0]);
  });

  const sceneState = (params?: readonly object[]) => {
    const store = ProjectStore.create(createProject({ name: "场景" }));
    const scene = { name: "标题", entry: "index.html", runtime: 1, ...(params && { params }) };
    store.execute({
      type: "scene.add",
      params: { id: "s", manifest: scene, files: { "index.html": "<p id=logo>标题</p>" } },
    });
    return store.getState();
  };
  const sceneClip = (properties: object = {}) =>
    clip({ kind: "scene", scene: "s" }, { properties }) as ClipState;
  const registry = (registration: Registration | undefined, exact = true): SceneRegistry => ({
    registrationOf: () => registration && { registration, exact },
  });
  const registration = (extra: Partial<Registration> = {}): Registration => ({
    objects: [],
    elements: [],
    complete: true,
    params: {},
    ...extra,
  });
  const paths = (objects: readonly ObjectDescriptor[]) =>
    objects.map(({ id, properties }) => [id, properties.map(({ path }) => path)]);

  it("is its picture until its code ran", () => {
    const described = describeClip(sceneState(), sceneClip(), undefined);
    expect(described).toEqual({ objects: [SCENE_VISUAL], ran: "never" });
  });

  it("has no default of a parameter that is no value of its type", () => {
    const params = [
      { id: "size", name: "字号", type: "number", default: "big" },
      { id: "tint", name: "颜色", type: "color", default: "#FF0000" },
      { id: "title", name: "标题", type: "text", default: { string: "title" } },
    ];
    const { objects } = describeClip(sceneState(params), sceneClip(), undefined);
    expect(objects[1]?.properties.map((property) => property.default)).toEqual([
      undefined,
      "#ff0000",
      { string: "title" },
    ]);
  });

  it("has the parameters of its scene, which do not need the code to run", () => {
    const params = [
      { id: "title", name: "标题", type: "text", default: "你好" },
      { id: "size", name: "字号", type: "number", default: 64, min: 12, max: 200 },
      { id: "颜色", name: "颜色", type: "color" },
    ];
    const { objects } = describeClip(sceneState(params), sceneClip(), undefined);
    expect(objects[1]).toEqual({
      id: "params",
      type: SCENE_OBJECT_TYPES.params,
      properties: [
        { path: "param.title", type: "text", name: "标题", default: "你好" },
        { path: "param.size", type: "number", name: "字号", default: 64, min: 12, max: 200 },
      ],
    });
  });

  it("has the elements of its page, below one object for all of them", () => {
    const found = registration({
      elements: [
        { id: "logo", kind: "html", start: { color: "#ff0000" } },
        { id: "dot", kind: "svg" },
      ],
    });
    const { objects } = describeClip(sceneState(), sceneClip(), registry(found));
    expect(objects.map(({ id, parent }) => [id, parent])).toEqual([
      ["visual", undefined],
      ["elements", undefined],
      ["element.logo", "elements"],
      ["element.dot", "elements"],
    ]);
    const logo = objects[2]?.properties;
    expect(logo?.map(({ path }) => path)).toContain("element.logo.background");
    expect(logo?.find(({ path }) => path === "element.logo.color")?.default).toBe("#ff0000");
    expect(objects[3]?.properties.map(({ path }) => path)).toContain("element.dot.fill");
  });

  it("has what its code registered, with the paths of the clip", () => {
    const found = registration({
      objects: [
        { id: "rig", properties: [] },
        {
          id: "rig.arm",
          name: "手臂",
          parent: "rig",
          presence: "shown",
          spans: [[0, 2]],
          properties: [
            { path: "shown", type: "boolean", default: true },
            { path: "rotation", type: "angle", default: 0, name: "转动" },
          ],
        },
      ],
    });
    const { objects, ran } = describeClip(sceneState(), sceneClip(), registry(found));
    expect(ran).toBe("complete");
    expect(objects.slice(1)).toEqual([
      { id: "object.rig", name: "rig", properties: [] },
      {
        id: "object.rig.arm",
        name: "手臂",
        parent: "object.rig",
        spans: [[0, 2]],
        presence: "object.rig.arm.shown",
        properties: [
          { path: "object.rig.arm.shown", type: "boolean", default: true, name: "shown" },
          { path: "object.rig.arm.rotation", type: "angle", default: 0, name: "转动" },
        ],
      },
    ]);
  });

  it("says when its code did not get through loading", () => {
    const { ran } = describeClip(
      sceneState(),
      sceneClip(),
      registry(registration({ complete: false })),
    );
    expect(ran).toBe("partial");
  });

  it("only knows all there is from what ran with the parameters of the clip", () => {
    const arm = { id: "arm", properties: [{ path: "x", type: "number" as const }] };
    const other = describeClip(
      sceneState(),
      sceneClip(),
      registry(registration({ objects: [arm] }), false),
    );
    expect(other.ran).toBe("partial");
    expect(other.objects.map(({ id }) => id)).toContain("object.arm");
  });

  it("asks for what the clip holds for each parameter, as JSON", () => {
    const asked: string[] = [];
    const keys = { keys: [{ time: "0", value: 2 }] };
    describeClip(sceneState(), sceneClip({ "param.count": keys }), {
      registrationOf: (_revision, paramOf) => {
        asked.push(paramOf("param.count"), paramOf("param.none"));
        return undefined;
      },
    });
    expect(asked).toEqual([JSON.stringify(keys), "null"]);
  });

  it("does not take keys from what another property describes", () => {
    const found = registration({
      objects: [
        { id: "a", properties: [{ path: "x", type: "number", default: 0 }] },
        // A registration that got this far would have had the alias taken out.
        { id: "b", aliases: ["a"], properties: [{ path: "x", type: "number", default: 0 }] },
      ],
    });
    const described = describeClip(sceneState(), sceneClip({ "object.a.x": 5 }), registry(found));
    expect(described.renames).toBeUndefined();
    expect(paths(described.objects.slice(1))).toEqual([
      ["object.a", ["object.a.x"]],
      ["object.b", ["object.b.x"]],
    ]);
  });

  it("goes through only so many paths from before", () => {
    const many = (prefix: string) => Array.from({ length: 16 }, (_, index) => `${prefix}${index}`);
    const found = registration({
      objects: [
        {
          id: "a",
          aliases: many("was"),
          properties: [{ path: "x", type: "number", default: 0, aliases: many("old") }],
        },
      ],
    });
    // The last of all those paths, which is past what anybody looks through.
    const late = describeClip(
      sceneState(),
      sceneClip({ "object.was15.old15": 1 }),
      registry(found),
    );
    expect(late.renames).toBeUndefined();
    const early = describeClip(sceneState(), sceneClip({ "object.a.old3": 1 }), registry(found));
    expect(early.renames).toEqual([{ from: "object.a.old3", to: "object.a.x" }]);
  });

  it("reads keys from a path a property went by before, as long as its own path has none", () => {
    const found = registration({
      objects: [
        {
          id: "arm_l",
          aliases: ["arm"],
          properties: [
            { path: "rotation", type: "angle", default: 0, aliases: ["angle"] },
            { path: "x", type: "number", default: 0 },
          ],
        },
      ],
    });
    const keys = { keys: [{ time: "0", value: 10 }] };
    const at = (properties: object) =>
      describeClip(sceneState(), sceneClip(properties), registry(found));
    const renamed = at({ "object.arm.angle": keys, "object.arm.x": 3 });
    expect(paths(renamed.objects.slice(1))).toEqual([
      ["object.arm_l", ["object.arm.angle", "object.arm.x"]],
    ]);
    expect(renamed.renames).toEqual([
      { from: "object.arm.angle", to: "object.arm_l.rotation" },
      { from: "object.arm.x", to: "object.arm_l.x" },
    ]);
    const own = at({ "object.arm_l.rotation": keys, "object.arm_l.angle": keys });
    expect(paths(own.objects.slice(1))).toEqual([
      ["object.arm_l", ["object.arm_l.rotation", "object.arm_l.x"]],
    ]);
    expect(own.renames).toBeUndefined();
  });

  it("stays the same for every clip without keys under older paths", () => {
    const found = registration({ objects: [{ id: "a", aliases: ["b"], properties: [] }] });
    const project = sceneState();
    const first = describeClip(project, sceneClip({ "object.a.x": 1 }), registry(found));
    const second = describeClip(project, sceneClip(), registry(found));
    expect(first.objects).toBe(second.objects);
  });
});

describe("the name of a property", () => {
  it("of an element is the name of its kind of property", () => {
    expect(nameKeyOf("element.logo.opacity")).toBe("element.opacity");
    expect(nameKeyOf("transform.x")).toBe("transform.x");
    expect(nameKeyOf("object.logo.opacity")).toBe("object.logo.opacity");
  });
});
