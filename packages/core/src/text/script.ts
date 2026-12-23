import {
  add,
  compare,
  divide,
  formatTime,
  fromSeconds,
  multiply,
  rational,
  subtract,
  type Rational,
} from "@animaquill/schema";
import type { Span } from "../clip-edits.ts";
import { breaksIn, isWide, unitsOf, type TextUnit } from "./breaks.ts";

/** Making captions out of a script: where one ends and the next begins, and how long each stays. */

/** How much of a line a character takes: a Chinese one is as wide as two letters. */
const widthOf = ({ text }: TextUnit): number => (isWide(text) ? 1 : 0.5);

/** How long a text is, in Chinese characters: a letter or a space counts as half of one. */
export const textWidth = (text: string): number =>
  unitsOf(text).reduce((sum, unit) => sum + widthOf(unit), 0);

/** Chinese characters that people read in a second at ease, with sound to go with it. */
const READ_PER_SECOND = 5.5;
const SHORTEST_READ = 1;
const LONGEST_READ = 7;

/** How long a caption has to stay for people to read it, where nobody says until when. */
export function readingTime(text: string, second = ""): Rational {
  const width = Math.max(textWidth(text), textWidth(second));
  const seconds = 0.4 + width / READ_PER_SECOND;
  const kept = Math.min(LONGEST_READ, Math.max(SHORTEST_READ, seconds));
  return fromSeconds(Math.round(kept * 10) / 10);
}

const SENTENCE_END = /[。！？!?…]$/u;
const FULL_STOP = /\.$/u;
const PAUSE = /[，、；：,;:—]$/u;

/** The parts of a line between marks, each with the marks that end it. */
function clausesOf(line: string): readonly { readonly text: string; readonly ends: boolean }[] {
  const units = unitsOf(line);
  const breaks = breaksIn(units);
  const clauses: { text: string; ends: boolean }[] = [];
  let start = 0;
  units.forEach((unit, index) => {
    const next = units[index + 1];
    if (next && !breaks[index + 1] && !next.space) return;
    // Closing quotes and the like come after the mark that ends a sentence.
    const said = line.slice(start, unit.end).trimEnd();
    const bare = said.replace(/["'”’」』）)】》]+$/u, "");
    const ends = SENTENCE_END.test(bare) || (FULL_STOP.test(bare) && (!next || next.space));
    if (next && !ends && !PAUSE.test(bare)) return;
    clauses.push({ text: line.slice(start, unit.end), ends });
    start = unit.end;
  });
  return clauses;
}

/** Cuts what is too long between words, into parts that are about as long as each other. */
function cutLong(text: string, most: number): readonly string[] {
  const parts: string[] = [];
  let rest = text.trim();
  for (;;) {
    const length = textWidth(rest);
    if (length <= most) break;
    const wanted = length / Math.ceil(length / most);
    const units = unitsOf(rest);
    const breaks = breaksIn(units);
    let width = 0;
    let best: { at: number; away: number } | undefined;
    for (const [index, unit] of units.entries()) {
      if (index > 0 && breaks[index]) {
        const away = Math.abs(width - wanted);
        // The first place there is, when no part would be short enough: a long word stays whole.
        if (!best || (width <= most && away < best.away)) best = { at: unit.start, away };
      }
      width += widthOf(unit);
    }
    if (!best) break;
    parts.push(rest.slice(0, best.at).trim());
    rest = rest.slice(best.at).trim();
  }
  if (rest !== "") parts.push(rest);
  return parts;
}

/**
 * A script as captions: a new line and the end of a sentence always end one, a comma does where the
 * next part would make it longer than `most` Chinese characters, and what is still too long gets
 * cut between words. Nothing but spaces goes.
 */
export function splitScript(script: string, most: number): readonly string[] {
  const captions: string[] = [];
  for (const line of script.split(/\r\n|\r|\n/)) {
    let now = "";
    const end = () => {
      captions.push(...cutLong(now, most));
      now = "";
    };
    for (const { text, ends } of clausesOf(line.trim())) {
      if (now.trim() !== "" && textWidth((now + text).trim()) > most) end();
      now += text;
      if (ends) end();
    }
    end();
  }
  return captions;
}

const HAN = /\p{Script=Han}/u;
const LETTER = /\p{L}/u;

const linesOf = (script: string): readonly string[] =>
  script.split(/\r\n|\r|\n/).flatMap((line) => line.trim() || []);

/** Whether a script has each line in Chinese and then in another language, or the other way around. */
export function isBilingualScript(script: string): boolean {
  const lines = linesOf(script);
  const [first] = lines;
  if (first === undefined || lines.length % 2 !== 0) return false;
  const isFirstHan = HAN.test(first);
  return lines.every(
    (line, index) => LETTER.test(line) && HAN.test(line) === ((index % 2 === 0) === isFirstHan),
  );
}

/**
 * The captions of a script, see `splitScript`. Where every other line is the one before it in
 * another language, the two are one caption, whole: cut, the parts would not say the same.
 */
export function captionsOf(
  script: string,
  most: number,
  bilingual = isBilingualScript(script),
): readonly { readonly text: string; readonly second?: string }[] {
  if (!bilingual) return splitScript(script, most).map((text) => ({ text }));
  const lines = linesOf(script);
  return lines.flatMap((text, index) => {
    if (index % 2 === 1) return [];
    const second = lines[index + 1];
    return [{ text, ...(second !== undefined && { second }) }];
  });
}

/**
 * Lays captions over a stretch of time, one right after the other, each as long as there is of it
 * to say. They begin on frames, where there is time for that.
 */
export function spreadOver(
  captions: readonly string[],
  { from, to }: Span,
  frame: Rational,
): readonly Span[] {
  // Counted in halves of a character, with one more for the breath between two.
  const weights = captions.map((text) => BigInt(Math.max(1, Math.round(textWidth(text) * 2)) + 1));
  const sum = weights.reduce((a, b) => a + b, 0n);
  const length = subtract(to, from);
  const edgesOn = (snap: boolean) => {
    let before = 0n;
    return captions.map((_, index) => {
      if (index === 0) return from;
      before += weights[index - 1] as bigint;
      const at = multiply(length, rational(before, sum));
      if (!snap) return add(from, at);
      const { n, d } = add(divide(at, frame), rational(1n, 2n));
      return add(from, multiply(rational(n / d), frame));
    });
  };
  const isInOrder = (edges: readonly Rational[]) =>
    edges.every((edge, index) => compare(edge, edges[index + 1] ?? to) < 0);
  const onFrames = edgesOn(true);
  const edges = isInOrder(onFrames) ? onFrames : edgesOn(false);
  return edges.map((edge, index) => ({ from: edge, to: edges[index + 1] ?? to }));
}

/** Seconds as people read them, such as how far two captions overlap: at most three places. */
export function shortSeconds(time: Rational): string {
  const thousandths = (time.n * 1000n + time.d - 1n) / time.d;
  return formatTime(rational(thousandths, 1000n));
}
