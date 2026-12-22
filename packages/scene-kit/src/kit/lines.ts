import { isSpace } from "./words.ts";

/**
 * Where to break the lines of a title. Browsers can make lines about as long as each other, but they
 * do not know that a pause is the place to do it:
 *
 *     知之为知之，不知        知之为知之，
 *     为不知，是知也。        不知为不知，
 *                             是知也。
 *
 * So this looks at every way to break it, and weighs how large the type gets against how it reads.
 */

export interface Room {
  /** How wide a line may be. */
  readonly room: number;
  /** The largest type, in the same unit. */
  readonly max: number;
  /** How many lines there may be. */
  readonly most: number;
}

export interface Lines {
  /** The pieces of each line: from the first up to the one after the last. */
  readonly lines: readonly (readonly [from: number, to: number])[];
  readonly size: number;
}

/** What it costs to break where nobody would pause, as a share of the largest type there can be. */
const NO_PAUSE = 0.06;
/** And where there would have been a pause to do it at. */
const PAUSE_MISSED = 0.25;
/** What it costs when the shortest line is nothing next to the longest. */
const UNEVEN = 0.1;
/** A line this short, in characters, looks like a slip. */
const STUB = 1.6;
const STUB_COST = 0.25;
/** So that rounding never makes a line one pixel too long. */
const SPARE = 0.995;

const PAUSE = /[\p{Po}\p{Pd}\p{Pe}\p{Pf}…～~]$/u;
const HAN_END = /\p{Script=Han}$/u;
const HAN_START = /^\p{Script=Han}/u;

/** `widths` are those of the pieces, for type of the size 1. */
export function linesFor(pieces: readonly string[], widths: readonly number[], room: Room): Lines {
  /** Without space at its ends, which does not show. */
  const widthOf = (from: number, to: number) => {
    let [first, last] = [from, to];
    while (first < last && isSpace(pieces[first] as string)) first += 1;
    while (last > first && isSpace(pieces[last - 1] as string)) last -= 1;
    let width = 0;
    for (let at = first; at < last; at += 1) width += widths[at] as number;
    return width;
  };
  /** Space in Chinese is a pause that somebody put there. Next to a word of Latin it is only space. */
  const endsInPause = (to: number) => {
    const last = pieces[to - 1] as string;
    if (!isSpace(last)) return PAUSE.test(last);
    const [before = "", after = ""] = [pieces[to - 2], pieces[to]];
    return PAUSE.test(before) || (HAN_END.test(before) && HAN_START.test(after));
  };
  const pauses = pieces.some((piece, at) => at > 0 && !isSpace(piece) && endsInPause(at));
  const torn = pauses ? PAUSE_MISSED : NO_PAUSE;
  const all: (Lines & { readonly cost: number })[] = [];

  const weigh = (breaks: readonly number[]) => {
    const lines = [0, ...breaks].map((from, at) => [from, breaks[at] ?? pieces.length] as const);
    const long = lines.map(([from, to]) => widthOf(from, to));
    const [widest, narrowest] = [Math.max(...long, 0.01), Math.min(...long)];
    let cost = (1 - narrowest / widest) * UNEVEN;
    for (const to of breaks) if (!endsInPause(to)) cost += torn;
    if (breaks.length > 0 && narrowest < STUB) cost += STUB_COST;
    all.push({ lines, size: Math.min(room.max, (room.room * SPARE) / widest), cost });
  };

  const go = (breaks: readonly number[], more: number) => {
    if (more === 0) {
      weigh(breaks);
      return;
    }
    for (let at = (breaks.at(-1) ?? 0) + 1; at < pieces.length; at += 1) {
      // Space goes to the line before.
      if (!isSpace(pieces[at] as string)) go([...breaks, at], more - 1);
    }
  };
  for (let count = 0; count < room.most; count += 1) go([], count);

  const largest = Math.max(...all.map(({ size }) => size));
  const scoreOf = ({ size, cost }: (typeof all)[number]) => size / largest - cost;
  // With all else the same, fewer lines: those come first.
  const { lines, size } = all.reduce((best, one) =>
    scoreOf(one) > scoreOf(best) + 1e-6 ? one : best,
  );
  return { lines, size };
}
