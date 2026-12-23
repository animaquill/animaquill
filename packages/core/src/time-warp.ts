import {
  ZERO,
  add,
  compare,
  divide,
  formatTime,
  multiply,
  parseTime,
  rational,
  subtract,
  type Rational,
} from "@animaquill/schema";
import {
  clipPath,
  forEachOverride,
  joinsAtEdges,
  timelineOf,
  trimClip,
  type Span,
} from "./clip-edits.ts";
import { clockRange, loopLength } from "./clip-time.ts";
import type { Draft } from "./draft.ts";
import { fail, named } from "./failures.ts";
import {
  placedSections,
  clipEnd,
  clipOffset,
  clipStart,
  timelineLength,
  trackKindFor,
  type ClipState,
  type TimelineState,
} from "./model.ts";
import { notesAfterWarp } from "./note-edits.ts";
import { applyGapPlan, type GapPlan, type MarkerShift } from "./section-edits.ts";

/*
 * When the speed of clips changes, everything at the same time as them, and after them, goes along:
 * captions and pictures stay with the words that they are about. That is one function from old
 * moments of the timeline to new ones, which goes over the whole timeline once. Nothing gets cut,
 * and nothing can be in the way. The rules for each kind of thing are at `warpTimeline`.
 */

/** The frames of a project, as moments of its timeline. */
export class FrameGrid {
  readonly #rate: Rational;
  readonly frame: Rational;

  constructor(frame: Rational) {
    this.frame = frame;
    this.#rate = divide(rational(1n), frame);
  }

  isOn(moment: Rational): boolean {
    return (moment.n * this.#rate.n) % (moment.d * this.#rate.d) === 0n;
  }

  /** The frame at a moment, or the one before it. */
  floor(moment: Rational): Rational {
    const { n, d } = multiply(moment, this.#rate);
    const whole = n / d;
    return this.#at(n < 0n && n % d !== 0n ? whole - 1n : whole);
  }

  /** The nearest frame, the later one from halfway on. */
  nearest(moment: Rational): Rational {
    return this.floor(add(moment, divide(this.frame, rational(2n))));
  }

  #at(count: bigint): Rational {
    return multiply(rational(count), this.frame);
  }
}

/** A stretch of the timeline that one of the changed clips says the new moments of. */
export interface WarpStretch extends Span {
  /** Its new moments: they grow with the old ones, and only how far apart they are counts. */
  into(moment: Rational): Rational;
}

interface Placed extends WarpStretch {
  readonly newFrom: Rational;
  readonly newTo: Rational;
  readonly origin: Rational;
}

const least = (a: Rational, b: Rational) => (compare(a, b) <= 0 ? a : b);
const most = (a: Rational, b: Rational) => (compare(a, b) >= 0 ? a : b);

/**
 * From old moments of a timeline to new ones, never backwards. Before all stretches nothing
 * changes, and what is after one moves by as much as those before it got longer or shorter.
 */
export class Warp {
  readonly #stretches: Placed[] = [];
  readonly #grid: FrameGrid;

  constructor(grid: FrameGrid) {
    this.#grid = grid;
  }

  /** The moment from which on anything changes. */
  get from(): Rational | undefined {
    return this.#stretches[0]?.from;
  }

  /**
   * Puts a stretch after the ones there are. `newTo` is where its end goes, when somebody knows
   * better than the stretch: a clip ends on a frame.
   */
  push(stretch: WarpStretch, newTo?: Rational): void {
    const { from, to } = stretch;
    const newFrom = this.exact(from);
    const origin = stretch.into(from);
    const end = newTo ?? add(newFrom, subtract(stretch.into(to), origin));
    this.#stretches.push({
      from,
      to,
      into: (moment) => stretch.into(moment),
      newFrom,
      newTo: most(end, newFrom),
      origin,
    });
  }

  /** Where a moment goes, between frames too. */
  exact(moment: Rational): Rational {
    let low = 0;
    let high = this.#stretches.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (compare((this.#stretches[middle] as Placed).from, moment) <= 0) low = middle + 1;
      else high = middle;
    }
    const at = this.#stretches[low - 1];
    if (!at) return moment;
    if (compare(moment, at.to) >= 0) return add(at.newTo, subtract(moment, at.to));
    return least(add(at.newFrom, subtract(at.into(moment), at.origin)), at.newTo);
  }

  /** Where a moment goes: what was on a frame is on one again. */
  at(moment: Rational): Rational {
    const exact = this.exact(moment);
    return this.#grid.isOn(moment) ? this.#grid.nearest(exact) : exact;
  }
}

/** A clip that its media did not reach far enough for, and by how many seconds. */
export interface ShortClip {
  readonly id: string;
  readonly by: string;
}

export interface Warped {
  /** Clips that start at another moment, by id. */
  readonly moved: readonly string[];
  /** Clips that are longer or shorter. */
  readonly resized: readonly string[];
  readonly short: readonly ShortClip[];
  /** Where everything that was looked at goes, the clips that did not change left out. */
  readonly placed: ReadonlyMap<string, Span>;
}

/** What goes along with a change of speed, see `warpTimeline`. */
export interface WarpScope {
  /** Whether a clip goes along: those on the tracks that ripple. */
  readonly takesPart: (clip: ClipState) => boolean;
  /** Where the clips go whose speed changes: whoever changes it has worked that out. */
  readonly changed: ReadonlyMap<string, Span>;
  readonly grid: FrameGrid;
}

const isSound = (clip: ClipState) => trackKindFor(clip) === "audio";

/**
 * Where the clips of a timeline go under a warp. Pictures and captions start and end where their
 * start and end go: more or less of their end shows, at the speed they have, as far as their media
 * goes. A sound starts where its start goes and stays as long as it is, unless it would run into
 * what comes after it on its track, or past the end of the timeline: then it ends there. One that
 * starts over and went on up to the end of the timeline still does, however long that is. A clip
 * that nothing would be left of stops all of it, with `would-vanish`.
 */
export function planWarp(
  draft: Draft,
  timeline: TimelineState,
  warp: Warp,
  { takesPart, changed, grid }: WarpScope,
  /** Where the timeline ends then, or nothing when its sections stay as they are. */
  newLength: Rational | undefined,
): Warped {
  const first = warp.from;
  const placed = new Map<string, Span>();
  const short: ShortClip[] = [];
  const vanished: ClipState[] = [];
  if (!first) return { moved: [], resized: [], short, placed };
  const length = timelineLength(timeline);
  const touched = Object.values(timeline.clips).filter(
    (clip) => !changed.has(clip.id) && takesPart(clip) && compare(clipEnd(clip), first) > 0,
  );
  const startAfter = startsByTrack(timeline, touched);
  const newStart = (clip: ClipState) =>
    changed.get(clip.id)?.from ?? (takesPart(clip) ? warp.at(clipStart(clip)) : clipStart(clip));
  for (const clip of touched) {
    const was = { from: clipStart(clip), to: clipEnd(clip) };
    const duration = subtract(was.to, was.from);
    const from = warp.at(was.from);
    const wanted = warp.at(was.to);
    let to = wanted;
    if (isSound(clip)) {
      to = add(from, duration);
      const next = startAfter(clip);
      if (next) to = least(to, most(newStart(next), from));
      if (newLength) to = least(to, most(newLength, from));
      const reachedEnd = compare(was.to, subtract(length, grid.frame)) > 0;
      if (reachedEnd && newLength && loopLength(draft.state, clip) !== undefined) {
        to = most(newLength, from);
      }
      if (reachedEnd && newLength && compare(to, subtract(newLength, grid.frame)) <= 0) {
        short.push({ id: clip.id, by: formatTime(subtract(newLength, to)) });
      }
    } else {
      const { to: last } = clockRange(draft.state, clip);
      const has = last && subtract(last, clipOffset(clip));
      const longer = compare(subtract(to, from), duration) > 0;
      if (has && longer && compare(subtract(to, from), has) > 0) {
        // It never gets shorter for this, also where it ended between two frames, or past its media.
        to = least(to, most(grid.floor(add(from, has)), add(from, duration)));
        if (compare(to, wanted) < 0) {
          short.push({ id: clip.id, by: formatTime(subtract(wanted, to)) });
        }
      }
    }
    const now = subtract(to, from);
    if (compare(now, duration) < 0 && compare(now, grid.frame) < 0) vanished.push(clip);
    if (compare(from, was.from) !== 0 || compare(to, was.to) !== 0)
      placed.set(clip.id, { from, to });
  }
  if (vanished.length > 0) {
    const ordered = vanished.toSorted((a, b) => compare(clipStart(a), clipStart(b)));
    fail("would-vanish", { clips: ordered.map((clip) => named(clip)) });
  }
  const moved: string[] = [];
  const resized: string[] = [];
  for (const [id, { from, to }] of placed) {
    const clip = timeline.clips[id] as ClipState;
    if (compare(from, clipStart(clip)) !== 0) moved.push(id);
    if (compare(subtract(to, from), parseTime(clip.duration)) !== 0) resized.push(id);
  }
  return { moved, resized, short, placed };
}

/** For sounds: the first clip on the track of one that starts where it ends or later. */
function startsByTrack(
  timeline: TimelineState,
  clips: readonly ClipState[],
): (clip: ClipState) => ClipState | undefined {
  const tracks = new Set(clips.filter(isSound).map(({ track }) => track));
  const byTrack = new Map<string, ClipState[]>();
  for (const clip of Object.values(timeline.clips)) {
    if (!tracks.has(clip.track)) continue;
    const own = byTrack.get(clip.track);
    if (own) own.push(clip);
    else byTrack.set(clip.track, [clip]);
  }
  for (const own of byTrack.values()) own.sort((a, b) => compare(clipStart(a), clipStart(b)));
  return (clip) => {
    const own = byTrack.get(clip.track) ?? [];
    const end = clipEnd(clip);
    let low = 0;
    let high = own.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (compare(clipStart(own[middle] as ClipState), end) >= 0) high = middle;
      else low = middle + 1;
    }
    return own[low];
  };
}

/** Writes where clips go, and moves the words of captions along with what they are about. */
export function applyWarp(
  draft: Draft,
  timeline: string,
  warp: Warp,
  placed: ReadonlyMap<string, Span>,
): void {
  const target = timelineOf(draft, timeline);
  const joined = joinsAtEdges(target);
  for (const [id, { from, to }] of placed) {
    const clip = target.clips[id] as ClipState;
    const start = clipStart(clip);
    if (clip.source.kind === "caption") warpWords(draft, timeline, clip, warp, from);
    const duration = subtract(to, from);
    if (compare(duration, parseTime(clip.duration)) !== 0) {
      const now = timelineOf(draft, timeline).clips[id] as ClipState;
      const span = { from: start, to: add(start, duration) };
      trimClip(draft, timeline, now, span, true, joined.get(id) ?? {});
    }
    if (compare(from, start) !== 0) {
      draft.set([...clipPath(timeline, id), "start"], formatTime(from));
    }
  }
}

interface Word {
  readonly text: string;
  readonly time: string;
}

/** Each word goes to where the moment that it was at goes. */
function warpWords(
  draft: Draft,
  timeline: string,
  clip: ClipState,
  warp: Warp,
  newStart: Rational,
): void {
  const offset = clipOffset(clip);
  const start = clipStart(clip);
  const warped = <T>(source: T): T => {
    const { words } = (source ?? {}) as { readonly words?: readonly Word[] };
    if (!Array.isArray(words)) return source;
    const next = (words as readonly Word[]).map((word) => {
      const moment = add(start, subtract(parseTime(word.time), offset));
      const time = add(subtract(warp.exact(moment), newStart), offset);
      return { ...word, time: formatTime(most(time, ZERO)) };
    });
    return { ...source, words: next };
  };
  const source = warped(clip.source);
  if (source !== clip.source) draft.set([...clipPath(timeline, clip.id), "source"], source);
  forEachOverride(draft, timeline, clip.id, (changes, path) => {
    if (!changes.source) return;
    const { value, base } = changes.source;
    const next = { value: warped(value), ...(base !== undefined && { base: warped(base) }) };
    if (next.value !== value || next.base !== base) draft.set([...path, "source"], next);
  });
}

/** Where a timeline ends under a warp of all of it. */
export const warpedLength = (timeline: TimelineState, warp: Warp): Rational =>
  warp.at(timelineLength(timeline));

/**
 * Sections and markers under a warp: the bounds of sections and the times of markers go where those
 * moments go. A section that nothing is left of goes, all but one; one without a duration ends where
 * the last clip does by itself, and stays. A marker always stays.
 */
export function warpSections(draft: Draft, timeline: string, warp: Warp, frame: Rational): void {
  const target = timelineOf(draft, timeline);
  const resized = new Map<string, Rational>();
  const removed: string[] = [];
  const sections = placedSections(target);
  let kept = 0;
  sections.forEach(({ id, start, end, duration, follows }, index) => {
    if (follows) return;
    const next = subtract(warp.at(end), warp.at(start));
    if (compare(next, ZERO) <= 0 && (kept > 0 || index < sections.length - 1)) {
      removed.push(id);
      return;
    }
    kept += 1;
    const length = compare(next, ZERO) <= 0 ? frame : next;
    if (compare(length, duration) !== 0) resized.set(id, length);
  });
  const markers = new Map<string, MarkerShift>();
  for (const marker of Object.values(target.markers)) {
    const was = parseTime(marker.time);
    const time = warp.at(was);
    const length = marker.duration === undefined ? undefined : parseTime(marker.duration);
    const left = length && subtract(warp.at(add(was, length)), time);
    const duration = left && compare(left, ZERO) > 0 ? left : undefined;
    const same =
      compare(time, was) === 0 &&
      (length === undefined || (duration !== undefined && compare(duration, length) === 0));
    if (!same) markers.set(marker.id, { time, duration });
  }
  const plan: GapPlan = { resized, removed, markers };
  applyGapPlan(draft, timeline, plan);
  notesAfterWarp(draft, timeline, (moment) => warp.at(moment));
}
