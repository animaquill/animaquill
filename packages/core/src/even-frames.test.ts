import { describe, expect, it } from "vitest";
import { EvenFrames } from "./even-frames.ts";

/** For how many places in a row each frame was the nearest, but the first and the last. */
function lengths(frames: readonly number[]): number[] {
  const counts = new Map<number, number>();
  for (const frame of frames) counts.set(frame, (counts.get(frame) ?? 0) + 1);
  return [...counts.values()].slice(1, -1);
}

/** A little to one side or the other, as clocks are: a quarter of a millisecond at 30 a second. */
const OFFS = [0.007, -0.008, 0.003, 0.006, -0.005, 0.008, -0.002];

/** The frames at places that go on by `step` from `first` on, each a little off. */
const framesAt = (frames: EvenFrames, step: number, first: number, count: number) =>
  Array.from({ length: count }, (_, at) =>
    frames.nearest(first + at * step + (OFFS[at % OFFS.length] ?? 0)),
  );

describe("the frame at a place between two", () => {
  it("is the nearest one", () => {
    const frames = new EvenFrames();
    expect([0, 0.4, 0.6, 1.4, 1.6, 7.2].map((place) => frames.nearest(place))).toEqual([
      0, 0, 1, 1, 2, 7,
    ]);
  });

  // Of frames a second on a screen with so many refreshes a second.
  it.each([
    [30, 60],
    [60, 60],
    [24, 60],
    [25, 60],
    [60, 75],
    [30, 120],
    [25, 120],
    [30, 144],
    [24, 75],
  ])("is as even as can be at %d on a screen of %d, wherever that begins", (fps, refreshes) => {
    const step = fps / refreshes;
    for (let first = 0; first < 1; first += 0.0125) {
      const shown = framesAt(new EvenFrames(), step, first, 900).slice(200);
      const seen = new Set(lengths(shown));
      // Two rates that do not fit take turns between the two numbers that are nearest.
      for (const length of seen) {
        expect([Math.floor(1 / step), Math.ceil(1 / step)], `from ${first}`).toContain(length);
      }
      // Over and over in the same way: any stretch of a second has as many frames as any other.
      const inSecond = shown.slice(refreshes).map((frame, at) => frame - (shown[at] ?? 0));
      expect(new Set(inSecond), `from ${first}`).toEqual(new Set([fps]));
    }
  });

  it("makes up for rates that are not quite the same one frame at a time, not back and forth", () => {
    // At 29.97 on a screen of 60, two refreshes for each leave six over in a hundred seconds.
    const shown = framesAt(new EvenFrames(), 29.97 / 60, 0, 6000);
    expect(lengths(shown).filter((length) => length !== 2)).toEqual([3, 3, 3, 3, 3, 3]);
  });

  it("stays within three quarters of a frame, whatever comes by", () => {
    const frames = new EvenFrames();
    // Slower and slower, and then anywhere.
    let place = 0;
    for (let count = 0; count < 5000; count += 1) {
      place += count < 2500 ? 0.501 : (count * 0.618) % 1.4;
      expect(Math.abs(frames.nearest(place) - place)).toBeLessThanOrEqual(0.75);
    }
  });
});

describe("since when the frame shows", () => {
  it.each([
    [30, 60],
    [60, 60],
    [25, 120],
    [30, 144],
  ])("gets whoever counts on from there to the same frames, at %d on %d", (fps, refreshes) => {
    const step = fps / refreshes;
    for (let first = 0; first < 1; first += 0.0125) {
      const frames = new EvenFrames();
      framesAt(frames, step, first, 200);
      const place = first + 200 * step;
      const frame = frames.nearest(place);
      const { since } = frames;
      expect(since).toBeGreaterThan(0);
      expect(since).toBeLessThan(1);
      for (let count = 1; count < 60; count += 1) {
        const alone = frame + Math.floor(since + count * step);
        expect(alone, `from ${first}`).toBe(frames.nearest(place + count * step));
      }
    }
  });
});
