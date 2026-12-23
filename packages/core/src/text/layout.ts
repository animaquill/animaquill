import { EMOJI_FONT, hasEmoji } from "@animaquill/fonts";
import { breaksIn, unitsOf, wordsIn, type TextUnit } from "./breaks.ts";
import type { TextLayoutStyle } from "./style.ts";

/**
 * The layout of texts, for all that draws them, puts handles on them, types into them or says where
 * they are: the same text, look and widths of characters always give the same lines. In world units,
 * so a preview at a quarter of the size and an export in 4K break the same lines.
 */

/** What a text says, with references to string tables made into text. */
export interface TextContent {
  readonly text: string;
  readonly second?: string | undefined;
  readonly emphasis?: readonly string[] | undefined;
  readonly words?: readonly { readonly text: string; readonly time: string }[] | undefined;
}

export interface TextFont {
  readonly family: string;
  /** World units. */
  readonly size: number;
  readonly weight: number;
  readonly italic: boolean;
}

/**
 * How wide a piece of text is in a font, in world units, without spacing between its characters.
 * Whoever calls has the font there: a canvas in the editor and the compositor, plain numbers in tests.
 */
export type Measure = (text: string, font: TextFont) => number;

/** What is drawn as one, and moves as one: a character, or a word of a script that joins up. */
export interface TextGlyph {
  readonly text: string;
  readonly font: TextFont;
  /** Part of the second text, whose colors and font are its own. */
  readonly second: boolean;
  /** Where it is in the text it is part of (`text` or `second`), as places in the string. */
  readonly start: number;
  readonly end: number;
  /** Which line and which word it is in, counted through both texts. */
  readonly line: number;
  readonly word: number;
  /** Its left edge in the box. It sits on the baseline of its line. */
  readonly x: number;
  readonly width: number;
  /** Spaces are here too, for typing. Those at the end of a line can be past its width. */
  readonly space: boolean;
  readonly rtl: boolean;
  /** One of the words that `emphasis` names. */
  readonly emphasis: boolean;
  /** Which of `words` it is part of, for their moments. */
  readonly spoken?: number;
}

export interface TextLine {
  readonly second: boolean;
  /** Its glyphs: from this one up to, and without, that one. An empty line has none. */
  readonly from: number;
  readonly to: number;
  /** What it has of its text, as places in the string, without the new line at its end. */
  readonly start: number;
  readonly end: number;
  /** Where it is in the box, without spaces at its end. */
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly baseline: number;
}

export interface TextLayout {
  /** The box, with the room for a background in it. */
  readonly width: number;
  readonly height: number;
  readonly padding: number;
  /** At least one, also when there is no text: that is where typing starts. */
  readonly lines: readonly TextLine[];
  readonly glyphs: readonly TextGlyph[];
}

export interface TextLayoutOptions {
  readonly measure: Measure;
  /** How wide the box can get when the style has no width of its own: see `widestText`. */
  readonly maxWidth?: number | undefined;
  /**
   * A layout of the same text whose lines and box this one keeps: what a weight or spacing that
   * changes over time does moves characters, and never to another line.
   */
  readonly keep?: TextLayout | undefined;
}

/** Edges of a picture that are to stay free, as shares of it. */
interface Edges {
  readonly left: number;
  readonly right: number;
}

/** The widest a text gets by itself: 0.9 of the picture, or all that its safe area leaves. */
export const widestText = (stageWidth: number, safeArea?: Edges): number =>
  stageWidth * (safeArea ? Math.max(1 - safeArea.left - safeArea.right, 0) : 0.9);

/** How much of the size is over the baseline, as fonts for Chinese have it. */
const ASCENT = 0.88;

/** The same on every computer: widths differ a little between them, and lines are not to. */
const STEPS = 1000;

/** Sums of rounded widths can miss each other by this much of nothing. */
const CLOSE = 1e-6;

/** A unit with all about it that does not depend on where it is. */
interface Item extends TextUnit {
  readonly font: TextFont;
  readonly second: boolean;
  readonly word: number;
  readonly emphasis: boolean;
  readonly spoken?: number;
  readonly mayBreak: boolean;
}

/** One line of what people wrote, between new lines. */
interface Paragraph {
  readonly second: boolean;
  readonly start: number;
  readonly end: number;
  readonly items: readonly Item[];
  /** The font of the text there, for how high a line is without any characters. */
  readonly font: TextFont;
}

/** Where a character is on its line. */
interface Spot {
  readonly x: number;
  readonly width: number;
}

const NEW_LINE = /\r\n|\r|\n/g;

/** Every place where one of some words is in a text. */
export function emphasizedIn(text: string, words: readonly string[] | undefined): readonly Range[] {
  const ranges: Range[] = [];
  for (const word of words ?? []) {
    if (word === "") continue;
    for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + word.length)) {
      ranges.push({ start: at, end: at + word.length });
    }
  }
  return ranges;
}

interface Range {
  readonly start: number;
  readonly end: number;
}

/** Where each of the words with a moment is, one after another. One that is not there is nowhere. */
export function spokenRanges(
  content: Pick<TextContent, "text" | "words">,
): readonly (Range & { readonly index: number })[] {
  const ranges: (Range & { index: number })[] = [];
  let from = 0;
  (content.words ?? []).forEach(({ text }, index) => {
    const word = text.trim();
    const at = word === "" ? -1 : content.text.indexOf(word, from);
    if (at < 0) return;
    from = at + word.length;
    ranges.push({ start: at, end: from, index });
  });
  return ranges;
}

const overlaps = (unit: Range, range: Range) => unit.start < range.end && range.start < unit.end;

function paragraphsOf(
  text: string,
  second: boolean,
  content: TextContent,
  style: TextLayoutStyle,
  firstWord: number,
): readonly Paragraph[] {
  const { weight, italic, emphasisScale } = style;
  const { font: family, size } = second ? style.second : style;
  const plain: TextFont = { family, size, weight, italic };
  const large: TextFont = emphasisScale === 1 ? plain : { ...plain, size: size * emphasisScale };
  // Emoji have a font of their own. The same object for all of them, as `Ruler` goes by that.
  const asEmoji = (font: TextFont): TextFont => ({ ...font, family: EMOJI_FONT.family });
  let plainEmoji: TextFont | undefined;
  let largeEmoji: TextFont | undefined;
  const fontOf = (unit: string, emphasis: boolean): TextFont => {
    if (!hasEmoji(unit)) return emphasis ? large : plain;
    return emphasis && large !== plain
      ? (largeEmoji ??= asEmoji(large))
      : (plainEmoji ??= asEmoji(plain));
  };
  const stressed = emphasizedIn(text, content.emphasis);
  const spoken = second ? [] : spokenRanges(content);
  const paragraphs: Paragraph[] = [];
  let word = firstWord;
  let start = 0;
  let saying = 0;
  const add = (end: number) => {
    const units = unitsOf(text.slice(start, end), start);
    const breaks = breaksIn(units);
    const words = wordsIn(units, word);
    const items = units.map((unit, index): Item => {
      const emphasis = stressed.some((range) => overlaps(unit, range));
      while (saying < spoken.length && (spoken[saying] as Range).end <= unit.start) saying += 1;
      const said = spoken[saying];
      return {
        ...unit,
        font: fontOf(unit.text, emphasis),
        second,
        word: words[index] as number,
        emphasis,
        ...(said && overlaps(unit, said) && { spoken: said.index }),
        mayBreak: breaks[index] === true,
      };
    });
    if (items.length > 0) word = (words.at(-1) as number) + 1;
    paragraphs.push({ second, start, end, items, font: plain });
  };
  for (const { 0: mark, index } of text.matchAll(NEW_LINE)) {
    add(index);
    start = index + mark.length;
  }
  add(text.length);
  return paragraphs;
}

/**
 * Puts characters on a line one after another. Where each one is comes from how wide everything
 * before it is as one piece of text, not from widths added up: fonts move pairs of letters closer
 * together, and text that moves character by character would jump when it comes to rest.
 */
class Ruler {
  readonly #measure: Measure;
  readonly #spacing: number;
  #font: TextFont | undefined;
  #run = "";
  #runStart = 0;
  #runWidth = 0;
  /** Where the next character starts: after the last one and the space between them. */
  #next = 0;
  #gaps = 0;

  constructor(measure: Measure, spacing: number) {
    this.#measure = measure;
    this.#spacing = spacing;
  }

  add({ text, font }: Item): Spot {
    if (font !== this.#font) {
      this.#font = font;
      this.#run = "";
      this.#runStart = this.#next;
      this.#runWidth = 0;
      this.#gaps = 0;
    }
    this.#run += text;
    const before = this.#runWidth;
    const share = this.#measure(this.#run, font) / font.size;
    this.#runWidth = (Math.round(share * STEPS) / STEPS) * font.size;
    const x = this.#runStart + before + this.#gaps;
    const width = this.#runWidth - before;
    this.#gaps += this.#spacing * font.size;
    this.#next = x + width + this.#spacing * font.size;
    return { x, width };
  }
}

/** A line: which items of its paragraph it has, and where they are on it. */
interface Broken {
  readonly from: number;
  readonly to: number;
  readonly spots: readonly Spot[];
}

/** Lines as wide as they can be, each up to the last place where it can break. */
function breakLines({ items }: Paragraph, limit: number, ruler: () => Ruler): readonly Broken[] {
  const lines: Broken[] = [];
  let from = 0;
  while (from < items.length) {
    const line = ruler();
    const spots: Spot[] = [];
    let to = items.length;
    /** The last place to break that leaves more than spaces on this line. */
    let place: number | undefined;
    /** After the spaces this line starts with: for when not even what is first goes next to them. */
    let indented: number | undefined;
    let shows = false;
    for (let index = from; index < items.length; index += 1) {
      const item = items[index] as Item;
      const spot = line.add(item);
      if (item.mayBreak && shows) place = index;
      else if (item.mayBreak && index > from) indented = index;
      const starts = !shows && indented === undefined;
      // Spaces at the end of a line are past it, and a line has at least one character.
      if (!item.space && !starts && spot.x + spot.width > limit + CLOSE) {
        to = place ?? indented ?? index;
        break;
      }
      shows ||= !item.space;
      spots.push(spot);
    }
    lines.push({ from, to, spots: spots.slice(0, to - from) });
    from = to;
  }
  return lines.length > 0 ? lines : [{ from: 0, to: 0, spots: [] }];
}

/** The lines another layout has of a paragraph, with the characters where they are now. */
function keepLines(
  { items, start, end, second }: Paragraph,
  keep: TextLayout,
  ruler: () => Ruler,
): readonly Broken[] | undefined {
  const kept = keep.lines.filter(
    (line) => line.second === second && line.start >= start && line.end <= end,
  );
  let from = 0;
  const lines = kept.map((line): Broken => {
    const to = from + (line.to - line.from);
    const own = ruler();
    const broken = { from, to, spots: items.slice(from, to).map((item) => own.add(item)) };
    from = to;
    return broken;
  });
  return lines.length > 0 && from === items.length ? lines : undefined;
}

/** Turns around what goes from right to left: a run of such words, with the spaces between them. */
function mirrored(items: readonly Item[], spots: readonly Spot[]): readonly Spot[] {
  if (!items.some(({ rtl }) => rtl)) return spots;
  const result = [...spots];
  let from = 0;
  while (from < items.length) {
    if (!items[from]?.rtl) {
      from += 1;
      continue;
    }
    let to = from;
    for (let index = from; index < items.length; index += 1) {
      if (items[index]?.rtl) to = index;
      else if (!items[index]?.space) break;
    }
    const left = (spots[from] as Spot).x;
    const right = (spots[to] as Spot).x + (spots[to] as Spot).width;
    for (let index = from; index <= to; index += 1) {
      const { x, width } = spots[index] as Spot;
      result[index] = { x: left + right - x - width, width };
    }
    from = to + 1;
  }
  return result;
}

const SHIFT = { left: 0, center: 0.5, right: 1 } as const;

/**
 * Lays out a text: where its lines break and where every character is, in a box whose top left is
 * 0, 0. `style` comes from `layoutStyleOf`.
 */
export function layoutText(
  content: TextContent,
  style: TextLayoutStyle,
  { measure, maxWidth, keep }: TextLayoutOptions,
): TextLayout {
  const padding = keep?.padding ?? style.padding;
  const room = keep?.width ?? style.width ?? maxWidth;
  const limit = room === undefined ? Infinity : Math.max(room - 2 * padding, 0);
  const ruler = () => new Ruler(measure, style.spacing);

  const paragraphs = [...paragraphsOf(content.text, false, content, style, 0)];
  if (content.second) {
    const word =
      (paragraphs.findLast(({ items }) => items.length > 0)?.items.at(-1)?.word ?? -1) + 1;
    paragraphs.push(...paragraphsOf(content.second, true, content, style, word));
  }
  const broken = paragraphs.flatMap((paragraph) =>
    ((keep && keepLines(paragraph, keep, ruler)) ?? breakLines(paragraph, limit, ruler)).map(
      (line) => {
        const items = paragraph.items.slice(line.from, line.to);
        const last = items.findLastIndex(({ space }) => !space);
        const end = line.spots[last];
        return { paragraph, items, spots: line.spots, width: end ? end.x + end.width : 0 };
      },
    ),
  );

  const widest = broken.reduce((width, line) => Math.max(width, line.width), 0);
  const width = keep?.width ?? style.width ?? widest + 2 * padding;
  const lines: TextLine[] = [];
  const glyphs: TextGlyph[] = [];
  let y = padding;
  for (const { paragraph, items, spots, width: long } of broken) {
    const { second } = paragraph;
    if (second && lines.at(-1)?.second === false) y += style.second.gap;
    const size = items.reduce((most, { font }) => Math.max(most, font.size), paragraph.font.size);
    const height = size * style.lineHeight;
    const x = padding + (width - 2 * padding - long) * SHIFT[style.align];
    const from = glyphs.length;
    mirrored(items, spots).forEach((spot, index) => {
      const { text, start, end, space, rtl, font, word, emphasis, spoken } = items[index] as Item;
      glyphs.push({
        text,
        font,
        second,
        start,
        end,
        line: lines.length,
        word,
        x: x + spot.x,
        width: spot.width,
        space,
        rtl,
        emphasis,
        ...(spoken !== undefined && { spoken }),
      });
    });
    lines.push({
      second,
      from,
      to: glyphs.length,
      start: items[0]?.start ?? paragraph.start,
      end: items.at(-1)?.end ?? paragraph.end,
      x,
      y,
      width: long,
      height,
      baseline: y + (height - size) / 2 + size * ASCENT,
    });
    y += height;
  }
  return { width, height: keep?.height ?? y + padding, padding, lines, glyphs };
}
