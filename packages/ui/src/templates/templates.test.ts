import type { SceneTemplate } from "@animaquill/scene-kit";
import { describe, expect, it } from "vitest";
import zhCN from "../i18n/zh-CN.json";
import { BLANK, SCENE_TEMPLATES, groupsOf, inOrder, isTall, pickable } from "./templates.ts";

const one = (id: string, name: string, group: string, extra: object = {}): SceneTemplate => ({
  id,
  name,
  group,
  about: "",
  duration: 5,
  cover: 1,
  files: ["index.html"],
  manifest: {
    name,
    entry: "index.html",
    runtime: 1,
    params: [{ id: "title", name: `${name}的字`, type: "text", default: "" }],
  },
  ...extra,
});

const all = inOrder([
  one("bars", "条形图", "data"),
  one("later", "以后的", "new-kind"),
  one("name", "人名条", "title", { overlay: true }),
  one("hero", "标题开场", "title"),
]);
const names: Record<string, string> = { title: "标题", data: "数据" };
const query = (typed: string, extra: object = {}) =>
  pickable(all, {
    group: undefined,
    query: typed,
    blank: "空白",
    nameOf: (group) => names[group] ?? group,
    ...extra,
  });

describe("the templates to pick from", () => {
  it("come by group, one that goes over a video last in it, and new groups at the end", () => {
    expect(all.map(({ id }) => id)).toEqual(["hero", "name", "bars", "later"]);
    expect(groupsOf(all)).toEqual(["title", "data", "new-kind"]);
  });

  it("have the blank one at the end, only among all of them", () => {
    expect(query("")).toEqual(["hero", "name", "bars", "later", BLANK]);
    expect(query("", { group: "title" })).toEqual(["hero", "name"]);
    expect(query("", { blank: undefined })).toEqual(["hero", "name", "bars", "later"]);
  });

  it("are found by their name, group, id and what they take, and the blank one by its own", () => {
    expect(query("条形")).toEqual(["bars"]);
    expect(query("标题")[0]).toBe("hero");
    expect(query("标题")).toContain("name");
    expect(query("bars")).toEqual(["bars"]);
    expect(query("空白")).toEqual([BLANK]);
    expect(query("没有这个")).toEqual([]);
  });

  it("have a word for every group there is", () => {
    for (const { group } of SCENE_TEMPLATES) expect(zhCN.scenePicker.group).toHaveProperty(group);
  });

  it("are for upright projects only where those are higher than wide", () => {
    expect(isTall({ width: 1080, height: 1920 })).toBe(true);
    expect(isTall({ width: 1080, height: 1080 })).toBe(false);
  });
});
