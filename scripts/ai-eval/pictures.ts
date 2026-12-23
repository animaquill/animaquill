/**
 * What small pictures of the finished work tell: whether there is anything on one, how much of it
 * changes to the next, and which way what moves goes. Plain numbers, from the pictures alone, so
 * that work that only looks done in the project does not pass.
 */

export interface Picture {
  readonly width: number;
  readonly height: number;
  /** Red, green, blue and opacity of each pixel, as a canvas gives them. */
  readonly pixels: ArrayLike<number>;
}

/** Less than this between two values of a color is noise or a gradient. */
const NOISE = 16;
/** So much of a picture has to be the edge of something, or to change: a few pixels are nothing. */
const SOMETHING = 0.0007;

const differ = (one: ArrayLike<number>, a: number, other: ArrayLike<number>, b: number) =>
  Math.abs((one[a] as number) - (other[b] as number)) > NOISE ||
  Math.abs((one[a + 1] as number) - (other[b + 1] as number)) > NOISE ||
  Math.abs((one[a + 2] as number) - (other[b + 2] as number)) > NOISE;

/** One flat color or gradient: no pixel stands out from the one beside or below it. */
export function isEmpty({ width, height, pixels }: Picture): boolean {
  let edges = 0;
  for (let y = 0; y < height - 1; y += 1)
    for (let x = 0; x < width - 1; x += 1) {
      const at = (y * width + x) * 4;
      if (differ(pixels, at, pixels, at + 4) || differ(pixels, at, pixels, at + width * 4))
        edges += 1;
    }
  return edges / (width * height) < SOMETHING;
}

interface Change {
  /** 0–1 of the picture. */
  readonly share: number;
  /** The middle of what changed, 0–1 from the left. */
  readonly x: number;
}

export function changeOf(one: Picture, other: Picture): Change {
  if (one.width !== other.width || one.height !== other.height) return { share: 1, x: 0.5 };
  let changed = 0;
  let across = 0;
  for (let y = 0; y < one.height; y += 1)
    for (let x = 0; x < one.width; x += 1) {
      const at = (y * one.width + x) * 4;
      if (!differ(one.pixels, at, other.pixels, at)) continue;
      changed += 1;
      across += (x + 0.5) / one.width;
    }
  const share = changed / (one.width * one.height);
  return { share, x: changed === 0 ? 0.5 : across / changed };
}

export const changes = (one: Picture, other: Picture): boolean =>
  changeOf(one, other).share >= SOMETHING;

/** How far to the right what moves gets, 0–1 of the picture. */
export function wentRight(pictures: readonly Picture[]): number {
  let first = 1;
  let most = 0;
  for (const [at, picture] of pictures.entries()) {
    const before = pictures[at - 1];
    if (!before) continue;
    const { share, x } = changeOf(before, picture);
    if (share < SOMETHING) continue;
    first = Math.min(first, x);
    most = Math.max(most, x - first);
  }
  return most;
}

/**
 * Whether what moves bounces as it comes to rest: it gets close to where it rests, away again, and
 * then stops there. Close is told by how little is left that differs from the picture at rest; what
 * only slows down gets closer all the time.
 */
export function bounces(pictures: readonly Picture[]): boolean {
  return pictures.some((rest, end) => {
    // At rest: the next picture is the same, or there is none.
    const next = pictures[end + 1];
    if (next && changes(rest, next)) return false;
    const left = pictures.slice(0, end).map((picture) => changeOf(picture, rest).share);
    const most = Math.max(0, ...left);
    if (most < SOMETHING) return false;
    let closest = Infinity;
    for (const share of left) {
      if (share < most * 0.7) closest = Math.min(closest, share);
      if (share > closest + Math.max(SOMETHING, most * 0.08)) return true;
    }
    return false;
  });
}
