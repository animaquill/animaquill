import { USER, folderBatch, type MergeConflict, type ProjectStore } from "@animaquill/core";
import type { Animation } from "@animaquill/schema";
import type { TFunction } from "i18next";
import { beforeAll, describe, expect, it } from "vitest";
import { TestBrowser, MAIN, clipIn, run } from "../folder/folder-support.ts";
import { createI18n } from "../i18n/i18n.ts";
import { describeBoth, isTakeable, sideOf, takeSide } from "./both-changed.ts";

let t: TFunction;
beforeAll(async () => {
  ({ t } = await createI18n());
});

const setTo = (path: string, value: unknown) => ({
  timeline: "main",
  edits: [{ owner: { clip: "clip_title" }, path, op: "set", value }],
});

/** What the editor and the folder both do to the example, as conflicts of the merge. */
async function both(
  ours: (store: ProjectStore) => void,
  theirs: (clip: any, document: any) => void,
) {
  const { store } = await new TestBrowser().open();
  const base = store.exportFiles().files.get(MAIN) as string;
  ours(store);
  const document = JSON.parse(base);
  theirs(clipIn(document, "clip_title"), document);
  const before = store.getState();
  const result = store.mergeFiles([{ path: MAIN, base, text: JSON.stringify(document) }], {
    origin: folderBatch("1"),
    baseOf: undefined,
  });
  if (!result.ok) throw new Error(result.error.code);
  const [conflict] = result.conflicts;
  return { store, before, conflict: conflict as MergeConflict, all: result.conflicts };
}

describe("a place that changed in the editor and outside of it", () => {
  it("goes by the names people know, with the keyframe where it is on the timeline", async () => {
    const { before, conflict } = await both(
      (store) =>
        run(store, "property.edit", {
          timeline: "main",
          edits: [
            {
              owner: { clip: "clip_title" },
              path: "transform.x",
              op: "setKey",
              time: "2",
              value: 5,
            },
            { owner: { clip: "clip_title" }, path: "transform.x", op: "setExtend", after: "loop" },
          ],
        }),
      ({ properties }) => {
        properties["transform.x"].keys[1].value = 7;
        delete properties["transform.x"].after;
      },
    );
    expect(conflict.kind).toBe("parts");
    const said = describeBoth(t, before, conflict);
    expect(said.name).toBe("片段「标题」的位置 X");
    expect(said.details).toEqual([
      { label: "0:02/00 的关键帧", ours: "5", theirs: "7" },
      { label: "结束之后", ours: "循环", theirs: "保持" },
    ]);
  });

  it("says where a keyframe went that was dragged both ways, and puts the other one in its place", async () => {
    const edit = (op: object) => ({
      timeline: "main",
      edits: [{ owner: { clip: "clip_title" }, path: "transform.x", ...op }],
    });
    const { store, before, conflict } = await both(
      (its) => {
        run(its, "property.edit", edit({ op: "moveKey", moves: [{ from: "2", to: "2.5" }] }));
        run(its, "property.edit", edit({ op: "setKey", time: "2.5", value: 15 }));
      },
      ({ properties }) => {
        properties["transform.x"].keys[1].value = 99;
      },
    );
    expect(describeBoth(t, before, conflict).details).toEqual([
      { label: "0:02/00 的关键帧", ours: "挪到 0:02/15，15", theirs: "99" },
    ]);
    expect(takeSide(store, conflict, "theirs").ok).toBe(true);
    const x = store.getState().timelines["main"]?.clips["clip_title"]?.properties?.["transform.x"];
    expect((x as Animation).keys.map(({ time, value }) => [time, value])).toEqual([
      ["0", expect.any(Number)],
      ["2", 99],
      ["3", 0],
    ]);
  });

  it("says when a note is and on which clip, and takes both together", async () => {
    const { store } = await new TestBrowser().open();
    const base = store.exportFiles().files.get("notes.json") as string;
    const edit = (change: (note: any) => void) => {
      const document = JSON.parse(base);
      change(document.notes[0]);
      return JSON.stringify(document);
    };
    const mine = edit((note) => {
      delete note.targets;
      note.time = "7";
    });
    expect(store.importFile("notes.json", mine, { origin: USER }).ok).toBe(true);
    const text = edit((note) => {
      note.time = "2";
    });
    const result = store.mergeFiles([{ path: "notes.json", base, text }], {
      origin: folderBatch("1"),
      baseOf: undefined,
    });
    if (!result.ok) throw new Error(result.error.code);
    const [conflict] = result.conflicts as [MergeConflict];
    const { ours, theirs } = describeBoth(t, store.getState(), conflict).details[0]!;
    expect(ours).toBe("0:07/00");
    expect(theirs).toMatch(/^0:\d\d\/\d\d「标题」$/);
    expect(takeSide(store, conflict, "theirs").ok).toBe(true);
    expect(store.getState().notes?.["note_1"]?.targets?.[0]?.clip).toBe("clip_title");
    expect(sideOf(store, conflict)).toBe("theirs");
  });

  it("says how fast a clip goes, not at what time", async () => {
    const { before, conflict } = await both(
      (store) =>
        run(store, "clip.setSpeed", { timeline: "main", clips: ["clip_title"], speed: 1.25 }),
      (clip) => {
        clip.time = { speed: 4 };
      },
    );
    const said = describeBoth(t, before, conflict);
    expect(said.name).toBe("片段「标题」的速度");
    expect(said.details).toEqual([{ ours: "1.25×", theirs: "4×" }]);
  });

  it("says a value with its unit, and a name as it is", async () => {
    const { before, all } = await both(
      (store) => {
        run(store, "property.edit", setTo("param.size", 80));
        run(store, "clip.update", {
          timeline: "main",
          clip: "clip_title",
          changes: { name: "甲" },
        });
      },
      (clip) => {
        clip.properties["param.size"] = 30;
        clip.name = "乙";
      },
    );
    const said = all.map((conflict) => describeBoth(t, before, conflict));
    expect(said.map(({ name }) => name).toSorted()).toEqual([
      "片段「甲」的名字",
      expect.stringMatching(/^片段「甲」的(?!param)/),
    ]);
    expect(said.flatMap(({ details }) => details)).toContainEqual({ ours: "甲", theirs: "乙" });
    expect(all.every(isTakeable)).toBe(true);
  });

  it("names what is in a scene as its code does, also in the numbers", async () => {
    const { before, conflict } = await both(
      (store) => run(store, "property.edit", setTo("object.her.scale", 1.25)),
      ({ properties }) => {
        properties["object.her.scale"] = 0.5;
      },
    );
    const scale = {
      path: "scale",
      name: "大小",
      type: "number",
      unit: "ratio",
      default: 1,
    } as const;
    const objects = [{ id: "her", name: "她", properties: [scale] }];
    const registration = { objects, elements: [], complete: true, params: {} };
    const registry = { registrationOf: () => ({ registration, exact: true }) };
    const said = describeBoth(t, before, conflict, registry);
    expect(said.name).toBe("片段「标题」的“她”的大小");
    expect(said.details).toEqual([{ ours: "125%", theirs: "50%" }]);
    // The scene did not run here.
    expect(describeBoth(t, before, conflict).name).toBe("片段「标题」的scale");
  });

  it("goes to the other side and back, until somebody changes it again", async () => {
    const { store, conflict } = await both(
      (its) => run(its, "property.edit", setTo("param.size", 80)),
      (clip) => {
        clip.properties["param.size"] = 30;
      },
    );
    const size = () =>
      store.getState().timelines["main"]?.clips["clip_title"]?.properties?.["param.size"];
    expect(sideOf(store, conflict)).toBe("ours");
    expect(takeSide(store, conflict, "theirs").ok).toBe(true);
    expect([size(), sideOf(store, conflict)]).toEqual([30, "theirs"]);
    expect(takeSide(store, conflict, "ours").ok).toBe(true);
    expect([size(), sideOf(store, conflict)]).toEqual([80, "ours"]);
    run(store, "property.edit", setTo("param.size", 99));
    expect(sideOf(store, conflict)).toBeUndefined();
    expect(takeSide(store, conflict, "theirs").ok).toBe(false);
    expect(size()).toBe(99);
  });
});
