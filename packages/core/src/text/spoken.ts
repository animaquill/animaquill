import type { TextGlyph, TextLayout } from "./layout.ts";
import { AT_REST, about, follower, middleOf, type TextPose, type TextPoses } from "./motion.ts";

/**
 * What is being said of a text whose words have moments, and how a word pops when its moment comes.
 * Moments and clocks are seconds on the clock of the clip. The numbers are part of the project
 * format. The compositor has this file, so it brings in nothing large.
 */

/** Moments this close are the same, as in `view.ts`. */
const ALMOST = 1e-6;

/** How long a word takes to go back, in seconds. */
const POP = 0.3;
/** How far up it starts, as a share of the size of its characters, for a pop of 1. */
const LIFT = 0.5;

/**
 * Which of the words is being said: of those whose moment came, the one with the latest, and of
 * several with the same the last one. A pause is one of them, with nothing on the picture for it.
 */
export function speakingAt(moments: readonly number[], clock: number): number | undefined {
  let speaking: number | undefined;
  let latest = -Infinity;
  moments.forEach((moment, index) => {
    if (moment > clock + ALMOST || moment < latest) return;
    speaking = index;
    latest = moment;
  });
  return speaking;
}

/** How much of its way back a word still has, evenly from 1 to 0. 0 is at rest. */
function popLeft(moment: number, clock: number): number {
  const passed = clock - moment;
  return passed < -ALMOST || passed > POP - ALMOST ? 0 : Math.min(1 - passed / POP, 1);
}

/** The same of all words, or nothing where all of them are at rest. */
export function popsAt(moments: readonly number[], clock: number): readonly number[] | undefined {
  const left = moments.map((moment) => popLeft(moment, clock));
  return left.some((part) => part > 0) ? left : undefined;
}

/**
 * The same with one word all the way up, for people to see how far that is while they set it: the one
 * that is being said, or was last, or else the first one.
 */
export function heldPop(
  { glyphs }: TextLayout,
  moments: readonly number[],
  clock: number,
): readonly number[] | undefined {
  const there = new Set(glyphs.map(({ spoken }) => spoken));
  if (!moments.some((_, word) => there.has(word))) return undefined;
  const own = moments.map((moment, word) => (there.has(word) ? moment : Infinity));
  const shown = speakingAt(own, clock) ?? own.indexOf(Math.min(...own));
  return own.map((_, word) => (word === shown ? 1 : 0));
}

export interface SpokenPop {
  /** How much of its way back each word still has, see `popsAt` and `heldPop`. */
  readonly left: readonly number[];
  /** `text.speaking.pop`. */
  readonly pop: number;
}

/** What pops as one: the characters of a word, by index, that are on the same line. */
interface Part {
  readonly word: number;
  readonly line: number;
  readonly glyphs: number[];
}

/** A word that goes on to another line has a part on each, or they would pop away from each other. */
function partsOf({ glyphs }: TextLayout): readonly Part[] {
  const parts: Part[] = [];
  glyphs.forEach(({ spoken: word, space, line }, index) => {
    if (word === undefined || space) return;
    const last = parts.at(-1);
    if (last?.word === word && last.line === line) last.glyphs.push(index);
    else parts.push({ word, line, glyphs: [index] });
  });
  return parts;
}

/**
 * The words that pop at a moment, each around its own middle, on top of how the text comes or goes
 * then. Nothing makes room for them: only their characters move.
 */
export function withPops(
  layout: TextLayout,
  { left, pop }: SpokenPop,
  poses?: TextPoses,
): TextPoses | undefined {
  const leftOf = ({ word }: Part) => left[word] ?? 0;
  const parts = partsOf(layout).filter((part) => leftOf(part) > 0);
  if (parts.length === 0) return poses;
  const { whole: _whole, ...under }: TextPoses = poses ?? {
    glyphs: layout.glyphs.map(() => AT_REST),
    block: AT_REST,
    lines: layout.lines.map(() => AT_REST),
  };
  const glyphs: TextPose[] = [...under.glyphs];
  const front = new Set<number>();
  const both = follower();
  for (const part of parts) {
    const more = pop * leftOf(part);
    const { x, y, scale } = about(1 + more, middleOf(part.glyphs, layout));
    const pose = { ...AT_REST, scale, x, y: y - more * LIFT * sizeOf(part, layout) };
    for (const index of part.glyphs) {
      glyphs[index] = both(pose, glyphs[index] as TextPose);
      front.add(index);
    }
  }
  return { ...under, glyphs, front };
}

/** The largest size of what pops as one, which is what goes up with it. */
const sizeOf = (part: Part, { glyphs }: TextLayout): number =>
  part.glyphs.reduce((most, index) => Math.max(most, glyphs[index]?.font.size ?? 0), 0);

/**
 * How far past its ink at rest a text goes while a word of it pops, on every side: the same at every
 * moment, as `motionReach`. `outline` is how wide its outline is, which grows along.
 */
export function popReach(layout: TextLayout, pop: number, outline: number): number {
  const reaches = partsOf(layout).map((part) => {
    const own = part.glyphs.map((index) => layout.glyphs[index] as TextGlyph);
    const left = Math.min(...own.map(({ x }) => x));
    const right = Math.max(...own.map(({ x, width }) => x + width));
    const { height = 0 } = layout.lines[part.line] ?? {};
    // Letters can go past where they stand, by less than their size: that grows along as well.
    return Math.max(right - left, height) / 2 + (LIFT + 1) * sizeOf(part, layout) + outline;
  });
  return pop * Math.max(0, ...reaches);
}
