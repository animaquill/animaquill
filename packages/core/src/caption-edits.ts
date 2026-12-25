import {
  Id,
  TIME_PATTERN,
  Time,
  ZERO,
  add,
  compare,
  divide,
  formatTime,
  multiply,
  newId,
  normalizeTime,
  parseTime,
  rational,
  subtract,
  fromSeconds,
  toSeconds,
  type ClipSource,
  type Rational,
} from "@animaquill/schema";
import { z } from "zod";
import { isCaption } from "./caption-time.ts";
import {
  PieceLinks,
  clearSpans,
  clipPath,
  extendToFit,
  forEachOverride,
  removeClips,
  spanOf,
  splitClip,
  timelineOf,
  trimClip,
  type Span,
} from "./clip-edits.ts";
import type { Draft } from "./draft.ts";
import { fail } from "./failures.ts";
import {
  clipEnd,
  clipOffset,
  clipStart,
  entryOf,
  orderedTracks,
  type ClipState,
  type ProjectState,
  type TimelineState,
} from "./model.ts";
import { deepEqual } from "./patch.ts";
import { oneFrame } from "./ripple-edits.ts";
import { isOneWord, isPause, joinTexts, shareBefore, type SaidWord } from "./text/divide.ts";
import { spokenRanges } from "./text/layout.ts";
import { wordsAfter, wordsLikeOthers } from "./text/moments.ts";
import { newCaptionLook } from "./text/caption-place.ts";
import { captionsOf, readingTime, shortSeconds, spreadOver } from "./text/script.ts";
import { textContentOf } from "./text/source.ts";
import { laterSubtitle, readSubtitles, type Subtitle } from "./text/subtitles.ts";

/*
 * What captions have of their own, for people and AI alike: many at once, cut and merged by what
 * they say, and from files and scripts. A caption is a clip like any other, so everything else is
 * what clips have.
 */

type TextSource = Extract<ClipSource, { kind: "text" }>;

/** How far two captions can run into each other for it to be rounding: they get lined up then. */
const ROUNDING = rational(1n, 20n);
/** How many of the captions that overlap a failure lists. */
const MOST_LISTED = 10;
/** How much of a caption a failure shows. */
const SHOWN = 20;

const Caption = z.strictObject({
  start: Time,
  /** Without it, up to the start of the next one, and the last one as long as reading it takes. */
  end: Time.optional(),
  text: z.string(),
  second: z.string().optional(),
});

export const CaptionAdd = z.strictObject({
  timeline: Id,
  items: z.array(Caption).min(1).max(1000),
  /** Without it, the first track of captions, or a new one where there is none. */
  track: Id.optional(),
  /** What is in that stretch of time on the track goes first. */
  replace: z.boolean().optional(),
});

export const CaptionUpdate = z.strictObject({
  timeline: Id,
  items: z
    .array(
      z.strictObject({
        id: Id,
        text: z.string().optional(),
        /** Empty takes it away. */
        second: z.string().optional(),
        start: Time.optional(),
        end: Time.optional(),
      }),
    )
    .min(1)
    .max(1000)
    .refine((items) => new Set(items.map(({ id }) => id)).size === items.length, {
      message: "同一条字幕只能写一次",
    }),
});

export const CaptionSplit = z.strictObject({
  timeline: Id,
  clip: Id,
  at: Time.optional(),
  /** The last characters before the cut, as the caption has them. */
  after: z.string().min(1).optional(),
});

export const CaptionMerge = z.strictObject({
  timeline: Id,
  clips: z
    .array(Id)
    .min(2)
    .refine((ids) => new Set(ids).size === ids.length, "同一条字幕只能写一次"),
});

export const CaptionShift = z.strictObject({
  timeline: Id,
  track: Id,
  by: z
    .string()
    .regex(TIME_PATTERN, '时间要写成字符串，单位是秒，往前是负数，比如 "-0.5" 或 "1/30"')
    .overwrite(normalizeTime),
  /** Only captions that start from here on. */
  from: Time.optional(),
  /** Only captions that start before this. */
  to: Time.optional(),
});

export const CaptionReplace = z.strictObject({
  timeline: Id,
  find: z.string().min(1),
  with: z.string(),
  /** Without it, every track of captions. */
  track: Id.optional(),
  /** Without it, both. */
  in: z.enum(["text", "second"]).optional(),
});

export const CaptionImport = z.strictObject({
  timeline: Id,
  /** What an SRT or WebVTT file says. */
  text: z.string().min(1).optional(),
  /** Such a file in the folder of the project, by its path: whoever runs this reads it as `text`. */
  file: z.string().min(1).optional(),
  track: Id.optional(),
  /** Where the zero of the file goes. */
  start: Time.optional(),
  bilingual: z.boolean().optional(),
  /** Of `file`, for one that does not show it. */
  encoding: z.string().min(1).optional(),
});

export const CaptionFromScript = z.strictObject({
  timeline: Id,
  text: z.string().regex(/\S/, "文稿是空的"),
  start: Time,
  end: Time,
  track: Id.optional(),
  maxChars: z.number().int().min(4).max(100).optional(),
  /** Whether every other line is the one before it in another language; without it, the text shows. */
  bilingual: z.boolean().optional(),
});

const CaptionsRemoved = { captionsRemoved: z.array(Id).readonly().optional() };

export const CaptionsAdded = z.strictObject({
  track: Id,
  ids: z.array(Id).readonly(),
  ...CaptionsRemoved,
});
export const CaptionsMoved = z.strictObject({ moved: z.array(Id).readonly() });
export const CaptionsChanged = z.strictObject({ changed: z.array(Id).readonly() });
export const CaptionsImported = z.strictObject({
  tracks: z.array(Id).readonly(),
  count: z.number(),
  skipped: z
    .array(z.strictObject({ line: z.number(), why: z.enum(["time", "empty", "backwards"]) }))
    .readonly(),
});
export const CaptionsMade = z.strictObject({ track: Id, count: z.number() });

/** A caption where it is to go, or one that is there already. */
interface Placing {
  /** As a failure names it: the id of a clip, or its place among the parameters. */
  readonly name: string;
  readonly text: string;
  readonly span: Span;
  /** Not of this change: it stays as it is. */
  readonly fixed?: boolean;
}

const saidBy = ({ source }: ClipState): string => {
  const { text } = source as { readonly text?: unknown };
  return typeof text === "string" ? text : "";
};

const shown = (text: string): string => {
  const characters = [...text.replaceAll(/\s+/g, " ")];
  return characters.length > SHOWN
    ? `${characters.slice(0, SHOWN).join("")}…`
    : characters.join("");
};

/**
 * Checks that captions of one track do not overlap, and says all that do. Where it is so little
 * that it is rounding, the one before ends where the next one starts, or the next one starts later
 * when the one before is not of this change. Gives the spans back in the order they came.
 */
function settled(placings: readonly Placing[]): readonly Span[] {
  const spans = placings.map(({ span }) => ({ ...span }));
  const order = placings
    .map((_, index) => index)
    .toSorted((a, b) => compare((spans[a] as Span).from, (spans[b] as Span).from));
  const overlaps: { first: Side; second: Side; by: string }[] = [];
  type Side = { id: string; text: string };
  const side = ({ name, text }: Placing): Side => ({ id: name, text: shown(text) });
  // The one that ends last of those so far.
  let last: number | undefined;
  for (const index of order) {
    const next = spans[index] as Span;
    const before = last === undefined ? undefined : (spans[last] as Span);
    if (last !== undefined && before) {
      const [one, other] = [placings[last] as Placing, placings[index] as Placing];
      const by = subtract(before.to, next.from);
      if (compare(by, ZERO) > 0 && !(one.fixed && other.fixed)) {
        const shorter = { from: before.from, to: next.from };
        const later = { from: before.to, to: next.to };
        const isRounding = compare(by, ROUNDING) <= 0;
        if (isRounding && !one.fixed && compare(shorter.from, shorter.to) < 0) {
          spans[last] = shorter;
        } else if (isRounding && !other.fixed && compare(later.from, later.to) < 0) {
          spans[index] = later;
        } else {
          const most = compare(before.to, next.to) < 0 ? by : subtract(next.to, next.from);
          overlaps.push({ first: side(one), second: side(other), by: shortSeconds(most) });
        }
      }
    }
    const now = spans[index] as Span;
    if (last === undefined || compare(now.to, (spans[last] as Span).to) >= 0) last = index;
  }
  if (overlaps.length > 0) {
    fail("caption-overlap", {
      overlaps: overlaps.slice(0, MOST_LISTED),
      count: overlaps.length,
    });
  }
  return spans;
}

const captionsOn = (timeline: TimelineState, track: string): readonly ClipState[] =>
  Object.values(timeline.clips).filter((clip) => clip.track === track);

const existing = (clip: ClipState): Placing => ({
  name: clip.id,
  text: saidBy(clip),
  span: spanOf(clip),
  fixed: true,
});

/** Checks that a track is there and holds captions. */
function checkCaptionTrack(timeline: TimelineState, id: string): void {
  const track = entryOf(timeline.tracks, id) ?? fail("not-found", { kind: "track", id });
  if (track.kind !== "caption")
    fail("wrong-track", { trackKind: track.kind, holds: "clip", sourceKind: "text" });
}

function captionOf(timeline: TimelineState, id: string): ClipState & { source: TextSource } {
  const clip = entryOf(timeline.clips, id) ?? fail("not-found", { kind: "clip", id });
  if (!isCaption(timeline, clip)) {
    const track = entryOf(timeline.tracks, clip.track);
    fail("wrong-track", {
      trackKind: track?.kind ?? "video",
      holds: "caption",
      sourceKind: clip.source.kind,
    });
  }
  return clip as ClipState & { source: TextSource };
}

/** A new track of captions, in front of everything, with the look that new ones have. */
function addCaptionTrack(draft: Draft, timeline: string): string {
  const id = newId("track");
  const order = (orderedTracks(timelineOf(draft, timeline)).at(-1)?.order ?? -1) + 1;
  const properties = newCaptionLook(draft.state, timelineOf(draft, timeline));
  draft.set(["timelines", timeline, "tracks", id], { id, kind: "caption", order, properties });
  return id;
}

const firstCaptionTrack = (timeline: TimelineState): string | undefined =>
  orderedTracks(timeline).find(({ kind }) => kind === "caption")?.id;

/**
 * Puts captions on a track where they are free to go. `others` are there or were until now, see
 * `wordsLikeOthers`.
 */
function putCaptions(
  draft: Draft,
  timeline: string,
  track: string,
  captions: readonly { readonly text: string; readonly second?: string | undefined }[],
  spans: readonly Span[],
  others: readonly ClipState[],
): readonly string[] {
  const wordsFor = wordsLikeOthers(others);
  let end = ZERO;
  const ids = captions.map(({ text, second }, index) => {
    const { from, to } = spans[index] as Span;
    const id = newId("clip");
    const words = wordsFor(text, toSeconds(subtract(to, from)));
    const source: TextSource = {
      kind: "text",
      text,
      ...(second && { second }),
      ...(words && { words }),
    };
    draft.set(clipPath(timeline, id), {
      id,
      track,
      start: formatTime(from),
      duration: formatTime(subtract(to, from)),
      source,
    });
    if (compare(to, end) > 0) end = to;
    return id;
  });
  extendToFit(draft, timeline, end);
  return ids;
}

export function addCaptions(
  draft: Draft,
  { timeline, items, track: given, replace }: z.output<typeof CaptionAdd>,
): z.output<typeof CaptionsAdded> {
  const target = timelineOf(draft, timeline);
  if (given !== undefined) checkCaptionTrack(target, given);
  const track = given ?? firstCaptionTrack(target);
  const others = track === undefined ? [] : captionsOn(target, track);
  const starts = [
    ...items.map(({ start }) => parseTime(start)),
    ...(replace ? [] : others.map(clipStart)),
  ].toSorted(compare);
  const lastStart = items
    .map(({ start }) => parseTime(start))
    .reduce((a, b) => (compare(a, b) >= 0 ? a : b));
  /** The next moment that something starts at. */
  const after = (moment: Rational): Rational | undefined => {
    let low = 0;
    let high = starts.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (compare(starts[middle] as Rational, moment) > 0) high = middle;
      else low = middle + 1;
    }
    return starts[low];
  };
  const placings = items.map(({ start, end, text, second }, index): Placing => {
    const from = parseTime(start);
    if (end !== undefined && compare(parseTime(end), from) <= 0) {
      fail("invalid-value", { rule: "end-before-start", clip: `items.${index}` });
    }
    const reading = add(from, readingTime(text, second));
    const next = after(from);
    const isLast = compare(from, lastStart) === 0;
    const open = !next || (isLast && compare(reading, next) < 0) ? reading : next;
    return {
      name: `items.${index}`,
      text,
      span: { from, to: end === undefined ? open : parseTime(end) },
    };
  });
  const removed: string[] = [];
  if (replace && track !== undefined) {
    const spans = placings.map(({ span }) => span);
    const from = spans.reduce((a, b) => (compare(a.from, b.from) <= 0 ? a : b)).from;
    const to = spans.reduce((a, b) => (compare(a.to, b.to) >= 0 ? a : b)).to;
    clearSpans(draft, timeline, track, [{ from, to }], new Set(), new PieceLinks());
    const { clips } = timelineOf(draft, timeline);
    removed.push(...others.filter(({ id }) => !entryOf(clips, id)).map(({ id }) => id));
  }
  const stay =
    track === undefined ? [] : captionsOn(timelineOf(draft, timeline), track).map(existing);
  const spans = settled([...placings, ...stay]);
  const home = track ?? addCaptionTrack(draft, timeline);
  const ids = putCaptions(draft, timeline, home, items, spans, others);
  return { track: home, ids, ...(removed.length > 0 && { captionsRemoved: removed }) };
}

/** What a caption says after its texts changed. */
function withTexts(
  state: ProjectState,
  clip: ClipState & { readonly source: TextSource },
  changes: { readonly text?: string | undefined; readonly second?: string | undefined },
): TextSource {
  const { source } = clip;
  const { text, second } = changes;
  const next = { ...source };
  if (second === "") delete next.second;
  else if (second !== undefined) next.second = second;
  if (text === undefined || text === source.text) return next;
  next.text = text;
  if (source.words) {
    const { text: before } = textContentOf(state, clip);
    const from = clipOffset(clip);
    const until = add(from, subtract(clipEnd(clip), clipStart(clip)));
    const words = wordsAfter(before, source.words, text, toSeconds(until), toSeconds(from));
    if (words.length > 0) next.words = [...words];
    else delete next.words;
  }
  return next;
}

export function updateCaptions(
  draft: Draft,
  { timeline, items }: z.output<typeof CaptionUpdate>,
): void {
  const target = timelineOf(draft, timeline);
  const changed = items.map((item, index) => {
    const clip = captionOf(target, item.id);
    const was = spanOf(clip);
    const span = {
      from: item.start === undefined ? was.from : parseTime(item.start),
      to: item.end === undefined ? was.to : parseTime(item.end),
    };
    if (compare(span.to, span.from) <= 0) {
      fail("invalid-value", { rule: "end-before-start", clip: item.id });
    }
    return { item, clip, index, moves: item.start !== undefined || item.end !== undefined, span };
  });
  const listed = new Map(changed.map((change) => [change.item.id, change]));
  // All of them at once, so that two can change places.
  for (const track of new Set(changed.filter(({ moves }) => moves).map(({ clip }) => clip.track))) {
    const placings = captionsOn(target, track).map((clip): Placing => {
      const own = listed.get(clip.id);
      return own?.moves
        ? { name: clip.id, text: own.item.text ?? saidBy(clip), span: own.span }
        : existing(clip);
    });
    settled(placings).forEach((span, index) => {
      const own = listed.get((placings[index] as Placing).name);
      if (own?.moves) own.span = span;
    });
  }
  let end = ZERO;
  for (const { item, clip, moves, span } of changed) {
    if (moves) placeCaption(draft, timeline, clip.id, span);
    // New words get their moments in the time that it has from now on, on the clock of then.
    const placed = captionOf(timelineOf(draft, timeline), clip.id);
    const source = withTexts(draft.state, placed, item);
    if (!deepEqual(source, placed.source))
      draft.set([...clipPath(timeline, clip.id), "source"], source);
    if (moves && compare(span.to, end) > 0) end = span.to;
  }
  extendToFit(draft, timeline, end);
}

/** Puts a caption at another time: as long as before, its words go along; else its edges move. */
function placeCaption(draft: Draft, timeline: string, id: string, span: Span): void {
  const clip = timelineOf(draft, timeline).clips[id] as ClipState;
  const by = subtract(span.from, clipStart(clip));
  const isMove = compare(by, subtract(span.to, clipEnd(clip))) === 0;
  if (!isMove) trimClip(draft, timeline, clip, span, false, {});
  else if (compare(by, ZERO) !== 0)
    draft.set([...clipPath(timeline, id), "start"], formatTime(span.from));
}

const onFrame = (moment: Rational, frame: Rational): Rational => {
  const { n, d } = add(divide(moment, frame), rational(1n, 2n));
  return multiply(rational(n / d), frame);
};

/** The moment to cut a caption at that goes with a place in what it says. */
function momentOf(clip: ClipState & { source: TextSource }, place: number, frame: Rational) {
  const text = clip.source.text as string;
  const { from, to } = spanOf(clip);
  const isInside = (moment: Rational) => compare(moment, from) > 0 && compare(moment, to) < 0;
  const words = clip.source.words ?? [];
  const next = spokenRanges({ text, words }).find(({ start }) => start >= place);
  if (next) {
    const time = parseTime((words[next.index] as SaidWord).time);
    const moment = add(from, subtract(time, clipOffset(clip)));
    if (isInside(moment)) return moment;
  }
  const share = Math.min(0.99, Math.max(0.01, shareBefore(text, place)));
  const moment = add(from, multiply(subtract(to, from), fromSeconds(share)));
  const snapped = onFrame(moment, frame);
  return isInside(snapped) ? snapped : moment;
}

export function splitCaption(
  draft: Draft,
  { timeline, clip: id, at, after }: z.output<typeof CaptionSplit>,
): { readonly id: string } {
  if ((at === undefined) === (after === undefined)) {
    fail("invalid-value", { rule: "one-of", paths: ["at", "after"] });
  }
  const clip = captionOf(timelineOf(draft, timeline), id);
  const right = newId("clip");
  if (at !== undefined) {
    const moment = parseTime(at);
    if (compare(moment, clipStart(clip)) <= 0 || compare(moment, clipEnd(clip)) >= 0) {
      fail("invalid-value", { rule: "cut-outside", clip: id, at });
    }
    splitClip(draft, timeline, clip, moment, right, undefined, "divide");
    return { id: right };
  }
  const { text } = clip.source;
  const found = typeof text === "string" ? text.indexOf(after as string) : -1;
  if (typeof text !== "string" || found < 0) return fail("text-not-found", { find: after ?? "" });
  const place = found + (after as string).length;
  if (text.slice(0, place).trim() === "" || text.slice(place).trim() === "") {
    fail("invalid-value", { rule: "cut-outside", clip: id, at: formatTime(clipEnd(clip)) });
  }
  const moment = momentOf(clip, place, oneFrame(draft));
  splitClip(draft, timeline, clip, moment, right, undefined, "divide", place);
  return { id: right };
}

interface Part {
  readonly clip: ClipState;
  readonly source: TextSource;
}

/** Whether two captions follow each other on one clock, as the halves of one that was cut do. */
function goesOn(before: Part, part: Part): boolean {
  const zero = ({ clip }: Part) => subtract(clipStart(clip), clipOffset(clip));
  return (
    compare(clipEnd(before.clip), clipStart(part.clip)) === 0 &&
    compare(zero(before), zero(part)) === 0
  );
}

/**
 * Whether a caption has its second text only because the one before it was cut: a word that cannot be
 * cut went to both parts whole. They still follow each other on one clock then. A single character
 * can be half of a doubled one, as in 谢谢, so that stays.
 */
function isSecondTwice(parts: readonly Part[], index: number): boolean {
  const [before, part] = [parts[index - 1], parts[index]];
  if (!before || !part) return false;
  const { second } = part.source;
  return (
    typeof second === "string" &&
    second === before.source.second &&
    part.source.text !== before.source.text &&
    goesOn(before, part) &&
    isOneWord(second)
  );
}

/** A word, or pause, with its moment on the clock of the timeline. */
interface Told {
  readonly word: SaidWord;
  readonly at: Rational;
}

/** What is being said at a moment: see `speakingAt`. */
const toldAt = (told: readonly Told[], at: Rational): SaidWord | undefined =>
  told.reduce<Told | undefined>(
    (last, one) =>
      compare(one.at, at) <= 0 && (!last || compare(one.at, last.at) >= 0) ? one : last,
    undefined,
  )?.word;

/** Captions one after another, with those together that are parts of one that was cut. */
function runsOf(parts: readonly Part[]): readonly (readonly Part[])[] {
  const runs: Part[][] = [];
  parts.forEach((part, index) => {
    const before = parts[index - 1];
    if (before && goesOn(before, part)) runs.at(-1)?.push(part);
    else runs.push([part]);
  });
  return runs;
}

/**
 * The words of captions that become one. At every moment the one is lit that was, and none where
 * none was: a caption that was trimmed can have words that are said while it is not there. They go
 * to where it starts or ends, or they would light up in the time of another one, and what is still
 * being said at its end is over with it. The parts of one that was cut have the same time.
 */
function mergedWords(parts: readonly Part[]): readonly Told[] {
  const runs = runsOf(parts).map((run) => {
    const [first, last] = [run[0] as Part, run.at(-1) as Part];
    const told = run.flatMap(({ clip, source }) => {
      const zero = subtract(clipStart(clip), clipOffset(clip));
      return (source.words ?? []).map((word) => ({ word, at: add(zero, parseTime(word.time)) }));
    });
    return { from: clipStart(first.clip), to: clipEnd(last.clip), told };
  });
  const all = runs.flatMap(({ from, to, told }, index) => {
    const next = runs[index + 1];
    const atStart = toldAt(told, from);
    const own = told.flatMap((one): readonly Told[] => {
      const isEarly = index > 0 && compare(one.at, from) < 0;
      const isLate = next !== undefined && compare(one.at, to) > 0;
      if (!isEarly && !isLate) return [one];
      if (isPause(one.word) && one.word !== atStart) return [];
      return [{ ...one, at: isEarly ? from : to }];
    });
    const atEnd = toldAt(own, to);
    if (!next || !atEnd || isPause(atEnd)) return own;
    // The next one can start with a word right away.
    const isOver = compare(to, next.from) < 0 || !toldAt(next.told, next.from);
    return isOver ? [...own, { word: { text: "", time: "0" }, at: to }] : own;
  });
  // One that another comes after at once says nothing: a cut can have left it.
  return all.filter(({ word, at }, index) => {
    const next = all[index + 1];
    return !isPause(word) || !next || compare(next.at, at) !== 0;
  });
}

/** What several captions say, one after the other, on the clock of the first of them. */
function mergedSource(parts: readonly Part[]): TextSource {
  const [first] = parts;
  if (!first) throw new RangeError("Nothing to merge");
  const said = parts.map(({ clip, source }) => {
    if (typeof source.text !== "string" || typeof (source.second ?? "") !== "string") {
      fail("invalid-value", { rule: "linked-text", clip: clip.id });
    }
    return source as TextSource & { readonly text: string; readonly second?: string };
  });
  const zero = subtract(clipStart(first.clip), clipOffset(first.clip));
  const second = said
    .map((source, index) => (isSecondTwice(parts, index) ? "" : (source.second ?? "")))
    .reduce(joinTexts);
  const emphasis = [...new Set(said.flatMap((source) => source.emphasis ?? []))];
  const words = mergedWords(parts).map(({ word, at }) => {
    const time = subtract(at, zero);
    return { ...word, time: formatTime(compare(time, ZERO) < 0 ? ZERO : time) };
  });
  return {
    kind: "text",
    text: said.map(({ text }) => text).reduce(joinTexts),
    ...(second !== "" && { second }),
    ...(emphasis.length > 0 && { emphasis }),
    ...(!words.every(isPause) && { words }),
  };
}

/** What versions say of several captions, as one for the first of them, see `mergeCaptions`. */
function mergeOverrides(
  draft: Draft,
  timeline: string,
  clips: readonly (ClipState & { source: TextSource })[],
  source: TextSource,
): void {
  const [first] = clips as [ClipState];
  const own = new Map<string, Map<string, TextSource>>();
  for (const { id } of clips) {
    forEachOverride(draft, timeline, id, (changes, _path, version) => {
      if (changes.source?.value.kind !== "text") return;
      const said = own.get(version) ?? new Map<string, TextSource>();
      own.set(version, said.set(id, changes.source.value as TextSource));
    });
  }
  for (const [version, said] of own) {
    const parts = clips.map((clip) => ({ clip, source: said.get(clip.id) ?? clip.source }));
    const path = ["timelines", timeline, "overrides", version, "clips", first.id, "source"];
    draft.set(path, { value: mergedSource(parts), base: source });
  }
}

/** Puts captions next to each other on a track together, as the first of them. */
export function mergeCaptions(
  draft: Draft,
  { timeline, clips: ids }: z.output<typeof CaptionMerge>,
): { readonly id: string } {
  const target = timelineOf(draft, timeline);
  const clips = ids
    .map((id) => captionOf(target, id))
    .toSorted((a, b) => compare(clipStart(a), clipStart(b)));
  const [first, last] = [clips[0], clips.at(-1)];
  if (!first || !last) throw new RangeError("Nothing to merge");
  const listed = new Set(ids);
  for (const [index, clip] of clips.entries()) {
    const next = clips[index + 1];
    if (!next) continue;
    const isBetween = (other: ClipState) =>
      !listed.has(other.id) &&
      compare(clipStart(other), clipStart(clip)) > 0 &&
      compare(clipStart(other), clipStart(next)) < 0;
    if (clip.track !== next.track || captionsOn(target, clip.track).some(isBetween)) {
      fail("not-adjacent", { from: clip.id, to: next.id, why: "captions" });
    }
  }
  const source = mergedSource(clips.map((clip) => ({ clip, source: clip.source })));
  const end = clips.map(clipEnd).reduce((a, b) => (compare(a, b) >= 0 ? a : b));
  const path = clipPath(timeline, first.id);
  draft.together(() => {
    mergeOverrides(draft, timeline, clips, source);
    draft.set([...path, "source"], source);
    removeClips(
      draft,
      timeline,
      clips.slice(1).map(({ id }) => id),
    );
    draft.set([...path, "duration"], formatTime(subtract(end, clipStart(first))));
    // It goes out as the last one did.
    if (last.exit !== undefined) draft.set([...path, "exit"], last.exit);
    else if (first.exit !== undefined) draft.delete([...path, "exit"]);
  });
  return { id: first.id };
}

export function shiftCaptions(
  draft: Draft,
  { timeline, track, by, from, to }: z.output<typeof CaptionShift>,
): z.output<typeof CaptionsMoved> {
  const target = timelineOf(draft, timeline);
  checkCaptionTrack(target, track);
  const distance = parseTime(by);
  const all = captionsOn(target, track);
  const isMeant = (clip: ClipState) =>
    (from === undefined || compare(clipStart(clip), parseTime(from)) >= 0) &&
    (to === undefined || compare(clipStart(clip), parseTime(to)) < 0);
  const moving = new Set(all.filter(isMeant).map(({ id }) => id));
  if (compare(distance, ZERO) === 0) return { moved: [] };
  const placings = all.map((clip): Placing => {
    if (!moving.has(clip.id)) return existing(clip);
    const { from: start, to: end } = spanOf(clip);
    const span = { from: add(start, distance), to: add(end, distance) };
    if (compare(span.from, ZERO) < 0) {
      fail("invalid-value", { rule: "before-zero", clip: clip.id });
    }
    return { name: clip.id, text: saidBy(clip), span };
  });
  let end = ZERO;
  settled(placings).forEach((span, index) => {
    const { name } = placings[index] as Placing;
    if (!moving.has(name)) return;
    // First as a whole, then the edge that gets lined up.
    const { from: start, to: until } = (placings[index] as Placing).span;
    placeCaption(draft, timeline, name, { from: start, to: until });
    placeCaption(draft, timeline, name, span);
    if (compare(span.to, end) > 0) end = span.to;
  });
  extendToFit(draft, timeline, end);
  return { moved: [...moving] };
}

/** Every place where something is in a text, one after another. */
function placesOf(text: string, find: string): readonly number[] {
  const places: number[] = [];
  for (let at = text.indexOf(find); at >= 0; at = text.indexOf(find, at + find.length)) {
    places.push(at);
  }
  return places;
}

/** Another text in place of one, where it is in what a caption says; words keep their moments. */
function replacedIn(source: TextSource, find: string, by: string, keys: readonly string[]) {
  const next = { ...source };
  let changed = false;
  if (keys.includes("second") && typeof source.second === "string") {
    if (source.second.includes(find)) {
      changed = true;
      next.second = source.second.replaceAll(find, () => by);
      if (next.second === "") delete next.second;
    }
  }
  const { text, words } = source;
  const places = typeof text === "string" && keys.includes("text") ? placesOf(text, find) : [];
  if (typeof text === "string" && places.length > 0) {
    changed = true;
    const after = text.replaceAll(find, () => by);
    next.text = after;
    if (words) {
      // Where a place in the old text is in the new one. One inside of what went is after it, so
      // that the first word of it has all that came.
      const moved = (at: number) => {
        let shift = 0;
        for (const place of places) {
          if (at <= place) break;
          shift += by.length - find.length;
          if (at < place + find.length) return place + find.length + shift;
        }
        return at + shift;
      };
      const ranges = new Map(spokenRanges({ text, words }).map((range) => [range.index, range]));
      const kept = words.flatMap((word, index) => {
        const range = ranges.get(index);
        if (!range) return isPause(word) ? [word] : [];
        const said = after.slice(moved(range.start), moved(range.end)).trim();
        return said === "" ? [] : [{ ...word, text: said }];
      });
      if (!kept.every(isPause)) next.words = kept;
      else delete next.words;
    }
  }
  if (!changed) return undefined;
  if (source.emphasis) {
    const all = source.emphasis.map((word) => word.replaceAll(find, () => by));
    const emphasis = [...new Set(all)].filter((word) => word !== "");
    if (emphasis.length > 0) next.emphasis = emphasis;
    else delete next.emphasis;
  }
  return next;
}

export function replaceInCaptions(
  draft: Draft,
  { timeline, find, with: by, track, in: where }: z.output<typeof CaptionReplace>,
): z.output<typeof CaptionsChanged> {
  const target = timelineOf(draft, timeline);
  if (track !== undefined) checkCaptionTrack(target, track);
  const changed: string[] = [];
  for (const clip of Object.values(target.clips)) {
    if (!isCaption(target, clip) || (track !== undefined && clip.track !== track)) continue;
    const keys = where === undefined ? ["text", "second"] : [where];
    const source = replacedIn(clip.source as TextSource, find, by, keys);
    if (!source) continue;
    changed.push(clip.id);
    if (!deepEqual(source, clip.source)) {
      draft.set([...clipPath(timeline, clip.id), "source"], source);
    }
  }
  if (changed.length === 0) fail("text-not-found", { find });
  return { changed };
}

/**
 * Subtitles as they fit on tracks: one that runs into another goes to the next track, as people do
 * by hand for two who speak at once. A little too long is rounding, and the first one ends sooner.
 */
function lanesOf(subtitles: readonly Subtitle[]): readonly Subtitle[][] {
  const lanes: Subtitle[][] = [];
  for (const subtitle of subtitles) {
    const free = lanes.find((lane) => {
      const last = lane.at(-1) as Subtitle;
      const by = subtract(last.to, subtitle.from);
      return (
        compare(by, ZERO) <= 0 ||
        (compare(by, ROUNDING) <= 0 && compare(last.from, subtitle.from) < 0)
      );
    });
    if (!free) {
      lanes.push([subtitle]);
      continue;
    }
    const last = free.at(-1) as Subtitle;
    if (compare(last.to, subtitle.from) > 0) {
      free[free.length - 1] = { ...last, to: subtitle.from };
    }
    free.push(subtitle);
  }
  return lanes;
}

const spanOfSubtitle = ({ from, to }: Subtitle): Span => ({ from, to });

export function importCaptions(
  draft: Draft,
  { timeline, text, file, track, start, bilingual }: z.output<typeof CaptionImport>,
): z.output<typeof CaptionsImported> {
  if (text === undefined || file !== undefined) {
    return fail("invalid-value", { rule: "one-of", paths: ["text", "file"] });
  }
  const target = timelineOf(draft, timeline);
  if (track !== undefined) checkCaptionTrack(target, track);
  const { subtitles, skipped } = readSubtitles(text, bilingual);
  if (subtitles.length === 0) fail("not-subtitles", {});
  const later = start === undefined ? ZERO : parseTime(start);
  const lanes = lanesOf(subtitles.map((subtitle) => laterSubtitle(subtitle, later)));
  const tracks: string[] = [];
  /** A track of captions that nothing is in the way on, which none of the others went to. */
  const freeFor = (lane: readonly Subtitle[]) =>
    orderedTracks(target).find(({ id, kind }) => {
      if (kind !== "caption" || id === track || tracks.includes(id)) return false;
      const others = captionsOn(target, id).map(spanOf);
      return !meets([...others, ...lane.map(spanOfSubtitle)]);
    })?.id;
  lanes.forEach((lane, index) => {
    const isGiven = index === 0 && track !== undefined;
    const home = isGiven ? track : (freeFor(lane) ?? addCaptionTrack(draft, timeline));
    tracks.push(home);
    let spans = lane.map(spanOfSubtitle);
    if (isGiven) {
      const own = lane.map((subtitle, place): Placing => ({
        name: `text.${place}`,
        text: subtitle.text,
        span: spanOfSubtitle(subtitle),
      }));
      spans = [...settled([...own, ...captionsOn(target, home).map(existing)])];
    }
    putCaptions(draft, timeline, home, lane, spans, captionsOn(target, home));
  });
  return { tracks, count: subtitles.length, skipped };
}

/** Whether any two of these share a moment. */
function meets(spans: readonly Span[]): boolean {
  const ordered = spans.toSorted((a, b) => compare(a.from, b.from));
  return ordered.some((span, index) => {
    const before = ordered[index - 1];
    return before !== undefined && compare(before.to, span.from) > 0;
  });
}

/** How many characters a caption of a script has at most, in a picture that is wide or high. */
const MOST_WIDE = 18;
const MOST_HIGH = 14;

export function captionsFromScript(
  draft: Draft,
  params: z.output<typeof CaptionFromScript>,
): z.output<typeof CaptionsMade> {
  const { timeline, text, start, end, track: given, maxChars, bilingual } = params;
  const target = timelineOf(draft, timeline);
  const span = { from: parseTime(start), to: parseTime(end) };
  if (compare(span.from, span.to) >= 0) {
    fail("invalid-value", { rule: "range-backwards", path: "end", from: start, to: end });
  }
  if (given !== undefined) checkCaptionTrack(target, given);
  const [format] = draft.state.manifest.formats;
  const isHigh = format !== undefined && format.height > format.width;
  const captions = captionsOf(text, maxChars ?? (isHigh ? MOST_HIGH : MOST_WIDE), bilingual);
  const spans = spreadOver(
    captions.map((caption) => caption.text),
    span,
    oneFrame(draft),
  );
  const track = given ?? firstCaptionTrack(target);
  const own = captions.map((caption, index): Placing => ({
    name: `captions.${index}`,
    text: caption.text,
    span: spans[index] as Span,
  }));
  const stay = track === undefined ? [] : captionsOn(target, track).map(existing);
  const placed = settled([...own, ...stay]);
  const home = track ?? addCaptionTrack(draft, timeline);
  putCaptions(draft, timeline, home, captions, placed, captionsOn(target, home));
  return { track: home, count: captions.length };
}

/**
 * The captions of a timeline as subtitles, for files: those of some tracks, or of all of them. What
 * is hidden or only a sketch is left out, as it is from an export.
 */
export function subtitlesOf(
  state: ProjectState,
  timeline: TimelineState,
  tracks?: readonly string[],
): readonly Subtitle[] {
  const language = state.manifest.languages[0]?.id;
  const strings = language === undefined ? undefined : entryOf(state.locales, language);
  const plain = (text: TextSource["text"] | undefined): string => {
    if (typeof text === "string" || text === undefined) return text ?? "";
    return (strings && entryOf(strings, text.string)?.text) ?? "";
  };
  return Object.values(timeline.clips).flatMap((clip) => {
    if (!isCaption(timeline, clip) || (tracks && !tracks.includes(clip.track))) return [];
    const track = entryOf(timeline.tracks, clip.track);
    if (clip.hidden || clip.draft || (track?.kind === "caption" && track.hidden)) return [];
    const { text, second } = clip.source as TextSource;
    const more = plain(second);
    return [{ ...spanOf(clip), text: plain(text), ...(more !== "" && { second: more }) }];
  });
}
