import type { ObjectDescriptor, PropertySpec, Value } from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import { areOnKeys, keyEdits, type InspectedProperty } from "./inspect.ts";
import {
  commonSections,
  lineEdits,
  linesOf,
  merged,
  partsOf,
  valueEdits,
  type LinePart,
} from "./lines.ts";

const spec = (path: string, rest: Partial<PropertySpec> = {}): PropertySpec => ({
  path,
  type: "number",
  ...rest,
});
const X = spec("transform.x", { group: "position" });
const Y = spec("transform.y", { group: "position" });
const SCALE = spec("transform.scale", { min: 0 });

const part = (one: PropertySpec, ...clips: readonly string[]): LinePart => {
  const [first = "a", ...others] = clips;
  return {
    spec: one,
    cells: [{ clip: first, spec: one }, ...others.map((clip) => ({ clip, spec: one }))],
  };
};

const inspected = (
  one: PropertySpec,
  value: Value | undefined,
  rest: Partial<InspectedProperty["row"]> = {},
  blocked?: "locked",
): InspectedProperty => ({
  row: {
    spec: one,
    path: one.path,
    stored: value as never,
    value,
    automatic: false,
    animated: false,
    keyTime: undefined,
    previousKey: undefined,
    nextKey: undefined,
    tried: false,
    changedElsewhere: false,
    ...rest,
  },
  blocked,
  time: "0",
  away: undefined,
});

describe("rows", () => {
  it("have the two numbers of one thing in one of them", () => {
    const lines = linesOf([X, Y, SCALE].map((one) => part(one)));
    expect(lines.map(({ parts }) => parts.map((one) => one.spec.path))).toEqual([
      ["transform.x", "transform.y"],
      ["transform.scale"],
    ]);
    expect(lines.map(({ startsGroup }) => startsGroup)).toEqual([undefined, undefined]);
  });

  it("say the group of numbers that are not a pair, once", () => {
    const freq = spec("effect.a.hp.freq", { group: "hp" });
    const slope = spec("effect.a.hp.slope", { group: "hp" });
    expect(linesOf([freq, slope].map((one) => part(one))).map((l) => l.startsGroup)).toEqual([
      "hp",
      undefined,
    ]);
  });

  it("are the same for as long as the object is", () => {
    const object: ObjectDescriptor = { id: "o", properties: [X] };
    expect(partsOf("a", object)).toBe(partsOf("a", object));
    expect(partsOf("b", object)).not.toBe(partsOf("a", object));
  });
});

describe("several clips in one control", () => {
  it("say when they differ, and go by keys that any of them has", () => {
    const same = merged([inspected(X, 1), inspected(X, 1)]);
    expect(same).toMatchObject({ mixed: false });
    const differ = merged([
      inspected(X, 1),
      inspected(X, 2, { animated: true, keyTime: "0", previousKey: 3, nextKey: 40 }),
      inspected(X, 2, { animated: true, keyTime: "0", previousKey: 9, nextKey: 20 }),
    ]);
    expect(differ).toMatchObject({
      mixed: true,
      row: { animated: true, previousKey: 9, nextKey: 20 },
    });
  });

  it("can change as long as one of them can", () => {
    const locked = inspected(X, 1, {}, "locked");
    expect(merged([locked, inspected(X, 1)])?.blocked).toBeUndefined();
    expect(merged([locked, locked])?.blocked).toBe("locked");
  });
});

describe("what a control writes", () => {
  const values: Readonly<Record<string, number>> = { a: 10, b: 30, c: 50 };
  const inspect = (clip: string, one: PropertySpec) =>
    inspected(one, values[clip], {}, clip === "c" ? "locked" : undefined);
  const written = (edits: ReturnType<typeof valueEdits>) =>
    edits.map((edit) => [edit.owner.clip, "value" in edit ? edit.value : undefined]);

  it("is the same value for all that can change when somebody types it", () => {
    expect(written(valueEdits(part(X, "a", "b", "c"), inspect, 5))).toEqual([
      ["a", 5],
      ["b", 5],
    ]);
  });

  it("is as far from their own values as a drag went, within what they can be", () => {
    expect(written(valueEdits(part(SCALE, "a", "b"), inspect, -10, { by: -20 }))).toEqual([
      ["a", 0],
      ["b", 10],
    ]);
  });

  it("keeps the other parts of a vector as each clip has them", () => {
    const at = spec("object.a.at", { type: "vec2" });
    const vectors: Readonly<Record<string, Value>> = { a: [1, 2], b: [3, 4] };
    const look = (clip: string, one: PropertySpec) => inspected(one, vectors[clip]);
    expect(written(valueEdits(part(at, "a", "b"), look, [9, 2], { component: 0 }))).toEqual([
      ["a", [9, 2]],
      ["b", [9, 4]],
    ]);
  });
});

describe("two numbers that are one thing", () => {
  const [line] = linesOf([part(X), part(Y)]);
  if (!line) throw new Error("no row");
  const [x] = line.parts;
  const keyed = { animated: true, stored: { keys: [] } };
  const written = (now: Readonly<Record<string, InspectedProperty>>) =>
    lineEdits(line, x, (_, one) => now[one.path], 8).map((edit) => [
      edit.path,
      "value" in edit ? edit.value : undefined,
    ]);

  it("get their keys at the same moments", () => {
    const [atX, atY] = [inspected(X, 1, keyed), inspected(Y, 2, keyed)];
    expect(written({ [X.path]: atX, [Y.path]: atY })).toEqual([
      [X.path, 8],
      [Y.path, 2],
    ]);
    const there = inspected(Y, 2, { ...keyed, keyTime: "0" });
    expect(written({ [X.path]: atX, [Y.path]: there })).toEqual([[X.path, 8]]);
  });

  it("change alone where one of them has no keys", () => {
    expect(written({ [X.path]: inspected(X, 1, keyed), [Y.path]: inspected(Y, 2) })).toEqual([
      [X.path, 8],
    ]);
    expect(written({ [X.path]: inspected(X, 1), [Y.path]: inspected(Y, 2, keyed) })).toEqual([
      [X.path, 8],
    ]);
  });

  it("are on a key when what moves of them is", () => {
    const on = { ...keyed, keyTime: "0" };
    const both = (one: InspectedProperty, other: InspectedProperty) =>
      areOnKeys([one, other].map((now) => ({ clip: "a", inspected: now })));
    expect(both(inspected(X, 1, on), inspected(Y, 1, on))).toBe(true);
    expect(both(inspected(X, 1, on), inspected(Y, 1))).toBe(true);
    expect(both(inspected(X, 1, on), inspected(Y, 1, keyed))).toBe(false);
    expect(both(inspected(X, 1), inspected(Y, 1))).toBe(false);
    // Another clip without keys is not.
    expect(
      areOnKeys([
        { clip: "a", inspected: inspected(X, 1, on) },
        { clip: "b", inspected: inspected(X, 1) },
      ]),
    ).toBe(false);
  });
});

describe("the diamond of clips one after another", () => {
  const keyed = { animated: true, stored: { keys: [] } };
  const on = { ...keyed, keyTime: "0" };
  /** Two clips, each with the frame the playhead has to go to for it. */
  const both = (
    one: InspectedProperty["row"] | object,
    other: object,
    ...aways: readonly (number | undefined)[]
  ) =>
    [one, other].map((rest, index) => ({
      clip: index === 0 ? "a" : "b",
      inspected: { ...inspected(X, index, rest), away: aways[index] },
    }));
  const ops = (all: ReturnType<typeof both>, frame: number) => {
    const { edits, away } = keyEdits(all, frame);
    return { away, edits: edits.map(({ op, owner }) => `${op} ${owner.clip}`) };
  };

  it("gives keys to all of them and takes those away again, with the playhead where it is", () => {
    const without = both({}, {}, undefined, 180);
    expect(areOnKeys(without)).toBe(false);
    expect(ops(without, 30)).toEqual({ away: undefined, edits: ["setKey a", "setKey b"] });
    const withKeys = both(on, on, undefined, 180);
    expect(areOnKeys(withKeys)).toBe(true);
    expect(ops(withKeys, 30)).toEqual({ away: undefined, edits: ["removeKey a", "removeKey b"] });
  });

  it("goes to the nearest of them from beside all of them, and leaves the keys there", () => {
    const beside = both(on, keyed, 149, 180);
    expect(areOnKeys(beside)).toBe(false);
    expect(ops(beside, 170)).toEqual({ away: 180, edits: ["setKey b"] });
    expect(ops(both(on, on, 149, 180), 151)).toEqual({ away: 149, edits: [] });
  });
});

describe("what several clips have in common", () => {
  const visual = (...properties: readonly PropertySpec[]): ObjectDescriptor => ({
    id: "clip",
    type: "clip.visual",
    properties,
  });

  it("is what each of them has, of the same kind", () => {
    const found = commonSections([
      { clip: "a", objects: [visual(X, Y, SCALE)] },
      {
        clip: "b",
        objects: [visual(X, spec("transform.y", { group: "position", type: "angle" }))],
      },
    ]);
    expect(found.map(({ section }) => section.id)).toEqual(["transform"]);
    expect(found[0]?.parts.map((one) => one.spec.path)).toEqual(["transform.x"]);
    expect(found[0]?.parts[0]?.cells.map(({ clip }) => clip)).toEqual(["a", "b"]);
  });

  it("includes an effect both have, by its own path on each", () => {
    const blur = (id: string): ObjectDescriptor => ({
      id: `effect.${id}`,
      type: "effect.blur",
      properties: [spec(`effect.${id}.radius`)],
    });
    const [found] = commonSections([
      { clip: "a", objects: [blur("one")] },
      { clip: "b", objects: [blur("two")] },
    ]);
    expect(found?.parts[0]?.cells.map((cell) => cell.spec.path)).toEqual([
      "effect.one.radius",
      "effect.two.radius",
    ]);
  });

  it("is nothing for clips that are nothing alike", () => {
    const sound: ObjectDescriptor = {
      id: "sound",
      type: "clip.sound",
      properties: [spec("audio.volume")],
    };
    expect(
      commonSections([
        { clip: "a", objects: [visual(X)] },
        { clip: "b", objects: [sound] },
      ]),
    ).toEqual([]);
  });
});
