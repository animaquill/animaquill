import { describe, expect, it } from "vitest";
import { bounces, changeOf, isEmpty, wentRight } from "./pictures.ts";
import { boxAt, gradient, plain } from "./test-pictures.ts";

const slide = (at: (n: number) => number, count = 40) =>
  Array.from({ length: count }, (_, n) => boxAt(at(n / (count - 1))));
/** To the right with a slowing end, there after 0.6 of the time. */
const eased = (t: number) => 10 + 120 * (1 - (1 - Math.min(1, t / 0.6)) ** 3);

describe("a small picture", () => {
  it("is empty where it is one color or a gradient, and not with a small thing on it", () => {
    expect(isEmpty(plain())).toBe(true);
    expect(isEmpty(gradient())).toBe(true);
    expect(isEmpty(boxAt(40))).toBe(false);
  });

  it("differs from another by the share that changed", () => {
    expect(changeOf(plain(), plain()).share).toBe(0);
    expect(changeOf(plain(), boxAt(40)).share).toBeCloseTo(100 / (160 * 90), 3);
  });
});

describe("what moves", () => {
  it("is told by how far to the right it gets", () => {
    expect(wentRight(slide(eased))).toBeGreaterThan(0.6);
    expect(wentRight(slide((t) => 130 - 120 * t))).toBeLessThan(0.1);
    expect(wentRight(slide(() => 60))).toBe(0);
  });

  it("bounces where it comes back after it was there, not where it only slows down", () => {
    const swing = (t: number) =>
      t < 0.6 ? 0 : 5 * Math.sin((t - 0.6) * 40) * Math.exp(-(t - 0.6) * 14);
    expect(bounces(slide((t) => eased(t) + swing(t)))).toBe(true);
    expect(bounces(slide(eased))).toBe(false);
    expect(bounces(slide(() => 60))).toBe(false);
    // Also where the picture goes away at the end.
    const gone = [...slide((t) => eased(t) + swing(t)), plain()];
    expect(bounces(gone)).toBe(true);
    expect(bounces([...slide(eased), plain()])).toBe(false);
  });
});
