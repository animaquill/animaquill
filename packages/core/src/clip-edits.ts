import {
  ZERO,
  add,
  compare,
  effectOfPath,
  formatTime,
  isAnimation,
  joinParts,
  newId,
  parseTime,
  subtract,
  type Overrides,
  type PropertyValue,
  type Rational,
  type Transition,
  toSeconds,
} from "@animaquill/schema";
import { fail, type Draft } from "./draft.ts";
import { named, nameOf } from "./failures.ts";
import { placedJoins, wholeJoin, type WholeJoin } from "./joins.ts";
import {
  clipEnd,
  clipOffset,
  clipStart,
  effectsOf,
  entryOf,
  orderedSections,
  timelineLength,
  type ClipState,
  type TimelineState,
  statedLength,
} from "./model.ts";
import { notesAtCut, notesLater, notesOffClips } from "./note-edits.ts";
import {
  clockRange,
  isEndMoved,
  isTimeless,
  mediaMoment,
  movedKeys,
  settledTime,
  sourceEndOf,
  timeOf,
  withoutUntil,
} from "./clip-time.ts";
import { besideSpan, isCaption, type MomentMap, warpCaption } from "./caption-time.ts";
import { deepEqual } from "./patch.ts";
import { divideText, type Said, type TextCut } from "./text/divide.ts";

interface TextWord {
  readonly text: string;
  readonly time: string;
}

/** A stretch of a timeline. */
export interface Span {
  readonly from: Rational;
  readonly to: Rational;
}

export const timelinePath = (timeline: string) => ["timelines", timeline];
export const clipPath = (timeline: string, clip: string) => ["timelines", timeline, "clips", clip];
export const joinPath = (timeline: string, join: string) => ["timelines", timeline, "joins", join];

export function timelineOf(draft: Draft, id: string): TimelineState {
  return entryOf(draft.state.timelines, id) ?? fail("not-found", { kind: "timeline", id });
}

export const spanOf = (clip: ClipState): Span => ({ from: clipStart(clip), to: clipEnd(clip) });

const clipsOn = (timeline: TimelineState, track: string) =>
  Object.values(timeline.clips).filter((clip) => clip.track === track);

const overlap = (a: Span, b: Span) => compare(a.to, b.from) > 0 && compare(a.from, b.to) < 0;

/** The first of spans in time order that ends after a moment. */
function firstEndingAfter(spans: readonly Span[], moment: Rational): number {
  let low = 0;
  let high = spans.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (compare((spans[middle] as Span).to, moment) > 0) high = middle;
    else low = middle + 1;
  }
  return low;
}

/**
 * The clips of a track that are in the way, each with what it is in the way of. Spans have to be in
 * time order and apart from each other. Moving thousands of clips at once has to stay quick, so
 * this looks at every clip once instead of comparing everything with everything.
 */
function clipsInTheWay(
  timeline: TimelineState,
  track: string,
  spans: readonly Span[],
  moving: ReadonlySet<string>,
): readonly { readonly clip: ClipState; readonly spans: readonly Span[] }[] {
  return clipsOn(timeline, track).flatMap((clip) => {
    if (moving.has(clip.id)) return [];
    const own = spanOf(clip);
    const touched: Span[] = [];
    for (let index = firstEndingAfter(spans, own.from); index < spans.length; index++) {
      const span = spans[index] as Span;
      if (compare(span.from, own.to) >= 0) break;
      touched.push(span);
    }
    return touched.length > 0 ? [{ clip, spans: touched }] : [];
  });
}

/** Two clips cannot share a moment on a track: which one would show? */
export function assertFree(
  timeline: TimelineState,
  track: string,
  spans: readonly Span[],
  moving: ReadonlySet<string>,
): void {
  const inTheWay = clipsInTheWay(timeline, track, spans, moving);
  if (inTheWay.length > 0) fail("overlap", { clips: inTheWay.map(({ clip }) => named(clip)) });
}

/** Takes clips away, and the joins they are a side of: a join goes between two clips or nowhere. */
export function removeClips(draft: Draft, timeline: string, clips: readonly string[]): void {
  const removed = new Set(clips);
  const { joins } = timelineOf(draft, timeline);
  notesOffClips(draft, timeline, removed);
  for (const id of clips) draft.delete(clipPath(timeline, id));
  const freed: (readonly [string, "start" | "end"])[] = [];
  for (const [id, { from, to }] of Object.entries(joins ?? {})) {
    const isSide = (clip: string | undefined) => clip !== undefined && removed.has(clip);
    if (!isSide(from) && !isSide(to)) continue;
    draft.delete(joinPath(timeline, id));
    if (from !== undefined && !isSide(from)) freed.push([from, "end"]);
    if (to !== undefined && !isSide(to)) freed.push([to, "start"]);
  }
  fitFreed(draft, timeline, freed);
}

/**
 * Makes what is at edges of clips fit them again: their transitions, which work again where a join
 * went, and the joins there, see `fitTransitions`. What fits stays as it is.
 */
function fitFreed(
  draft: Draft,
  timeline: string,
  freed: readonly (readonly [string, "start" | "end"])[],
): void {
  for (const [id, moved] of freed) {
    const now = timelineOf(draft, timeline);
    const clip = entryOf(now.clips, id);
    if (!clip) continue;
    const length = subtract(clipEnd(clip), clipStart(clip));
    fitTransitions(draft, timeline, clip, length, moved, joinsAtEdgesOf(now, id));
  }
}

/** A value at another place on the clock of its clip. Only keys have a place. */
export { movedKeys as laterValue } from "./clip-time.ts";

/** Writes the `time` of a clip, or takes it away. */
export function setTime(
  draft: Draft,
  timeline: string,
  clip: ClipState,
  time: ClipState["time"],
): void {
  const path = [...clipPath(timeline, clip.id), "time"];
  if (time !== undefined) draft.set(path, time);
  else if (clip.time !== undefined) draft.delete(path);
}

/**
 * Moves everything on the clock of a clip later. Only needed when a clip grows past the point where
 * its clock reads zero, which is the one thing its clock cannot do by itself. Its media stays where
 * it is, so with a speed the clock reads zero at another moment of it then.
 */
export function moveClockForward(
  draft: Draft,
  timeline: string,
  clip: ClipState,
  by: Rational,
): void {
  draft.note({ kind: "clock", clip: clip.id, by: formatTime(by) });
  notesLater(draft, timeline, clip.id, by);
  const path = clipPath(timeline, clip.id);
  const time = timeOf(clip);
  if (time) {
    const zero = formatTime(mediaMoment(time, subtract(ZERO, by)));
    setTime(draft, timeline, clip, settledTime({ ...time, zero }));
  } else if (!isTimeless(draft.state, clip)) {
    // Only one that starts over has anything before its beginning: the end of its media.
    const zero = formatTime(subtract(ZERO, by));
    setTime(draft, timeline, clip, settledTime({ speed: 1, zero }));
  }
  for (const [name, value] of Object.entries(clip.properties ?? {})) {
    if (isAnimation(value)) draft.set([...path, "properties", name], movedKeys(value, by));
  }
  const { source } = clip;
  if (source.kind === "text" && Array.isArray(source.words)) {
    const words = (source.words as readonly TextWord[]).map((word) => ({
      ...word,
      time: formatTime(add(parseTime(word.time), by)),
    }));
    draft.set([...path, "source"], { ...source, words });
  }
  forEachOverride(draft, timeline, clip.id, (changes, overridePath) => {
    for (const [name, change] of Object.entries(changes.properties ?? {})) {
      const later = (value: PropertyValue | undefined) =>
        value === undefined ? undefined : movedKeys(value, by);
      if (isAnimation(change.value) || (change.base && isAnimation(change.base))) {
        draft.set([...overridePath, "properties", name], {
          value: later(change.value),
          ...(change.base === undefined ? {} : { base: later(change.base) }),
        });
      }
    }
  });
}

/** Kinds of clips that can: an image that moves cannot, but only its file says so. */
export const HAS_NO_BEGINNING = new Set(["color", "image", "text"]);

/** How far a clip that went from one state to the other would have moved its clock forward. */
function movedForward(was: ClipState, now: ClipState): Rational {
  const offset = add(clipOffset(was), subtract(clipStart(now), clipStart(was)));
  const grewPastZero =
    (HAS_NO_BEGINNING.has(now.source.kind) || now.time !== undefined || now.loop === true) &&
    was.duration !== now.duration &&
    compare(offset, ZERO) < 0 &&
    compare(clipOffset(now), ZERO) === 0;
  return grewPastZero ? subtract(ZERO, offset) : ZERO;
}

/**
 * Whether two states of a clip look like its clock moved: by growing past zero, or by taking that
 * back. Only a hint, because a clip can get there in other ways, and its keys stay where they are
 * then. Who has seen it happen knows: see `ClipFact`.
 */
export const looksLikeClockMoved = (was: ClipState, now: ClipState): boolean =>
  compare(movedForward(was, now), ZERO) !== 0 || compare(movedForward(now, was), ZERO) !== 0;

type ClipChanges = NonNullable<Overrides["clips"]>[string];

/** What the versions of a timeline change about a clip. */
export function forEachOverride(
  draft: Draft,
  timeline: string,
  clip: string,
  visit: (changes: ClipChanges, path: readonly string[], version: string) => void,
): void {
  for (const [version, override] of Object.entries(timelineOf(draft, timeline).overrides)) {
    const changes = entryOf(override.clips, clip);
    if (changes) {
      const path = [...timelinePath(timeline), "overrides", version, "clips", clip];
      visit(changes, path, version);
    }
  }
}

/** Takes effects off a clip, with all they took, also in versions. */
export function dropEffects(
  draft: Draft,
  timeline: string,
  clip: ClipState,
  effects: readonly string[],
): void {
  const gone = new Set(effects);
  const isGone = (path: string) => {
    const of = effectOfPath(path);
    return of !== undefined && gone.has(of.effect);
  };
  for (const id of gone) draft.delete([...clipPath(timeline, clip.id), "effects", id]);
  for (const path of Object.keys(clip.properties ?? {})) {
    if (isGone(path)) draft.delete([...clipPath(timeline, clip.id), "properties", path]);
  }
  forEachOverride(draft, timeline, clip.id, (changes, path) => {
    for (const property of Object.keys(changes.properties ?? {})) {
      if (isGone(property)) draft.delete([...path, "properties", property]);
    }
  });
}

/**
 * When the effects of a clip work, after its start moved by `shift` (later for more than zero) and
 * it became `length` long: they stay where they were on the timeline, as far as that is within the
 * clip, the way keys stay with what the clip shows. What works from the start or up to the end of
 * the clip without saying when goes along with it. One that nothing is left of works nowhere: at a
 * trim it stays, with no time at the edge where it went, so that people still find it and can drag
 * it out again; at a cut (`drop`) it goes from the part that it is not in, with what it takes.
 */
export function fitEffects(
  draft: Draft,
  timeline: string,
  id: string,
  shift: Rational,
  length: Rational,
  drop = false,
): void {
  const clip = entryOf(timelineOf(draft, timeline).clips, id);
  if (!clip) return;
  const gone: string[] = [];
  const within = (time: Rational) =>
    compare(time, ZERO) < 0 ? ZERO : compare(time, length) > 0 ? length : time;
  for (const { id: effect, start, end } of effectsOf(clip)) {
    if (start === undefined && end === undefined) continue;
    const from = start === undefined ? undefined : within(subtract(parseTime(start), shift));
    const to = end === undefined ? undefined : within(subtract(parseTime(end), shift));
    if (compare(from ?? ZERO, to ?? length) >= 0 && drop) {
      gone.push(effect);
      continue;
    }
    const path = [...clipPath(timeline, id), "effects", effect];
    const next = {
      start: from === undefined ? undefined : formatTime(from),
      end: to === undefined ? undefined : formatTime(to),
    };
    for (const field of ["start", "end"] as const) {
      const value = next[field];
      if (value === undefined || value === entryOf(clip.effects, effect)?.[field]) continue;
      draft.set([...path, field], value);
    }
  }
  if (gone.length > 0) dropEffects(draft, timeline, clip, gone);
}

export function setOffset(draft: Draft, timeline: string, clip: ClipState, offset: Rational): void {
  const path = [...clipPath(timeline, clip.id), "offset"];
  if (compare(offset, ZERO) !== 0) draft.set(path, formatTime(offset));
  else if (clip.offset !== undefined) draft.delete(path);
}

/** How long a transition is, or undefined when there is none or its length cannot be read. */
function lengthOf(transition: Transition | undefined): Rational | undefined {
  if (transition === undefined) return undefined;
  try {
    return parseTime(transition.duration);
  } catch {
    return undefined;
  }
}

const atMost = (value: Rational, limit: Rational) => (compare(value, limit) > 0 ? limit : value);

/** The transitions at the start and the end of a clip, by the field that holds each. */
export type Edge = "enter" | "exit";

/** Joins at the edges of a clip that stay there through a change, by the edge they win over. */
export type JoinedEdges = Partial<Record<Edge, WholeJoin>>;

/** How much of a clip a join takes, as it says, before anything gets shorter to fit. */
function partIn(join: WholeJoin, clip: string): Rational {
  const [before, after] = joinParts(parseTime(join.transition.duration), join.transition.align);
  return join.from === clip ? before : after;
}

/**
 * Makes a join take no more of a clip than this, where it is around its cut: a join in the middle
 * gets shorter on both sides, so that it stays in the middle. One of no time goes.
 */
function shortenJoin(
  draft: Draft,
  timeline: string,
  join: WholeJoin,
  clip: string,
  length: Rational,
): void {
  if (compare(partIn(join, clip), length) <= 0) return;
  const { align } = join.transition;
  const wanted = align === "before" || align === "after" ? length : add(length, length);
  const path = joinPath(timeline, join.id);
  if (compare(wanted, ZERO) <= 0) draft.delete(path);
  else draft.set([...path, "transition"], { ...join.transition, duration: formatTime(wanted) });
}

/**
 * Shortens the transitions at the edges of a clip that got too short for them, as video editors
 * do: first the one at the edge that moved, then the other one, so that what is left of the clip
 * goes in and out as it did. A transition of no time goes. What fits, or cannot be read, stays as
 * it is. Only the length changes: each is one value, which this writes as a whole. A join that
 * stays at an edge takes it instead of the transition of the clip there, and gets shorter the same
 * way: that transition does nothing while the join is there, so it stays as it is.
 */
export function fitTransitions(
  draft: Draft,
  timeline: string,
  clip: Pick<ClipState, "id" | Edge>,
  duration: Rational,
  moved: "start" | "end",
  joined: JoinedEdges = {},
): void {
  const lengthAt = (edge: Edge) => {
    const join = joined[edge];
    return join ? partIn(join, clip.id) : lengthOf(clip[edge]);
  };
  const enter = lengthAt("enter");
  const exit = lengthAt("exit");
  if (!enter && !exit) return;
  const total = add(enter ?? ZERO, exit ?? ZERO);
  if (compare(total, duration) <= 0) return;
  const [near, far]: [Edge, Edge] = moved === "start" ? ["enter", "exit"] : ["exit", "enter"];
  const lengths: Record<Edge, Rational> = { enter: enter ?? ZERO, exit: exit ?? ZERO };
  const kept = atMost(lengths[far], duration);
  const shortened = { [far]: kept, [near]: atMost(lengths[near], subtract(duration, kept)) };
  const path = clipPath(timeline, clip.id);
  for (const edge of [near, far]) {
    const length = shortened[edge] as Rational;
    if (compare(length, lengths[edge]) === 0) continue;
    const join = joined[edge];
    if (join) {
      shortenJoin(draft, timeline, join, clip.id, length);
      continue;
    }
    const transition = clip[edge];
    if (transition === undefined) continue;
    if (compare(length, ZERO) <= 0) draft.delete([...path, edge]);
    else draft.set([...path, edge], { ...transition, duration: formatTime(length) });
  }
}

/** The joins in effect at the edges of every clip that has one, by clip. */
export function joinsAtEdges(timeline: TimelineState): ReadonlyMap<string, JoinedEdges> {
  const joined = new Map<string, { enter?: WholeJoin; exit?: WholeJoin }>();
  const of = (clip: string) => joined.get(clip) ?? joined.set(clip, {}).get(clip)!;
  for (const { join, place } of placedJoins(timeline).values()) {
    if (place.kind !== "cut") continue;
    of(join.to).enter = join;
    of(join.from).exit = join;
  }
  return joined;
}

/** The joins in effect at the edges of a clip, by the edge they win over. */
export function joinsAtEdgesOf(timeline: TimelineState, clip: string): JoinedEdges {
  const joined: { enter?: WholeJoin; exit?: WholeJoin } = {};
  for (const { join, place } of placedJoins(timeline).values()) {
    if (place.kind !== "cut") continue;
    if (join.to === clip) joined.enter = join;
    if (join.from === clip) joined.exit = join;
  }
  return joined;
}

/**
 * Moves the edges of a clip. Its content stays where it is on the timeline, and so do keys: they are
 * on the clock of the clip, which only has to read differently at the new first frame. Transitions
 * at its edges go along with them, and get shorter when they no longer fit: see `fitTransitions`.
 * A join at an edge that moves no longer has its two clips next to each other, see `followJoins`,
 * unless a ripple brings them together again (`rippling`): then it gets shorter too where needed.
 * An edit that trims several clips next to each other gives the joins at their edges as they were
 * before any of them moved (`joinedBefore`): in between, the two sides of one are apart.
 */
export function trimClip(
  draft: Draft,
  timeline: string,
  clip: ClipState,
  span: Span,
  rippling = false,
  joinedBefore?: JoinedEdges,
): void {
  const path = clipPath(timeline, clip.id);
  const moved = subtract(span.from, clipStart(clip));
  const { enter, exit } = joinedBefore ?? joinsAtEdgesOf(timelineOf(draft, timeline), clip.id);
  const startStays = compare(moved, ZERO) === 0;
  const endStays = compare(span.to, clipEnd(clip)) === 0;
  const joined = {
    ...((startStays || rippling) && enter && { enter }),
    ...((endStays || rippling) && exit && { exit }),
  };
  // Only what changes gets written. Somebody else can move this clip while its end is trimmed.
  if (!startStays) {
    const offset = add(clipOffset(clip), moved);
    const { from } = clockRange(draft.state, clip);
    if (from && compare(offset, from) < 0 && compare(moved, ZERO) < 0) {
      fail("source-start", { clip: clip.id, ...nameOf(clip) });
    }
    if (compare(offset, ZERO) >= 0) {
      setOffset(draft, timeline, clip, offset);
    } else {
      moveClockForward(draft, timeline, clip, subtract(ZERO, offset));
      setOffset(draft, timeline, clip, ZERO);
    }
    draft.set([...path, "start"], formatTime(span.from));
  }
  const length = subtract(span.to, span.from);
  const duration = formatTime(length);
  if (duration !== clip.duration) draft.set([...path, "duration"], duration);
  const now = () => entryOf(timelineOf(draft, timeline).clips, clip.id) as ClipState;
  const { time } = now();
  if (!endStays && time?.until !== undefined) setTime(draft, timeline, now(), withoutUntil(time));
  // A new end is where its code takes it to end as well, see `keepSourceEnd` for cuts.
  if (clip.sourceEnd !== undefined && isEndMoved(draft.state, clip, now())) {
    draft.delete([...path, "sourceEnd"]);
  }
  fitTransitions(draft, timeline, clip, length, startStays ? "end" : "start", joined);
  fitEffects(draft, timeline, clip.id, moved, length);
}

/**
 * Moves a caption to where a map of time takes it, see `warpCaption`, with the words of it and what
 * it shows between its edges at the pace it had. Returns what became of it: one that got shorter
 * than `least` goes, and one that was that short already stays.
 */
export function moveCaption(
  draft: Draft,
  timeline: string,
  clip: ClipState,
  map: MomentMap,
  least: Rational = ZERO,
): "stayed" | "moved" | "resized" | "removed" {
  const { span, source } = warpCaption(clip, map);
  const start = clipStart(clip);
  const length = subtract(span.to, span.from);
  const was = parseTime(clip.duration);
  const resized = compare(length, was) !== 0;
  if (compare(length, was) < 0 && (compare(length, ZERO) <= 0 || compare(length, least) < 0)) {
    removeClips(draft, timeline, [clip.id]);
    return "removed";
  }
  const path = clipPath(timeline, clip.id);
  const said = source(clip.source);
  if (said !== clip.source) draft.set([...path, "source"], said);
  forEachOverride(draft, timeline, clip.id, (changes, overridePath) => {
    if (changes.source === undefined) return;
    const { value, base } = changes.source;
    const next = { value: source(value), ...(base !== undefined && { base: source(base) }) };
    if (next.value !== value || next.base !== base) {
      draft.set([...overridePath, "source"], next);
    }
  });
  const moved = compare(span.from, start) !== 0;
  // Its end first, as it is where it starts: that way its keys stay on its clock. No joins go
  // between captions.
  if (resized) trimClip(draft, timeline, clip, { from: start, to: add(start, length) }, true, {});
  if (moved) draft.set([...path, "start"], formatTime(span.from));
  return resized ? "resized" : moved ? "moved" : "stayed";
}

/** Whether two clips are one after the other on a track, exactly. */
const nextTo = (from: ClipState | undefined, to: ClipState | undefined, track?: string) =>
  from !== undefined &&
  to !== undefined &&
  from.id !== to.id &&
  from.track === to.track &&
  (track === undefined || from.track === track) &&
  compare(clipEnd(from), clipStart(to)) === 0;

/** A join whose clips are next to each other, with them, before a change: see `joinsTogether`. */
export interface TogetherJoin {
  readonly id: string;
  readonly from: string;
  readonly to: string;
}

/**
 * The joins whose clips are next to each other on their track, before a change that can take them
 * apart: what `followJoins` looks at afterwards. A hidden side makes no difference to that.
 */
export function joinsTogether(timeline: TimelineState): readonly TogetherJoin[] {
  const together: TogetherJoin[] = [];
  for (const [id, state] of Object.entries(timeline.joins ?? {})) {
    const join = wholeJoin(id, state);
    const sides = join && [entryOf(timeline.clips, join.from), entryOf(timeline.clips, join.to)];
    if (join && sides && nextTo(sides[0], sides[1], join.track)) {
      together.push({ id, from: join.from, to: join.to });
    }
  }
  return together;
}

/**
 * What a change did to joins whose clips were next to each other: a join goes along while both of
 * them still are, also to another track, and goes in the same step when they no longer are. That
 * can be taken back as a whole. One that went because a clip of it got too short to have any of
 * it, while both are still there, is gone as well. Joins that two windows or a file left between
 * clips that are apart are not about this: they stay as they are, doing nothing, until somebody
 * fixes them. Says which joins went.
 */
export function followJoins(
  draft: Draft,
  timeline: string,
  together: readonly TogetherJoin[],
): readonly string[] {
  const gone: string[] = [];
  // The edges of the clips of each join: one that stays has to fit them as they are now, and where
  // one went, the transitions there work again and have to fit.
  const edges: (readonly [string, "start" | "end"])[] = [];
  for (const { id, from: wasFrom, to: wasTo } of together) {
    const now = timelineOf(draft, timeline);
    const join = wholeJoin(id, entryOf(now.joins, id));
    if (!join) {
      // One that went along with a clip of it is no matter; one that got too short is.
      const sides = [entryOf(now.clips, wasFrom), entryOf(now.clips, wasTo)];
      if (sides[0] && sides[1]) {
        edges.push([wasFrom, "end"], [wasTo, "start"]);
        gone.push(id);
      }
      continue;
    }
    const from = entryOf(now.clips, join.from);
    const to = entryOf(now.clips, join.to);
    if (from) edges.push([from.id, "end"]);
    if (to) edges.push([to.id, "start"]);
    if (from && nextTo(from, to)) {
      if (from.track !== join.track) draft.set([...joinPath(timeline, id), "track"], from.track);
      continue;
    }
    draft.delete(joinPath(timeline, id));
    gone.push(id);
  }
  fitFreed(draft, timeline, edges);
  // Making one edge fit can leave a join on the other edge of a clip without any time, which goes
  // then; the transitions where it was have to fit in turn.
  for (;;) {
    const now = timelineOf(draft, timeline);
    const went = together.filter(
      ({ id, from, to }) =>
        !gone.includes(id) &&
        !entryOf(now.joins, id) &&
        entryOf(now.clips, from) !== undefined &&
        entryOf(now.clips, to) !== undefined,
    );
    if (went.length === 0) return gone;
    gone.push(...went.map(({ id }) => id));
    fitFreed(
      draft,
      timeline,
      went.flatMap(({ from, to }) => [[from, "end"] as const, [to, "start"] as const]),
    );
  }
}

/**
 * After a cut of `was` that left the part `id`: its code goes on taking the clip to end where it
 * did, so that every frame that is left shows what it did, also what comes before an exit. That is
 * the part before the cut, the one after it when the clip goes backwards, and either of one that
 * starts over.
 */
function keepSourceEnd(draft: Draft, timeline: string, was: ClipState, id: string): void {
  const { state } = draft;
  const { kind } = was.source;
  const makesItself = kind === "sound" && statedLength(state, was) === undefined;
  if (kind !== "scene" && !makesItself) return;
  const { sourceEnd: _had, ...part } = entryOf(timelineOf(draft, timeline).clips, id) as ClipState;
  const end = sourceEndOf(state, was);
  if (compare(end, sourceEndOf(state, part)) <= 0) return;
  draft.set([...clipPath(timeline, id), "sourceEnd"], formatTime(end));
}

/**
 * Cuts one clip in two, and returns the id of the part after the cut. Both parts keep all keys: on
 * the clock of the clip they are in the same place as before, so nothing has to be calculated. The
 * part before keeps the transition at the start and the part after the one at the end, each as long
 * as the part can take, and a join from the clip goes from the part after the cut.
 *
 * What a caption says goes to the two parts (`text` "divide"), see `divideText`, also in versions;
 * a title is whole in both ("keep"). Without it, that goes by the track, so that no cut leaves a
 * sentence twice. `place` is where in the text people cut, when they picked that. A caption that
 * was cut goes back to one only as a whole: see `Draft.together`.
 */
export function splitClip(
  draft: Draft,
  timeline: string,
  clip: ClipState,
  at: Rational,
  rightId: string,
  rightLink?: string,
  text: "divide" | "keep" = isCaption(timelineOf(draft, timeline), clip) ? "divide" : "keep",
  place?: number,
): void {
  if (text === "keep") cutInTwo(draft, timeline, clip, at, rightId, rightLink);
  else {
    const before = subtract(at, clipStart(clip));
    const cut = {
      at: add(clipOffset(clip), before),
      share: toSeconds(before) / toSeconds(parseTime(clip.duration)),
      ...(place !== undefined && { place }),
    };
    draft.together(() => cutInTwo(draft, timeline, clip, at, rightId, rightLink, cut));
  }
}

function cutInTwo(
  draft: Draft,
  timeline: string,
  clip: ClipState,
  at: Rational,
  rightId: string,
  rightLink: string | undefined,
  cut?: TextCut,
): void {
  const { enter, exit } = joinsAtEdgesOf(timelineOf(draft, timeline), clip.id);
  const { enter: _enter, offset: _offset, ...rest } = clip;
  const offset = add(clipOffset(clip), subtract(at, clipStart(clip)));
  const parts = cut && divideText(clip.source, cut);
  const rightLength = subtract(clipEnd(clip), at);
  draft.note({ kind: "cut", clip: clip.id, piece: rightId });
  notesAtCut(draft, timeline, clip.id, at, rightId);
  draft.set(clipPath(timeline, rightId), {
    ...rest,
    id: rightId,
    start: formatTime(at),
    duration: formatTime(rightLength),
    offset: formatTime(offset),
    ...(parts && { source: parts[1] }),
    ...(rightLink === undefined ? {} : { link: rightLink }),
  });
  for (const [id, join] of Object.entries(timelineOf(draft, timeline).joins ?? {})) {
    if (join.from === clip.id) draft.set([...joinPath(timeline, id), "from"], rightId);
  }
  const right = { ...rest, id: rightId };
  const leaving = exit && { exit: { ...exit, from: rightId } };
  fitTransitions(draft, timeline, right, rightLength, "start", leaving);
  // What a version changes goes for both parts, apart from where they are.
  forEachOverride(draft, timeline, clip.id, (changes, overridePath, version) => {
    const { start: _start, duration: _duration, offset: _changed, ...shared } = changes;
    if (Object.keys(shared).length === 0) return;
    const target = [...timelinePath(timeline), "overrides", version, "clips", rightId];
    const { source } = shared;
    if (!cut || !source) {
      draft.set(target, shared);
      return;
    }
    // Another language says something else, which gets cut on its own at the same moment.
    const { place: _place, ...elsewhere } = cut;
    const says = (said: Said) => ("text" in said ? said.text : undefined);
    const isSame = deepEqual(says(source.value), says(clip.source));
    const value = divideText(source.value, isSame ? cut : elsewhere);
    const base = source.base && divideText(source.base, cut);
    const of = (side: 0 | 1) => ({ value: value[side], ...(base && { base: base[side] }) });
    draft.set(target, { ...shared, source: of(1) });
    draft.set([...overridePath, "source"], of(0));
  });
  const path = clipPath(timeline, clip.id);
  if (parts && !deepEqual(parts[0], clip.source)) draft.set([...path, "source"], parts[0]);
  const leftLength = subtract(at, clipStart(clip));
  draft.set([...path, "duration"], formatTime(leftLength));
  if (clip.time?.until !== undefined) setTime(draft, timeline, clip, withoutUntil(clip.time));
  keepSourceEnd(draft, timeline, clip, clip.id);
  keepSourceEnd(draft, timeline, clip, rightId);
  if (clip.exit !== undefined) draft.delete([...path, "exit"]);
  const { exit: _exit, ...left } = clip;
  fitTransitions(draft, timeline, left, leftLength, "end", enter && { enter });
  // Each part keeps the effects that work in it, for as much of it as they do.
  fitEffects(draft, timeline, clip.id, ZERO, leftLength, true);
  fitEffects(draft, timeline, rightId, leftLength, rightLength, true);
}

/**
 * The links of the parts after cuts, as `clip.split` gives them: the part before a cut keeps the
 * link of its clip, and when two or more clips of a linked group are cut at the same moment, their
 * parts after it get a new link together, or else all of them would move as one with the parts
 * before. The only clip of its group cut there keeps the link for its part after the cut too: its
 * partners still lie under both parts, and go with them as before. So every cut is counted first
 * (`expect`), and then each part gets its link as it is made (`linkFor`), in one write.
 */
export class PieceLinks {
  readonly #counts = new Map<string, number>();
  readonly #links = new Map<string, string>();

  #key = (link: string, at: Rational) => `${link} ${formatTime(at)}`;

  /** A cut that is to come at `at`, of a clip that has this link. */
  expect(link: string | undefined, at: Rational): void {
    if (link === undefined) return;
    const key = this.#key(link, at);
    this.#counts.set(key, (this.#counts.get(key) ?? 0) + 1);
  }

  /**
   * The link of the part after a cut at `at` of a clip that has this link: a new one shared with
   * the other parts of its group cut there, or else the link of the clip (undefined).
   */
  linkFor(link: string | undefined, at: Rational): string | undefined {
    if (link === undefined) return undefined;
    const key = this.#key(link, at);
    if ((this.#counts.get(key) ?? 0) < 2) return undefined;
    let made = this.#links.get(key);
    if (made === undefined) {
      made = newId("link");
      this.#links.set(key, made);
    }
    return made;
  }
}

/**
 * Counts the cuts that clearing spans of a track would make, see `PieceLinks`. A caption is not
 * cut, see `cutOut`.
 */
export function expectCuts(
  timeline: TimelineState,
  track: string,
  spans: readonly Span[],
  moving: ReadonlySet<string>,
  links: PieceLinks,
): void {
  for (const { clip, spans: touched } of clipsInTheWay(timeline, track, spans, moving)) {
    if (isCaption(timeline, clip)) continue;
    for (const span of touched) expectCut(clip, span, links);
  }
}

/** Counts the cut that taking a span out of a clip would make, if it cuts it in two. */
export function expectCut(clip: ClipState, span: Span, links: PieceLinks): void {
  const { from, to } = spanOf(clip);
  if (compare(from, span.from) < 0 && compare(to, span.to) > 0) links.expect(clip.link, span.to);
}

/** What happened to a clip under a span: it went, it lost an end, or it is two parts now. */
export type CutOut =
  | { readonly kind: "removed" }
  | { readonly kind: "trimmed" }
  | { readonly kind: "split"; readonly piece: string };

/**
 * Takes away the part of a clip under a span. What comes after a cut is not looked at again. The
 * links of parts after a cut go through `links`. A caption that goes on before and after the span
 * is not cut: all of it stays on the side where more of it is.
 */
export function cutOut(
  draft: Draft,
  timeline: string,
  id: string,
  span: Span,
  links: PieceLinks,
): CutOut | undefined {
  const clip = entryOf(timelineOf(draft, timeline).clips, id);
  if (!clip || !overlap(spanOf(clip), span)) return undefined;
  const { from, to } = spanOf(clip);
  const before = compare(from, span.from) < 0;
  const after = compare(to, span.to) > 0;
  if (before && after && isCaption(timelineOf(draft, timeline), clip)) {
    moveCaption(draft, timeline, clip, besideSpan(clip, span));
  } else if (before && after) {
    const piece = newId("clip");
    splitClip(draft, timeline, clip, span.to, piece, links.linkFor(clip.link, span.to));
    const left = entryOf(timelineOf(draft, timeline).clips, id) as ClipState;
    trimClip(draft, timeline, left, { from, to: span.from });
    keepSourceEnd(draft, timeline, clip, id);
    return { kind: "split", piece };
  } else if (before) {
    trimClip(draft, timeline, clip, { from, to: span.from });
    keepSourceEnd(draft, timeline, clip, id);
  } else if (after) {
    trimClip(draft, timeline, clip, { from: span.to, to });
    keepSourceEnd(draft, timeline, clip, id);
  } else {
    removeClips(draft, timeline, [id]);
    return { kind: "removed" };
  }
  return { kind: "trimmed" };
}

/**
 * Makes room on a track, the way dropping clips does in an editor: what is under them goes. A clip
 * can be under several of them. From the last one back, what stays keeps its id. The parts after
 * cuts get their links from `links`, which has to have counted them all first: see `expectCuts`.
 */
export function clearSpans(
  draft: Draft,
  timeline: string,
  track: string,
  spans: readonly Span[],
  moving: ReadonlySet<string>,
  links: PieceLinks,
): void {
  for (const { clip, spans: touched } of clipsInTheWay(
    timelineOf(draft, timeline),
    track,
    spans,
    moving,
  )) {
    for (const span of touched.toReversed()) cutOut(draft, timeline, clip.id, span, links);
  }
}

/**
 * A timeline is as long as its sections, so something placed past the end makes the last longer,
 * unless that is as long as what is on it anyway.
 */
export function extendToFit(draft: Draft, timeline: string, end: Rational): void {
  const target = timelineOf(draft, timeline);
  const last = orderedSections(target).at(-1);
  if (last?.duration === undefined) return;
  const missing = subtract(end, timelineLength(target));
  if (compare(missing, ZERO) <= 0) return;
  const path = [...timelinePath(timeline), "sections", last.id, "duration"];
  draft.follow(path, formatTime(add(parseTime(last.duration), missing)));
}
