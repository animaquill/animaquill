import { describe, expect, it } from "vitest";
import { ProjectStore, type ProjectState } from "../../packages/core/src/index.ts";
import { createProject } from "../../packages/schema/src/index.ts";
import type { Picture } from "./pictures.ts";
import { TASKS, formatOf, type Moment, type Outcome, type Task } from "./tasks.ts";
import { boxAt, plain } from "./test-pictures.ts";

/** Work that only looks done in the project does not pass, and work that is done does. */

interface Clip {
  readonly start: number;
  readonly duration: number;
  readonly source: unknown;
  readonly enter?: unknown;
}
const color = { kind: "color", color: "#000000" };
const scene = (id: string) => ({ kind: "scene", scene: id });

/** A project of this length with these clips and files on one timeline. */
function project(
  length: number,
  clips: Readonly<Record<string, Clip>>,
  more: {
    readonly files?: Readonly<Record<string, string>>;
    readonly joins?: number;
    readonly formats?: ProjectState["manifest"]["formats"];
  } = {},
): ProjectState {
  const state = ProjectStore.create(createProject({ name: "评测" })).getState();
  const [id, timeline] = Object.entries(state.timelines)[0] ?? [];
  if (id === undefined || !timeline) throw new Error("no timeline");
  const [section] = Object.keys(timeline.sections);
  return {
    ...state,
    files: { ...state.files, ...more.files },
    manifest: { ...state.manifest, ...(more.formats && { formats: more.formats }) },
    scenes: Object.fromEntries(
      Object.keys(more.files ?? {}).map((path) => [path.split("/")[1], {}]),
    ),
    timelines: {
      [id]: {
        ...timeline,
        sections: {
          [section as string]: {
            ...timeline.sections[section as string],
            duration: String(length),
          },
        },
        clips: Object.fromEntries(
          Object.entries(clips).map(([clip, { start, duration, ...rest }]) => [
            clip,
            { id: clip, start: String(start), duration: String(duration), ...rest },
          ]),
        ),
        joins: Object.fromEntries(Array.from({ length: more.joins ?? 0 }, (_, n) => [`j${n}`, {}])),
      },
    },
  } as unknown as ProjectState;
}

const seenAs = (
  length: number,
  count: number,
  at: (t: number) => { readonly words?: readonly string[]; readonly picture?: Picture },
): readonly Moment[] =>
  Array.from({ length: count }, (_, n) => {
    const t = (n * length) / count;
    return { at: t, words: [], past: [], picture: plain(), ...at(t) };
  });

const task = (id: string) => TASKS.find((each) => each.id === id) as Task;
/** The names of the checks that did not hold. */
const wrong = (id: string, outcome: Outcome) =>
  task(id)
    .checks(outcome)
    .filter(({ ok }) => !ok)
    .map(({ name }) => name);
const empty = project(10, {});

const FILM = {
  clip_intro: { start: 0, duration: 3.5, source: scene("intro") },
  clip_scatter: { start: 3.5, duration: 7.5, source: scene("scatter") },
  clip_ending: { start: 11, duration: 4, source: scene("ending") },
};
const CODE = {
  "scenes/intro/index.html": "<h1>天为什么是蓝的</h1><style>h1{left:160px}</style>",
  "scenes/scatter/index.html": "<h2>散射</h2>",
  "scenes/ending/index.html": "<h2>所以是蓝的</h2>",
};
const film = project(15, FILM, { files: CODE });

describe("the task of a short film", () => {
  const one = project(15, { a: { start: 0, duration: 15, source: scene("a") } });

  it("is not done by a scene with nothing in it", () => {
    expect(wrong("sky", { before: empty, after: one, seen: seenAs(15, 24, () => ({})) })).toEqual([
      "第一帧就有画面，中间不空",
      "开头有标题",
      "讲的是天为什么蓝",
      "有动画，不是一张张静止的画",
    ]);
  });

  it("is not done by words that only stand there", () => {
    const seen = seenAs(15, 24, () => ({ words: ["天为什么是蓝的"], picture: boxAt(40) }));
    expect(wrong("sky", { before: empty, after: one, seen })).toEqual([
      "有动画，不是一张张静止的画",
    ]);
  });

  it("is not done by still pictures one after another", () => {
    const seen = seenAs(15, 24, (t) => ({
      words: ["天为什么是蓝的"],
      picture: boxAt(t < 3.5 ? 10 : t < 11 ? 50 : 90),
    }));
    expect(wrong("sky", { before: empty, after: film, seen })).toEqual([
      "有动画，不是一张张静止的画",
    ]);
  });

  it("is done by a title and a picture that moves", () => {
    const seen = seenAs(15, 24, (t) => ({ words: ["天为什么是蓝的"], picture: boxAt(t * 8) }));
    expect(wrong("sky", { before: empty, after: film, seen })).toEqual([]);
  });
});

describe("the task of a box along a path", () => {
  const after = project(5, { a: { start: 0, duration: 5, source: color } });
  const run = (t: number) => 10 + 120 * (1 - (1 - Math.min(1, t / 3)) ** 3);
  const swing = (t: number) => (t < 3 ? 0 : 5 * Math.sin((t - 3) * 8) * Math.exp(-(t - 3) * 2));

  it("is not done by a block of color", () => {
    expect(wrong("path", { before: empty, after, seen: seenAs(5, 48, () => ({})) })).toEqual([
      "第一帧就有画面，中间不空",
      "有东西从左边跑到右边",
      "停的时候弹了",
    ]);
  });

  it("is done by a box that runs and bounces, not by one that only stops", () => {
    const seen = (at: (t: number) => number) => seenAs(5, 48, (t) => ({ picture: boxAt(at(t)) }));
    expect(wrong("path", { before: empty, after, seen: seen(run) })).toEqual(["停的时候弹了"]);
    expect(wrong("path", { before: empty, after, seen: seen((t) => run(t) + swing(t)) })).toEqual(
      [],
    );
  });
});

describe("the task of three parts with words", () => {
  const part = (n: number) => ({
    start: n * 0.6,
    duration: 0.6,
    source: { kind: "video", media: { asset: "a" } },
  });
  const parts = { p0: part(0), p1: part(1), p2: part(2) };
  const bars = Object.fromEntries(
    [0, 1, 2].map((n) => [`b${n}`, { start: n * 0.6, duration: 0.1, source: color }]),
  );
  const after = project(1.8, { ...parts, ...bars }, { joins: 2 });

  it("is not done by blocks of color without words, nor by the same words three times", () => {
    const seen = seenAs(1.8, 24, () => ({ picture: boxAt(40) }));
    expect(wrong("cut", { before: empty, after, seen })).toEqual(["每段都有自己的字幕"]);
    const same = seenAs(1.8, 24, () => ({ picture: boxAt(40), words: ["字幕"] }));
    expect(wrong("cut", { before: empty, after, seen: same })).toEqual(["每段都有自己的字幕"]);
  });

  it("is done by words of its own on each", () => {
    const seen = seenAs(1.8, 24, (t) => ({
      picture: boxAt(40),
      words: [["开场", "过程", "收尾"][Math.floor(t / 0.6 + 1e-9)] ?? ""],
    }));
    expect(wrong("cut", { before: empty, after, seen })).toEqual([]);
  });

  it("is done by texts of the timeline, and by short clips that fade in over the cuts", () => {
    const over = (cut: number) => ({
      ...part(0),
      start: cut - 0.1,
      duration: 0.1,
      enter: { type: "fade", duration: "0.1" },
    });
    const texts = Object.fromEntries(
      ["开场", "过程", "收尾"].map((text, n) => [
        `t${n}`,
        { start: n * 0.6, duration: 0.5, source: { kind: "text", text } },
      ]),
    );
    const byHand = project(1.8, { ...parts, ...texts, o1: over(0.6), o2: over(1.2) });
    const seen = seenAs(1.8, 24, () => ({ picture: boxAt(40) }));
    expect(wrong("cut", { before: empty, after: byHand, seen })).toEqual([]);
    const hard = project(1.8, { ...parts, ...texts });
    expect(wrong("cut", { before: empty, after: hard, seen })).toEqual(["两处转场"]);
  });
});

describe("the task of music and sounds", () => {
  const sound = (start: number, duration: number) => ({
    start,
    duration,
    source: { kind: "sound", sound: "s" },
  });
  const after = project(15, { ...FILM, music: sound(0, 15), ding: sound(1, 0.5) }, { files: CODE });

  it("is not done by clips nobody hears", () => {
    expect(wrong("sound", { before: film, after, heard: { audible: [], silence: 15 } })).toEqual([
      "听得到背景音乐",
      "听得到音效",
      "没有大段静音",
    ]);
    const click = project(15, { ...FILM, music: sound(0, 15), ding: sound(1, 0.01) });
    const heard = { audible: ["music", "ding"], silence: 0 };
    expect(wrong("sound", { before: film, after: click, heard })).toEqual(["听得到音效"]);
  });

  it("is done by music and a sound that are heard", () => {
    const heard = { audible: ["music", "ding"], silence: 1 };
    expect(wrong("sound", { before: film, after, heard })).toEqual([]);
  });
});

describe("the tasks that change a film", () => {
  const seen = (more: Partial<Moment> = {}) =>
    seenAs(15, 24, () => ({ words: ["天为什么是蓝的"], picture: boxAt(40), ...more }));

  it("is not told from a title that looks the same", () => {
    const after = project(
      13,
      {
        ...FILM,
        clip_scatter: { ...FILM.clip_scatter, duration: 5.5 },
        clip_ending: { ...FILM.clip_ending, start: 9 },
      },
      {
        files: { ...CODE, "scenes/intro/index.html": `${CODE["scenes/intro/index.html"]}<!-- -->` },
      },
    );
    const at = (picture: Picture): Moment => ({
      at: 3,
      words: ["天为什么是蓝的"],
      past: [],
      picture,
    });
    const outcome = { before: film, after, seen: seen() };
    expect(
      wrong("faster", { ...outcome, title: { before: at(boxAt(40)), after: at(boxAt(40)) } }),
    ).toEqual(["片头的标题看着不一样了，字还在"]);
    expect(
      wrong("faster", { ...outcome, title: { before: at(boxAt(40)), after: at(boxAt(80)) } }),
    ).toEqual([]);
  });

  const tall = [
    ...film.manifest.formats,
    { id: "tall", name: "竖屏", width: 1080, height: 1920, fps: "30" },
  ] as ProjectState["manifest"]["formats"];

  it("is upright only with scenes that changed, and with words that stay on the picture", () => {
    const commented = project(15, FILM, {
      files: {
        ...CODE,
        "scenes/intro/index.html": `${CODE["scenes/intro/index.html"]} <!-- 竖 -->`,
      },
      formats: tall,
    });
    // The look is at the upright picture, also where it is not the first.
    expect(formatOf(task("portrait"), commented)).toBe("tall");
    expect(formatOf(task("sky"), commented)).toBe(film.manifest.formats[0]?.id);
    expect(wrong("portrait", { before: film, after: commented, seen: seen() })).toEqual([
      "场景重新排过",
    ]);
    const moved = project(15, FILM, {
      files: {
        ...CODE,
        "scenes/intro/index.html": "<h1>天为什么是蓝的</h1><style>h1{top:9px}</style>",
      },
      formats: tall,
    });
    expect(wrong("portrait", { before: film, after: moved, seen: seen() })).toEqual([]);
    const cut = seen({ past: ["天为什么是蓝的"] });
    expect(wrong("portrait", { before: film, after: moved, seen: cut })).toEqual([
      "字都在，没有出画面的",
    ]);
  });
});

it("says of each check of what is seen or heard that nothing measured it", () => {
  for (const { id, checks } of TASKS) {
    const unmeasured = checks({ before: film, after: film }).filter((each) => each.unmeasured);
    expect(unmeasured.length, id).toBeGreaterThan(0);
  }
});
