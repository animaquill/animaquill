import { ZERO, add, compare, rational, subtract, type Rational } from "@animaquill/schema";

/** Reading and writing files of subtitles, SRT and WebVTT, for people and AI alike. */

declare const TextDecoder: new (
  encoding: string,
  options?: { readonly fatal?: boolean; readonly ignoreBOM?: boolean },
) => { decode(bytes: Uint8Array): string };

export type SubtitleFormat = "srt" | "vtt";

/** One subtitle, with what it says in a second language where it has one. */
export interface Subtitle {
  readonly from: Rational;
  readonly to: Rational;
  readonly text: string;
  readonly second?: string;
}

/** Why an entry of a file was left out: its times cannot be read, it says nothing, or it ends first. */
export type SkippedWhy = "time" | "empty" | "backwards";

export interface Skipped {
  /** The line of the file, from 1. */
  readonly line: number;
  readonly why: SkippedWhy;
}

export interface ReadSubtitles {
  readonly subtitles: readonly Subtitle[];
  readonly skipped: readonly Skipped[];
  /** Whether each says something in two languages. */
  readonly bilingual: boolean;
}

/**
 * The text of a file: as it says itself with a byte order mark, as UTF-8 where it is that, and else
 * as GB18030, which older Chinese files are in. `encoding` is for others; undefined when there is no
 * such encoding, or the file is not in it.
 */
export function decodeSubtitles(bytes: Uint8Array, encoding?: string): string | undefined {
  const as = (name: string) => {
    try {
      return new TextDecoder(name, { fatal: true }).decode(bytes);
    } catch {
      return undefined;
    }
  };
  if (encoding !== undefined) return as(encoding);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return as("utf-16le");
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return as("utf-16be");
  return as("utf-8") ?? as("gb18030");
}

const MOMENT = String.raw`(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[.,:](\d{1,9}))?`;
/** Two moments, and after them only settings of where it is, as `align:start` or `X1:40`. */
const TIMES = new RegExp(
  String.raw`^\s*${MOMENT}\s*-->\s*${MOMENT}((?:\s+[A-Za-z][A-Za-z0-9]*:\S+)*)\s*$`,
);
const INDEX = /^\s*\d+\s*$/;
const BLANK = /^\s*$/;

/** Something that can be the arrow between two moments. */
const ANY_ARROW = /[>＞→⇒➔➜➡⟶]/u;
const ARROWS = /\s*(?:[-‐-―−]+\s*[>→]|[→⇒➔➜➡⟶]\u{fe0f}?)\s*/u;
/** A line that starts with a moment, or a broken one, and has an arrow and another one after that. */
const LIKE_TIMES = /^\s*\d[^\s:]*:\S*\s*-->\s*\d[^\s:]*:/;
const WORDS = /\p{Script=Han}|\p{L}{2}/u;

/** A line as it would be with the signs that belong between moments, for those typed otherwise. */
function withPlainSigns(line: string): string {
  if (!ANY_ARROW.test(line)) return line;
  return line
    .normalize("NFKC")
    .replaceAll("\u{2236}", ":")
    .replace(ARROWS, " --> ")
    .replace(/(\d)\s*([:.,])\s*(?=\d)/g, "$1$2");
}

/** Marks of how letters look, which the look of captions says here, and karaoke times. */
const TAGS =
  /<\/?(?:i|b|u|s|c|v|font|lang|ruby|rt)(?:[\s.][^<>]*)?\/?>|<(?:\d+:)?\d+:\d+[.,]\d+>/gi;
const ASS_TAGS = /\{\\[^{}]*\}/g;

function momentOf(parts: readonly (string | undefined)[]): Rational | undefined {
  const [hours = "0", minutes = "0", seconds = "0", fraction = ""] = parts;
  if (Number(minutes) > 59 || Number(seconds) > 59) return undefined;
  const whole = BigInt(hours) * 3600n + BigInt(minutes) * 60n + BigInt(seconds);
  const scale = 10n ** BigInt(fraction.length);
  return rational(whole * scale + BigInt(fraction || "0"), scale);
}

const ENTITIES: Readonly<Record<string, string>> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&nbsp;": "\u{a0}",
  "&lrm;": "\u{200e}",
  "&rlm;": "\u{200f}",
};

const withoutMarks = (line: string, vtt: boolean): string => {
  const plain = line.replace(TAGS, "").replace(ASS_TAGS, "").replaceAll("\\N", "\n");
  const read = vtt
    ? plain.replace(/&(?:amp|lt|gt|nbsp|lrm|rlm);/g, (it) => ENTITIES[it] ?? it)
    : plain;
  return read.trim();
};

interface Entry {
  readonly from: Rational;
  readonly to: Rational;
  readonly lines: readonly string[];
}

const HAN = /\p{Script=Han}/u;
const LETTER = /\p{L}/u;

/**
 * Which lines of an entry are in the first language and which in the second: lines with Chinese
 * characters and lines without go apart. Undefined where they are not two such parts.
 */
function byScript(lines: readonly string[]): readonly [string, string] | undefined {
  const isHan = lines.map((line) => HAN.test(line));
  const cut = isHan.findIndex((han) => han !== isHan[0]);
  if (cut < 0 || isHan.slice(cut).some((han) => han === isHan[0])) return undefined;
  const parts = [lines.slice(0, cut).join("\n"), lines.slice(cut).join("\n")] as const;
  return parts.every((part) => LETTER.test(part)) ? parts : undefined;
}

/** How many entries have to have two languages for the file to be one of two. */
const MOSTLY = 0.6;

/** Whether a file has each subtitle in Chinese and in another language, one below the other. */
function looksBilingual(entries: readonly Entry[]): boolean {
  const several = entries.filter(({ lines }) => lines.length > 1);
  const split = several.filter(({ lines }) => byScript(lines) !== undefined);
  return (
    split.length > 0 &&
    split.length >= entries.length * MOSTLY &&
    split.length >= several.length * 0.9
  );
}

interface TimeLine {
  /** Its place in the file, from 0. */
  readonly at: number;
  /** Undefined where they cannot be read. */
  readonly times: readonly [Rational, Rational] | undefined;
}

/**
 * The lines that say when a subtitle shows. People also say such things: `9:30 --> 10:00` can be
 * what a subtitle is about. So two moments with a fraction are one anywhere; without one, only where
 * an entry begins, or in a file that writes all of them like that; and what only looks like one,
 * only where an entry begins.
 */
function timeLines(lines: readonly string[]): readonly TimeLine[] {
  const plain = lines.map(withPlainSigns);
  const matches = plain.map((line) => TIMES.exec(line));
  const isExact = (found: RegExpExecArray | null | undefined) =>
    found?.[4] !== undefined && found[8] !== undefined;
  const hasExact = matches.some(isExact);
  const isBlank = (at: number) => BLANK.test(lines[at] ?? "");
  // Nothing but its number then shows where an entry begins.
  const isTight = !lines
    .join("\n")
    .trim()
    .split("\n")
    .some((line) => BLANK.test(line));
  const found: TimeLine[] = [];
  plain.forEach((line, at) => {
    const match = matches[at];
    const isNumbered = INDEX.test(lines[at - 1] ?? "");
    const before = found.at(-1)?.at;
    const follows =
      before !== undefined && Number(lines[at - 1]) === Number(lines[before - 1] ?? NaN) + 1;
    const begins = isNumbered ? isBlank(at - 2) || (isTight && follows) : isBlank(at - 1);
    if (match) {
      const isTimes = isExact(match) || begins || (!hasExact && match[9] === "");
      if (!isTimes) return;
      const [from, to] = [momentOf(match.slice(1, 5)), momentOf(match.slice(5, 9))];
      found.push({ at, times: from && to && [from, to] });
    } else if (begins && LIKE_TIMES.test(line) && (isNumbered || !WORDS.test(line))) {
      found.push({ at, times: undefined });
    }
  });
  return found;
}

/**
 * Reads a file of subtitles. What cannot be read is left out and said, with its line, and the rest
 * comes: files from many programs are a little broken. `bilingual` says whether the second line of
 * an entry is another language; without it, the file shows. Nothing of a file that is no such file.
 */
export function readSubtitles(content: string, bilingual?: boolean): ReadSubtitles {
  const lines = content.replace(/^\u{feff}/u, "").split(/\r+\n|\r|\n/);
  const vtt = /^WEBVTT(?:\s|$)/.test(lines[0] ?? "");
  const entries: Entry[] = [];
  const skipped: Skipped[] = [];
  const found = timeLines(lines);
  // Without any numbers, one that is all a subtitle says is what it says.
  const isNumbered = found.some(
    ({ at }) => INDEX.test(lines[at - 1] ?? "") && BLANK.test(lines[at - 2] ?? ""),
  );
  found.forEach(({ at, times }, order) => {
    const skip = (why: SkippedWhy) => skipped.push({ line: at + 1, why });
    if (!times) {
      skip("time");
      return;
    }
    const [from, to] = times;
    const next = found[order + 1]?.at;
    let own = lines.slice(at + 1, next ?? lines.length);
    if (vtt) {
      // An empty line always ends an entry there; what follows are notes and names.
      const end = own.findIndex((line) => line.trim() === "");
      if (end >= 0) own = own.slice(0, end);
    } else if (isNumbered && next !== undefined && INDEX.test(own.at(-1) ?? "")) {
      // The number of the next one, which some files leave out.
      const isNumber = own.length === 1 || (own.at(-2) ?? "").trim() === "";
      const follows = Number(own.at(-1)) === Number(lines[at - 1]) + 1;
      if (isNumber || follows) own = own.slice(0, -1);
    }
    const said = own
      .flatMap((line) => withoutMarks(line, vtt).split("\n"))
      .filter((line) => line !== "");
    if (said.length === 0) skip("empty");
    else if (compare(from, to) >= 0) skip("backwards");
    else entries.push({ from, to, lines: said });
  });
  const two = bilingual ?? looksBilingual(entries);
  const subtitles = entries.map(({ from, to, lines: said }): Subtitle => {
    const parts = two && said.length > 1 ? byScript(said) : undefined;
    if (parts) return { from, to, text: parts[0], second: parts[1] };
    if (two && bilingual && said.length > 1) {
      return { from, to, text: said[0] as string, second: said.slice(1).join("\n") };
    }
    return { from, to, text: said.join("\n") };
  });
  return {
    subtitles: subtitles.toSorted((a, b) => compare(a.from, b.from)),
    skipped,
    bilingual: subtitles.some(({ second }) => second !== undefined),
  };
}

const digits = (value: bigint, length: number) => String(value).padStart(length, "0");

/** A moment as files write it, to the thousandth of a second. */
function written(moment: Rational, mark: string): string {
  const { n, d } = moment;
  const all = (n * 2000n + d) / (d * 2n);
  const [seconds, thousandths] = [all / 1000n, all % 1000n];
  const parts = [seconds / 3600n, (seconds / 60n) % 60n, seconds % 60n];
  return `${parts.map((part) => digits(part, 2)).join(":")}${mark}${digits(thousandths, 3)}`;
}

/** Which of the two languages a file gets. */
export type WhichText = "text" | "second" | "both";

export interface WriteOptions {
  readonly format: SubtitleFormat;
  /** Without it, both. */
  readonly which?: WhichText;
  /**
   * The stretch that the file is for: its start is zero in the file, and what is across an edge of it
   * shows only as far as that. Without it, everything, at the time it has.
   */
  readonly from?: Rational;
  readonly to?: Rational;
}

/** A file of subtitles, in the order they show. One that has nothing to say there is left out. */
export function writeSubtitles(
  subtitles: readonly Subtitle[],
  { format, which = "both", from = ZERO, to }: WriteOptions,
): string {
  const vtt = format === "vtt";
  const blocks: string[] = [];
  const later = (a: Rational, b: Rational) => (compare(a, b) >= 0 ? a : b);
  for (const subtitle of subtitles.toSorted(
    (a, b) => compare(a.from, b.from) || compare(a.to, b.to),
  )) {
    const start = later(subtitle.from, from);
    const end = to && compare(to, subtitle.to) < 0 ? to : subtitle.to;
    if (compare(start, end) >= 0) continue;
    const parts = [
      ...(which === "second" ? [] : [subtitle.text]),
      ...(which === "text" ? [] : [subtitle.second ?? ""]),
    ];
    // An empty line would end the entry there.
    const lines = parts.flatMap((part) => part.split(/\r\n|\r|\n/)).filter((line) => line.trim());
    if (lines.length === 0) continue;
    const mark = vtt ? "." : ",";
    const time = (moment: Rational) => written(subtract(moment, from), mark);
    const said = vtt
      ? lines.map((line) =>
          line.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;"),
        )
      : lines;
    const index = vtt ? [] : [String(blocks.length + 1)];
    blocks.push([...index, `${time(start)} --> ${time(end)}`, ...said].join("\n"));
  }
  const body = blocks.map((block) => `${block}\n`).join("\n");
  return vtt ? `WEBVTT\n\n${body}` : body;
}

/** A subtitle at another time, `by` later. */
export const laterSubtitle = (subtitle: Subtitle, by: Rational): Subtitle => ({
  ...subtitle,
  from: add(subtitle.from, by),
  to: add(subtitle.to, by),
});
