import { rational } from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import { frameRate } from "../timeline/frames.ts";
import { firstFrameOf, matchesOf, placeFor, rowAt, type CaptionRow } from "./rows.ts";

const row = (number: number, from: number, to: number, text = "", second = ""): CaptionRow => ({
  id: `c${number}`,
  number,
  start: rational(BigInt(from * 10), 10n),
  end: rational(BigInt(to * 10), 10n),
  text,
  second,
  linked: false,
  fast: false,
});
const at = (seconds: number) => rational(BigInt(Math.round(seconds * 10)), 10n);

describe("rowAt", () => {
  it("finds the caption that shows, and none in between", () => {
    const rows = [row(1, 0, 2), row(2, 3, 4)];
    expect(rowAt(rows, at(1.9))?.id).toBe("c1");
    expect(rowAt(rows, at(2))).toBeUndefined();
    expect(rowAt(rows, at(3))?.id).toBe("c2");
    expect(rowAt([], at(3))).toBeUndefined();
  });
});

describe("placeFor", () => {
  it("takes three seconds at most, and no more than there is", () => {
    expect(placeFor([], at(1))).toEqual({ from: at(1), to: at(4) });
    expect(placeFor([row(1, 2, 3)], at(1))).toEqual({ from: at(1), to: at(2) });
  });

  it("goes after the one that is there, and past gaps too short for one", () => {
    const rows = [row(1, 0, 2), row(2, 2.2, 4), row(3, 5, 6)];
    expect(placeFor(rows, at(1))).toEqual({ from: at(4), to: at(5) });
    expect(placeFor(rows, at(5.5))).toEqual({ from: at(6), to: at(9) });
  });
});

describe("firstFrameOf", () => {
  it("is the first frame at that moment or after, which shows it", () => {
    const rate = frameRate("30");
    expect(firstFrameOf(rational(1n), rate)).toBe(30);
    expect(firstFrameOf(rational(101n, 100n), rate)).toBe(31);
    expect(firstFrameOf(rational(0n), rate)).toBe(0);
  });
});

describe("matchesOf", () => {
  it("finds every place, in the fields that show, to the letter", () => {
    const rows = [row(1, 0, 1, "AI 和 AI", "ai"), row(2, 1, 2, "人", "AI")];
    expect(matchesOf(rows, "AI", ["text"])).toHaveLength(2);
    expect(matchesOf(rows, "AI", ["text", "second"]).map(({ id, field }) => [id, field])).toEqual([
      ["c1", "text"],
      ["c1", "text"],
      ["c2", "second"],
    ]);
    expect(matchesOf(rows, "", ["text"])).toEqual([]);
  });
});
