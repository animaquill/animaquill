import type { Picture } from "./pictures.ts";

/** Pictures drawn by hand, for the tests. */

const WIDTH = 160;
const HEIGHT = 90;

const draw = (colorAt: (x: number, y: number) => readonly [number, number, number]): Picture => ({
  width: WIDTH,
  height: HEIGHT,
  pixels: Array.from({ length: WIDTH * HEIGHT }, (_, at) => [
    ...colorAt(at % WIDTH, Math.floor(at / WIDTH)),
    255,
  ]).flat(),
});

export const plain = (): Picture => draw(() => [15, 21, 48]);
export const gradient = (): Picture => draw((x, y) => [x, y, 200]);

/** A box of 10 pixels, its left edge there; between two pixels it covers a part of one. */
export const boxAt = (left: number): Picture =>
  draw((x, y) => {
    if (y < 40 || y >= 50) return [15, 21, 48];
    const cover = Math.max(0, Math.min(x + 1, left + 10) - Math.max(x, left));
    return [15 + 240 * cover, 21 + 176 * cover, 48 + 44 * cover];
  });
