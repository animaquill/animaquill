import type { PropertySpec } from "@animaquill/schema";
import { formatSpeed } from "../timeline/speed.ts";
import { formatPan, formatVolume, parsePan, parseVolume } from "./sound-scale.ts";

/** How many digits people get to see. What is saved keeps what they typed. */
const SHOWN_DIGITS = 2;
/** Enough for anything a person means, and it keeps float noise out of project files. */
const KEPT_DIGITS = 6;
/** What one pixel of dragging is worth, by unit. */
const STEPS: Readonly<Record<string, number>> = {
  world: 1,
  deg: 1,
  ratio: 0.01,
  count: 0.25,
  hz: 0.05,
  db: 0.1,
  dbtp: 0.1,
  ms: 0.5,
  x: 0.05,
  q: 0.01,
  speed: 0.01,
};
const DEFAULT_STEP = 0.01;
/** What one press of an arrow key is worth, by unit, where that is more than a pixel of dragging. */
const KEY_STEPS: Readonly<Record<string, number>> = {
  count: 1,
  hz: 1,
  db: 1,
  ms: 1,
  semitone: 1,
  q: 0.1,
  speed: 0.05,
};

export interface ScrubKeys {
  readonly shift: boolean;
  readonly alt: boolean;
}

const fixed = (value: number, digits: number) => Number(value.toFixed(digits));

const limited = (value: number, low: number | undefined, high: number | undefined) =>
  Math.min(Math.max(value, low ?? -Infinity), high ?? Infinity);

/** A count, such as how many steps, only takes whole numbers. */
const whole = (spec: PropertySpec, value: number) =>
  spec.unit === "count" ? Math.round(value) : value;

/** Where a sound sits reads as left and right, from the middle. */
const isPan = ({ path }: PropertySpec) => path === "audio.pan";

/** A share reads better as a percentage, and it is what people expect of opacity. */
const isShare = ({ unit }: PropertySpec) => unit === "ratio";

/** A round step for a number without a unit that says how far it usually goes: a hundredth of that. */
function stepOfRange({ min, max, softMin, softMax, unit }: PropertySpec): number | undefined {
  const reach = (softMax ?? max ?? Number.NaN) - (softMin ?? min ?? Number.NaN);
  if (unit !== undefined || !(reach > 0)) return undefined;
  return 10 ** Math.floor(Math.log10(reach / 100) + 1e-9);
}

const stepOf = (spec: PropertySpec) => STEPS[spec.unit ?? ""] ?? stepOfRange(spec) ?? DEFAULT_STEP;

const speedOf = ({ shift, alt }: ScrubKeys) => (shift ? 10 : 1) * (alt ? 0.1 : 1);

/** A value between the limits of its property, and whole where it counts. */
export const withinLimits = (spec: PropertySpec, value: number): number =>
  limited(whole(spec, fixed(value, KEPT_DIGITS)), spec.min, spec.max);

/** The value after one press of an arrow key. Shift goes ten times as far and Alt a tenth. */
export function stepped(
  spec: PropertySpec,
  start: number,
  direction: 1 | -1,
  keys: ScrubKeys,
): number {
  const step = (KEY_STEPS[spec.unit ?? ""] ?? stepOf(spec)) * speedOf(keys);
  // A count has no tenths, and a key that does nothing is broken.
  const by = spec.unit === "count" ? Math.max(step, 1) : step;
  return withinLimits(spec, start + direction * by);
}

export function formatNumber(value: number, spec: PropertySpec): string {
  if (spec.unit === "db") return formatVolume(value);
  if (isPan(spec)) return formatPan(value);
  if (isShare(spec)) return `${fixed(value * 100, SHOWN_DIGITS)}%`;
  if (spec.unit === "deg") return `${fixed(value, SHOWN_DIGITS)}°`;
  if (spec.unit === "s") return `${fixed(value, SHOWN_DIGITS)}s`;
  if (spec.unit === "hz") return `${fixed(value, SHOWN_DIGITS)} Hz`;
  if (spec.unit === "ms") return `${fixed(value, SHOWN_DIGITS)} ms`;
  if (spec.unit === "dbtp") return `${value.toFixed(1).replace("-", "\u2212")} dBTP`;
  if (spec.unit === "speed") return formatSpeed(value);
  if (spec.unit === "x") return `${fixed(value, 1)}:1`;
  return String(fixed(value, SHOWN_DIGITS));
}

/** The value after dragging a number by some pixels. Shift goes faster and Alt goes finer. */
export function scrubbed(
  spec: PropertySpec,
  start: number,
  pixels: number,
  keys: ScrubKeys,
): number {
  const step = stepOf(spec) * speedOf(keys);
  // The suggested range is for the hand. A value typed outside of it does not jump back.
  const low = Math.max(spec.min ?? -Infinity, Math.min(spec.softMin ?? -Infinity, start));
  const high = Math.min(spec.max ?? Infinity, Math.max(spec.softMax ?? Infinity, start));
  return limited(whole(spec, fixed(start + pixels * step, KEPT_DIGITS)), low, high);
}

/** What people can type after a number, and leave out just as well. */
const UNIT_SUFFIXES: Readonly<Record<string, RegExp>> = {
  s: /(?:s|秒)\s*$/u,
  hz: /hz\s*$/iu,
  ms: /(?:ms|毫秒)\s*$/iu,
  db: /db\s*$/iu,
  dbtp: /dbtp\s*$/iu,
  x: /(?::\s*1)?\s*$/u,
  // The sign for times has become a star by then, which sums are written with.
  speed: /(?:\*|x|倍)\s*$/iu,
};

/**
 * What a sum comes to, as `100/3` or `(1920 - 80) / 2`, or undefined when it is none: numbers, the
 * four signs and brackets, and nothing else.
 */
export function sumOf(text: string): number | undefined {
  const parts = text.match(/\d+\.?\d*(?:e[+-]?\d+)?|\.\d+(?:e[+-]?\d+)?|[-+*/()]|\S/giu) ?? [];
  let at = 0;
  const one = (): number => {
    const part = parts[at];
    at += 1;
    if (part === "-") return -one();
    if (part === "+") return one();
    if (part !== "(") return part === undefined ? Number.NaN : Number(part);
    const inside = sum();
    if (parts[at] !== ")") return Number.NaN;
    at += 1;
    return inside;
  };
  const product = (): number => {
    let value = one();
    while (parts[at] === "*" || parts[at] === "/") {
      at += 1;
      value = parts[at - 1] === "*" ? value * one() : value / one();
    }
    return value;
  };
  const sum = (): number => {
    let value = product();
    while (parts[at] === "+" || parts[at] === "-") {
      at += 1;
      value = parts[at - 1] === "+" ? value + product() : value - product();
    }
    return value;
  };
  const value = sum();
  return at === parts.length && Number.isFinite(value) ? value : undefined;
}

/**
 * What people typed, or undefined when it is not a number. Sums work as well. Too much becomes the
 * limit.
 */
export function parseNumber(text: string, spec: PropertySpec): number | undefined {
  const plain = text
    .normalize("NFKC")
    .replaceAll("−", "-")
    .replaceAll("×", "*")
    .replaceAll("÷", "/")
    .replace(UNIT_SUFFIXES[spec.unit ?? ""] ?? /[%°]\s*$/u, "")
    .trim();
  const sound = spec.unit === "db" ? parseVolume(text) : isPan(spec) ? parsePan(text) : undefined;
  const number = sound ?? sumOf(plain);
  if (number === undefined) return undefined;
  if (sound !== undefined) return limited(fixed(sound, KEPT_DIGITS), spec.min, spec.max);
  const value = isShare(spec) || isPan(spec) ? number / 100 : number;
  return limited(whole(spec, fixed(value, KEPT_DIGITS)), spec.min, spec.max);
}
