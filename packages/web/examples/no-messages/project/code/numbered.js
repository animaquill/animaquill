// 标题里的数字：一句话的最后一个数字用马克笔写，和别的字不一样大。开头的标题、一直挂着的标题都用它。
import { measure } from "./draw.js";
import { FONT } from "./look.js";

/** 一个数字，连着的 +、% 和小数点也算：0、99+、3.5% */
const NUMBER = /\+?\d+(?:[.,]\d+)*[+%]*/g;

/** words 里有没有数字 */
export const hasNumber = (words) => words.search(NUMBER) >= 0;

/**
 * 把一行字排开：最后一个数字用马克笔写成 numberSize 这么大，别的字用中文字体写成 size 这么大。
 * 返回 { wide, parts }：wide 是整行多宽；每一段的 x 是它的正中，离整行的正中多远，isNumber 说它是不是那个数字。
 */
export function layNumbered(ctx, words, size, numberSize) {
  const found = [...words.matchAll(NUMBER)].at(-1);
  const from = found ? found.index : words.length,
    to = found ? from + found[0].length : words.length;
  const parts = [
    { words: words.slice(0, from), size, font: FONT.cn, isNumber: false },
    { words: words.slice(from, to), size: numberSize, font: FONT.marker, isNumber: true },
    { words: words.slice(to), size, font: FONT.cn, isNumber: false },
  ]
    .filter((part) => part.words)
    .map((part) => ({ ...part, wide: measure(ctx, part.words, part.size, part.font) }));
  const wide = parts.reduce((sum, part) => sum + part.wide, 0);
  let left = -wide / 2;
  for (const part of parts) {
    part.x = left + part.wide / 2;
    left += part.wide;
  }
  return { wide, parts };
}
