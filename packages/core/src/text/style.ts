import {
  BUILT_IN_PROPERTIES,
  DEFAULT_FONT,
  TRANSPARENT,
  isAnimation,
  propertyValueProblem,
} from "@animaquill/schema/properties";
import type { Properties, PropertyValue, Value } from "@animaquill/schema";
import { sample, type Channel, type Channels } from "../curve.ts";

/** The compositor has this file too, so it brings in nothing that is large, like `model.ts`. */
const entryOf = <T>(record: Readonly<Record<string, T>> | undefined, key: string): T | undefined =>
  record && Object.hasOwn(record, key) ? record[key] : undefined;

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

/** What is no value of its property counts as nothing said. */
const valid = (path: string, value: Value | undefined): Value | undefined =>
  value === undefined || propertyValueProblem(path, value) ? undefined : value;

/** `shows` says whether a background shows at any moment. */
function layoutStyleBy(
  stored: (path: string) => Value | undefined,
  shows: boolean,
): TextLayoutStyle {
  const number = (path: string) => textValue(path, stored) as number;
  const font = (path: string) => (textValue(path, stored) ?? DEFAULT_FONT) as string;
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

const BACKGROUND = "text.background.color";

/**
 * What the layout of a text goes by, out of its properties: those it was given by `inherited`. What
 * has keys counts by its first one, so that no line changes over time and the box stays: a text that
 * gets bolder keeps its lines. What is no value of its property counts as its default.
 */
export function layoutStyleOf(properties: Properties): TextLayoutStyle {
  const background = entryOf(properties, BACKGROUND);
  // A background that fades in has its room from the start, or the box would grow.
  const shows =
    background !== undefined && isAnimation(background)
      ? background.keys.some(({ value }) => isVisibleColor(value))
      : isVisibleColor(background);
  return layoutStyleBy((path) => valid(path, plainOf(entryOf(properties, path))), shows);
}

const firstOf = (channel: Channel | undefined): Value | undefined =>
  channel?.kind === "curve" ? channel.values[0] : channel?.value;

/** The same out of the channels of a layer, for who draws it. */
export function layoutStyleIn(channels: Channels): TextLayoutStyle {
  const background = channels[BACKGROUND];
  const shows =
    background?.kind === "curve"
      ? [...background.values].some((value) => isVisibleColor(value))
      : isVisibleColor(background?.value);
  return layoutStyleBy((path) => valid(path, firstOf(channels[path])), shows);
}

/** How a text looks at a moment, apart from its layout. Lengths are world units. */
export interface TextLook {
  readonly color: string;
  readonly secondColor: string;
  readonly emphasisColor: string;
  /** Of the word that is being said, when it has a color of its own. */
  readonly speakingColor?: string;
  /** How much larger a word gets when its moment comes. */
  readonly speakingPop?: number;
  /** Of what was already said, when it has a color of its own. */
  readonly spokenColor?: string;
  readonly stroke?: { readonly color: string; readonly width: number };
  readonly shadow?: {
    readonly color: string;
    readonly x: number;
    readonly y: number;
    readonly blur: number;
  };
  readonly background?: {
    readonly color: string;
    readonly padding: number;
    readonly radius: number;
    readonly shape: "block" | "line";
  };
  /** As the layout has them at the start, these change without breaking other lines. */
  readonly weight: number;
  readonly spacing: number;
}

/** A curve can run past what a property takes on its way: that counts as the limit. */
function withinLimits(path: string, value: Value | undefined): Value | undefined {
  const spec = entryOf(BUILT_IN_PROPERTIES, path);
  if (typeof value !== "number" || !Number.isFinite(value)) return valid(path, value);
  return Math.min(Math.max(value, spec?.min ?? -Infinity), spec?.max ?? Infinity);
}

/** How a text looks when the clock of its clip reads this. */
export function textLookAt(channels: Channels, clock: number): TextLook {
  const stored = (path: string) => {
    const channel = channels[path];
    return channel && withinLimits(path, sample(channel, clock));
  };
  const number = (path: string) => textValue(path, stored) as number;
  const color = (path: string) => textValue(path, stored) as string;
  const shown = (path: string) => {
    const value = color(path);
    return isVisibleColor(value) ? value : undefined;
  };
  const speakingColor = shown("text.speaking.color");
  const speakingPop = number("text.speaking.pop");
  const spokenColor = shown("text.spoken.color");
  const stroke = shown("text.stroke.color");
  const strokeWidth = number("text.stroke.width");
  const shadow = shown("text.shadow.color");
  const background = shown(BACKGROUND);
  return {
    color: color("text.color"),
    secondColor: color("text.second.color"),
    emphasisColor: color("text.emphasis.color"),
    ...(speakingColor && { speakingColor }),
    ...(speakingPop > 0 && { speakingPop }),
    ...(spokenColor && { spokenColor }),
    ...(stroke && strokeWidth > 0 && { stroke: { color: stroke, width: strokeWidth } }),
    ...(shadow && {
      shadow: {
        color: shadow,
        x: number("text.shadow.x"),
        y: number("text.shadow.y"),
        blur: number("text.shadow.blur"),
      },
    }),
    ...(background && {
      background: {
        color: background,
        padding: number("text.background.padding"),
        radius: number("text.background.radius"),
        shape: color("text.background.shape") as "block" | "line",
      },
    }),
    weight: number("text.weight"),
    spacing: number("text.spacing"),
  };
}
