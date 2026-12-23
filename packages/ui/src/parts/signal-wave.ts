/** How wide the burst is that runs ahead of the line, in pixels, and how high its box. */
export const BURST_WIDTH = 72;
export const BURST_HEIGHT = 16;

const MIDDLE = BURST_HEIGHT / 2;
/** How fast the wave runs along the line, in radians a second. */
const SPEED = 9;

/**
 * The end of a line with something going on: flat at the left, a burst of a wave, and flat again
 * where the head is, as an SVG path in a box of `BURST_WIDTH` by `BURST_HEIGHT`.
 */
export function burstPath(seconds: number): string {
  let path = "";
  for (let x = 0; x <= BURST_WIDTH; x += 1.5) {
    const behind = (BURST_WIDTH - x) / 46;
    const swell = Math.exp(-(((behind - 0.75) / 0.4) ** 2));
    const at = seconds * SPEED;
    const wave = Math.sin(x * 0.62 - at) * 0.62 + Math.sin(x * 0.27 - at * 0.6 + 1) * 0.42;
    const y = MIDDLE + BURST_HEIGHT * 0.46 * swell * wave;
    path += `${path === "" ? "M" : "L"}${x} ${y.toFixed(2)}`;
  }
  return path;
}

/** How long the head takes from one end to the other where nobody knows how far it is. */
const CROSSING_S = 2.4;

/** Where the head is then, from 0 to 1. */
export const wandering = (seconds: number): number => (seconds % CROSSING_S) / CROSSING_S;
