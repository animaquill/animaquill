import {
  TIMED_KINDS,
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
  type Animation,
  type ClipTime,
  type Key,
  type PropertyValue,
  type Rational,
} from "@animaquill/schema";
import {
  fileLength,
  isMovingImage,
  type ClipState,
  type ProjectState,
  statedLength,
} from "./model.ts";
import { isSceneOwned } from "./registration.ts";
import { reversedEases, swappedEnds } from "./retime.ts";
import {
  clockAt,
  lastMediaIn,
  mapOfTime,
  mediaAt,
  type TimeMap,
  OWN_SPEED,
  seamsOf,
} from "./time-map.ts";

export {
  clockAt,
  lastMediaIn,
  loopedMedia,
  mapOfTime,
  mediaAt,
  mostRate,
  rateAt,
  seamsOf,
  stretchesOf,
  takesBefore,
} from "./time-map.ts";
export type { SpeedKnot, TimeMap } from "./time-map.ts";

/*
 * How the clock of a clip and the time of its media go together, exactly, for what gets saved.
 * This is the only place that knows: everything else asks here which part of its media a clip
 * shows, how far its edges can go, and where its keys end up when its speed changes. How it is
 * drawn and heard goes by the same in floats, see time-map.ts.
 */

/** What a clip says about its speed, as far as its kind has any. */
export const timeOf = ({ source, time }: Pick<ClipState, "source" | "time">) =>
  time !== undefined && TIMED_KINDS.includes(source.kind) ? time : undefined;

/**
 * How the media of a clip goes along its clock, by its speed alone. Undefined for one at its own
 * speed. What it shows and sounds like goes by `mediaMapOf`.
 */
export function timeMapOf(clip: Pick<ClipState, "source" | "time">): TimeMap | undefined {
  const time = timeOf(clip);
  if (!time || isOwnSpeed(time)) return undefined;
  return mapOfTime(time);
}

/** Whether a `time` comes to the same as none, such as one that only says where its end was. */
const isOwnSpeed = ({ speed, reverse, zero }: ClipTime) =>
  speed === 1 && !reverse && (zero === undefined || compare(parseTime(zero), ZERO) === 0);

const ONE = rational(1n);
const MICRO = rational(1n, 1_000_000n);

/** How the media goes along a clock at one speed: `media = zero + rate × clock`. */
interface Steady {
  readonly zero: Rational;
  readonly rate: Rational;
}

const STEADY: Steady = { zero: ZERO, rate: ONE };

function steadyOf(time: ClipTime | undefined): Steady | undefined {
  if (!time) return STEADY;
  if (typeof time.speed !== "number") return undefined;
  const rate = fromSeconds(time.speed);
  return {
    zero: time.zero === undefined ? ZERO : parseTime(time.zero),
    rate: time.reverse ? subtract(ZERO, rate) : rate,
  };
}

/** Whole microseconds: `way` is where to go when it is between two of them. */
function micros(seconds: number, way: "near" | "down" | "up" = "near"): Rational {
  const whole = seconds * 1e6;
  const near = Math.round(whole);
  // What is a hair off a whole one is that one, whichever way.
  const steps =
    way === "near" || Math.abs(whole - near) < 1e-3
      ? near
      : way === "down"
        ? Math.floor(whole)
        : Math.ceil(whole);
  return rational(BigInt(steps), 1_000_000n);
}

/** Which second of its media a clip is at when its clock reads this. Exact at one speed. */
export function mediaMoment(time: ClipTime | undefined, clock: Rational): Rational {
  const steady = steadyOf(time);
  if (steady) return add(steady.zero, multiply(steady.rate, clock));
  return micros(mediaAt(mapOfTime(time as ClipTime), toSeconds(clock)));
}

/** What the clock reads when a clip is at this second. Undefined for one that stands still. */
export function clockMoment(
  time: ClipTime | undefined,
  media: Rational,
  way: "near" | "down" | "up" = "near",
): Rational | undefined {
  const steady = steadyOf(time);
  if (steady) {
    if (compare(steady.rate, ZERO) === 0) return undefined;
    return divide(subtract(media, steady.zero), steady.rate);
  }
  return micros(clockAt(mapOfTime(time as ClipTime), toSeconds(media)) as number, way);
}

/**
 * Whether a clip can have a speed: whether what it shows goes along a time of its own. An image does
 * when it moves, which only its file says.
 */
export const isTimed = (state: ProjectState, clip: Pick<ClipState, "source">): boolean =>
  TIMED_KINDS.includes(clip.source.kind) &&
  (clip.source.kind !== "image" || isMovingImage(state, clip));

/**
 * Whether a clip shows the same at any moment, so that its clock can read anything. Everything else
 * has a beginning, and anything unknown is taken to have one, to be safe.
 */
export const isTimeless = (state: ProjectState, clip: Pick<ClipState, "source">): boolean =>
  clip.source.kind === "color" ||
  clip.source.kind === "text" ||
  (clip.source.kind === "image" && !isMovingImage(state, clip));

/** Kinds of clips whose files have a length, an image when it moves. */
const WITH_LENGTH = new Set(["video", "audio", "image"]);

/**
 * How long the media of a clip is, in its own seconds. Undefined for what has no end, or none that
 * anybody knows, such as a scene.
 */
export function mediaLength(state: ProjectState, clip: ClipState): Rational | undefined {
  const { source } = clip;
  if (source.kind === "sound") {
    const seconds = statedLength(state, clip);
    return seconds === undefined ? undefined : fromSeconds(seconds);
  }
  return WITH_LENGTH.has(source.kind) ? fileLength(state, clip) : undefined;
}

/**
 * After how long the media of a clip starts over. Undefined where it does not, or where nobody can
 * tell how long it is: a scene has a length when its parameter `duration` says so, as a sound does.
 */
export function loopLength(state: ProjectState, clip: ClipState): Rational | undefined {
  if (!clip.loop || !TIMED_KINDS.includes(clip.source.kind)) return undefined;
  if (clip.source.kind !== "scene") return mediaLength(state, clip);
  const seconds = statedLength(state, clip);
  return seconds === undefined ? undefined : fromSeconds(seconds);
}

/**
 * Whether a clip starts over with `loop`, so that there is something to switch on: not one that
 * stands still.
 */
export const canLoop = (state: ProjectState, clip: ClipState): boolean =>
  timeOf(clip)?.speed !== 0 && loopLength(state, { ...clip, loop: true }) !== undefined;

const looped = new WeakMap<TimeMap, TimeMap>();

/**
 * Which second of its media a clip shows when its clock reads something: by its speed, and starting
 * over where it loops. Undefined where the clock says it. The same clip gives the same map again.
 */
export function mediaMapOf(state: ProjectState, clip: ClipState): TimeMap | undefined {
  const map = timeMapOf(clip);
  const length = loopLength(state, clip);
  if (length === undefined) return map;
  const plain = map ?? OWN_SPEED;
  const loop = toSeconds(length);
  const known = looped.get(plain);
  if (known?.loop === loop) return known;
  const made: TimeMap = { ...plain, loop };
  looped.set(plain, made);
  return made;
}

/**
 * When the media of a clip starts over, in seconds of the timeline, in order: not where the clip
 * starts or ends. `from` and `to` say which part of the timeline to look at, all of it without.
 */
export function loopSeams(
  state: ProjectState,
  clip: ClipState,
  from = Number.NEGATIVE_INFINITY,
  to = Number.POSITIVE_INFINITY,
): readonly number[] {
  const start = toSeconds(parseTime(clip.start));
  const offset = clip.offset === undefined ? 0 : toSeconds(parseTime(clip.offset));
  const later = start - offset;
  const end = start + toSeconds(parseTime(clip.duration));
  const map = mediaMapOf(state, clip);
  const seams = seamsOf(map, Math.max(from, start) - later, Math.min(to, end) - later);
  return seams.map((clock) => clock + later);
}

/** The last second of its media that a clip gets to by itself, see `lastMediaIn`. */
function ownEndOf(state: ProjectState, clip: ClipState): Rational {
  const from = clip.offset === undefined ? ZERO : parseTime(clip.offset);
  const to = add(from, parseTime(clip.duration));
  const map = mediaMapOf(state, clip);
  return map ? micros(lastMediaIn(map, toSeconds(from), toSeconds(to))) : to;
}

const isStill = (clip: ClipState) => timeOf(clip)?.speed === 0;

/**
 * Which second of its media the code of a scene or a sound takes the clip to end at: the last one
 * the whole clip got to before it was cut, or else the last one it gets to itself. A still goes by
 * the clip it is a still of, however long it is, or it would not show the same frame.
 */
export function sourceEndOf(state: ProjectState, clip: ClipState): Rational {
  const end = ownEndOf(state, clip);
  if (clip.sourceEnd === undefined) return end;
  const stated = parseTime(clip.sourceEnd);
  return isStill(clip) || compare(stated, end) > 0 ? stated : end;
}

/**
 * Whether an edit gave a clip another end, which is then where its code takes it to end as well.
 * Trimming its start does not, unless it goes backwards, and neither does slipping what it shows,
 * nor any edge of a still.
 */
export const isEndMoved = (state: ProjectState, was: ClipState, now: ClipState): boolean =>
  !(isStill(was) && isStill(now)) &&
  compare(parseTime(was.duration), parseTime(now.duration)) !== 0 &&
  compare(ownEndOf(state, was), ownEndOf(state, now)) !== 0;

/** A stretch of a clock: from `from` up to `to`, without an end where one is left out. */
export interface ClockRange {
  readonly from?: Rational;
  readonly to?: Rational;
}

const NO_LIMITS: ClockRange = {};

/**
 * Between which readings of its clock the media of a clip goes by: how much a join has to take
 * from. A clock before zero can well be in here: only at its own speed does the media of a clip
 * start where its clock reads zero.
 */
export function contentRange(state: ProjectState, clip: ClipState): ClockRange {
  if (isTimeless(state, clip)) return NO_LIMITS;
  const time = timeOf(clip);
  if (time?.speed === 0 || loopLength(state, clip) !== undefined) return NO_LIMITS;
  // One that is to start over without anybody knowing where goes on without an end.
  const length = clip.loop ? undefined : mediaLength(state, clip);
  const start = clockMoment(time, ZERO, time?.reverse ? "down" : "up");
  const end = length && clockMoment(time, length, time?.reverse ? "up" : "down");
  const [from, to] = time?.reverse ? [end, start] : [start, end];
  return { ...(from && { from }), ...(to && { to }) };
}

/**
 * Between which readings of its clock a clip has something to show. Whatever moves an edge of a
 * clip, or what it shows, stays within this. An image that moves stays on its last frame, as long
 * as anybody wants, so it has no end here.
 */
export function clockRange(state: ProjectState, clip: ClipState): ClockRange {
  const { from, to } = contentRange(state, clip);
  return { ...(from && { from }), ...(to && clip.source.kind !== "image" && { to }) };
}

/** Whether a property is about something inside of what a clip shows, and goes as it goes. */
export const isInContent = isSceneOwned;

/** A rate that was multiplied and divided back is a hair off the short one it was: that one then. */
function shortRate(rate: number): number {
  const short = Number(rate.toPrecision(9));
  return Math.abs(short - rate) <= Math.abs(rate) * 1e-12 ? short : rate;
}

const DEFAULT_NOISE_RATE = 1;

/** Shaking on another clock: as fast against what the clip shows as it was. */
function retimedModifiers(animation: Animation, ratio: Rational): Animation {
  if (!animation.modifiers || compare(ratio, ONE) === 0) return animation;
  const modifiers = animation.modifiers.map((modifier) => ({
    ...modifier,
    frequency: shortRate((modifier.frequency ?? DEFAULT_NOISE_RATE) / toSeconds(ratio)),
  }));
  return { ...animation, modifiers };
}

const magnitude = (value: Rational) => (compare(value, ZERO) < 0 ? subtract(ZERO, value) : value);

/**
 * How much longer something takes on the clock of `to` than on that of `from`: the old speed over
 * the new one. Undefined when one of them stands still or changes its speed on the way.
 */
export function stretchOf(
  from: ClipTime | undefined,
  to: ClipTime | undefined,
): Rational | undefined {
  const [was, now] = [steadyOf(from), steadyOf(to)];
  if (!was || !now) return undefined;
  if (compare(was.rate, ZERO) === 0 || compare(now.rate, ZERO) === 0) return undefined;
  return divide(magnitude(was.rate), magnitude(now.rate));
}

/**
 * A moment on the clock of `from`, on the clock of `to`: where the clip shows the same as it did.
 * One that stood still, or does now, has no such moment, and keeps the ones it has.
 */
export function retimedClock(
  clock: Rational,
  from: ClipTime | undefined,
  to: ClipTime | undefined,
): Rational {
  if (from?.speed === 0 || to?.speed === 0) return clock;
  return clockMoment(to, mediaMoment(from, clock)) as Rational;
}

/** Whether a clip that goes from one `time` to another turns around. */
export const isTurned = (from: ClipTime | undefined, to: ClipTime | undefined): boolean =>
  (from?.reverse === true) !== (to?.reverse === true);

/**
 * The value of a property for a clip that goes from one `time` to another: each key goes to where
 * the clip shows what it did when that key came, and shaking keeps up with it. It is exact between
 * two steady speeds, so changing back gives back what was there. When the clip turns around, what
 * is inside of what it shows turns around with it, and what is around it, such as fading in at the
 * start, does not: that only gets slower or faster, and `around` later, with the start of the clip.
 */
export function retimedValue(
  path: string,
  value: PropertyValue,
  from: ClipTime | undefined,
  to: ClipTime | undefined,
  around: Rational = ZERO,
): PropertyValue {
  if (!isAnimation(value) || from?.speed === 0 || to?.speed === 0) return value;
  const ratio = stretchOf(from, to);
  const turned = isTurned(from, to);
  if (turned && !isInContent(path)) {
    if (!ratio) return value;
    const keys = value.keys.map((key) => ({
      ...key,
      time: formatTime(add(multiply(parseTime(key.time), ratio), around)),
    }));
    return retimedModifiers({ ...value, keys }, ratio);
  }
  const moments = value.keys.map((key) => retimedClock(parseTime(key.time), from, to));
  let keys: readonly Key[] = turned ? reversedEases(value.keys) : value.keys;
  keys = keys.map((key, index) => ({ ...key, time: formatTime(moments[index] as Rational) }));
  if (turned) keys = keys.toReversed();
  if (!ratio) keys = apart(keys);
  const next = { ...(turned ? swappedEnds(value) : value), keys: [...keys] };
  return ratio ? retimedModifiers(next, ratio) : next;
}

/** Everything on the clock of a clip, moved by as much. */
export function movedKeys(value: PropertyValue, by: Rational): PropertyValue {
  if (!isAnimation(value)) return value;
  const keys = value.keys.map((key) => ({
    ...key,
    time: formatTime(add(parseTime(key.time), by)),
  }));
  return { ...value, keys };
}

/**
 * What a property of a clip becomes when its speed changed: its keys go along with what the clip
 * shows. With `kept`, those around what it shows keep their pace instead, and move by that much, as
 * the start of the clip on its clock does. `around` is for a clip that turns around, see
 * `retimedValue`.
 */
export const convertedBy =
  (
    from: ClipTime | undefined,
    to: ClipTime | undefined,
    kept: Rational | undefined,
    around?: Rational,
  ) =>
  (path: string, value: PropertyValue): PropertyValue =>
    kept === undefined || isInContent(path)
      ? retimedValue(path, value, from, to, around)
      : movedKeys(value, kept);

/**
 * How much later what is around a clip that turns around gets, besides slower or faster: what was
 * at its start on its clock is there again. Undefined for one that does not turn around.
 */
export function aroundOf(
  from: ClipTime | undefined,
  to: ClipTime | undefined,
  oldStart: Rational,
  newStart: Rational,
): Rational | undefined {
  const ratio = isTurned(from, to) ? stretchOf(from, to) : undefined;
  return ratio && subtract(newStart, multiply(oldStart, ratio));
}

/** Keys that rounding put on one moment, each a microsecond after the one before. */
function apart(keys: readonly Key[]): readonly Key[] {
  let last: Rational | undefined;
  return keys.map((key) => {
    let moment = parseTime(key.time);
    if (last && compare(moment, last) <= 0) moment = add(last, MICRO);
    last = moment;
    return compare(moment, parseTime(key.time)) === 0 ? key : { ...key, time: formatTime(moment) };
  });
}

/** The spelling of a `time`, or nothing for one that says no more than its absence does. */
export function settledTime(time: ClipTime): ClipTime | undefined {
  const { zero, until, ...rest } = time;
  const moved = zero !== undefined && compare(parseTime(zero), ZERO) !== 0;
  if (rest.speed === 1 && !rest.reverse && !moved && until === undefined) return undefined;
  return { ...rest, ...(moved && { zero }), ...(until !== undefined && { until }) };
}

/** A `time` without the exact end of its media, for a clip whose end moved. See `ClipTime.until`. */
export function withoutUntil(time: ClipTime): ClipTime | undefined {
  const { until: _until, ...rest } = time;
  return settledTime(rest);
}
