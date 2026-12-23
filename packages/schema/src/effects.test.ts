import { describe, expect, it } from "vitest";
import { ExtensionName } from "./basics.ts";
import { BUILT_IN_EFFECTS, EFFECT_CATEGORIES, parameterOf } from "./effects.ts";
import { specValueIssue } from "./properties.ts";

const all = Object.entries(BUILT_IN_EFFECTS);
const pictures = all.filter(([, { media }]) => media.includes("picture"));

describe("the effects that come with the editor", () => {
  it("are the ones of the project format", () => {
    expect(pictures.map(([type]) => type).toSorted()).toEqual([
      "aberration",
      "blur",
      "brightness",
      "chroma-key",
      "contrast",
      "crop",
      "flip",
      "glow",
      "grain",
      "hue",
      "lut",
      "mosaic",
      "motion-blur",
      "outline",
      "pixelate",
      "reflection",
      "round",
      "saturation",
      "shadow",
      "sharpen",
      "temperature",
      "tones",
      "vignette",
    ]);
  });

  it.each(all)("%s starts from values that it can have", (type, { category, properties }) => {
    expect(ExtensionName.safeParse(type).success).toBe(true);
    expect(EFFECT_CATEGORIES).toContain(category);
    for (const property of properties) {
      if (property.default === undefined) expect(property.type).toBe("asset");
      else expect(specValueIssue(property, property.default)).toBeUndefined();
    }
  });

  it.each(pictures)("%s shows at once when it is put on from the interface", (type, spec) => {
    for (const [name, value] of Object.entries(spec.start ?? {})) {
      const property = parameterOf(spec, name);
      expect(property, name).toBeDefined();
      if (!property) continue;
      expect(specValueIssue(property, value), name).toBeUndefined();
      expect(value, name).not.toBe(property.default);
    }
    // The ones from before have theirs in the interface, and a table of colors comes from a file.
    const without = ["brightness", "contrast", "saturation", "temperature", "blur", "crop", "lut"];
    expect(spec.start === undefined).toBe(without.includes(type));
  });
});
