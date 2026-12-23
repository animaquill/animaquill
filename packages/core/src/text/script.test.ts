import { ZERO, formatTime, parseTime, rational } from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import {
  captionsOf,
  isBilingualScript,
  readingTime,
  shortSeconds,
  splitScript,
  spreadOver,
  textWidth,
} from "./script.ts";

const FRAME = rational(1n, 30n);

describe("cutting a script into captions", () => {
  it("ends one at every sentence and new line, and at a comma where it gets too long", () => {
    expect(splitScript("你好。今天讲黑洞！\n它很重，也很小，光都逃不出来。", 10)).toEqual([
      "你好。",
      "今天讲黑洞！",
      "它很重，也很小，",
      "光都逃不出来。",
    ]);
    expect(splitScript("他说：“走吧。”她点头。", 18)).toEqual(["他说：“走吧。”", "她点头。"]);
  });

  it("takes no number or short form for the end of a sentence", () => {
    expect(splitScript("It is 3.14 or so. Yes.", 40)).toEqual(["It is 3.14 or so.", "Yes."]);
  });

  it("cuts what has no marks between words, and leaves a long word whole", () => {
    const parts = splitScript("这是一句完全没有标点符号而且非常非常长的话", 8);
    expect(parts.join("")).toBe("这是一句完全没有标点符号而且非常非常长的话");
    for (const part of parts) expect(textWidth(part)).toBeLessThanOrEqual(8);
    expect(splitScript("a pneumonoultramicroscopic word", 6)).toContain("pneumonoultramicroscopic");
  });

  it("loses nothing but spaces", () => {
    const script = "第一段，讲 iPhone 17。\r\n\r\nSecond part, with 3.5 mm; and more… 好吗？\n  完";
    const bare = (text: string) => text.replaceAll(/\s+/g, "");
    for (const most of [4, 7, 14, 30]) {
      expect(bare(splitScript(script, most).join(""))).toBe(bare(script));
    }
  });
});

describe("a script in two languages", () => {
  it("has them line by line, whichever is first, also with empty lines between", () => {
    expect(isBilingualScript("你好\nHello\n\n再见\nBye\n")).toBe(true);
    expect(isBilingualScript("Hello\r\n你好")).toBe(true);
    expect(captionsOf("你好\nHello\n\n再见\nBye\n", 4)).toEqual([
      { text: "你好", second: "Hello" },
      { text: "再见", second: "Bye" },
    ]);
  });

  it("is none with one language, or where they do not take turns", () => {
    for (const script of [
      "",
      "你好",
      "你好\n再见",
      "Hello\nBye",
      "你好\nHello\n再见",
      "你好\nHello\nBye\n再见",
      "你好\n2026",
    ])
      expect(isBilingualScript(script)).toBe(false);
    expect(captionsOf("你好。\n再见。", 10)).toEqual([{ text: "你好。" }, { text: "再见。" }]);
  });
});

describe("laying captions over a stretch of time", () => {
  it("gives each time by how much it says, from the start to the end, on frames", () => {
    const span = { from: parseTime("10"), to: parseTime("16") };
    const spans = spreadOver(["一二三", "一二三四五六", "一"], span, FRAME);
    expect(spans[0]?.from).toEqual(span.from);
    expect(spans.at(-1)?.to).toEqual(span.to);
    spans.slice(1).forEach(({ from }, index) => {
      expect(from).toEqual(spans[index]?.to);
      expect((from.n * 30n) % from.d).toBe(0n);
    });
    const [first = 0, second = 0, third = 0] = spans.map(
      ({ from, to }) => Number(to.n) / Number(to.d) - Number(from.n) / Number(from.d),
    );
    expect(second).toBeGreaterThan(first);
    expect(first).toBeGreaterThan(third);
  });

  it("leaves none without time where there are more captions than frames", () => {
    const captions = Array.from({ length: 10 }, () => "字");
    const spans = spreadOver(captions, { from: ZERO, to: parseTime("0.1") }, FRAME);
    for (const { from, to } of spans) expect(to.n * from.d).toBeGreaterThan(from.n * to.d);
  });
});

it("says how long reading takes, no less than a second and no more than seven", () => {
  expect(formatTime(readingTime("好"))).toBe("1");
  expect(formatTime(readingTime("一二三四五六七八九十一"))).toBe("2.4");
  expect(formatTime(readingTime("字".repeat(200)))).toBe("7");
  expect(formatTime(readingTime("好", "字".repeat(200)))).toBe("7");
});

it("says a length in at most three places", () => {
  expect(shortSeconds(parseTime("1/3"))).toBe("0.334");
  expect(shortSeconds(parseTime("0.2"))).toBe("0.2");
});
