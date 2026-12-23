import {
  Id,
  NOTE_LIMITS,
  PropertyPath,
  Time,
  ZERO,
  add,
  compare,
  formatTime,
  newId,
  parseTime,
  subtract,
  type ClipTime,
  type Notes,
  type Rational,
} from "@animaquill/schema";
import { z } from "zod";
import { isTurned, mediaMoment, retimedClock } from "./clip-time.ts";
import { fail, type ClipFact, type Draft } from "./draft.ts";
import { joinsInEffect, partsOf } from "./joins.ts";
import {
  clipEnd,
  clipOffset,
  clipStart,
  entryOf,
  timelineLength,
  type ClipState,
  type ProjectState,
  type TimelineState,
} from "./model.ts";
import { deepEqual } from "./patch.ts";
import { USER } from "./origin.ts";
import { stageOf, type Point, type Rect } from "./view.ts";

/**
 * Notes: what people point at and ask for, and what AI asks people. A note on clips keeps its time
 * on the clock of the first one, as keyframes do, so moving and trimming that clip need nothing here.
 * Cutting a clip, taking it away, moving its clock, its speed and moving the timeline do: each edit of clips
 * calls what is here where it happens, so that a batch of several goes in the order it ran.
 */

export type Note = Notes["notes"][number];
export type NoteTarget = NonNullable<Note["targets"]>[number];

/** Where a note is: its times are on the clock of the first of its targets, where it has some. */
export type NotePosition = Pick<Note, "time" | "end" | "targets">;

/** A time on a timeline, read; nothing for what another page or a file left that is no time. */
export function read<T>(value: () => T): T | undefined {
  try {
    return value();
  } catch {
    return undefined;
  }
}

/** The clip that the time of a note is on the clock of. */
export const anchorOf = (note: NotePosition): string | undefined => note.targets?.[0]?.clip;

/** Where on a timeline the clock of a clip reads this. */
const momentAt = (clip: ClipState, clock: Rational): Rational =>
  add(clipStart(clip), subtract(clock, clipOffset(clip)));

/** What the clock of a clip reads at a moment, which is kept within the clip. */
export function clockAt(clip: ClipState, moment: Rational): Rational {
  const [start, end] = [clipStart(clip), clipEnd(clip)];
  const within = compare(moment, start) < 0 ? start : compare(moment, end) > 0 ? end : moment;
  return add(clipOffset(clip), subtract(within, start));
}

/** Where a note is on its timeline. */
export interface NotePlace {
  readonly time: Rational;
  readonly end?: Rational;
  /** The clip its time goes by shows then: not where that part was trimmed away. */
  readonly shown: boolean;
}

/** Where a note is on its timeline; nothing where the clip it is on is not there. */
export function placeOfNote(
  state: ProjectState,
  note: NotePosition & Pick<Note, "timeline">,
): NotePlace | undefined {
  const timeline = entryOf(state.timelines, note.timeline);
  return timeline && placeOn(timeline, note);
}

function placeOn(timeline: TimelineState, note: NotePosition): NotePlace | undefined {
  return read(() => {
    const time = parseTime(note.time);
    const end = note.end === undefined ? undefined : parseTime(note.end);
    const anchor = anchorOf(note);
    if (anchor === undefined) return { time, ...(end && { end }), shown: true };
    const clip = entryOf(timeline.clips, anchor);
    if (!clip) return undefined;
    const at = momentAt(clip, time);
    const until = end && momentAt(clip, end);
    const shown = compare(at, clipEnd(clip)) <= 0 && compare(until ?? at, clipStart(clip)) >= 0;
    return { time: at, ...(until && { end: until }), shown };
  });
}

type NotesState = NonNullable<ProjectState["notes"]>;
const NONE: readonly Note[] = [];
const byClip = new WeakMap<NotesState, ReadonlyMap<string, readonly Note[]>>();

/** The notes that point at a clip: gathered once for a state, as an edit asks for each clip. */
function notesOn(state: ProjectState, timeline: string, clip: string): readonly Note[] {
  const { notes } = state;
  if (!notes) return NONE;
  let found = byClip.get(notes);
  if (!found) {
    const made = new Map<string, Note[]>();
    for (const note of Object.values(notes)) {
      for (const target of new Set((note.targets ?? []).map((each) => each.clip))) {
        const key = `${note.timeline}\n${target}`;
        const list = made.get(key);
        if (list) list.push(note);
        else made.set(key, [note]);
      }
    }
    byClip.set(notes, made);
    found = made;
  }
  return found.get(`${timeline}\n${clip}`) ?? NONE;
}

const notePath = (id: string) => ["notes", id];

export function write(draft: Draft, note: Note): void {
  if (deepEqual(entryOf(draft.state.notes, note.id), note)) return;
  draft.carry(() => draft.set(notePath(note.id), note));
}

/** A note with other times and targets: none of them for a note about a moment of the timeline. */
export function placed(
  { time: _time, end: _end, targets: _targets, ...rest }: Note,
  time: Rational,
  end: Rational | undefined,
  targets: readonly NoteTarget[],
): Note {
  return {
    ...rest,
    time: formatTime(time),
    ...(end && compare(end, time) > 0 && { end: formatTime(end) }),
    ...(targets.length > 0 && { targets: [...targets] }),
  };
}

const pointedTo = (note: Note, from: string, to: string): Note => ({
  ...note,
  targets: (note.targets ?? []).map((target) =>
    target.clip === from ? { ...target, clip: to } : target,
  ),
});

/**
 * A clip is about to be cut at a moment: notes from there on go with the part after the cut, whose
 * clock goes on where that of the clip was.
 */
export function notesAtCut(
  draft: Draft,
  timeline: string,
  clip: string,
  at: Rational,
  piece: string,
): void {
  for (const note of notesOn(draft.state, timeline, clip)) {
    const place = placeOfNote(draft.state, note);
    if (place && compare(place.time, at) >= 0) write(draft, pointedTo(note, clip, piece));
  }
}

function later(note: Note, by: Rational): Note {
  const moved = (time: string) => {
    const next = add(parseTime(time), by);
    return next.n < 0n ? "0" : formatTime(next);
  };
  return { ...note, time: moved(note.time), ...(note.end && { end: moved(note.end) }) };
}

/** Everything on the clock of a clip moves by this, and so do the notes that go by it. */
export function notesLater(draft: Draft, timeline: string, clip: string, by: Rational): void {
  for (const note of notesOn(draft.state, timeline, clip)) {
    const next = anchorOf(note) === clip ? read(() => later(note, by)) : undefined;
    if (next) write(draft, next);
  }
}

function retimed(note: Note, from: ClipTime | undefined, to: ClipTime | undefined): Note {
  const moved = (time: string) => {
    const next = retimedClock(parseTime(time), from, to);
    return next.n < 0n ? ZERO : next;
  };
  const [start, end] = [moved(note.time), note.end === undefined ? undefined : moved(note.end)];
  const targets = note.targets ?? [];
  // Backwards what was the end comes first.
  return end && isTurned(from, to)
    ? placed(note, end, start, targets)
    : placed(note, start, end, targets);
}

/**
 * A clip got another speed, and is there with it already: the notes that go by its clock stay with
 * what it shows. Its end is on a frame, so one at the very end goes to where that is now.
 */
export function notesRetimed(draft: Draft, timeline: string, was: ClipState): void {
  const clip = entryOf(entryOf(draft.state.timelines, timeline)?.clips ?? {}, was.id);
  if (!clip) return;
  const endOf = (each: ClipState) => add(clipOffset(each), parseTime(each.duration));
  const [last, end] = [endOf(was), endOf(clip)];
  for (const note of notesOn(draft.state, timeline, was.id)) {
    if (anchorOf(note) !== was.id) continue;
    const next = read(() => {
      const moved = retimed(note, was.time, clip.time);
      const within = (before: string, now: string) =>
        compare(parseTime(before), last) <= 0 && compare(parseTime(now), end) > 0
          ? end
          : parseTime(now);
      const until = note.end && moved.end ? within(note.end, moved.end) : undefined;
      return placed(moved, within(note.time, moved.time), until, moved.targets ?? []);
    });
    if (next) write(draft, next);
  }
}

/**
 * A note without the clips that go, as they were on `was`: on the next clip it points at, at the
 * same moment, or without any, about the moment where its clip started, which is where the cut is
 * once a ripple closes the gap.
 */
function withoutClips(
  note: Note,
  gone: ReadonlySet<string>,
  was: TimelineState,
  now: TimelineState,
): Note | undefined {
  const targets = (note.targets ?? []).filter(({ clip }) => !gone.has(clip));
  const anchor = anchorOf(note);
  if (anchor === undefined || !gone.has(anchor)) return { ...note, targets };
  const next = targets[0] && entryOf(now.clips, targets[0].clip);
  return read(() => {
    const place = placeOn(was, note);
    if (next && place) {
      const end = place.end && clockAt(next, place.end);
      return placed(note, clockAt(next, place.time), end, targets);
    }
    const before = entryOf(was.clips, anchor);
    return before && placed(note, clipStart(before), undefined, []);
  });
}

/** Clips are about to go, all at once: the notes on them stay, see `withoutClips`. */
export function notesOffClips(draft: Draft, timeline: string, clips: ReadonlySet<string>): void {
  const now = draft.state.notes && entryOf(draft.state.timelines, timeline);
  if (!now) return;
  const notes = new Set([...clips].flatMap((clip) => notesOn(draft.state, timeline, clip)));
  for (const note of notes) {
    const next = withoutClips(note, clips, now, now);
    if (next) write(draft, next);
  }
}

/**
 * Clips that went came back as others, which is how cutting and pasting works: the notes that were
 * on them go to those, at the same time on their clock. Called for each clip that comes, so it goes
 * by all of them so far.
 */
export function notesToMoved(draft: Draft, timeline: string): void {
  const { before } = draft;
  const was = entryOf(before.timelines, timeline);
  const now = entryOf(draft.state.timelines, timeline);
  if (!before.notes || !was || !now) return;
  const to = new Map(
    (draft.facts ?? []).flatMap((fact) =>
      fact.kind === "moved" ? [[fact.from, fact.to] as const] : [],
    ),
  );
  const notes = new Set([...to.keys()].flatMap((clip) => notesOn(before, timeline, clip)));
  for (const note of notes) {
    const current = entryOf(draft.state.notes, note.id);
    if (!current) continue;
    const found = (note.targets ?? []).flatMap((target) => {
      const clip = entryOf(now.clips, to.get(target.clip) ?? target.clip);
      return clip ? [{ target: { ...target, clip: clip.id }, from: target.clip, clip }] : [];
    });
    const [first] = found;
    if (!first) continue;
    const next = read(() => {
      const targets = found.map(({ target }) => target);
      // The clip the time goes by is here: its clock reads what it did.
      if (first.from === anchorOf(note)) {
        const end = note.end === undefined ? undefined : parseTime(note.end);
        return placed(current, parseTime(note.time), end, targets);
      }
      const place = placeOn(was, note);
      const old = entryOf(was.clips, first.from);
      if (!place || !old) return undefined;
      const end = place.end && clockAt(old, place.end);
      return placed(current, clockAt(old, place.time), end, targets);
    });
    if (next) write(draft, next);
  }
}

/** A note about a moment of its timeline, or a stretch of it. */
export interface TimedNote {
  readonly id: string;
  readonly time: Rational;
  readonly end?: Rational;
}

/** The notes of a timeline that are on no clip, which move with it as its markers do. */
export function timedNotesOn(state: ProjectState, timeline: string): readonly TimedNote[] {
  return Object.values(state.notes ?? {}).flatMap((note) => {
    if (note.timeline !== timeline || anchorOf(note) !== undefined) return [];
    const { id } = note;
    const timed = read(() => ({
      id,
      time: parseTime(note.time),
      ...(note.end !== undefined && { end: parseTime(note.end) }),
    }));
    return timed ? [timed] : [];
  });
}

function shiftNote(draft: Draft, id: string, time: Rational, end: Rational | undefined): void {
  const note = entryOf(draft.state.notes, id);
  if (note) write(draft, placed(note, time, end, []));
}

/**
 * Stretches went out of a timeline, in time order and apart from each other: notes about its moments
 * go back by what went before them, and those in a stretch to where it started. All stretches at
 * once, as there can be thousands of both.
 */
export function notesAfterGaps(
  draft: Draft,
  timeline: string,
  gaps: readonly { readonly from: Rational; readonly to: Rational }[],
): void {
  const [first] = gaps;
  if (!first) return;
  const notes = timedNotesOn(draft.state, timeline);
  if (notes.length === 0) return;
  // How much all stretches before each one take together.
  const before = [ZERO];
  for (const { from, to } of gaps) {
    before.push(add(before.at(-1) as Rational, subtract(to, from)));
  }
  const moved = (time: Rational): Rational => {
    let [low, high] = [0, gaps.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (compare((gaps[middle] as { to: Rational }).to, time) <= 0) low = middle + 1;
      else high = middle;
    }
    const gap = gaps[low];
    const kept = gap && compare(gap.from, time) < 0 ? gap.from : time;
    return subtract(kept, before[low] as Rational);
  };
  for (const { id, time, end } of notes) {
    if (compare(end ?? time, first.from) > 0) shiftNote(draft, id, moved(time), end && moved(end));
  }
}

/** A stretch came into a timeline: notes about its moments make room, as its markers do. */
export function notesAfterRoom(draft: Draft, timeline: string, at: Rational, by: Rational): void {
  for (const { id, time, end } of timedNotesOn(draft.state, timeline)) {
    const starts = compare(time, at) >= 0;
    if (!starts && (end === undefined || compare(end, at) <= 0)) continue;
    shiftNote(draft, id, starts ? add(time, by) : time, end && add(end, by));
  }
}

/** The moments of a timeline went elsewhere: notes about them go along, as its markers do. */
export function notesAfterWarp(
  draft: Draft,
  timeline: string,
  at: (moment: Rational) => Rational,
): void {
  for (const { id, time, end } of timedNotesOn(draft.state, timeline)) {
    shiftNote(draft, id, at(time), end && at(end));
  }
}

/** On what is there in place of a clip that is gone. */
const replaced = (note: Note, from: string, to: string, now: TimelineState): Note =>
  !entryOf(now.clips, from) && entryOf(now.clips, to) ? pointedTo(note, from, to) : note;

/** What clips said about their speed at one point of a change, by id. */
type Speeds = Map<string, ClipTime | undefined>;

/**
 * What happened to a clip, for a note that did not hear of it. `speeds` are those from before that:
 * where the clips are now is after all of the change, and so is how fast they go.
 */
function afterFact(note: Note, fact: ClipFact, now: TimelineState, speeds: Speeds): Note {
  const on = (clip: string) => note.targets?.some((target) => target.clip === clip) === true;
  switch (fact.kind) {
    case "clock":
      return anchorOf(note) === fact.clip ? later(note, parseTime(fact.by)) : note;
    case "cut": {
      const piece = on(fact.clip) ? entryOf(now.clips, fact.piece) : undefined;
      if (!piece) return note;
      // By what is shown, which neither a cut nor a speed changes for either part.
      const anchor = anchorOf(note) as string;
      const second = mediaMoment(speeds.get(anchor), parseTime(note.time));
      const clip = entryOf(now.clips, fact.clip);
      const own = entryOf(now.clips, anchor);
      const place = own && placeOn(now, retimed(note, speeds.get(anchor), own.time));
      const shown =
        anchor === fact.clip
          ? second
          : clip &&
            place &&
            mediaMoment(clip.time, add(clipOffset(clip), subtract(place.time, clipStart(clip))));
      return shown && compare(shown, mediaMoment(piece.time, clipOffset(piece))) >= 0
        ? pointedTo(note, fact.clip, fact.piece)
        : note;
    }
    case "joined":
      return on(fact.piece) ? replaced(note, fact.piece, fact.clip, now) : note;
    case "moved":
      return on(fact.from) ? replaced(note, fact.from, fact.to, now) : note;
    case "retimed":
      return anchorOf(note) === fact.clip ? retimed(note, fact.from, fact.to) : note;
    case "renamed":
      return note;
  }
}

/** Whether a clip shows a second of its media, at its edges too. */
function showsMedia(clip: ClipState, second: Rational): boolean {
  const from = clipOffset(clip);
  const first = mediaMoment(clip.time, from);
  const last = mediaMoment(clip.time, add(from, parseTime(clip.duration)));
  const [low, high] = compare(first, last) <= 0 ? [first, last] : [last, first];
  return compare(low, second) <= 0 && compare(second, high) <= 0;
}

/**
 * Notes when only a part of a change goes back or is done again, which has no facts to say what
 * became of clips: one that the clip it is on no longer shows goes on to the clip that shows it
 * instead since, as the other side of a cut. A cut leaves what is shown as it is, so that tells.
 */
export function followShown(draft: Draft): void {
  const { before, state } = draft;
  for (const note of Object.values(state.notes ?? {})) {
    const anchor = anchorOf(note);
    const was = entryOf(before.timelines, note.timeline);
    const now = entryOf(state.timelines, note.timeline);
    const last = entryOf(before.notes, note.id);
    if (anchor === undefined || !was || !now) continue;
    const next = read(() => {
      const old = last && entryOf(was.clips, anchorOf(last) ?? "");
      if (!old || !showsMedia(old, mediaMoment(old.time, parseTime(last.time)))) return undefined;
      const clip = entryOf(now.clips, anchor);
      const time = parseTime(note.time);
      const second = clip ? mediaMoment(clip.time, time) : time;
      if (clip && showsMedia(clip, second)) return undefined;
      const other = Object.values(now.clips).find((each) => {
        const earlier = entryOf(was.clips, each.id);
        return (
          each.id !== anchor &&
          showsMedia(each, second) &&
          !(earlier && showsMedia(earlier, second)) &&
          deepEqual(each.source, old.source)
        );
      });
      return other && pointedTo(retimed(note, clip?.time, other.time), anchor, other.id);
    });
    if (next) write(draft, next);
  }
}

/**
 * The last look, after all of a change: a note on a clip that the change took away, whichever way
 * it did, stays without it. When a change is taken back (`takenBack` is what that does to clips),
 * notes it had moved are back already (`back`, see `notesBack`); the others hear of it here. A note
 * that pointed at nothing before stays as it is.
 */
export function followNotes(
  draft: Draft,
  takenBack: readonly ClipFact[] = [],
  back: ReadonlySet<string> = new Set(),
): void {
  const { notes } = draft.state;
  if (!notes || draft.steps.length === 0) return;
  const { before } = draft;
  for (const note of Object.values(notes)) {
    if (!note.targets?.length) continue;
    const was = entryOf(before.timelines, note.timeline);
    const now = entryOf(draft.state.timelines, note.timeline);
    if (!was || !now) continue;
    let next = note;
    if (!back.has(note.id) && entryOf(before.notes, note.id)) {
      const speeds: Speeds = new Map(Object.values(was.clips).map(({ id, time }) => [id, time]));
      for (const fact of takenBack) {
        next = read(() => afterFact(next, fact, now, speeds)) ?? next;
        if (fact.kind === "retimed") speeds.set(fact.clip, fact.to);
        else if (fact.kind === "cut") speeds.set(fact.piece, speeds.get(fact.clip));
        else if (fact.kind === "moved") speeds.set(fact.to, speeds.get(fact.from));
      }
    }
    const gone = new Set(
      (next.targets ?? []).flatMap(({ clip }) =>
        !entryOf(now.clips, clip) && entryOf(was.clips, clip) ? [clip] : [],
      ),
    );
    if (gone.size > 0) next = withoutClips(next, gone, was, now) ?? next;
    if (next !== note) write(draft, next);
  }
}

/* What people and AI read of notes. */

const round = (value: number, digits: number) => Number(value.toFixed(digits));

function formatOf(state: ProjectState, id: string | undefined) {
  const { formats } = state.manifest;
  return id === undefined ? formats[0] : formats.find((format) => format.id === id);
}

/** A part of the picture in world units, as fractions of the picture of a format. */
function markOf(state: ProjectState, format: string | undefined, area: Rect) {
  const found = formatOf(state, format);
  if (!found) return fail("not-found", { kind: "format", id: format ?? "" });
  const stage = stageOf(found);
  return {
    type: "area" as const,
    x: round(area.x / stage.width + 0.5, 6),
    y: round(area.y / stage.height + 0.5, 6),
    width: round(area.width / stage.width, 6),
    height: round(area.height / stage.height, 6),
  };
}

/** The part of the picture a note is about, in world units; nothing where it says none. */
export function areaOfNote(state: ProjectState, note: Note): Rect | undefined {
  const area = note.marks?.find((mark) => mark.type === "area");
  const format = formatOf(state, note.format);
  if (!area || !format) return undefined;
  const stage = stageOf(format);
  return {
    x: round((area.x - 0.5) * stage.width, 2),
    y: round((area.y - 0.5) * stage.height, 2),
    width: round(area.width * stage.width, 2),
    height: round(area.height * stage.height, 2),
  };
}

/** What a note says, as the commands take it: seconds of the timeline, world units, objects. */
export interface NoteView {
  readonly id: string;
  readonly status: Note["status"];
  readonly text: string;
  readonly timeline: string;
  /** Where it is on the timeline; not there when the clip it is on is gone. */
  readonly time?: string;
  readonly end?: string;
  /** The clip it is on does not show that moment any more: it was trimmed away. */
  readonly trimmedAway?: true;
  readonly targets?: readonly {
    readonly clip: string;
    readonly object?: string;
    readonly selector?: string | undefined;
    readonly text?: string | undefined;
    readonly name?: string | undefined;
    readonly gone?: true;
  }[];
  readonly area?: Rect;
  readonly arrows?: readonly { readonly from: Point; readonly to: Point }[];
  /** What each stroke drawn by hand goes around. */
  readonly strokes?: readonly Rect[];
  readonly format?: string | undefined;
  readonly language?: string | undefined;
  readonly reply?: string | undefined;
  readonly task?: string | undefined;
  readonly by?: "ai" | undefined;
  readonly createdAt: string;
}

export function noteView(state: ProjectState, note: Note): NoteView {
  const { targets, marks = [], time: _time, end: _end, ...rest } = note;
  const place = placeOfNote(state, note);
  const clips = entryOf(state.timelines, note.timeline)?.clips;
  const format = formatOf(state, note.format);
  const stage = format && stageOf(format);
  const point = ([x, y]: readonly [number, number]): Point => ({
    x: round((x - 0.5) * (stage?.width ?? 1), 2),
    y: round((y - 0.5) * (stage?.height ?? 1), 2),
  });
  const area = areaOfNote(state, note);
  const arrows = marks.flatMap((mark) =>
    mark.type === "arrow" ? [{ from: point(mark.from), to: point(mark.to) }] : [],
  );
  const strokes = marks.flatMap((mark) => {
    if (mark.type !== "stroke" || mark.points.length === 0) return [];
    const points = mark.points.map(point);
    const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
    const least = (values: readonly number[]) => values.reduce((a, b) => Math.min(a, b));
    const most = (values: readonly number[]) => values.reduce((a, b) => Math.max(a, b));
    const [x, y] = [least(xs), least(ys)];
    return [{ x, y, width: round(most(xs) - x, 2), height: round(most(ys) - y, 2) }];
  });
  return {
    ...rest,
    ...(place && { time: formatTime(place.time) }),
    ...(place?.end && { end: formatTime(place.end) }),
    ...(place && !place.shown && { trimmedAway: true }),
    ...(targets?.length && {
      targets: targets.map(({ path, ...target }) => ({
        ...target,
        ...(path !== undefined && { object: path }),
        ...(!(clips && entryOf(clips, target.clip)) && { gone: true as const }),
      })),
    }),
    ...(area && { area }),
    ...(stage && arrows.length > 0 && { arrows }),
    ...(stage && strokes.length > 0 && { strokes }),
  };
}

/* The commands. */

const NoteText = z.string().trim().min(1).max(NOTE_LIMITS.text);

const Targets = z
  .array(
    z.strictObject({
      clip: Id,
      /** An object of the clip, such as "element.title". */
      object: PropertyPath.optional(),
      /** What only the editor knows of an element, as people point at it. */
      selector: z.string().min(1).max(500).optional(),
      text: z.string().max(500).optional(),
      name: z.string().max(200).optional(),
    }),
  )
  .max(NOTE_LIMITS.targets);

const Area = z.strictObject({
  x: z.number(),
  y: z.number(),
  width: z.number().positive(),
  height: z.number().positive(),
});

export const NoteAdd = z.strictObject({
  timeline: Id,
  time: Time,
  end: Time.optional(),
  text: NoteText,
  targets: Targets.optional(),
  area: Area.optional(),
  format: Id.optional(),
});

export const NoteAnswer = z.strictObject({
  note: Id,
  reply: z.string().trim().max(NOTE_LIMITS.reply).optional(),
});

export const NoteUpdate = z.strictObject({
  note: Id,
  changes: z
    .strictObject({
      text: NoteText,
      status: z.enum(["pending", "review", "done"]),
      targets: Targets,
      /** null takes it away. */
      area: Area.nullable(),
    })
    .partial(),
});

export const NoteRemove = z.strictObject({ note: Id });

const noteOf = (draft: Draft, id: string): Note =>
  entryOf(draft.state.notes, id) ?? fail("not-found", { kind: "note", id });

const clipOn = (timeline: TimelineState, id: string): ClipState =>
  entryOf(timeline.clips, id) ?? fail("not-found", { kind: "clip", id });

/** Targets as the format has them: an object has its path, which finds it better than a selector. */
const targetsOf = (timeline: TimelineState, targets: z.output<typeof Targets>): NoteTarget[] =>
  targets.map(({ clip, object, selector, text, name }) => ({
    clip: clipOn(timeline, clip).id,
    ...(object !== undefined ? { path: object } : selector !== undefined && { selector }),
    ...(text !== undefined && { text }),
    ...(name !== undefined && { name }),
  }));

/** When a clip shows, also past its ends for the joins there. */
function shownSpan(timeline: TimelineState, clip: ClipState) {
  let [from, to] = [clipStart(clip), clipEnd(clip)];
  for (const join of joinsInEffect(timeline)) {
    if (join.from.id !== clip.id && join.to.id !== clip.id) continue;
    const [before, after] = partsOf(join);
    if (join.to.id === clip.id) from = subtract(from, before);
    else to = add(to, after);
  }
  return { from, to };
}

/** Writes a note, in seconds of the timeline and world units, which it does not keep it in. */
export function addNote(draft: Draft, params: z.output<typeof NoteAdd>): { id: string } {
  const timeline =
    entryOf(draft.state.timelines, params.timeline) ??
    fail("not-found", { kind: "timeline", id: params.timeline });
  const time = parseTime(params.time);
  const end = params.end === undefined ? undefined : parseTime(params.end);
  const length = timelineLength(timeline);
  if (compare(time, length) > 0) {
    fail("invalid-value", {
      rule: "time-outside",
      path: "time",
      time: params.time,
      length: formatTime(length),
    });
  }
  if (end && compare(end, time) <= 0) {
    fail("invalid-value", {
      rule: "range-backwards",
      path: "end",
      from: params.time,
      to: formatTime(end),
    });
  }
  if (end && compare(end, length) > 0) {
    fail("invalid-value", {
      rule: "range-outside",
      path: "end",
      to: formatTime(end),
      length: formatTime(length),
    });
  }
  const targets = targetsOf(timeline, params.targets ?? []);
  const anchor = targets[0] && clipOn(timeline, targets[0].clip);
  if (anchor) {
    const { from, to } = shownSpan(timeline, anchor);
    if (compare(time, from) < 0 || compare(time, to) > 0) {
      fail("invalid-value", {
        rule: "note-outside",
        clip: anchor.id,
        time: params.time,
        from: formatTime(from),
        to: formatTime(to),
      });
    }
  }
  const format = formatOf(draft.state, params.format);
  if (!format) return fail("not-found", { kind: "format", id: params.format ?? "" });
  const id = newId("note");
  const note = placed(
    {
      id,
      status: "pending",
      text: params.text,
      timeline: params.timeline,
      time: params.time,
      format: format.id,
      ...(params.area && { marks: [markOf(draft.state, format.id, params.area)] }),
      ...(draft.origin !== USER && { by: "ai" as const }),
      createdAt: new Date().toISOString(),
    },
    anchor ? clockAt(anchor, time) : time,
    anchor && end ? clockAt(anchor, end) : end,
    targets,
  );
  draft.set(notePath(id), note);
  return { id };
}

/** Says that a note is done, for people to look at: AI does not decide that it is finished. */
export function answerNote(draft: Draft, { note: id, reply }: z.output<typeof NoteAnswer>): void {
  const note = noteOf(draft, id);
  if (note.status === "done") fail("note-done", { note: id });
  // Each answer writes all of it, also what is there already: taking an earlier one back leaves the
  // later one as it is. What was said to an earlier round is not about this one.
  const at = notePath(id);
  draft.set([...at, "status"], "review");
  if (reply) draft.set([...at, "reply"], reply);
  else draft.delete([...at, "reply"]);
  if (draft.origin.startsWith("ai:")) draft.set([...at, "task"], draft.origin);
  else draft.delete([...at, "task"]);
}

export function updateNote(draft: Draft, { note: id, changes }: z.output<typeof NoteUpdate>): void {
  let note = noteOf(draft, id);
  if (changes.targets) {
    const timeline =
      entryOf(draft.state.timelines, note.timeline) ??
      fail("not-found", { kind: "timeline", id: note.timeline });
    const targets = targetsOf(timeline, changes.targets);
    const anchor = targets[0]?.clip;
    if (anchor !== undefined && anchor === anchorOf(note)) note = { ...note, targets };
    else {
      const clip = anchor === undefined ? undefined : clipOn(timeline, anchor);
      const place = placeOn(timeline, note);
      const time = place?.time ?? (clip ? clipStart(clip) : parseTime(note.time));
      note = placed(
        note,
        clip ? clockAt(clip, time) : time,
        clip && place?.end ? clockAt(clip, place.end) : place?.end,
        targets,
      );
    }
  }
  if (changes.area !== undefined) {
    const others = (note.marks ?? []).filter(({ type }) => type !== "area");
    const area = changes.area ? [markOf(draft.state, note.format, changes.area)] : [];
    const { marks: _marks, ...rest } = note;
    const marks = [...area, ...others];
    note = { ...rest, ...(marks.length > 0 && { marks }) };
  }
  const { text, status } = changes;
  const next: Note = {
    ...note,
    ...(text !== undefined && { text }),
    ...(status !== undefined && { status }),
  };
  if (!deepEqual(entryOf(draft.state.notes, id), next)) draft.set(notePath(id), next);
}

export function removeNote(draft: Draft, { note }: z.output<typeof NoteRemove>): void {
  draft.delete(notePath(noteOf(draft, note).id));
}
