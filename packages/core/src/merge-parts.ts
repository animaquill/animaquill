import { isAnimation, type PropertyValue } from "@animaquill/schema";
import { mergeKeys } from "./merge-keys.ts";
import { mergeOrder } from "./merge-order.ts";
import { deepEqual } from "./patch.ts";
import type { Path } from "./structure.ts";

/**
 * What the document keeps as one value and people see as several things: the keyframes of a property,
 * the mixer of a timeline, the lists of the manifest. When a file changed outside and the editor
 * changed the same value, these merge by their parts, so that only a part both changed is one
 * side's. What has no way to tell its parts apart (credits, beats), or whose parts only mean
 * something together (a transition, what a clip shows), stays one value.
 */

/** One part of a value that both sides changed, each in its own way. */
export interface Clash {
  /**
   * Where in the value, by field names and ids. Empty for a keyframe of a property itself, and
   * `before`, `after` or `modifiers` for what the property does besides its keys.
   */
  readonly at: Path;
  /** For a keyframe: when it is, for people to find it. */
  readonly time?: string;
  /**
   * What of it: a plain value, whether something is there at all (`item`), an order, or of a
   * keyframe its `value`, its `time`, its `curve`, whether it is there (`key`), and what the
   * property does outside of its keys (`extend`).
   */
  readonly what: "value" | "item" | "order" | "time" | "curve" | "key" | "extend";
  readonly ours?: unknown;
  readonly theirs?: unknown;
}

export interface MergedInside {
  /** Both sides' changes, with ours where both changed one part. */
  readonly value: unknown;
  /** The same, with theirs there. */
  readonly other: unknown;
  readonly clashes: readonly Clash[];
}

type Shape =
  | { readonly kind: "value" }
  | { readonly kind: "property" }
  /** Known fields with what they are, and any others as plain values. */
  | { readonly kind: "fields"; readonly fields: Readonly<Record<string, Shape>> }
  /** Anything by name, all of it the same. */
  | { readonly kind: "map"; readonly item: Shape }
  /** Things in an order, told apart by `id`. */
  | { readonly kind: "list"; readonly id: (item: unknown) => string; readonly item: Shape };

const isPlain = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const VALUE: Shape = { kind: "value" };
const PROPERTY: Shape = { kind: "property" };
const fields = (known: Readonly<Record<string, Shape>> = {}): Shape => ({
  kind: "fields",
  fields: known,
});
const by =
  (...names: readonly string[]) =>
  (item: unknown) =>
    names.map((name) => String((isPlain(item) && item[name]) ?? "")).join(" ");
const list = (id: (item: unknown) => string, item: Shape = fields()): Shape => ({
  kind: "list",
  id,
  item,
});
const names = list((item) => String(item), VALUE);

const PROPERTIES: Shape = { kind: "map", item: PROPERTY };
const EFFECTS = list(by("id"));
const MIX = fields({
  master: fields({ properties: PROPERTIES, effects: EFFECTS }),
});
const MANIFEST: Readonly<Record<string, Shape>> = {
  languages: list(by("id")),
  formats: list(by("id")),
  timelines: names,
  fonts: list(by("family", "asset", "weight", "style")),
  tags: list(by("name")),
};
const SCRIPT: Readonly<Record<string, Shape>> = {
  params: list(by("id")),
  outputs: names,
  tags: names,
};

/** What a value of the document is made of, undefined for one that is one thing. */
function shapeAt(path: Path): Shape | undefined {
  const [root, , level, , field = ""] = path;
  switch (root) {
    case "manifest":
      return path.length === 2 ? MANIFEST[path[1] as string] : undefined;
    case "scenes":
    case "sounds":
      return path.length === 3 ? SCRIPT[level as string] : undefined;
    case "assets":
      return path.length === 3 && level === "tags" ? names : undefined;
    case "timelines":
      if (path.length === 3) return level === "mix" ? MIX : undefined;
      // What a version changes of a property, with what it was based on.
      if (level === "overrides") {
        return path.at(-2) === "properties" ? fields({ value: PROPERTY }) : undefined;
      }
      if (path.length === 6) return field === "properties" ? PROPERTY : undefined;
      if (path.length !== 5 || level !== "tracks") return undefined;
      return field === "effects" ? EFFECTS : undefined;
    default:
      return undefined;
  }
}

function merged(
  shape: Shape,
  at: Path,
  base: unknown,
  ours: unknown,
  theirs: unknown,
  clashes: Clash[],
): unknown {
  if (deepEqual(ours, theirs) || deepEqual(base, theirs)) return ours;
  if (deepEqual(base, ours)) return theirs;
  const clash = (what: Clash["what"]) => {
    clashes.push({ at, what, ours, theirs });
    return ours;
  };
  switch (shape.kind) {
    case "value":
      return clash("value");
    case "property": {
      const [was, mine, other] = [base, ours, theirs] as (PropertyValue | undefined)[];
      if (mine === undefined || other === undefined || !isAnimation(mine) || !isAnimation(other)) {
        return clash("value");
      }
      const keys = mergeKeys(was !== undefined && isAnimation(was) ? was : undefined, mine, other);
      if (!keys) return clash("value");
      for (const each of keys.clashes) clashes.push({ ...each, at: [...at, ...(each.at ?? [])] });
      return keys.value;
    }
    case "fields":
    case "map": {
      const values = [base, ours, theirs];
      if (!values.every((value) => value === undefined || isPlain(value))) return clash("value");
      const [was = {}, mine = {}, other = {}] = values as Readonly<Record<string, unknown>>[];
      const next: Record<string, unknown> = {};
      for (const key of new Set([...Object.keys(mine), ...Object.keys(other)])) {
        const of = (side: Readonly<Record<string, unknown>>) =>
          Object.hasOwn(side, key) ? side[key] : undefined;
        const inner = shape.kind === "map" ? shape.item : (shape.fields[key] ?? VALUE);
        const value = merged(inner, [...at, key], of(was), of(mine), of(other), clashes);
        if (value !== undefined) next[key] = value;
      }
      const isGone = ours === undefined || theirs === undefined;
      return isGone && Object.keys(next).length === 0 ? undefined : next;
    }
    case "list":
      return mergedList(shape, at, base, ours, theirs, clashes) ?? clash("value");
  }
}

/** Undefined where the things cannot be told apart, or nothing would be left of either side's. */
function mergedList(
  { id, item }: Extract<Shape, { kind: "list" }>,
  at: Path,
  base: unknown,
  ours: unknown,
  theirs: unknown,
  clashes: Clash[],
): readonly unknown[] | undefined {
  const lists: Map<string, unknown>[] = [];
  for (const side of [base ?? [], ours ?? [], theirs ?? []]) {
    if (!Array.isArray(side)) return undefined;
    const known = new Map(side.map((each: unknown) => [id(each), each]));
    if (known.size !== side.length) return undefined;
    lists.push(known);
  }
  const [was, mine, other] = lists as [
    Map<string, unknown>,
    Map<string, unknown>,
    Map<string, unknown>,
  ];
  const found: Clash[] = [];
  const present = new Map<string, unknown>();
  for (const key of new Set([...mine.keys(), ...other.keys()])) {
    const [before, here, there] = [was.get(key), mine.get(key), other.get(key)];
    let value: unknown;
    if (before !== undefined && (here === undefined || there === undefined)) {
      // Taken away on one side: it goes, unless the other one changed it.
      const stays = here ?? there;
      if (deepEqual(before, stays)) continue;
      found.push({ at: [...at, key], what: "item", ours: here, theirs: there });
      value = here;
    } else if (before === undefined && (here === undefined || there === undefined)) {
      value = here ?? there;
    } else {
      value = merged(item, [...at, key], before, here, there, found);
    }
    if (value !== undefined) present.set(key, value);
  }
  if (present.size === 0 && mine.size > 0 && other.size > 0) return undefined;
  const { orders, conflict } = mergeOrder(
    [...was.keys()],
    [...mine.keys()].map((key, order) => ({ id: key, order })),
    [...other.keys()],
    new Set(present.keys()),
  );
  if (conflict)
    found.push({ at, what: "order", ours: [...mine.keys()], theirs: [...other.keys()] });
  clashes.push(...found);
  return [...present]
    .toSorted(([a], [b]) => (orders.get(a) as number) - (orders.get(b) as number))
    .map(([, value]) => value);
}

/**
 * Merges one value of the document by its parts, where both sides changed it. Undefined for a value
 * that has none, or where one side has nothing of it any more, or something of another kind: that
 * is about the whole of it.
 */
export function mergeInside(
  path: Path,
  base: unknown,
  ours: unknown,
  theirs: unknown,
): MergedInside | undefined {
  const shape = shapeAt(path);
  if (!shape || ours === undefined || theirs === undefined) return undefined;
  const clashes: Clash[] = [];
  const value = merged(shape, [], base, ours, theirs, clashes);
  const isAboutAll = ({ at, what, time }: Clash) =>
    at.length === 0 && what === "value" && time === undefined;
  if (clashes.some(isAboutAll)) return undefined;
  return {
    value: deepEqual(value, ours) ? ours : value,
    other: clashes.length > 0 ? merged(shape, [], base, theirs, ours, []) : value,
    clashes,
  };
}
