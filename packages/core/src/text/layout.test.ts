import type { Properties } from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import {
  layoutText,
  widestText,
  type Measure,
  type TextContent,
  type TextLayout,
  type TextLayoutOptions,
} from "./layout.ts";
import { layoutStyleOf } from "./style.ts";

/** A Chinese character is as wide as the size, everything else half of it; bold is a tenth wider. */
const measure: Measure = (text, { size, weight }) => {
  let units = 0;
  for (const char of text) units += /[⺀-鿿　-〿＀-￯“”‘’…—]/u.test(char) ? 1 : 0.5;
  return units * size * (weight > 700 ? 1.1 : 1);
};

const PLAIN: Properties = { "text.size": 10, "text.lineHeight": 1.5 };

function lay(
  content: string | TextContent,
  width?: number,
  properties: Properties = {},
  options: Partial<TextLayoutOptions> = {},
): TextLayout {
  const style = layoutStyleOf({
    ...PLAIN,
    ...properties,
    ...(width !== undefined && { "transform.width": width }),
  });
  const text = typeof content === "string" ? { text: content } : content;
  return layoutText(text, style, { measure, ...options });
}

const linesOf = (layout: TextLayout): readonly string[] =>
  layout.lines.map(({ from, to }) =>
    layout.glyphs
      .slice(from, to)
      .map(({ text }) => text)
      .join(""),
  );

describe("where lines break", () => {
  it.each<[string, string, number, readonly string[]]>([
    ["nothing to break", "你好", 100, ["你好"]],
    ["between any Chinese characters", "一二三四五", 20, ["一二", "三四", "五"]],
    ["where people broke them", "一\n二三\r\n四", 100, ["一", "二三", "四"]],
    ["with an empty line between", "一\n\n二", 100, ["一", "", "二"]],
    ["no comma at the start of a line", "一二，三", 20, ["一", "二，", "三"]],
    ["no two marks at the start either", "一二三”。四", 30, ["一二", "三”。", "四"]],
    ["no opening mark at the end", "一二《三》", 30, ["一二", "《三》"]],
    ["words whole", "ab cd ef", 30, ["ab cd ", "ef"]],
    ["a word that is too long by itself, where it ends", "abcdefgh", 20, ["abcd", "efgh"]],
    ["a long word after a short one", "a bcdefgh", 20, ["a ", "bcde", "fgh"]],
    ["after a hyphen", "ab-cd", 20, ["ab-", "cd"]],
    ["not in a range of numbers", "a 10-20", 25, ["a ", "10-20"]],
    ["a number with its unit", "一二50%", 30, ["一二", "50%"]],
    ["a character as people see it", "👨‍👩‍👧é", 5, ["👨‍👩‍👧", "é"]],
    ["a sign of money with its number", "一￥100", 25, ["一", "￥100"]],
    ["before a sign of money", "售价￥100", 40, ["售价", "￥100"]],
    ["a number apart from a Chinese unit", "100万人", 20, ["100", "万人"]],
    ["an indent with what it goes before", "　　一二三", 40, ["　　一二", "三"]],
    ["after an indent that leaves no room", "　　一二三四", 20, ["　　", "一二", "三四"]],
    ["a whole word after such an indent", "    ab", 20, ["    ", "ab"]],
    ["a word too long after an indent", "  abcdefgh", 20, ["  ", "abcd", "efgh"]],
    ["at least one character on each", "一二", 1, ["一", "二"]],
  ])("%s", (_, text, width, lines) => {
    expect(linesOf(lay(text, width))).toEqual(lines);
  });

  it("is up to the width the box may have when it has none of its own", () => {
    const layout = lay("一二三四", undefined, {}, { maxWidth: 30 });
    expect(linesOf(layout)).toEqual(["一二三", "四"]);
    // The box is as wide as the lines, not as wide as it may be.
    expect(layout.width).toBe(30);
    expect(lay("一", undefined, {}, { maxWidth: 30 }).width).toBe(10);
    expect(linesOf(lay("一二三四"))).toEqual(["一二三四"]);
  });

  it("counts the room of a background", () => {
    const back = { "text.background.color": "#000000", "text.background.padding": 5 };
    const layout = lay("一二三", 30, back);
    expect(linesOf(layout)).toEqual(["一二", "三"]);
    expect(layout).toMatchObject({ width: 30, height: 40, padding: 5 });
    expect(layout.lines[0]).toMatchObject({ x: 5, y: 5, width: 20, height: 15 });
  });

  it("is 0.9 of the picture at most, or what its safe area leaves", () => {
    expect(widestText(1920)).toBe(1728);
    expect(widestText(1000, { left: 0.1, right: 0.2 })).toBeCloseTo(700);
  });
});

describe("where characters are", () => {
  it("is one after another on lines that are aligned", () => {
    const at = (align: string) => lay("一二\n三", 40, { "text.align": align });
    expect(at("left").glyphs.map(({ x }) => x)).toEqual([0, 10, 0]);
    expect(at("center").glyphs.map(({ x }) => x)).toEqual([10, 20, 15]);
    expect(at("right").glyphs.map(({ x }) => x)).toEqual([20, 30, 30]);
    const [first, second] = at("left").lines;
    expect(first).toMatchObject({ y: 0, height: 15 });
    expect(second).toMatchObject({ y: 15, height: 15 });
    expect(first?.baseline).toBeCloseTo(2.5 + 8.8);
  });

  it("puts spacing between characters, and none after the last", () => {
    const layout = lay("一二三", undefined, { "text.spacing": 0.2 });
    expect(layout.glyphs.map(({ x }) => x)).toEqual([0, 12, 24]);
    expect(layout.width).toBe(34);
    expect(linesOf(lay("一二三", 34, { "text.spacing": 0.2 }))).toEqual(["一二三"]);
    expect(linesOf(lay("一二三", 33, { "text.spacing": 0.2 }))).toEqual(["一二", "三"]);
  });

  it("goes by how wide pieces are as a whole, as fonts pull letters together", () => {
    const kerned: Measure = (text, { size }) =>
      (text.length - (text.includes("AV") ? 0.25 : 0)) * size;
    const layout = lay("xAVx", undefined, {}, { measure: kerned });
    expect(layout.glyphs.map(({ x }) => x)).toEqual([0, 10, 20, 27.5]);
    expect(layout.width).toBe(37.5);
  });

  it("does not depend on the last digits of widths", () => {
    const off: Measure = (text, font) => measure(text, font) * (1 + 1e-6);
    expect(lay("一二三，四五ab", 30, {}, { measure: off })).toEqual(lay("一二三，四五ab", 30));
  });

  it("leaves spaces at the end of a line out of its width", () => {
    const layout = lay("ab  ", undefined);
    expect(layout.width).toBe(10);
    expect(layout.glyphs.map(({ x, space }) => [x, space])).toEqual([
      [0, false],
      [5, false],
      [10, true],
      [15, true],
    ]);
  });

  it.each([
    ["nothing", "", [""]],
    ["only spaces", "   ", ["   "]],
  ])("has a line to type on with %s", (_, text, lines) => {
    const layout = lay(text, 10);
    expect(linesOf(layout)).toEqual(lines);
    expect(layout.lines).toHaveLength(1);
    expect(layout.lines[0]).toMatchObject({ width: 0, height: 15, x: 5 });
    expect(layout.height).toBe(15);
  });

  it("turns around what is read from right to left", () => {
    const layout = lay("ab שלום עולם c");
    const letters = layout.glyphs.filter(({ rtl }) => rtl);
    // The first letter is the right one of all, and what is around them stays.
    expect(letters.map(({ x }) => x)).toEqual([55, 50, 45, 40, 30, 25, 20, 15]);
    expect(layout.glyphs.at(-1)?.x).toBe(65);
  });

  it("keeps the letters of scripts that join up together", () => {
    const { glyphs } = lay("abسلام ab");
    expect(glyphs.map(({ text }) => text)).toEqual(["a", "b", "سلام", " ", "a", "b"]);
  });

  it("counts words and lines through everything", () => {
    const { glyphs } = lay("ab c\n一二", undefined);
    expect(glyphs.map(({ word }) => word)).toEqual([0, 0, 0, 1, 2, 3]);
    expect(glyphs.map(({ line }) => line)).toEqual([0, 0, 0, 0, 1, 1]);
  });
});

describe("words that stand out", () => {
  it("are found wherever they are, in both texts, and are larger", () => {
    const layout = lay(
      { text: "无能的无能", second: "no 无能", emphasis: ["无能", ""] },
      undefined,
      { "text.emphasis.scale": 2 },
    );
    expect(layout.glyphs.filter(({ emphasis }) => emphasis).map(({ text }) => text)).toEqual([
      "无",
      "能",
      "无",
      "能",
      "无",
      "能",
    ]);
    expect(layout.glyphs.slice(0, 5).map(({ x }) => x)).toEqual([0, 20, 40, 50, 70]);
    expect(layout.lines[0]?.height).toBe(30);
  });

  it("make lines break sooner when they are larger", () => {
    const text = { text: "一二三", emphasis: ["一"] };
    expect(linesOf(lay(text, 30))).toEqual(["一二三"]);
    expect(linesOf(lay(text, 30, { "text.emphasis.scale": 2 }))).toEqual(["一二", "三"]);
  });
});

describe("a second text", () => {
  it("goes below, smaller and with a gap", () => {
    const layout = lay({ text: "一二", second: "ab\ncd" }, undefined, { "text.second.gap": 4 });
    expect(linesOf(layout)).toEqual(["一二", "ab", "cd"]);
    expect(layout.lines.map(({ second }) => second)).toEqual([false, true, true]);
    expect(layout.lines.map(({ y }) => y)).toEqual([0, 19, 28]);
    expect(layout.height).toBe(37);
    expect(layout.glyphs.at(-1)).toMatchObject({ second: true, font: { size: 6 } });
    expect(layout.glyphs[2]).toMatchObject({ start: 0, end: 1 });
  });

  it("has its own font and size", () => {
    const layout = lay({ text: "一", second: "a" }, undefined, {
      "text.font": "得意黑",
      "text.second.size": 20,
    });
    expect(layout.glyphs[1]?.font).toMatchObject({ family: "得意黑", size: 20 });
    const own = lay({ text: "一", second: "a" }, undefined, { "text.second.font": "b" });
    expect(own.glyphs[1]?.font.family).toBe("b");
  });

  it("is not there when it says nothing", () => {
    expect(lay({ text: "一", second: "" }).lines).toHaveLength(1);
  });
});

describe("words with moments", () => {
  const spoken = (text: string, words: readonly string[]) =>
    lay({ text, words: words.map((word) => ({ text: word, time: "0" })) }).glyphs.map(
      (glyph) => glyph.spoken,
    );

  it("are matched one after another", () => {
    expect(spoken("一一二", ["一", "一", "二"])).toEqual([0, 1, 2]);
    expect(spoken("ab cd", ["ab ", "cd"])).toEqual([0, 0, undefined, 1, 1]);
  });

  it("leave out what the text does not have any more", () => {
    expect(spoken("一二三", ["一", "没了", "三"])).toEqual([0, undefined, 2]);
  });
});

describe("a look that changes over time", () => {
  it("keeps its lines and its box when the characters get wider", () => {
    const text = "一二三，四五六七";
    const thin = lay(text, 40, { "text.weight": 400 });
    const bold = lay(text, 40, { "text.weight": 900 }, { keep: thin });
    expect(linesOf(bold)).toEqual(linesOf(thin));
    expect(bold).toMatchObject({ width: thin.width, height: thin.height });
    expect(bold.lines[0]?.width).toBeGreaterThan(thin.lines[0]?.width as number);
    // By itself it would break other lines.
    expect(linesOf(lay(text, 40, { "text.weight": 900 }))).not.toEqual(linesOf(thin));
  });

  it("goes by the first key, whatever the moment", () => {
    const keys = (values: readonly number[]) => ({
      keys: values.map((value, index) => ({ time: String(index), value })),
    });
    expect(layoutStyleOf({ "text.weight": keys([400, 900]) }).weight).toBe(400);
  });
});
