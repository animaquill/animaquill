import {
  Duration,
  Id,
  JOIN_ALIGNS,
  Join,
  TransitionCurve,
  TransitionShape,
  ZERO,
  compare,
  findTransition,
  formatTime,
  isSupported,
  mediaOfTrack,
  newId,
  parseTime,
  builtInTransition,
  transitionValueIssues,
  type JoinAlign,
  type Rational,
  type TransitionSpec,
} from "@animaquill/schema";
import { z } from "zod";
import { joinPath, timelineOf } from "./clip-edits.ts";
import { fail, type Draft } from "./draft.ts";
import { formatFailure } from "./failures.ts";
import {
  chooseAlign,
  joinFits,
  joinedEndsOf,
  longestJoin,
  placedJoins,
  wholeJoin,
  type JoinedEnds,
} from "./joins.ts";
import {
  clipEnd,
  clipStart,
  entryOf,
  type ClipState,
  type JoinTransition,
  type TimelineState,
  type TrackState,
} from "./model.ts";
import { deepEqual } from "./patch.ts";
import { atItsSpeed } from "./transition-speed.ts";

/**
 * The commands of joins, the transitions on the cut between two clips that follow each other on a
 * track. A join is one value apart from where it is, see `JoinState`: what it is, how long it
 * takes, how it goes and where around the cut. What a command checks is only what it changes, so
 * that a join that a file left wrong can always get another length, or go.
 */

const Align = z.enum(JOIN_ALIGNS);

/** Puts a join on the cut between two clips. What it is goes as in a file, see the project format. */
export const JoinAdd = TransitionShape.extend({
  timeline: Id,
  id: Id.optional(),
  from: Id,
  to: Id,
  /** Without it the transition takes as long as it says it does, or as long as fits, if less. */
  duration: Duration.optional(),
  /** Without it the editor picks by what the clips have past the cut. */
  align: Align.optional(),
  /**
   * It is a copy of a join that was there, which comes along with copies of its clips: it comes as
   * it was, also when this editor does not do it yet, and gets shorter where it does not fit, as
   * copied transitions at the edges of clips do. Where there is no room for it at all, or the cut
   * has a join already, it stays out instead of stopping everything else. Only for what people
   * paste, see `hiddenParams`.
   */
  copied: z.boolean().optional(),
});

/**
 * Changes a join. Naming what it is takes the place of all of that: one that is a `type` becomes
 * another `type`, and what it set for its properties goes, unless `values` comes along. `values`
 * is all of them at once: what it leaves out is the default. Null takes a field away.
 */
export const JoinUpdate = z.strictObject({
  timeline: Id,
  join: Id,
  changes: TransitionShape.partial().extend({
    curve: TransitionCurve.nullable().optional(),
    align: Align.nullable().optional(),
    values: TransitionShape.shape.values.unwrap().nullable().optional(),
  }),
});

/** Takes joins away. That always works, also for what only some of one is left of. */
export const JoinRemove = z.strictObject({ timeline: Id, joins: z.array(Id).min(1) });

/** What a join is, checked: one thing it names, a length and a speed curve the format has. */
function checked(join: Record<string, unknown>): JoinTransition {
  const result = Join.safeParse(join);
  if (!result.success) formatFailure(result.error);
  const { id: _id, from: _from, to: _to, values, ...transition } = result.data as Join;
  // Nothing set is what it is without saying so.
  return values && Object.keys(values).length > 0 ? { ...transition, values } : transition;
}

/** Only video and audio tracks have joins. */
function checkTrack(track: TrackState): void {
  if (track.kind === "caption") fail("wrong-track", { trackKind: track.kind, holds: "join" });
}

/**
 * A join that comes to a cut has to be one that this editor does there, so that it does it, and
 * what it sets has to be what it has.
 */
function checkDone(track: TrackState, transition: JoinTransition): void {
  checkTrack(track);
  const media = mediaOfTrack(track.kind);
  const found = findTransition(transition, media, "join");
  if (found.kind === "missing") fail("transition-missing", { why: found.why });
  else if (!isSupported(found, media, "join")) {
    fail("transition-unsupported", { type: found.type, media, use: "join" });
  } else checkValues(found.spec, found.type, transition.values);
}

/** What a transition sets for its properties has to be what they can take, see the format. */
export function checkValues(
  spec: TransitionSpec,
  type: string,
  values: Readonly<Record<string, unknown>> | undefined,
): void {
  const [issue] = transitionValueIssues(spec, type, values);
  if (issue !== undefined) fail("invalid-value", issue);
}

/** How long a transition is when it is put somewhere, as it says itself. */
function defaultLength(track: TrackState, transition: Record<string, unknown>): Rational {
  const { type } = transition as { readonly type?: string };
  const spec = builtInTransition(mediaOfTrack(track.kind), type);
  return parseTime(spec?.duration ?? "0.5");
}

/** The two clips of a cut, as they have to be for a join: on one track, the first ending where the second starts. */
function cutBetween(target: TimelineState, from: string, to: string) {
  const before = entryOf(target.clips, from) ?? fail("not-found", { kind: "clip", id: from });
  const after = entryOf(target.clips, to) ?? fail("not-found", { kind: "clip", id: to });
  if (from === to) fail("invalid-value", { rule: "join-one-clip", clip: from });
  if (before.track !== after.track) fail("not-adjacent", { from, to, why: "tracks" });
  if (compare(clipEnd(before), clipStart(after)) !== 0) {
    fail("not-adjacent", { from, to, why: "gap" });
  }
  return { before, after };
}

/** The join that this cut has already, which is the one there: another one would do nothing. */
function joinOnCut(target: TimelineState, from: ClipState, to: ClipState): string | undefined {
  for (const [id, { join, place }] of placedJoins(target)) {
    const shares = join.from === from.id || join.to === to.id;
    if (shares && (place.kind === "cut" || place.kind === "hidden")) return id;
  }
  return undefined;
}

function checkFits(
  joined: JoinedEnds,
  from: ClipState,
  to: ClipState,
  duration: Rational,
  align: JoinAlign | undefined,
): void {
  if (joinFits(joined, from, to, duration, align)) return;
  const longest = longestJoin(joined, from, to, align);
  fail("transition-too-long", { why: "longest", longest: formatTime(longest) });
}

export function addJoin(draft: Draft, params: z.output<typeof JoinAdd>) {
  const { timeline, id: wanted, from, to, duration, align, copied, ...reference } = params;
  const target = timelineOf(draft, timeline);
  const { before, after } = cutBetween(target, from, to);
  const track =
    entryOf(target.tracks, before.track) ?? fail("not-found", { kind: "track", id: before.track });
  const taken = joinOnCut(target, before, after);
  if (taken !== undefined) {
    if (copied) return { left: "taken" as const };
    fail("join-taken", { join: taken });
  }
  const id = wanted ?? newId("join");
  if (entryOf(target.joins, id)) fail("id-taken", { kind: "join", id, by: "join" });
  const joined = joinedEndsOf(target);
  let length = duration === undefined ? defaultLength(track, reference) : parseTime(duration);
  const place = align ?? chooseAlign(draft.state, before, after, length);
  if (duration === undefined || copied) {
    // What it says it takes, or as much as there is room for.
    const longest = longestJoin(joined, before, after, place);
    if (compare(length, longest) > 0) length = longest;
    if (compare(length, ZERO) <= 0) {
      if (copied) return { left: "no-room" as const };
      fail("transition-too-long", { why: "no-room" });
    }
  }
  const transition = checked({
    id,
    from,
    to,
    ...(copied ? reference : atItsSpeed(reference, mediaOfTrack(track.kind), "join")),
    duration: formatTime(length),
    ...(place === "center" ? {} : { align: place }),
  });
  // A copy is what it was, also what this editor cannot do yet, which the problems then tell.
  if (copied) checkTrack(track);
  else checkDone(track, transition);
  checkFits(joined, before, after, length, place);
  draft.set(joinPath(timeline, id), { track: track.id, from, to, transition });
  return { id, align: place };
}

export function updateJoin(
  draft: Draft,
  { timeline, join: id, changes }: z.output<typeof JoinUpdate>,
) {
  const target = timelineOf(draft, timeline);
  const join = entryOf(target.joins, id) ?? fail("not-found", { kind: "join", id });
  const current = join.transition ?? fail("invalid-value", { rule: "join-incomplete", join: id });
  const next: Record<string, unknown> = { ...current };
  // What the one before set is about the one before.
  if (changes.type !== undefined) delete next["values"];
  const track = join.track === undefined ? undefined : entryOf(target.tracks, join.track);
  const media = track ? mediaOfTrack(track.kind) : "picture";
  for (const [field, value] of Object.entries(changes)) {
    if (value === null) delete next[field];
    else if (value !== undefined) next[field] = value;
  }
  if (next["align"] === "center") delete next["align"];
  // Something else in its place goes the way that does by itself, unless this says how.
  if (changes.curve === undefined && next["type"] !== current.type) delete next["curve"];
  const goes =
    changes.curve === null ? next : atItsSpeed(next as JoinTransition, media, "join", current);
  const transition = checked({ id, from: join.from ?? id, to: join.to ?? id, ...goes });
  if (deepEqual(transition, current)) return;
  const sameThing = transition.type === current.type;
  // One that is there already can always get another length or speed. Something else in its
  // place has to be what this editor does, and so does what it sets.
  if (!sameThing) {
    if (!track) fail("not-found", { kind: "track", id: join.track ?? "" });
    else checkDone(track, transition);
  } else if (!deepEqual(transition.values, current.values)) {
    const found = findTransition(transition, media, "join");
    if (found.kind === "missing") fail("transition-missing", { why: found.why });
    else checkValues(found.spec, found.type, transition.values);
  }
  const whole = wholeJoin(id, join);
  const from = whole && entryOf(target.clips, whole.from);
  const to = whole && entryOf(target.clips, whole.to);
  // Where its clips are no longer next to each other, there is no room to speak of.
  if (from && to && from.track === to.track && compare(clipEnd(from), clipStart(to)) === 0) {
    const joined = joinedEndsOf(target);
    const length = parseTime(transition.duration);
    const fits = joinFits(joined, from, to, length, transition.align);
    // Never more than before: a file can leave one that is too long, which has to stay changeable.
    const was = joinFits(joined, from, to, parseTime(current.duration), current.align);
    const grows =
      compare(length, parseTime(current.duration)) > 0 || transition.align !== current.align;
    if (!fits && (was || grows)) checkFits(joined, from, to, length, transition.align);
  }
  draft.set([...joinPath(timeline, id), "transition"], transition);
}

export function removeJoins(draft: Draft, { timeline, joins }: z.output<typeof JoinRemove>) {
  const target = timelineOf(draft, timeline);
  for (const id of joins) {
    if (!entryOf(target.joins, id)) fail("not-found", { kind: "join", id });
  }
  for (const id of new Set(joins)) draft.delete(joinPath(timeline, id));
}
