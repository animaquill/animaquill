import type { Point } from "@animaquill/core";
import { describe, expect, it } from "vitest";
import { frameAround, isCovered, isNear, LEAST_COVER, readCover, type Cover } from "./cover.ts";

/** A frame from its middle, turned in degrees, with its first corner at the top left of what it shows. */
function frame(
  { x, y }: Point,
  width: number,
  height: number,
  degrees = 0,
  [flipX, flipY]: readonly [number, number] = [1, 1],
): Point[] {
  const angle = (degrees * Math.PI) / 180;
  return [
    [-0.5, -0.5],
    [0.5, -0.5],
    [0.5, 0.5],
    [-0.5, 0.5],
  ].map(([across = 0, down = 0]) => {
    const [dx, dy] = [across * width * flipX, down * height * flipY];
    return {
      x: x + dx * Math.cos(angle) - dy * Math.sin(angle),
      y: y + dx * Math.sin(angle) + dy * Math.cos(angle),
    };
  });
}

/** Four cells across and two down, with something in the last one of the first row. */
const CORNER = readCover({
  columns: 4,
  rows: 2,
  cells: Uint8Array.of(0, 0, 0, 255, 0, 0, 0, 0),
}) as Cover;

describe("where a picture has something", () => {
  it("is in the cell the point is in, up to its edges and those of the picture", () => {
    const corners = frame({ x: 200, y: 100 }, 400, 200);
    const at = (x: number, y: number, reach = 0) => isCovered(CORNER, corners, { x, y }, reach);
    expect(at(350, 50)).toBe(true);
    expect(at(301, 1)).toBe(true);
    expect(at(400, 0, 1)).toBe(true);
    expect(at(299, 50)).toBe(false);
    expect(at(350, 101)).toBe(false);
    expect(at(0, 200)).toBe(false);
    expect(at(0, 0)).toBe(false);
  });

  it("reaches as far as it is told, in pixels of the screen, however large the cells are", () => {
    for (const size of [1, 0.1, 3]) {
      const corners = frame({ x: 200 * size, y: 100 * size }, 400 * size, 200 * size);
      const at = (x: number, y: number) => isCovered(CORNER, corners, { x, y }, 7);
      expect(at(300 * size - 6.5, 50 * size)).toBe(true);
      expect(at(300 * size - 7.5, 50 * size)).toBe(false);
      expect(at(350 * size, 100 * size + 6.5)).toBe(true);
      expect(at(350 * size, 100 * size + 7.5)).toBe(false);
      // Around its corner it is as far as in any direction.
      expect(at(300 * size - 4.5, 100 * size + 4.5)).toBe(true);
      expect(at(300 * size - 5.5, 100 * size + 5.5)).toBe(false);
    }
  });

  it("turns, flips and scales with the frame of its clip", () => {
    const middle = { x: 500, y: 500 };
    // The middle of the cell, as far from the middle of the frame as it is before it is turned.
    const cell = (degrees: number, across: number, down: number) => {
      const angle = (degrees * Math.PI) / 180;
      return {
        x: middle.x + across * Math.cos(angle) - down * Math.sin(angle),
        y: middle.y + across * Math.sin(angle) + down * Math.cos(angle),
      };
    };
    for (const degrees of [0, 30, 90, 200]) {
      const corners = frame(middle, 400, 100, degrees);
      expect(isCovered(CORNER, corners, cell(degrees, 150, -25), 0)).toBe(true);
      expect(isCovered(CORNER, corners, cell(degrees, 95, -25), 7)).toBe(true);
      expect(isCovered(CORNER, corners, cell(degrees, 90, -25), 7)).toBe(false);
      expect(isCovered(CORNER, corners, cell(degrees, -150, 25), 7)).toBe(false);
      const flipped = frame(middle, 400, 100, degrees, [-1, 1]);
      expect(isCovered(CORNER, flipped, cell(degrees, -150, -25), 0)).toBe(true);
      expect(isCovered(CORNER, flipped, cell(degrees, 150, -25), 7)).toBe(false);
    }
  });

  it("counts a line that is nearly gone in the average, and nothing that is not there", () => {
    const corners = frame({ x: 50, y: 50 }, 100, 100);
    const one = (value: number) => ({ columns: 1, rows: 1, cells: Uint8Array.of(value) });
    expect(isCovered(one(LEAST_COVER), corners, { x: 50, y: 50 }, 7)).toBe(true);
    expect(isCovered(one(LEAST_COVER - 1), corners, { x: 50, y: 50 }, 7)).toBe(false);
  });

  it("is nowhere in a clip without a size", () => {
    expect(isCovered(CORNER, frame({ x: 50, y: 50 }, 0, 100), { x: 50, y: 50 }, 7)).toBe(false);
  });
});

describe("beside a frame", () => {
  it("is as far from it as it is on the screen, also where it is turned", () => {
    const corners = frame({ x: 0, y: 0 }, 200, 20, 90);
    expect(isNear(corners, { x: 0, y: 95 }, 0)).toBe(true);
    expect(isNear(corners, { x: 16, y: 0 }, 7)).toBe(true);
    expect(isNear(corners, { x: 18, y: 0 }, 7)).toBe(false);
    expect(isNear(corners, { x: 95, y: 0 }, 7)).toBe(false);
  });
});

describe("what a picture comes to", () => {
  const of = (columns: number, cells: readonly number[]) =>
    readCover({ columns, rows: cells.length / columns, cells: Uint8Array.from(cells) }) as Cover;

  it("is the box around all that it has, as shares of it", () => {
    expect(CORNER.around).toEqual({ x: 0.75, y: 0, width: 0.25, height: 0.5 });
    expect(of(4, [0, 9, 0, 0, 0, 0, 9, 0]).around).toEqual({
      x: 0.25,
      y: 0,
      width: 0.5,
      height: 1,
    });
    expect(of(2, [0, LEAST_COVER - 1]).around).toBeUndefined();
  });

  it("is most of it with something in more than half", () => {
    expect(of(4, [9, 9, 0, 0]).isMost).toBe(false);
    expect(of(4, [9, 9, 9, 0]).isMost).toBe(true);
    expect(of(1, [0]).isMost).toBe(false);
  });

  it("has a frame that turns with the one it is in", () => {
    // The right half, which is at the bottom once that is turned by 90 degrees.
    const corners = frame({ x: 100, y: 100 }, 200, 100, 90);
    const half = frameAround({ x: 0.5, y: 0, width: 0.5, height: 1 }, corners);
    expect(half?.map(({ x, y }) => [Math.round(x), Math.round(y)])).toEqual([
      [150, 100],
      [150, 200],
      [50, 200],
      [50, 100],
    ]);
    expect(frameAround({ x: 0, y: 0, width: 1, height: 1 }, [])).toBeUndefined();
  });
});

describe("a cover from the compositor", () => {
  it("has as many cells as it says", () => {
    expect(readCover(CORNER)).toEqual(CORNER);
    for (const raw of [
      undefined,
      null,
      "cover",
      {},
      { ...CORNER, columns: 3 },
      { ...CORNER, rows: 0, cells: new Uint8Array() },
      { ...CORNER, columns: -4, rows: -2 },
      { ...CORNER, columns: 2.5, rows: 3.2 },
      { ...CORNER, columns: Number.NaN },
      { columns: 100_000, rows: 1, cells: new Uint8Array(100_000) },
      { ...CORNER, cells: [...CORNER.cells] },
    ]) {
      expect(readCover(raw)).toBeUndefined();
    }
  });
});
