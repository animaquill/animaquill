import { ProjectStore, type ProjectState } from "@animaquill/core";
import { describe, expect, it } from "vitest";
import { loadFixture } from "../../../schema/scripts/fixture.ts";
import { createI18n } from "../i18n/i18n.ts";
import { changeLine, rowWords, newPlaceOf } from "./change-line.ts";
import { rowsOf } from "./change-rows.ts";
import { fieldName, toldWords, valueWords } from "./change-value.ts";
import type { TurnChange } from "./summary.ts";

const change = (given: Partial<TurnChange>): TurnChange => ({
  key: "clip\nmain\nclip_1",
  kind: "clip",
  id: "clip_1",
  timeline: "main",
  name: "标题",
  change: "changed",
  fields: [],
  ...given,
});

const { t } = await createI18n();

/** The words of the row of a change, without what is for the interface only. */
function words(given: TurnChange, pending = false, state?: ProjectState) {
  const [row] = rowsOf([given]);
  if (!row) throw new Error("no row");
  const { object, what, before, after, fields } = rowWords(t, row, state, pending);
  return {
    said: [object, what].filter(Boolean).join(" "),
    ...((before || after) && { values: [before?.text, after?.text] }),
    ...(fields.length > 0 && {
      fields: fields.map((field) => [field.name, field.before?.text, field.after?.text]),
    }),
  };
}

describe("a change in a row of the card, as its sentence says it", () => {
  it("lays out the object, the field and its value before and after", () => {
    const moved = change({ fields: [{ path: "start", before: "4", after: "9/2" }] });
    expect(words(moved)).toEqual({ said: "标题 开头", values: ["0:04/00", "0:04/15"] });
    expect(changeLine(t, moved, undefined)).toBe("把片段「标题」的开头从 0:04/00 改成 0:04/15");
  });

  it("lists two fields, and only counts more", () => {
    const start = { path: "start", before: "1", after: "2" };
    const x = { path: "properties.transform.x", before: "none", after: "12.5" };
    const width = { path: "properties.transform.width", before: "600", after: "900" };
    expect(words(change({ fields: [start, x] }))).toEqual({
      said: "标题",
      fields: [
        ["开头", "0:01/00", "0:02/00"],
        ["位置 X", "0", "12.5"],
      ],
    });
    expect(words(change({ fields: [start, x, width] }))).toEqual({ said: "标题 3 处属性" });
    expect(changeLine(t, change({ fields: [x, width] }), undefined)).toBe(
      "把片段「标题」的位置 X 从 0 改成 12.5等 2 项",
    );
  });

  it("says how fast a clip goes and went, and not what that alone changes with it", () => {
    const duration = { path: "duration", before: "12", after: "8" };
    const time = (before: string, after: string) => ({ path: "time", before, after });
    const wordsOf = (...fields: TurnChange["fields"]) => words(change({ fields }));
    const fast = '{"speed":1.5,"zero":"4"}';
    expect(wordsOf(duration, time("none", fast))).toEqual({
      said: "标题 速度",
      values: ["1×", "1.5×"],
    });
    expect(wordsOf(time(fast, "none")).values).toEqual(["1.5×", "1×"]);
    expect(wordsOf(time(fast, '{"speed":1.5,"reverse":true,"zero":"4"}')).values).toEqual([
      "1.5×",
      "◀ 1.5×",
    ]);
    expect(wordsOf(time("none", '{"speed":0,"zero":"4"}')).values).toEqual(["1×", "定格"]);
    expect(changeLine(t, change({ fields: [duration, time("none", fast)] }), undefined)).toBe(
      "把片段「标题」的速度从 1× 改成 1.5×",
    );
    // What else changed is told, and the same speed is none.
    const note = { path: "note", before: "a", after: "b" };
    expect(wordsOf(duration, time("none", fast), note).fields).toEqual([
      ["速度", "1×", "1.5×"],
      ["备注", "a", "b"],
    ]);
    expect(wordsOf(duration, time(fast, '{"speed":1.5,"zero":"9"}'))).toEqual({
      said: "标题 时长",
      values: ["0:12/00", "0:08/00"],
    });
  });

  it("says what became of an object, a field set or cleared, a rename and a cut", () => {
    expect(words(change({ change: "added" }))).toEqual({ said: "标题 新加的片段" });
    // Not made yet, as people are asked about it.
    expect(words(change({ change: "removed" }), true)).toEqual({ said: "标题 删掉片段" });
    expect(words(change({ fields: [{ path: "note", after: "好" }] }))).toEqual({
      said: "标题 备注",
      values: [undefined, "好"],
    });
    expect(words(change({ fields: [{ path: "note", before: "好", after: "none" }] }))).toEqual({
      said: "标题 备注 去掉了",
    });
    // An object goes by the name it had before.
    const renamed = change({
      name: "片名",
      fields: [{ path: "name", before: "标题", after: "片名" }],
    });
    expect(words(renamed)).toEqual({ said: "标题 改名为", values: [undefined, "片名"] });
    const [cut] = rowsOf([
      change({ fields: [{ path: "duration", before: "5", after: "2" }] }),
      change({ id: "b", key: "clip\nmain\nb", change: "added", cutFrom: "clip_1" }),
    ]);
    expect(cut && rowWords(t, cut, undefined)).toMatchObject({ object: "标题", what: "切成 2 段" });
    expect(cut && changeLine(t, cut.change, undefined, false, 1)).toBe("把片段「标题」切成 2 段");
  });

  it("says how many lines of code changed", () => {
    const code: TurnChange = {
      key: "file\ncode/a.js",
      kind: "file",
      id: "code/a.js",
      change: "changed",
      fields: [],
      lines: { added: 6, removed: 2 },
    };
    expect(words(code)).toEqual({ said: "a.js 代码", values: [undefined, "+6 −2 行"] });
    expect(changeLine(t, code, undefined)).toBe("改了文件「code/a.js」（+6 −2 行）");
  });
});

describe("a value, as the editor shows it elsewhere", () => {
  const { store } = ProjectStore.open(loadFixture("v1"));
  const state = store?.getState();
  const about = { change: change({ id: "clip_title" }), state };
  const text = (path: string, value: unknown) => valueWords(t, path, value, about)?.text;

  it("has its unit, its words, its default where nothing is set", () => {
    expect(text("properties.opacity", 0.5)).toBe("50%");
    expect(text("properties.opacity", undefined)).toBe("100%");
    expect(text("duration", "2.5")).toBe("0:02/15");
    expect(text("muted", true)).toBe("开");
    expect(text("properties.opacity", { keys: [{ time: "0", value: 0 }] })).toBe("1 个关键帧");
    expect(valueWords(t, "source", { kind: "color", color: "#ff8800" }, about)).toEqual({
      text: "#ff8800",
      color: "#ff8800",
    });
    expect(text("time", { speed: 1.25, reverse: true, zero: "2" })).toBe("◀ 1.25×");
    expect(text("time", undefined)).toBe("1×");
    expect(toldWords(t, "time", '{"speed":0.5,"zero":"12345678…', about)?.text).toBe("0.5×");
    expect(fieldName(t, "time", about)).toBe("速度");
    expect(fieldName(t, "time", { change: { ...about.change, kind: "marker" }, state })).toBe(
      "时间",
    );
    expect(text("name", "<b>x</b>")).toBe("<b>x</b>");
    expect(text("name", undefined)).toBeUndefined();
    // What people cannot tell anything from is only said to have changed.
    expect(text("link", "link_a")).toBeUndefined();
  });

  it("never says the name of a field as the project writes it", () => {
    for (const path of ["effects", "link", "presets.x", "whatever", "enter.duration"]) {
      expect(fieldName(t, path, about)).not.toMatch(/[a-z]{3}/i);
    }
    const spec = { path: "object.her.scale", name: "大小", type: "number" as const, default: 1 };
    const described = () => ({
      objects: [{ id: "object.her", name: "她", properties: [{ ...spec, unit: "ratio" }] }],
    });
    const scale = { path: "properties.object.her.scale", before: "none", after: "1.25" };
    expect(fieldName(t, scale.path, { ...about, describe: described })).toBe("“她”的大小");
    const { id, timeline } = about.change;
    const scaled = change({ id, ...(timeline !== undefined && { timeline }), fields: [scale] });
    expect(changeLine(t, scaled, state, false, 0, described)).toBe(
      "把片段「标题」的“她”的大小从 100% 改成 125%",
    );
    // The row can cut the name of the thing short and keep what changed of it.
    const [row] = rowsOf([scaled]);
    const said = { object: "标题", what: "“她”的大小", of: "她" };
    expect(row && rowWords(t, row, state, false, described)).toMatchObject(said);
    expect(fieldName(t, "properties.transform.y")).toBe("位置 Y");
    expect(fieldName(t, "properties.transform.width")).toBe("大小 宽");
    expect(fieldName(t, "properties.opacity")).toBe("不透明度");
  });
});

describe("where something new goes, for people asked to allow it", () => {
  const after = () => {
    const { store } = ProjectStore.open(loadFixture("v1"));
    if (!store) throw new Error("fixture did not open");
    return store.getState();
  };

  it("is the track of a clip, when it starts and how long it is", () => {
    const project = after();
    const clips = Object.entries(project.timelines["main"]?.clips ?? {});
    expect(clips.length).toBeGreaterThan(0);
    for (const [id] of clips) {
      const place = newPlaceOf(t, change({ change: "added", id }), project);
      expect(place, id).toMatch(/^.+ · 从 [\d:/]+ 起 · 长 [\d.]+ 秒$/);
      // What is there already says where it goes nowhere.
      expect(newPlaceOf(t, change({ id }), project)).toBeUndefined();
    }
    expect(newPlaceOf(t, change({ change: "added", id: "gone" }), project)).toBeUndefined();
  });

  it("is the time of a marker, and nothing for what has no place", () => {
    const project = after();
    const [marker] = Object.keys(project.timelines["main"]?.markers ?? {});
    if (marker !== undefined)
      expect(
        newPlaceOf(t, change({ change: "added", kind: "marker", id: marker }), project),
      ).toMatch(/^在 /);
    expect(
      newPlaceOf(t, change({ change: "added", kind: "track", id: "v1" }), project),
    ).toBeUndefined();
  });
});
