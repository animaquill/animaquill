import { ProjectStore, type ProjectState } from "@animaquill/core";
import { createProject } from "@animaquill/schema";
import type { OtherChange, UntoldChange } from "@animaquill/tools";
import type { TFunction } from "i18next";
import { beforeAll, describe, expect, it } from "vitest";
import { createI18n } from "../i18n/i18n.ts";
import { fieldName } from "./change-value.ts";
import { busyLine, conflictLine, otherText, yoursRow } from "./yours.ts";

let t: TFunction;
beforeAll(async () => {
  ({ t } = await createI18n());
});

const change = (more: Partial<UntoldChange> = {}): UntoldChange => ({
  who: "user",
  kind: "clip",
  id: "clip_1",
  timeline: "main",
  name: "标题",
  fields: [],
  values: [],
  ...more,
});
const row = (more: Partial<UntoldChange>) => {
  const { key: _, ...rest } = yoursRow(t, change(more), undefined);
  return rest;
};

describe("what people changed, as the tag over the input box lists it", () => {
  it("is a field from what to what, X and Y with what they are of", () => {
    expect(
      row({
        fields: ["properties.transform.y", "start"],
        values: [
          { path: "properties.transform.y", before: "-300", after: "-180" },
          { path: "start", before: "0:01.00", after: "0:02.00" },
        ],
      }),
    ).toEqual({
      object: "片段「标题」",
      fields: [
        { name: "位置 Y", before: "−300", after: "−180" },
        { name: "开头", before: "0:01.00", after: "0:02.00" },
      ],
    });
    expect(fieldName(t, "properties.opacity")).toBe("不透明度");
  });

  it("says which conversation changed it on the way, but not that people did themselves", () => {
    const value = { path: "properties.transform.y", before: "-300", after: "-180" };
    const also = [
      { who: "ai", by: { id: "b", name: "配乐", kind: "chat" } },
      { who: "undo" },
    ] as const;
    expect(row({ values: [{ ...value, also }] }).fields).toEqual([
      { name: "位置 Y", before: "−300", after: "−180", between: "其间「配乐」也改过" },
    ]);
    expect(row({ values: [{ ...value, also: [{ who: "undo" }] }] }).fields[0]).not.toHaveProperty(
      "between",
    );
  });

  it("says what was removed, added and taken back in a word, and a field without values by its name", () => {
    expect(row({ removed: true, fields: ["start"] })).toMatchObject({ did: "删了", fields: [] });
    expect(row({ added: true })).toMatchObject({ fields: [] });
    expect(row({ who: "undo", of: { you: true } })).toMatchObject({ did: "撤销了 AI 改的" });
    expect(row({ who: "undo" })).toMatchObject({ did: "撤销了自己的" });
    expect(row({ fields: ["name"] })).toEqual({
      object: "片段「标题」",
      fields: [{ name: "名字" }],
    });
  });
});

describe("a change of AI that came upon another", () => {
  const met = (more: Partial<OtherChange> = {}) =>
    conflictLine(t, [
      {
        who: "user",
        kind: "clip",
        id: "clip_1",
        timeline: "main",
        name: "标题",
        fields: ["properties.transform.x", "properties.transform.y"],
        ...more,
      },
    ]);

  it("says who changed what, and that AI looked again", () => {
    expect(met()).toBe("你刚改了「标题」的位置，AI 重新看了一眼");
    expect(met({ fields: ["name", "duration"] })).toBe(
      "你刚改了「标题」的名字和时长，AI 重新看了一眼",
    );
    expect(met({ who: "ai", by: { id: "b", name: "配乐" } })).toBe(
      "「配乐」刚改了「标题」的位置，AI 重新看了一眼",
    );
    expect(met({ who: "folder" })).toBe("项目文件夹刚改了「标题」的位置，AI 重新看了一眼");
    expect(met({ removed: true })).toBe("你刚删了「标题」，AI 重新看了一眼");
    expect(met({ fields: [] })).toBe("你刚改了「标题」，AI 重新看了一眼");
  });

  it("goes by what it knows, also of one from before or with something odd in it", () => {
    expect(conflictLine(t, undefined)).toBe("刚有别的改动，AI 重新看了一眼");
    expect(conflictLine(t, [5, null, {}])).toBe("刚有别的改动，AI 重新看了一眼");
    expect(busyLine(t, [{ kind: "clip", id: "a", name: "标题" }])).toBe(
      "你还拿着「标题」，AI 先没改",
    );
    expect(busyLine(t, [{ kind: "clip", id: "a" }])).toBe("你还拿着片段，AI 先没改");
  });
});

describe("what others changed in a scene", () => {
  const { timelines } = ProjectStore.create(createProject({ name: "派对" })).getState();
  const scene = { track: "V1", start: "0", duration: "2", source: { kind: "scene", scene: "s" } };
  const main = { ...timelines["main"], clips: { clip_1: { id: "clip_1", ...scene } } };
  const state = { timelines: { main } } as unknown as ProjectState;
  const number = (path: string, name: string) => ({ path, name, type: "number" as const });
  const properties = [
    number("object.her.x", "左右"),
    number("object.her.y", "上下"),
    { ...number("object.her.scale", "大小"), unit: "ratio" as const, default: 1 },
  ];
  const described = () => ({ objects: [{ id: "object.her", name: "她", properties }] });
  const fields = ["properties.object.her.x", "properties.object.her.scale"];
  const place = ["properties.object.her.x", "properties.object.her.y"];

  it("is named as its code says where AI came upon it", () => {
    const met = change({ who: "user", name: "派对", fields });
    expect(conflictLine(t, [met], state, described)).toBe(
      "你刚改了「派对」的“她”的左右和“她”的大小，AI 重新看了一眼",
    );
  });

  it("is named as everywhere else where it changed while a task ran", () => {
    expect(otherText(t, change({ fields }), state, described)).toBe(
      "片段「标题」 “她”的左右、“她”的大小",
    );
    // Without what the scene said, by the names in its code, and never by an id of the project.
    expect(otherText(t, change({ fields }), state)).toBe("片段「标题」 x、scale");
    const { name: _, ...unnamed } = change();
    expect(otherText(t, unnamed, undefined)).toBe("片段");
  });

  it("is a place where both parts of that changed, as a drag does", () => {
    const moved = change({ name: "派对", fields: place });
    expect(otherText(t, moved, state, described)).toBe("片段「派对」 “她”的位置");
    expect(conflictLine(t, [moved], state, described)).toBe(
      "你刚改了「派对」的“她”的位置，AI 重新看了一眼",
    );
    const more = change({ name: "派对", fields: [...place, "properties.object.her.scale"] });
    expect(otherText(t, more, state, described)).toBe("片段「派对」 “她”的位置、“她”的大小");
  });

  it("has its values as the editor shows them", () => {
    const values = [
      { path: "properties.object.her.x", before: "-185.696696", after: "206.217905" },
      { path: "properties.object.her.scale", before: "none", after: "1.25" },
    ];
    expect(yoursRow(t, change({ values }), state, described).fields).toEqual([
      { name: "“她”的左右", of: "她", before: "−185.7", after: "206.22" },
      { name: "“她”的大小", of: "她", after: "125%" },
    ]);
  });
});
