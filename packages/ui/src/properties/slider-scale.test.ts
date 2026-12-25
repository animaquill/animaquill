import type { PropertySpec } from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import { sliderScaleOf } from "./slider-scale.ts";

const number = (rest: Partial<PropertySpec>): PropertySpec => ({
  path: "x",
  type: "number",
  ...rest,
});

describe("the slider of a number", () => {
  it("goes over the range the property says", () => {
    const scale = sliderScaleOf(number({ min: 0, softMax: 100 }));
    expect(scale?.shareOf(25)).toBe(0.25);
    expect(scale?.shareOf(400)).toBe(1);
    expect(scale?.valueAt(0.5)).toBe(50);
  });

  it("marks where the property starts, when that is inside", () => {
    expect(sliderScaleOf(number({ min: -1, max: 1, default: 0 }))?.mark).toBe(0.5);
    expect(sliderScaleOf(number({ min: 0, max: 1, default: 0 }))?.mark).toBeUndefined();
  });

  it("goes as far as people usually do where nothing says", () => {
    expect(sliderScaleOf(number({ unit: "ratio", min: 0, default: 1 }))?.valueAt(0.5)).toBe(1);
    expect(sliderScaleOf({ path: "r", type: "angle", unit: "deg" })?.valueAt(0)).toBe(-180);
  });

  it("gives shares in whole percents, also over a short range", () => {
    const scale = sliderScaleOf(number({ unit: "ratio", min: 0, max: 1, softMax: 0.3 }));
    expect(scale?.valueAt(0.27)).toBe(0.08);
  });

  it("is not there for a place in the world", () => {
    expect(sliderScaleOf(number({ unit: "world" }))).toBeUndefined();
  });

  it("gives every octave of a frequency the same room", () => {
    const scale = sliderScaleOf(number({ unit: "hz", min: 20, max: 20_480 }));
    expect(scale?.shareOf(40)).toBeCloseTo(0.1);
    expect(scale?.valueAt(0.5)).toBeCloseTo(640, -1);
  });
});
