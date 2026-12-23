/**
 * Finding fonts by what people type: a part of a name, or the first letters of its pinyin, as
 * `syht` for 思源黑体.
 */

/** The first character of each letter in the order of pinyin; no pinyin begins with I, U or V. */
const FIRST_OF: readonly (readonly [string, string])[] = [
  ["a", "阿"],
  ["b", "八"],
  ["c", "嚓"],
  ["d", "哒"],
  ["e", "妸"],
  ["f", "发"],
  ["g", "旮"],
  ["h", "哈"],
  ["j", "击"],
  ["k", "喀"],
  ["l", "垃"],
  ["m", "妈"],
  ["n", "拿"],
  ["o", "哦"],
  ["p", "啪"],
  ["q", "期"],
  ["r", "然"],
  ["s", "撒"],
  ["t", "塌"],
  ["w", "挖"],
  ["x", "昔"],
  ["y", "压"],
  ["z", "匝"],
];

const byPinyin = new Intl.Collator("zh-CN-u-co-pinyin");
/** Read another way in the names of fonts than most of the time. */
const READ_OTHERWISE: Readonly<Record<string, string>> = { 行: "x", 重: "z", 长: "c" };

const isHan = (char: string) => /^\p{Script=Han}$/u.test(char);

/** The first letters of a name: of each Chinese character, and of each other word. */
export function initialsOf(name: string): string {
  let letters = "";
  let inWord = false;
  for (const char of name.toLowerCase()) {
    if (isHan(char)) {
      const letter = FIRST_OF.findLast(([, first]) => byPinyin.compare(first, char) <= 0)?.[0];
      letters += READ_OTHERWISE[char] ?? letter ?? "";
      inWord = false;
    } else if (/^[\p{L}\p{N}]$/u.test(char)) {
      if (!inWord) letters += char;
      inWord = true;
    } else inWord = false;
  }
  return letters;
}

const plain = (text: string) => text.toLowerCase().replaceAll(/[\s_-]/g, "");

/** Whether one of the names of a font is what people type, or some of it. */
export function matchesFont(names: readonly string[], typed: string): boolean {
  const wanted = plain(typed);
  if (wanted === "") return true;
  return names.some((name) => plain(name).includes(wanted) || initialsOf(name).includes(wanted));
}
