import { DEFAULT_FONT, EMOJI_FONT, builtInFont, type CatalogFont } from "@animaquill/fonts";
import { createProject } from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import { buildRenderPlan, type PlanOptions, type RenderLayer } from "../render-plan.ts";
import { ProjectStore } from "../store.ts";
import { baseOf, layerMatrix, transformPoint, transformAt } from "../view.ts";
import { fontAsset } from "./fonts.ts";
import { layoutStyleIn, layoutStyleOf, textLookAt } from "./style.ts";
import type { TextSource } from "./source.ts";

function setup() {
  const store = ProjectStore.create(createProject({ name: "文字" }));
  const run = (type: string, params: object) => {
    const result = store.execute({ type, params });
    if (!result.ok) throw new Error(`${result.error.code}: ${JSON.stringify(result.error.params)}`);
  };
  const [pictures] = Object.keys(store.getState().timelines["main"]?.tracks ?? {}) as [string];
  run("track.add", { timeline: "main", id: "captions", kind: "caption" });
  const add = (id: string, start: string, more: object = {}, track = "captions") => {
    const source = { kind: "text", text: `第 ${id} 句` };
    run("clip.add", { timeline: "main", track, id, start, duration: "2", source, ...more });
  };
  const plan = (version?: { readonly format: string }, options?: PlanOptions) => {
    const built = buildRenderPlan(store.getState(), "main", version, undefined, options);
    if (!built) throw new Error("no plan");
    return built;
  };
  const layer = (id: string, version?: { readonly format: string }) =>
    plan(version).layers.find((each) => each.id === id) as RenderLayer;
  const source = (id: string) => layer(id).source as TextSource;
  const style = (owner: object, path: string, value: unknown) =>
    run("property.edit", { timeline: "main", edits: [{ owner, path, op: "set", value }] });
  return { store, run, pictures, add, plan, layer, source, style };
}

const byTrack = { track: "captions" };

describe("texts in the render plan", () => {
  it("are in front of all pictures, whatever the order of the tracks", () => {
    const { run, add, plan, pictures } = setup();
    add("line", "0");
    add("title", "0", {}, pictures);
    run("track.add", { timeline: "main", id: "top", kind: "video" });
    const color = { source: { kind: "color", color: "#ff0000" } };
    add("picture", "0", color, "top");
    expect(plan().layers.map(({ id }) => id)).toEqual(["title", "picture", "line"]);
  });

  it("have no captions where a file is to have none", () => {
    const { add, plan, pictures } = setup();
    add("line", "0");
    add("title", "0", {}, pictures);
    expect(plan(undefined, { captions: false }).layers.map(({ id }) => id)).toEqual(["title"]);
  });

  it("only get a new layer from a new look of their track where it shows on them", () => {
    const { add, layer, style } = setup();
    add("one", "0");
    add("two", "3");
    style({ clip: "two" }, "text.color", "#00ff00");
    const [one, two] = [layer("one"), layer("two")];
    style(byTrack, "text.color", "#ff0000");
    expect(layer("one")).not.toBe(one);
    expect(layer("two")).toBe(two);
    expect(textLookAt(layer("one").channels, 0).color).toBe("#ff0000");
    expect(textLookAt(layer("two").channels, 0).color).toBe("#00ff00");
    style(byTrack, "text.size", 60);
    expect(layer("two")).not.toBe(two);
    expect(layoutStyleIn(layer("two").channels).size).toBe(60);
  });

  it("keep their layer when the track changes in a way that is no matter for them", () => {
    const { run, add, layer } = setup();
    add("one", "0");
    const one = layer("one");
    run("track.update", { timeline: "main", track: "captions", changes: { name: "中文" } });
    run("asset.add", {
      id: "a",
      asset: { kind: "image", path: "assets/a.png", hash: "sha256-a" },
    });
    expect(layer("one")).toBe(one);
  });

  it("come and go as their track says, and as they say themselves", () => {
    const { run, add, layer } = setup();
    add("one", "0");
    add("two", "3", { exit: { type: "wipe", duration: "0.5" } });
    const changes = { exit: { type: "fade", duration: "0.2" } };
    run("track.update", { timeline: "main", track: "captions", changes });
    expect(layer("one").exit).toMatchObject({ how: { type: "fade" }, start: 1.8, end: 2 });
    expect(layer("two").exit).toMatchObject({ how: { type: "wipe" }, start: 4.5, end: 5 });
  });

  it("move their characters as their track says, for as long as they have", () => {
    const { run, add, layer, source } = setup();
    add("one", "0");
    add("short", "3", { duration: "0.5" });
    const move = (type: string) => ({ type, duration: "0.4" });
    const changes = { enter: move("text-fade"), exit: move("text-rise") };
    run("track.update", { timeline: "main", track: "captions", changes });
    // What draws the text does it, so the layer itself does not come and go.
    expect(layer("one")).not.toHaveProperty("enter");
    expect(layer("one")).not.toHaveProperty("exit");
    const fade = { type: "text-fade", values: { by: "char", stagger: 0.15, order: "forward" } };
    expect(source("one").motion).toMatchObject({
      enter: { how: fade, start: 0, duration: 0.4 },
      exit: { how: { type: "text-rise", values: { direction: "up" } }, start: 1.6, duration: 0.4 },
    });
    // Both do not fit in half a second: each gets its part of it.
    expect(source("short").motion).toMatchObject({
      enter: { start: 3, duration: 0.25 },
      exit: { start: 3.25, duration: 0.25 },
    });
    run("property.edit", {
      timeline: "main",
      edits: [{ owner: { clip: "one" }, path: "text.enter", op: "set", value: "none" }],
    });
    expect(Object.keys(source("one").motion ?? {})).toEqual(["exit"]);
    expect(source("short").motion).toHaveProperty("enter");
  });

  it("move their characters only at the edges of a text", () => {
    const { store, add, run, pictures } = setup();
    const enter = { type: "text-pop", duration: "0.5" };
    const failed = (type: string, params: object) => {
      const result = store.execute({ type, params });
      return result.ok ? undefined : result.error;
    };
    add("red", "0", { source: { kind: "color", color: "#ff0000" } }, pictures);
    add("title", "2", { enter }, pictures);
    add("next", "4", {}, pictures);
    expect(failed("clip.setTransition", { timeline: "main", clip: "red", enter })).toMatchObject({
      code: "transition-missing",
      params: { why: { reason: "source" } },
    });
    expect(
      failed("join.add", { timeline: "main", from: "title", to: "next", type: "text-pop" }),
    ).toMatchObject({
      code: "transition-missing",
      params: { why: { reason: "use" } },
    });
    // Two of them still go into each other like any other pictures.
    run("clip.setTransition", { timeline: "main", clip: "next", enter });
  });

  it("have the words of a string table, and a new layer only when theirs changes", () => {
    const { store, add } = setup();
    add("one", "0", { source: { kind: "text", text: { string: "hello" }, second: "Hi" } });
    const language = store.getState().manifest.languages[0]?.id as string;
    const planned = (strings: Record<string, { text: string }>) => {
      const state = { ...store.getState(), locales: { [language]: strings } };
      return buildRenderPlan(state, "main")?.layers[0] as RenderLayer;
    };
    const before = planned({ hello: { text: "你好" } });
    expect(before.source).toMatchObject({ text: "你好", second: "Hi" });
    expect(planned({ hello: { text: "你好" }, other: { text: "别的" } })).toBe(before);
    expect(planned({ hello: { text: "您好" } }).source).toMatchObject({ text: "您好" });
    expect(planned({}).source).toMatchObject({ text: "" });
  });
});

describe("the fonts of a text", () => {
  const files = (source: TextSource) =>
    source.fonts.map(({ family, files: own }) => [family, own.map(({ file }) => file)]);

  it("are those its style names, the default one, and the one of emoji where there are any", () => {
    const { add, source, style } = setup();
    const smiley = builtInFont("得意黑") as CatalogFont;
    add("one", "0");
    expect(files(source("one"))).toEqual([[DEFAULT_FONT.family, [DEFAULT_FONT.hash]]]);
    add("two", "3", { source: { kind: "text", text: "好😀", second: "ok" } });
    style({ clip: "two" }, "text.font", "得意黑");
    expect(files(source("two"))).toEqual([
      ["得意黑", [smiley.hash]],
      [DEFAULT_FONT.family, [DEFAULT_FONT.hash]],
      [EMOJI_FONT.family, [EMOJI_FONT.hash]],
    ]);
  });

  it("come from the project first, and a font that comes later makes a new layer", () => {
    const { run, add, layer, source, style } = setup();
    add("one", "0");
    style(byTrack, "text.font", "得意黑");
    const smiley = builtInFont("得意黑") as CatalogFont;
    expect(files(source("one"))[0]).toEqual(["得意黑", [smiley.hash]]);
    const before = layer("one");
    const font = { family: "得意黑", weight: [400, 700], style: "normal" };
    const asset = { ...fontAsset(DEFAULT_FONT), path: "assets/mine.ttf", hash: "sha256-m", font };
    run("asset.add", { id: "mine", asset });
    expect(layer("one")).not.toBe(before);
    expect(source("one").fonts[0]?.files).toEqual([
      { file: "sha256-m", weight: [400, 700], style: "normal" },
    ]);
  });
});

describe("where a text is", () => {
  const corner = (layer: RenderLayer, box: { width: number; height: number }) => {
    const { x, y } = transformPoint(layerMatrix(layer, 0, box), { x: 0, y: 0 });
    return { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 };
  };

  it("is at the edge that its place says, and grows away from it", () => {
    const { add, layer, style } = setup();
    add("one", "0");
    style({ clip: "one" }, "text.place", "bottom");
    // 1080 high, with 6% free: the bottom of the box is at 540 − 64.8.
    expect(corner(layer("one"), { width: 400, height: 100 })).toEqual({ x: -200, y: 375.2 });
    expect(corner(layer("one"), { width: 400, height: 200 })).toEqual({ x: -200, y: 275.2 });
    style({ clip: "one" }, "text.place", "top-left");
    expect(corner(layer("one"), { width: 400, height: 100 })).toEqual({ x: -844.8, y: -475.2 });
    style({ clip: "one" }, "transform.x", 10);
    expect(corner(layer("one"), { width: 400, height: 100 }).x).toBe(-834.8);
    style({ clip: "one" }, "transform.anchorX", 0.5);
    expect(transformAt(layer("one"), 0)).toMatchObject({ anchorX: 0.5, anchorY: 0 });
  });

  it("goes along with the picture format, and with its safe area", () => {
    const { store, add, style } = setup();
    add("one", "0");
    style({ clip: "one" }, "text.place", "bottom-right");
    const [format] = store.getState().manifest.formats;
    const at = (more: object) => {
      const state = store.getState();
      const formats = [{ ...format, ...more }] as typeof state.manifest.formats;
      const plan = buildRenderPlan({ ...state, manifest: { ...state.manifest, formats } }, "main");
      const layer = plan?.layers[0] as RenderLayer;
      return { ...baseOf(layer), maxWidth: (layer.source as TextSource).maxWidth };
    };
    const near = (value: number) => expect.closeTo(value, 6);
    expect(at({})).toEqual({
      x: near(960 * 0.88),
      y: near(540 * 0.88),
      anchorX: 1,
      anchorY: 1,
      maxWidth: near(1728),
    });
    expect(at({ width: 1080, height: 1920 })).toMatchObject({
      x: near(540 * 0.88),
      y: near(960 - 1920 * 0.18),
      maxWidth: near(972),
    });
    const safeArea = { left: 0.1, right: 0.2, top: 0.1, bottom: 0.25 };
    expect(at({ width: 1080, height: 1920, safeArea })).toMatchObject({
      x: near(540 - 216),
      y: near(960 - 480),
      maxWidth: near(756),
    });
  });
});

describe("the look of a text", () => {
  it("is laid out the same from its properties and from its channels", () => {
    const { add, layer, style, store } = setup();
    add("one", "0");
    style({ clip: "one" }, "text.background.color", "#000000");
    style({ clip: "one" }, "text.font", "得意黑");
    style({ clip: "one" }, "text.size", 90);
    style({ clip: "one" }, "transform.width", 500);
    const { properties } = store.getState().timelines["main"]?.clips["one"] ?? {};
    const planned = layoutStyleIn(layer("one").channels);
    expect(planned).toEqual(layoutStyleOf(properties ?? {}));
    expect(planned).toMatchObject({ font: "得意黑", size: 90, padding: 16, width: 500 });
  });

  it("has a part only while that has a color, with what follows from the size", () => {
    const { add, layer, style, pictures } = setup();
    add("one", "0", {}, pictures);
    const look = (clock = 0) => textLookAt(layer("one").channels, clock);
    expect(look()).toEqual({
      color: "#ffffff",
      secondColor: "#ffffff",
      emphasisColor: "#ffd84d",
      weight: 700,
      spacing: 0,
    });
    style({ clip: "one" }, "text.stroke.color", "#000000");
    style({ clip: "one" }, "text.size", 100);
    expect(look().stroke).toEqual({ color: "#000000", width: 12 });
    const keys = [
      { time: "0", value: "#00000000" },
      { time: "1", value: "#000000ff" },
    ];
    style({ clip: "one" }, "text.shadow.color", { keys });
    expect(look(0).shadow).toBeUndefined();
    expect(look(0.5).shadow).toMatchObject({ y: 4, blur: 12 });
  });
});
