/** Chinese, Japanese and Korean, their punctuation, and emoji. */
const WIDE =
  /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60]|\p{Extended_Pictographic}/u;

/** What numbers and times are written with besides digits, as the font for them has it. */
const OTHER: Readonly<Record<string, number>> = {
  "-": 0.7,
  ".": 0.5,
  ",": 0.4,
  ":": 0.5,
  "/": 0.9,
  "%": 1.4,
  "×": 1.3,
  "#": 1.4,
};

const columnsOfOne = (character: string): number =>
  WIDE.test(character) ? 2 : (OTHER[character] ?? 1);

/** About how wide a text is, in digits: a Chinese character takes two of them. */
export const columnsOf = (text: string): number =>
  [...text].reduce((sum, character) => sum + columnsOfOne(character), 0);

/** What stays of a name that gives way to a value: two Chinese characters, or four others. */
const SOME = 4;

/** Whether a name is so short that nothing would be left of it, cut. */
export const isShort = (name: string): boolean => columnsOf(name) <= SOME;

/**
 * How wide a name has to be for people to tell what it is about. What is said of a thing in a scene
 * has the name of the thing in it (`of`), and only that gives way: see `FieldLabel`.
 */
export const leastOf = (name: string, of?: string): number => {
  if (of === undefined || !name.includes(of)) return Math.min(columnsOf(name), SOME);
  return columnsOf(name) - columnsOf(of) + leastOf(of);
};
