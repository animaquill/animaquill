import blur from "./blur.ts";
import type { EffectCode } from "./code.ts";
import { brightness, contrast, saturation } from "./color.ts";
import { chromaKey, hue, lut, tones } from "./colors.ts";
import crop from "./crop.ts";
import { aberration, glow, grain, mosaic, motionBlur, pixelate, sharpen } from "./looks.ts";
import { flip, outline, reflection, round, shadow, vignette } from "./shapes.ts";
import temperature from "./temperature.ts";

export type { EffectBox, EffectCode, EffectFrame, EffectHost } from "./code.ts";
export { temperatureGains } from "./temperature.ts";

/**
 * The code of the effects that come with the editor, by name, as the project format has them.
 * What is not here is left out of the picture, which the plan says already: see `PlannedEffect`.
 *
 * What they cost goes by how often each reads the picture, for each pixel that the clip has on the
 * screen; at 1080p the graphics of a plain laptop have room for some 150 reads in a thirtieth of a second:
 *
 * - once or twice: brightness, contrast, saturation, temperature, hue, tones, lut, crop, round,
 *   flip, vignette, grain, reflection;
 * - a few: aberration 3, chroma-key 10, glow up to 25, as its light is a quarter of the pixels or
 *   fewer;
 * - many: pixelate and mosaic 17, sharpen up to 28, motion-blur 32, whatever its distance;
 * - blur, shadow and the blurry mosaic: a Gaussian blur, which gets cheaper once it is wide, as it
 *   works on smaller copies, see `blurLevels`;
 * - outline puts the shape down 32 times at the width it starts with, and at most 88 times.
 *
 * What paints outside the box of the clip makes the picture larger by as much for those after it.
 * One that changes nothing at its values is not run at all, see `effectValuesAt`.
 */
export const BUILT_IN_EFFECT_CODE: Readonly<Record<string, EffectCode>> = {
  brightness,
  contrast,
  saturation,
  temperature,
  hue,
  tones,
  lut,
  blur,
  "motion-blur": motionBlur,
  sharpen,
  crop,
  round,
  outline,
  shadow,
  reflection,
  flip,
  glow,
  vignette,
  grain,
  aberration,
  pixelate,
  mosaic,
  "chroma-key": chromaKey,
};

export const effectCodeOf = (type: string): EffectCode | undefined =>
  Object.hasOwn(BUILT_IN_EFFECT_CODE, type) ? BUILT_IN_EFFECT_CODE[type] : undefined;

/** Whether an effect is drawn by shaders, which a browser without WebGL 2 cannot run. */
export const effectNeedsShaders = (type: string): boolean => effectCodeOf(type)?.shaders === true;
