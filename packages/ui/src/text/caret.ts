import type { TextGlyph, TextLayout, TextLine } from "@animaquill/core/text";

/**
 * Where typing is in a text, by the layout the picture is drawn with: the caret, what is chosen, and
 * which character a pointer is at. In units of the box of the text, so that a text that is turned or
 * scaled needs nothing else. No DOM.
 */

/** A place between two characters of `text`, or of `second`. */
export interface TextSpot {
  readonly second: boolean;
  /** In the units of JavaScript strings. */
  readonly at: number;
  /**
   * Where a line only breaks because it is full, its end and the start of the next one are the same
   * place in the text: this one is at the end.
   */
  readonly upstream?: boolean;
}

export interface CaretPlace {
  readonly x: number;
  readonly top: number;
  readonly bottom: number;
}

/** A part of a line, as a box. */
export interface TextStretch {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

/** What is chosen of an empty line shows as this much of its height, so that it shows at all. */
const EMPTY_LINE = 0.25;

/** Which line a place is on. */
export function lineOfSpot({ lines }: TextLayout, { second, at, upstream }: TextSpot): number {
  let found = -1;
  for (const [index, line] of lines.entries()) {
    if (line.second !== second) continue;
    if (at < line.start && found >= 0) break;
    if (upstream && found >= 0 && (lines[found] as TextLine).end >= at) break;
    found = index;
  }
  return Math.max(found, 0);
}

/** How far into a character a place is, from its left edge: 0 but for scripts that join up. */
function xWithin({ x, width, start, end, rtl }: TextGlyph, at: number): number {
  const share = Math.min(Math.max((at - start) / Math.max(end - start, 1), 0), 1);
  return x + width * (rtl ? 1 - share : share);
}

/** Where a place of a line is, from the left of the box. */
function xOnLine({ glyphs }: TextLayout, line: TextLine, at: number): number {
  let last: TextGlyph | undefined;
  for (let index = line.from; index < line.to; index += 1) {
    const glyph = glyphs[index] as TextGlyph;
    if (at < glyph.end) return xWithin(glyph, at);
    last = glyph;
  }
  return last ? xWithin(last, at) : line.x;
}

/** The caret at a place. */
export function caretAt(layout: TextLayout, spot: TextSpot): CaretPlace {
  const line = layout.lines[lineOfSpot(layout, spot)] as TextLine;
  return { x: xOnLine(layout, line, spot.at), top: line.y, bottom: line.y + line.height };
}

/** Where a stretch of one of the texts is, line by line. */
export function stretchesOf(
  layout: TextLayout,
  { second, from, to }: { readonly second: boolean; readonly from: number; readonly to: number },
): readonly TextStretch[] {
  if (to <= from) return [];
  return layout.lines.flatMap((line) => {
    if (line.second !== second || line.end < from || line.start > to) return [];
    const at = { top: line.y, bottom: line.y + line.height };
    if (line.start === line.end) {
      // The new line of an empty line is chosen.
      if (line.start < from || line.start >= to) return [];
      return [{ left: line.x, right: line.x + line.height * EMPTY_LINE, ...at }];
    }
    let left = Infinity;
    let right = -Infinity;
    for (let index = line.from; index < line.to; index += 1) {
      const glyph = layout.glyphs[index] as TextGlyph;
      if (glyph.end <= from || glyph.start >= to) continue;
      const ends = [xWithin(glyph, from), xWithin(glyph, to)];
      left = Math.min(left, ...ends);
      right = Math.max(right, ...ends);
    }
    return right > left ? [{ left, right, ...at }] : [];
  });
}

/** The place on a line that is nearest to `x`. */
export function spotOnLine(layout: TextLayout, index: number, x: number): TextSpot {
  const line = layout.lines[index] as TextLine;
  let at = line.start;
  let nearest = Infinity;
  const take = (place: number, distance: number) => {
    if (distance >= nearest) return;
    nearest = distance;
    at = place;
  };
  if (line.from === line.to) return { second: line.second, at };
  for (let one = line.from; one < line.to; one += 1) {
    const glyph = layout.glyphs[one] as TextGlyph;
    take(glyph.start, Math.abs(xWithin(glyph, glyph.start) - x));
    take(glyph.end, Math.abs(xWithin(glyph, glyph.end) - x));
  }
  const next = layout.lines[index + 1];
  const wraps = next?.second === line.second && next.start === line.end;
  return { second: line.second, at, ...(wraps && at === line.end && { upstream: true }) };
}

/** The place nearest to a point of the box: on the line at its height, or the nearest one. */
export function spotAt(
  layout: TextLayout,
  { x, y }: { readonly x: number; readonly y: number },
  /** Only in this one of the two texts, as while people drag over one. */
  within?: boolean,
): TextSpot {
  let best = 0;
  let nearest = Infinity;
  for (const [index, line] of layout.lines.entries()) {
    if (within !== undefined && line.second !== within) continue;
    const distance = Math.max(line.y - y, y - (line.y + line.height), 0);
    if (distance >= nearest) continue;
    nearest = distance;
    best = index;
  }
  return spotOnLine(layout, best, x);
}

/** The place a line up or down, as near to `x` as it gets: past the ends it goes to the end. */
export function spotBeside(
  layout: TextLayout,
  spot: TextSpot,
  by: 1 | -1,
  x: number,
  /** Whether it can go from one text to the other: not while choosing, which is within one. */
  across: boolean,
): TextSpot {
  const next = lineOfSpot(layout, spot) + by;
  const line = layout.lines[next];
  if (line && (across || line.second === spot.second)) return spotOnLine(layout, next, x);
  const own = layout.lines.filter(({ second }) => second === spot.second);
  const at = by < 0 ? own[0]?.start : own.at(-1)?.end;
  return { second: spot.second, at: at ?? spot.at };
}

/** The start or the end of the line a place is on. */
export function lineEnd(layout: TextLayout, spot: TextSpot, end: "start" | "end"): TextSpot {
  const index = lineOfSpot(layout, spot);
  const line = layout.lines[index] as TextLine;
  if (end === "start") return { second: spot.second, at: line.start };
  const next = layout.lines[index + 1];
  const wraps = next?.second === line.second && next.start === line.end;
  return { second: spot.second, at: line.end, ...(wraps && { upstream: true }) };
}

let words: Intl.Segmenter | undefined;

/** The word around a place, for a double click: this may differ between browsers. */
export function wordAround(
  text: string,
  at: number,
): { readonly from: number; readonly to: number } {
  words ??= new Intl.Segmenter("zh", { granularity: "word" });
  let last = { from: at, to: at };
  for (const { index, segment } of words.segment(text)) {
    if (segment.includes("\n")) {
      if (index >= at) break;
      last = { from: at, to: at };
      continue;
    }
    last = { from: index, to: index + segment.length };
    if (at < last.to) break;
  }
  return last;
}
