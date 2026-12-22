import { describe, expect, it } from "vitest";
import { outputIssues, shareOff, type Glimpse, type GlimpsedText } from "./output-check.ts";

const TARGET = -14;
const flat = (value: number) => new Uint8Array(16).fill(value);

/** Glimpses twice a second, of what `gray` says at each moment. */
const glimpsesOf = (
  seconds: number,
  gray: (at: number) => number | Uint8Array,
  texts?: (at: number) => readonly GlimpsedText[],
): Glimpse[] =>
  Array.from({ length: seconds * 2 }, (_, index) => {
    const at = index / 2;
    const picture = gray(at);
    return {
      seconds: at,
      gray: typeof picture === "number" ? flat(picture) : picture,
      ...(texts && { texts: texts(at) }),
    };
  });

const sound = {
  integrated: -14.2,
  truePeak: -1.5,
  silent: false,
  silences: [],
  clips: [],
};
const range = (to: number) => ({ from: 0, to });
/** A picture that is never the same twice. */
const moving = (at: number) => 50 + ((at * 2) % 20) * 8;

describe("what to look at in a video", () => {
  it("has nothing to say of one that is fine", () => {
    const glimpses = glimpsesOf(20, moving);
    expect(outputIssues({ range: range(20), glimpses, sound, target: TARGET })).toEqual([]);
  });

  it("finds black that lasts, also at the very end, and not a cut to black", () => {
    const glimpses = glimpsesOf(12, (at) =>
      (at >= 2 && at < 3) || (at >= 5 && at < 7) || at >= 10 ? 4 : moving(at),
    );
    expect(outputIssues({ range: range(12), glimpses, target: TARGET })).toEqual([
      { kind: "black", from: 5, to: 7 },
      { kind: "black", from: 10, to: 12 },
    ]);
  });

  it("says so of a short video that is black all the way", () => {
    const glimpses = glimpsesOf(1, () => 0);
    expect(outputIssues({ range: range(1), glimpses, target: TARGET })).toEqual([
      { kind: "black", from: 0, to: 1 },
    ]);
  });

  it("finds a picture that stands still for long, whatever noise is on it", () => {
    const glimpses = glimpsesOf(30, (at) =>
      at >= 4 && at < 18 ? 90 + (Math.round(at * 2) % 2) : moving(at),
    );
    expect(outputIssues({ range: range(30), glimpses, target: TARGET })).toEqual([
      { kind: "frozen", from: 4, to: 17.5 },
    ]);
  });

  it("sees one cell change", () => {
    const glimpses = glimpsesOf(30, (at) => {
      const picture = flat(90);
      picture[3] = Math.round(at * 2) % 2 === 0 ? 90 : 120;
      return picture;
    });
    expect(outputIssues({ range: range(30), glimpses, target: TARGET })).toEqual([]);
  });

  it("puts the places of the sound on the timeline", () => {
    const issues = outputIssues({
      range: { from: 100, to: 130 },
      glimpses: [],
      sound: {
        ...sound,
        silences: [
          { from: 1, to: 2 },
          { from: 10, to: 16 },
        ],
        clips: [{ from: 20, to: 20.01 }],
      },
      target: TARGET,
    });
    expect(issues).toEqual([
      { kind: "silent", from: 110, to: 116 },
      { kind: "clipping", from: 120, to: 120.01 },
    ]);
  });

  it("says once that a video has no sound to hear", () => {
    const issues = outputIssues({
      range: range(9),
      glimpses: [],
      sound: { ...sound, integrated: undefined, silent: true, silences: [{ from: 0, to: 9 }] },
      target: TARGET,
    });
    expect(issues).toEqual([{ kind: "silent", from: 0, to: 9 }]);
  });

  it("says when it is far quieter than players expect", () => {
    const quiet = { ...sound, integrated: -27 };
    expect(outputIssues({ range: range(9), glimpses: [], sound: quiet, target: TARGET })).toEqual([
      { kind: "loudness", from: 0, to: 9, loudness: -27 },
    ]);
  });

  it("finds text that stays half off the picture, and not text on its way in", () => {
    const at = (x: number, text: string): GlimpsedText => ({
      layer: "c",
      text,
      x,
      y: 0.4,
      width: 0.5,
      height: 0.1,
    });
    const glimpses = glimpsesOf(4, moving, (seconds) => [
      at(0.8, "cut"),
      at(1.2 - seconds * 0.3, "flies in"),
      at(0.2, "fine"),
    ]);
    expect(outputIssues({ range: range(4), glimpses, target: TARGET })).toEqual([
      { kind: "text-cut", from: 0, to: 4, text: "cut", layer: "c" },
    ]);
  });

  it("measures how much of a box is off the picture", () => {
    expect(shareOff({ x: 0, y: 0, width: 1, height: 1 })).toBe(0);
    expect(shareOff({ x: -0.1, y: 0, width: 0.2, height: 0.1 })).toBeCloseTo(0.5);
    expect(shareOff({ x: 2, y: 0, width: 0.2, height: 0.1 })).toBe(1);
  });
});
