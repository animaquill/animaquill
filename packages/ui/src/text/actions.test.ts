import { TEXT_STYLE_NAMES, type TextStyleName } from "@animaquill/core";
import { parseTime, toSeconds } from "@animaquill/schema";
import { SAMPLE_CHARACTERS } from "@animaquill/fonts/samples";
import { describe, expect, test, vi } from "vitest";
import words from "../i18n/zh-CN.json";
import { setup } from "../mixer/test-support.ts";
import { trackClipId } from "../mixer/track-clip.ts";
import { TextActions, styleOf, textTarget } from "./actions.ts";
import { hasOwnLook } from "./own-look.ts";
import { spread } from "./spread.ts";
import { STYLE_GROUPS, moveInGrid } from "./style-grid.ts";

async function texts() {
  const around = await setup();
  const { store, timeline } = around;
  const failed = vi.fn();
  const type = vi.fn();
  const locked = vi.fn();
  const at: { track?: string; elsewhere?: boolean } = {};
  const text = new TextActions({
    timeline,
    store: () => store,
    run: async (on, calls) => on.executeBatch(calls),
    failed,
    type,
    watch: () => () => at.elsewhere === true,
    captionTrack: () => at.track,
    locked,
  });
  const run = (kind: string, params: object) => {
    const result = store.execute({ type: kind, params: { timeline: "main", ...params } });
    if (!result.ok) throw new Error(`${result.error.code} ${JSON.stringify(result.error.params)}`);
  };
  const main = () => {
    const now = store.getState().timelines["main"];
    if (!now) throw new Error("no timeline");
    return now;
  };
  /** Three captions of two seconds each on a track of their own. */
  const captions = () => {
    run("track.add", { id: "cap", kind: "caption" });
    for (const [index, said] of ["一", "二", "三"].entries()) {
      const source = { kind: "text", text: said };
      run("clip.add", {
        track: "cap",
        id: `k${index}`,
        start: `${index * 2}`,
        duration: "2",
        source,
      });
    }
  };
  const styleNow = () => styleOf(store.getState(), "main", text.target);
  return { ...around, text, run, main, captions, failed, type, locked, at, styleNow };
}

describe("adding texts", () => {
  test("puts one at the playhead on a track of its own, selects it and has people type", async () => {
    const { text, timeline, main, type, video, store } = await texts();
    timeline.seek(30);
    const id = await text.add("标题", "title");
    const clip = main().clips[id as string];
    expect(clip).toMatchObject({ start: "1", source: { kind: "text", text: "标题" } });
    expect(clip?.track).not.toBe(video);
    expect([...timeline.getSnapshot().selection]).toEqual([id]);
    expect(type).toHaveBeenCalledExactlyOnceWith(id);
    // The next one next to it goes on the same track, and one over it on another.
    timeline.seek(180);
    const second = await text.add("再来");
    expect(main().clips[second as string]?.track).toBe(clip?.track);
    const third = await text.add("压着");
    expect(main().clips[third as string]?.track).not.toBe(clip?.track);
    // Each was one step.
    store.undo();
    expect(main().clips[third as string]).toBeUndefined();
    expect(Object.keys(main().tracks)).toHaveLength(3);
  });

  test("has people type at once after the key for a text or a caption", async () => {
    const { text, main, type } = await texts();
    const before = Object.keys(main().clips).length;
    void text.add("标题");
    void text.addCaption("字幕");
    // Nothing was waited for: the next key goes into the text.
    expect(type).toHaveBeenCalledTimes(2);
    expect(Object.keys(main().clips)).toHaveLength(before + 2);
  });

  test("does not take the keys of people who type somewhere else by the time it is there", async () => {
    const { text, timeline, main, type, at } = await texts();
    timeline.seek(0);
    at.elsewhere = true;
    const id = (await text.add("标题", "title")) as string;
    expect(main().clips[id]).toBeDefined();
    expect(type).not.toHaveBeenCalled();
    expect(timeline.frame).toBe(0);
    expect(timeline.getSnapshot().selection.has(id)).toBe(false);
  });

  test("leaves locked tracks alone, and puts it where people drop it on the picture", async () => {
    const { text, main, run } = await texts();
    const first = (await text.add("一")) as string;
    run("track.update", { track: main().clips[first]?.track, changes: { locked: true } });
    const second = (await text.add("二", undefined, { x: 100, y: -200 })) as string;
    expect(main().clips[second]?.track).not.toBe(main().clips[first]?.track);
    expect(main().clips[second]?.properties).toMatchObject({
      "text.place": "center",
      "transform.x": 100,
      "transform.y": -200,
    });
  });

  test("starts captions with one on a track that has the style", async () => {
    const { text, main, styleNow } = await texts();
    const id = (await text.addCaption("字幕", { style: "caption-yellow" })) as string;
    const track = main().tracks[main().clips[id]?.track as string];
    expect(track).toMatchObject({ kind: "caption" });
    expect(hasOwnLook(main().clips[id] as never)).toBe(false);
    expect(styleNow()).toBe("caption-yellow");
  });
});

describe("adding captions", () => {
  test("goes after the one there, only as far as the next one, and looks as those there", async () => {
    const { text, timeline, main, run } = await texts();
    const first = (await text.addCaption("字幕")) as string;
    expect(main().clips[first]).toMatchObject({ start: "0", duration: "3" });
    const { track } = main().clips[first]!;
    timeline.seek(45);
    const second = (await text.addCaption("字幕")) as string;
    expect(main().clips[second]).toMatchObject({ start: "3", duration: "3", track });
    const later = await text.addCaption("字幕", { place: { track, at: parseTime("8") } });
    expect(main().clips[later as string]?.start).toBe("8");
    timeline.seek(0);
    const between = await text.addCaption("字幕");
    expect(main().clips[between as string]).toMatchObject({ start: "6", duration: "2" });
    // What they look like is all of the track, so that they are the same however they came.
    for (const clip of Object.values(main().clips).filter((one) => one.track === track))
      expect(hasOwnLook(clip)).toBe(false);
    run("track.add", { id: "other", kind: "caption" });
    expect(Object.values(main().tracks).filter(({ kind }) => kind === "caption")).toHaveLength(2);
  });

  test("goes on the track people are at, and else on one that they can see", async () => {
    const { text, main, run, at } = await texts();
    run("track.add", { id: "low", kind: "caption" });
    run("track.add", { id: "high", kind: "caption" });
    const trackOf = async () => {
      const id = (await text.addCaption("字")) as string;
      return main().clips[id]?.track;
    };
    expect(await trackOf()).toBe("low");
    at.track = "high";
    expect(await trackOf()).toBe("high");
    run("track.update", { track: "high", changes: { hidden: true } });
    expect(await trackOf()).toBe("low");
  });

  test("shows a hidden track again in the same step where there is no other", async () => {
    const { text, main, run, store } = await texts();
    run("track.add", { id: "cap", kind: "caption" });
    run("track.update", { track: "cap", changes: { hidden: true } });
    const id = (await text.addCaption("字")) as string;
    expect(main().clips[id]?.track).toBe("cap");
    expect(main().tracks["cap"]).not.toHaveProperty("hidden", true);
    store.undo();
    expect(main().clips[id]).toBeUndefined();
    expect(main().tracks["cap"]).toHaveProperty("hidden", true);
  });

  test("asks for a locked track where there is no other, and goes on once it is unlocked", async () => {
    const { text, main, run, locked } = await texts();
    run("track.add", { id: "cap", kind: "caption" });
    run("track.update", { track: "cap", changes: { locked: true } });
    expect(await text.addCaption("字")).toBeUndefined();
    const captions = () => Object.values(main().clips).filter(({ track }) => track === "cap");
    expect(captions()).toHaveLength(0);
    expect(locked).toHaveBeenCalledOnce();
    const [unlock] = locked.mock.calls[0] as [() => void];
    unlock();
    await vi.waitFor(() => expect(captions()).toHaveLength(1));
    expect(main().tracks["cap"]).not.toHaveProperty("locked", true);
  });
});

describe("seeing what changed", () => {
  test("the playhead goes to where a text that comes or goes stands still", async () => {
    const { text, timeline, main } = await texts();
    timeline.seek(30);
    const id = (await text.add("标题", "title")) as string;
    const clip = main().clips[id];
    expect(clip?.start).toBe("1");
    const comes = parseTime(clip?.enter?.duration ?? "0");
    expect(toSeconds(comes)).toBeGreaterThan(0);
    expect(timeline.frame).toBe(Math.ceil(30 + toSeconds(comes) * 30 - 1e-6));
    // It stays where it is from then on, and goes nowhere for a text that is not there now.
    const { frame } = timeline;
    await text.restyle("big");
    expect(timeline.frame).toBe(frame);
    timeline.seek(300);
    await text.restyle("title");
    expect(timeline.frame).toBe(300);
    // At its end, it is just before it goes.
    timeline.seek(149);
    await text.setMotion(text.target, "exit", "fade");
    const goes = parseTime(main().clips[id]?.exit?.duration ?? "0");
    expect(timeline.frame).toBe(Math.ceil(150 - toSeconds(goes) * 30 - 1e-6) - 1);
  });

  test("a text without a motion leaves the playhead alone", async () => {
    const { text, timeline } = await texts();
    timeline.seek(30);
    await text.add("文字");
    expect(timeline.frame).toBe(30);
  });
});

test("another font goes on what is selected, captions with all of their track", async () => {
  const { text, timeline, main, captions, store } = await texts();
  expect(await text.setFont("思源黑体")).toBe(false);
  captions();
  timeline.selectClipsOfKeys(["k0"]);
  expect(await text.setFont("思源黑体")).toBe(true);
  expect(main().tracks["cap"]).toMatchObject({ properties: { "text.font": "思源黑体" } });
  expect(main().clips["k0"]?.properties).toBeUndefined();
  store.undo();
  timeline.setCaptionScope("item");
  await text.setFont("思源黑体");
  expect(main().clips["k0"]?.properties).toEqual({ "text.font": "思源黑体" });
});

describe("what a style goes on", () => {
  test("captions stand for their track, unless it is about the selected ones", async () => {
    const { text, timeline, main, captions, styleNow, store } = await texts();
    captions();
    timeline.selectClipsOfKeys(["k0", "k1"]);
    expect(text.target).toEqual({ clips: [], tracks: ["cap"], locked: false });
    await text.restyle("caption-bar");
    expect(styleNow()).toBe("caption-bar");
    expect(main().clips["k2"]?.properties).toBeUndefined();

    timeline.setCaptionScope("item");
    expect(text.target).toEqual({ clips: ["k0", "k1"], tracks: [], locked: false });
    await text.restyle("caption-yellow");
    expect(styleNow()).toBe("caption-yellow");
    expect(hasOwnLook(main().clips["k0"] as never)).toBe(true);
    expect(hasOwnLook(main().clips["k2"] as never)).toBe(false);
    // Both at once are one step.
    store.undo();
    expect(hasOwnLook(main().clips["k0"] as never)).toBe(false);
    expect(hasOwnLook(main().clips["k1"] as never)).toBe(false);

    await text.restyle("big");
    await text.clearOwnLook(["k0", "k1"]);
    expect(main().clips["k0"]?.properties ?? {}).toEqual({});
  });

  test("what words do as they are said is no part of a style, and stays", async () => {
    const { text, timeline, main, run, captions, styleNow } = await texts();
    captions();
    timeline.selectClipsOfKeys(["k0"]);
    await text.restyle("caption-bar");
    const edit = { path: "text.speaking.color", op: "set", value: "#ffe45c" };
    run("property.edit", { edits: [{ owner: { track: "cap" }, ...edit }] });
    expect(styleNow()).toBe("caption-bar");
    await text.restyle("caption-yellow");
    expect(styleNow()).toBe("caption-yellow");
    expect(main().tracks["cap"]).toHaveProperty(["properties", edit.path], edit.value);
  });

  test("a locked track is no target, and says so", async () => {
    const { text, timeline, run, captions } = await texts();
    captions();
    run("track.update", { track: "cap", changes: { locked: true } });
    timeline.selectClipsOfKeys(["k0"]);
    expect(text.target).toEqual({ clips: [], tracks: [], locked: true });
    expect(await text.restyle("big")).toBe(false);
    expect(textTarget(undefined, [], undefined, "track").locked).toBe(false);
  });

  test("a look goes from one text to others, and stays copied", async () => {
    const { text, timeline, main } = await texts();
    const neon = (await text.add("霓虹", "neon")) as string;
    timeline.seek(180);
    const plain = (await text.add("普通")) as string;
    expect(text.canPasteStyle).toBe(false);
    timeline.selectClipsOfKeys([neon]);
    text.copyStyle();
    timeline.selectClipsOfKeys([plain]);
    expect(await text.pasteStyle()).toBe(true);
    // Where it is stays its own.
    const { "text.place": _place, ...look } = main().clips[neon]?.properties ?? {};
    expect(main().clips[plain]?.properties).toEqual(look);
    expect(main().clips[plain]?.source).toMatchObject({ text: "普通" });
  });
});

describe("how texts come and go", () => {
  test("a text gets it itself, no longer than it is there", async () => {
    const { text, timeline, main, run } = await texts();
    const id = (await text.add("一个长一点的标题")) as string;
    const target = { clips: [id], tracks: [], locked: false };
    await text.setMotion(target, "enter", "typewriter");
    expect(main().clips[id]?.enter).toMatchObject({ type: "typewriter" });
    await text.setMotionLength(target, "enter", "1.5");
    expect(main().clips[id]?.enter).toMatchObject({ type: "typewriter", duration: "1.5" });
    run("clip.trim", { clip: id, end: "2" });
    await text.setMotionLength(target, "enter", "9");
    expect(main().clips[id]?.enter?.duration).toBe("2");
    await text.setMotion(target, "enter", undefined);
    expect(main().clips[id]?.enter).toBeUndefined();
    expect(timeline.getSnapshot().selection.has(id)).toBe(true);
  });

  test("a track gives it to all of its captions, and one of them can do without", async () => {
    const { text, main, captions } = await texts();
    captions();
    const track = { clips: [], tracks: ["cap"], locked: false };
    await text.setMotion(track, "enter", "text-pop");
    expect(main().tracks["cap"]).toMatchObject({ enter: { type: "text-pop" } });
    const one = { clips: ["k1"], tracks: [], locked: false };
    await text.setMotion(one, "enter", undefined);
    expect(main().clips["k1"]?.properties).toEqual({ "text.enter": "none" });
    await text.setMotion(one, "enter", "text-rise");
    expect(main().clips["k1"]).toMatchObject({ enter: { type: "text-rise" } });
    expect(main().clips["k1"]?.properties ?? {}).toEqual({});
    await text.clearOwnLook(["k1"]);
    expect(main().clips["k1"]?.enter).toBeUndefined();
    await text.setMotion(track, "enter", undefined);
    expect(main().tracks["cap"]).not.toHaveProperty("enter");
  });
});

test("what is dragged for a track shows on its captions around the playhead, but not over their own", async () => {
  const { timeline, captions, run } = await texts();
  captions();
  const edits = [{ owner: { clip: "k1" }, path: "text.size", op: "set", value: 90 }];
  run("property.edit", { edits });
  const shown = new Map([[trackClipId("cap"), new Map([["text.size", 40]])]]);
  const seen = spread(timeline.model, shown, 0);
  expect(seen.get("k0")?.get("text.size")).toBe(40);
  expect(seen.has("k1")).toBe(false);
  // Far from the playhead nobody sees it.
  expect(spread(timeline.model, shown, 10_000).has("k0")).toBe(false);
  const other = new Map([["c", new Map([["opacity", 0.5]])]]);
  expect(spread(timeline.model, other, 0)).toBe(other);
});

describe("the grid of styles", () => {
  test("has every style once, each with a name and words its picture can show", () => {
    const all = STYLE_GROUPS.flatMap(({ styles }) => styles);
    expect(all.toSorted()).toEqual([...TEXT_STYLE_NAMES].toSorted());
    const known = new Set([...SAMPLE_CHARACTERS, "\n", " "]);
    const { styles, words: says } = words.text;
    for (const style of all) {
      expect(styles[style as TextStyleName & keyof typeof styles], style).toBeTruthy();
    }
    for (const text of Object.values(says)) {
      for (const char of text) expect(known.has(char), `${text}: ${char}`).toBe(true);
    }
  });

  test("the arrows go to the tile next to one, and stop at the edges", () => {
    expect(moveInGrid("ArrowRight", 2, 8, 3)).toBe(3);
    expect(moveInGrid("ArrowDown", 2, 8, 3)).toBe(5);
    expect(moveInGrid("ArrowUp", 2, 8, 3)).toBeUndefined();
    expect(moveInGrid("ArrowDown", 6, 8, 3)).toBeUndefined();
    expect(moveInGrid("End", 0, 8, 3)).toBe(7);
    expect(moveInGrid("a", 0, 8, 3)).toBeUndefined();
  });
});
