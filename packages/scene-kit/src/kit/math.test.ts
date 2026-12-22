import { afterEach, expect, test, vi } from "vitest";
import { digitsOf, formatNumber } from "./format.ts";
import { easeOf, mix, progress, random, spring } from "./math.ts";
import { particlesOf, wrap } from "./swarm.ts";

afterEach(() => void vi.unstubAllGlobals());

test("progress is 0 before and 1 after", () => {
  expect(progress(0.5, 1, 2)).toBe(0);
  expect(progress(1, 1, 2)).toBe(0);
  expect(progress(2, 1, 2)).toBe(0.5);
  expect(progress(3, 1, 2)).toBe(1);
  expect(progress(9, 1, 2)).toBe(1);
  expect(progress(2, 1, 2, "inQuad")).toBeCloseTo(0.25);
  // No time at all is a step.
  expect(progress(1, 1, 0)).toBe(0);
  expect(progress(1.01, 1, 0)).toBe(1);
});

test("every ease starts at 0 and ends at 1", () => {
  for (const way of ["in", "out", "inOut", "outIn"]) {
    for (const shape of [
      "Quad",
      "Cubic",
      "Quart",
      "Quint",
      "Sine",
      "Expo",
      "Circ",
      "Back",
      "Elastic",
      "Bounce",
    ]) {
      const ease = easeOf(`${way}${shape}`);
      expect(ease(0), `${way}${shape}`).toBeCloseTo(0, 2);
      expect(ease(1), `${way}${shape}`).toBeCloseTo(1, 2);
    }
  }
  expect(easeOf("outBack(3)")(0.5)).toBeGreaterThan(easeOf("outBack(1)")(0.5));
});

test("an ease that does not exist is said, and the scene goes on", () => {
  const said = vi.fn();
  vi.stubGlobal("reportError", said);
  expect(easeOf("easeOutExpo")(0.3)).toBe(0.3);
  expect(String(said.mock.calls[0]?.[0])).toContain('no ease "easeOutExpo"');
});

test("a spring brings its own duration and comes to rest", () => {
  const pop = spring({ bounce: 0.4, duration: 0.5 });
  expect(pop.settlingDuration).toBeGreaterThan(0.4);
  expect(pop.settlingDuration).toBeLessThan(5);
  expect(progress(pop.settlingDuration, 0, 0.01, pop)).toBe(1);
  const way = Array.from({ length: 100 }, (_, at) => pop.ease(at / 100));
  expect(Math.max(...way)).toBeGreaterThan(1);
});

test("random numbers are the same every time, and others for another seed", () => {
  const take = (seed?: number) => Array.from({ length: 1000 }, random(seed));
  expect(take(4)).toEqual(take(4));
  expect(take()).toEqual(take(1));
  expect(take(4)).not.toEqual(take(5));
  const all = take(9);
  expect(Math.min(...all)).toBeGreaterThanOrEqual(0);
  expect(Math.max(...all)).toBeLessThan(1);
  expect(all.reduce((sum, one) => sum + one, 0) / 1000).toBeCloseTo(0.5, 1);
});

test("mix", () => {
  expect(mix(10, 20, 0)).toBe(10);
  expect(mix(10, 20, 0.5)).toBe(15);
  expect(mix(10, 20, 1.2)).toBe(22);
});

test("numbers as one writes them", () => {
  expect(formatNumber(1234567, {})).toBe("1,234,567");
  expect(formatNumber(999, {})).toBe("999");
  expect(formatNumber(1234.5, { digits: 2, prefix: "¥", suffix: " 元" })).toBe("¥1,234.50 元");
  expect(formatNumber(2024, { separator: "" })).toBe("2024");
  expect(formatNumber(-1500, {})).toBe("-1,500");
  // On its way up to 0 there is no "-0".
  expect(formatNumber(-0.2, {})).toBe("0");
  expect(formatNumber(1234.56789, { digits: 5 })).toBe("1,234.56789");
  expect([digitsOf(3), digitsOf(4.2), digitsOf(0.125)]).toEqual([0, 1, 3]);
});

test("particles only depend on their seed, and the close ones come last", () => {
  const size = { width: 1920, height: 1080 };
  const all = particlesOf(200, 3, size, ["#f00", "#0f0"]);
  expect(all).toEqual(particlesOf(200, 3, size, ["#f00", "#0f0"]));
  expect(all).not.toEqual(particlesOf(200, 4, size, ["#f00", "#0f0"]));
  expect(all.map(({ index }) => index)).toEqual(all.map((_, index) => index));
  expect(all.map(({ depth }) => depth)).toEqual(
    all.map(({ depth }) => depth).toSorted((a, b) => a - b),
  );
  for (const { x, y } of all) {
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x).toBeLessThan(1920);
    expect(y).toBeLessThan(1080);
  }
  expect(new Set(all.map(({ color }) => color)).size).toBe(2);
});

test("what goes out on one side comes in on the other, out of sight", () => {
  expect(wrap(50, 100, 10)).toBe(50);
  expect(wrap(111, 100, 10)).toBe(-9);
  expect(wrap(-11, 100, 10)).toBe(109);
  expect(wrap(-1000, 100, 10)).toBeGreaterThanOrEqual(-10);
});
