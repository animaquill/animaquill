import { Animation, type Key } from "@animaquill/schema";
import { afterAll, describe, expect, it } from "vitest";
import { FUZZ, randomFrom, type Random } from "./fuzz-support.ts";
import { mergeKeys } from "./merge-keys.ts";
import { mergeInside } from "./merge-parts.ts";
import { deepEqual } from "./patch.ts";
import { applyEdit, type ValueEdit } from "./property-edit.ts";

/**
 * Two sides that each do 1 to 30 things to the keys of one property, with the commands of the
 * editor. Which key is which is kept next to them, as only the test knows: the merge has to find out.
 */
interface Side {
  readonly value: Animation;
  /** The key at each time: a number of the base, or a new one. */
  readonly ids: ReadonlyMap<string, number>;
}

const ROUNDS = 1500;
const PATH = ["timelines", "main", "clips", "c", "properties", "opacity"];

/** Times on a coarse grid, so that keys run into each other. */
const anyTime = (random: Random) => String(random.int(40) / 4);

function step(side: Side, random: Random, fresh: () => number): Side {
  const { value, ids } = side;
  const next = new Map(ids);
  const there = random.pick(value.keys) as Key;
  let edit: ValueEdit;
  switch (random.int(10)) {
    case 0:
    case 1: {
      const time = anyTime(random);
      if (!next.has(time)) next.set(time, fresh());
      edit = { op: "setKey", time, value: fresh() };
      break;
    }
    case 2:
      if (value.keys.length < 2) return side;
      next.delete(there.time);
      edit = { op: "removeKey", time: there.time };
      break;
    case 3:
    case 4: {
      const to = anyTime(random);
      next.delete(there.time);
      next.set(to, ids.get(there.time) as number);
      edit = { op: "moveKey", moves: [{ from: there.time, to }] };
      break;
    }
    case 5: {
      // A few in a row together.
      const from = random.int(value.keys.length);
      const some = value.keys.slice(from, from + 1 + random.int(4));
      const by = (1 + random.int(4)) / 4;
      for (const { time } of some) next.delete(time);
      const moves = some.map(({ time }) => ({ from: time, to: String(Number(time) + by) }));
      for (const { from: time, to } of moves) next.set(to, ids.get(time) as number);
      edit = { op: "moveKey", moves };
      break;
    }
    case 6:
      edit = { op: "setKey", time: there.time, value: fresh() };
      break;
    case 7: {
      // Handles that the editor works out, and ones that people dragged.
      const [out, arrive] = [random.int(10) / 10, random.int(10) / 10];
      edit = {
        op: "putKeys",
        keys: [
          {
            time: there.time,
            value: there.value,
            interp: "bezier",
            out: [0.3, out],
            in: [0.7, arrive],
            tangent: random.pick(["auto", "aligned", "broken"] as const) as "auto",
          },
        ],
      };
      break;
    }
    case 8: {
      const way = random.pick(["loop", "pingpong"] as const) as "loop";
      return { value: { ...value, [random.chance(0.5) ? "before" : "after"]: way }, ids };
    }
    default:
      edit = {
        op: "setInterp",
        times: [there.time],
        ease: random.pick([
          { interp: "linear" },
          { interp: "hold" },
          { interp: "bezier", out: [random.int(10) / 10, 0], in: [0.5, random.int(10) / 10] },
          { interp: "preset", preset: "elasticOut" },
          { interp: "spring", spring: { stiffness: 1 + random.int(100), damping: 10 } },
        ] as const) as Extract<ValueEdit, { op: "setInterp" }>["ease"],
      };
  }
  return { value: applyEdit(value, edit) as Animation, ids: next };
}

const steps = (from: Side, count: number, random: Random, fresh: () => number) => {
  let side = from;
  for (let index = 0; index < count; index += 1) side = step(side, random, fresh);
  return side;
};

const placesOf = ({ keys }: Animation) => keys.map(({ time, value }) => `${time}=${value}`);

const counts = { clean: 0, clashes: 0, added: 0, moved: 0, inTwo: 0 };

afterAll(() => {
  // Otherwise this tests little.
  for (const [what, count] of Object.entries(counts)) expect(count, what).toBeGreaterThan(400);
});

describe.each([1, 2, 3, 4])("keys that both sides changed, seed %i", FUZZ, (seed) => {
  it("lose nothing that no clash has, whichever side is ours", () => {
    const random = randomFrom(seed);
    let made = 100;
    const fresh = () => made++;
    for (let round = 0; round < ROUNDS; round += 1) {
      const about = `seed ${seed} round ${round}`;
      let start: Side = {
        value: Animation.parse({ keys: [{ time: "1", value: 1 }] }),
        ids: new Map([["1", 1]]),
      };
      start = steps(start, random.int(12), random, fresh);
      const longest = random.chance(0.5) ? 4 : 30;
      const [mine, other] = [0, 1].map(() =>
        steps(start, 1 + random.int(longest), random, fresh),
      ) as [Side, Side];
      const merged = mergeKeys(start.value, mine.value, other.value);
      const swapped = mergeKeys(start.value, other.value, mine.value);
      if (!merged || !swapped) {
        // Nothing would be left one way: then it is about all of the keys, and never without a word.
        const left = merged ?? swapped;
        if (left) expect(left.clashes.length, about).toBeGreaterThan(0);
        continue;
      }
      const { value, clashes } = merged;
      const all = { base: start.value, ours: mine.value, theirs: other.value, merged: value };
      const where = `${about}\n${Object.entries(all)
        .map(([name, each]) => `${name} ${placesOf(each)}`)
        .join("\n")}\n${JSON.stringify(clashes)}\n${JSON.stringify(all)}`;

      expect(Animation.safeParse(value).error, where).toBeUndefined();
      // Both ways around it is one merge. Where something clashes, each way keeps another side of
      // it, and what comes to the same moment after that can be another key.
      expect(clashes.length === 0, where).toBe(swapped.clashes.length === 0);
      if (clashes.length === 0) expect(swapped.value, where).toEqual(value);
      const inside = mergeInside(PATH, start.value, mine.value, other.value);
      const [was, here, there] = [start.value, mine.value, other.value];
      if (inside && !deepEqual(was, here) && !deepEqual(was, there) && !deepEqual(here, there)) {
        const otherSide = clashes.length > 0 ? swapped.value : value;
        expect(deepEqual(inside.other, otherSide), where).toBe(true);
      }
      counts[clashes.length > 0 ? "clashes" : "clean"] += 1;

      // Every key one side added is there, just as it is on that side. Where a key of the base was, a
      // new one is that one with another value, which nobody can tell apart.
      const places = new Set(placesOf(value));
      const taken = new Set(start.value.keys.map(({ time }) => time));
      const inClash = new Set(
        clashes.flatMap(({ ours, theirs }) => [JSON.stringify(ours), JSON.stringify(theirs)]),
      );
      const isSaid = (key: Key) =>
        inClash.has(JSON.stringify(key)) || inClash.has(JSON.stringify(key.value));
      for (const side of [mine, other]) {
        for (const key of side.value.keys) {
          const id = side.ids.get(key.time) as number;
          if (start.ids.get(key.time) !== undefined || [...start.ids.values()].includes(id))
            continue;
          if (taken.has(key.time)) continue;
          counts.added += 1;
          const isThere = places.has(`${key.time}=${key.value}`);
          expect(isThere || (side === other && isSaid(key)), `${where}\nadded ${key.time}`).toBe(
            true,
          );
        }
      }
      // What each side holds is in the merge or a clash: no value of anyone's own just goes.
      for (const side of [mine, other]) {
        const before = new Set(start.value.keys.map((key) => key.value));
        const now = new Set(value.keys.map((key) => key.value));
        for (const key of side.value.keys) {
          if (before.has(key.value) || now.has(key.value)) continue;
          expect(isSaid(key), `${where}\nvalue ${key.value}`).toBe(true);
        }
      }
      if (clashes.length === 0 && mine.value.keys.length === start.value.keys.length)
        counts.moved += 1;

      // Once written, the file reads back as what is there.
      expect(mergeKeys(other.value, value, other.value)?.value ?? value, where).toEqual(value);

      // The same in two parts as in one, where nothing clashed on the way.
      const more = steps(other, 1 + random.int(3), random, fresh);
      const atOnce = mergeKeys(start.value, mine.value, more.value);
      const second = mergeKeys(other.value, value, more.value);
      if (clashes.length > 0 || !atOnce || !second) continue;
      if (atOnce.clashes.length > 0 || second.clashes.length > 0) continue;
      counts.inTwo += 1;
      expect(placesOf(second.value), `${where}\nthen ${placesOf(more.value)}`).toEqual(
        placesOf(atOnce.value),
      );
    }
  });
});

/**
 * Keys that hold the same as others, of which some in a row go anywhere, past others too. Nothing
 * says which key is which then but where all of them went. What the other side did to one of them
 * has to be at that one, or be said.
 */
describe.each([1, 2, 3, 4])(
  "rows that moved among keys that hold the same, seed %i",
  FUZZ,
  (seed) => {
    it("get what the other side did at the right keys, or say so", () => {
      const random = randomFrom(seed);
      const seen = { right: 0, said: 0 };
      for (let round = 0; round < 3000; round += 1) {
        const values = 1 + random.int(2);
        const count = 2 + random.int(6);
        const spacing = random.pick([1, 1, 1, 2]) as number;
        const base = Array.from({ length: count }, (_, id) => ({
          id,
          time: 20 + id * spacing + (random.chance(0.2) ? 0.5 : 0),
          value: random.int(values),
        }));
        type Keys = typeof base;
        const animation = (keys: Keys) =>
          Animation.parse({
            keys: keys
              .toSorted((a, b) => a.time - b.time)
              .map(({ time, value }) => ({ time: String(time), value })),
          });
        const from = random.int(count);
        const to = from + 1 + random.int(count - from);
        const by = (random.int(24) - 12) / (random.pick([1, 1, 2]) as number);
        const move = (keys: Keys) =>
          keys.map((key) =>
            key.id >= from && key.id < to ? { ...key, time: key.time + by } : key,
          );
        const moved = move(base);
        if (new Set(moved.map(({ time }) => time)).size < count) continue;
        const which = random.int(count);
        const isGone = random.chance(0.3);
        const change = (keys: Keys) =>
          isGone
            ? keys.filter(({ id }) => id !== which)
            : keys.map((key) => (key.id === which ? { ...key, value: 1 - key.value } : key));
        const changed = change(base);
        const [was, mine, other] = [base, moved, changed].map(animation) as [
          Animation,
          Animation,
          Animation,
        ];
        const wanted = placesOf(animation(change(moved)));
        for (const [ours, theirs] of [
          [mine, other],
          [other, mine],
        ] as const) {
          const merged = mergeKeys(was, ours, theirs);
          const about = `seed ${seed} round ${round}\nbase ${placesOf(was)}\nours ${placesOf(ours)}\ntheirs ${placesOf(theirs)}`;
          if (!merged || merged.clashes.length > 0) {
            seen.said += 1;
            // Where the row that moved is ours, it stays as it is.
            if (merged && ours === mine)
              expect(placesOf(merged.value), about).toEqual(placesOf(mine));
            continue;
          }
          seen.right += 1;
          expect(placesOf(merged.value), about).toEqual(wanted);
        }
      }
      // Mostly there is one way that it can have been: then nobody is asked.
      expect(seen.right).toBeGreaterThan(seen.said * 4);
      expect(seen.said).toBeGreaterThan(20);
    });

    it("both go where they went when each side moved one, or it is said", () => {
      const random = randomFrom(seed);
      let right = 0;
      for (let round = 0; round < 3000; round += 1) {
        const count = 2 + random.int(7);
        const base = Array.from({ length: count }, (_, id) => ({
          time: 20 + id,
          value: random.int(2),
        }));
        const animation = (keys: typeof base) =>
          Animation.parse({
            keys: keys
              .toSorted((a, b) => a.time - b.time)
              .map(({ time, value }) => ({ time: String(time), value })),
          });
        const isMoment = (keys: typeof base) =>
          new Set(keys.map(({ time }) => time)).size === keys.length;
        /** How far each key goes on a side. */
        const [mine, other] = [0, 1].map(() => {
          const from = random.int(count);
          const to = from + 1 + random.int(count - from);
          const by = random.int(16) - 8;
          return base.map((_, id) => (id >= from && id < to ? by : 0));
        }) as [number[], number[]];
        const go = (by: readonly number[]) =>
          base.map((key, id) => ({ ...key, time: key.time + (by[id] as number) }));
        const isApart = mine.some((by, id) => by !== 0 && other[id] !== 0 && by !== other[id]);
        const wanted = go(mine.map((by, id) => by || (other[id] as number)));
        if (![go(mine), go(other), wanted].every(isMoment)) continue;
        const [was, ours, theirs] = [base, go(mine), go(other)].map(animation) as [
          Animation,
          Animation,
          Animation,
        ];
        const merged = mergeKeys(was, ours, theirs);
        if (!merged || merged.clashes.length > 0) continue;
        const about = `seed ${seed} round ${round}\nbase ${placesOf(was)}\nours ${placesOf(ours)}\ntheirs ${placesOf(theirs)}`;
        if (isApart) {
          // Then both came to the same by different ways, and there is nothing to choose.
          const places = [was, ours, theirs, merged.value].map(placesOf) as string[][];
          for (const side of [1, 2]) {
            const fresh = places[side]?.filter((place) => !places[0]?.includes(place));
            expect(places[3], about).toEqual(expect.arrayContaining(fresh ?? []));
          }
          continue;
        }
        expect(placesOf(merged.value), about).toEqual(placesOf(animation(wanted)));
        right += 1;
      }
      expect(right).toBeGreaterThan(500);
    });
  },
);
