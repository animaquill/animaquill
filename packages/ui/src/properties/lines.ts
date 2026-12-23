import { withComponent, type ClipPropertyEdit } from "@animaquill/core";
import type { ObjectDescriptor, PropertySpec, Value } from "@animaquill/schema";
import { writeEdit, type Blocked, type InspectedProperty, type PropertyRow } from "./inspect.ts";
import { withinLimits } from "./scrub.ts";
import { isEffectObject, sectionsOf, type PropertySection } from "./sections.ts";

/**
 * The rows of the properties tab: which properties a row shows, of which clips, and what a control in
 * it writes. A row can be about two numbers that are one thing, such as X and Y, and each of them
 * about several clips. No DOM.
 */

/** A property of one clip. The same one can have another path on another clip, as in an effect. */
export interface Cell {
  readonly clip: string;
  readonly spec: PropertySpec;
}

/** What one control is about: a property, of each of the clips selected. */
export interface LinePart {
  /** How it shows: as the first of the clips has it. */
  readonly spec: PropertySpec;
  readonly cells: readonly [Cell, ...Cell[]];
}

export interface Line {
  readonly parts: readonly [LinePart, ...LinePart[]];
  /** The name of the group above the first row of one, unless the row itself goes by it. */
  readonly startsGroup: string | undefined;
}

/** What makes two numbers one thing, by the last part of their paths. */
const PAIRS: Readonly<Record<string, string>> = { x: "y", width: "height", anchorX: "anchorY" };

const lastPart = (path: string) => path.slice(path.lastIndexOf(".") + 1);

function arePair(one: PropertySpec, other: PropertySpec | undefined): boolean {
  return (
    other !== undefined &&
    one.group !== undefined &&
    one.group === other.group &&
    one.type === "number" &&
    other.type === "number" &&
    Object.hasOwn(PAIRS, lastPart(one.path)) &&
    PAIRS[lastPart(one.path)] === lastPart(other.path)
  );
}

/** The rows for some properties, in their order. */
export function linesOf(parts: readonly LinePart[]): readonly Line[] {
  const lines: Line[] = [];
  let last: string | undefined;
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index] as LinePart;
    const next = parts[index + 1];
    const { group } = part.spec;
    if (next && arePair(part.spec, next.spec)) {
      lines.push({ parts: [part, next], startsGroup: undefined });
      index += 1;
    } else lines.push({ parts: [part], startsGroup: group === last ? undefined : group });
    last = group;
  }
  return lines;
}

const known = new WeakMap<ObjectDescriptor, Map<string, readonly LinePart[]>>();

/** The properties of an object of one clip, the same ones for as long as the object is the same. */
export function partsOf(clip: string, object: ObjectDescriptor): readonly LinePart[] {
  let byClip = known.get(object);
  if (!byClip) known.set(object, (byClip = new Map()));
  let parts = byClip.get(clip);
  if (!parts) {
    parts = object.properties.map((spec) => ({ spec, cells: [{ clip, spec }] }));
    byClip.set(clip, parts);
  }
  return parts;
}

/** A property as one control shows it, for one clip or for several. */
export interface Merged {
  readonly row: PropertyRow;
  /** The clips do not agree on the value. */
  readonly mixed: boolean;
  /** Why nothing in it can change: one of several clips that can is enough to change that one. */
  readonly blocked: Blocked | undefined;
}

const nearest = (
  frames: readonly (number | undefined)[],
  pick: (...frames: number[]) => number,
) => {
  const there = frames.filter((frame) => frame !== undefined);
  return there.length > 0 ? pick(...there) : undefined;
};

/** What a control shows of what each of its clips has. */
export function merged(all: readonly InspectedProperty[]): Merged | undefined {
  const [first] = all;
  if (!first) return undefined;
  const { row } = first;
  if (all.length === 1) {
    return { row, mixed: false, blocked: first.blocked };
  }
  const rows = all.map((one) => one.row);
  const textOf = (one: PropertyRow) => JSON.stringify([one.value, one.automatic]);
  const text = textOf(row);
  const moving = rows.filter(({ animated }) => animated);
  return {
    row: {
      ...row,
      stored: rows.find(({ stored }) => stored !== undefined)?.stored,
      animated: moving.length > 0,
      previousKey: nearest(
        moving.map(({ previousKey }) => previousKey),
        Math.max,
      ),
      nextKey: nearest(
        moving.map(({ nextKey }) => nextKey),
        Math.min,
      ),
      tried: rows.some(({ tried }) => tried),
      changedElsewhere: rows.some(({ changedElsewhere }) => changedElsewhere),
    },
    mixed: rows.some((one) => textOf(one) !== text),
    blocked: all.every(({ blocked }) => blocked !== undefined) ? first.blocked : undefined,
  };
}

/** What a control did to a value, for those that are about more than that value. */
export interface ValueChange {
  /** How far a drag went from where it started, which each of several clips goes from its own. */
  readonly by?: number | undefined;
  /** Which part of a vector changed: the others stay as each clip has them. */
  readonly component?: number | undefined;
}

/** What a property of one clip becomes when a control says `value`, after `change`. */
function valueFor(row: PropertyRow, value: Value, { by, component }: ValueChange): Value {
  const now = row.value;
  if (component !== undefined && Array.isArray(value) && now !== undefined) {
    const from = Array.isArray(now) ? now[component] : undefined;
    const part = by === undefined || typeof from !== "number" ? value[component] : from + by;
    return typeof part === "number" ? withComponent(now, component, part) : value;
  }
  if (by === undefined || typeof now !== "number") return value;
  return withinLimits(row.spec, now + by);
}

type Inspect = (clip: string, spec: PropertySpec) => InspectedProperty | undefined;

/** What a control writes: to each of its clips that can change, where the playhead is on it. */
export function valueEdits(
  part: LinePart,
  inspect: Inspect,
  value: Value,
  change: ValueChange = {},
): readonly ClipPropertyEdit[] {
  const several = part.cells.length > 1;
  return part.cells.flatMap(({ clip, spec }) => {
    const now = inspect(clip, spec);
    if (!now || now.blocked !== undefined) return [];
    const next = several ? valueFor(now.row, value, change) : value;
    return [writeEdit(clip, now.row, now.time, next)];
  });
}

/**
 * What a control of a row writes. Two numbers that are one thing move by keys together: a key of the
 * one that changes brings one of the other where that has keys as well, and none at this moment.
 */
export function lineEdits(
  { parts }: Line,
  part: LinePart,
  ...change: readonly [Inspect, Value, ValueChange?]
): readonly ClipPropertyEdit[] {
  const [inspect] = change;
  const edits = valueEdits(part, ...change);
  if (parts.length === 1) return edits;
  const moving = part.cells.filter(({ clip, spec }) => inspect(clip, spec)?.row.animated);
  const clips = new Set(moving.map(({ clip }) => clip));
  const others = parts.flatMap(({ cells }) => cells).filter((cell) => !part.cells.includes(cell));
  return [
    ...edits,
    ...others.flatMap(({ clip, spec }) => {
      const now = clips.has(clip) ? inspect(clip, spec) : undefined;
      if (!now || now.blocked !== undefined || !now.row.animated) return [];
      const { row, time } = now;
      if (row.keyTime !== undefined || row.value === undefined) return [];
      return [writeEdit(clip, row, time, row.value)];
    }),
  ];
}

/** A group of the properties that several clips have in common. */
export interface CommonSection {
  readonly section: PropertySection;
  readonly parts: readonly LinePart[];
}

/** What a clip that is one of several offers. */
export interface ClipObjects {
  readonly clip: string;
  readonly objects: readonly ObjectDescriptor[];
}

const sameKind = (one: PropertySpec, other: PropertySpec) =>
  one.type === other.type &&
  one.unit === other.unit &&
  String(one.options) === String(other.options);

/** The same object of another clip: by its id, and an effect by its kind and its place among those. */
function matcher(object: ObjectDescriptor, objects: readonly ObjectDescriptor[]) {
  if (!isEffectObject(object)) {
    return (other: ClipObjects) => other.objects.find(({ id }) => id === object.id);
  }
  const place = objects.filter(({ type }) => type === object.type).indexOf(object);
  return (other: ClipObjects) => other.objects.filter(({ type }) => type === object.type)[place];
}

/**
 * What several clips have in common, in the groups of the first: the properties that each of them
 * has, of the same kind. Those of the same effect, the first of its kind on each, count as well.
 */
export function commonSections(clips: readonly ClipObjects[]): readonly CommonSection[] {
  const [first, ...others] = clips;
  if (!first) return [];
  const partsIn = (object: ObjectDescriptor, whole: ObjectDescriptor): readonly LinePart[] => {
    const find = matcher(whole, first.objects);
    const same = others.map((other) => ({ clip: other.clip, object: find(other) }));
    return object.properties.flatMap((spec): readonly LinePart[] => {
      const name = isEffectObject(whole) ? spec.path.slice(whole.id.length) : spec.path;
      const cells = same.map(({ clip, object: other }) => {
        const own = other?.properties.find(({ path }) =>
          isEffectObject(whole) ? path.slice(other.id.length) === name : path === name,
        );
        return own && sameKind(spec, own) ? { clip, spec: own } : undefined;
      });
      const there = cells.filter((cell) => cell !== undefined);
      if (there.length < others.length) return [];
      return [{ spec, cells: [{ clip: first.clip, spec }, ...there] }];
    });
  };
  const byId = new Map(first.objects.map((object) => [object.id, object]));
  const plain = sectionsOf(first.objects).map((section) => ({
    section,
    parts: partsIn(section.object, byId.get(section.object.id) ?? section.object),
  }));
  const effects = first.objects
    .filter((object) => isEffectObject(object) && object.properties.length > 0)
    .map((object): CommonSection => ({
      section: { id: `effect ${object.id}`, kind: "object", object },
      parts: partsIn(object, object),
    }));
  return [...plain, ...effects].filter(({ parts }) => parts.length > 0);
}
