import {
  add,
  createProject,
  formatTime,
  parseTime,
  writeProject,
  type PropertyValue,
} from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import { ProjectStore, type CommandResult } from "./store.ts";

/** A video with its sound, a caption over the moment, music under all of it, and what follows. */

const MAIN = "timelines/main/timeline.json";
const VERSION = "timelines/main/overrides/language.en.json";
const video = { kind: "video", media: { asset: "film" } };
const sound = { kind: "audio", media: { asset: "film" } };
const color = { kind: "color", color: "#336699" };

const slope = (from: number, to: number, more: object = {}): PropertyValue =>
  ({
    keys: [
      { time: "0", value: from },
      { time: "10", value: to },
    ],
    ...more,
  }) as PropertyValue;

function open(clip: object = {}, more: { follows?: object[]; version?: object } = {}) {
  const files = writeProject(createProject({ name: "定格" }));
  const manifest = JSON.parse(files.get("animaquill.json") as string);
  manifest.languages = [{ id: "en", name: "English" }];
  files.set("animaquill.json", JSON.stringify(manifest));
  const timeline = JSON.parse(files.get(MAIN) as string);
  Object.assign(timeline, {
    tracks: [
      { id: "BG", kind: "video", clips: [{ id: "bg", start: "0", duration: "20", source: color }] },
      {
        id: "V1",
        kind: "video",
        clips: [
          { id: "v", start: "2", duration: "8", source: video, link: "l", ...clip },
          ...(more.follows ?? [{ id: "next", start: "10", duration: "5", source: color }]),
        ],
        joins: more.follows
          ? []
          : [{ id: "j", from: "v", to: "next", type: "fade", duration: "1" }],
      },
      {
        id: "A1",
        kind: "audio",
        clips: [{ id: "a", start: "2", duration: "8", source: sound, link: "l" }],
      },
      {
        id: "A2",
        kind: "audio",
        clips: [
          {
            id: "music",
            start: "0",
            duration: "20",
            source: { kind: "audio", media: { asset: "long" } },
          },
        ],
      },
      {
        id: "C1",
        kind: "caption",
        clips: [
          {
            id: "s1",
            start: "5",
            duration: "2",
            source: {
              kind: "caption",
              text: "一二",
              words: [
                { text: "一", time: "0" },
                { text: "二", time: "1.5" },
              ],
            },
          },
          { id: "s2", start: "7", duration: "1", source: { kind: "caption", text: "三" } },
        ],
      },
    ],
    sections: [
      { id: "one", name: "一", duration: "10" },
      { id: "two", name: "二", duration: "10" },
    ],
    markers: [{ id: "m", time: "8" }],
  });
  files.set(MAIN, JSON.stringify(timeline));
  if (more.version) {
    const version = { scope: { language: "en" }, clips: { v: more.version } };
    files.set(VERSION, JSON.stringify(version));
  }
  const film = {
    kind: "video",
    path: "assets/film.mp4",
    storage: "local",
    hash: "sha256-film",
    info: { duration: "10" },
  };
  const assets = {
    film,
    long: { ...film, kind: "audio", path: "assets/long.mp3", info: { duration: "60" } },
  };
  files.set("assets.json", JSON.stringify({ assets }));
  const { store, problems } = ProjectStore.open(files);
  if (!store?.getState().timelines["main"]) throw new Error(JSON.stringify(problems));
  const main = () => store.getState().timelines["main"]!;
  const run = (type: string, params: object) =>
    store.execute({ type, params: { timeline: "main", ...params } });
  const at = (id: string) => {
    const found = main().clips[id];
    return (
      found &&
      `${found.start}..${formatTime(add(parseTime(found.start), parseTime(found.duration)))}`
    );
  };
  return { store, main, run, at };
}

const value = (result: CommandResult) => {
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.results[0] as { id: string; after?: string } & Record<string, unknown>;
};

describe("standing still for a while", () => {
  const freeze = { clip: "v", at: "6", duration: "3", together: ["a"], id: "still" };

  it("cuts the clip, has its sound wait, and takes captions, sections and markers along", () => {
    const { main, run, at, store } = open({
      offset: "1",
      enter: { type: "fade", duration: "1" },
      exit: { type: "fade", duration: "1" },
    });
    const before = store.getState();
    const { id, after, short } = value(run("clip.freeze", freeze));
    expect(id).toBe("still");
    expect([at("v"), at("still"), at(after as string), at("next")]).toEqual([
      "2..6",
      "6..9",
      "9..13",
      "13..18",
    ]);
    const { clips, sections, markers, joins } = main();
    expect(clips["still"]).toMatchObject({ offset: "5", time: { speed: 0, zero: "5" } });
    expect(clips["still"]).not.toHaveProperty("link");
    expect(clips[after as string]).toMatchObject({ offset: "5" });
    // The transitions at the edges stay at the edges, and so does the join.
    expect(clips["v"]?.enter).toBeDefined();
    expect(clips["v"]?.exit).toBeUndefined();
    expect(clips["still"]?.enter ?? clips["still"]?.exit).toBeUndefined();
    expect(clips[after as string]?.enter).toBeUndefined();
    expect(clips[after as string]?.exit).toBeDefined();
    expect(joins?.["j"]).toMatchObject({ from: after, to: "next" });
    // Its sound waits: nothing is in between, and the rest goes on with the picture.
    const heard = Object.values(clips).filter(({ track }) => track === "A1");
    expect(heard.map(({ id: each }) => at(each)).toSorted()).toEqual(["2..6", "9..13"]);
    const rest = heard.find(({ id: each }) => each !== "a");
    expect(rest?.link).toBe(clips[after as string]?.link);
    // The music is not cut, the background goes on, and so does the caption, its words with it.
    expect([at("music"), at("bg"), at("s1"), at("s2")]).toEqual([
      "0..20",
      "0..23",
      "5..10",
      "10..11",
    ]);
    expect(clips["s1"]?.source).toMatchObject({ words: [{ time: "0" }, { time: "4.5" }] });
    // The music has nothing left for the seconds more that the timeline has.
    expect(short).toEqual([{ id: "music", by: "3" }]);
    expect([sections["one"]?.duration, sections["two"]?.duration]).toEqual(["13", "10"]);
    expect(markers["m"]?.time).toBe("11");
    store.undo();
    expect(store.getState()).toEqual(before);
  });

  it("holds every property as it is then, in versions too, and shakes nothing", () => {
    const modifiers = [{ type: "noise", amount: 5, frequency: 3, seed: 7 }];
    const { main, run } = open(
      {
        properties: {
          opacity: slope(0, 1),
          "transform.x": slope(0, 100, { modifiers }),
          "object.arm.color": slope("#000000" as never, "#ffffff" as never),
          "effect.b.radius": slope(0, 20),
        },
        effects: [
          { id: "b", type: "blur", start: "1", end: "5" },
          { id: "gone", type: "blur", end: "3" },
        ],
      },
      { version: { duration: { value: "6" }, properties: { opacity: { value: slope(1, 0) } } } },
    );
    value(run("clip.freeze", freeze));
    const { clips, overrides } = main();
    const { properties = {}, effects } = clips["still"]!;
    expect(properties["opacity"]).toBe(0.4);
    expect(properties["effect.b.radius"]).toBe(8);
    expect(properties["transform.x"]).toBeTypeOf("number");
    expect(properties["object.arm.color"]).toBeTypeOf("string");
    expect(effects).toEqual({ b: expect.not.objectContaining({ start: "1" }) });
    const [version] = Object.values(overrides);
    expect(version?.clips?.["still"]).toEqual({
      properties: { opacity: { value: 0.6 } },
    });
  });

  it("stands still on the frame that shows, also of a clip that plays backwards or starts over", () => {
    const back = open({ duration: "4", time: { speed: 2, reverse: true, zero: "9" } });
    value(back.run("clip.freeze", { ...freeze, at: "4" }));
    // Two seconds in, at twice the speed: 9 - 4.
    expect(back.main().clips["still"]?.time).toEqual({ speed: 0, reverse: true, zero: "5" });
    const loop = open({ offset: "18", loop: true });
    value(loop.run("clip.freeze", freeze));
    expect(loop.main().clips["still"]).toMatchObject({ time: { speed: 0, zero: "2" } });
    expect(loop.main().clips["still"]).not.toHaveProperty("loop");
  });

  it("at the very start comes in the way the clip did, and the rest waits", () => {
    const { main, run, at } = open({ enter: { type: "fade", duration: "1" } });
    const { after } = value(run("clip.freeze", { ...freeze, at: "2" }));
    expect(after).toBe("v");
    expect([at("still"), at("v"), at("a"), at("bg")]).toEqual(["2..5", "5..13", "5..13", "0..23"]);
    expect(main().clips["still"]?.enter).toBeDefined();
    expect(main().clips["v"]?.enter).toBeUndefined();
  });

  it("without a ripple needs free room", () => {
    const { run } = open();
    const blocked = run("clip.freeze", { ...freeze, ripple: false });
    expect(blocked).toMatchObject({ ok: false, error: { code: "overlap" } });
    const free = open({}, { follows: [] });
    value(free.run("clip.freeze", { ...freeze, ripple: false }));
    expect([free.at("still"), free.at("s1"), free.at("bg")]).toEqual(["6..9", "5..7", "0..20"]);
  });
});

describe("standing still up to the end", () => {
  it("changes nothing around it", () => {
    const { main, run, at } = open({ exit: { type: "fade", duration: "1" } });
    const result = value(run("clip.freeze", { clip: "v", at: "6", mode: "rest", id: "still" }));
    expect(result).toEqual({ id: "still" });
    expect([at("v"), at("still"), at("next"), at("a")]).toEqual([
      "2..6",
      "6..10",
      "10..15",
      "2..10",
    ]);
    expect(main().clips["still"]).toMatchObject({ time: { speed: 0, zero: "4" } });
    expect(main().clips["still"]?.exit).toBeDefined();
    expect(main().joins?.["j"]).toMatchObject({ from: "still", to: "next" });
  });

  it("from its start makes the clip itself the still", () => {
    const { main, run } = open({ properties: { opacity: slope(0, 1) } });
    expect(value(run("clip.freeze", { clip: "v", at: "2", mode: "rest" }))).toEqual({ id: "v" });
    expect(main().clips["v"]).toMatchObject({ time: { speed: 0 }, properties: { opacity: 0 } });
  });
});

describe("what cannot stand still", () => {
  it("says so", () => {
    const { run } = open();
    for (const [clip, at, rule] of [
      ["a", "6", "freeze-kind"],
      ["bg", "6", "freeze-kind"],
      ["v", "10", "cut-outside"],
      ["v", "1", "cut-outside"],
    ]) {
      const failed = run("clip.freeze", { clip, at });
      expect(failed).toMatchObject({ error: { code: "invalid-value", params: { rule } } });
    }
  });

  it("takes no keys on what is inside of a still, only around it", () => {
    const { run } = open();
    value(run("clip.freeze", { clip: "v", at: "6", id: "still" }));
    const set = (path: string, to: unknown) =>
      run("property.edit", {
        edits: [{ owner: { clip: "still" }, path, op: "set", value: to }],
      });
    expect(set("object.arm.x", slope(0, 1))).toMatchObject({ error: { code: "frozen-content" } });
    expect(set("object.arm.x", 1)).toMatchObject({ ok: true });
    expect(set("opacity", slope(0, 1))).toMatchObject({ ok: true });
  });
});
