import {
  clipEnd,
  clipStart,
  isCaption,
  orderedTracks,
  readingSeconds,
  type ClipState,
  type TimelineState,
  type TrackState,
} from "@animaquill/core";
import {
  ZERO,
  add,
  compare,
  multiply,
  rational,
  subtract,
  toSeconds,
  type Rational,
} from "@animaquill/schema";
import type { TFunction } from "i18next";
import type { FrameRate } from "../timeline/frames.ts";
import { hasOwnLook } from "../text/own-look.ts";

/** What people can type in a caption: what it says, and the same in a second language. */
export type Field = "text" | "second";

export interface CaptionTexts {
  readonly text: string;
  readonly second: string;
}

/** One caption in the list, in the order they come. */
export interface CaptionRow extends CaptionTexts {
  /** Of its clip, or one of its own while it is not in the project yet. */
  readonly id: string;
  /** From 1. */
  readonly number: number;
  readonly start: Rational;
  readonly end: Rational;
  /** What it says comes from a table of texts, which is not what this list changes. */
  readonly linked: boolean;
  /** People cannot read it in the time it is there. */
  readonly fast: boolean;
  /** It has a look of its own, and not only that of its track. */
  readonly styled?: boolean;
  /** Not in the project yet: people are typing it, or its font is on the way. */
  readonly fresh?: boolean;
}

export interface Span {
  readonly from: Rational;
  readonly to: Rational;
}

type CaptionTrack = Extract<TrackState, { kind: "caption" }>;

/** The tracks of captions of a timeline, from the top as the timeline shows them. */
export const captionTracksOf = (timeline: TimelineState | undefined): readonly CaptionTrack[] =>
  timeline
    ? orderedTracks(timeline)
        .filter((track): track is CaptionTrack => track.kind === "caption")
        .toReversed()
    : [];

/** What a track of captions is called, by its name or else its number from the bottom. */
export function trackLabel(
  t: TFunction,
  tracks: readonly { readonly id: string; readonly name?: string | undefined }[],
  track: string,
): string {
  const at = tracks.findIndex(({ id }) => id === track);
  return tracks[at]?.name ?? t("captions.trackNumber", { number: tracks.length - at });
}

type Known = Omit<CaptionRow, "number">;

/** Clips never change, only get replaced: what was worked out for one holds as long as it is there. */
const known = new WeakMap<ClipState, Known>();

/** Whether a text is there too short to be read, as the list of problems counts it. */
export const isTooFast = (text: string, { from, to }: Span): boolean =>
  text.trim() !== "" && readingSeconds(text) > toSeconds(subtract(to, from)) + 1e-6;

function readClip(clip: ClipState): Known {
  const before = known.get(clip);
  if (before) return before;
  const { text, second } = clip.source as { readonly text?: unknown; readonly second?: unknown };
  const [start, end] = [clipStart(clip), clipEnd(clip)];
  const said = typeof text === "string" ? text : "";
  const row: Known = {
    id: clip.id,
    start,
    end,
    text: said,
    second: typeof second === "string" ? second : "",
    linked: typeof text !== "string" || (second !== undefined && typeof second !== "string"),
    fast: isTooFast(said, { from: start, to: end }),
    styled: hasOwnLook(clip),
  };
  known.set(clip, row);
  return row;
}

const byStart = (a: Known, b: Known): number =>
  compare(a.start, b.start) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** The captions of a track with those that are still being typed, as the list shows them. */
export function rowsOf(
  timeline: TimelineState | undefined,
  track: string | undefined,
  fresh: readonly Known[] = [],
): readonly CaptionRow[] {
  const clips =
    timeline && track !== undefined
      ? Object.values(timeline.clips)
          .filter((clip) => clip.track === track && isCaption(timeline, clip))
          .map(readClip)
      : [];
  return [...clips, ...fresh]
    .toSorted(byStart)
    .map((row, index) => Object.assign({}, row, { number: index + 1 }));
}

/** The place of the last caption that starts at a moment or before, or -1. */
export function lastBefore(rows: readonly CaptionRow[], moment: Rational): number {
  let low = 0;
  let high = rows.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (compare((rows[middle] as CaptionRow).start, moment) <= 0) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}

/** The caption that shows at a moment. */
export function rowAt(rows: readonly CaptionRow[], moment: Rational): CaptionRow | undefined {
  const row = rows[lastBefore(rows, moment)];
  return row && compare(moment, row.end) < 0 ? row : undefined;
}

/** How long a new caption is at most, when nothing comes after it sooner. */
const LONGEST_NEW = rational(3n);
/** Less room than this between two captions is no place for a new one. */
const SHORTEST_NEW = rational(1n, 2n);

/**
 * Where a new caption goes that people ask for at a moment: there, up to the next one, and three
 * seconds at most. Where one is already, or no room, it goes after that.
 */
export function placeFor(rows: readonly CaptionRow[], moment: Rational): Span {
  let from = compare(moment, ZERO) < 0 ? ZERO : moment;
  for (let index = Math.max(lastBefore(rows, from), 0); index < rows.length; index += 1) {
    const { start, end } = rows[index] as CaptionRow;
    if (compare(end, from) <= 0) continue;
    if (compare(subtract(start, from), SHORTEST_NEW) >= 0) {
      const most = add(from, LONGEST_NEW);
      return { from, to: compare(start, most) < 0 ? start : most };
    }
    from = end;
  }
  return { from, to: add(from, LONGEST_NEW) };
}

/** The first frame that shows a caption: where the playhead goes for it. */
export function firstFrameOf(start: Rational, rate: FrameRate): number {
  const { n, d } = multiply(start, rate.exact);
  return Number(n <= 0n ? 0n : (n + d - 1n) / d);
}

/** The last frame that shows it, plus one: where its end is, counted in frames. */
export const frameOfEnd = (end: Rational, rate: FrameRate): number => firstFrameOf(end, rate);

export interface Match {
  readonly id: string;
  readonly field: Field;
  readonly from: number;
  readonly to: number;
}

/** Where captions say something, one after the other, and to the letter as replacing goes by it. */
export function matchesOf(
  rows: readonly CaptionRow[],
  find: string,
  fields: readonly Field[],
): readonly Match[] {
  if (find === "") return [];
  return rows.flatMap((row) =>
    row.fresh || row.linked
      ? []
      : fields.flatMap((field) => {
          const found: Match[] = [];
          const text = row[field];
          for (let at = text.indexOf(find); at >= 0; at = text.indexOf(find, at + find.length))
            found.push({ id: row.id, field, from: at, to: at + find.length });
          return found;
        }),
  );
}
