import { eases, engine, spring as animeSpring } from "animejs";
import type { Ease, Spring } from "aq/kit";
import { complain } from "./complain.ts";

// Seconds everywhere, as in the rest of the runtime. The engine must never run by itself: only the
// clock of the clip says which moment it is. This comes before anything makes a spring, which goes by it.
engine.timeUnit = "s";
engine.useDefaultMainLoop = false;

export const clamp = (value: number, low = 0, high = 1) => Math.min(Math.max(value, low), high);

export const mix = (a: number, b: number, share: number) => a + (b - a) * share;

/** Random numbers that only depend on the seed (mulberry32). */
export function random(seed = 1): () => number {
  let state = Math.imul(seed, 0x9e3779b1) | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

const isSpring = (ease: Ease): ease is Spring => typeof ease === "object" && ease !== null;

const linear = (share: number) => share;
const known = new Map<string, (progress: number) => number>([["linear", linear]]);

/** Takes "outBack(2)" apart. */
const EASE = /^([a-zA-Z]+)(?:\(([^)]*)\))?$/;

type Named = Readonly<Record<string, (...args: number[]) => unknown>>;

/** The function behind the name of an ease. */
function named(name: string): (progress: number) => number {
  const before = known.get(name);
  if (before) return before;
  const [, plain = "", numbers] = EASE.exec(name.trim()) ?? [];
  const found = Object.hasOwn(eases, plain) ? (eases as unknown as Named)[plain] : undefined;
  let ease: unknown = found;
  // Back, Elastic and the plain powers are made with numbers, the others are ready.
  if (found && (numbers !== undefined || /Back|Elastic|^(in|out|inOut|outIn)$/.test(plain))) {
    ease = found(...(numbers ? numbers.split(",").map(Number) : []));
  }
  if (typeof ease !== "function") {
    complain(`there is no ease "${name}"; use one like "outExpo", "inOutCubic" or springs.pop`);
    ease = linear;
  }
  known.set(name, ease as typeof linear);
  return ease as typeof linear;
}

export function easeOf(ease: Ease): (progress: number) => number {
  if (typeof ease === "function") return ease;
  return isSpring(ease) ? ease.ease : named(ease);
}

/** A spring takes as long as it takes, everything else as long as it was told. */
export const durationOf = (ease: Ease, duration: number) =>
  isSpring(ease) ? ease.settlingDuration : duration;

export function progress(seconds: number, at: number, duration: number, ease: Ease = "linear") {
  const long = durationOf(ease, duration);
  if (seconds <= at) return 0;
  if (long <= 0 || seconds >= at + long) return 1;
  return easeOf(ease)((seconds - at) / long);
}

export const spring = ({ bounce = 0.3, duration = 0.6 } = {}): Spring =>
  animeSpring({ bounce, duration });
