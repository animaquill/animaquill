import { withinLimits } from "./scrub.ts";

/** How far the slider of the speed goes. The number next to it goes further. */
const SLOWEST = 0.1;
const FASTEST = 10;

const SPAN = Math.log(FASTEST / SLOWEST);

/** Where a speed is on the slider, from 0 to 1: twice as fast is as far away anywhere on it. */
export const speedShare = (speed: number): number =>
  Math.min(Math.max(Math.log(speed / SLOWEST) / SPAN, 0), 1);

/** Its own speed, which is in the middle, and twice that: a drag sticks to both. */
export const SPEED_MARKS: readonly number[] = [speedShare(1), speedShare(2)];

/** The speed at a place on the slider, no finer than a hand can tell apart. */
export function speedAtShare(share: number): number {
  const mark = SPEED_MARKS.indexOf(share);
  if (mark >= 0) return mark + 1;
  const speed = rounded(SLOWEST * Math.exp(share * SPAN));
  return withinLimits({ path: "", type: "number", min: SLOWEST, max: FASTEST }, speed);
}

function rounded(times: number): number {
  const step = times < 1 ? 0.01 : times < 5 ? 0.05 : 0.1;
  return Math.max(Math.round(times / step), 1) * step;
}

/** How many times as fast it is at one place on the slider as at another, no finer than that. */
export const timesBetween = (from: number, to: number): number =>
  Number(rounded(Math.exp((to - from) * SPAN)).toFixed(2));
