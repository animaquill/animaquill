import type { Rect } from "./view.ts";

/**
 * What is wrong with a finished video as far as its picture and its sound tell: whoever renders it
 * takes a glimpse of the picture twice a second and measures the sound, and this says where to look.
 * People and AI get the same list. It is about what nobody means: a second of black can be meant,
 * three can hardly be, so what stays short is left alone.
 */

/** How often a picture is looked at, in seconds. */
export const GLIMPSE_SECONDS = 0.5;
/** A glimpse is this many cells across and down, of any shape: only what changes counts. */
export const GLIMPSE_SIZE = { width: 64, height: 36 } as const;

/** A piece of text on the picture, in shares of the picture: 0 to 1 is all of it. */
export interface GlimpsedText extends Rect {
  /** The clip whose page has it. */
  readonly layer: string;
  readonly text: string;
}

/** The picture at a moment, small and gray. */
export interface Glimpse {
  /** On the timeline. */
  readonly seconds: number;
  /** How bright each cell is, 0 to 255, row by row. */
  readonly gray: Uint8Array;
  readonly texts?: readonly GlimpsedText[];
}

/** What the sound of a video measured as, see `Measured` of the audio package. */
export interface OutputSound {
  /** LUFS; undefined where there is nothing to hear. */
  readonly integrated?: number | undefined;
  /** dBTP; −Infinity for silence. */
  readonly truePeak: number;
  readonly silent: boolean;
  /** Stretches without a sound, in seconds from the start of the video. */
  readonly silences: readonly { readonly from: number; readonly to: number }[];
  /** Where samples are cut off, in seconds from the start of the video. */
  readonly clips: readonly { readonly from: number; readonly to: number }[];
}

export type OutputIssueKind =
  /** Nothing on the picture but black. */
  | "black"
  /** The picture does not change for long. */
  | "frozen"
  /** Nothing to hear for long, in a video with sound. */
  | "silent"
  /** Sound is cut off at the top, which crackles. */
  | "clipping"
  /** It is far quieter or louder than players expect. */
  | "loudness"
  /** Text runs off the picture. */
  | "text-cut"
  /**
   * The code of a scene failed: from then on its picture may stand still or be another one. Whoever
   * renders says so, as with the next two.
   */
  | "scene-error"
  /** A scene could not load a file it uses, so that its picture is without it. */
  | "scene-missing"
  /** There is no picture or no sound: a file is missing, or a scene fails. */
  | "broken";

/** One thing to look at, on the timeline. */
export interface OutputIssue {
  readonly kind: OutputIssueKind;
  readonly from: number;
  readonly to: number;
  /**
   * What it says, for `text-cut`; what is wrong, for `broken`; what the code said and where, for
   * `scene-error`; the file, for `scene-missing`.
   */
  readonly text?: string;
  readonly layer?: string;
  /** For `loudness`, in LUFS. */
  readonly loudness?: number;
}

/** Cells darker than this are black: coded video has some noise in its black. */
const BLACK = 10;
/** Compression, grain and dithering move cells by this much without anything happening. */
const STILL = 3;
/** Shorter stretches than these are how videos are made, in seconds. */
const BLACK_SECONDS = 1.5;
const FROZEN_SECONDS = 10;
const SILENT_SECONDS = 4;
/** More than this off what players expect, in LU, is worth a word. */
const LOUDNESS_OFF = 4;
/** This much of a text, across or down, has to be off the picture. */
const CUT_SHARE = 0.04;
/** Text that is as good as gone is on its way in or out. */
const GONE_SHARE = 0.9;
/** It stands still when it moved by less than this share of the picture between two glimpses. */
const STANDS = 0.004;
/** So many of one kind get listed: with more of them the first ones say it. */
const MOST_OF_A_KIND = 20;

const isBlack = ({ gray }: Glimpse) => gray.length > 0 && gray.every((cell) => cell <= BLACK);

function isSame(a: Glimpse, b: Glimpse): boolean {
  if (a.gray.length !== b.gray.length) return false;
  for (let cell = 0; cell < a.gray.length; cell += 1) {
    if (Math.abs((a.gray[cell] as number) - (b.gray[cell] as number)) > STILL) return false;
  }
  return true;
}

/** The share of a text that is off the picture, by the larger of its two directions. */
export function shareOff({ x, y, width, height }: Rect): number {
  const off = (from: number, size: number) =>
    size <= 0 ? 0 : (Math.max(-from, 0) + Math.max(from + size - 1, 0)) / size;
  return Math.min(Math.max(off(x, width), off(y, height)), 1);
}

const isCut = (text: GlimpsedText) => {
  const share = shareOff(text);
  return share >= CUT_SHARE && share <= GONE_SHARE;
};

const isAt = (a: Rect, b: Rect) =>
  Math.abs(a.x - b.x) < STANDS &&
  Math.abs(a.y - b.y) < STANDS &&
  Math.abs(a.width - b.width) < STANDS &&
  Math.abs(a.height - b.height) < STANDS;

/** Stretches of glimpses that something holds for, each until the next glimpse or the end. */
function stretches(
  glimpses: readonly Glimpse[],
  end: number,
  holds: (at: number) => boolean,
): { from: number; to: number }[] {
  const found: { from: number; to: number }[] = [];
  let from: number | undefined;
  for (const [at, { seconds }] of glimpses.entries()) {
    if (holds(at)) from ??= seconds;
    else if (from !== undefined) {
      found.push({ from, to: seconds });
      from = undefined;
    }
  }
  if (from !== undefined) found.push({ from, to: end });
  return found;
}

function cutTexts(glimpses: readonly Glimpse[], end: number): OutputIssue[] {
  const found = new Map<string, OutputIssue>();
  for (const [at, { texts = [], seconds }] of glimpses.entries()) {
    const before = glimpses[at - 1]?.texts ?? [];
    for (const text of texts) {
      if (!isCut(text)) continue;
      // Only what stays there: words that fly in are off the picture on their way.
      const stays = before.some(
        (each) => each.layer === text.layer && each.text === text.text && isAt(each, text),
      );
      if (!stays) continue;
      const key = `${text.layer}\u0000${text.text}`;
      const known = found.get(key);
      const from = known?.from ?? glimpses[at - 1]?.seconds ?? seconds;
      const to = glimpses[at + 1]?.seconds ?? end;
      found.set(key, { kind: "text-cut", from, to, text: text.text, layer: text.layer });
    }
  }
  return [...found.values()];
}

/** What to look at in a video of a range of a timeline, in the order of the timeline. */
export function outputIssues({
  range,
  glimpses,
  sound,
  target,
}: {
  readonly range: { readonly from: number; readonly to: number };
  /** In the order of the timeline. */
  readonly glimpses: readonly Glimpse[];
  /** Nothing for a video without sound. */
  readonly sound?: OutputSound | undefined;
  /** What players expect, in LUFS. */
  readonly target: number;
}): readonly OutputIssue[] {
  const longer = (seconds: number) => (each: { from: number; to: number }) =>
    each.to - each.from >= seconds - 1e-6;
  const of =
    (kind: OutputIssueKind) =>
    (each: { from: number; to: number }): OutputIssue => ({ kind, ...each });
  const black = stretches(glimpses, range.to, (at) => isBlack(glimpses[at] as Glimpse)).filter(
    longer(Math.min(BLACK_SECONDS, range.to - range.from)),
  );
  // From one glimpse to the next nothing changed: the stretch starts at the first of them.
  const frozen = stretches(glimpses, range.to, (at) => {
    const now = glimpses[at] as Glimpse;
    const next = glimpses[at + 1];
    if (isBlack(now)) return false;
    return next ? isSame(now, next) : at > 0 && isSame(glimpses[at - 1] as Glimpse, now);
  }).filter(longer(FROZEN_SECONDS));
  const issues = [
    ...black.map(of("black")),
    ...frozen.map(of("frozen")),
    ...cutTexts(glimpses, range.to),
  ];
  if (sound) {
    const placed = ({ from, to }: { from: number; to: number }) => ({
      from: range.from + from,
      to: Math.min(range.from + to, range.to),
    });
    if (sound.silent) issues.push({ kind: "silent", from: range.from, to: range.to });
    else {
      issues.push(
        ...sound.silences.filter(longer(SILENT_SECONDS)).map(placed).map(of("silent")),
        ...sound.clips.map(placed).map(of("clipping")),
      );
      const { integrated } = sound;
      if (integrated !== undefined && Math.abs(integrated - target) > LOUDNESS_OFF) {
        issues.push({ kind: "loudness", ...range, loudness: integrated });
      }
    }
  }
  const counted = new Map<OutputIssueKind, number>();
  return issues
    .toSorted((a, b) => a.from - b.from)
    .filter(({ kind }) => {
      const count = (counted.get(kind) ?? 0) + 1;
      counted.set(kind, count);
      return count <= MOST_OF_A_KIND;
    });
}
