import { describe, expect, it } from "vitest";
import type { ReadinessStretch } from "../preview/readiness.ts";
import { RULER_HEIGHT, type Hit } from "./editor.ts";
import { placeOf, stretchAt } from "./readiness-place.ts";

const SLOW: ReadinessStretch = { kind: "dropped", from: 2, to: 4, causes: [{ kind: "draw" }] };
const SHORT: ReadinessStretch = { ...SLOW, from: 6, to: 6.01 };

/** Ten pixels a second, scrolled by some, with something of the ruler under the pointer. */
const editorAt = (hit: Hit = { kind: "ruler" }, scrolled = 0) => ({
  width: 100,
  xAt: (seconds: number) => seconds * 10 - scrolled,
  hitAt: () => hit,
});
const at = (x: number, y = RULER_HEIGHT - 2) => ({ x, y, shift: false, alt: false, mod: false });

describe("where a stretch that plays badly is on the ruler", () => {
  it("is as wide as it lasts, at least something to point at, and only what is in sight", () => {
    expect(placeOf(editorAt(), SLOW)).toEqual({ left: 20, width: 20 });
    expect(placeOf(editorAt(), SHORT)).toEqual({ left: 60, width: 4 });
    expect(placeOf(editorAt(undefined, 30), SLOW)).toEqual({ left: 0, width: 10 });
    expect(placeOf(editorAt(undefined, 50), SLOW)).toBeUndefined();
  });

  it("is found along the bottom of the ruler, and nowhere else", () => {
    const find = (x: number, y?: number) => stretchAt(editorAt(), [SLOW, SHORT], at(x, y));
    expect(find(25)).toBe(SLOW);
    expect(find(62)).toBe(SHORT);
    expect(find(45)).toBeUndefined();
    expect(find(25, RULER_HEIGHT / 2)).toBeUndefined();
    expect(find(25, RULER_HEIGHT)).toBeUndefined();
  });

  it("gives way to what can be taken there, but not to the band between the marks", () => {
    const on = (hit: Hit) => stretchAt(editorAt(hit), [SLOW], at(25));
    expect(on({ kind: "marks", part: "both" })).toBe(SLOW);
    expect(on({ kind: "marks", part: "in" })).toBeUndefined();
    expect(on({ kind: "end" })).toBeUndefined();
  });
});
