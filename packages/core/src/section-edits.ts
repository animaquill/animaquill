import {
  ZERO,
  add,
  compare,
  formatTime,
  parseTime,
  subtract,
  type Rational,
} from "@animaquill/schema";
import { timelineOf, timelinePath } from "./clip-edits.ts";
import type { Draft } from "./draft.ts";
import { fail } from "./failures.ts";
import {
  entryOf,
  orderedSections,
  placedSections,
  timelineLength,
  type PlacedSection,
  type TimelineState,
} from "./model.ts";

const sectionPath = (timeline: string, section: string) => [
  ...timelinePath(timeline),
  "sections",
  section,
];

const versionSectionPath = (timeline: string, version: string, section: string) => [
  ...timelinePath(timeline),
  "overrides",
  version,
  "sections",
  section,
];

const maxOf = (a: Rational, b: Rational) => (compare(a, b) >= 0 ? a : b);
const minOf = (a: Rational, b: Rational) => (compare(a, b) <= 0 ? a : b);

/**
 * Takes a section away and gives its time to the one before it, or to the one after it when it is
 * the first: the other boundaries and the length of the timeline stay, and so does everything on
 * it, because clips and markers are placed by the time of the whole timeline. A version that makes
 * either of the two longer or shorter gets the sum of both as it has them, so that it stays as long
 * as it was too. When one of the two has no duration of its own, what is left of them has none
 * either: only empty time past the last clip goes then.
 */
export function removeSection(draft: Draft, timeline: string, section: string): void {
  const target = timelineOf(draft, timeline);
  if (!entryOf(target.sections, section)) fail("not-found", { kind: "section", id: section });
  const placed = placedSections(target);
  if (placed.length === 1) fail("last-section", { timeline });
  const index = placed.findIndex(({ id }) => id === section);
  const gone = placed[index];
  const into = placed[index - 1] ?? placed[index + 1];
  if (!gone || !into) return;
  const partOf = (own: string | undefined, { duration }: PlacedSection) =>
    own === undefined ? duration : parseTime(own);
  for (const [version, override] of Object.entries(target.overrides)) {
    const own = entryOf(override.sections, gone.id)?.duration;
    const other = entryOf(override.sections, into.id)?.duration;
    if (!own && !other) continue;
    const value = add(partOf(other?.value, into), partOf(own?.value, gone));
    const base = add(partOf(other?.base, into), partOf(own?.base, gone));
    const hasBase =
      (own?.base !== undefined || other?.base !== undefined) && compare(base, ZERO) > 0;
    draft.set(versionSectionPath(timeline, version, into.id), {
      duration: { value: formatTime(value), ...(hasBase && { base: formatTime(base) }) },
    });
    if (own) draft.delete(versionSectionPath(timeline, version, gone.id));
  }
  const path = [...sectionPath(timeline, into.id), "duration"];
  if (!gone.follows && !into.follows) {
    draft.set(path, formatTime(add(into.duration, gone.duration)));
  } else if (!into.follows) draft.delete(path);
  draft.delete(sectionPath(timeline, gone.id));
}

/** The only section of a timeline, with nothing written about it, in any version either. */
function isPlaceholder({ sections, overrides }: TimelineState, id: string): boolean {
  if (Object.keys(sections).length > 1 || entryOf(sections, id)?.name !== undefined) return false;
  return Object.values(overrides).every((override) => !entryOf(override.sections, id));
}

/**
 * Gives a section that ends where the last clip does the duration it has right now, for something
 * to come after it. One with no length yet has none to keep: the nameless one that every new
 * timeline starts with gives its place to the first section that somebody puts there, so that
 * sections can be laid out before there are any clips. One with a name is somebody's, and stays.
 */
function settleLast(draft: Draft, timeline: string): void {
  const last = placedSections(timelineOf(draft, timeline)).at(-1);
  if (!last?.follows) return;
  if (compare(last.duration, ZERO) <= 0) {
    if (isPlaceholder(timelineOf(draft, timeline), last.id)) {
      draft.delete(sectionPath(timeline, last.id));
      return;
    }
    fail("invalid-value", { rule: "section-without-length", section: last.id });
  }
  draft.set([...sectionPath(timeline, last.id), "duration"], formatTime(last.duration));
}

/**
 * Puts a new section at `order`, `last` when that is after all others. Only the last section can be
 * without a duration, which is what ends where the last clip does, see `placedSections`.
 */
export function addSection(
  draft: Draft,
  timeline: string,
  section: {
    readonly id: string;
    readonly name?: string | undefined;
    readonly duration?: string | undefined;
    readonly order: number;
  },
  last: boolean,
): void {
  const { id, name, duration, order } = section;
  if (last) settleLast(draft, timeline);
  else if (duration === undefined) fail("invalid-value", { rule: "section-not-last", section: id });
  draft.set(sectionPath(timeline, id), {
    id,
    ...(name ? { name } : {}),
    ...(duration === undefined ? {} : { duration }),
    order,
  });
}

/** Takes the duration of the last section away, so that the timeline is as long as its clips. */
export function followClips(draft: Draft, timeline: string, section: string): void {
  const sections = orderedSections(timelineOf(draft, timeline));
  if (sections.at(-1)?.id !== section) fail("invalid-value", { rule: "section-not-last", section });
  if (sections.at(-1)?.duration !== undefined) {
    draft.delete([...sectionPath(timeline, section), "duration"]);
  }
}

/**
 * Splits the section that a moment is in, there: the first part keeps the section, its name and
 * what versions say of it, and the second is a new one right after it, which ends where the last
 * clip does if the section did. The moment has to be inside a section, not where one starts or ends.
 */
export function splitSection(
  draft: Draft,
  timeline: string,
  at: Rational,
  id: string,
  name: string | undefined,
): void {
  const target = timelineOf(draft, timeline);
  const length = timelineLength(target);
  if (compare(at, length) >= 0) {
    fail("invalid-value", {
      rule: "time-outside",
      path: "at",
      time: formatTime(at),
      length: formatTime(length),
    });
  }
  const placed = placedSections(target);
  const index = placed.findIndex(
    ({ start, end }) => compare(start, at) < 0 && compare(at, end) < 0,
  );
  const section = placed[index];
  if (!section) fail("invalid-value", { rule: "section-edge", path: "at", time: formatTime(at) });
  const { start, end, follows } = section as PlacedSection;
  const ordered = orderedSections(target);
  const order = (ordered[index] as { order: number }).order;
  const next = ordered[index + 1]?.order;
  draft.set([...sectionPath(timeline, section!.id), "duration"], formatTime(subtract(at, start)));
  draft.set(sectionPath(timeline, id), {
    id,
    ...(name ? { name } : {}),
    ...(follows ? {} : { duration: formatTime(subtract(end, at)) }),
    order: next === undefined ? order + 1 : (order + next) / 2,
  });
}

/**
 * Moves the boundary between a section and the one after it to a moment, which stays inside the
 * two: the first gets longer and the second shorter by as much, or the other way round. A second
 * one that ends where the last clip does goes on doing so. The length of the timeline stays, and so
 * does everything on it.
 */
export function moveBoundary(draft: Draft, timeline: string, section: string, at: Rational): void {
  const target = timelineOf(draft, timeline);
  const placed = placedSections(target);
  const index = placed.findIndex(({ id }) => id === section);
  const before = placed[index];
  if (!before) fail("not-found", { kind: "section", id: section });
  const after = placed[index + 1];
  if (!after) fail("invalid-value", { rule: "no-next-section", section });
  const { start } = before as PlacedSection;
  const { end } = after as PlacedSection;
  if (compare(at, start) <= 0 || compare(at, end) >= 0) {
    fail("invalid-value", {
      rule: "boundary-outside",
      path: "at",
      time: formatTime(at),
      from: formatTime(start),
      to: formatTime(end),
    });
  }
  draft.set([...sectionPath(timeline, before!.id), "duration"], formatTime(subtract(at, start)));
  if (after!.follows) return;
  draft.set([...sectionPath(timeline, after!.id), "duration"], formatTime(subtract(end, at)));
}

/* What ripple edits do to sections and markers, ahead of the edits themselves. */

/** A marker as a ripple edit leaves it: its new time, and its new duration or none any more. */
export interface MarkerShift {
  readonly time: Rational;
  readonly duration: Rational | undefined;
}

/**
 * What taking a stretch out of a timeline, or putting one in, does to its sections and markers.
 * Only what changes is here.
 */
export interface GapPlan {
  /** New durations, by section. */
  readonly resized: ReadonlyMap<string, Rational>;
  /** Sections that are gone, with what versions say of them. */
  readonly removed: readonly string[];
  readonly markers: ReadonlyMap<string, MarkerShift>;
}

/**
 * Taking `[from, to)` out of a timeline. Sections lose what of them is in there, and those that are
 * all in there go; when that would be all of them, the first stays, one `least` long. A section
 * without a duration ends where the last clip does by itself, and always stays. Markers after
 * it move back by its length, those in it go to `from`, and a marker that spans part of it gets
 * shorter, or turns into a point at `from` when all of it was in there. Every marker stays.
 */
export function closingPlan(
  timeline: TimelineState,
  from: Rational,
  to: Rational,
  least: Rational,
): GapPlan {
  const resized = new Map<string, Rational>();
  const removed: string[] = [];
  const placed = placedSections(timeline);
  for (const { id, start, end, duration, follows } of placed) {
    if (follows) continue;
    const inside = subtract(minOf(end, to), maxOf(start, from));
    if (compare(inside, ZERO) <= 0) continue;
    if (compare(inside, duration) >= 0) removed.push(id);
    else resized.set(id, subtract(duration, inside));
  }
  const first = placed[0];
  if (first && removed.length === placed.length) {
    removed.shift();
    resized.set(first.id, least);
  }
  const length = subtract(to, from);
  const moved = (time: Rational) =>
    compare(time, to) >= 0 ? subtract(time, length) : compare(time, from) > 0 ? from : time;
  const markers = new Map<string, MarkerShift>();
  for (const marker of Object.values(timeline.markers)) {
    const time = parseTime(marker.time);
    const duration = marker.duration === undefined ? undefined : parseTime(marker.duration);
    const start = moved(time);
    const end = duration === undefined ? undefined : moved(add(time, duration));
    const left = end === undefined ? undefined : subtract(end, start);
    const shift = { time: start, duration: left && compare(left, ZERO) > 0 ? left : undefined };
    const same =
      compare(shift.time, time) === 0 &&
      (shift.duration === undefined
        ? duration === undefined
        : duration !== undefined && compare(shift.duration, duration) === 0);
    if (!same) markers.set(marker.id, shift);
  }
  return { resized, removed, markers };
}

/**
 * Putting `length` into a timeline at `at`. The section it goes into gets longer: on a boundary
 * that is the one after it, since what comes in belongs with what follows, and at the end the last
 * one; one without a duration does so by itself, as what is on it moves on. Markers from `at` on
 * move on by as much, and a marker that spans `at` gets longer.
 */
export function openingPlan(timeline: TimelineState, at: Rational, length: Rational): GapPlan {
  const resized = new Map<string, Rational>();
  const placed = placedSections(timeline);
  const into =
    placed.find(({ start, end }) => compare(start, at) <= 0 && compare(at, end) < 0) ??
    placed.at(-1);
  if (into && !into.follows) resized.set(into.id, add(into.duration, length));
  const markers = new Map<string, MarkerShift>();
  for (const marker of Object.values(timeline.markers)) {
    const time = parseTime(marker.time);
    const duration = marker.duration === undefined ? undefined : parseTime(marker.duration);
    if (compare(time, at) >= 0) {
      markers.set(marker.id, { time: add(time, length), duration });
    } else if (duration !== undefined && compare(add(time, duration), at) > 0) {
      markers.set(marker.id, { time, duration: add(duration, length) });
    }
  }
  return { resized, removed: [], markers };
}

/** Writes a plan. What versions say of sections that went goes with them. */
export function applyGapPlan(draft: Draft, timeline: string, plan: GapPlan): void {
  const target = timelineOf(draft, timeline);
  for (const [id, duration] of plan.resized) {
    draft.set([...sectionPath(timeline, id), "duration"], formatTime(duration));
  }
  for (const id of plan.removed) {
    for (const [version, override] of Object.entries(target.overrides)) {
      if (entryOf(override.sections, id)) draft.delete(versionSectionPath(timeline, version, id));
    }
    draft.delete(sectionPath(timeline, id));
  }
  const markers = [...timelinePath(timeline), "markers"];
  for (const [id, { time, duration }] of plan.markers) {
    draft.set([...markers, id, "time"], formatTime(time));
    if (duration === undefined) {
      if (entryOf(target.markers, id)?.duration !== undefined) {
        draft.delete([...markers, id, "duration"]);
      }
    } else draft.set([...markers, id, "duration"], formatTime(duration));
  }
}
