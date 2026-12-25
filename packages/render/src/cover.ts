import type { PictureCover } from "./index.ts";

/** How many cells the longer side of a cover has. */
export const COVER_SIDE = 96;

/** How many cells a picture gets each way, in its shape. */
export function coverSize({ width, height }: { readonly width: number; readonly height: number }): {
  readonly columns: number;
  readonly rows: number;
} {
  const scale = COVER_SIDE / Math.max(width, height, 1);
  const cells = (side: number) => Math.min(Math.max(Math.round(side * scale), 1), COVER_SIDE);
  return { columns: cells(width), rows: cells(height) };
}

let small: OffscreenCanvasRenderingContext2D | undefined;

/** Where a picture has something, see `PictureCover`; nothing where this page has no canvas left. */
export function coverOf(picture: ImageBitmap): PictureCover | undefined {
  // The picture is on the graphics card: it gets small there, and only what is left is read back.
  // Without saying so, the browser keeps a canvas that is read again and again off the card.
  small ??= new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: false }) ?? undefined;
  if (!small || picture.width === 0 || picture.height === 0) return undefined;
  const { columns, rows } = coverSize(picture);
  if (small.canvas.width !== columns) small.canvas.width = columns;
  if (small.canvas.height !== rows) small.canvas.height = rows;
  // In place of what is there, which may show through this one.
  small.globalCompositeOperation = "copy";
  // Each cell is the average of all of its pixels. "low" only looks at a few, and misses lines.
  small.imageSmoothingQuality = "medium";
  small.drawImage(picture, 0, 0, columns, rows);
  const { data } = small.getImageData(0, 0, columns, rows);
  const cells = new Uint8Array(columns * rows);
  for (let at = 0; at < cells.length; at += 1) cells[at] = data[at * 4 + 3] as number;
  return { columns, rows, cells };
}
