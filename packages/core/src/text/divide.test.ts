import { fromSeconds } from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import { divideText, joinTexts, type Said } from "./divide.ts";

const cut = (source: Partial<Said>, share: number, place?: number) =>
  divideText({ kind: "text", ...source } as Said, {
    at: fromSeconds(share),
    share,
    ...(place !== undefined && { place }),
  });
const texts = (text: string, share: number) => cut({ text }, share).map((half) => half.text);

type Word = NonNullable<Said["words"]>[number];
const pause = (time: string): Word => ({ text: "", time });

/** All that is there but spaces, to see that nothing got lost and nothing is there twice. */
const bare = (text: unknown) => String(text).replaceAll(/\s+/g, "");

describe("cutting what a caption says", () => {
  it("goes to the mark next to the share of time, and to a character without one", () => {
    expect(texts("今天我们来聊聊黑洞，它到底是什么", 0.55)).toEqual([
      "今天我们来聊聊黑洞，",
      "它到底是什么",
    ]);
    expect(texts("今天我们来聊聊黑洞", 0.45)).toEqual(["今天我们", "来聊聊黑洞"]);
  });

  it("never takes a word or a number apart", () => {
    expect(texts("Atoms are extraordinarily small", 0.5)).toEqual([
      "Atoms are",
      "extraordinarily small",
    ]);
    expect(texts("距离是 384400 公里", 0.5)).toEqual(["距离是", "384400 公里"]);
  });

  it("keeps the two lines apart, and marks at the end of the first half", () => {
    expect(texts("第一行\n第二行", 0.5)).toEqual(["第一行", "第二行"]);
    expect(texts("他说：“走吧。”然后走了", 0.6)).toEqual(["他说：“走吧。”", "然后走了"]);
  });

  it("keeps words together that stand out", () => {
    const [left, right] = cut(
      { text: "这就是我们说的事件视界的边缘", emphasis: ["事件视界"] },
      0.6,
    );
    expect([left.text, right.text]).toEqual(["这就是我们说的", "事件视界的边缘"]);
    expect(left.emphasis).toBeUndefined();
    expect(right.emphasis).toEqual(["事件视界"]);
  });

  it("goes by the moments of words where there are some", () => {
    const words = [
      { text: "大家好", time: "0" },
      { text: "我是小明", time: "0.2" },
      { text: "很高兴", time: "0.9" },
    ];
    const [left, right] = cut({ text: "大家好我是小明很高兴", words }, 0.5);
    expect([left.text, right.text]).toEqual(["大家好我是小明", "很高兴"]);
    expect([left.words, right.words]).toEqual([words.slice(0, 2), words.slice(2)]);
  });

  it("goes to the same place with pauses among the words, which stay with what they end", () => {
    const text = "大家好我是小明很高兴";
    const spoken = [
      { text: "大家好", time: "0" },
      { text: "我是小明", time: "0.3" },
      { text: "很高兴", time: "0.9" },
    ];
    const [first, second, third] = spoken as [Word, Word, Word];
    const [early, late] = [pause("0.2"), pause("0.6")];
    const words = [first, early, second, late, third, pause("0.95")];
    for (let share = 0.05; share < 1; share += 0.1) {
      const [plain, paused] = [cut({ text, words: spoken }, share), cut({ text, words }, share)];
      expect(paused.map((half) => half.text)).toEqual(plain.map((half) => half.text));
      const spokenOf = (halves: readonly Said[]) =>
        halves.map((half) => half.words?.filter((word) => word.text !== ""));
      expect(spokenOf(paused)).toEqual(spokenOf(plain));
      expect(paused.flatMap((half) => half.words)).toEqual(words);
    }
    // Cut in the pause: before it is all that was said, with its end.
    expect(cut({ text, words }, 0.7)[0].words).toEqual([first, early, second, late]);
    expect(cut({ text, words }, 0.6)[0].words).toEqual([first, early, second]);
    // All was said before the cut, but the second half needs a word: that one was over by then.
    const over = cut({ text, words }, 0.99).map((half) => half.words);
    expect(over).toEqual([words.slice(0, 4), words.slice(4)]);
  });

  it("leaves no words in a half that would only have a pause", () => {
    const words = [{ text: "黑洞", time: "0" }, pause("0.8")];
    const [left, right] = cut({ text: "黑洞吞噬一切", words }, 0.4, 2);
    expect(left.words).toEqual(words.slice(0, 1));
    expect("words" in right).toBe(false);
  });

  it("ends a word that the cut goes through where it ended", () => {
    const words = [{ text: "黑洞吞噬", time: "0" }, pause("0.3"), { text: "一切", time: "0.8" }];
    const [left, right] = cut({ text: "黑洞吞噬一切", words }, 0.5, 2);
    expect(left.words).toEqual([{ text: "黑洞", time: "0" }, pause("0.3")]);
    // Nothing is said at the cut, and so nothing right after it.
    expect(right.words).toEqual([
      { text: "吞噬", time: "0.5" },
      pause("0.5"),
      { text: "一切", time: "0.8" },
    ]);
  });

  it("ends the first half's last word where one that went to the second half was said", () => {
    const [we, walk] = [
      { text: "我们", time: "0" },
      { text: "走", time: "0.4" },
    ];
    const [left, right] = cut({ text: "我们走", words: [we, walk] }, 0.8);
    expect(left.words).toEqual([we, pause("0.4")]);
    expect(right.words).toEqual([walk]);
  });

  it("gives both halves a part of a word that a picked place goes through", () => {
    const words = [
      { text: "黑洞吞噬", time: "0" },
      { text: "一切", time: "0.8" },
    ];
    const [left, right] = cut({ text: "黑洞吞噬一切", words }, 0.4, 2);
    expect([left.text, right.text]).toEqual(["黑洞", "吞噬一切"]);
    expect(left.words).toEqual([{ text: "黑洞", time: "0" }]);
    expect(right.words).toEqual([
      { text: "吞噬", time: "0.4" },
      { text: "一切", time: "0.8" },
    ]);
  });

  it("cuts the second language too, and what is all one word stays whole", () => {
    const [left, right] = cut({ text: "你好，世界", second: "Hello, wide world" }, 0.5);
    expect([left.second, right.second]).toEqual(["Hello,", "wide world"]);
    expect(texts("Atoms", 0.5)).toEqual(["Atoms", "Atoms"]);
    const linked = { text: { string: "hello" } };
    expect(cut(linked, 0.5).map((half) => half.text)).toEqual([linked.text, linked.text]);
  });

  it("loses no character and has none twice, wherever it cuts", () => {
    const samples = [
      "今天我们来聊聊黑洞，它到底是什么？",
      "Atoms are very small — mostly empty space, really.",
      "iPhone 17 的 A19 芯片（3nm）很快！",
      "第一行，\n第二行 with English",
      "他说：“你好。”\r\n她说：“再见。”",
      "ภาษาไทยไม่มีช่องว่าง",
      "👨‍👩‍👧 一家人 e\u{301}lan 去旅行",
      "日本語のテキストです。ゲーム",
    ];
    for (const text of samples) {
      for (let share = 0.02; share < 1; share += 0.04) {
        const [left, right] = cut({ text }, share);
        expect(bare(left.text) + bare(right.text), `${text} ${share}`).toBe(bare(text));
        expect(bare(left.text)).not.toBe("");
        expect(bare(right.text)).not.toBe("");
      }
    }
  });
});

describe("putting two texts together", () => {
  it("puts a space between words and none between Chinese characters", () => {
    expect(joinTexts("你好", "世界")).toBe("你好世界");
    expect(joinTexts("Hello", "world")).toBe("Hello world");
    expect(joinTexts("你好", "world")).toBe("你好world");
    expect(joinTexts("Hello ", "world")).toBe("Hello world");
    expect(joinTexts("", "world")).toBe("world");
  });

  it("gives back what was cut", () => {
    for (const text of ["今天我们来聊聊黑洞，它到底是什么", "Atoms are very small"]) {
      const [left, right] = cut({ text }, 0.4);
      expect(joinTexts(left.text as string, right.text as string)).toBe(text);
    }
  });
});
