import type { PropertySpec } from "@animaquill/schema";
import { withinLimits } from "./scrub.ts";

/** How a slider stands for the values of a property, as shares from 0 at its left to 1. */
export interface SliderScale {
  /** Where a value is. What goes further than the slider is at its end. */
  shareOf(value: number): number;
  valueAt(share: number): number;
  /** Where the value is that a property starts from, when that is somewhere inside. */
  readonly mark: number | undefined;
}

/** How far a hand usually goes with a property that has no range of its own, by unit. */
const USUAL: Readonly<Record<string, readonly [number, number]>> = {
  ratio: [0, 2],
  deg: [-180, 180],
};
/** A length that starts at 0, such as how far something gets blurred. */
const USUAL_LENGTH = [0, 100] as const;

function rangeOf(spec: PropertySpec): readonly [number, number] | undefined {
  const { unit = "", min, max, softMin, softMax } = spec;
  const [low, high] = [softMin ?? min, softMax ?? max];
  if (low !== undefined && high !== undefined) return high > low ? [low, high] : undefined;
  if (Object.hasOwn(USUAL, unit)) return USUAL[unit];
  return unit === "world" && min === 0 ? USUAL_LENGTH : undefined;
}

/** A value with as many digits as a slider can tell apart, and a share in whole percents. */
function rounded(value: number, reach: number, unit?: string): number {
  const least = unit === "ratio" ? 0.01 : 0;
  const step = Math.max(10 ** Math.floor(Math.log10(reach / 100) + 1e-9), least);
  return Math.round(value / step) * step;
}

/**
 * The slider of a number, or none for one that can be anything, such as a place in the world. How
 * often something goes, in hertz, is spread out as people hear it: each octave takes as much room.
 */
export function sliderScaleOf(spec: PropertySpec): SliderScale | undefined {
  if (spec.type !== "number" && spec.type !== "angle") return undefined;
  const range = rangeOf(spec);
  if (!range) return undefined;
  const [low, high] = range;
  const byRatio = spec.unit === "hz" && low > 0;
  const shareOf = (value: number) => {
    const share = byRatio
      ? Math.log(Math.max(value, low) / low) / Math.log(high / low)
      : (value - low) / (high - low);
    return Math.min(Math.max(share, 0), 1);
  };
  const start = spec.default;
  const inside = typeof start === "number" && start > low && start < high;
  return {
    shareOf,
    valueAt(share) {
      const value = byRatio ? low * (high / low) ** share : low + share * (high - low);
      return withinLimits(spec, rounded(value, byRatio ? value : high - low, spec.unit));
    },
    mark: inside ? shareOf(start) : undefined,
  };
}
