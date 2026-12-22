import type { Particle } from "aq/kit";
import { random } from "./math.ts";

/** Comes in on one side when it went out on the other, `room` beyond the edge. */
export const wrap = (value: number, size: number, room: number) => {
  const all = size + room * 2;
  return ((((value + room) % all) + all) % all) - room;
};

/** What they all start out with. The ones far away come first, so that the others go over them. */
export function particlesOf(
  count: number,
  seed: number,
  { width, height }: { readonly width: number; readonly height: number },
  colors: readonly string[],
): Particle[] {
  const next = random(seed);
  return Array.from({ length: count }, () => ({
    x: next() * width,
    y: next() * height,
    depth: next(),
    a: next(),
    b: next(),
    c: next(),
    color: colors[Math.floor(next() * colors.length)] ?? "#fff",
  }))
    .toSorted((one, other) => one.depth - other.depth)
    .map((particle, index) => ({ index, ...particle }));
}
