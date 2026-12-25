import { describe, expect, it } from "vitest";
import { randomFrom } from "../fuzz-support.ts";
import { spokenRanges } from "./layout.ts";
import { wordsAfter, wordsLikeOthers, wordsSpread } from "./moments.ts";

const words = (...pairs: readonly (readonly [text: string, time: number])[]) =>
  pairs.map(([text, time]) => ({ text, time: String(time) }));

/** As `word@time`, one after another. */
const said = (list: readonly { readonly text: string; readonly time: string }[]) =>
  list.map(({ text, time }) => `${text}@${time}`).join(" ");

describe("the words of a new caption", () => {
  it("are spread over its time by how long they are", () => {
    expect(said(wordsSpread("你好，世界", 0, 2))).toBe("你@0 好，@0.4 世@1.2 界@1.6");
    expect(said(wordsSpread("I am late", 1, 4))).toBe("I@1 am@1.429 late@2.286");
    expect(said(wordsSpread("上\n下", 0, 1))).toBe("上@0 下@0.5");
    expect(wordsSpread(" ", 0, 2)).toEqual([]);
  });

  it("are there where all others on the track have some", () => {
    const timed = { source: { words: words(["一", 0]) } };
    expect(wordsLikeOthers([timed, timed])("你好", 2)).toEqual(words(["你", 0], ["好", 1]));
    expect(wordsLikeOthers([timed])(" ", 2)).toBeUndefined();
    expect(wordsLikeOthers([timed, { source: {} }])("你好", 2)).toBeUndefined();
    expect(wordsLikeOthers([timed, { source: { words: [] } }])("你好", 2)).toBeUndefined();
    expect(wordsLikeOthers([])("你好", 2)).toBeUndefined();
  });
});

describe("the words of a caption that changed", () => {
  const before = "今天的风，吹过来了";
  const own = words(["今天的", 0], ["风，", 0.6], ["吹过", 1], ["来了", 1.4]);
  const after = (text: string, until = 3) => said(wordsAfter(before, own, text, until));

  it("have the time of what they came for", () => {
    expect(after("今天的雨，吹过来了")).toBe("今天的@0 雨，@0.6 吹过@1 来了@1.4");
    expect(after("今天的风，吹进来了")).toBe("今天的@0 风，@0.6 吹@1 进@1.2 来了@1.4");
    expect(after("今天的风，吹过去了")).toBe("今天的@0 风，@0.6 吹过@1 去@1.4 了@1.6");
    expect(after("昨晚风，吹过来了")).toBe("昨@0 晚@0.3 风，@0.6 吹过@1 来了@1.4");
  });

  it("go into the time of the word before them, and the first ones into that of the next", () => {
    expect(after("今天的大风，吹过来了")).toBe("今天的@0 大@0.45 风，@0.6 吹过@1 来了@1.4");
    expect(after("看今天的风，吹过来了")).toBe("看@0 今天的@0.15 风，@0.6 吹过@1 来了@1.4");
    expect(after("今天的风，吹过来了啊")).toBe("今天的@0 风，@0.6 吹过@1 来了@1.4 啊@1.8");
  });

  it("never come after the end of the caption", () => {
    expect(after("今天的风，吹过来了啊啊啊啊", 1.7)).toBe(
      "今天的@0 风，@0.6 吹过@1 来了@1.4 啊@1.5 啊@1.55 啊@1.6 啊@1.65",
    );
  });

  it("take the marks and letters along that join them", () => {
    expect(after("“今天的风，吹过来了！”")).toBe("“今天的@0 风，@0.6 吹过@1 来了！”@1.4");
    const english = words(["The", 0], ["cat", 0.3], ["sat", 0.6]);
    expect(said(wordsAfter("The cat sat", english, "The cats sat", 1))).toBe(
      "The@0 cats@0.3 sat@0.6",
    );
  });

  it("are told by their letters, not by marks and capitals", () => {
    expect(after("今天的风。吹过来了")).toBe("今天的@0 风。@0.6 吹过@1 来了@1.4");
    const english = words(["Wait,", 0], ["don't", 0.4], ["go", 1]);
    expect(said(wordsAfter("Wait, don't go", english, "wait — dont go!", 2))).toBe(
      "wait —@0 dont@0.4 go!@1",
    );
  });

  it("are whole words, not letters in others", () => {
    const english = words(
      ...([
        ["The", 0.197],
        ["number", 0.719],
        ["on", 1.24],
        ["the", 1.501],
        ["screen", 1.762],
        ["is", 2.023],
        ["still", 2.284],
        ["a", 2.545],
        ["zero", 2.806],
      ] as const),
    );
    const list = wordsAfter(
      "The number on the\nscreen is still a zero",
      english,
      "The screen still shows a big fat zero tonight my friend",
      4,
    );
    const at = new Map(list.map(({ text, time }) => [text, time]));
    expect(list.map(({ text }) => text).join(" ")).toBe(
      "The screen still shows a big fat zero tonight my friend",
    );
    expect(["The", "screen", "still", "a", "zero"].map((word) => at.get(word))).toEqual([
      "0.197",
      "1.762",
      "2.284",
      "2.545",
      "2.806",
    ]);
    const parts = words(["beau", 0], ["ti", 0.3], ["ful", 0.6], ["day", 1]);
    expect(said(wordsAfter("beautiful day", parts, "beautiful night", 2))).toBe(
      "beau@0 ti@0.3 ful@0.6 night@1",
    );
  });

  it("are all spread again where little of the text is left", () => {
    expect(after("我不想再等下去了")).toBe(
      "我@0 不@0.225 想@0.45 再@0.675 等@0.9 下@1.125 去@1.35 了@1.575",
    );
    // Said in one word, nothing tells how fast.
    expect(said(wordsAfter("嗯", words(["嗯", 0.5]), "知道啦", 2))).toBe("知@0.5 道@1 啦@1.5");
  });

  it("stay where they are however much comes after them", () => {
    const short = words(["大", 0], ["家", 0.3], ["好", 0.6]);
    const list = wordsAfter("大家好", short, "大家好，欢迎来到我的频道今天聊聊剪辑", 8);
    expect(said(list.slice(0, 5))).toBe("大@0 家@0.3 好，@0.6 欢@0.9 迎@1.2");
    expect(list).toHaveLength(17);
    // By what is left of the old words: a third of them is enough.
    expect(after("今天的好多好多别的话要说")).toMatch(/^今天的@0 好@0\.6 /u);
  });

  it("stay where they are however much is taken out around them", () => {
    const long = "嗯那个就是说啊然后呢我们开始";
    const list = wordsSpread(long, 0, 7);
    expect(wordsAfter(long, list, "我们开始", 7)).toEqual(list.slice(-4));
    expect(said(wordsAfter(long, list, "我们开始吧", 7))).toBe("我@5 们@5.5 开@6 始@6.5 吧@6.75");
    expect(said(wordsAfter(long, list, "嗯", 7))).toBe("嗯@0");
    // Also those of a caption with others that have no moment.
    expect(wordsAfter(`${long}这个功能怎么用`, list, "我们开始这个功能怎么用", 12)).toEqual(
      list.slice(-4),
    );
  });

  it("stay where they are where what came or went in front of them starts like they do", () => {
    const list = wordsSpread("我觉得我们开始吧", 0, 8);
    expect(wordsAfter("我觉得我们开始吧", list, "我们开始吧", 8)).toEqual(list.slice(3));
    const rest = wordsSpread("我们开始吧", 0, 5);
    const more = wordsAfter("我们开始吧", rest, "我觉得我们开始吧", 5);
    expect(more.slice(-4)).toEqual(rest.slice(-4));
    // One that came after its like is the new one of the two.
    expect(said(wordsAfter("好", wordsSpread("好", 0, 1), "好好", 1))).toBe("好@0 好@0.5");
  });

  it("are all spread over what is left of the caption where that was trimmed", () => {
    const list = wordsSpread("一二三四五六", 0, 6);
    const other = (from: number, until: number) =>
      said(wordsAfter("一二三四五六", list, "换了说法", until, from));
    expect(other(0, 2)).toBe("换@0 了@0.5 说@1 法@1.5");
    expect(other(4, 6)).toBe("换@4 了@4.5 说@5 法@5.5");
    expect(other(2, 4)).toBe("换@2 了@2.5 说@3 法@3.5");
    // Nothing of what was said is in it any more.
    expect(other(8, 10)).toBe("换@8 了@8.5 说@9 法@9.5");
  });

  it("never go back in time where words came at the start and after the first one", () => {
    const text = "那么各位观众朋友们大家好呀的我们开始";
    const list = wordsAfter("好的我们开始", wordsSpread("好的我们开始", 0, 3), text, 3);
    const times = list.map(({ time }) => Number(time));
    expect(times).toEqual(times.toSorted((a, b) => a - b));
    expect(said(list.slice(-7))).toBe("好@0.458 呀@0.479 的@0.5 我@1 们@1.5 开@2 始@2.5");
  });

  it("stay as they are where only spaces and new lines changed", () => {
    for (const text of ["今天的风，\n吹过来了", " 今天的风，吹过来了\n", "今天的 风，吹过 来了"])
      expect(wordsAfter(before, own, text, 3)).toBe(own);
    // One that a new line went into has it, to be found in the text.
    expect(after("今天\n的风，吹过来了")).toBe("今天\n的@0 风，@0.6 吹过@1 来了@1.4");
    expect(said(wordsAfter("today", words(["today", 1]), "to day", 2))).toBe("to@1 day@1.4");
  });

  it("stay as they are with the text, and go with the last of it", () => {
    expect(wordsAfter(before, own, before, 3)).toBe(own);
    expect(wordsAfter(before, own, "", 3)).toEqual([]);
    expect(wordsAfter(before, [], "别的", 3)).toEqual([]);
  });

  it("leave marks alone that had no moment, where nothing around them changed", () => {
    const bare = words(["你好", 0], ["世界", 1], ["再见", 2]);
    expect(said(wordsAfter("你好，世界。再见", bare, "你好，世界。再会", 3))).toBe(
      "你好@0 世界。@1 再@2 会@2.5",
    );
  });

  it("cover all that is there, one after another, whatever was typed", () => {
    const texts = [
      before,
      "",
      "风",
      "今天",
      "来了今天的风",
      "吹，，过",
      "a b 今天的 c 来了",
      "今天的\n风，吹过来了",
    ];
    for (const text of texts) {
      const list = wordsAfter(before, own, text, 2);
      const ranges = spokenRanges({ text, words: list });
      expect(ranges).toHaveLength(list.length);
      const times = list.map(({ time }) => Number(time));
      expect(times).toEqual(times.toSorted((a, b) => a - b));
      const covered = ranges.map(({ start, end }) => text.slice(start, end)).join("");
      expect(covered.replaceAll(/\s/g, "")).toBe(text.replaceAll(/\s/g, ""));
    }
  });
});

describe("the words of a caption that has moments only for some", () => {
  const merged = "好的然后我们接下来看看这个功能怎么用";
  const own = words(["好", 0], ["的", 0.5]);
  const after = (text: string) => said(wordsAfter(merged, own, text, 6));

  it("stay as they are where the others change, which get none", () => {
    for (const text of [
      `${merged}\n`,
      ` ${merged}`,
      `${merged}。`,
      `${merged}呢`,
      merged.replace("这个", "那个"),
      merged.replace("接下来", "接下來"),
      merged.replace("我们", "我们大家"),
      "好的",
      "好的完全是另外一句话",
    ])
      expect(wordsAfter(merged, own, text, 6)).toEqual(own);
  });

  it("change by themselves, in their own time", () => {
    const rest = merged.slice(2);
    expect(after(`好呀${rest}`)).toBe("好@0 呀@0.5");
    expect(after(`好的呀${rest}`)).toBe("好@0 的@0.5 呀@0.75");
    expect(after(`行吧${rest}`)).toBe("行@0 吧@0.5");
    expect(after(`真好的${rest}`)).toBe("真@0 好@0.25 的@0.5");
    expect(after(rest)).toBe("");
  });

  it("do the same with those before them and between them", () => {
    const later = words(["好", 5], ["的", 5.5]);
    const text = "然后我们看看好的";
    expect(wordsAfter(text, later, "然后你们看看好的", 6)).toEqual(later);
    expect(wordsAfter(text, later, "那然后我们看看呀好的", 6)).toEqual(later);
    expect(said(wordsAfter(text, later, "然后我们看看好吧", 6))).toBe("好@5 吧@5.5");
    const around = words(["一", 0], ["二", 0.5], ["五", 3], ["六", 3.5]);
    expect(wordsAfter("一二三四五六", around, "一二三十四五六", 4)).toEqual(around);
    expect(said(wordsAfter("一二三四五六", around, "一二啊三四五六", 4))).toBe(
      "一@0 二@0.5 啊@0.75 五@3 六@3.5",
    );
    // What came in place of both kinds goes to each by how long they are.
    expect(said(wordsAfter("一二三四五六", around, "一甲乙四五六", 4))).toBe(
      "一@0 甲@0.5 五@3 六@3.5",
    );
  });

  it("are all spread over the caption where it says something else", () => {
    expect(after("换成新话")).toBe("换@0 成@1.5 新@3 话@4.5");
    const later = words(["好", 5], ["的", 5.5]);
    expect(said(wordsAfter("然后我们看看好的", later, "换成新话", 6))).toBe(
      "换@0 成@1.5 新@3 话@4.5",
    );
  });
});

describe("pauses in a caption that changed", () => {
  const before = "风停了雨还在下";
  const own = words(
    ["风", 0],
    ["停了", 0.5],
    ["", 1.5],
    ["雨", 3],
    ["还在", 3.5],
    ["下", 4],
    ["", 5],
  );
  const after = (text: string, until = 8) => said(wordsAfter(before, own, text, until));

  it("stay between words that stay, whatever else changes", () => {
    expect(after("风停了雨还在落")).toBe("风@0 停了@0.5 @1.5 雨@3 还在@3.5 落@4 @5");
    expect(after("风停了雪还在下")).toBe("风@0 停了@0.5 @1.5 雪@3 还在@3.5 下@4 @5");
    expect(after("云停了雨还在下")).toBe("云@0 停了@0.5 @1.5 雨@3 还在@3.5 下@4 @5");
    expect(wordsAfter(before, own, "风停了 雨还在下", 8)).toBe(own);
  });

  it("are the end of the word before them, for what comes in its place or after it", () => {
    expect(after("风停住雨还在下")).toBe("风@0 停@0.5 住@1 @1.5 雨@3 还在@3.5 下@4 @5");
    // Three of the same width have the second that two had.
    expect(after("风停了啊雨还在下")).toBe("风@0 停了@0.5 啊@1.167 @1.5 雨@3 还在@3.5 下@4 @5");
    // Also the last one, long before the caption ends.
    expect(after("风停了雨还在下呢")).toBe("风@0 停了@0.5 @1.5 雨@3 还在@3.5 下@4 呢@4.5 @5");
    // One before words without a moment has all of its time, and no more than the caption shows.
    const alone = words(["一", 0], ["", 1]);
    expect(said(wordsAfter("一没有时刻", alone, "甲乙没有时刻", 4))).toBe("甲@0 乙@0.5 @1");
    expect(said(wordsAfter("一没有时刻", alone, "甲乙没有时刻", 0.5))).toBe("甲@0 乙@0.25 @1");
    // And of the first one, for what comes before it.
    const list = words(["好", 0], ["", 1], ["的", 3]);
    expect(said(wordsAfter("好的", list, "很好的", 4))).toBe("很@0 好@0.5 @1 的@3");
  });

  it("do not make the words around them slower than they are", () => {
    // Two characters a second: of a word before others without a moment, only its own time.
    const list = words(["一", 0], ["二", 0.5], ["", 1], ["三", 9], ["四", 9.5]);
    expect(said(wordsAfter("一二三四没有时刻", list, "一二三五没有时刻", 20))).toBe(
      "一@0 二@0.5 @1 三@9 五@9.5",
    );
    expect(said(wordsAfter("一二三四没有时刻", list, "一二三五六没有时刻", 20))).toBe(
      "一@0 二@0.5 @1 三@9 五@9.5 六@9.75",
    );
  });

  it("go where the words on both sides of them are replaced together", () => {
    expect(after("风停雪还在下")).toBe("风@0 停@0.5 雪@2 还在@3.5 下@4 @5");
    expect(after("换成别的说法了")).toBe(
      "换@0 成@0.714 别@1.429 的@2.143 说@2.857 法@3.571 了@4.286 @5",
    );
    // One that is trimmed ends before its last pause.
    expect(after("换成新话", 4)).toBe("换@0 成@1 新@2 话@3 @5");
  });

  it("stay once where words went, and not without any", () => {
    expect(after("风停了下")).toBe("风@0 停了@0.5 @1.5 下@4 @5");
    expect(after("风雨还在下")).toBe("风@0 @1.5 雨@3 还在@3.5 下@4 @5");
    expect(after("风停了雨还在")).toBe("风@0 停了@0.5 @1.5 雨@3 还在@3.5 @5");
    const list = words(["一", 0], ["", 1], ["二", 2], ["", 3], ["三", 4]);
    expect(said(wordsAfter("一二三", list, "一三", 5))).toBe("一@0 @1 三@4");
    // What came is in place of the last one, and the one before the silent ones just went.
    const apart = words(["头", 0], ["一", 1], ["", 2], ["二", 4], ["尾", 5]);
    expect(said(wordsAfter("头一没有二尾", apart, "头甲乙尾", 6))).toBe("头@0 @2 乙@4 尾@5");
    expect(after("")).toBe("");
    expect(wordsAfter("好", words(["", 1]), "好的", 2)).toEqual([]);
  });

  it("stay before the first word, where the caption was cut from one before it", () => {
    const list = words(["", 1], ["雨", 3], ["停", 4]);
    expect(said(wordsAfter("雨停", list, "雨歇", 5))).toBe("@1 雨@3 歇@4");
    expect(said(wordsAfter("雨停", list, "大雨停", 5))).toBe("@1 大@3 雨@3.5 停@4");
  });
});

it.each([
  ["", 20261224, false],
  [" with pauses", 20261225, true],
])(
  "words%s cover all that was typed and never go back in time, whatever it was",
  (_, seed, pauses) => {
    const random = randomFrom(seed);
    const parts = [
      ..."今天的风吹过来了好啊",
      "，",
      "。",
      " ",
      "\n",
      "“",
      "hello ",
      "it's ",
      "to ",
      "3",
    ];
    const text = (most: number) =>
      Array.from({ length: random.int(most) }, () => random.pick(parts)).join("");
    for (let round = 0; round < 600; round += 1) {
      const before = `${text(12)}风${text(12)}`;
      const from = random.int(3);
      // As recognition gives them, with several at one moment and fractions among them.
      let time = from * 3;
      const own = wordsSpread(before, 0, 1).flatMap(({ text: word }) => {
        const next = (saying: string) => {
          time += random.int(4);
          return { text: saying, time: time % 3 === 0 ? String(time / 3) : `${time}/3` };
        };
        return pauses && random.int(3) === 0 ? [next(word), next("")] : [next(word)];
      });
      let after = before;
      for (let edits = 1 + random.int(3); edits > 0; edits -= 1) {
        const at = random.int(after.length + 1);
        after = after.slice(0, at) + text(6) + after.slice(at + random.int(5));
      }
      const list = wordsAfter(before, own, after, time / 3 + random.int(3), from);
      const what = JSON.stringify({ before, own, after, list });
      const seconds = list.map(({ time: moment }) => {
        const [n = "0", d = "1"] = moment.split("/");
        return Number(n) / Number(d);
      });
      expect(seconds, what).toEqual(seconds.toSorted((a, b) => a - b));
      const ranges = spokenRanges({ text: after, words: list });
      expect(ranges, what).toHaveLength(list.filter(({ text: word }) => word !== "").length);
      if (!pauses) expect(ranges, what).toHaveLength(list.length);
      const covered = ranges.map(({ start, end }) => after.slice(start, end)).join("");
      expect(covered.replaceAll(/\s/g, ""), what).toBe(after.replaceAll(/\s/g, ""));
    }
  },
);
