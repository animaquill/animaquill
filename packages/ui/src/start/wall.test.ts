import { describe, expect, it } from "vitest";
import { wallOf, type WallSpace } from "./wall.ts";

const space: WallSpace = { width: 1352, gap: 3, row: 130, words: 26 };
const WIDE = 16 / 9;
const TALL = 9 / 16;
const round = (value: number) => Math.round(value * 100) / 100;

describe("the wall", () => {
  it("keeps every picture in its shape, in rows that fill the width", () => {
    const ratios = [WIDE, TALL, 1, WIDE, WIDE, TALL, WIDE, WIDE, WIDE, 2.4, 1, WIDE, WIDE, WIDE];
    const { tiles, hasLarge } = wallOf(ratios, space);
    expect(hasLarge).toBe(false);
    expect(tiles).toHaveLength(ratios.length);
    for (const [index, { width, picture }] of tiles.entries())
      expect(width / picture).toBeCloseTo(ratios[index] as number);
    const tops = [...new Set(tiles.map(({ top }) => top))];
    for (const top of tops.slice(0, -1)) {
      const row = tiles.filter((tile) => tile.top === top);
      const last = row.at(-1);
      expect(round((last?.left ?? 0) + (last?.width ?? 0))).toBe(space.width);
      expect(new Set(row.map(({ picture }) => round(picture))).size).toBe(1);
    }
  });

  it("does not blow up a few to fill the width", () => {
    const { tiles, height } = wallOf([WIDE, TALL], space);
    expect(tiles.map(({ picture }) => picture)).toEqual([130, 130]);
    expect(height).toBe(156);
  });

  it("lets the last row fill the width where it is nearly there", () => {
    const { tiles } = wallOf([WIDE, WIDE, WIDE, WIDE, WIDE], space);
    const last = tiles.at(-1);
    expect(round((last?.left ?? 0) + (last?.width ?? 0))).toBe(space.width);
  });

  it("makes the first one large, with two rows beside it that end where it does", () => {
    const ratios = [WIDE, WIDE, WIDE, WIDE, WIDE, WIDE, WIDE, WIDE, TALL, 1, WIDE];
    const { tiles, hasLarge, height } = wallOf(ratios, { ...space, largeWords: 54 });
    expect(hasLarge).toBe(true);
    const [large, second] = tiles;
    expect((large?.width ?? 0) / (large?.picture ?? 1)).toBeCloseTo(WIDE);
    expect(second?.left).toBeCloseTo((large?.width ?? 0) + 3);
    const beside = tiles.slice(1).filter(({ left, top }) => top < 300 && left > 300);
    const ends = Math.max(...beside.map(({ top, picture }) => top + picture + 26));
    expect(round(ends)).toBe(round((large?.picture ?? 0) + 54));
    expect(tiles).toHaveLength(ratios.length);
    expect(height).toBeGreaterThanOrEqual(ends - 0.01);
  });

  it("has none large where there are too few, or no room", () => {
    expect(wallOf([WIDE, WIDE, WIDE], { ...space, largeWords: 54 }).hasLarge).toBe(false);
    const narrow = { ...space, width: 380, largeWords: 54 };
    expect(
      wallOf(
        Array.from({ length: 9 }, () => WIDE),
        narrow,
      ).hasLarge,
    ).toBe(false);
    expect(wallOf([WIDE], { ...space, width: 0 }).tiles).toEqual([]);
  });

  it("fits a picture wider than the room", () => {
    const [tile] = wallOf([4], { ...space, width: 300 }).tiles;
    expect(tile).toMatchObject({ width: 300, picture: 75 });
  });

  it("gives an upright one room for the words under it, wherever it is", () => {
    const [upright, wide] = wallOf([TALL, WIDE], { ...space, least: 140 }).tiles;
    expect(upright).toMatchObject({ width: 140, picture: 130 });
    expect(wide?.left).toBe(143);
    const many = Array.from({ length: 14 }, (_, index) => (index % 3 === 0 ? WIDE : TALL));
    for (const width of [844, 1044, 1192, 1352]) {
      const { tiles } = wallOf(many, { ...space, width, least: 140, largeWords: 54 });
      expect(Math.min(...tiles.map((tile) => tile.width)), `at ${width}`).toBeGreaterThan(100);
    }
  });
});
