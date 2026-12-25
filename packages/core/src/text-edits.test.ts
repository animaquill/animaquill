import { describe, expect, it } from "vitest";
import { done, main, run, withCaptions, wordsOf } from "./caption-support.ts";
import type { TrackState } from "./model.ts";
import type { ProjectStore } from "./store.ts";
import { fontFamilyOf } from "./text/families.ts";
import { inherited } from "./text/inherit.ts";
import { TEXT_STYLES, TEXT_STYLE_NAMES, type TextStyle } from "./text/styles.ts";

type CaptionTrack = Extract<TrackState, { kind: "caption" }>;

const failure = (store: ProjectStore, type: string, params: object): any => {
  const before = store.getState();
  const outcome = run(store, type, params);
  if (outcome.ok) throw new Error("It went through");
  expect(store.getState()).toEqual(before);
  return outcome.error;
};

const clip = (store: ProjectStore, id: string) => main(store).clips[id]!;
const videoTracks = (store: ProjectStore) =>
  Object.values(main(store).tracks)
    .filter(({ kind }) => kind === "video")
    .toSorted((a, b) => a.order - b.order)
    .map(({ id }) => id);

describe("text.add", () => {
  it("puts a title in front of the pictures, all in one step", () => {
    const store = withCaptions([["c", "0", "2", "字幕"]], [["bg", "0", "10"]]);
    const before = main(store);
    const { id, track } = done(store, "text.add", { text: "天空为什么是蓝的", start: "1" });
    expect(videoTracks(store)).toEqual(["V1", track]);
    // Captions stay in front of it.
    expect(main(store).tracks[track]!.order).toBeLessThan(main(store).tracks["C1"]!.order);
    expect(clip(store, id)).toMatchObject({ start: "1", duration: "4", track });
    expect(clip(store, id).properties).toBeUndefined();
    store.undo();
    expect(main(store)).toEqual(before);
  });

  it("uses the front track of texts as long as there is room, and no track further back", () => {
    const store = withCaptions([], [["bg", "0", "10"]]);
    const first = done(store, "text.add", { text: "一", start: "0" });
    const second = done(store, "text.add", { text: "二", start: "4" });
    expect(second.track).toBe(first.track);
    const third = done(store, "text.add", { text: "三", start: "2" });
    expect(third.track).not.toBe(first.track);
    // The one in front is taken then, although the one behind it is free.
    done(store, "clip.remove", { clips: [first.id] });
    expect(done(store, "text.add", { text: "四", start: "2.5" }).track).not.toBe(first.track);
  });

  it("takes an empty track, and makes the timeline longer where it has to", () => {
    const store = withCaptions([]);
    expect(done(store, "text.add", { text: "结尾", start: "58" }).track).toBe("V1");
    expect(Object.values(main(store).sections)[0]!.duration).toBe("62");
  });

  it("lights up like the rest on a track of captions with moments, as caption.add does", () => {
    const words = [{ text: "一", time: "0" }];
    const store = withCaptions([["a", "0", "1", "一", { words }]]);
    const params = { track: "C1", text: "字幕", start: "2", duration: "2" };
    const { id } = done(store, "text.add", params);
    expect(wordsOf(clip(store, id))).toEqual([
      { text: "字", time: "0" },
      { text: "幕", time: "1" },
    ]);
    const { ids } = done(store, "caption.add", { items: [{ start: "5", end: "7", text: "你好" }] });
    expect(wordsOf(clip(store, ids[0]))).toHaveLength(2);
    // Not a title, and not among captions without them.
    const title = done(store, "text.add", { text: "标题", start: "0" });
    expect(wordsOf(clip(store, title.id))).toBeUndefined();
    const plain = withCaptions([["a", "0", "1", "一"]]);
    expect(wordsOf(clip(plain, done(plain, "text.add", params).id))).toBeUndefined();
  });

  it("has a style bring its look, its place and its motion, and what is said goes first", () => {
    const store = withCaptions([]);
    const { id } = done(store, "text.add", {
      text: "人名\n职位",
      start: "0",
      style: "lower-third",
      place: "bottom-right",
      exit: "text-fade",
      emphasis: ["人名"],
      second: "Name",
      properties: { "text.size": 60 },
    });
    expect(clip(store, id)).toMatchObject({
      source: { kind: "text", text: "人名\n职位", second: "Name", emphasis: ["人名"] },
      properties: {
        ...TEXT_STYLES["lower-third"].properties,
        "text.place": "bottom-right",
        "text.size": 60,
      },
      enter: { type: "text-reveal" },
      exit: { type: "text-fade" },
    });
  });

  it("keeps its motions within its time", () => {
    const store = withCaptions([]);
    const { id } = done(store, "text.add", {
      text: "很短",
      start: "0",
      duration: "0.3",
      enter: { type: "text-rise", duration: "1" },
    });
    expect(clip(store, id).enter).toMatchObject({ duration: "0.3" });
  });

  it("says what there is where a style, a font or a motion is not there", () => {
    const store = withCaptions([], [["bg", "0", "10"]]);
    const add = (more: object) => failure(store, "text.add", { text: "字", start: "0", ...more });
    expect(add({ style: "headline" })).toMatchObject({
      code: "unknown-text-style",
      params: { known: TEXT_STYLE_NAMES },
    });
    const font = add({ properties: { "text.font": "微软雅黑" } });
    expect(font).toMatchObject({ code: "unknown-font", params: { font: "微软雅黑" } });
    expect(font.params.known).toContain("得意黑");
    expect(add({ enter: "wobble" }).code).toBe("transition-missing");
    expect(add({ enter: "leak" }).code).toBe("transition-missing");
    expect(add({ track: "V1" }).code).toBe("overlap");
    expect(add({ track: "nope" }).code).toBe("not-found");
  });
});

describe("text.style", () => {
  it("changes only the look, and gives a new one no rests of the old", () => {
    const store = withCaptions([]);
    const { id } = done(store, "text.add", {
      text: "字",
      start: "0",
      style: "big",
      place: "top",
      properties: { "transform.x": 40, "text.lineHeight": 2 },
    });
    expect(done(store, "text.style", { clips: [id], style: "quote" })).toEqual({ changed: [id] });
    const { "text.place": _, ...look } = TEXT_STYLES.quote.properties;
    expect(clip(store, id).properties).toEqual({ ...look, "text.place": "top", "transform.x": 40 });
    expect(done(store, "text.style", { clips: [id], style: "quote" })).toEqual({ changed: [] });
  });

  it("passes on the motion of a style, and leaves one that somebody chose", () => {
    const store = withCaptions([]);
    const { id } = done(store, "text.add", { text: "字", start: "0", style: "title" });
    done(store, "text.style", { clips: [id], style: "note" });
    expect(clip(store, id).enter?.type).toBe("typewriter");
    const chosen = { type: "text-rise", duration: "1.1" };
    done(store, "clip.setTransition", { clip: id, enter: chosen });
    done(store, "text.style", { clips: [id], style: "big" });
    expect(clip(store, id).enter).toMatchObject(chosen);
    done(store, "clip.setTransition", { clip: id, enter: null });
    done(store, "text.style", { clips: [id], style: "title" });
    expect(clip(store, id).enter).toBeUndefined();
  });

  it("restyles a track of captions, and one caption against its track", () => {
    const store = withCaptions([
      ["a", "0", "2", "一"],
      ["b", "2", "2", "二"],
    ]);
    done(store, "text.style", { track: "C1", style: "caption-bar" });
    const track = () => (main(store).tracks["C1"] as { properties: object }).properties;
    expect(track()).not.toHaveProperty(["text.stroke.color"]);
    expect(track()).toHaveProperty(["text.background.color"]);
    done(store, "text.style", { clips: ["a"], style: "caption-outline" });
    // It has no bar, though its track has one.
    expect(clip(store, "a").properties).toMatchObject({
      "text.background.color": "#00000000",
      "text.stroke.color": "#000000",
    });
  });

  it("lets a caption keep a look of its own, whatever its track gets later", () => {
    const store = withCaptions([
      ["a", "0", "2", "一"],
      ["b", "2", "2", "二"],
    ]);
    const shown = (id: string) => {
      const track = main(store).tracks["C1"] as CaptionTrack;
      const { properties = {} } = inherited(clip(store, id), track);
      return Object.fromEntries(
        Object.entries(properties).filter(([path]) => path.startsWith("text.")),
      );
    };
    // The look its track has now is one too.
    done(store, "text.style", { clips: ["a"], style: "caption-outline" });
    const before = shown("a");
    for (const style of ["caption-bar", "caption-yellow", "big"]) {
      done(store, "text.style", { track: "C1", style });
      const after = shown("a");
      for (const path of [
        "text.font",
        "text.size",
        "text.weight",
        "text.color",
        "text.stroke.color",
      ])
        if (before[path] !== undefined) expect([path, after[path]]).toEqual([path, before[path]]);
      expect(String(after["text.background.color"] ?? "#00000000")).toBe("#00000000");
      expect(clip(store, "b").properties ?? {}).toEqual({});
    }
  });

  it("takes the look of another text as it shows", () => {
    const store = withCaptions([["a", "0", "2", "一"]]);
    done(store, "text.style", { track: "C1", style: "caption-yellow" });
    const { id } = done(store, "text.add", { text: "字", start: "0" });
    done(store, "text.style", { clips: [id], from: "a" });
    expect(clip(store, id).properties).toMatchObject({ "text.color": "#ffe14d", "text.size": 56 });
    expect(clip(store, id).properties).not.toHaveProperty(["text.place"]);
  });

  it("leaves how words stand out as they are said, but where the look of another text comes", () => {
    const store = withCaptions([
      ["a", "0", "2", "一"],
      ["b", "2", "2", "二"],
    ]);
    const SPOKEN = {
      "text.speaking.color": "#ffe45c",
      "text.spoken.color": "#ffffff",
      "text.speaking.pop": 0.08,
    };
    const set = (owner: object, values: object) =>
      done(store, "property.edit", {
        timeline: "main",
        edits: Object.entries(values).map(([path, value]) => ({ owner, path, op: "set", value })),
      });
    const track = () => (main(store).tracks["C1"] as { properties: object }).properties;
    set({ track: "C1" }, SPOKEN);
    for (const style of ["caption-bar", "caption-yellow", "big"]) {
      done(store, "text.style", { track: "C1", style });
      expect(track()).toMatchObject(SPOKEN);
    }
    // One of them goes on with what its track has, unless it has something of its own.
    done(store, "text.style", { clips: ["a"], style: "caption-outline" });
    for (const path of Object.keys(SPOKEN))
      expect(clip(store, "a").properties).not.toHaveProperty([path]);
    set({ clip: "a" }, { "text.speaking.pop": 0.2 });
    done(store, "text.style", { clips: ["a"], style: "caption-bar" });
    expect(clip(store, "a").properties).toHaveProperty(["text.speaking.pop"], 0.2);
    done(store, "text.style", { clips: ["b"], from: "a" });
    expect(clip(store, "b").properties).toMatchObject({ ...SPOKEN, "text.speaking.pop": 0.2 });
  });

  it("refuses what is no text", () => {
    const store = withCaptions([["a", "0", "2", "一"]], [["bg", "0", "10"]]);
    const style = (params: object) => failure(store, "text.style", params);
    expect(style({ clips: ["a", "bg"], style: "title" })).toMatchObject({
      code: "not-text",
      params: { kind: "clip", id: "bg" },
    });
    expect(style({ track: "V1", style: "title" })).toMatchObject({
      code: "not-text",
      params: { kind: "track" },
    });
    expect(style({ clips: ["a"], from: "bg" }).code).toBe("not-text");
    for (const params of [{ clips: ["a"] }, { style: "title" }, { track: "C1", clips: ["a"] }]) {
      expect(style(params).code).toBe("invalid-params");
    }
  });
});

const addFont = (store: ProjectStore) => {
  const added = store.execute({
    type: "asset.add",
    params: {
      id: "mine",
      asset: {
        kind: "font",
        path: "assets/fonts/mine.ttf",
        hash: `sha256-${"A".repeat(43)}`,
        size: 10,
        font: { family: "我的字体", weight: [400, 400], style: "normal" },
      },
    },
  });
  if (!added.ok) throw new Error(JSON.stringify(added.error));
};

describe("fonts by name", () => {
  it("has a font for every style", () => {
    const store = withCaptions([]);
    for (const name of TEXT_STYLE_NAMES) {
      const { properties }: TextStyle = TEXT_STYLES[name];
      const font = properties["text.font"];
      if (font !== undefined) expect(fontFamilyOf(store.getState(), font as string)).toBeDefined();
    }
  });

  it("does not take a font that nobody has", () => {
    const store = withCaptions([["a", "0", "2", "一"]]);
    const edit = (owner: object, value: string) => ({
      edits: [{ owner, path: "text.font", op: "set", value }],
    });
    expect(failure(store, "property.edit", edit({ clip: "a" }, "微软雅黑")).code).toBe(
      "unknown-font",
    );
    expect(failure(store, "property.edit", edit({ track: "C1" }, "Arial")).code).toBe(
      "unknown-font",
    );
    done(store, "property.edit", edit({ clip: "a" }, "smiley sans"));
  });

  it("takes a font away with another in its place", () => {
    const store = withCaptions([
      ["a", "0", "2", "一"],
      ["b", "2", "2", "二"],
    ]);
    addFont(store);
    done(store, "property.edit", {
      edits: [
        { owner: { clip: "a" }, path: "text.font", op: "set", value: "我的字体" },
        { owner: { track: "C1" }, path: "text.second.font", op: "set", value: "我的字体" },
      ],
    });
    const remove = (more: object) =>
      store.execute({ type: "asset.remove", params: { asset: "mine", ...more } });
    expect(remove({})).toMatchObject({ ok: false, error: { code: "asset-in-use" } });
    expect(remove({ replaceWith: "没有的" })).toMatchObject({
      ok: false,
      error: { code: "unknown-font" },
    });
    expect(remove({ replaceWith: "我的字体" })).toMatchObject({
      ok: false,
      error: { code: "invalid-value" },
    });
    const before = store.getState();
    expect(remove({ replaceWith: "得意黑" })).toMatchObject({ ok: true });
    expect(clip(store, "a").properties).toEqual({ "text.font": "得意黑" });
    expect(main(store).tracks["C1"]).toMatchObject({
      properties: { "text.second.font": "得意黑" },
    });
    expect(store.getState().assets?.["mine"]).toBeUndefined();
    store.undo();
    expect(store.getState()).toEqual(before);
  });

  it("has the texts in a font go along with its new name", () => {
    const store = withCaptions([["a", "0", "2", "一"]]);
    addFont(store);
    done(store, "text.add", { text: "字", start: "5", properties: { "text.font": "我的字体" } });
    const { id } = done(store, "text.add", {
      text: "字",
      start: "0",
      properties: { "text.font": "我的字体" },
    });
    const font = { family: "手写体", weight: [500, 500], style: "normal" };
    const params = { asset: "mine", changes: { font } };
    expect(store.execute({ type: "asset.update", params })).toMatchObject({ ok: true });
    expect(clip(store, id).properties).toEqual({ "text.font": "手写体" });
    expect(store.getState().assets?.["mine"]?.font).toEqual(font);
  });
});
