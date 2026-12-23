/**
 * How pictures of any shape go side by side, each in its own shape and none cut: rows of one height
 * that fill the width, as a wall. An upright one gets a wider place than it fills, so that the words
 * under it have room. Where there are enough, the first is large, over two rows. No DOM.
 */

export interface Tile {
  readonly left: number;
  readonly top: number;
  /** Of the place: a picture that is more upright has room at its sides. */
  readonly width: number;
  /** Of the picture, without the words under it. */
  readonly picture: number;
}

export interface Wall {
  readonly tiles: readonly Tile[];
  readonly height: number;
  /** The first one is large. */
  readonly hasLarge: boolean;
}

export interface WallSpace {
  readonly width: number;
  /** Between two pictures, each way. */
  readonly gap: number;
  /** How high the pictures of a row are, about. */
  readonly row: number;
  /** How wide a place is at least, where its row is as high as `row`. */
  readonly least?: number;
  /** The room for the words under a picture, and under the large one. */
  readonly words: number;
  /** Set to make the first one large, where that works out. */
  readonly largeWords?: number;
}

/** The large one takes this much of the width, at least and at most. */
const LARGE = { least: 0.26, most: 0.46 } as const;
/** How far the rows beside the large one may be from `row`. */
const LARGE_ROWS = { least: 0.62, most: 1.2 } as const;

/** How far a place beside the large one may be under `least`, in a row that is lower. */
const LARGE_LEAST = 0.8;

const LAST_ROW_MOST = 1.2;

const sum = (ratios: readonly number[]) => ratios.reduce((all, ratio) => all + ratio, 0);

/** The rows of pictures from `top` on, as high as makes each fill the width, the last one not. */
function rowsOf(ratios: readonly number[], top: number, space: WallSpace) {
  const { width, gap, row, words } = space;
  const tiles: Tile[] = [];
  const place = (count: number, picture: number) => {
    let left = 0;
    for (const ratio of ratios.slice(tiles.length, tiles.length + count)) {
      tiles.push({ left, top, width: ratio * picture, picture });
      left += ratio * picture + gap;
    }
    top += picture + words + gap;
  };
  const heightOf = (count: number) =>
    (width - gap * (count - 1)) / sum(ratios.slice(tiles.length, tiles.length + count));
  while (tiles.length < ratios.length) {
    const left = ratios.length - tiles.length;
    let count = 1;
    while (count < left && heightOf(count) > row) count += 1;
    // One fewer, higher, where that is nearer to the height the rows should have.
    if (count > 1 && heightOf(count) < row && heightOf(count - 1) / row < row / heightOf(count))
      count -= 1;
    const high = heightOf(count);
    // The last row fills the width too where that is not much higher than the others.
    place(count, count < left || high <= row * LAST_ROW_MOST ? high : row);
  }
  return { tiles, height: Math.max(0, top - gap) };
}

/**
 * The first one large at the left with two rows beside it, which end where it does. How wide it is
 * follows from the shapes; of all the ways to fill the two rows, the one whose rows are nearest to
 * the height they should have.
 */
function withLarge(ratios: readonly number[], space: WallSpace, largeWords: number) {
  const { width, gap, row, words, least = 0 } = space;
  const [first = 1, ...others] = ratios;
  let best: { off: number; tiles: Tile[]; height: number } | undefined;
  for (let upper = 2; upper < Math.min(others.length, 8); upper += 1) {
    for (let lower = 2; lower <= 8 && upper + lower <= others.length; lower += 1) {
      const rows = [others.slice(0, upper), others.slice(upper, upper + lower)] as const;
      const gaps = rows.map((each) => gap * (each.length - 1));
      const wide = rows.map((each) => 1 / sum(each));
      const [gapA = 0, gapB = 0] = gaps;
      const [a = 0, b = 0] = wide;
      // The rows and the large one are as high as each other for just one width beside it.
      const beside =
        ((width - gap) / first + largeWords - 2 * words - gap + gapA * a + gapB * b) /
        (a + b + 1 / first);
      const large = width - gap - beside;
      const pictures = [(beside - gapA) * a, (beside - gapB) * b] as const;
      const isRight =
        large >= width * LARGE.least &&
        large <= width * LARGE.most &&
        pictures.every(
          (picture, index) =>
            picture >= row * LARGE_ROWS.least &&
            picture <= row * LARGE_ROWS.most &&
            Math.min(...(rows[index] ?? [])) * picture >= least * LARGE_LEAST,
        );
      const off = pictures.reduce((all, picture) => all + Math.abs(Math.log(picture / row)), 0);
      if (!isRight || (best && best.off <= off)) continue;
      const tiles: Tile[] = [{ left: 0, top: 0, width: large, picture: large / first }];
      let top = 0;
      for (const [index, picture] of pictures.entries()) {
        let left = large + gap;
        for (const ratio of rows[index] ?? []) {
          tiles.push({ left, top, width: ratio * picture, picture });
          left += ratio * picture + gap;
        }
        top += picture + words + gap;
      }
      best = { off, tiles, height: top - gap };
    }
  }
  return best;
}

export function wallOf(shapes: readonly number[], space: WallSpace): Wall {
  if (space.width <= 0) return { tiles: [], height: 0, hasLarge: false };
  const { largeWords, least = 0, row } = space;
  const ratios = shapes.map((shape) => Math.max(shape, least / row));
  const top = largeWords === undefined ? undefined : withLarge(ratios, space, largeWords);
  const rest = rowsOf(
    ratios.slice(top?.tiles.length ?? 0),
    top ? top.height + space.gap : 0,
    space,
  );
  return {
    tiles: [...(top?.tiles ?? []), ...rest.tiles],
    height: rest.tiles.length > 0 ? rest.height : (top?.height ?? 0),
    hasLarge: top !== undefined,
  };
}
