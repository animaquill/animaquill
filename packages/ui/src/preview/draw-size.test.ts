import { describe, expect, it } from "vitest";
import { drawSize } from "./draw-size.ts";

const HD = { width: 1920, height: 1080 };
const UHD = { width: 3840, height: 2160 };
const wide = (width: number) => ({ width, height: (width * 9) / 16 });
const size = (width: number, height: number) => ({ width, height });

describe("how many pixels the preview draws", () => {
  it.each([
    // The panel is about 830 wide: at 100% of the system half is enough, at 125% it is not.
    { on: 830, quality: 1, draws: size(960, 540) },
    { on: 830 * 1.25, quality: 1, draws: size(1440, 810) },
    { on: 480, quality: 1, draws: size(480, 270) },
    { on: 481, quality: 1, draws: size(480, 270) },
    { on: 490, quality: 1, draws: size(960, 540) },
    { on: 1500, quality: 1, draws: size(1920, 1080) },
    // The quality is the most it gets.
    { on: 1500, quality: 0.5, draws: size(960, 540) },
    { on: 830, quality: 0.25, draws: size(480, 270) },
    // Never more than the export, however large it is on the screen.
    { on: 7680, quality: 1, draws: size(1920, 1080) },
  ])("while it moves, $on wide at quality $quality", ({ on, quality, draws }) => {
    expect(drawSize({ full: HD, quality, screen: wide(on), moving: true })).toEqual(draws);
  });

  it.each([
    { name: "the pixels of the screen", full: HD, on: 830, draws: size(830, 467) },
    { name: "one for one at 200%", full: HD, on: 3840, draws: size(3840, 2160) },
    { name: "no more than a frame of 4K", full: HD, on: 15360, draws: size(3840, 2160) },
    { name: "4K at 100%", full: UHD, on: 3840, draws: size(3840, 2160) },
    { name: "4K and no more past that", full: UHD, on: 7680, draws: size(3840, 2160) },
    { name: "8K, which the export has", full: wide(7680), on: 9000, draws: size(7680, 4320) },
  ])("while it stands still, $name, whatever the quality", ({ full, on, draws }) => {
    for (const quality of [1, 0.5, 0.25]) {
      expect(drawSize({ full, quality, screen: wide(on), moving: false })).toEqual(draws);
    }
  });

  it("is what the quality says as long as nobody knows the room on the screen", () => {
    for (const screen of [undefined, size(0, 0)]) {
      expect(drawSize({ full: HD, quality: 0.5, screen, moving: false })).toEqual(size(960, 540));
    }
  });

  it("is never nothing", () => {
    expect(
      drawSize({ full: size(1920, 2), quality: 0.25, screen: size(1, 1), moving: false }),
    ).toEqual(size(960, 1));
    expect(drawSize({ full: size(1, 1), quality: 0.25, moving: true })).toEqual(size(1, 1));
  });
});
