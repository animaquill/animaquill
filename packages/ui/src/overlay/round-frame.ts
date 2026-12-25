import { isInside, type Point } from "@animaquill/core";

/**
 * How far the corners of a frame are rounded, as shares of its two sides, each up to a half. As
 * shares they stay true however the frame is turned and scaled, also by more one way than the other.
 */
export type Rounding = readonly [across: number, down: number];

/** Its corners are its own. */
export const SQUARE: Rounding = [0, 0];

/** The rounding of a box whose corners have this radius, half of its short side at most. */
export const roundingOf = (width: number, height: number, radius: number): Rounding =>
  radius > 0 ? [radius / width, radius / height] : SQUARE;

/**
 * Whether a point is in a frame with rounded corners: `corners` from the top left one on around, as
 * the box has them before it is turned. It counts along the two sides of the frame itself, as a box
 * around it on the screen says nothing of a turned one.
 */
export function isInRoundFrame(
  corners: readonly Point[],
  [across, down]: Rounding,
  point: Point,
): boolean {
  if (!isInside(corners, point)) return false;
  const [a, b, , d] = corners;
  if (!a || !b || !d || !(across > 0 && down > 0)) return true;
  const [ux, uy, vx, vy] = [b.x - a.x, b.y - a.y, d.x - a.x, d.y - a.y];
  const area = ux * vy - uy * vx;
  if (area === 0) return true;
  const [dx, dy] = [point.x - a.x, point.y - a.y];
  const u = (dx * vy - dy * vx) / area;
  const v = (ux * dy - uy * dx) / area;
  // How far it is past where the rounding of the nearest corner begins, as shares of that.
  const past = (at: number, share: number) => Math.max(share - at, at - (1 - share), 0) / share;
  return Math.hypot(past(u, across), past(v, down)) <= 1;
}
