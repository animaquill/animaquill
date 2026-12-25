import type { Point, Rect } from "@animaquill/core";
import type { PictureCover } from "@animaquill/render";

/** More cells than this a side is no cover the compositor makes. */
const MOST_CELLS = 256;

/**
 * How much of a cell has to be covered, of 255, to have something in it. So little, because a line
 * of a pixel is as good as gone once it is averaged with what is around it.
 */
export const LEAST_COVER = 3;

/** Where the picture of a scene has something, and what that comes to. */
export interface Cover extends PictureCover {
  /** Whether that is most of it, as with a background, a grain or a vignette. */
  readonly isMost: boolean;
  /** The box around all of it, as shares of the picture. None where that is empty. */
  readonly around?: Rect;
}

/** Whether there is something in most of the cells, and the box around those. */
function sumUp({ columns, rows, cells }: PictureCover): Omit<Cover, keyof PictureCover> {
  let count = 0;
  let [left, top, right, bottom] = [columns, rows, -1, -1];
  for (const [index, cell] of cells.entries()) {
    if (cell < LEAST_COVER) continue;
    count += 1;
    const column = index % columns;
    const row = Math.floor(index / columns);
    left = Math.min(left, column);
    right = Math.max(right, column);
    top = Math.min(top, row);
    bottom = Math.max(bottom, row);
  }
  const isMost = count > cells.length / 2;
  if (count === 0) return { isMost };
  const around = {
    x: left / columns,
    y: top / rows,
    width: (right + 1 - left) / columns,
    height: (bottom + 1 - top) / rows,
  };
  return { isMost, around };
}

/** A cover as it came from the compositor, if it is one. */
export function readCover(raw: unknown): Cover | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const { columns, rows, cells } = raw as Partial<Record<keyof PictureCover, unknown>>;
  const isCount = (value: unknown): value is number =>
    Number.isInteger(value) && (value as number) > 0 && (value as number) <= MOST_CELLS;
  if (!isCount(columns) || !isCount(rows)) return undefined;
  if (!(cells instanceof Uint8Array) || cells.length !== columns * rows) return undefined;
  const cover = { columns, rows, cells };
  return { ...cover, ...sumUp(cover) };
}

/** The frame around what a picture shows, within the frame it is in: it turns with that. */
export function frameAround(
  { x, y, width, height }: Rect,
  [a, b, , d]: readonly Point[],
): readonly Point[] | undefined {
  if (!a || !b || !d) return undefined;
  const at = (across: number, down: number): Point => ({
    x: a.x + (b.x - a.x) * across + (d.x - a.x) * down,
    y: a.y + (b.y - a.y) * across + (d.y - a.y) * down,
  });
  return [at(x, y), at(x + width, y), at(x + width, y + height), at(x, y + height)];
}

/**
 * Where a point is in a frame, in pixels along its two sides from its first corner, and how long
 * these are. It goes by the sides, so that it turns, scales and flips with the frame.
 */
function placeIn(
  [a, b, , d]: readonly Point[],
  { x, y }: Point,
): (Point & { readonly width: number; readonly height: number }) | undefined {
  if (!a || !b || !d) return undefined;
  const [width, height] = [Math.hypot(b.x - a.x, b.y - a.y), Math.hypot(d.x - a.x, d.y - a.y)];
  if (width === 0 || height === 0) return undefined;
  const along = (to: Point, length: number) =>
    ((x - a.x) * (to.x - a.x) + (y - a.y) * (to.y - a.y)) / length;
  return { x: along(b, width), y: along(d, height), width, height };
}

/** How far a number is from a stretch of numbers. */
const beyond = (value: number, from: number, to: number) => Math.max(from - value, value - to, 0);

/** Whether a point is in a frame or at most this many pixels beside it. */
export function isNear(corners: readonly Point[], pointer: Point, reach: number): boolean {
  const at = placeIn(corners, pointer);
  return (
    at !== undefined && Math.hypot(beyond(at.x, 0, at.width), beyond(at.y, 0, at.height)) <= reach
  );
}

/** Whether a picture has something at a point or at most this many pixels from it. */
export function isCovered(
  { columns, rows, cells }: PictureCover,
  /** Where the picture is, from its top left. */
  corners: readonly Point[],
  pointer: Point,
  reach: number,
): boolean {
  const at = placeIn(corners, pointer);
  if (!at) return false;
  const [across, down] = [at.width / columns, at.height / rows];
  const first = (value: number, size: number) => Math.max(Math.floor((value - reach) / size), 0);
  const last = (value: number, size: number, count: number) =>
    Math.min(Math.floor((value + reach) / size), count - 1);
  for (let row = first(at.y, down); row <= last(at.y, down, rows); row += 1) {
    const dy = beyond(at.y, row * down, (row + 1) * down);
    for (let column = first(at.x, across); column <= last(at.x, across, columns); column += 1) {
      if ((cells[row * columns + column] as number) < LEAST_COVER) continue;
      if (Math.hypot(beyond(at.x, column * across, (column + 1) * across), dy) <= reach)
        return true;
    }
  }
  return false;
}
