/*
 * How the clock of a clip and the time of its media go together, as plain numbers. The same types
 * and functions belong to `core`, which the renderer and the scenes use as well: once they are
 * there, this file goes, and what is in this folder imports them from `@animaquill/core`.
 */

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
}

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

/** Knots from where the media changes speed, with the clock of each worked out. */
export function knotsOf(
  points: readonly { readonly media: number; readonly speed: number }[],
): SpeedKnot[] {
  const knots: SpeedKnot[] = [];
  for (const { media, speed } of points) {
    const last = knots.at(-1);
    const clock = last ? last.clock + (2 * (media - last.media)) / (last.speed + speed) : 0;
    knots.push({ media, clock, speed });
  }
  return knots;
}

/** Where a media time is on the clock of the knots: what `TimeMap.start` is for a `zero`. */
export const startOf = (knots: readonly SpeedKnot[], zero: number): number =>
  knotClockOf(knots, zero);

/** Which second of its media a clip is at when its clock reads this. */
export function mediaAt(map: TimeMap | undefined, clock: number): number {
  if (!map) return clock;
  const { zero, direction, speed, knots, start = 0 } = map;
  return knots ? knotMediaOf(knots, start + direction * clock) : zero + direction * speed * clock;
}

/**
 * What the clock reads when a clip is at this second of its media. Undefined for one that stands
 * still, which is at one second all the time.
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
