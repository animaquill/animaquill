import {
  ProjectStore,
  aiTask,
  type CommandCall,
  type CommandResult,
  type ExecuteOptions,
} from "@animaquill/core";
import { describe, expect, it } from "vitest";
import { loadFixture } from "../../../schema/scripts/fixture.ts";
import { detailOf, hasKeys, keysChart, keysOf, mayOpen, valueOf } from "./change-detail.ts";
import { valueWords } from "./change-value.ts";
import type { TurnChange } from "./summary.ts";

/**
 * What a line of the card of a task shows when it opens: fields before and after, keys as curves,
 * code, the moment of the picture, and nothing for a line that has nothing more.
 */

function open(): ProjectStore {
  const files = loadFixture("v1");
  // Its tags lock it.
  const manifest = JSON.parse(files.get("animaquill.json") as string);
  delete manifest.tags;
  files.set("animaquill.json", JSON.stringify(manifest));
  const { store } = ProjectStore.open(files);
  if (!store) throw new Error("fixture did not open");
  return store;
}

const AI = aiTask("t");

function run(store: ProjectStore, call: CommandCall, options: ExecuteOptions = { origin: AI }) {
  const result: CommandResult = store.execute(call, options);
  if (!result.ok) throw new Error(result.error.code);
  return result;
}

const setProperty = (path: string, value: unknown, clip = "clip_title"): CommandCall => ({
  type: "clip.setProperty",
  params: { timeline: "main", clip, path, value },
});

const clipChange = (
  id: string,
  change: TurnChange["change"],
  fields: readonly string[] = [],
): TurnChange => ({
  key: id,
  kind: "clip",
  id,
  timeline: "main",
  change,
  fields: fields.map((path) => ({ path })),
});

function seen(store: ProjectStore) {
  const value = store.beforeAfterOf(AI);
  if (!value) throw new Error("no log");
  return value;
}

describe("a line of the card, opened", () => {
  it("has each field it changed, before and after, and the moment of the clip", () => {
    const store = open();
    run(store, setProperty("param.size", 80));
    run(store, {
      type: "clip.update",
      params: { timeline: "main", clip: "clip_title", changes: { duration: "4" } },
    });
    const change = clipChange("clip_title", "changed", ["duration", "properties.param.size"]);
    const detail = detailOf(change, seen(store));
    expect(detail?.fields).toEqual([
      { path: "duration", before: "5", after: "4" },
      { path: "properties.param.size", before: 64, after: 80 },
    ]);
    // On a video track: its middle, after the change.
    expect(detail?.picture).toEqual({ timeline: "main", seconds: 2 });
    expect(detail?.clock).toEqual({ from: 0, to: 4 });
  });

  it("draws keys of numbers as two curves, and lists those of anything else", () => {
    const store = open();
    run(
      store,
      setProperty("opacity", {
        keys: [
          { time: "0", value: 0 },
          { time: "4", value: 1 },
        ],
      }),
    );
    run(
      store,
      setProperty("param.accent", {
        keys: [
          { time: "0", value: "#ff0000" },
          { time: "1", value: "#00ff00" },
        ],
      }),
    );
    const detail = detailOf(
      clipChange("clip_title", "changed", ["properties.opacity", "properties.param.accent"]),
      seen(store),
    );
    const [opacity, accent] = detail?.fields ?? [];
    expect(opacity && hasKeys(opacity)).toBe(true);
    const chart = opacity && keysChart(opacity, detail?.clock);
    expect(chart?.lines.map(({ side }) => side)).toEqual(["before", "after"]);
    expect(chart?.lines[1]?.points.split(" ")).toHaveLength(64);
    expect(chart?.dots.filter(({ side }) => side === "after")).toHaveLength(2);
    // The fixture has three keys there.
    expect(chart?.dots.filter(({ side }) => side === "before")).toHaveLength(3);
    expect(accent && keysChart(accent, detail?.clock)).toBeUndefined();
    // A value without keys is one flat line, without dots.
    const still = keysChart(
      { path: "properties.opacity", before: 0.5, after: { keys: [{ time: "1", value: 1 }] } },
      { from: 0, to: 2 },
    );
    expect(still?.dots.map(({ side }) => side)).toEqual(["after"]);
    expect(new Set(still?.lines[0]?.points.split(" ").map((point) => point.split(",")[1]))).toEqual(
      new Set(["52"]),
    );
    expect(keysOf(accent?.after)).toEqual([
      { time: 0, value: "#ff0000" },
      { time: 1, value: "#00ff00" },
    ]);
  });

  it("knows what something in a scene is like by itself from what describes the clip", () => {
    const store = open();
    const path = "properties.object.her.scale";
    run(store, setProperty("object.her.scale", { keys: [{ time: "1", value: 2 }] }));
    const change = clipChange("clip_title", "changed", [path]);
    const both = seen(store);
    const [field] = detailOf(change, both)?.fields ?? [];
    const spec = { path: "object.her.scale", type: "number", unit: "ratio", default: 1 } as const;
    const described = () => ({ objects: [{ id: "object.her", name: "她", properties: [spec] }] });
    const sides = {
      before: { change, state: both.before, describe: described },
      after: { change, state: both.after, describe: described },
    };
    expect(valueOf(path, field?.before, sides.before)).toBe(1);
    expect(
      valueWords(((key: string) => key) as never, path, field?.before, sides.before)?.text,
    ).toBe("100%");
    const lines = field && keysChart(field, { from: 0, to: 2 }, sides)?.lines;
    expect(lines?.map(({ side }) => side)).toEqual(["before", "after"]);
  });

  it("goes by the look of the track where a caption has none of its own", () => {
    const store = open();
    const keys = { keys: [{ time: "0", value: 54 }] };
    run(store, {
      type: "clip.clearProperty",
      params: { timeline: "main", clip: "clip_line", path: "text.size" },
    });
    const change = clipChange("clip_line", "changed", ["properties.text.size"]);
    const both = seen(store);
    const [size] = detailOf(change, both)?.fields ?? [];
    const about = { change, state: both.after };
    expect(size).toMatchObject({ before: 48, after: undefined });
    // Its track says 54, and a text by itself has 72.
    expect(valueOf("properties.text.size", undefined, about)).toBe(54);
    expect(
      valueWords(((key: string) => key) as never, "properties.text.size", undefined, about)?.text,
    ).toMatch(/^54/);
    const chart =
      size && keysChart({ ...size, before: keys }, undefined, { before: about, after: about });
    expect(
      new Set(
        chart?.lines.flatMap(({ points }) => points.split(" ").map((point) => point.split(",")[1])),
      ).size,
    ).toBe(1);
    // A title is on no track with a look.
    const title = { change: clipChange("clip_title", "changed"), state: both.after };
    expect(valueOf("properties.opacity", undefined, title)).toBe(1);
  });

  it("says that there is no color, rather than the digits for that", () => {
    const store = open();
    const change = clipChange("clip_line", "changed");
    const words = (value: unknown) =>
      valueWords(((key: string) => key) as never, "properties.text.speaking.color", value, {
        change,
        state: store.getState(),
      });
    expect(words(undefined)).toEqual({ text: "color.none", color: "#00000000" });
    expect(words("#facc15")).toEqual({ text: "#facc15", color: "#facc15" });
  });

  it("has the code of a file before and after, and the scene of it to look at", () => {
    const store = open();
    run(store, {
      type: "file.write",
      params: { path: "scenes/title/index.html", text: "<p>new</p>\n" },
    });
    const detail = detailOf(
      {
        key: "f",
        kind: "file",
        id: "scenes/title/index.html",
        change: "changed",
        fields: [],
        lines: { added: 1, removed: 3 },
      },
      seen(store),
      "main",
    );
    expect(detail?.code).toMatchObject({ path: "scenes/title/index.html", after: "<p>new</p>\n" });
    expect(detail?.code?.before).toContain("<");
    expect(detail?.code?.large).toBe(false);
    // The first clip of the scene on the timeline people look at.
    expect(detail?.picture).toEqual({ timeline: "main", seconds: 2.5 });
  });

  it("has only the picture of a clip that went, and nothing of one that cannot be seen", () => {
    const store = open();
    run(store, {
      type: "clip.remove",
      params: { timeline: "main", clips: ["clip_idea", "clip_hit"] },
    });
    const both = seen(store);
    expect(detailOf(clipChange("clip_idea", "removed"), both)).toEqual({
      fields: [],
      picture: { timeline: "main", seconds: 11 },
      clock: { from: 0, to: 2 },
    });
    // A sound on an audio track: nothing beyond its sentence.
    expect(detailOf(clipChange("clip_hit", "removed"), both)).toBeUndefined();
  });

  it("has no picture where only where it is or how long changed: the two would be alike", () => {
    const store = open();
    run(store, {
      type: "clip.update",
      params: { timeline: "main", clip: "clip_title", changes: { duration: "4" } },
    });
    const detail = detailOf(clipChange("clip_title", "changed", ["duration"]), seen(store));
    expect(detail?.picture).toBeUndefined();
    expect(detail?.fields).toEqual([{ path: "duration", before: "5", after: "4" }]);
  });

  it("shows what a new clip is made with only while people are asked about it", () => {
    const store = open();
    run(store, {
      type: "clip.update",
      params: { timeline: "main", clip: "clip_title", changes: { name: "新名字" } },
    });
    const both = seen(store);
    const added = clipChange("clip_title", "added");
    expect(detailOf(added, both)?.fields).toEqual([]);
    const asked = detailOf(added, both, undefined, true);
    const properties = Object.keys(
      both.after.timelines["main"]?.clips["clip_title"]?.properties ?? {},
    );
    expect(asked?.fields.map(({ path }) => path)).toEqual(
      expect.arrayContaining(properties.map((name) => `properties.${name}`)),
    );
    expect(asked?.fields.every(({ before }) => before === undefined)).toBe(true);
  });

  it("has no picture where only the name of a clip changed", () => {
    const store = open();
    run(store, {
      type: "clip.update",
      params: { timeline: "main", clip: "clip_title", changes: { name: "新名字" } },
    });
    const detail = detailOf(clipChange("clip_title", "changed", ["name"]), seen(store));
    expect(detail?.picture).toBeUndefined();
    expect(detail?.fields).toHaveLength(1);
  });
});

describe("whether a line may open at all", () => {
  it("is so for code, fields, and what can be in the picture; never without a log", () => {
    expect(mayOpen(clipChange("c", "removed"))).toBe("maybe");
    expect(mayOpen(clipChange("c", "changed", ["duration"]))).toBe("surely");
    expect(mayOpen({ ...clipChange("m", "removed"), kind: "marker" })).toBe("never");
    expect(mayOpen({ ...clipChange("t", "changed", ["position"]), kind: "track" })).toBe("never");
    expect(mayOpen({ ...clipChange("t", "changed", ["name"]), kind: "track" })).toBe("surely");
    const store = open();
    expect(store.beforeAfterOf(AI)).toBeUndefined();
  });
});
