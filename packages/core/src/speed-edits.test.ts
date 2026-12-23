import {
  add,
  createProject,
  formatTime,
  parseTime,
  writeProject,
  type PropertyValue,
} from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import { timeMapOf, mediaAt } from "./clip-time.ts";
import type { ClipState } from "./model.ts";
import { ProjectStore, type CommandResult } from "./store.ts";

/**
 * How fast clips go, and what goes along with that. The project is the kind it is for: a narration
 * with captions and three pictures, music and a background under all of it, and a chapter after it.
 */

const MAIN = "timelines/main/timeline.json";
const VERSION = "timelines/main/overrides/language.en.json";

const assetOf = (duration: string, kind = "video") => ({
  kind,
  path: `assets/${kind}-${duration}.mp4`,
  storage: "local",
  hash: `sha256-${kind}${duration}`,
  info: { duration },
});

function open(
  tracks: object[],
  sections: object[],
  more: { version?: object; markers?: object[] },
) {
  const project = createProject({ name: "变速" });
  const files = writeProject(project);
  const manifest = JSON.parse(files.get("animaquill.json") as string);
  if (more.version) manifest.languages = [{ id: "en", name: "English" }];
  files.set("animaquill.json", JSON.stringify(manifest));
  const timeline = JSON.parse(files.get(MAIN) as string);
  Object.assign(timeline, { tracks, sections, markers: more.markers ?? [] });
  files.set(MAIN, JSON.stringify(timeline));
  if (more.version)
    files.set(VERSION, JSON.stringify({ scope: { language: "en" }, clips: more.version }));
  files.set(
    "assets.json",
    JSON.stringify({
      assets: {
        long: assetOf("60"),
        voice: assetOf("20", "audio"),
        music: assetOf("40", "audio"),
        broll: assetOf("6"),
      },
    }),
  );
  const { store, problems } = ProjectStore.open(files);
  if (!store) throw new Error(JSON.stringify(problems));
  if (!store.getState().timelines["main"]) throw new Error(JSON.stringify(problems));
  const main = () => store.getState().timelines["main"]!;
  const run = (type: string, params: Record<string, unknown>) =>
    store.execute({ type, params: { timeline: "main", ...params } });
  const at = (id: string) => {
    const clip = main().clips[id];
    return (
      clip && `${clip.start}..${formatTime(add(parseTime(clip.start), parseTime(clip.duration)))}`
    );
  };
  return { store, main, run, at };
}

const media = (asset: string) => ({ asset });
const color = { kind: "color", color: "#336699" };

/** Narration from 10 to 20, a picture each for parts of it, a chapter from 20 to 40. */
const typical = (more: { locked?: boolean; pictures?: object; follows?: boolean } = {}) =>
  open(
    [
      { id: "BG", kind: "video", clips: [{ id: "bg", start: "0", duration: "40", source: color }] },
      {
        id: "V1",
        kind: "video",
        ...(more.locked && { locked: true }),
        clips: [
          { id: "p1", start: "10", duration: "3", source: color },
          {
            id: "p2",
            start: "13",
            duration: "3",
            source: { kind: "video", media: media("broll") },
            offset: "3",
          },
          { id: "p3", start: "16", duration: "4", source: color, ...more.pictures },
          {
            id: "chapter",
            start: "20",
            duration: "20",
            source: { kind: "video", media: media("long") },
          },
        ],
        joins: [{ id: "j", from: "p1", to: "p2", type: "fade", duration: "1" }],
      },
      {
        id: "A1",
        kind: "audio",
        clips: [
          {
            id: "voice",
            start: "10",
            duration: "10",
            offset: "2",
            source: { kind: "audio", media: media("voice") },
            properties: {
              "audio.volume": {
                keys: [
                  { time: "2", value: -6 },
                  { time: "4", value: 0 },
                ],
              },
            },
          },
        ],
      },
      {
        id: "A2",
        kind: "audio",
        clips: [
          {
            id: "music",
            start: "0",
            duration: "40",
            source: { kind: "audio", media: media("music") },
          },
        ],
      },
      {
        id: "C1",
        kind: "caption",
        clips: [
          {
            id: "s1",
            start: "10",
            duration: "4",
            source: {
              kind: "text",
              text: "一二",
              words: [
                { text: "一", time: "0" },
                { text: "二", time: "2" },
              ],
            },
          },
          { id: "s2", start: "14", duration: "6", source: { kind: "text", text: "三" } },
        ],
      },
    ],
    [
      { id: "one", duration: "20" },
      { id: "two", ...(!more.follows && { duration: "20" }) },
    ],
    {
      markers: [
        { id: "m1", time: "15" },
        { id: "m2", time: "30" },
      ],
    },
  );

const failure = (result: CommandResult) => (result.ok ? undefined : result.error);
const value = (result: CommandResult) => {
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.results[0] as Record<string, unknown>;
};
const sections = (project: ReturnType<typeof open>) =>
  Object.values(project.main().sections).map(({ id, duration }) => `${id}=${duration}`);
const markers = (project: ReturnType<typeof open>) =>
  Object.values(project.main().markers).map(({ id, time }) => `${id}=${time}`);

describe("clip.setSpeed", () => {
  it("takes captions, pictures and what follows along with a narration", () => {
    const project = typical();
    const { run, at, main, store } = project;
    const before = store.getState();
    const result = value(run("clip.setSpeed", { clips: ["voice"], speed: 2, ripple: true }));
    expect(result["clips"]).toEqual([{ id: "voice", start: "10", end: "15", speed: 2 }]);
    expect(result["map"]).toEqual([
      ["2", "10"],
      ["12", "15"],
    ]);
    expect(at("voice")).toBe("10..15");
    expect(["p1", "p2", "p3", "chapter"].map(at)).toEqual([
      "10..11.5",
      "11.5..13",
      "13..15",
      "15..35",
    ]);
    expect(["s1", "s2"].map(at)).toEqual(["10..12", "12..15"]);
    expect((main().clips["s1"]!.source as { words: unknown }).words).toEqual([
      { text: "一", time: "0" },
      { text: "二", time: "1" },
    ]);
    // What runs under it is not cut: it ends with the timeline.
    expect([at("bg"), at("music")]).toEqual(["0..35", "0..35"]);
    expect(sections(project)).toEqual(["one=15", "two=20"]);
    expect(markers(project)).toEqual(["m1=12.5", "m2=25"]);
    // The cut between two pictures is a cut still, with its transition.
    expect(main().joins?.["j"]).toMatchObject({ from: "p1", to: "p2" });
    expect(main().clips["voice"]!.properties?.["audio.volume"]).toMatchObject({
      keys: [{ time: "1" }, { time: "2" }],
    });
    expect((result["moved"] as string[]).toSorted()).toEqual(["chapter", "p2", "p3", "s2"]);
    expect((result["resized"] as string[]).toSorted()).toEqual(
      ["bg", "music", "p1", "p2", "p3", "s1", "s2"].toSorted(),
    );
    store.undo();
    expect(store.getState()).toEqual(before);
  });

  it("leaves a last section without a duration to end where the last clip does", () => {
    const project = typical({ follows: true });
    value(project.run("clip.setSpeed", { clips: ["voice"], speed: 2, ripple: true }));
    expect(sections(project)).toEqual(["one=15", "two=undefined"]);
    expect(project.at("chapter")).toBe("15..35");
    expect([project.at("bg"), project.at("music")]).toEqual(["0..35", "0..35"]);
  });

  it("says what has too little media to go on as long, when it gets slower", () => {
    const project = typical();
    const result = value(
      project.run("clip.setSpeed", { clips: ["voice"], speed: 0.5, ripple: true }),
    );
    expect(project.at("voice")).toBe("10..30");
    expect(["p1", "p2", "p3", "chapter"].map(project.at)).toEqual([
      "10..16",
      // Its file has only 3 seconds from there on.
      "16..19",
      "22..30",
      "30..50",
    ]);
    expect([project.at("bg"), project.at("music")]).toEqual(["0..50", "0..40"]);
    expect(result["short"]).toEqual(
      expect.arrayContaining([
        { id: "p2", by: "3" },
        { id: "music", by: "10" },
      ]),
    );
  });

  it("fills the timeline with a sound that starts over, however long that gets", () => {
    const project = typical();
    value(project.run("clip.update", { clip: "music", changes: { loop: true } }));
    const slower = value(
      project.run("clip.setSpeed", { clips: ["voice"], speed: 0.5, ripple: true }),
    );
    expect(project.at("music")).toBe("0..50");
    expect(slower["short"]).toEqual([{ id: "p2", by: "3" }]);
    expect(slower["resized"]).toContain("music");
    value(project.run("clip.setSpeed", { clips: ["voice"], speed: 2, ripple: true }));
    expect(project.at("music")).toBe("0..35");
    value(project.run("clip.setSpeed", { clips: ["voice"], speed: 1, ripple: true }));
    expect(project.at("music")).toBe("0..40");
    // One that ended before the timeline did stays as long as it was.
    value(project.run("clip.trim", { clip: "music", end: "35" }));
    value(project.run("clip.setSpeed", { clips: ["voice"], speed: 0.5, ripple: true }));
    expect(project.at("music")).toBe("0..35");
  });

  it("leaves sounds past the end of the timeline as long as they are", () => {
    const { run, at } = open(
      [
        {
          id: "A1",
          kind: "audio",
          clips: [
            {
              id: "voice",
              start: "0",
              duration: "2",
              source: { kind: "audio", media: media("voice") },
            },
            {
              id: "next",
              start: "2",
              duration: "1",
              source: { kind: "audio", media: media("voice") },
            },
          ],
        },
        {
          id: "A2",
          kind: "audio",
          clips: [
            {
              id: "over",
              start: "1",
              duration: "4",
              source: { kind: "audio", media: media("music") },
            },
          ],
        },
      ],
      [{ id: "all", duration: "2" }],
      {},
    );
    value(run("clip.setSpeed", { clips: ["voice"], speed: 2, ripple: true }));
    expect([at("voice"), at("next"), at("over")]).toEqual(["0..1", "1..2", "0.5..4.5"]);
  });

  it("changes nothing else without ripple, and says what is in the way", () => {
    const { run, at, store } = typical();
    const before = store.getState();
    expect(failure(run("clip.setSpeed", { clips: ["p2"], speed: 0.5 }))).toMatchObject({
      code: "overlap",
    });
    expect(store.getState()).toBe(before);
    value(run("clip.setSpeed", { clips: ["voice"], speed: 2 }));
    expect(["voice", "s1", "chapter", "bg"].map(at)).toEqual([
      "10..15",
      "10..14",
      "20..40",
      "0..40",
    ]);
  });

  it("changes several clips at once, each group of those that are together once", () => {
    const project = typical();
    value(project.run("clip.setSpeed", { clips: ["voice", "chapter"], speed: 2, ripple: true }));
    expect(["voice", "p3", "chapter", "bg", "music"].map(project.at)).toEqual([
      "10..15",
      "13..15",
      "15..25",
      "0..25",
      "0..25",
    ]);
    expect(sections(project)).toEqual(["one=15", "two=10"]);
  });

  it("goes by the longer one of a picture and its sound, and neither runs into anything", () => {
    const pair = (duration: string, kind: string, id: string) => ({
      id,
      start: "0",
      duration,
      source: { kind, media: media("long") },
      link: "l",
    });
    const project = open(
      [
        {
          id: "V",
          kind: "video",
          clips: [
            pair("10", "video", "v"),
            { id: "next", start: "10", duration: "4", source: color },
          ],
        },
        {
          id: "A",
          kind: "audio",
          clips: [
            pair("12", "audio", "a"),
            {
              id: "after",
              start: "12",
              duration: "3",
              source: { kind: "audio", media: media("voice") },
            },
          ],
        },
      ],
      [{ id: "s", duration: "20" }],
      {},
    );
    value(project.run("clip.setSpeed", { clips: ["v", "a"], speed: 2, ripple: true }));
    expect(["v", "next", "a", "after"].map(project.at)).toEqual(["0..5", "5..8", "0..6", "6..9"]);
  });

  it("leaves locked tracks as they are, and with them sections and markers", () => {
    const project = typical({ locked: true });
    value(project.run("clip.setSpeed", { clips: ["voice"], speed: 2, ripple: true }));
    expect(["p1", "p2", "p3", "chapter"].map(project.at)).toEqual([
      "10..13",
      "13..16",
      "16..20",
      "20..40",
    ]);
    expect(project.at("s2")).toBe("12..15");
    expect(sections(project)).toEqual(["one=20", "two=20"]);
    expect(markers(project)).toEqual(["m1=15", "m2=30"]);
  });

  it("only takes along the tracks it is told to", () => {
    const project = typical();
    value(
      project.run("clip.setSpeed", {
        clips: ["voice"],
        speed: 2,
        ripple: true,
        rippleTracks: ["C1"],
      }),
    );
    expect(["s1", "s2", "p2", "music"].map(project.at)).toEqual([
      "10..12",
      "12..15",
      "13..16",
      "0..40",
    ]);
  });

  it("stops before a clip would be gone, and writes nothing", () => {
    const { run, store } = typical();
    value(run("clip.trim", { clip: "s1", end: "10.1" }));
    const before = store.getState();
    const error = failure(run("clip.setSpeed", { clips: ["voice"], speed: 20, ripple: true }));
    expect(error).toMatchObject({
      code: "would-vanish",
      params: { clips: [expect.objectContaining({ id: "s1" })] },
    });
    expect(store.getState()).toBe(before);
  });

  it("takes how long it should be instead, for clips that are as long as each other", () => {
    const { run, at, main } = typical();
    const result = value(run("clip.setSpeed", { clips: ["voice"], duration: "8", ripple: true }));
    expect(result["clips"]).toEqual([{ id: "voice", start: "10", end: "18", speed: 1.25 }]);
    expect(main().clips["voice"]!.time).toEqual({ speed: 1.25 });
    expect(at("chapter")).toBe("18..38");
    expect(
      failure(run("clip.setSpeed", { clips: ["voice", "chapter"], duration: "3" })),
    ).toMatchObject({ params: { rule: "speed-lengths" } });
  });

  it("refuses what it cannot do", () => {
    const { run } = typical();
    const rule = (params: object) =>
      failure(run("clip.setSpeed", { clips: ["voice"], ...params }))?.params;
    expect(rule({})).toMatchObject({ rule: "speed-or-duration" });
    expect(rule({ speed: 1, duration: "3" })).toMatchObject({ rule: "speed-or-duration" });
    expect(rule({ speed: 0.05 })).toMatchObject({ rule: "speed-range" });
    expect(rule({ speed: 101 })).toMatchObject({ rule: "speed-range" });
    expect(rule({ duration: "200" })).toMatchObject({ rule: "speed-range" });
    expect(rule({ clips: ["bg"], speed: 2 })).toMatchObject({ rule: "speed-kind", kind: "color" });
    expect(failure(run("clip.setSpeed", { clips: ["none"], speed: 2 }))?.code).toBe("not-found");
    expect(
      failure(
        run("property.edit", {
          edits: [{ owner: { clip: "voice" }, path: "time.speed", op: "set", value: 2 }],
        }),
      ),
    ).toBeDefined();
  });
});

describe("a clip that plays backwards", () => {
  const scene = (keys: object[], more: object = {}) =>
    open(
      [
        {
          id: "V",
          kind: "video",
          clips: [
            {
              id: "c",
              start: "1",
              duration: "4",
              offset: "1",
              source: { kind: "video", media: media("long") },
              properties: { "param.x": { keys }, opacity: { keys } },
              ...more,
            },
          ],
        },
      ],
      [{ id: "s", duration: "60" }],
      {},
    );
  const keysOf = (project: ReturnType<typeof open>, path: string) =>
    (project.main().clips["c"]!.properties![path] as { keys: object[] }).keys;

  it("shows the same from its end on, with what is inside of it turned around", () => {
    const keys = [
      { time: "1", value: 0, interp: "bezier", out: [0.3, 0] },
      { time: "2", value: 1, in: [0.6, 1] },
    ];
    const project = scene(keys);
    const before = project.store.getState();
    const result = value(project.run("clip.setSpeed", { clips: ["c"], reverse: true }));
    expect(result["clips"]).toEqual([{ id: "c", start: "1", end: "5", speed: 1 }]);
    expect(result["map"]).toEqual([
      ["5", "1"],
      ["1", "5"],
    ]);
    expect(result).not.toHaveProperty("approximated");
    const clip = project.main().clips["c"]!;
    expect(clip).toMatchObject({ start: "1", duration: "4", offset: "1" });
    expect(clip.time).toEqual({ speed: 1, reverse: true, zero: "6" });
    // The scene is at its second 2 when the clock reads 4, and at 1 when it reads 5.
    expect(keysOf(project, "param.x")).toEqual([
      { time: "4", value: 1, interp: "bezier", out: [0.4, 0] },
      { time: "5", value: 0, in: [0.7, 1] },
    ]);
    // Fading in at the start of the clip is still that.
    expect(keysOf(project, "opacity")).toEqual(keys);
    value(project.run("clip.setSpeed", { clips: ["c"], reverse: false }));
    expect(project.store.getState()).toEqual(before);
  });

  it("goes faster around its start, which stays, and keeps its speed when only turned", () => {
    const project = scene([
      { time: "1", value: 0 },
      { time: "3", value: 1 },
    ]);
    value(project.run("clip.setSpeed", { clips: ["c"], speed: 2, reverse: true }));
    const clip = project.main().clips["c"]!;
    expect(clip).toMatchObject({ duration: "2", offset: "0.5" });
    expect(keysOf(project, "opacity")).toMatchObject([{ time: "0.5" }, { time: "1.5" }]);
    expect(keysOf(project, "param.x")).toMatchObject([
      { time: "1.5", value: 1 },
      { time: "2.5", value: 0 },
    ]);
    value(project.run("clip.setSpeed", { clips: ["c"], reverse: false }));
    expect(project.main().clips["c"]!.time).toEqual({ speed: 2 });
  });

  it("says what has no way back: springs start again, and holds hold on", () => {
    const spring = { mass: 1, stiffness: 100, damping: 10 };
    const project = scene([
      { time: "1", value: 0, interp: "spring", spring },
      { time: "2", value: 1 },
    ]);
    const result = value(project.run("clip.setSpeed", { clips: ["c"], reverse: true }));
    expect(result["approximated"]).toEqual([{ clip: "c", path: "param.x" }]);
    const again = value(project.run("clip.setSpeed", { clips: ["c"], speed: 2, reverse: true }));
    expect(again).not.toHaveProperty("approximated");
  });

  it("needs a speed where it has none of its own", () => {
    const project = scene([{ time: "1", value: 0 }], { time: { speed: 0, zero: "2" } });
    const turn = project.run("clip.setSpeed", { clips: ["c"], reverse: true });
    expect(failure(turn)?.params).toMatchObject({ rule: "speed-or-duration" });
    value(project.run("clip.setSpeed", { clips: ["c"], speed: 1, reverse: true }));
    // It starts at what it stood on.
    expect(project.main().clips["c"]!.time).toEqual({ speed: 1, reverse: true, zero: "3" });
  });
});

describe("a clip that changes its speed back and forth", () => {
  /** 100 frames, of which no speed but its own makes whole ones. */
  const single = () => {
    const volume: PropertyValue = {
      keys: [
        { time: "7/30", value: 0, interp: "bezier", out: [0.3, 0] },
        { time: "2", value: 0.6, in: [0.7, 1] },
      ],
      modifiers: [{ type: "noise", amount: 1, frequency: 3, seed: 5 }],
    };
    const clip = {
      id: "c",
      start: "1",
      duration: "10/3",
      offset: "7/30",
      source: { kind: "video", media: media("long") },
      properties: { opacity: volume, "transform.x": 4 },
      effects: [{ id: "blur", type: "blur", start: "1/3", end: "2" }],
      // Short enough for the clip at any of the speeds here: one that is not gets shorter for good.
      enter: { type: "fade", duration: "0.1" },
    };
    return open([{ id: "V", kind: "video", clips: [clip] }], [{ id: "s", duration: "60" }], {
      version: {
        c: { offset: { value: "0.5", base: "7/30" }, duration: { value: "2" } },
      },
    });
  };
  const saved = ({ main }: ReturnType<typeof open>): unknown => {
    const { time: _time, ...rest } = main().clips["c"]!;
    return rest;
  };

  it("ends up as it was, whatever the speeds in between", () => {
    const project = single();
    const before = saved(project);
    const overrides = project.main().overrides;
    for (const speed of [1.5, 0.7, 3.333333, 0.1, 17, 2]) {
      const both = { clips: ["c"], speed };
      value(project.run("clip.setSpeed", { ...both, reverse: true }));
      value(project.run("clip.setSpeed", { ...both, reverse: false }));
      value(project.run("clip.setSpeed", both));
      const clip = project.main().clips["c"]!;
      expect((clip.time as { speed: number }).speed).toBe(speed);
      // It shows from the same moment of its media on.
      const offset = parseTime(clip.offset ?? "0");
      expect(mediaAt(timeMapOf(clip), Number(offset.n) / Number(offset.d))).toBeCloseTo(7 / 30, 9);
    }
    value(project.run("clip.setSpeed", { clips: ["c"], speed: 1 }));
    expect(saved(project)).toEqual(before);
    expect(project.main().clips["c"]!.time).toBeUndefined();
    expect(project.main().overrides).toEqual(overrides);
  });

  it("goes by its new end once somebody trimmed it", () => {
    const project = single();
    value(project.run("clip.setSpeed", { clips: ["c"], speed: 1.5 }));
    expect(project.main().clips["c"]!.duration).toBe("67/30");
    expect(project.main().clips["c"]!.time).toHaveProperty("until");
    value(project.run("clip.trim", { clip: "c", end: "2" }));
    expect(project.main().clips["c"]!.time).not.toHaveProperty("until");
    value(project.run("clip.setSpeed", { clips: ["c"], speed: 1 }));
    expect(project.main().clips["c"]!.duration).toBe("1.5");
  });

  it("goes by its new end once somebody slipped it, however little", () => {
    const back = (more: () => { type: string; params: object }[]) => {
      const project = single();
      value(project.run("clip.setSpeed", { clips: ["c"], speed: 7 }));
      expect(project.main().clips["c"]!.time).toHaveProperty("until");
      for (const { type, params } of more()) {
        value(project.run(type, params as Record<string, unknown>));
      }
      expect(project.main().clips["c"]!.time).not.toHaveProperty("until");
      const { duration } = project.main().clips["c"]!;
      value(project.run("clip.setSpeed", { clips: ["c"], speed: 1 }));
      return [duration, project.main().clips["c"]!.duration];
    };
    // 14 frames at 7 times the speed are 98 frames of it, whichever ones.
    const all = ["7/15", "49/15"];
    const slip = (by: string) => ({ type: "clip.slip", params: { clips: ["c"], by } });
    expect(back(() => [slip("1/30")])).toEqual(all);
    expect(back(() => [slip("-1/30")])).toEqual(all);
    expect(
      back(() => [{ type: "clip.update", params: { clip: "c", changes: { offset: "1/15" } } }]),
    ).toEqual(all);
  });

  it("forgets its old end also when its clock moves forward for a slip", () => {
    const clip = {
      id: "c",
      start: "1",
      duration: "3",
      loop: true,
      time: { speed: 7, until: "21" },
      source: { kind: "video", media: media("broll") },
    };
    const project = open(
      [{ id: "V", kind: "video", clips: [clip] }],
      [{ id: "s", duration: "60" }],
      {},
    );
    value(project.run("clip.slip", { clips: ["c"], by: "-1/30" }));
    expect(project.main().clips["c"]!.time).toEqual({ speed: 7, zero: "-7/30" });
    expect(project.main().clips["c"]!.offset ?? "0").toBe("0");
  });

  it("keeps the pace of the animation when asked, but not inside of what it shows", () => {
    const project = single();
    value(
      project.run("clip.setProperty", {
        clip: "c",
        path: "object.arm.x",
        value: {
          keys: [
            { time: "7/30", value: 0 },
            { time: "67/30", value: 1 },
          ],
        },
      }),
    );
    value(project.run("clip.setSpeed", { clips: ["c"], speed: 2, keys: "keep" }));
    const { offset, properties } = project.main().clips["c"]!;
    expect(offset).toBe("7/60");
    expect(properties?.["opacity"]).toMatchObject({
      // From its first frame on, as long after each other as they were.
      keys: [{ time: "7/60" }, { time: "113/60" }],
      modifiers: [{ frequency: 3 }],
    });
    expect(properties?.["object.arm.x"]).toMatchObject({
      keys: [{ time: "7/60" }, { time: "67/60" }],
    });
  });

  it("keeps that pace in a version from where the clip starts there", () => {
    const keys = (...times: string[]) => ({
      keys: times.map((time, index) => ({ time, value: index })),
    });
    const project = open(
      [
        {
          id: "V",
          kind: "video",
          clips: [
            {
              id: "c",
              start: "0",
              duration: "10",
              offset: "1",
              source: { kind: "video", media: media("long") },
              properties: { opacity: keys("1", "3") },
            },
          ],
        },
      ],
      [{ id: "s", duration: "60" }],
      {
        version: {
          c: {
            offset: { value: "3", base: "1" },
            properties: {
              opacity: { value: keys("3", "5"), base: keys("1", "3") },
              "param.x": { value: keys("4", "6") },
            },
          },
        },
      },
    );
    value(project.run("clip.setSpeed", { clips: ["c"], speed: 2, keys: "keep" }));
    expect(project.main().clips["c"]!.properties?.["opacity"]).toEqual(keys("0.5", "2.5"));
    const [override] = Object.values(project.main().overrides ?? {});
    expect(override?.clips?.["c"]).toEqual({
      offset: { value: "1.5", base: "0.5" },
      properties: {
        opacity: { value: keys("1.5", "3.5"), base: keys("0.5", "2.5") },
        "param.x": { value: keys("2", "3") },
      },
    });
  });

  it("goes along with the versions of a language or a format", () => {
    const project = single();
    value(project.run("clip.setSpeed", { clips: ["c"], speed: 2 }));
    const [override] = Object.values(project.main().overrides ?? {});
    expect(override?.clips?.["c"]).toMatchObject({
      offset: { value: "0.25", base: "7/60" },
      duration: { value: "1" },
    });
  });
});

describe("a clip with a speed", () => {
  const fast = (more: object = {}) =>
    open(
      [
        {
          id: "V",
          kind: "video",
          clips: [
            {
              id: "c",
              start: "5",
              duration: "3",
              source: { kind: "video", media: media("broll") },
              ...more,
            },
          ],
        },
      ],
      [{ id: "s", duration: "20" }],
      {},
    );
  const shows = (clip: ClipState, moment: number) => {
    const offset = parseTime(clip.offset ?? "0");
    const start = parseTime(clip.start);
    const clock = moment - Number(start.n) / Number(start.d) + Number(offset.n) / Number(offset.d);
    return mediaAt(timeMapOf(clip), clock);
  };

  it("cannot be trimmed or slipped past its media, at its own speed", () => {
    const { run, at } = fast({ time: { speed: 2 } });
    expect(failure(run("clip.trim", { clip: "c", end: "8.5" }))?.code).toBe("source-end");
    expect(failure(run("clip.trim", { clip: "c", start: "4.5" }))?.code).toBe("source-start");
    expect(failure(run("clip.slip", { clips: ["c"], by: "0.1" }))?.code).toBe("source-end");
    value(run("clip.trim", { clip: "c", end: "7" }));
    value(run("clip.slip", { clips: ["c"], by: "1" }));
    expect(failure(run("clip.slip", { clips: ["c"], by: "0.1" }))?.code).toBe("source-end");
    expect(at("c")).toBe("5..7");
  });

  it("shows the same in both halves when it is cut", () => {
    const { run, main } = fast({ time: { speed: 1.5 }, offset: "0.4" });
    const before = main().clips["c"]!;
    value(run("clip.split", { clip: "c", at: "6.2" }));
    const halves = Object.values(main().clips);
    expect(halves).toHaveLength(2);
    for (const half of halves) {
      const start = Number(half.start);
      expect(shows(half, start + 0.3)).toBeCloseTo(shows(before, start + 0.3), 9);
      expect(half.time).toMatchObject({ speed: 1.5 });
    }
  });

  it("is copied with its speed, which is checked like the rest", () => {
    const { run, main } = fast({ time: { speed: 2 } });
    const added = (more: object) =>
      run("clip.add", {
        track: "V",
        start: "10",
        duration: "3",
        source: { kind: "video", media: media("broll") },
        ...more,
      });
    expect(failure(added({ time: { speed: 3 } }))?.code).toBe("source-end");
    expect(failure(added({ time: { speed: 2 }, source: color }))?.code).toBe("invalid-value");
    const { id } = value(added({ time: { speed: 2 } })) as { id: string };
    expect(main().clips[id]!.time).toEqual({ speed: 2 });
  });
});
