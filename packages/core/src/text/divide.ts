import { compare, formatTime, parseTime, type Rational } from "@animaquill/schema";
import { breaksIn, isWide, unitsOf } from "./breaks.ts";
import { spokenRanges } from "./layout.ts";

/**
 * Cutting what a caption says in two, and putting two back together. No character may get lost or be
 * there twice: whatever is before the place of the cut goes to the first half, and the rest to the
 * second one. Only the spaces at the cut go.
 */

export interface SaidWord {
  readonly text: string;
  readonly time: string;
}

/** One without letters says that the word before it is over: nothing is said from its moment on. */
export const isPause = ({ text }: SaidWord): boolean => text.trim() === "";

/** The word, or pause, that is being said at a moment, as the picture has it: see `speakingAt`. */
function saidAt(words: readonly SaidWord[], at: Rational): SaidWord | undefined {
  let said: SaidWord | undefined;
  for (const word of words) {
    const time = parseTime(word.time);
    if (compare(time, at) <= 0 && (!said || compare(time, parseTime(said.time)) >= 0)) said = word;
  }
  return said;
}

/** What a caption says, as far as this looks at it: a text of a string table is no string. */
export interface Said {
  readonly kind: string;
  readonly text?: unknown;
  readonly second?: unknown;
  readonly emphasis?: readonly string[] | undefined;
  readonly words?: readonly SaidWord[] | undefined;
}

/** Where a caption gets cut. */
export interface TextCut {
  /** The moment, on the clock of the clip. */
  readonly at: Rational;
  /** How much of its time is before that, from 0 to 1. */
  readonly share: number;
  /** The place in `text`, when somebody picked one. The words then go by it too. */
  readonly place?: number;
}

/** A place where a text can be cut. */
interface Place {
  readonly at: number;
  /** How many characters are before it, without spaces. */
  readonly before: number;
  /** There is a mark, a space or a new line at it. */
  readonly pause: boolean;
}

const LINES = /\r\n|\r|\n/g;
const MARK = /\p{P}$/u;
const HYPHEN = /^[-‐]$/u;
/** Scripts that write words one after another without anything between them, and do not join up. */
const UNSPACED = /[\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

/** Every place where a text can be cut without taking a word apart, and how long the text is. */
function placesIn(text: string): { readonly places: readonly Place[]; readonly length: number } {
  const places: Place[] = [];
  let length = 0;
  const line = (start: number, end: number) => {
    const units = unitsOf(text.slice(start, end), start);
    const breaks = breaksIn(units);
    units.forEach((unit, index) => {
      const last = units[index - 1];
      if (index === 0 ? length > 0 : breaks[index] && last && !HYPHEN.test(last.text)) {
        const pause = !last || last.space || MARK.test(last.text);
        places.push({ at: unit.start, before: length, pause });
      }
      if (!unit.space) length += 1;
    });
  };
  let start = 0;
  for (const { 0: mark, index } of text.matchAll(LINES)) {
    line(start, index);
    start = index + mark.length;
  }
  line(start, text.length);
  const inside = places.filter(({ before }) => before > 0 && before < length);
  if (inside.length > 0 || !UNSPACED.test(text)) return { places: inside, length };
  // Only a dictionary knows the words of these. Which one does not matter here: a cut stays.
  const words = [...new Intl.Segmenter("und", { granularity: "word" }).segment(text)];
  return {
    length: text.length,
    places: words.slice(1).flatMap(({ index, isWordLike }) => {
      return isWordLike ? [{ at: index, before: index, pause: false }] : [];
    }),
  };
}

/** Whether a text is one word that cannot be cut, which `divideText` leaves whole in both halves. */
export const isOneWord = (text: string): boolean =>
  placesIn(text).places.length === 0 && (text.match(/\p{L}/gu)?.length ?? 0) > 1;

/** How near a mark or a space has to be, in characters, for the cut to go there. */
const NEAR = 2;
/** How many characters away from it a cut goes to keep words together that stand out. */
const TOGETHER = 5;

/** The place nearest to a share of a text; undefined where it is all one word. */
function placeByShare(
  text: string,
  share: number,
  emphasis: readonly string[] | undefined,
): number | undefined {
  const { places, length } = placesIn(text);
  const wanted = share * length;
  const stressed = occurrences(text, emphasis);
  let best: { readonly at: number; readonly score: number } | undefined;
  for (const { at, before, pause } of places) {
    const away = Math.abs(before - wanted);
    const apart = stressed.some(({ start, end }) => start < at && at < end);
    const score = away - (pause && away <= NEAR ? NEAR + 1 : 0) + (apart ? TOGETHER : 0);
    if (!best || score < best.score) best = { at, score };
  }
  return best?.at;
}

/** Where words with a moment say that a text gets cut: before the first one said after the cut. */
function placeByWords(text: string, all: readonly SaidWord[], at: Rational): number | undefined {
  const words = all.filter((word) => !isPause(word));
  if (words.length < 2) return undefined;
  const said = words.filter(({ time }) => compare(parseTime(time), at) < 0).length;
  // Each half has a word at least, also when all of them were said before or after the cut.
  const next = Math.min(Math.max(said, 1), words.length - 1);
  const ranges = new Map(spokenRanges({ text, words }).map((range) => [range.index, range]));
  const last = ranges.get(next - 1);
  const first = ranges.get(next);
  if (!last || !first) return undefined;
  const { places } = placesIn(text);
  // An opening mark goes with the word after it.
  const between = places.filter((place) => place.at >= last.end && place.at <= first.start);
  if (between.length > 0) return between.at(-1)?.at;
  const distance = (place: Place) => Math.abs(place.at - first.start);
  return places.toSorted((a, b) => distance(a) - distance(b))[0]?.at;
}

interface Piece {
  readonly start: number;
  readonly end: number;
}

function occurrences(text: string, words: readonly string[] | undefined): readonly Piece[] {
  const found: Piece[] = [];
  for (const word of words ?? []) {
    if (word === "") continue;
    for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + word.length)) {
      found.push({ start: at, end: at + word.length });
    }
  }
  return found;
}

/**
 * The words of each half: one that the cut goes through says a part of it in each. At every moment
 * the half that is there has the word lit that was, and none where that one went to the other.
 */
function wordsOf(
  text: string,
  words: readonly SaidWord[],
  place: number,
  at: Rational,
): readonly [readonly SaidWord[], readonly SaidWord[]] {
  const found = spokenRanges({ text, words });
  const ranges = new Map(found.map((range) => [range.index, range]));
  const now = saidAt(words, at);
  const left: SaidWord[] = [];
  const right: SaidWord[] = [];
  words.forEach((word, index) => {
    const range = ranges.get(index);
    const last = right.at(-1);
    // A word that went to the right although it was over before the cut takes its end along.
    if (isPause(word) && last && compare(parseTime(last.time), parseTime(word.time)) <= 0)
      right.push(word);
    // One that goes to the left although it is said after the cut has what is before it there too.
    else if (!range && found.some((next) => next.index > index && next.start < place))
      left.push(word);
    else if (!range) (compare(parseTime(word.time), at) < 0 ? left : right).push(word);
    else if (range.end <= place) left.push(word);
    else if (range.start >= place) right.push(word);
    else {
      left.push({ ...word, text: text.slice(range.start, place).trimEnd() });
      const isLater = compare(parseTime(word.time), at) > 0;
      const time = isLater ? word.time : formatTime(at);
      right.push({ ...word, text: text.slice(place, range.end).trimStart(), time });
      if (!isLater && now && isPause(now)) right.push({ ...now, time: formatTime(at) });
    }
  });
  // What was said before the cut and went to the right ended the word before it.
  const first = right
    .map(({ time }) => parseTime(time))
    .reduce((a, b) => (compare(a, b) <= 0 ? a : b), at);
  const last = compare(first, at) < 0 ? saidAt(left, first) : undefined;
  if (last && !isPause(last)) left.push({ text: "", time: formatTime(first) });
  return [left, right];
}

/** Two halves of one text; the whole of it for both where it cannot be cut. */
function halves(text: string, place: number | undefined): readonly [string, string] {
  if (place === undefined) return [text, text];
  return [text.slice(0, place).trimEnd(), text.slice(place).trimStart()];
}

/** The place in `text` where a caption gets cut; undefined where it is all one word. */
export function placeOf(source: Said, cut: TextCut): number | undefined {
  const { text, words, emphasis } = source;
  if (typeof text !== "string") return undefined;
  if (cut.place !== undefined) return cut.place;
  return (words && placeByWords(text, words, cut.at)) ?? placeByShare(text, cut.share, emphasis);
}

/** How much of a text is before a place in it, from 0 to 1. */
export function shareBefore(text: string, place: number): number {
  const count = (part: string) => unitsOf(part).filter(({ space }) => !space).length;
  const all = count(text);
  return all === 0 ? 0 : count(text.slice(0, place)) / all;
}

/**
 * What the two parts of a caption say after a cut. With moments of words it goes by those, and by
 * the share of time without: at the mark or space next to that, and never inside a word. A text
 * that is all one word, or in a string table, is whole in both.
 */
export function divideText<T extends Said>(source: T, cut: TextCut): readonly [T, T] {
  if (source.kind !== "text") return [source, source];
  const { text, second, emphasis, words } = source;
  const left: Record<string, unknown> = { ...(source as object) };
  const right: Record<string, unknown> = { ...(source as object) };
  const stressed: [Set<string>, Set<string>] = [new Set(), new Set()];
  const put = (key: "text" | "second", all: string, place: number | undefined) => {
    [left[key], right[key]] = halves(all, place);
    const both = [left, right] as const;
    for (const word of emphasis ?? []) {
      both.forEach((half, side) => {
        if ((half[key] as string).includes(word)) stressed[side as 0 | 1].add(word);
      });
      // What stands out does so on both sides of a cut that goes through it.
      if (place === undefined) continue;
      for (const { start, end } of occurrences(all, [word])) {
        if (start >= place || end <= place) continue;
        stressed[0].add(all.slice(start, place).trim());
        stressed[1].add(all.slice(place, end).trim());
      }
    }
  };
  const place = placeOf(source, cut);
  if (typeof text === "string") put("text", text, place);
  if (typeof second === "string") put("second", second, placeByShare(second, cut.share, emphasis));
  // Words can stand out in a text of a string table too, which this cannot look into.
  const known = [text, second].every((all) => all === undefined || typeof all === "string");
  if (emphasis && known) {
    for (const [side, half] of [left, right].entries()) {
      const own = [...(stressed[side as 0 | 1] ?? [])].filter((word) => word !== "");
      if (own.length > 0) half["emphasis"] = own;
      else delete half["emphasis"];
    }
  }
  if (words && typeof text === "string" && place !== undefined) {
    for (const [side, own] of wordsOf(text, words, place, cut.at).entries()) {
      const half = side === 0 ? left : right;
      if (!own.every(isPause)) half["words"] = own;
      else delete half["words"];
    }
  }
  return [left as unknown as T, right as unknown as T];
}

const lastOf = (text: string) => [...text].at(-1) ?? "";
const firstOf = (text: string) => [...text][0] ?? "";
const SPACED = /\s/u;

/** Two texts as one: Chinese goes on right away, and words that spaces go around get one. */
export function joinTexts(a: string, b: string): string {
  if (a === "" || b === "") return a + b;
  const [end, start] = [lastOf(a), firstOf(b)];
  const apart = !SPACED.test(end) && !SPACED.test(start) && !isWide(end) && !isWide(start);
  return apart ? `${a} ${b}` : a + b;
}
