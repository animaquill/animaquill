import { describe, expect, it } from "vitest";
import { formatNumber, parseNumber } from "./scrub.ts";
import { SPEED_MARKS, speedAtShare, speedShare, timesBetween } from "./speed-scale.ts";

describe("the slider of a speed", () => {
  it("goes from a tenth to ten times, with the speed of the media in the middle", () => {
    expect([0, 0.5, 1].map(speedAtShare)).toEqual([0.1, 1, 10]);
    expect(SPEED_MARKS.map(speedAtShare)).toEqual([1, 2]);
    expect(speedShare(100)).toBe(1);
    expect(speedAtShare(speedShare(1.5))).toBe(1.5);
    expect(timesBetween(speedShare(1), speedShare(3))).toBe(3);
    expect(timesBetween(speedShare(10), speedShare(0.1))).toBe(0.01);
  });

  it("reads and writes it as so many times", () => {
    const spec = { path: "time.speed", type: "number", unit: "speed", min: 0.1, max: 100 } as const;
    expect(formatNumber(1.25, spec)).toBe("1.25×");
    for (const text of ["1.25", "1.25×", "1.25x", "1.25 倍"]) {
      expect(parseNumber(text, spec), text).toBe(1.25);
    }
    expect(parseNumber("400", spec)).toBe(100);
  });
});
