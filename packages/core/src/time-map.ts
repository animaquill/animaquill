import { compare, parseTime, subtract, toSeconds } from "@animaquill/schema/time";
import type { ClipTime } from "@animaquill/schema";

/*
 * How the clock of a clip and the time of its media go together. The clock reads the offset at the
 * first frame and goes as fast as the timeline; keys are on it. The media time is which second of
 * the file, the scene or the sound shows. A clip without `time` has one time for both. All of this
 * is plain data and floats, for whatever draws and sounds, also in a sandbox or a worker. What gets
 * saved is worked out exactly: see clip-time.ts.
 */

/**
 * Moments this close are the same moment. Times are floats, and `1/30 + 5/30` is a little less than
 * `6/30`: without this a clip that starts on a frame would start one frame late, and a video would
 * show the frame before the right one.
 */
export const TIME_TOLERANCE = 1e-6;

/** A moment where the speed starts to change, or stops: see `TimeMap.knots`. */
export interface SpeedKnot {
  readonly media: number;
  /** How long it takes from the first knot to here, going forwards. */
  readonly clock: number;
  readonly speed: number;
}

/** What `ClipTime` says, ready to be worked with. It goes to compositors and workers as it is. */
export interface TimeMap {
  /** The media time where the clock reads 0. */
  readonly zero: number;
  /** −1 backwards. */
  readonly direction: 1 | -1;
  /** One speed all along, 0 to stand still; what the knots go by when there are some. */
  readonly speed: number;
  /** Where the speed changes, by media time, at least two. */
  readonly knots?: readonly SpeedKnot[];
  /** Where `zero` is between the knots, on their clock. */
  readonly start?: number;
  /** How long the media is where it starts over at its end, again and again, either way. */
  readonly loop?: number;
}

/** The clock and the media as one: what a clip without a speed has. */
export const OWN_SPEED: TimeMap = { zero: 0, direction: 1, speed: 1 };

/**
 * Between two knots the speed goes from one to the other along an S: with `u` from 0 to 1 over the
 * clock, it is `v₀ + (v₁ − v₀)(3u² − 2u³)`. This is how much of the media went by, for a stretch
 * that takes one second.
 */
const mediaIn = (u: number, from: number, to: number): number =>
  from * u + (to - from) * u * u * u * (1 - u / 2);

const speedIn = (u: number, from: number, to: number): number =>
  from + (to - from) * u * u * (3 - 2 * u);

/** The `u` of a stretch where this much of its media went by: a bisection that Newton speeds up. */
function shareOf(media: number, from: number, to: number): number {
  let low = 0;
  let high = 1;
  let u = Math.min(Math.max((2 * media) / (from + to), 0), 1);
  for (let step = 0; step < 60; step += 1) {
    const off = mediaIn(u, from, to) - media;
    if (off === 0) return u;
    if (off > 0) high = u;
    else low = u;
    const next = u - off / speedIn(u, from, to);
    const better = next > low && next < high ? next : (low + high) / 2;
    if (Math.abs(better - u) < 1e-16) return better;
    u = better;
  }
  return u;
}

/** The stretch of knots that a moment is in, by its first knot; −1 before all of them. */
function stretchAt(knots: readonly SpeedKnot[], by: "media" | "clock", at: number): number {
  let low = 0;
  let high = knots.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((knots[middle] as SpeedKnot)[by] <= at) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}

/** Where a media time is on the clock of the knots, going forwards. */
function knotClockOf(knots: readonly SpeedKnot[], media: number): number {
  const index = stretchAt(knots, "media", media);
  const from = knots[Math.max(index, 0)] as SpeedKnot;
  const to = knots[index + 1];
  if (index < 0 || !to) return from.clock + (media - from.media) / from.speed;
  const length = to.clock - from.clock;
  return from.clock + length * shareOf((media - from.media) / length, from.speed, to.speed);
}

function knotMediaOf(knots: readonly SpeedKnot[], clock: number): number {
  const index = stretchAt(knots, "clock", clock);
  const from = knots[Math.max(index, 0)] as SpeedKnot;
  const to = knots[index + 1];
  if (index < 0 || !to) return from.media + (clock - from.clock) * from.speed;
  const length = to.clock - from.clock;
  return from.media + length * mediaIn((clock - from.clock) / length, from.speed, to.speed);
}

function knotSpeedOf(knots: readonly SpeedKnot[], clock: number): number {
  const index = stretchAt(knots, "clock", clock);
  const from = knots[Math.max(index, 0)] as SpeedKnot;
  const to = knots[index + 1];
  if (index < 0 || !to) return from.speed;
  return speedIn((clock - from.clock) / (to.clock - from.clock), from.speed, to.speed);
}

const known = new WeakMap<ClipTime, TimeMap>();

/** What a `time` of a clip comes to. The same one gives the same map again. */
export function mapOfTime(time: ClipTime): TimeMap {
  const had = known.get(time);
  if (had) return had;
  const zero = time.zero === undefined ? 0 : toSeconds(parseTime(time.zero));
  const direction = time.reverse ? -1 : 1;
  let map: TimeMap;
  if (typeof time.speed === "number") map = { zero, direction, speed: time.speed };
  else {
    const knots: SpeedKnot[] = [];
    let clock = 0;
    let last: { readonly at: string; readonly speed: number } | undefined;
    for (const point of time.speed) {
      if (last && compare(parseTime(last.at), parseTime(point.at)) !== 0) {
        const length = toSeconds(subtract(parseTime(point.at), parseTime(last.at)));
        clock += (2 * length) / (last.speed + point.speed);
      }
      knots.push({ media: toSeconds(parseTime(point.at)), clock, speed: point.speed });
      last = point;
    }
    map = { zero, direction, speed: knots[0]?.speed ?? 1, knots, start: knotClockOf(knots, zero) };
  }
  known.set(time, map);
  return map;
}

/** The same without starting over, which is how much of the media went by. */
function wayAt({ zero, direction, speed, knots, start = 0 }: TimeMap, clock: number): number {
  return knots ? knotMediaOf(knots, start + direction * clock) : zero + direction * speed * clock;
}

/**
 * Which time around media of this length is when so much of it went by: 0 for the first one, less
 * than zero before it. The end of one is the start of the next, except where `before` is so, see
 * `takesBefore`.
 */
export function lapAt(media: number, length: number, before = false): number {
  const lap = before
    ? Math.ceil((media - TIME_TOLERANCE) / length) - 1
    : Math.floor((media + TIME_TOLERANCE) / length);
  return Number.isFinite(lap) ? lap : 0;
}

/** Which second of media of this length shows when it starts over at its end, again and again. */
export function loopedMedia(media: number, length: number, before = false): number {
  const inside = media - lapAt(media, length, before) * length;
  return Math.min(Math.max(inside, 0), length);
}

/** Which second of its media a clip is at when its clock reads this. */
export function mediaAt(map: TimeMap | undefined, clock: number): number {
  if (!map) return clock;
  const media = wayAt(map, clock);
  return map.loop === undefined ? media : loopedMedia(media, map.loop, takesBefore(map));
}

/** Which time around a clip is when its clock reads this, see `lapAt`. */
export const lapOf = (map: TimeMap, clock: number): number =>
  map.loop === undefined ? 0 : lapAt(wayAt(map, clock), map.loop, takesBefore(map));

/**
 * A map of one time around only: where that one is, it says what the whole does, and it goes on
 * past both ends. Whoever cannot start over by itself goes along one of these after the other.
 */
export function mapOfLap(map: TimeMap, lap: number): TimeMap {
  const { loop, ...rest } = map;
  if (loop === undefined) return map;
  const by = lap * loop;
  return {
    ...rest,
    zero: map.zero - by,
    ...(map.knots && { knots: map.knots.map((knot) => ({ ...knot, media: knot.media - by })) }),
  };
}

/**
 * Which stretches of the media go by between two readings of the clock, each from its earlier to
 * its later second: one, or two where it starts over in between, or all of it.
 */
export function stretchesOf(
  map: TimeMap | undefined,
  from: number,
  to: number,
): readonly (readonly [number, number])[] {
  if (!map) return [[from, to]];
  const ways = [wayAt(map, from), wayAt(map, to)];
  const [low, high] = [Math.min(...ways), Math.max(...ways)];
  if (map.loop === undefined) return [[low, high]];
  if (high - low >= map.loop) return [[0, map.loop]];
  const [first, last] = [loopedMedia(low, map.loop), loopedMedia(high, map.loop, true)];
  if (first <= last) return [[first, last]];
  // Hardly anything, right where it starts over, is what it starts with.
  if (high - low < TIME_TOLERANCE) return [[first, first]];
  return [
    [0, last],
    [first, map.loop],
  ];
}

/**
 * The last second of its media that a clip gets to between two readings of its clock, which is
 * where a scene is told it ends: with a speed the latest it shows, and the end of the media where it
 * starts over. One that stands still on a moment has the rest of its clip after it, or it would
 * show what a scene does at its very end.
 */
export function lastMediaIn(map: TimeMap | undefined, from: number, to: number): number {
  if (!map) return to;
  const stretches = stretchesOf(map, from, to);
  const first = Math.min(...stretches.map(([low]) => low));
  const last = Math.max(...stretches.map(([, high]) => high));
  return first === last ? first + to - from : last;
}

/**
 * Where on its clock the media of a clip starts over, between two readings of it but not on them,
 * in order. For what gets drawn, ask for the part that is on the screen: a short sound can start
 * over very often.
 */
export function seamsOf(map: TimeMap | undefined, from: number, to: number): readonly number[] {
  if (map?.loop === undefined || (!map.knots && map.speed === 0)) return [];
  const length = map.loop;
  const ways = [wayAt(map, from), wayAt(map, to)];
  const last = Math.floor(Math.max(...ways) / length);
  const seams: number[] = [];
  for (let lap = Math.ceil(Math.min(...ways) / length); lap <= last; lap += 1) {
    const clock = clockAt(map, lap * length) as number;
    if (clock > from + TIME_TOLERANCE && clock < to - TIME_TOLERANCE) seams.push(clock);
  }
  return map.direction === 1 ? seams : seams.toReversed();
}

/**
 * What the clock reads when a clip is at this second of its media. Undefined for one that stands
 * still, which is at one second all the time. For one that starts over, the first time around goes
 * from 0 up to its length, and the ones after it on from there.
 */
export function clockAt(map: TimeMap | undefined, media: number): number | undefined {
  if (!map) return media;
  const { zero, direction, speed, knots, start = 0 } = map;
  if (knots) return direction * (knotClockOf(knots, media) - start);
  return speed === 0 ? undefined : (direction * (media - zero)) / speed;
}

/** How fast the media goes when the clock reads this: less than zero backwards. */
export function rateAt(map: TimeMap | undefined, clock: number): number {
  if (!map) return 1;
  const { direction, speed, knots, start = 0 } = map;
  return direction * (knots ? knotSpeedOf(knots, start + direction * clock) : speed);
}

/** The largest rate, whichever way, over a stretch of the clock. */
export function mostRate(map: TimeMap | undefined, from: number, to: number): number {
  if (!map) return 1;
  let most = Math.max(Math.abs(rateAt(map, from)), Math.abs(rateAt(map, to)));
  for (const { clock, speed } of map.knots ?? []) {
    const at = map.direction * (clock - (map.start ?? 0));
    if (at > Math.min(from, to) && at < Math.max(from, to)) most = Math.max(most, speed);
  }
  return most;
}

/**
 * Whether a clip takes what is before a moment of its media, and not what starts there: one that
 * goes backwards, or a still of one. Going backwards over `[a, b)` starts at `b`, and what starts
 * at `b` is no part of it.
 */
export const takesBefore = (map: TimeMap | undefined): boolean => map?.direction === -1;

/**
 * The last frame a scene can be on, years into it. A clip can say anything about its clock, and
 * what is not a safe integer cannot even be asked for.
 */
export const MAX_SCENE_FRAME = 2 ** 31 - 1;

/** What frame a scene is on when the clock of its clip reads this. */
export function sceneFrameOf(
  clock: number,
  { num, den }: { readonly num: number; readonly den: number },
): number {
  const frame = Math.floor((clock * num) / den + TIME_TOLERANCE);
  return Number.isNaN(frame) ? 0 : Math.min(Math.max(frame, 0), MAX_SCENE_FRAME);
}

/** How fine a scene goes between two of its frames: a millionth of one. */
const SCENE_STEPS = 1e6;

/**
 * Where a scene is when the clock of its clip reads this, in frames. A clip at its own speed is on
 * whole frames. One with a speed can be between two of them, which is what makes slow motion
 * smooth: the editor and the scene work it out here, so that both get the same number. Backwards
 * it is the last frame that starts before that moment, see `takesBefore`.
 */
export function scenePositionOf(
  map: TimeMap | undefined,
  clock: number,
  fps: { readonly num: number; readonly den: number },
): number {
  if (!map) return sceneFrameOf(clock, fps);
  const exact = Math.round(((mediaAt(map, clock) * fps.num) / fps.den) * SCENE_STEPS) / SCENE_STEPS;
  const position = takesBefore(map) ? Math.ceil(exact) - 1 : exact;
  return Number.isNaN(position) ? 0 : Math.min(Math.max(position, 0), MAX_SCENE_FRAME);
}

/**
 * How a scene goes along the clock of its clip, for one with a speed: with what the clock reads
 * where the clip starts, which is where the frames of the picture get counted from.
 */
export interface SceneTime {
  readonly map: TimeMap;
  readonly clock: number;
  /** The second of the scene that it starts over at, which it never gets to by itself. */
  readonly end?: number;
}

/** Where a scene with a speed is on a frame of the picture, counted from the start of its clip. */
export function positionOfFrame(
  { map, clock, end }: SceneTime,
  frame: number,
  fps: { readonly num: number; readonly den: number },
): number {
  const position = scenePositionOf(map, clock + (frame * fps.den) / fps.num, fps);
  if (end === undefined) return position;
  // Whoever plays it starts it over there, and until that happens it waits on its last frame.
  const frames = (end * fps.num) / fps.den - TIME_TOLERANCE;
  return position < frames ? position : Math.max(Math.ceil(frames) - 1, 0);
}

/**
 * What the clock of the clip reads when its scene is at this second: what the clip holds for the
 * scene has its keys there. A scene that stands still has what it holds where its clip starts.
 */
export const clockOfScene = (time: SceneTime | undefined, seconds: number): number =>
  time ? (clockAt(time.map, seconds) ?? time.clock) : seconds;
