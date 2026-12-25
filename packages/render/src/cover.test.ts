import { describe, expect, it } from "vitest";
import { COVER_SIDE, coverSize } from "./cover.ts";

describe("the cells of a cover", () => {
  it("are as many along the longer side whatever the picture, in its shape", () => {
    expect(coverSize({ width: 1920, height: 1080 })).toEqual({ columns: 96, rows: 54 });
    expect(coverSize({ width: 1080, height: 1920 })).toEqual({ columns: 54, rows: 96 });
    expect(coverSize({ width: 40, height: 20 })).toEqual({ columns: 96, rows: 48 });
  });

  it("are at least one each way", () => {
    expect(coverSize({ width: 5000, height: 3 })).toEqual({ columns: COVER_SIDE, rows: 1 });
    expect(coverSize({ width: 1, height: 0 })).toEqual({ columns: COVER_SIDE, rows: 1 });
  });
});
