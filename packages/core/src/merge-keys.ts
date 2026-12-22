import {
  add,
  compare,
  formatTime,
  parseTime,
  subtract,
  toSeconds,
  type Animation,
  type Key,
  type Value,
} from "@animaquill/schema";
import type { Clash } from "./merge-parts.ts";
import { deepEqual } from "./patch.ts";
import { withAutoTangents } from "./tangents.ts";

/**
 * A three-way merge of the keyframes of one property, by keyframe: one moved here and given another
 * value there does both, and what each side adds is there. Keys have no ids, so which key of a side
 * is which of the base goes by when it is, what it holds and the order they are in, see `align`.
 *
 * Whatever comes in, what comes out is in order with each moment once, and what one side has alone
 * is there or in the clashes. Without clashes it is the same both ways around. With any,
 * `mergeKeys(base, theirs, ours)` is the merge with the other side of each.
 */

/** How a key goes on: these mean something only together, so they come from one side. */
const LEAVING = ["interp", "out", "preset", "presetParams", "spring"] as const;
type Leaving = Pick<Key, (typeof LEAVING)[number]>;

const leavingOf = (key: Key): Leaving =>
  Object.fromEntries(
    LEAVING.flatMap((field) => (key[field] === undefined ? [] : [[field, key[field]]])),
  );

/** Linear is what a key does that says nothing. */
const said = ({ interp, ...rest }: Leaving) =>
  interp === undefined || interp === "linear" ? rest : { interp, ...rest };
const isSameLeaving = (a: Leaving, b: Leaving) => deepEqual(said(a), said(b));

const NOT = -1;

/** Costs of `inOrder`. Taking one away and adding another is more than any one change of a key. */
const GONE_OR_NEW = 1;
const OTHER_CURVE = 0.25;
/** A row of keys that moved together is moved, not each one given the value of the one before. */
const MOVED = 1.1;
const OTHER_VALUE = 1.3;
/** Pairs that `inOrder` looks at, at most. Past this, keys are told apart by moment and content. */
const MOST_COMPARED = 250_000;
/** Steps that `oneMove` takes, at most. */
const MOST_FOLLOWED = 100_000;

/** The same text for the same value, whatever order its fields are in. */
const textOf = (value: unknown): string =>
  JSON.stringify(value, (_, inner: unknown) =>
    typeof inner === "object" && inner !== null && !Array.isArray(inner)
      ? Object.fromEntries(Object.entries(inner).toSorted(([a], [b]) => (a < b ? -1 : 1)))
      : inner,
  );

/** A key as `align` compares it: texts, as it compares each one with many. */
interface Signed {
  readonly time: string;
  readonly value: string;
  /** How it goes on, without a handle that the editor works out. */
  readonly leaving: string;
  /** All of it but when it is. */
  readonly content: string;
}

function sign(key: Key): Signed {
  const { out, ...rest } = said(leavingOf(key));
  const leaving = textOf(out === undefined || key.tangent === "auto" ? rest : { ...rest, out });
  const value = textOf(key.value);
  return { time: key.time, value, leaving, content: `${value} ${leaving}` };
}

function costOf(was: Signed, now: Signed): number {
  const isSameValue = was.value === now.value;
  const isSameTime = was.time === now.time;
  if (!isSameValue && !isSameTime) return Infinity;
  const curve = was.leaving === now.leaving ? 0 : OTHER_CURVE;
  return curve + (isSameTime ? 0 : MOVED) + (isSameValue ? 0 : OTHER_VALUE);
}

interface Alignment {
  /** For each key of the base the index of it on the side, or `NOT`. */
  readonly now: Int32Array;
  /** Pairs with another time and another value, where nothing else could be what became of a key. */
  readonly doubtful: ReadonlySet<number>;
  /**
   * Keys that could as well have become another one, as what they hold is there more than once: a
   * row of the same value that is one further on now has moved, or its first one went to its end.
   */
  readonly unsure: ReadonlySet<number>;
}

/** A merge asks twice, once for each side to be the one that stays. */
const aligned = new WeakMap<readonly Key[], WeakMap<readonly Key[], Alignment>>();

/** Which key of a side is which key of the base. */
function align(base: readonly Key[], side: readonly Key[]): Alignment {
  const known = aligned.get(base) ?? new WeakMap<readonly Key[], Alignment>();
  aligned.set(base, known);
  const found = known.get(side) ?? alignNow(base, side);
  known.set(side, found);
  return found;
}

function alignNow(base: readonly Key[], side: readonly Key[]): Alignment {
  const now = new Int32Array(base.length).fill(NOT);
  let start = 0;
  while (start < base.length && start < side.length && deepEqual(base[start], side[start])) {
    now[start] = start;
    start += 1;
  }
  let [end, last] = [base.length, side.length];
  while (end > start && last > start && deepEqual(base[end - 1], side[last - 1])) {
    end -= 1;
    last -= 1;
    now[end] = last;
  }
  const readings = readingsOf(base.slice(start, end).map(sign), side.slice(start, last).map(sign));
  const [best] = readings as [Int32Array];
  const unsure = new Set<number>();
  best.forEach((column, row) => {
    if (column !== NOT) now[start + row] = start + column;
    if (readings.some((other) => other[row] !== column)) unsure.add(start + row);
  });

  // The only one that went and the only one that came between two that stayed: dragged both ways.
  const taken = new Set(now);
  const doubtful = new Set<number>();
  for (let index = start; index < end; index += 1) {
    if (now[index] !== NOT) continue;
    if (index + 1 < base.length && now[index + 1] === NOT) {
      while (index + 1 < end && now[index + 1] === NOT) index += 1;
      continue;
    }
    const before = index === 0 ? NOT : (now[index - 1] as number);
    const after = index + 1 === base.length ? side.length : (now[index + 1] as number);
    if (after - before === 2 && !taken.has(before + 1)) {
      now[index] = before + 1;
      doubtful.add(index);
    }
  }
  return { now, doubtful, unsure };
}

/**
 * What can have become of each key, the likeliest first: the index of it now, or `NOT`. More than
 * one only where keys that hold the same leave it open which one is which.
 */
function readingsOf(was: readonly Signed[], now: readonly Signed[]): readonly Int32Array[] {
  // What people do at once is one of these mostly, and then this is all that it can have been.
  const moves = oneMove(was, now);
  if (moves.length > 0) {
    const isInOrder = (pairs: Int32Array) =>
      pairs.every((column, row) => row === 0 || column > (pairs[row - 1] as number));
    const moved = (pairs: Int32Array) =>
      pairs.filter((column, row) => was[row]?.time !== now[column]?.time).length;
    return moves.toSorted(
      (a, b) => Number(isInOrder(b)) - Number(isInOrder(a)) || moved(a) - moved(b),
    );
  }

  const isSmall = was.length * now.length <= MOST_COMPARED;
  const inPlace = new Int32Array(was.length).fill(NOT);
  if (isSmall) inOrder(was, now, inPlace);
  else pairUp(was, now, inPlace, ({ time }) => time);
  // A key that was moved past others is not in their order: it is the same by what it holds.
  pairUp(was, now, inPlace, ({ content }) => content);

  const hasTwins = [was, now].some(
    (keys) => new Set(keys.map((key) => key.content)).size < keys.length,
  );
  if (isSmall && !hasTwins) return [inPlace];
  // The other way around: what is just as it was is the same one, whatever went past it.
  const anchored = new Int32Array(was.length).fill(NOT);
  pairUp(was, now, anchored, ({ time, content }) => `${time} ${content}`);
  if (isSmall) inOrder(was, now, anchored);
  pairUp(was, now, anchored, ({ content }) => content);
  if (!isSmall) pairUp(was, now, anchored, ({ time }) => time);
  const isSimpler = changesIn(was, now, anchored) < changesIn(was, now, inPlace);
  return isSimpler ? [anchored, inPlace] : [inPlace, anchored];
}

/** How many things somebody did for this to be what became of the keys. Moving some at once is one. */
function changesIn(was: readonly Signed[], now: readonly Signed[], pairs: Int32Array): number {
  const moves = new Set<string>();
  let [stayed, changed] = [0, 0];
  pairs.forEach((column, row) => {
    if (column === NOT) return;
    const [before, after] = [was[row] as Signed, now[column] as Signed];
    stayed += 1;
    if (before.content !== after.content) changed += 1;
    if (before.time !== after.time) moves.add(offsetOf(before, after));
  });
  return moves.size + changed + was.length + now.length - 2 * stayed;
}

const offsetOf = (from: Signed, to: Signed) =>
  formatTime(subtract(parseTime(to.time), parseTime(from.time)));

/**
 * All the ways in which moving some keys by the same time, and nothing else, makes the one of the
 * other. A key that is gone went as far as every other one that moved. Where it came to there was
 * nothing, or one that holds the same, which then moved on as well.
 */
function oneMove(was: readonly Signed[], now: readonly Signed[]): readonly Int32Array[] {
  if (was.length !== now.length) return [];
  const columnAt = new Map(now.map(({ time }, column) => [time, column]));
  const rowAt = new Map(was.map(({ time }, row) => [time, row]));
  const contentAt = (row: number) => (was[row] as Signed).content;
  const stays = was.map(({ time, content }) => {
    const column = columnAt.get(time);
    return column !== undefined && now[column]?.content === content ? column : NOT;
  });
  const gone = stays.flatMap((column, row) => (column === NOT ? [row] : []));
  const first = gone[0];
  if (first === undefined) return [Int32Array.from(stays)];
  // From both ends, as a time that is too far shows at one of them.
  const starts = [...new Set([first, gone.at(-1) as number, ...gone])];
  const found: Int32Array[] = [];
  let left = MOST_FOLLOWED;
  for (const { time, content } of now) {
    if (content !== contentAt(first)) continue;
    const by = subtract(parseTime(time), parseTime((was[first] as Signed).time));
    const pairs = Int32Array.from(stays);
    const isAll = starts.every((from) => {
      for (let row: number | undefined = from; row !== undefined;) {
        if ((left -= 1) < 0) return false;
        const column = columnAt.get(formatTime(add(parseTime((was[row] as Signed).time), by)));
        if (column === undefined || now[column]?.content !== contentAt(row)) return false;
        pairs[row] = column;
        const there = rowAt.get((now[column] as Signed).time);
        row = there !== undefined && stays[there] !== NOT ? there : undefined;
      }
      return true;
    });
    if (left < 0) return [];
    if (isAll) found.push(pairs);
  }
  return found;
}

/** Pairs what has no pair yet by a text that both have, in their order where more than one does. */
function pairUp(
  was: readonly Signed[],
  now: readonly Signed[],
  pairs: Int32Array,
  by: (key: Signed) => string,
): void {
  const taken = new Set(pairs);
  const free = new Map<string, number[]>();
  // Backwards, for the first one to be the last in the list.
  for (let column = now.length - 1; column >= 0; column -= 1) {
    if (taken.has(column)) continue;
    const text = by(now[column] as Signed);
    const same = free.get(text);
    if (same) same.push(column);
    else free.set(text, [column]);
  }
  pairs.forEach((column, row) => {
    if (column === NOT) pairs[row] = free.get(by(was[row] as Signed))?.pop() ?? NOT;
  });
}

/** Pairs what has no pair yet, in order, in the way that takes the fewest changes. */
function inOrder(was: readonly Signed[], now: readonly Signed[], pairs: Int32Array): void {
  const taken = new Set(pairs);
  const rows = [...was.keys()].filter((row) => pairs[row] === NOT);
  const columns = [...now.keys()].filter((column) => !taken.has(column));
  if (rows.length === 0 || columns.length === 0) return;
  const width = columns.length + 1;
  const pairCost = (row: number, column: number) =>
    costOf(was[rows[row] as number] as Signed, now[columns[column] as number] as Signed);
  const costs = new Float64Array((rows.length + 1) * width);
  for (let row = rows.length; row >= 0; row -= 1) {
    for (let column = columns.length; column >= 0; column -= 1) {
      if (row === rows.length || column === columns.length) {
        costs[row * width + column] = (rows.length - row + columns.length - column) * GONE_OR_NEW;
        continue;
      }
      costs[row * width + column] = Math.min(
        (costs[(row + 1) * width + column + 1] as number) + pairCost(row, column),
        (costs[(row + 1) * width + column] as number) + GONE_OR_NEW,
        (costs[row * width + column + 1] as number) + GONE_OR_NEW,
      );
    }
  }
  let [row, column] = [0, 0];
  while (row < rows.length && column < columns.length) {
    const cost = costs[row * width + column] as number;
    if (cost === (costs[(row + 1) * width + column + 1] as number) + pairCost(row, column)) {
      pairs[rows[row] as number] = columns[column] as number;
      row += 1;
      column += 1;
    } else if (cost === (costs[(row + 1) * width + column] as number) + GONE_OR_NEW) row += 1;
    else column += 1;
  }
}

const SIDES = ["ours", "theirs"] as const;
type Side = (typeof SIDES)[number];
const otherOf = (side: Side): Side => (side === "ours" ? "theirs" : "ours");

/** One keyframe, as each side has it, and the ones next to it there. */
interface Slot {
  was?: Key;
  ours?: Key;
  theirs?: Key;
  readonly after: Partial<Record<Side | "was", Slot>>;
  readonly before: Partial<Record<Side | "was", Slot>>;
  /**
   * The sides on which nobody can tell whether this is what became of the key, so that what the
   * other side did to it does not come to it without a word: one side of it stays.
   */
  readonly unsure: ReadonlySet<Side>;
  /** The same where that is about this key alone, which was dragged both ways. */
  readonly doubtful: ReadonlySet<Side>;
}

/** A slot on its way into the merge. */
interface Entry {
  readonly slot: Slot;
  readonly time: string;
  readonly value: Value;
  readonly tangent: Key["tangent"];
}

const SURE = { unsure: new Set<Side>(), doubtful: new Set<Side>() };

function slotsOf(
  base: readonly Key[],
  ours: readonly Key[],
  theirs: readonly Key[],
): readonly Slot[] {
  const [mine, others] = [align(base, ours), align(base, theirs)];
  const slotOf = { ours: new Map<number, Slot>(), theirs: new Map<number, Slot>() };
  /** Whether a side left when a key is and what it holds alone, so that a doubtful pair can be. */
  const isSettled = (index: number, side: readonly Key[], { now, doubtful }: Alignment) => {
    const key = side[now[index] as number];
    const was = base[index] as Key;
    return (
      key !== undefined &&
      !doubtful.has(index) &&
      key.time === was.time &&
      deepEqual(key.value, was.value)
    );
  };
  const slots = base.map((was, index): Slot => {
    const [here, there] = [mine.now[index] as number, others.now[index] as number];
    // One that a side dragged both ways, and the other side took away, is a new one.
    const isHere = here !== NOT && (!mine.doubtful.has(index) || there !== NOT);
    const isThere = there !== NOT && (!others.doubtful.has(index) || here !== NOT);
    const slot: Slot = {
      was,
      ...(isHere && { ours: ours[here] as Key }),
      ...(isThere && { theirs: theirs[there] as Key }),
      after: {},
      before: {},
      unsure: new Set([
        ...(mine.unsure.has(index) ? (["ours"] as const) : []),
        ...(others.unsure.has(index) ? (["theirs"] as const) : []),
      ]),
      doubtful: new Set([
        ...(mine.doubtful.has(index) && !isSettled(index, theirs, others)
          ? (["ours"] as const)
          : []),
        ...(others.doubtful.has(index) && !isSettled(index, ours, mine)
          ? (["theirs"] as const)
          : []),
      ]),
    };
    if (isHere) slotOf.ours.set(here, slot);
    if (isThere) slotOf.theirs.set(there, slot);
    return slot;
  });
  // What is new. Both at the same moment are one key.
  const added = new Map<string, Slot>();
  ours.forEach((key, index) => {
    if (slotOf.ours.has(index)) return;
    const slot: Slot = { ours: key, after: {}, before: {}, ...SURE };
    slots.push(slot);
    slotOf.ours.set(index, slot);
    added.set(key.time, slot);
  });
  theirs.forEach((key, index) => {
    if (slotOf.theirs.has(index)) return;
    let slot = added.get(key.time);
    if (!slot) slots.push((slot = { after: {}, before: {}, ...SURE }));
    slot.theirs = key;
    slotOf.theirs.set(index, slot);
  });
  const link = (side: Side | "was", count: number, at: (index: number) => Slot) => {
    for (let index = 1; index < count; index += 1) {
      const [before, after] = [at(index - 1), at(index)];
      before.after[side] = after;
      after.before[side] = before;
    }
  };
  link("was", base.length, (index) => slots[index] as Slot);
  link("ours", ours.length, (index) => slotOf.ours.get(index) as Slot);
  link("theirs", theirs.length, (index) => slotOf.theirs.get(index) as Slot);
  return slots;
}

/**
 * Whether a side changed a key itself. The handles of a key also change when one next to it comes or
 * goes, to keep the shape of the curve, and those of an automatic one with anything around it.
 */
function isTouched(slot: Slot, side: "ours" | "theirs"): boolean {
  const [was, now] = [slot.was, slot[side]];
  if (!was || !now) return true;
  if (was.time !== now.time || !deepEqual(was.value, now.value)) return true;
  if (was.tangent !== now.tangent) return true;
  const { out: outBefore, ...before } = leavingOf(was);
  const { out: outNow, ...leaving } = leavingOf(now);
  if (!isSameLeaving(before, leaving)) return true;
  if (now.tangent === "auto") return false;
  return (
    (!deepEqual(outBefore, outNow) && slot.after.was === slot.after[side]) ||
    (!deepEqual(was.in, now.in) && slot.before.was === slot.before[side])
  );
}

/** `at` only where it is no keyframe: `before`, `after` or `modifiers`. */
type KeyClash = Omit<Clash, "at"> & Partial<Pick<Clash, "at">>;

/** Undefined where nothing would be left of the keys of either side. */
export function mergeKeys(
  base: Animation | undefined,
  ours: Animation,
  theirs: Animation,
): { readonly value: Animation; readonly clashes: readonly KeyClash[] } | undefined {
  const clashes: KeyClash[] = [];
  /** What of both sides to take, and whether each has another one than the base. */
  const pick = <T>(
    was: T,
    mine: T,
    other: T,
    clash: () => void,
    isSame: (a: T, b: T) => boolean = deepEqual,
  ): T => {
    if (isSame(mine, other) || isSame(was, other)) return mine;
    if (isSame(was, mine)) return other;
    clash();
    return mine;
  };

  const slots = slotsOf(base?.keys ?? [], ours.keys, theirs.keys);
  /** Whether the other side did something to a key that nobody can find on this one. */
  const isOpen = (slot: Slot, why: "unsure" | "doubtful") =>
    SIDES.some((side) => slot[why].has(side) && isTouched(slot, otherOf(side)));
  // Which of those it is about nobody knows, so where one of them clashes all come from one side.
  const open = new Set(
    SIDES.filter((side) =>
      slots.some(
        (slot) =>
          slot.unsure.has(side) &&
          isTouched(slot, otherOf(side)) &&
          !deepEqual(slot.ours, slot.theirs),
      ),
    ),
  );
  const entries: Entry[] = [];
  for (const slot of slots) {
    const { was, ours: mine, theirs: other } = slot;
    const only = mine ?? other;
    if (!only) continue;
    if (!mine || !other) {
      if (was) {
        // Taken away on one side: it goes, unless the other one did something to it.
        const side = mine ? "ours" : "theirs";
        if (!slot.unsure.has(side) && !isTouched(slot, side)) continue;
        clashes.push({ what: "key", time: was.time, ours: mine, theirs: other });
        if (!mine) continue;
      }
      entries.push({ slot, time: only.time, value: only.value, tangent: only.tangent });
      continue;
    }
    const isTold = isOpen(slot, "unsure") || isOpen(slot, "doubtful");
    const isOneSided = isTold || SIDES.some((side) => slot.unsure.has(side) && open.has(side));
    if (was && isOneSided && !deepEqual(mine, other)) {
      if (isTold) clashes.push({ what: "key", time: was.time, ours: mine, theirs: other });
      delete slot.theirs;
      entries.push({ slot, time: mine.time, value: mine.value, tangent: mine.tangent });
      continue;
    }
    const time = pick(was?.time, mine.time, other.time, () => {
      clashes.push({ what: "time", time: mine.time, ours: mine.time, theirs: other.time });
    }) as string;
    const value = pick(was?.value, mine.value, other.value, () => {
      clashes.push({ what: "value", time, ours: mine.value, theirs: other.value });
    }) as Value;
    const tangent = tangentOf(was?.tangent, mine.tangent, other.tangent);
    entries.push({ slot, time, value, tangent });
  }

  const kept = atOneMomentEach(entries, clashes);
  if (kept.length === 0) return undefined;

  const keys = withCurves(kept, clashes);
  const extend = (side: "before" | "after") =>
    pick(base?.[side] ?? "hold", ours[side] ?? "hold", theirs[side] ?? "hold", () => {
      clashes.push({
        what: "extend",
        at: [side],
        ours: ours[side] ?? "hold",
        theirs: theirs[side] ?? "hold",
      });
    });
  const [before, after] = [extend("before"), extend("after")];
  const modifiers = mergeModifiers(base?.modifiers, ours.modifiers, theirs.modifiers, clashes);
  return {
    value: withAutoTangents({
      keys: [...keys],
      ...(before !== "hold" && { before }),
      ...(after !== "hold" && { after }),
      ...(modifiers && { modifiers }),
    }),
    clashes: clashes.toSorted(
      (a, b) => secondsIn(a) - secondsIn(b) || (a.what < b.what ? -1 : a.what > b.what ? 1 : 0),
    ),
  };
}

/**
 * In order, with each moment once. Where two keys came to one moment, each from one side, they are
 * one: ours where they differ. One that ours changed as well and only theirs moved there does not
 * go with what ours gave it: it stays where ours has it.
 */
function atOneMomentEach(entries: readonly Entry[], clashes: KeyClash[]): readonly Entry[] {
  const placed = new Map<string, Entry>();
  const waiting = [...entries];
  for (let entry = waiting.shift(); entry; entry = waiting.shift()) {
    const { time } = entry;
    const there = placed.get(time);
    if (!there) {
      placed.set(time, entry);
      continue;
    }
    const [stays, goes] = entry.slot.ours?.time === time ? [entry, there] : [there, entry];
    placed.set(time, stays);
    const [mine, other, own] = [stays.slot.ours as Key, goes.slot.theirs as Key, goes.slot.ours];
    const isOne = isSameLeaving(leavingOf(mine), leavingOf(other));
    if (isOne && deepEqual(stays.value, goes.value)) continue;
    clashes.push({ what: "key", time, ours: mine, theirs: other });
    if (own && isTouched(goes.slot, "ours")) waiting.push({ ...goes, time: own.time });
  }
  return [...placed.values()]
    .map((entry) => ({ entry, moment: parseTime(entry.time) }))
    .toSorted((a, b) => compare(a.moment, b.moment))
    .map(({ entry }) => entry);
}

const secondsIn = ({ time }: KeyClash) =>
  time === undefined ? Infinity : toSeconds(parseTime(time));

/** Shaking, by what it says: how much one side, how fast the other. */
function mergeModifiers(
  base: Animation["modifiers"],
  ours: Animation["modifiers"],
  theirs: Animation["modifiers"],
  clashes: KeyClash[],
): Animation["modifiers"] {
  if (deepEqual(ours, theirs) || deepEqual(base, theirs)) return ours;
  if (deepEqual(base, ours)) return theirs;
  const clash = () => {
    clashes.push({ what: "extend", at: ["modifiers"], ours, theirs });
    return ours;
  };
  const [was, mine, other] = [base?.[0], ours?.[0], theirs?.[0]];
  const areOne = [base, ours, theirs].every((all) => all?.length === 1);
  if (!areOne || !was || !mine || !other) return clash();
  const [a, b, c] = [was, mine, other] as unknown as Readonly<Record<string, unknown>>[];
  const next: Record<string, unknown> = {};
  let clashed = false;
  for (const field of new Set([...Object.keys(b ?? {}), ...Object.keys(c ?? {})])) {
    const [before, here, there] = [a?.[field], b?.[field], c?.[field]];
    const isOurs = deepEqual(before, there) || deepEqual(here, there);
    if (!isOurs && !deepEqual(before, here)) clashed = true;
    const value = isOurs || clashed ? here : there;
    if (value !== undefined) next[field] = value;
  }
  return clashed ? clash() : [next as never];
}

/**
 * The keys with how each goes on and arrives. The stretch from one key to the next is one curve, of
 * the way the first one leaves and the next one arrives: where the same two keys are at its ends on
 * all sides, it comes from one side, apart from the two handles of a bezier, which are two things
 * to drag. Where a side put a key into the stretch or took one out, each end goes on its own.
 */
function withCurves(entries: readonly Entry[], clashes: KeyClash[]): readonly Key[] {
  const leaving: Leaving[] = [];
  const arriving: Key["in"][] = [];
  const isSameHandle = (a: Key["in"], b: Key["in"]) => deepEqual(a, b);
  entries.forEach(({ slot, time, tangent }, index) => {
    const { was, ours: mine, theirs: other } = slot;
    const next = entries[index + 1];
    const previous = entries[index - 1];
    if (!mine || !other) {
      const only = (mine ?? other) as Key;
      leaving.push(leavingOf(only));
      arriving[index] ??= only.in;
      return;
    }
    let isTold = false;
    const clash = () => {
      if (isTold) return;
      isTold = true;
      const [a, b] = [mine, other].map(leavingOf);
      clashes.push({ what: "curve", time, ours: a, theirs: b });
    };
    if (!isWhole(previous, slot)) {
      // How it arrives, where the stretch before it is not the same one on all sides.
      const [a, b, c] = [was?.in, mine.in, other.in];
      const isOurs = isSameHandle(b, c) || isSameHandle(a, c);
      if (isOurs || isSameHandle(a, b)) arriving[index] = isOurs ? b : c;
      else {
        const side = sideNext(slot, "before", previous?.slot);
        arriving[index] = side === "theirs" ? c : b;
        if (side === undefined && tangent !== "auto") clash();
      }
    }
    const [a, b, c] = [was ? leavingOf(was) : {}, leavingOf(mine), leavingOf(other)];
    const isLeavingAuto = tangent === "auto";
    const sameLeaving = (one: Leaving, two: Leaving) =>
      isLeavingAuto
        ? isSameLeaving({ ...one, out: undefined as never }, { ...two, out: undefined as never })
        : isSameLeaving(one, two);
    if (!next || !isWhole(entries[index], next.slot)) {
      const isOurs = sameLeaving(b, c) || sameLeaving(a, c);
      if (isOurs || sameLeaving(a, b)) {
        leaving.push(isOurs ? b : c);
        return;
      }
      const side = b.interp === c.interp ? sideNext(slot, "after", next?.slot) : undefined;
      leaving.push(side === "theirs" ? c : b);
      if (side === undefined) clash();
      return;
    }
    const ins = [next.slot.was?.in, next.slot.ours?.in, next.slot.theirs?.in];
    const [inWas, inOurs, inTheirs] = ins;
    const sameArrival = (one: Key["in"], two: Key["in"]) =>
      next.tangent === "auto" || isSameHandle(one, two);
    const take = (from: Leaving, to: Key["in"]) => {
      leaving.push(from);
      arriving[index + 1] = to;
    };
    const isUnchanged = sameLeaving(a, c) && sameArrival(inWas, inTheirs);
    if (isUnchanged || (sameLeaving(b, c) && sameArrival(inOurs, inTheirs))) take(b, inOurs);
    else if (sameLeaving(a, b) && sameArrival(inWas, inOurs)) take(c, inTheirs);
    else {
      // The two handles of a bezier are two things to drag: each comes from where it changed.
      const isApart =
        [a, b, c].every(({ interp }) => interp === "bezier") &&
        [
          [a, b],
          [a, c],
          [b, c],
        ].some(([one, two]) => sameLeaving(one as Leaving, two as Leaving)) &&
        (sameArrival(inWas, inOurs) ||
          sameArrival(inWas, inTheirs) ||
          sameArrival(inOurs, inTheirs));
      if (isApart) {
        take(sameLeaving(a, b) ? c : b, sameArrival(inWas, inOurs) ? inTheirs : inOurs);
      } else {
        clash();
        take(b, inOurs);
      }
    }
  });
  /** Handles nobody set: which side they come from tells nothing, only that it is the same always. */
  const ofAuto = ({ slot, tangent }: Entry, field: "in" | "out", handle: Key["in"]) => {
    const { was, ours: mine, theirs: other } = slot;
    if (tangent !== "auto" || !mine || !other) return handle;
    const [a, b, c] = [was?.[field], mine[field], other[field]];
    if (isSameHandle(a, b)) return c;
    return isSameHandle(a, c) || isFirst(b, c) ? b : c;
  };
  return entries.map((entry, index) => {
    const { time, value, tangent } = entry;
    const { interp, out: left, preset, presetParams, spring } = leaving[index] as Leaving;
    const out = left && (ofAuto(entry, "out", left) ?? left);
    const arrival = ofAuto(entry, "in", arriving[index]);
    // In the order the format has them.
    return {
      time,
      value,
      ...(interp && { interp }),
      ...(out && { out }),
      ...(arrival && { in: arrival }),
      ...(tangent && { tangent }),
      ...(preset !== undefined && { preset }),
      ...(presetParams && { presetParams }),
      ...(spring && { spring }),
    };
  });
}

/**
 * How the editor moves the handles of a key: nothing that anyone sees, so two ways are no clash.
 * One that somebody sets by hand wins over one the editor works out, which would undo that.
 */
function tangentOf(was: Key["tangent"], ours: Key["tangent"], theirs: Key["tangent"]) {
  if (ours === theirs || was === theirs) return ours;
  if (was === ours) return theirs;
  if (ours === "auto" || theirs === "auto") return ours === "auto" ? theirs : ours;
  return isFirst(theirs, ours) ? theirs : ours;
}

/** Some order of two things, the same whichever side they are of. */
const isFirst = (a: unknown, b: unknown) => (JSON.stringify(a) ?? "") < (JSON.stringify(b) ?? "");

/** Whether the stretch between two keys is there on all sides, with nothing in between. */
function isWhole(from: Entry | undefined, to: Slot): boolean {
  if (!from) return false;
  const { after, was, ours, theirs } = from.slot;
  return (
    was !== undefined &&
    ours !== undefined &&
    theirs !== undefined &&
    after.was === to &&
    after.ours === to &&
    after.theirs === to
  );
}

/**
 * Where both sides put another key next to one, and so both bent its handle to keep the shape: the
 * side whose key ended up there says how. Undefined where a side changed the handle itself.
 */
function sideNext(
  slot: Slot,
  where: "before" | "after",
  now: Slot | undefined,
): "ours" | "theirs" | undefined {
  const { was, ours, theirs } = slot[where];
  if (!slot.was || ours === was || theirs === was || ours === theirs) return undefined;
  if (theirs === now) return "theirs";
  if (ours === now) return "ours";
  // Neither of them is next to it now, so either handle does, as long as it is the same one always.
  return isFirst(slot.theirs, slot.ours) ? "theirs" : "ours";
}
