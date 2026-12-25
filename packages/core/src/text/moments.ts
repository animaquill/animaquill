import { formatTime, fromSeconds, parseTime, toSeconds } from "@animaquill/schema";
import { unitsOf, wordsIn } from "./breaks.ts";
import { isPause, type SaidWord } from "./divide.ts";
import { spokenRanges } from "./layout.ts";
import { textWidth } from "./script.ts";

/**
 * When the words of a caption are said, for one that people write themselves or change. Nobody
 * listens again for that: words that were timed keep their moments, and others get theirs by how
 * long they are, so that all of a caption lights up as it is said. A pause is the end of the word
 * before it, which nothing that is typed after that word goes past.
 */

interface Range {
  readonly start: number;
  readonly end: number;
}

const LINES = /\r\n|\r|\n/g;

/** The words of a text with the marks that go with them. A Chinese character is one by itself. */
function wordRanges(text: string): readonly Range[] {
  const ranges: { start: number; end: number }[] = [];
  const line = (from: number, to: number) => {
    const units = unitsOf(text.slice(from, to), from);
    let current: number | undefined;
    wordsIn(units).forEach((word, index) => {
      const { start, end, space } = units[index] as Range & { readonly space: boolean };
      if (space) return;
      if (word === current) (ranges.at(-1) as { end: number }).end = end;
      else ranges.push({ start, end });
      current = word;
    });
  };
  let from = 0;
  for (const { 0: mark, index } of text.matchAll(LINES)) {
    line(from, index);
    from = index + mark.length;
  }
  line(from, text.length);
  return ranges;
}

/** A word of a text by its letters: marks and capitals do not make it another one. */
interface Lettered {
  readonly letters: readonly Range[];
  readonly key: string;
}

const LETTER = /[\p{L}\p{N}\p{M}]/u;

/** The words of a text. One of marks alone goes by them. */
function letteredWords(text: string): readonly Lettered[] {
  return wordRanges(text).map(({ start, end }) => {
    let at = start;
    const all = Array.from(text.slice(start, end), (character): Range => {
      at += character.length;
      return { start: at - character.length, end: at };
    });
    const said = (range: Range) => text.slice(range.start, range.end);
    const own = all.filter((range) => LETTER.test(said(range)));
    const letters = own.length > 0 ? own : all;
    return { letters, key: letters.map((range) => said(range).toLowerCase()).join("\0") };
  });
}

/** Comparing longer texts than this word by word would hold up typing. */
const MOST_COMPARED = 4e6;

/** Which words of `after` are still those of `before`: as many as can be, in their order. */
function wordsStill(
  before: readonly Lettered[],
  after: readonly Lettered[],
): readonly (readonly [before: number, after: number])[] {
  const same = (a: number, b: number) => before[a]?.key === after[b]?.key;
  const shorter = Math.min(before.length, after.length);
  let head = 0;
  while (head < shorter && same(head, head)) head += 1;
  let tail = 0;
  while (tail < shorter && same(before.length - 1 - tail, after.length - 1 - tail)) tail += 1;
  // Where something only came or went in front, all the rest stays, though it may start like that.
  if (tail === shorter && head < shorter) head = 0;
  tail = Math.min(tail, shorter - head);
  const pairs: (readonly [number, number])[] = Array.from({ length: head }, (_, i) => [i, i]);
  const [rows, columns] = [before.length - head - tail, after.length - head - tail];
  if (rows * columns <= MOST_COMPARED) {
    // How many are the same from each pair of words on.
    const wide = columns + 1;
    const most = new Uint32Array((rows + 1) * wide);
    const at = (row: number, column: number) => most[row * wide + column] as number;
    for (let row = rows - 1; row >= 0; row -= 1)
      for (let column = columns - 1; column >= 0; column -= 1)
        most[row * wide + column] = same(head + row, head + column)
          ? at(row + 1, column + 1) + 1
          : Math.max(at(row + 1, column), at(row, column + 1));
    for (let row = 0, column = 0; row < rows && column < columns;) {
      if (same(head + row, head + column)) pairs.push([head + row++, head + column++]);
      else if (at(row + 1, column) >= at(row, column + 1)) row += 1;
      else column += 1;
    }
  }
  for (let i = tail; i > 0; i -= 1) pairs.push([before.length - i, after.length - i]);
  return pairs;
}

/** A piece of a text: a word with its moment, or one that has none and never lights up. */
interface Piece extends Range {
  readonly time?: string;
  /** The pause that ends it, before the next word. */
  readonly pause?: SaidWord;
  readonly width: number;
}

/**
 * All that a caption says, in pieces. Some have no moment where the caption was merged from ones
 * with and without them. Marks alone between words are no piece.
 */
function piecesOf(text: string, words: readonly SaidWord[]): readonly Piece[] {
  const timed = spokenRanges({ text, words }).map(({ start, end, index }, at, all): Piece => {
    const word = words[index] as SaidWord;
    const pause = words.slice(index + 1, all[at + 1]?.index).find(isPause);
    const width = textWidth(word.text.trim());
    return { start, end, time: word.time, width, ...(pause && { pause }) };
  });
  const pieces: Piece[] = [];
  let looked = 0;
  for (const { start, end } of wordRanges(text)) {
    while ((timed[looked]?.end ?? Infinity) <= start) pieces.push(timed[looked++] as Piece);
    const said = text.slice(start, end);
    if ((timed[looked]?.start ?? Infinity) < end || !LETTER.test(said)) continue;
    pieces.push({ start, end, width: textWidth(said) });
  }
  return [...pieces, ...timed.slice(looked)];
}

/** Where a piece is in the text that people made of the one it was in. */
interface Kept extends Range {
  readonly index: number;
}

/** Where pieces of a text are in what people made of it. One that changed is nowhere. */
function rangesStill(before: string, pieces: readonly Piece[], after: string): readonly Kept[] {
  const [was, now] = [letteredWords(before), letteredWords(after)];
  /** Every letter that is still there, by where it was. `order` counts the letters of `after`. */
  const went = new Map<number, Range & { readonly order: number }>();
  const firsts: number[] = [];
  let order = 0;
  for (const { letters } of now) {
    firsts.push(order);
    order += letters.length;
  }
  for (const [a, b] of wordsStill(was, now))
    was[a]?.letters.forEach(({ start }, index) => {
      const letter = now[b]?.letters[index] as Range;
      went.set(start, { ...letter, order: (firsts[b] as number) + index });
    });
  const all = was.flatMap(({ letters }) => letters);
  const ranges: Kept[] = [];
  let looked = 0;
  for (const [index, { start, end }] of pieces.entries()) {
    while ((all[looked]?.start ?? Infinity) < start) looked += 1;
    const own: Range[] = [];
    for (; (all[looked]?.end ?? Infinity) <= end; looked += 1) own.push(all[looked] as Range);
    const places = own.map((letter) => went.get(letter.start));
    const [first, last] = [places[0], places.at(-1)];
    if (!first || !last || places.includes(undefined)) continue;
    // Something was typed into it.
    if (last.order - first.order !== places.length - 1) continue;
    // Its own marks, as far as they are still there.
    const [opening, closing] = [
      before.slice(start, own[0]?.start),
      before.slice(own.at(-1)?.end, end),
    ];
    const free = ranges.at(-1)?.end ?? 0;
    let [from, to] = [first.start, last.end];
    for (let i = opening.length - 1; i >= 0 && from > free; i -= 1, from -= 1)
      if (opening[i] !== after[from - 1]) break;
    for (let i = 0; i < closing.length && closing[i] === after[to]; i += 1) to += 1;
    ranges.push({ start: from, end: to, index });
  }
  return ranges;
}

const secondsOf = (time: string): number => toSeconds(parseTime(time));
const timeAt = (seconds: number): string =>
  formatTime(fromSeconds(Math.round(seconds * 1e3) / 1e3));

/** The words of a new caption, spread over its time by how long they are. */
export function wordsSpread(text: string, from: number, to: number): readonly SaidWord[] {
  const words = wordRanges(text).map(({ start, end }) => text.slice(start, end));
  const all = words.reduce((sum, word) => sum + textWidth(word), 0);
  let before = 0;
  return words.map((word) => {
    const time = timeAt(from + ((to - from) * before) / all);
    before += textWidth(word);
    return { text: word, time };
  });
}

/**
 * What gives new captions their words on a track with `others`, those that are there or were until
 * now: where all of them have words with moments, new ones get them too, to light up like the rest.
 */
export function wordsLikeOthers(
  others: readonly { readonly source: object }[],
): (text: string, seconds: number) => SaidWord[] | undefined {
  const areTimed =
    others.length > 0 &&
    others.every(({ source }) => (source as { words?: readonly SaidWord[] }).words?.length);
  return (text, seconds) => {
    const words = areTimed ? wordsSpread(text, 0, seconds) : [];
    return words.length > 0 ? [...words] : undefined;
  };
}

const SPACES = /\s+/gu;
const withoutSpaces = (text: string) => text.replaceAll(SPACES, "");

/** Whether nothing but spaces and new lines changed, and none of them came into a word. */
function onlySpaces(before: string, words: readonly SaidWord[], after: string): boolean {
  if (withoutSpaces(before) !== withoutSpaces(after)) return false;
  const found = (text: string) => spokenRanges({ text, words }).map(({ index }) => index);
  return found(before).join() === found(after).join();
}

/** With less than this much of it from the old words, and of them in it, a text is another one. */
const SAME_TEXT = 1 / 3;

const isTimed = (piece: Piece | undefined): boolean => piece?.time !== undefined;
const widthOf = (pieces: readonly Piece[]) => pieces.reduce((sum, { width }) => sum + width, 0);

/**
 * The pieces that a text goes on from; undefined where it is another one. That takes both: most of
 * the old words went, and most of what it says came. Where people only write on, or only take
 * something out, what stays was said when it was. Those without a moment also stay by themselves,
 * for the others to leave them alone.
 */
function keptOf(
  before: string,
  pieces: readonly Piece[],
  after: string,
): readonly Kept[] | undefined {
  const found = rangesStill(before, pieces, after);
  const left = found.map(({ index }) => pieces[index] as Piece);
  const wide = ({ start, end }: Range) => textWidth(after.slice(start, end));
  const sum = (ranges: readonly Range[]) => ranges.reduce((all, range) => all + wide(range), 0);
  const came = Math.max(0, sum(wordRanges(after)) - sum(found));
  const isLittle = (some: readonly Piece[], all: readonly Piece[]) => {
    const width = widthOf(some);
    return width < widthOf(all) * SAME_TEXT && width < (width + came) * SAME_TEXT;
  };
  if (!isLittle(left.filter(isTimed), pieces.filter(isTimed))) return found;
  if (isLittle(left, pieces)) return undefined;
  return found.filter(({ index }) => !isTimed(pieces[index]));
}

/** When the words of a caption are over: only their starts are known, and pauses after some. */
class Ends {
  readonly #pieces: readonly Piece[];
  readonly #until: number;
  /** How long a character takes, as far as words right after each other say it. */
  readonly #pace: number;

  constructor(pieces: readonly Piece[], until: number) {
    this.#pieces = pieces;
    this.#until = until;
    let [seconds, width] = [0, 0];
    pieces.forEach((piece, index) => {
      const end = piece.pause?.time ?? pieces[index + 1]?.time;
      if (piece.time === undefined || end === undefined) return;
      seconds += secondsOf(end) - secondsOf(piece.time);
      width += piece.width;
    });
    this.#pace = width > 0 ? seconds / width : 0;
  }

  /** The next moment after a piece, that nothing of it can go past. */
  nextTime(index: number): string | undefined {
    const pause = this.#pieces[index]?.pause;
    if (pause) return pause.time;
    return this.#pieces.find((piece, at) => at > index && isTimed(piece))?.time;
  }

  /**
   * When a piece is over that starts at `begin`, with what came next to it: `width` is that of all.
   * Before pieces without a moment there is only its own time, as theirs is not known to be free.
   */
  after(index: number, begin: number, width: number): number {
    const next = this.nextTime(index);
    const limit = next === undefined ? this.#until : secondsOf(next);
    if (this.#pieces[index]?.pause) return Math.max(begin, Math.min(limit, this.#until));
    const following = this.#pieces.slice(index + 1);
    const timed = following.findIndex(isTimed);
    const silent = widthOf(timed < 0 ? following : following.slice(0, timed));
    if (next !== undefined && silent === 0) return limit;
    const own = silent > 0 ? (this.#pieces[index] as Piece).width : width;
    const end =
      this.#pace > 0 ? begin + this.#pace * own : begin + ((limit - begin) * own) / (own + silent);
    return Math.max(begin, Math.min(limit, end));
  }
}

/** Pieces next to each other that all have moments, or none, and what came in place of them. */
interface Instead {
  readonly came: readonly Range[];
  readonly first: number;
  readonly last: number;
}

/** What came goes in place of the pieces from `first` to `last` by how much is before it in both. */
function insteadOf(
  pieces: readonly Piece[],
  first: number,
  last: number,
  came: readonly Range[],
  wide: (range: Range) => number,
): readonly Instead[] {
  const share =
    widthOf(pieces.slice(first, last + 1)) / came.reduce((sum, range) => sum + wide(range), 0);
  const parts: { came: Range[]; first: number; last: number }[] = [];
  let [at, before, passed] = [first, 0, 0];
  for (const range of came) {
    const middle = (passed + wide(range) / 2) * share;
    passed += wide(range);
    for (; at < last && before + (pieces[at] as Piece).width <= middle; at += 1)
      before += (pieces[at] as Piece).width;
    const part = parts.at(-1);
    if (part && at <= part.last) {
      part.came.push(range);
      continue;
    }
    const isLike = (index: number) => isTimed(pieces[index]) === isTimed(pieces[at]);
    let [from, to] = [at, at];
    while (from > first && isLike(from - 1)) from -= 1;
    while (to < last && isLike(to + 1)) to += 1;
    parts.push({ came: [range], first: from, last: to });
  }
  return parts;
}

/** A moment as it is written: rounding takes it neither before one nor after the other. */
function timeWithin(seconds: number, low: string | undefined, high: string | undefined): string {
  const time = timeAt(seconds);
  if (low !== undefined && secondsOf(time) < secondsOf(low)) return low;
  return high !== undefined && secondsOf(time) > secondsOf(high) ? high : time;
}

/**
 * The words of a caption that says `after` now, where it said `before` with `words`. What came in
 * place of something gets its time. What came between two words goes into the time of the first, and
 * before all of them into the time of the next. What came in place of words without a moment, or
 * goes with them like that, has none either. A text that is another one now is spread over the time
 * of the old one, as far as the caption shows it. A pause stays, unless what came is in place of the
 * words on both sides of it. `from` and `until` are where the caption starts and ends on its clock.
 */
export function wordsAfter(
  before: string,
  words: readonly SaidWord[],
  after: string,
  until: number,
  from = 0,
): readonly SaidWord[] {
  if (words.length === 0 || onlySpaces(before, words, after)) return words;
  const firstWord = words.find((word) => !isPause(word));
  if (!firstWord) return [];
  const pieces = piecesOf(before, words);
  const ends = new Ends(pieces, until);
  const kept = keptOf(before, pieces, after);
  if (!kept) {
    const [first, last] = [pieces[0], pieces.at(-1)];
    // One that was trimmed has old words before its start or after its end.
    const said = first && !isTimed(first) ? from : secondsOf(firstWord.time);
    const begin = said > from && said < until ? said : from;
    const end =
      last?.time === undefined
        ? until
        : Math.min(until, ends.after(pieces.length - 1, secondsOf(last.time), last.width));
    if (end <= begin) return wordsSpread(after, begin, Math.max(begin, until));
    const spread = wordsSpread(after, begin, end);
    return last?.pause && spread.length > 0 ? [...spread, last.pause] : spread;
  }

  const ranges = wordRanges(after);
  const wide = ({ start, end }: Range) => textWidth(after.slice(start, end));
  const result: SaidWord[] = [];
  /** Ends what is there so far. Once is enough: of two pauses in a row the first one does it. */
  const stop = (pause: SaidWord | undefined) => {
    const word = result.at(-1);
    if (pause && !(word && isPause(word))) result.push(pause);
  };
  const stopAll = (some: readonly Piece[]) => {
    for (const { pause } of some) stop(pause);
  };
  // One before all words is the end of what an earlier caption says that this was cut from.
  stop(words.slice(0, words.indexOf(firstWord))[0]);
  /** Shares time out by width. `done` of the width is before what came, and `all` is all of it. */
  const share = (
    came: readonly Range[],
    [begin, end]: readonly [number, number],
    [done, all]: readonly [number, number],
    high: string | undefined,
  ) => {
    let passed = done;
    for (const range of came) {
      const seconds = begin + (Math.max(end - begin, 0) * passed) / all;
      const time = timeWithin(seconds, result.at(-1)?.time, high);
      result.push({ text: after.slice(range.start, range.end), time });
      passed += wide(range);
    }
  };

  /** The piece before the gap that is looked at: what marks and letters right after it go to. */
  let previous: Kept | undefined;
  for (let at = 0; at <= kept.length; at += 1) {
    const next = kept[at];
    const old = previous && (pieces[previous.index] as Piece);
    const own = next && (pieces[next.index] as Piece);
    const first = (previous?.index ?? -1) + 1;
    const last = (next?.index ?? pieces.length) - 1;
    const was = before.slice(old?.end ?? 0, own?.start ?? before.length);
    const gapStart = previous?.end ?? 0;
    const gapEnd = next?.start ?? after.length;
    let start = next?.start ?? gapStart;
    let time = own?.time;
    /** The pieces whose pauses come next. */
    let over = [...(old ? [old] : []), ...pieces.slice(first, last + 1)];
    const isChanged =
      withoutSpaces(after.slice(gapStart, gapEnd)) !== withoutSpaces(was) ||
      pieces.slice(first, last + 1).some(isTimed);
    if (isChanged) {
      // Marks and letters that joined a word light up with it.
      const joined =
        previous && ranges.find((range) => range.start < gapStart && range.end > gapStart);
      const free = joined ? Math.min(joined.end, gapEnd) : gapStart;
      const word = result.at(-1);
      if (joined && word && isTimed(old))
        result[result.length - 1] = { ...word, text: word.text + after.slice(gapStart, free) };
      const joins = next && ranges.find((range) => range.start < gapEnd && range.end > gapEnd);
      if (joins) start = Math.max(joins.start, free);
      const came = ranges.filter(
        (range) => range.start >= free && range.end <= (next ? start : gapEnd),
      );
      const width = came.reduce((sum, range) => sum + wide(range), 0);
      if (came.length > 0 && first <= last) {
        stop(old?.pause);
        let passed = first;
        for (const part of insteadOf(pieces, first, last, came, wide)) {
          const [one, other] = [pieces[part.first] as Piece, pieces[part.last] as Piece];
          if (one.time === undefined || other.time === undefined) continue;
          const all = part.came.reduce((sum, range) => sum + wide(range), 0);
          stopAll(pieces.slice(passed, part.first));
          passed = part.last + 1;
          // The word before can be later than it was by now.
          const begin = Math.max(secondsOf(one.time), secondsOf(result.at(-1)?.time ?? "0"));
          const end = ends.after(part.last, secondsOf(other.time), other.width);
          share(part.came, [begin, end], [0, all], ends.nextTime(part.last));
          stop(other.pause);
        }
        over = pieces.slice(passed, last + 1);
      } else if (came.length > 0 && previous && old) {
        const said = result.at(-1);
        if (said && old.time !== undefined) {
          const all = old.width + width;
          const end = ends.after(previous.index, secondsOf(old.time), all);
          // From its moment now: what came before it can have moved it.
          const begin = secondsOf(said.time);
          share(came, [begin, end], [old.width, all], ends.nextTime(previous.index));
        }
      } else if (came.length > 0 && next && own?.time !== undefined) {
        const begin = secondsOf(own.time);
        const all = width + own.width;
        const end = ends.after(next.index, begin, all);
        const high = ends.nextTime(next.index);
        share(came, [begin, end], [0, all], high);
        time = timeWithin(begin + ((end - begin) * width) / all, result.at(-1)?.time, high);
      }
    }
    stopAll(over);
    if (next && time !== undefined) result.push({ text: after.slice(start, next.end), time });
    previous = next;
  }
  return result.every(isPause) ? [] : result;
}
