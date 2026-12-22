import { Animation } from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import { mergeInside } from "./merge-parts.ts";
import { mergeKeys } from "./merge-keys.ts";

/** Keys from `time: value`, or `time: [value, what else]`. */
const keys = (at: Readonly<Record<string, unknown>>): Animation =>
  Animation.parse({
    keys: Object.entries(at)
      .toSorted(([a], [b]) => Number(a) - Number(b))
      .map(([time, value]) =>
        Array.isArray(value) ? { time, value: value[0], ...(value[1] as object) } : { time, value },
      ),
  });

const bezier = (out: readonly number[]) => ({ interp: "bezier", out });

function merge(base: Animation | undefined, ours: Animation, theirs: Animation) {
  const merged = mergeKeys(base, ours, theirs);
  const other = mergeKeys(base, theirs, ours);
  if (!merged || !other) throw new Error("nothing left");
  expect(Animation.safeParse(merged.value).error).toBeUndefined();
  // Both ways around the same things clash, and without any it comes to the same.
  expect(merged.clashes.map(({ what }) => what).toSorted()).toEqual(
    other.clashes.map(({ what }) => what).toSorted(),
  );
  if (merged.clashes.length === 0) expect(other.value).toEqual(merged.value);
  return { ...merged, other: other.value };
}

describe("the keyframes of a property that both sides changed", () => {
  const base = keys({ 0: 0, 1: 10, 2: 20 });

  it("take a move from one side and a value from the other", () => {
    const { value, clashes } = merge(
      base,
      keys({ 0: 0, 1.5: 10, 2: 20 }),
      keys({ 0: 0, 1: 5, 2: 20 }),
    );
    expect(value).toEqual(keys({ 0: 0, 1.5: 5, 2: 20 }));
    expect(clashes).toEqual([]);
  });

  it("have what each side added, moved and took away", () => {
    const { value, clashes } = merge(
      base,
      keys({ 0: 0, 0.5: 3, 1: 10, 2: 20 }),
      keys({ 0: 0, 2.5: 20, 3: 7 }),
    );
    expect(value).toEqual(keys({ 0: 0, 0.5: 3, 2.5: 20, 3: 7 }));
    expect(clashes).toEqual([]);
  });

  it("know a row of keys that moved together, also onto where others were", () => {
    const { value, clashes } = merge(
      base,
      keys({ 1: 0, 2: 10, 3: 20 }),
      keys({ 0: 0, 1: 12, 2: 20 }),
    );
    expect(value).toEqual(keys({ 1: 0, 2: 12, 3: 20 }));
    expect(clashes).toEqual([]);
  });

  it("know a key that moved past another one", () => {
    const { value } = merge(base, keys({ 0: 0, 2: 20, 3: 10 }), keys({ 0: 0, 1: 11, 2: 20 }));
    expect(value).toEqual(keys({ 0: 0, 2: 20, 3: 11 }));
  });

  it("know keys that moved past one that holds the same as they do", () => {
    const same = keys({ 0: 0, 1: 0, 2: 0 });
    const moved = keys({ 2: 0, 4: 0, 5: 0 });
    const value = merge(same, moved, keys({ 0: 0, 1: 0, 2: 100 }));
    expect(value).toMatchObject({ value: keys({ 2: 100, 4: 0, 5: 0 }), clashes: [] });
    const gone = merge(same, moved, keys({ 0: 0, 1: 0 }));
    expect(gone).toMatchObject({ value: keys({ 4: 0, 5: 0 }), clashes: [] });
    const some = merge(
      keys({ 1: 0, 2: 1, 3: 0, 4: 1 }),
      keys({ 4: 1, 5: 0, 6: 1, 7: 0 }),
      keys({ 1: 0, 2: 1, 3: 0, 4: 0 }),
    );
    expect(some).toMatchObject({ value: keys({ 4: 0, 5: 0, 6: 1, 7: 0 }), clashes: [] });
  });

  it("say so where a row of the same value moved on by one, or its first one went to its end", () => {
    const same = keys({ 1: 0, 2: 0, 3: 0 });
    const moved = keys({ 2: 0, 3: 0, 4: 0 });
    const { value, clashes, other } = merge(same, moved, keys({ 1: 0, 2: 9, 3: 0 }));
    expect(value).toEqual(moved);
    expect(clashes).toMatchObject([
      { what: "key", time: "2", ours: { time: "3", value: 0 }, theirs: { time: "2", value: 9 } },
    ]);
    expect(other).toEqual(keys({ 1: 0, 2: 9, 3: 0 }));
    // By less than it is to the next one, it can only be the whole row.
    expect(merge(same, keys({ 1.5: 0, 2.5: 0, 3.5: 0 }), keys({ 1: 0, 2: 9, 3: 0 }))).toMatchObject(
      {
        value: keys({ 1.5: 0, 2.5: 9, 3.5: 0 }),
        clashes: [],
      },
    );
  });

  it("have a key dragged both ways on one side and changed on the other as one of the two", () => {
    const { value, clashes, other } = merge(
      base,
      keys({ 0: 0, 1.5: 15, 2: 20 }),
      keys({ 0: 0, 1: 99, 2: 20 }),
    );
    expect(value).toEqual(keys({ 0: 0, 1.5: 15, 2: 20 }));
    expect(other).toEqual(keys({ 0: 0, 1: 99, 2: 20 }));
    expect(clashes).toEqual([
      {
        what: "key",
        time: "1",
        ours: { time: "1.5", value: 15 },
        theirs: { time: "1", value: 99 },
      },
    ]);
    // Taken away on the other side, there is only one of them.
    expect(merge(base, keys({ 0: 0, 1.5: 15, 2: 20 }), keys({ 0: 0, 2: 20 }))).toMatchObject({
      value: keys({ 0: 0, 1.5: 15, 2: 20 }),
      clashes: [],
    });
  });

  it("know a key dragged both ways where the other side only bent its curve", () => {
    const { value, clashes } = merge(
      base,
      keys({ 0: 0, 1.2: 15, 2: 20 }),
      keys({ 0: 0, 1: [10, { interp: "hold" }], 2: 20 }),
    );
    expect(value).toEqual(keys({ 0: 0, 1.2: [15, { interp: "hold" }], 2: 20 }));
    expect(clashes).toEqual([]);
  });

  it("keep ours where both gave one key another value, and all else of both", () => {
    const { value, clashes, other } = merge(
      base,
      keys({ 0: 1, 1: 11, 2: 20 }),
      keys({ 0: 0, 1: 12, 2: 20, 3: 30 }),
    );
    expect(value).toEqual(keys({ 0: 1, 1: 11, 2: 20, 3: 30 }));
    expect(other).toEqual(keys({ 0: 1, 1: 12, 2: 20, 3: 30 }));
    expect(clashes).toEqual([{ what: "value", time: "1", ours: 11, theirs: 12 }]);
  });

  it("are one where two come to the same moment, and say so where they differ", () => {
    const same = merge(
      base,
      keys({ 0: 0, 1: 10, 2: 20, 3: 5 }),
      keys({ 0: 0, 1: 10, 2: 20, 3: 5 }),
    );
    expect(same.value).toEqual(keys({ 0: 0, 1: 10, 2: 20, 3: 5 }));
    // Ours moved one there, theirs another one.
    const { value, clashes, other } = merge(
      base,
      keys({ 0: 0, 1.5: 10, 2: 20 }),
      keys({ 0: 0, 1: 10, 1.5: 20 }),
    );
    expect(value).toEqual(keys({ 0: 0, 1.5: 10 }));
    expect(other).toEqual(keys({ 0: 0, 1.5: 20 }));
    expect(clashes).toMatchObject([{ what: "key", time: "1.5" }]);
  });

  it("keep what ours gave a key that theirs moved onto one of ours", () => {
    const { value, clashes, other } = merge(
      base,
      keys({ 0: 0, 1: 11, 1.5: 7, 2: 20 }),
      keys({ 0: 0, 1.5: 10, 2: 20 }),
    );
    expect(value).toEqual(keys({ 0: 0, 1: 11, 1.5: 7, 2: 20 }));
    expect(other.keys.map((key) => key.time)).toEqual(["0", "1.5", "2"]);
    expect(clashes).toMatchObject([
      { what: "key", time: "1.5", ours: { value: 7 }, theirs: { value: 10 } },
    ]);
  });

  it("say where one side took a key away that the other changed", () => {
    const { value, clashes, other } = merge(
      base,
      keys({ 0: 0, 2: 20 }),
      keys({ 0: 0, 1: 9, 2: 20 }),
    );
    expect(value).toEqual(keys({ 0: 0, 2: 20 }));
    expect(other).toEqual(keys({ 0: 0, 1: 9, 2: 20 }));
    expect(clashes).toMatchObject([{ what: "key", time: "1", theirs: { value: 9 } }]);
  });

  it("are all there where both made the first ones", () => {
    const { value, clashes } = merge(undefined, keys({ 0: 0, 1: 1 }), keys({ 3: 1, 4: 0 }));
    expect(value).toEqual(keys({ 0: 0, 1: 1, 3: 1, 4: 0 }));
    expect(clashes).toEqual([]);
  });

  it("go on one way: a curve comes from one side, with how it arrives", () => {
    const curved = keys({ 0: [0, bezier([0.3, 0])], 1: [10, { in: [0.6, 1] }] });
    // One bent one end, the other the other end.
    const ends = merge(
      curved,
      keys({ 0: [0, bezier([0.1, 0])], 1: [10, { in: [0.6, 1] }] }),
      keys({ 0: [0, bezier([0.3, 0])], 1: [10, { in: [0.9, 1] }] }),
    );
    expect(ends.value).toEqual(keys({ 0: [0, bezier([0.1, 0])], 1: [10, { in: [0.9, 1] }] }));
    expect(ends.clashes).toEqual([]);
    // One bent it, the other made it a spring: half of each is neither.
    const spring = { interp: "spring", spring: { stiffness: 100, damping: 10 } };
    const kinds = merge(
      curved,
      keys({ 0: [0, bezier([0.3, 0])], 1: [10, { in: [0.2, 0.5] }] }),
      keys({ 0: [0, spring], 1: 10 }),
    );
    expect(kinds.value).toEqual(keys({ 0: [0, bezier([0.3, 0])], 1: [10, { in: [0.2, 0.5] }] }));
    expect(kinds.other).toEqual(keys({ 0: [0, spring], 1: 10 }));
    expect(kinds.clashes).toMatchObject([{ what: "curve", time: "0" }]);
  });

  it("work the handles of automatic keys out again, which are never a clash", () => {
    const auto = (value: number, y: number) => [
      value,
      { ...bezier([0.333333, y]), in: [0.666667, 1 - y], tangent: "auto" },
    ];
    const smooth = keys({ 0: 0, 1: auto(10, 0.3), 2: 20 });
    const { value, clashes } = merge(
      smooth,
      keys({ 0: 0, 1: auto(12, 0.25), 2: 20 }),
      keys({ 0: 0, 1: auto(10, 0.2), 2: 40 }),
    );
    expect(value.keys.map((key) => key.value)).toEqual([0, 12, 40]);
    expect(clashes).toEqual([]);
  });

  it("take what a value does outside of its keys, and how it shakes, one thing at a time", () => {
    const noise = { type: "noise", amount: 1, frequency: 2, seed: 3 } as const;
    const was: Animation = { ...base, modifiers: [noise] };
    const { value, clashes } = merge(
      was,
      { ...was, before: "loop", modifiers: [{ ...noise, amount: 5 }] },
      { ...was, after: "pingpong", modifiers: [{ ...noise, frequency: 9 }] },
    );
    expect(value).toEqual({
      ...base,
      before: "loop",
      after: "pingpong",
      modifiers: [{ ...noise, amount: 5, frequency: 9 }],
    });
    expect(clashes).toEqual([]);
  });

  it("take no time that anybody notices, however many there are", () => {
    const many = (at: (index: number) => number, value: (index: number) => number) =>
      keys(Object.fromEntries(Array.from({ length: 1900 }, (_, i) => [at(i), value(i)])));
    const wave = (index: number) => index % 7;
    const was = many((i) => i / 4, wave);
    // Both changed the first ones and the last ones, so that nothing at the ends is the same.
    const ours = many(
      (i) => (i === 0 ? 0.1 : i / 4),
      (i) => (i > 1897 ? 50 : wave(i)),
    );
    const theirs = many(
      (i) => i / 4,
      (i) => (i < 2 || i > 1897 ? 60 : wave(i)),
    );
    const from = performance.now();
    const path = ["timelines", "main", "clips", "c", "properties", "opacity"];
    const merged = mergeInside(path, was, ours, theirs);
    // Far from what it takes, for a busy computer; comparing all with all took 10 seconds.
    expect(performance.now() - from).toBeLessThan(3000);
    expect(merged?.clashes.map(({ what }) => what)).toEqual(["value", "value"]);
    expect(merged?.value).toMatchObject({ keys: { 1: { value: 60 } } });
  });

  it("are not merged where nothing would be left, or one side has no keys any more", () => {
    const two = keys({ 0: 0, 1: 1 });
    expect(mergeKeys(two, keys({ 0: 0 }), keys({ 1: 1 }))).toBeUndefined();
    const path = ["timelines", "main", "clips", "c", "properties", "opacity"];
    expect(mergeInside(path, two, 0.5, keys({ 0: 0, 1: 2 }))).toBeUndefined();
  });
});

describe("values with parts of their own", () => {
  it("merge by what they list, in the order either side gave it", () => {
    const path = ["manifest", "timelines"];
    expect(mergeInside(path, ["a"], ["a", "mine"], ["theirs", "a"])).toMatchObject({
      value: ["theirs", "a", "mine"],
      clashes: [],
    });
  });

  it("say which thing both changed, and take the rest", () => {
    const format = (id: string, width: number, height = 1) => ({ id, width, height });
    const merged = mergeInside(
      ["manifest", "formats"],
      [format("a", 1), format("b", 1)],
      [format("a", 2), format("b", 1)],
      [format("a", 3, 5), format("c", 1)],
    );
    expect(merged).toMatchObject({
      value: [format("a", 2, 5), format("c", 1)],
      other: [format("a", 3, 5), format("c", 1)],
      clashes: [{ at: ["a", "width"], what: "value", ours: 2, theirs: 3 }],
    });
  });

  it("merge the mixer down to the keys of a volume", () => {
    const mix = (volume: unknown, more = {}) => ({
      master: { properties: { "audio.volume": volume }, ...more },
    });
    const merged = mergeInside(
      ["timelines", "main", "mix"],
      mix(keys({ 0: 0 })),
      mix(keys({ 0: 0, 1: 1 })),
      mix(keys({ 0: 0, 2: 2 }), { effects: [{ id: "e", type: "eq" }] }),
    );
    expect(merged).toMatchObject({
      value: mix(keys({ 0: 0, 1: 1, 2: 2 }), { effects: [{ id: "e", type: "eq" }] }),
      clashes: [],
    });
  });

  it("stay whole where nothing tells the parts apart", () => {
    const credit = (name: string) => ({ role: "导演", name });
    expect(
      mergeInside(["manifest", "credits"], [credit("甲")], [credit("乙")], [credit("丙")]),
    ).toBeUndefined();
  });
});
