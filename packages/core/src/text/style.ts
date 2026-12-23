import {
  BUILT_IN_PROPERTIES,
  DEFAULT_FONT,
  TRANSPARENT,
  isAnimation,
  propertyValueProblem,
  type Properties,
  type PropertyValue,
  type Value,
} from "@animaquill/schema";
import { entryOf } from "../model.ts";

/** What a property of a text goes by when nothing says it, as shares of another one of the text. */
const DERIVED: Readonly<Record<string, { readonly of: string; readonly times?: number }>> = {
  "text.stroke.width": { of: "text.size", times: 0.12 },
  "text.second.font": { of: "text.font" },
  "text.second.size": { of: "text.size", times: 0.6 },
  "text.second.color": { of: "text.color" },
};

/**
 * What a property of a text is, where `stored` says what is written for a path at the moment asked
 * about: that, or else its default, or else what it goes by, such as a stroke by the size. One place
 * for all of them, for what draws, what lays out and what the controls show. Undefined only for what
 * has none of these, such as the width that lines break at.
 */
export function textValue(
  path: string,
  stored: (path: string) => Value | undefined,
): Value | undefined {
  const own = stored(path);
  if (own !== undefined) return own;
  const fixed = entryOf(BUILT_IN_PROPERTIES, path)?.default;
  if (fixed !== undefined) return fixed;
  const derived = entryOf(DERIVED, path);
  if (!derived) return undefined;
  const base = textValue(derived.of, stored);
  return typeof base === "number" && derived.times !== undefined ? base * derived.times : base;
}

/** Whether a color shows anything: what a text has a color for is there when it does. */
export const isVisibleColor = (value: Value | undefined): boolean =>
  typeof value === "string" &&
  value !== TRANSPARENT &&
  !(value.length === 9 && value.slice(7) === "00");

/** What the layout of a text goes by. Lengths are world units, spacing and line height as written. */
export interface TextLayoutStyle {
  readonly font: string;
  readonly size: number;
  readonly weight: number;
  readonly italic: boolean;
  readonly align: "left" | "center" | "right";
  readonly lineHeight: number;
  readonly spacing: number;
  /** Around the text, within its box, for a background. 0 without one. */
  readonly padding: number;
  readonly emphasisScale: number;
  readonly second: { readonly font: string; readonly size: number; readonly gap: number };
  /** `transform.width`: where lines break and how wide the box is. Without it the box goes along. */
  readonly width?: number;
}

const plainOf = (value: PropertyValue | undefined): Value | undefined =>
  value !== undefined && isAnimation(value) ? value.keys[0]?.value : value;

/**
 * What the layout of a text goes by, out of its properties: those it was given by `inherited`. What
 * has keys counts by its first one, so that no line changes over time and the box stays: a text that
 * gets bolder keeps its lines. What is no value of its property counts as its default.
 */
export function layoutStyleOf(properties: Properties): TextLayoutStyle {
  const stored = (path: string) => {
    const value = plainOf(entryOf(properties, path));
    return value === undefined || propertyValueProblem(path, value) ? undefined : value;
  };
  const number = (path: string) => textValue(path, stored) as number;
  const font = (path: string) => (textValue(path, stored) ?? DEFAULT_FONT) as string;
  const background = entryOf(properties, "text.background.color");
  // A background that fades in has its room from the start, or the box would grow.
  const shows =
    background !== undefined && isAnimation(background)
      ? background.keys.some(({ value }) => isVisibleColor(value))
      : isVisibleColor(background);
  const width = stored("transform.width");
  return {
    font: font("text.font"),
    size: number("text.size"),
    weight: number("text.weight"),
    italic: textValue("text.italic", stored) === true,
    align: textValue("text.align", stored) as TextLayoutStyle["align"],
    lineHeight: number("text.lineHeight"),
    spacing: number("text.spacing"),
    padding: shows ? number("text.background.padding") : 0,
    emphasisScale: number("text.emphasis.scale"),
    second: {
      font: font("text.second.font"),
      size: number("text.second.size"),
      gap: number("text.second.gap"),
    },
    ...(typeof width === "number" && width > 0 && { width }),
  };
}
