import { describe, expect, it } from "vitest";
import { ClipTime, isSpeed } from "./timeline.ts";

const takes = (time: unknown) => ClipTime.safeParse(time).success;
const points = (...at: [string, number][]) => at.map(([moment, speed]) => ({ at: moment, speed }));

describe("the speed of a clip", () => {
  it("is from 0.1 to 100 with six places, or 0 to stand still", () => {
    for (const speed of [0.1, 0.333333, 1, 1.25, 7.654321, 100]) {
      expect(isSpeed(speed), String(speed)).toBe(true);
      expect(takes({ speed }), String(speed)).toBe(true);
    }
    for (const speed of [0.09, 100.1, -1, 1 / 3, Number.NaN, Number.POSITIVE_INFINITY, "2"]) {
      expect(takes({ speed }), String(speed)).toBe(false);
    }
    expect(isSpeed(0)).toBe(false);
    expect(takes({ speed: 0, zero: "2.5" })).toBe(true);
  });

  it("can start its media anywhere, also before it, and says no more than it knows", () => {
    expect(takes({ speed: 2, reverse: true, zero: "7/30", until: "9" })).toBe(true);
    expect(takes({ speed: 2, zero: "-3/2" })).toBe(true);
    expect(takes({ speed: 2, zero: 3 })).toBe(false);
    expect(takes({ speed: 2, ease: "in" })).toBe(false);
    expect(takes({ reverse: true })).toBe(false);
  });

  it("changes between points in the order of the media, two at most at a moment", () => {
    expect(takes({ speed: points(["0", 1], ["2", 2], ["2", 0.5], ["10/3", 1]) })).toBe(true);
    for (const wrong of [
      points(["0", 1]),
      points(["2", 1], ["1", 2]),
      points(["0", 1], ["2", 1], ["2", 2], ["2", 3]),
      points(["0", 0], ["2", 1]),
      points(["-1", 1], ["2", 1]),
    ]) {
      expect(takes({ speed: wrong }), JSON.stringify(wrong)).toBe(false);
    }
  });
});
