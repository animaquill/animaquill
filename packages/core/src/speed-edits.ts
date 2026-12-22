import {
  LEAST_SPEED,
  MOST_SPEED,
  SPEED_PLACES,
  ZERO,
  add,
  compare,
  divide,
  formatTime,
  fromSeconds,
  isAnimation,
  multiply,
  parseTime,
  rational,
  subtract,
  toSeconds,
  type ClipTime,
  type PropertyValue,
  type Rational,
} from "@animaquill/schema";
import {
  clipPath,
  extendToFit,
  fitTransitions,
  followJoins,
  forEachOverride,
  joinsAtEdges,
  joinsTogether,
  setOffset,
  setTime,
  timelineOf,
  type JoinedEdges,
  type Span,
} from "./clip-edits.ts";
import {
  clockMoment,
  clockRange,
  convertedBy,
  isTimed,
  mediaMoment,
  retimedClock,
  settledTime,
  stretchOf,
  timeOf,
} from "./clip-time.ts";
import type { Draft } from "./draft.ts";
import { fail, nameOf } from "./failures.ts";
import {
  contentEnd,
  clipEnd,
  clipOffset,
  clipStart,
  effectsOf,
  entryOf,
  type ClipState,
} from "./model.ts";
import { notesRetimed } from "./note-edits.ts";
import { checkTracks, isRippling, oneFrame, type RippleTracks } from "./ripple-edits.ts";
import { checkNoNewOverlap } from "./slip-edits.ts";
import {
  FrameGrid,
  Warp,
  applyWarp,
  planWarp,
  warpSections,
  warpedLength,
  type ShortClip,
  type Warped,
} from "./time-warp.ts";

/*
 * How fast clips go. A clip keeps what it shows and where it starts, and gets longer or shorter for
 * it; its keys go along with what it shows, or keep their pace. What else is on the timeline goes
 * along when the edit ripples, see time-warp.ts.
 */

export interface SpeedChange {
  readonly clips: readonly string[];
  /** How fast, or else how long the clips are then. */
  readonly speed?: number | undefined;
  readonly duration?: string | undefined;
  /** `keep` leaves the animation around what the clips show at its own pace. */
  readonly keys?: "scale" | "keep" | undefined;
  readonly ripple?: boolean | undefined;
  readonly rippleTracks?: RippleTracks;
}

export interface SpeedChanged {
  readonly clips: readonly {
    readonly id: string;
    readonly start: string;
    readonly end: string;
    readonly speed: number;
  }[];
  /** Which second of the media of the first clip is when on the timeline: its start and its end. */
  readonly map: readonly (readonly [string, string])[];
  readonly moved: readonly string[];
  readonly resized: readonly string[];
  readonly short: readonly ShortClip[];
  readonly joinsRemoved: readonly string[];
}

/** What becomes of a clip, before anybody knows where on the timeline it starts. */
interface Plan {
  readonly clip: ClipState;
  readonly from: ClipTime | undefined;
  readonly to: ClipTime;
  readonly offset: Rational;
  /** The stretch of its media that it goes over. */
  readonly media: readonly [Rational, Rational];
  /** How long that takes, exactly. */
  readonly length: Rational;
}

const magnitude = (value: Rational) => (compare(value, ZERO) < 0 ? subtract(ZERO, value) : value);

const SPEED_STEPS = 10n ** BigInt(SPEED_PLACES);

/** The speed at which so much media takes so long, never faster, so that the media lasts for it. */
function speedFor(media: Rational, length: Rational): number {
  const { n, d } = divide(media, length);
  return toSeconds(rational((n * SPEED_STEPS) / d, SPEED_STEPS));
}

/** Which stretch of its media a clip goes over: up to where it went before its end was rounded. */
function mediaOf(clip: ClipState, frame: Rational): readonly [Rational, Rational] {
  const time = timeOf(clip);
  const end = add(clipOffset(clip), parseTime(clip.duration));
  const from = mediaMoment(time, clipOffset(clip));
  const to = mediaMoment(time, end);
  if (time?.until === undefined) return [from, to];
  const until = parseTime(time.until);
  const clock = clockMoment(time, until);
  // Somebody else can have changed its end since: then this says nothing about it any more.
  const near = clock !== undefined && compare(magnitude(subtract(clock, end)), frame) < 0;
  return [from, near ? until : to];
}

/** Every value of a clip that has keys, also in versions, with the offset that it goes with. */
function* animationsOf(
  draft: Draft,
  timeline: string,
  clip: ClipState,
): Generator<readonly [string, PropertyValue, Rational]> {
  const own = clipOffset(clip);
  for (const [path, value] of Object.entries(clip.properties ?? {})) yield [path, value, own];
  const more: (readonly [string, PropertyValue, Rational])[] = [];
  forEachOverride(draft, timeline, clip.id, (changes) => {
    const offsets = offsetsOf(changes, own);
    for (const [path, { value, base }] of Object.entries(changes.properties ?? {})) {
      more.push([path, value, offsets.value]);
      if (base !== undefined) more.push([path, base, offsets.base]);
    }
  });
  yield* more;
}

/** Where on its clock a clip starts in a version, and in what that version was made from. */
function offsetsOf(
  {
    offset,
  }: {
    readonly offset?: { readonly value: string; readonly base?: string | undefined } | undefined;
  },
  own: Rational,
): { readonly value: Rational; readonly base: Rational } {
  return {
    value: offset ? parseTime(offset.value) : own,
    base: offset?.base === undefined ? own : parseTime(offset.base),
  };
}

/** Where a clip in a version starts on its clock then. */
const offsetOn = (offset: Rational, from: ClipTime | undefined, to: ClipTime): Rational =>
  notNegative(retimedClock(offset, from, to));

function planOf(
  draft: Draft,
  timeline: string,
  clip: ClipState,
  change: SpeedChange,
  frame: Rational,
): Plan {
  if (!isTimed(draft.state, clip)) {
    fail("invalid-value", {
      rule: "speed-kind",
      clip: clip.id,
      ...nameOf(clip),
      kind: clip.source.kind,
    });
  }
  const from = timeOf(clip);
  const duration = parseTime(clip.duration);
  const still = from?.speed === 0;
  const start = mediaMoment(from, clipOffset(clip));
  const [first, last] = still ? [start, start] : mediaOf(clip, frame);
  const went = magnitude(subtract(last, first));
  const speed =
    change.speed === undefined
      ? // What stands still plays on at its own speed.
        speedFor(
          still ? parseTime(change.duration as string) : went,
          parseTime(change.duration as string),
        )
      : Number(change.speed.toFixed(SPEED_PLACES));
  if (!(speed >= LEAST_SPEED && speed <= MOST_SPEED)) {
    fail("invalid-value", {
      rule: "speed-range",
      clip: clip.id,
      speed,
      least: LEAST_SPEED,
      most: MOST_SPEED,
    });
  }
  const rate = fromSeconds(speed);
  const length = still
    ? change.speed === undefined
      ? parseTime(change.duration as string)
      : duration
    : divide(went, rate);
  const back = from?.reverse === true;
  const end = still ? add(first, multiply(back ? subtract(ZERO, rate) : rate, length)) : last;

  // The clock starts where the media does, which is what people and AI expect of it, unless a key
  // would come before zero then. Backwards there is no such start, and it stays where it is.
  const offset = still ? clipOffset(clip) : undefined;
  const zeroFor = (at: Rational) =>
    formatTime(back ? add(first, multiply(rate, at)) : subtract(first, multiply(rate, at)));
  const at =
    offset ??
    (back
      ? multiply(clipOffset(clip), stretchOf(from, { speed, reverse: true }) ?? rational(1n))
      : divide(first, rate));
  const draftTime: ClipTime = { speed, ...(back && { reverse: true }), zero: zeroFor(at) };
  const own = clipOffset(clip);
  // What keeps its pace moves as the start of its clip does, which is another one in a version.
  const keptFrom = (starts: Rational) => {
    if (change.keys !== "keep") return undefined;
    const isOwn = compare(starts, own) === 0;
    return subtract(isOwn ? at : offsetOn(starts, from, draftTime), starts);
  };
  let early = compare(at, ZERO) < 0 ? at : ZERO;
  for (const [path, value, starts] of animationsOf(draft, timeline, clip)) {
    const next = convertedBy(from, draftTime, keptFrom(starts))(path, value);
    const key = isAnimation(next) ? next.keys[0] : undefined;
    if (key && compare(parseTime(key.time), early) < 0) early = parseTime(key.time);
  }
  const settled = subtract(at, early);
  return {
    clip,
    from,
    to: { ...draftTime, zero: zeroFor(settled) },
    offset: settled,
    media: [first, end],
    length,
  };
}

/** Where a clip ends that starts here: on the nearest frame that its media reaches. */
function endOf(draft: Draft, plan: Plan, start: Rational, grid: FrameGrid): Rational {
  const { clip, to, offset, length } = plan;
  let end = grid.nearest(add(start, length));
  const range = clockRange(draft.state, { ...clip, time: to });
  if (range.to && compare(add(offset, subtract(end, start)), range.to) > 0) {
    end = grid.floor(add(start, length));
  }
  const least = add(start, grid.frame);
  return compare(end, least) < 0 ? least : end;
}

/** Writes a clip at its new speed, with everything that is on its clock. */
function applyPlan(
  draft: Draft,
  timeline: string,
  { clip, from, to, offset, media, length }: Plan,
  span: Span,
  keep: boolean,
  joined: JoinedEdges,
): void {
  const path = clipPath(timeline, clip.id);
  const duration = subtract(span.to, span.from);
  const exact = compare(duration, length) === 0;
  const next = settledTime({ ...to, ...(!exact && { until: formatTime(media[1]) }) });
  const kept = keep ? subtract(offset, clipOffset(clip)) : undefined;
  const convert = convertedBy(from, to, kept);
  draft.note({
    kind: "retimed",
    clip: clip.id,
    ...(from && { from }),
    ...(next && { to: next }),
    ...(kept && { keys: formatTime(kept) }),
  });
  setTime(draft, timeline, clip, next);
  setOffset(draft, timeline, clip, offset);
  if (compare(span.from, clipStart(clip)) !== 0) {
    draft.set([...path, "start"], formatTime(span.from));
  }
  const was = parseTime(clip.duration);
  if (compare(duration, was) !== 0) draft.set([...path, "duration"], formatTime(duration));
  for (const [name, value] of Object.entries(clip.properties ?? {})) {
    const converted = convert(name, value);
    if (converted !== value) draft.set([...path, "properties", name], converted);
  }

  notesRetimed(draft, timeline, clip);

  const ratio = divide(length, magnitudeOf(clip, media, from));
  if (!keep) {
    for (const { id, start, end } of effectsOf(clip)) {
      for (const [field, time] of [
        ["start", start],
        ["end", end],
      ] as const) {
        if (time === undefined) continue;
        draft.set([...path, "effects", id, field], formatTime(multiply(parseTime(time), ratio)));
      }
    }
  }
  forEachOverride(draft, timeline, clip.id, (changes, overridePath) => {
    const both = <T>(
      field: string,
      change: { readonly value: T; readonly base?: T | undefined } | undefined,
      converted: (value: T) => T,
    ) => {
      if (!change) return;
      const { value, base } = change;
      draft.set([...overridePath, ...field.split("/")], {
        value: converted(value),
        ...(base !== undefined && { base: converted(base) }),
      });
    };
    both("offset", changes.offset, (value) => formatTime(offsetOn(parseTime(value), from, to)));
    both("duration", changes.duration, (value) => {
      // What is the same as in the master stays the same.
      if (value === clip.duration) return formatTime(duration);
      // Not to a frame: nothing here says where it went up to, so going back would not get there.
      return formatTime(multiply(parseTime(value), ratio));
    });
    // As in `planOf`: each goes by the offset that it was made for.
    const offsets = offsetsOf(changes, clipOffset(clip));
    const convertFrom = (start: Rational) => {
      if (!keep || compare(start, clipOffset(clip)) === 0) return convert;
      return convertedBy(from, to, subtract(offsetOn(start, from, to), start));
    };
    for (const [name, value] of Object.entries(changes.properties ?? {})) {
      const converted = {
        value: convertFrom(offsets.value)(name, value.value),
        ...(value.base !== undefined && { base: convertFrom(offsets.base)(name, value.base) }),
      };
      if (converted.value !== value.value || converted.base !== value.base) {
        draft.set([...overridePath, "properties", name], converted);
      }
    }
  });
  fitTransitions(draft, timeline, clip, duration, "end", joined);
}

const notNegative = (value: Rational) => (compare(value, ZERO) < 0 ? ZERO : value);

/** How long the media of a clip took so far. */
function magnitudeOf(
  clip: ClipState,
  [first, last]: readonly [Rational, Rational],
  from: ClipTime | undefined,
): Rational {
  const [a, b] = [clockMoment(from, first), clockMoment(from, last)];
  return a && b && compare(a, b) !== 0 ? magnitude(subtract(b, a)) : parseTime(clip.duration);
}

/** Clips that are at the same time as each other, in time order: those that only touch are apart. */
function groupsOf(plans: readonly Plan[]): readonly (readonly Plan[])[] {
  const groups: { to: Rational; readonly plans: Plan[] }[] = [];
  for (const plan of plans.toSorted((a, b) => compare(clipStart(a.clip), clipStart(b.clip)))) {
    const last = groups.at(-1);
    const end = clipEnd(plan.clip);
    if (last && compare(clipStart(plan.clip), last.to) < 0) {
      last.plans.push(plan);
      if (compare(end, last.to) > 0) last.to = end;
    } else groups.push({ to: end, plans: [plan] });
  }
  return groups.map((group) => group.plans);
}

/**
 * Changes how fast clips go. The clips that are at the same time as each other, as a picture and
 * its sound are, change the timeline once: where the longest of them is, by how that one changes.
 */
export function setSpeed(draft: Draft, timeline: string, change: SpeedChange): SpeedChanged {
  const target = timelineOf(draft, timeline);
  const { clips: ids, ripple = false, rippleTracks, keys } = change;
  if ((change.speed === undefined) === (change.duration === undefined)) {
    fail("invalid-value", { rule: "speed-or-duration" });
  }
  const frame = oneFrame(draft);
  const grid = new FrameGrid(frame);
  const chosen = ids.map(
    (id) => entryOf(target.clips, id) ?? fail("not-found", { kind: "clip", id }),
  );
  if (change.duration !== undefined && new Set(chosen.map((clip) => clip.duration)).size > 1) {
    fail("invalid-value", { rule: "speed-lengths", path: "duration" });
  }
  if (ripple) checkTracks(target, rippleTracks);
  const plans = chosen.map((clip) => planOf(draft, timeline, clip, change, frame));

  // Each clip goes where its start does, and says itself where its end is.
  const warp = new Warp(grid);
  const changed = new Map<string, Span>();
  const place = (plan: Plan, wanted: Rational): Span => {
    // Without a ripple every clip stays where it starts.
    const from = ripple ? wanted : clipStart(plan.clip);
    const span = { from, to: endOf(draft, plan, from, grid) };
    changed.set(plan.clip.id, span);
    return span;
  };
  for (const group of groupsOf(plans)) {
    const longest = group.toSorted((a, b) =>
      compare(parseTime(b.clip.duration), parseTime(a.clip.duration)),
    );
    const bounds = group.flatMap(({ clip }) => [clipStart(clip), clipEnd(clip)]);
    const cuts = bounds
      .toSorted(compare)
      .filter((at, index, all) => index === 0 || compare(at, all[index - 1] as Rational) !== 0);
    cuts.slice(1).forEach((to, index) => {
      const from = cuts[index] as Rational;
      const plan = longest.find(
        ({ clip }) => compare(clipStart(clip), from) <= 0 && compare(clipEnd(clip), to) >= 0,
      ) as Plan;
      const { clip } = plan;
      const span = changed.get(clip.id) ?? place(plan, warp.at(clipStart(clip)));
      const shift = subtract(clipStart(clip), clipOffset(clip));
      const into = (moment: Rational) =>
        plan.from?.speed === 0
          ? multiply(moment, divide(plan.length, parseTime(clip.duration)))
          : steadyInto(plan, subtract(moment, shift));
      const newTo = compare(clipEnd(clip), to) === 0 ? span.to : undefined;
      warp.push({ from, to, into }, newTo);
    });
    for (const plan of group) {
      if (!changed.has(plan.clip.id)) place(plan, warp.at(clipStart(plan.clip)));
    }
  }
  let along: Warped = { moved: [], resized: [], short: [], placed: new Map() };
  let wholeMoves = false;
  if (ripple) {
    const own = new Set(chosen.map(({ track }) => track));
    const listed = isRippling(rippleTracks);
    // Without a list all tracks that people did not lock go along.
    const takesPart = (clip: ClipState) =>
      own.has(clip.track) ||
      (rippleTracks === undefined
        ? entryOf(target.tracks, clip.track)?.locked !== true
        : listed(clip));
    // As with other ripples: what sections and markers are about has to move as a whole.
    const first = warp.from as Rational;
    wholeMoves = !Object.values(target.clips).some(
      (clip) => !changed.has(clip.id) && !takesPart(clip) && compare(clipEnd(clip), first) > 0,
    );
    const newLength = wholeMoves ? warpedLength(target, warp) : undefined;
    along = planWarp(draft, target, warp, { takesPart, changed, grid }, newLength);
  }
  checkNoNewOverlap(target, new Map([...changed, ...along.placed]));

  const together = joinsTogether(target);
  const joined = joinsAtEdges(target);
  for (const plan of plans) {
    const { id } = plan.clip;
    const span = changed.get(id) as Span;
    applyPlan(draft, timeline, plan, span, keys === "keep", joined.get(id) ?? {});
  }
  if (ripple) applyWarp(draft, timeline, warp, along.placed);
  if (wholeMoves) warpSections(draft, timeline, warp, frame);
  extendToFit(draft, timeline, contentEnd(timelineOf(draft, timeline)));
  const joinsRemoved = followJoins(draft, timeline, together);

  const now = timelineOf(draft, timeline).clips;
  const states = ids.map((id) => now[id] as ClipState);
  const [first] = states;
  const momentOf = (clip: ClipState, clock: Rational) => formatTime(mediaMoment(clip.time, clock));
  return {
    clips: states.map((clip) => ({
      id: clip.id,
      start: clip.start,
      end: formatTime(clipEnd(clip)),
      speed: typeof clip.time?.speed === "number" ? clip.time.speed : 1,
    })),
    map: first
      ? [
          [momentOf(first, clipOffset(first)), first.start],
          [
            momentOf(first, add(clipOffset(first), parseTime(first.duration))),
            formatTime(clipEnd(first)),
          ],
        ]
      : [],
    moved: along.moved,
    resized: along.resized,
    short: along.short,
    joinsRemoved,
  };
}

/** Where what a clip showed at a reading of its old clock is on its new one. */
function steadyInto({ from, to }: Plan, clock: Rational): Rational {
  const ratio = stretchOf(from, to);
  // Turned around or not, only how long it takes counts here.
  return ratio ? multiply(clock, ratio) : retimedClock(clock, from, to);
}
