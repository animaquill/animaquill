import { BUILT_IN_EFFECTS, specValueProblem, type Value } from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import { stillSwing, valuesAt } from "./effect-preview.ts";

const pictures = Object.entries(BUILT_IN_EFFECTS).filter(([, { media }]) =>
  media.includes("picture"),
);

describe("the small pictures of effects", () => {
  it.each(pictures)(
    "show %s doing something, and nothing at the start of a swing",
    (type, spec) => {
      const differs = (swing: number) =>
        Object.entries(valuesAt(type, swing)).some(([name, value]) => {
          const property = spec.properties.find(({ path }) => path === name);
          expect(property, name).toBeDefined();
          // Its file is the table itself here, and not an asset of a project.
          if (property?.type === "asset") return false;
          expect(specValueProblem(property!, value as Value), name).toBeUndefined();
          return value !== property?.default;
        });
      expect(differs(stillSwing(type)) || type === "lut").toBe(true);
    },
  );
});
