/**
 * Where a line of Chinese may break. Browsers break between any two characters, which tears words
 * apart: 天 / 空. They only know better for Japanese. So this takes text apart into the pieces that
 * stay together: a word, with the punctuation and the small words that lean on it.
 */

const segmenters = new Map<string, Intl.Segmenter>();
function segments(text: string, granularity: "word" | "grapheme"): string[] {
  let segmenter = segmenters.get(granularity);
  if (!segmenter) {
    segmenter = new Intl.Segmenter("zh", { granularity });
    segmenters.set(granularity, segmenter);
  }
  return Array.from(segmenter.segment(text), ({ segment }) => segment);
}

/** What a reader sees as one character. */
export const charactersOf = (text: string) => segments(text, "grapheme");

const SPACE = /^\s+$/;
/** Never first in a line: closing marks, stops, dashes, signs after a number. */
const CLOSING = /^[\p{Pe}\p{Pf}\p{Po}\p{Pd}…～~％%‰℃℉°²³]+$/u;
/** Never last in a line: opening marks, signs before a number. */
const OPENING = /^[\p{Ps}\p{Pi}#＃@＠$￥¥€£№]+$/u;
const OPENS = /[\p{Ps}\p{Pi}#＃@＠$￥¥€£№]$/u;
/** Small words that belong to the one before. The dictionary takes 的话 and 的是 for words. */
const AFTER = /^([的地得了着过们吗呢吧啊呀嘛么之里上下中]|的话|的是)$/;
/** Those of them that also start words: 下调. */
const SIDES = /^[上下中]$/;
/** Small words that belong to the one after, and verbs that do: 是蓝色, 用数据. */
const BEFORE =
  /^[是在和与把被让从对向给比很最更太不没也都就才又再这那第每各能会要想可还总越离有用看做算去到像为以由按靠请叫使买卖吃喝我你他她它]$/;
/** The same, only that they can be what is counted as well: 十大. */
const PLAIN = /^[大小长短高低新老好真冷热快慢多超暗黑白红]$/;
const HAN = /^\p{Script=Han}+$/u;
const NUMBER = /^[\d.,:/~+\-－–]*\d$/;
/** What counts, before what is counted: 三个. */
const COUNTS = /^第?[一二两三四五六七八九十百千万亿几半]+$/;
/** What a small word can lean on: not a comma. */
const HOLDS = /[\p{L}\p{N}\p{Pe}\p{Pf}%％‰℃℉°²³]$/u;
/** A minus, or the sign between two numbers: -5, 3～8. */
const SIGN = /(^|\d)[-－–−+~～/:.]$/;
/** Pieces get no longer than this by leaning on each other, so that a line can still be filled. */
const LONGEST = 5;

/** Words with a small word in them that the dictionary of browsers does not have. */
const WHOLE = /^(太阳能|奥运会|演唱会|运动会|音乐会|发布会|董事会|委员会|博览会|碳中和)$/;

/** How much of a line it takes, in Chinese characters. */
const sizeOf = (text: string) =>
  charactersOf(text).reduce((size, one) => size + (HAN.test(one) ? 1 : 0.5), 0);

type Kind = "space" | "mark" | "after" | "before" | "single" | "count" | "word";

function kindOf(text: string): Kind {
  if (SPACE.test(text)) return "space";
  if (CLOSING.test(text) && !OPENING.test(text)) return "mark";
  if (AFTER.test(text)) return "after";
  if (BEFORE.test(text) || PLAIN.test(text)) return "before";
  if (COUNTS.test(text) || NUMBER.test(text)) return "count";
  return HAN.test(text) && charactersOf(text).length === 1 ? "single" : "word";
}

interface Word {
  text: string;
  kind: Kind;
}

/**
 * Words as a reader knows them. The dictionary has not every word, and what it does not have comes
 * out one character at a time: 电 / 动 / 车. So characters in a row that are no small words are one.
 */
function wordsOf(text: string): Word[] {
  const parts = segments(text, "word");
  const words: Word[] = [];
  let run: string[] = [];
  const endRun = () => {
    // Two at a time is how one reads more of them.
    while (run.length > 3) words.push({ text: run.splice(0, 2).join(""), kind: "word" });
    if (run.length > 0)
      words.push({ text: run.join(""), kind: run.length > 1 ? "word" : "single" });
    run = [];
  };
  for (let at = 0; at < parts.length; at += 1) {
    const known = [4, 3, 2].find((count) => WHOLE.test(parts.slice(at, at + count).join("")));
    if (known !== undefined && at + known <= parts.length) {
      endRun();
      words.push({ text: parts.slice(at, at + known).join(""), kind: "word" });
      at += known - 1;
      continue;
    }
    const part = parts[at] as string;
    let kind = kindOf(part);
    const next = parts[at + 1];
    if (SIDES.test(part) && next !== undefined && kindOf(next) === "single") kind = "single";
    const last = words.at(-1);
    if (run.length === 0 && last?.kind === "count" && !BEFORE.test(part) && !AFTER.test(part)) {
      if (HAN.test(part) && part.length <= 2) {
        last.text += part;
        last.kind = "word";
        continue;
      }
    }
    if (kind === "single") {
      run.push(part);
      continue;
    }
    endRun();
    words.push({ text: part, kind });
  }
  endRun();
  return words;
}

/**
 * The pieces of a text, which give the text again when put together. Space is a piece of its own,
 * except between a number and what it counts: 10 倍.
 */
export function piecesOf(text: string): string[] {
  const pieces: string[] = [];
  /** The last piece is only the start of one. */
  let open = false;
  /** The last piece ends in a small word, after which something else begins. */
  let closed = false;
  /** Nothing comes that a small word could lean on, so it goes with what was before: 有多大？ */
  const settle = () => {
    const [before, last] = pieces.slice(-2);
    if (!open || before === undefined || last === undefined) return;
    if (sizeOf(last) === 1 && HOLDS.test(before)) pieces.splice(-2, 2, `${before}${last}`);
    open = false;
  };
  for (const { text: word, kind } of wordsOf(text)) {
    if (kind === "mark" || kind === "space") settle();
    const last = pieces.at(-1);
    const begin = () => {
      pieces.push(word);
      open = kind === "before" || kind === "after" || sizeOf(word) === 1;
      closed = false;
    };
    const lean = (count = 1) => {
      pieces.push(`${pieces.splice(-count).join("")}${word}`);
      open = kind === "before";
      closed = kind === "after";
    };
    if (last === undefined || kind === "space") begin();
    else if (SPACE.test(last)) {
      const before = pieces.at(-2) ?? "";
      const counted = NUMBER.test(before) && HAN.test(word) && word.length <= 2;
      if (counted || (kind === "after" && /[\p{N}%％]$/u.test(before))) lean(2);
      else begin();
    } else if (kind === "mark" || OPENS.test(last)) lean();
    else if (kind === "count" && SIGN.test(last)) lean();
    else if (kind === "after" && HOLDS.test(last)) lean();
    else if (open && sizeOf(last) + sizeOf(word) <= LONGEST) lean();
    else if (kind === "single" && !closed && HOLDS.test(last) && sizeOf(last) <= LONGEST) lean();
    else begin();
  }
  settle();
  return pieces;
}

export const isSpace = (piece: string) => SPACE.test(piece);
