import { expect, test } from "vitest";
import { charactersOf, piecesOf } from "./words.ts";

const TEXTS = [
  "为什么天空是蓝色的？",
  "知之为知之，不知为不知，是知也。",
  "2024 年，新能源车卖出了 1,287 万辆！",
  "《三体》里的“黑暗森林”是什么？",
  "用 TypeScript 写 10 倍好的代码…",
  "价格：¥199（限时）",
  "今天气温 -5℃，明天 3～8℃。",
  "Why is the sky blue?",
  "你好👨‍👩‍👧世界",
  " 前后有空格 ",
  "",
];

test("pieces are the text", () => {
  for (const text of TEXTS) expect(piecesOf(text).join("")).toBe(text);
});

test("no piece starts with what may not start a line, or ends with what may not end one", () => {
  for (const text of TEXTS) {
    for (const piece of piecesOf(text)) {
      expect(piece, text).not.toMatch(/^[，。！？：；、）》”…%℃,.!?:;)]/u);
      expect(piece, text).not.toMatch(/[（《“¥(]$/u);
    }
  }
});

test("words stay whole, with the small ones that lean on them", () => {
  expect(piecesOf("为什么天空是蓝色的？")).toEqual(["为什么", "天空", "是蓝色的？"]);
  expect(piecesOf("一条能火的短视频")).toEqual(["一条", "能火的", "短视频"]);
  expect(piecesOf("高效学习的三个关键步骤")).toContain("三个");
  expect(piecesOf("卖出了 10 倍")).toContain("10 倍");
});

// What is between the lines is where a line may break.
test.each([
  "燃油车|和电动车，|谁更划算？",
  "互联网|时代的|注意力|经济",
  "半导体|芯片|制造",
  "高铁|是怎么|刹车的",
  "太阳能|电池板|为什么|是蓝色的",
  "银行|利率|下调|意味着|什么",
  "现代化|城市的|内卷化",
  "手机|充电器|为什么|会发热",
  "人工|智能|会取代|程序员吗",
  "爱因斯坦|和玻尔的|世纪|之争",
  "99.9%的|人都不知道的|冷知识",
  "TypeScript的|类型|体操",
  "《三体》里的|“黑暗|森林”|是什么？",
  "手机里的|传感器",
  "地球上|最大的|动物",
  "光速|有多快？",
  "十大|冷知识",
  "两个人的|晚餐",
  "奥运会|为什么|四年|一次",
  "房价|还会涨吗",
  "用自己的话|讲出来。",
  "碳中和|到底是|什么|意思",
])("words are not torn apart: %s", (pieces) => {
  expect(piecesOf(pieces.replaceAll("|", "")).join("|")).toBe(pieces);
});

test("space does not take what leans on a number away from it", () => {
  expect(piecesOf("有 99.9% 的人")).toEqual(["有", " ", "99.9% 的人"]);
  expect(piecesOf("零下 -5℃，3～8℃")).toEqual(["零下", " ", "-5℃，", "3～8℃"]);
});

test("a character is what one sees as one", () => {
  expect(charactersOf("你👨‍👩‍👧é")).toEqual(["你", "👨‍👩‍👧", "é"]);
});
