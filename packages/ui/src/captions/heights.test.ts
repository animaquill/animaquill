import { describe, expect, it } from "vitest";
import { RowHeights, partsOf, rowAtHeight } from "./heights.ts";

const keys = Array.from({ length: 2000 }, (_, index) => `c${index}`);

describe("the rows on the page", () => {
  it("are only those that show, with room for the others around them", () => {
    const offsets = new RowHeights().offsets(keys, () => 30);
    const parts = partsOf(offsets, { from: 30_000, to: 30_300, spare: 60 }, []);
    const rows = parts.flatMap((part) => (part.kind === "row" ? [part.index] : []));
    expect(rows[0]).toBe(998);
    expect(rows.at(-1)).toBe(1012);
    const gaps = parts.flatMap((part) => (part.kind === "gap" ? [part.height] : []));
    expect(gaps.reduce((a, b) => a + b, 0) + rows.length * 30).toBe(60_000);
  });

  it("keep the one people are on, wherever that is", () => {
    const offsets = new RowHeights().offsets(keys, () => 30);
    const parts = partsOf(offsets, { from: 30_000, to: 30_300, spare: 0 }, [5, -1]);
    expect(parts.slice(0, 3)).toEqual([
      { kind: "gap", height: 150, before: 5 },
      { kind: "row", index: 5 },
      { kind: "gap", height: 994 * 30, before: 1000 },
    ]);
  });

  it("are as high as they were on the page, until the list is as wide as another", () => {
    const heights = new RowHeights();
    heights.setWidth(500);
    expect(heights.note("c1", 50)).toBe(true);
    expect(heights.note("c1", 50.2)).toBe(false);
    const offsets = heights.offsets(["c0", "c1", "c2"], () => 30);
    expect([...offsets]).toEqual([0, 30, 80, 110]);
    expect([0, 29, 30, 79, 80, 500].map((y) => rowAtHeight(offsets, y))).toEqual([
      0, 0, 1, 1, 2, 2,
    ]);
    expect(heights.setWidth(400)).toBe(true);
    expect([...heights.offsets(["c1"], () => 30)]).toEqual([0, 30]);
  });

  it("are none in an empty list", () => {
    expect(partsOf(new Float64Array(1), { from: 0, to: 300, spare: 60 }, [])).toEqual([]);
  });
});
