import { builtInEffect } from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import { STARTING_VALUES, startingValues } from "./effect-place.ts";

describe("what an effect from the interface starts with", () => {
  it("is something else than the format's own, which would change nothing, within its limits", () => {
    for (const [type, values] of Object.entries(STARTING_VALUES)) {
      const specs = builtInEffect(type)?.properties ?? [];
      for (const [path, value] of Object.entries(values)) {
        const param = specs.find((spec) => spec.path === path);
        expect(param, `${type}.${path}`).toBeDefined();
        expect(value).not.toBe(param?.default);
        expect(value).toBeGreaterThanOrEqual(param?.min ?? -Infinity);
        expect(value).toBeLessThanOrEqual(param?.max ?? Infinity);
      }
    }
  });

  it("leaves those that do something as they are, or have to stay flat", () => {
    expect(startingValues("eq")).toEqual({});
    expect(startingValues("toString")).toEqual({});
  });
});
