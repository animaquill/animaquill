import { describe, expect, it } from "vitest";
import { keyRange } from "./colors.ts";

/** What the shader does with these numbers is in looks.spec.ts of the editor. */
describe("how far a green screen goes", () => {
  it("never takes gray, which is 1 off any screen, and takes more the more tolerant it is", () => {
    let before = 0;
    for (const tolerance of [0.05, 0.1, 0.2, 0.35, 0.5, 0.7, 1]) {
      for (const softness of [0, 0.2, 1]) {
        const range = keyRange(tolerance, softness);
        expect(range.tolerance + range.softness).toBeLessThanOrEqual(1);
        expect(range.softness).toBeGreaterThan(0);
      }
      const { tolerance: gone } = keyRange(tolerance, 0.2);
      expect(gone).toBeGreaterThan(before);
      before = gone;
    }
  });

  it("takes the shaded parts of a screen along with what people start with", () => {
    expect(keyRange(0.35, 0.2).tolerance).toBeGreaterThan(0.45);
  });
});
