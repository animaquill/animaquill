/**
 * Where the lines of a text can break. All of it goes by characters: browsers can tell the words of
 * Chinese apart, but by a dictionary that changes with their version, and then a text would have
 * other lines on another computer. Who wants a line to break somewhere puts a new line there.
 */

/** A piece of text that is drawn as one: what people take for a character, or a joined-up word. */
export interface TextUnit {
  readonly text: string;
  /** Where it is in the text, in the units of JavaScript strings. */
  readonly start: number;
  readonly end: number;
  readonly space: boolean;
  /** Goes from right to left. */
  readonly rtl: boolean;
}

/** Closing marks, which never start a line: the character before them comes along to the next. */
const NO_START = new Set([
  ..."，。、；：？！）》」』】〕〉〗〙〛｝］”’…⋯—‥％‰℃℉·・‧～〜ー々〻ゝゞヽヾ",
  ..."ぁぃぅぇぉっゃゅょゎゕゖァィゥェォッャュョヮヵヶ",
  ..."．｡､｣",
  ...",.;:?!)]}%",
]);

/**
 * Opening marks, which never end a line, and the signs of money that Chinese input types, which are
 * wide and go with the number after them.
 */
const NO_END = new Set(["（", ..."《「『【〔〈〖〘〚｛［“‘｢", ..."([{", ..."￥＄￡￦"]);

/** Characters that lines can break between, without a space. */
const WIDE =
  /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Bopomofo}\u{3000}-\u{303f}\u{30a0}-\u{30ff}\u{ff00}-\u{ffef}—…⋯‥“”·]/u;
const EMOJI = /^\p{Emoji_Presentation}|\u{fe0f}|^\p{Regional_Indicator}/u;
const SPACE = /^[ \t\u{2000}-\u{200b}\u{3000}]+$/u;

/** Scripts whose characters join up or change each other: cutting between them draws other ones. */
const JOINED =
  /^[\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Mongolian}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Gurmukhi}\p{Script=Gujarati}\p{Script=Oriya}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Sinhala}\p{Script=Tibetan}\p{Script=Khmer}\p{Script=Myanmar}]/u;
const RIGHT_TO_LEFT =
  /^[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;

let segmenter: Intl.Segmenter | undefined;

/** The units of one line of text, in order. `offset` is where that line starts in all of it. */
export function unitsOf(line: string, offset = 0): readonly TextUnit[] {
  segmenter ??= new Intl.Segmenter("und", { granularity: "grapheme" });
  const units: TextUnit[] = [];
  let joining = false;
  for (const { segment, index } of segmenter.segment(line)) {
    const joined = JOINED.test(segment);
    const last = units.at(-1);
    if (joined && joining && last) {
      units[units.length - 1] = {
        ...last,
        text: last.text + segment,
        end: last.end + segment.length,
      };
      continue;
    }
    joining = joined;
    units.push({
      text: segment,
      start: offset + index,
      end: offset + index + segment.length,
      space: SPACE.test(segment),
      rtl: RIGHT_TO_LEFT.test(segment),
    });
  }
  return units;
}

/** A hyphen between letters, as in "well-known": a line can go on after it, and not in "3-5". */
const hyphenated = (mark: TextUnit, before: TextUnit | undefined, after: TextUnit) =>
  /^[-‐]$/u.test(mark.text) &&
  before !== undefined &&
  /^\p{L}/u.test(before.text) &&
  /^\p{L}/u.test(after.text);

const standsAlone = ({ text }: TextUnit) => WIDE.test(text) || EMOJI.test(text);

/** Whether a character stands alone, as Chinese ones do, and not in a word that spaces go around. */
export const isWide = (character: string): boolean => WIDE.test(character) || EMOJI.test(character);

/**
 * Whether a line can break before each of these units, which are one line of text. Spaces stay at the
 * end of the line before, and no line starts because of what is only spaces.
 */
export function breaksIn(units: readonly TextUnit[]): readonly boolean[] {
  // Straight quotes look the same on both sides: every other one of a line closes.
  let open = false;
  let quoteBefore = false;
  return units.map((unit, index) => {
    const before = units[index - 1];
    const afterOpening = quoteBefore;
    quoteBefore = false;
    let closes = false;
    if (unit.text === '"') {
      closes = open;
      open = !open;
      quoteBefore = open;
    }
    if (!before || unit.space) return false;
    if (closes || NO_START.has(unit.text)) return false;
    if (before.space) return true;
    if (afterOpening || NO_END.has(before.text)) return false;
    return standsAlone(before) || standsAlone(unit) || hyphenated(before, units[index - 2], unit);
  });
}

/**
 * Which word each of these units is in, counted from `first`. A character that stands alone is a
 * word, marks go with the word before them, or after them when they open, and spaces with the one
 * before. This is what goes word by word.
 */
export function wordsIn(units: readonly TextUnit[], first = 0): readonly number[] {
  const breaks = breaksIn(units);
  let word = first;
  return units.map((_unit, index) => {
    if (index > 0 && breaks[index]) word += 1;
    return word;
  });
}
