import {
  ZERO,
  add,
  compare,
  formatTime,
  parseTime,
  subtract,
  type Rational,
} from "@animaquill/schema";
import type { Span } from "./clip-edits.ts";
import {
  clipEnd,
  clipOffset,
  clipStart,
  entryOf,
  type ClipState,
  type TimelineState,
} from "./model.ts";
import { styledBy } from "./text/inherit.ts";

/*
 * What edits of other clips do to captions: they go along with time. A caption is never cut in two
 * and never copied by such an edit, since then a sentence would be there twice, and it is never in
 * the way of one. So every such edit is one function from old moments of the timeline to new ones,
 * which never goes backwards, and a caption starts and ends where its start and end go.
 */

/** Where a moment of the timeline goes. A later one never goes before an earlier one. */
export type MomentMap = (moment: Rational) => Rational;

/** Whether a clip goes by these rules: a text on a track of captions. A title on another does not. */
export const isCaption = (timeline: TimelineState, clip: ClipState): boolean =>
  styledBy(clip, entryOf(timeline.tracks, clip.track)) !== undefined;

interface Word {
  readonly text: string;
  readonly time: string;
}

/** Where a caption goes, and what goes along with it. */
export interface WarpedCaption {
  readonly span: Span;
  /**
   * What the caption says, with each word at the moment where its moment goes. The same object when
   * no word moves on its clock. For what versions say as well.
   */
  readonly source: <T>(source: T) => T;
}

/** Where a map of time takes a caption. Its clock keeps what it reads where the caption starts. */
export function warpCaption(clip: ClipState, map: MomentMap): WarpedCaption {
  const start = clipStart(clip);
  const offset = clipOffset(clip);
  const span = { from: map(start), to: map(clipEnd(clip)) };
  const source = <T>(said: T): T => {
    const { words } = (said ?? {}) as { readonly words?: readonly Word[] };
    if (!Array.isArray(words)) return said;
    let same = true;
    const next = (words as readonly Word[]).map((word) => {
      const moment = add(start, subtract(parseTime(word.time), offset));
      const moved = add(subtract(map(moment), span.from), offset);
      const time = formatTime(compare(moved, ZERO) < 0 ? ZERO : moved);
      if (time === word.time) return word;
      same = false;
      return { ...word, time };
    });
    return same ? said : { ...said, words: next };
  };
  return { span, source };
}

/** Where moments go when stretches are taken out, which are in time order and apart. */
export function takingOut(gaps: readonly Span[]): MomentMap {
  const before: Rational[] = [];
  let total = ZERO;
  for (const { from, to } of gaps) {
    before.push(total);
    total = add(total, subtract(to, from));
  }
  return (moment) => {
    let low = 0;
    let high = gaps.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (compare((gaps[middle] as Span).to, moment) > 0) high = middle;
      else low = middle + 1;
    }
    const gap = gaps[low];
    const inside = gap !== undefined && compare(gap.from, moment) < 0;
    return subtract(inside ? gap.from : moment, before[low] ?? total);
  };
}

/**
 * Where the moments of a caption across a moment go when a stretch of `length` is put in there: the
 * part on the side that it is on for less time goes, so that the caption is not in two places.
 */
export function aroundRoom(clip: ClipState, at: Rational, length: Rational): MomentMap {
  const beside = besideSpan(clip, { from: at, to: at });
  const isAfter = compare(beside(clipStart(clip)), at) >= 0;
  return isAfter ? (moment) => add(beside(moment), length) : beside;
}

/** Whether an edit left too little of a caption to keep: one that was that short already stays. */
export function isCaptionGone(was: Rational, length: Rational, least: Rational): boolean {
  if (compare(length, was) >= 0) return false;
  if (compare(length, ZERO) <= 0) return true;
  return compare(was, least) >= 0 && compare(length, least) < 0;
}

/**
 * Where a caption goes when a stretch of `length` is put into the timeline at `at`, as `openRoom`
 * does it: for showing it before it is written.
 */
export function captionWithRoom(clip: ClipState, at: Rational, length: Rational): WarpedCaption {
  if (compare(clipEnd(clip), at) <= 0) return warpCaption(clip, (moment) => moment);
  if (compare(clipStart(clip), at) >= 0) return warpCaption(clip, (moment) => add(moment, length));
  return warpCaption(clip, aroundRoom(clip, at, length));
}

/**
 * Where a caption goes when a stretch is taken out of the timeline, as `closeRoom` does it, or
 * nothing when less than `least`, a frame, is left of it: for showing it before it is written.
 */
export function captionWithoutSpan(
  clip: ClipState,
  gap: Span,
  least: Rational,
): WarpedCaption | undefined {
  const warped = warpCaption(clip, takingOut([gap]));
  const { from, to } = warped.span;
  return isCaptionGone(parseTime(clip.duration), subtract(to, from), least) ? undefined : warped;
}

/**
 * Where the moments of a caption across a stretch go that it cannot be in: all of it goes to the
 * side that it is on for longer, or before it when both are as long.
 */
export function besideSpan(clip: ClipState, { from, to }: Span): MomentMap {
  const before = subtract(from, clipStart(clip));
  const after = subtract(clipEnd(clip), to);
  if (compare(before, after) >= 0) return (moment) => (compare(moment, from) > 0 ? from : moment);
  return (moment) => (compare(moment, to) < 0 ? to : moment);
}
