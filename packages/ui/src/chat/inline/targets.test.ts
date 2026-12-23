import type { ProjectState } from "@animaquill/core";
import { parseAddress } from "@animaquill/tools";
import type { TFunction } from "i18next";
import { describe, expect, it } from "vitest";
import type { ListedProblem } from "../../problems/list.ts";
import { buildModel } from "../../timeline/model.ts";
import { linkOf } from "../refs.ts";
import {
  firstSentence,
  fixMessage,
  messageOf,
  targetOf,
  type AskContext,
  type AskSubject,
} from "./targets.ts";

/** Says the key and what goes in it. */
const t = ((key: string, options: Record<string, unknown> = {}) => {
  const said = Object.entries(options).flatMap(([name, value]) =>
    name === "interpolation" ? [] : [String(value)],
  );
  return [key.slice(key.lastIndexOf(".") + 1), ...said].join(" ");
}) as unknown as TFunction;

const clip = (id: string, start: string) => ({
  id,
  track: "v1",
  start,
  duration: "2",
  name: `片段${id}`,
  source: { kind: "color", color: "#000000" },
  properties: {},
});

const clips = Object.fromEntries(
  [..."abcdefghijkl"].map((id, at) => [id, clip(id, String(at * 2))]),
);
const timeline = {
  name: "主线",
  tracks: { v1: { id: "v1", kind: "video", name: "画面", order: 0 } },
  clips,
  markers: { m: { id: "m", time: "3", name: "高潮" } },
  sections: { s: { id: "s", name: "开头", duration: "20", order: 0 } },
  overrides: {},
};
const state = {
  timelines: { main: timeline },
  assets: { pic: { name: "海边.jpg" } },
  scenes: { title: { name: "片头" } },
  files: { "scenes/a/main.js": "" },
  sounds: {},
} as unknown as ProjectState;
const context: AskContext = { t, state, model: buildModel("main", timeline as never, "30") };

const hrefs = (subject: AskSubject) =>
  targetOf(context, subject)?.about.map(({ ref }) => ref?.href);

describe("what a question is about", () => {
  it("is each clip by its time, and the rest of many as one block", () => {
    expect(hrefs({ kind: "clips", ids: ["b", "a"] })).toEqual([
      "aq://object/a?timeline=main",
      "aq://object/b?timeline=main",
    ]);
    const many = hrefs({ kind: "clips", ids: Object.keys(clips) }) ?? [];
    expect(many.length).toBeLessThan(12);
    const rest = parseAddress(many.at(-1) ?? "");
    expect(rest?.kind).toBe("objects");
  });

  it("is a place with its track, and a range with both its ends", () => {
    expect(hrefs({ kind: "place", seconds: 1.5, track: "v1" })).toEqual([
      "aq://object/v1?timeline=main",
      "aq://time?timeline=main&t=1.5",
    ]);
    expect(hrefs({ kind: "range", from: 1, to: 4 })).toEqual(["aq://time?timeline=main&t=1&to=4"]);
  });

  it("is a property of a clip, lines of a file, and what the project has", () => {
    expect(hrefs({ kind: "property", clip: "a", path: "transform.x", name: "位置 X" })).toEqual([
      "aq://object/a?timeline=main&property=transform.x",
    ]);
    expect(hrefs({ kind: "file", path: "scenes/a/main.js", from: 3, to: 5 })).toEqual([
      "aq://file/scenes/a/main.js#L3-5",
    ]);
    expect(hrefs({ kind: "asset", id: "pic" })).toEqual(["aq://object/pic"]);
  });

  it("is nothing where it is not in the project", () => {
    expect(targetOf(context, { kind: "clips", ids: ["gone"] })).toBeUndefined();
    expect(targetOf(context, { kind: "marker", id: "gone" })).toBeUndefined();
    expect(targetOf(context, { kind: "track", id: "gone" })).toBeUndefined();
    expect(targetOf(context, { kind: "scene", id: "gone" })).toBeUndefined();
  });

  it("keeps one draft for a track wherever people click it, and one for each clip", () => {
    const keyOf = (subject: AskSubject) => targetOf(context, subject)?.key;
    expect(keyOf({ kind: "place", seconds: 1, track: "v1" })).toBe(
      keyOf({ kind: "place", seconds: 9, track: "v1" }),
    );
    expect(keyOf({ kind: "clips", ids: ["a"] })).not.toBe(keyOf({ kind: "clips", ids: ["b"] }));
  });
});

describe("the message", () => {
  const about = targetOf(context, { kind: "marker", id: "m" })?.about ?? [];

  it("has the blocks in front of the words, and either alone", () => {
    const link = about[0]?.ref ? linkOf(about[0].ref) : "";
    expect(link).toContain("aq://object/m?timeline=main");
    expect(messageOf(about, " 晚一点 ")).toBe(`${link} 晚一点`);
    expect(messageOf(about, "")).toBe(link);
    expect(messageOf([], "晚一点")).toBe("晚一点");
  });

  it("says of a problem its code, its file and line, and its words", () => {
    const problem = (id: string, line: number, file = "scenes/a/main.js") =>
      ({
        id,
        severity: "error",
        text: "少了括号",
        file,
        line,
        origin: "代码",
        problem: { code: "scene-error" },
      }) as unknown as ListedProblem;
    const one = targetOf(context, { kind: "problems", problems: [problem("p1", 7)] });
    const text = fixMessage(t, one?.about ?? []);
    expect(text).toContain("aq://file/scenes/a/main.js#L7");
    expect(text).toContain("scene-error");
    expect(text).toContain("少了括号");
    // One of the project that is not code is no block AI could open: its path is in the words.
    const strings = targetOf(context, {
      kind: "problems",
      problems: [problem("p1", 7, "locales/fr.json")],
    });
    expect(strings?.about[0]?.ref).toBeUndefined();
    expect(fixMessage(t, strings?.about ?? [])).toContain("locales/fr.json:7");
    const two = targetOf(context, {
      kind: "problems",
      problems: [problem("p1", 7), problem("p2", 9)],
    });
    expect(fixMessage(t, two?.about ?? []).split("\n")).toHaveLength(3);
    expect(two?.fixes).toEqual(["p1", "p2"]);
  });
});

describe("the first sentence of an answer", () => {
  it("is up to its first stop, without Markdown", () => {
    expect(firstSentence("**名字**改成夜城了。还有别的。")).toBe("名字改成夜城了。");
    expect(firstSentence("## 结果\n\n改好了")).toBe("改好了");
    expect(firstSentence("")).toBe("");
  });
});
