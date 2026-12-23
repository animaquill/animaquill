import { describe, expect, it } from "vitest";
import { coverScale } from "./motion.ts";

describe("a picture that turns", () => {
  it.each([
    [1920, 1080],
    [1080, 1920],
    [1080, 1080],
  ])("of %i by %i is large enough to cover all of itself", (width, height) => {
    expect(coverScale(0, width, height)).toBe(1);
    let before = 1;
    for (let degrees = 0; degrees <= 360; degrees += 5) {
      const angle = (degrees * Math.PI) / 180;
      const scale = coverScale(angle, width, height);
      // It never gets smaller again on its way.
      expect(scale).toBeGreaterThanOrEqual(before);
      before = scale;
      // Where the corners of the picture are on the one that is turned and larger.
      for (const [x, y] of [
        [width / 2, height / 2],
        [width / 2, -height / 2],
      ] as const) {
        const across = (x * Math.cos(angle) + y * Math.sin(angle)) / scale;
        const down = (y * Math.cos(angle) - x * Math.sin(angle)) / scale;
        expect(Math.abs(across)).toBeLessThanOrEqual(width / 2 + 1e-6);
        expect(Math.abs(down)).toBeLessThanOrEqual(height / 2 + 1e-6);
      }
    }
  });
});
