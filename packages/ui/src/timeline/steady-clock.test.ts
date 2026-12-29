import { EvenFrames } from "@animaquill/core/even-frames";
import { describe, expect, it } from "vitest";
import { SteadyClock } from "./steady-clock.ts";

const REFRESH_MS = 1000 / 60;

interface Sound {
  /** How much of it the device takes at a time, in milliseconds. */
  readonly block: number;
  /** How much faster than the clock of the screen it runs, in parts of a million. */
  readonly fasterBy?: number;
}

/**
 * What each refresh of a screen reads. The page gets to it a little later each time, and the clock
 * of the sound says where the block began that the device has.
 */
function* refreshes(seconds: number, { block, fasterBy = 0 }: Sound) {
  const lates = [3, 5, 2, 8, 4, 3, 6];
  for (let count = 0; count < seconds * 60; count += 1) {
    const at = count * REFRESH_MS;
    const plays = (at + (lates[count % lates.length] ?? 0)) * (1 + fasterBy / 1e6);
    yield { at, plays, sound: Math.floor(plays / block) * block };
  }
}

/** For how many refreshes each frame showed, but the first and the last, which are cut off. */
function lengths(frames: readonly number[]): number[] {
  const counts = new Map<number, number>();
  for (const frame of frames) counts.set(frame, (counts.get(frame) ?? 0) + 1);
  return [...counts.values()].slice(1, -1);
}

describe("the time of the picture", () => {
  // As browsers have them: on a Mac, on Windows, and what takes a lot at once, as over Bluetooth.
  it.each([256 / 48, 10, 1024 / 48])("goes on evenly with sound in blocks of %d ms", (block) => {
    const clock = new SteadyClock();
    let before: number | undefined;
    for (const { at, plays, sound } of refreshes(20, { block })) {
      const time = clock.read(sound, at);
      if (before !== undefined && at > 1000) {
        expect(Math.abs(time - before - REFRESH_MS)).toBeLessThan(0.4);
        // Somewhere in the block that plays.
        expect(plays - time).toBeGreaterThan(-3);
        expect(plays - time).toBeLessThan(block + 3);
      }
      before = time;
    }
  });

  it("stays with sound that runs faster or slower than the screen", () => {
    for (const fasterBy of [-300, 300]) {
      const clock = new SteadyClock();
      let off = 0;
      for (const { at, plays, sound } of refreshes(120, { block: 5, fasterBy })) {
        off = plays - clock.read(sound, at);
      }
      expect(Math.abs(off)).toBeLessThan(8);
    }
  });

  it("starts where the sound is", () => {
    expect(new SteadyClock().read(1234.5, 99)).toBe(1234.5);
  });

  it("waits for sound that stands still, and goes on with it without going back", () => {
    const clock = new SteadyClock();
    let before = clock.read(100, 0);
    let at = 0;
    for (let count = 0; count < 60; count += 1) {
      const time = clock.read(100, (at += REFRESH_MS));
      expect(time).toBeGreaterThanOrEqual(before);
      before = time;
    }
    expect(before).toBeLessThanOrEqual(130);
    let sound = 100;
    for (let count = 0; count < 300; count += 1) {
      const time = clock.read((sound += REFRESH_MS), (at += REFRESH_MS));
      expect(time).toBeGreaterThanOrEqual(before);
      before = time;
    }
    expect(before - sound).toBeLessThan(1);
  });

  it("is with the sound at once where that leapt, and after refreshes that did not come", () => {
    const clock = new SteadyClock();
    clock.read(0, 0);
    expect(clock.read(500, 17)).toBe(500);
    // Nobody looked for ten seconds, in which the sound went on.
    expect(clock.read(10_520, 10_037)).toBeCloseTo(10_520);
  });
});

describe("both together", () => {
  it.each([
    [30, 2],
    [60, 1],
  ])("show each of %d frames a second for %d refreshes of a screen of 60", (fps, refreshesEach) => {
    for (const block of [128 / 48, 256 / 48, 10, 1024 / 48]) {
      const clock = new SteadyClock();
      const frames = new EvenFrames();
      const shown: number[] = [];
      for (const { at, sound } of refreshes(20, { block, fasterBy: 100 })) {
        const place = (clock.read(sound, at) * fps) / 1000;
        if (at > 1000) shown.push(frames.nearest(place));
      }
      const even = lengths(shown).filter((length) => length === refreshesEach).length;
      expect(even / lengths(shown).length).toBeGreaterThan(0.98);
      const last = shown.at(-1) ?? 0;
      expect(new Set(shown).size).toBeGreaterThan((last - (shown[0] ?? 0)) * 0.995);
    }
  });
});
