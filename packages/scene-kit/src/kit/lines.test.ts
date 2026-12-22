import { expect, test } from "vitest";
import { linesFor, type Room } from "./lines.ts";
import { charactersOf, piecesOf } from "./words.ts";

/** As if every character were as wide as it is high, and the ones of ASCII half of that. */
const widthOf = (text: string) =>
  charactersOf(text).reduce((sum, one) => sum + (one.codePointAt(0)! < 128 ? 0.5 : 1), 0);

function broken(text: string, room: Partial<Room> = {}) {
  const pieces = piecesOf(text);
  const { lines, size } = linesFor(pieces, pieces.map(widthOf), {
    room: 1680,
    max: 180,
    most: 2,
    ...room,
  });
  return { lines: lines.map(([from, to]) => pieces.slice(from, to).join("").trim()), size };
}

test("a line ends where one pauses", () => {
  expect(broken("知之为知之，不知为不知，是知也。", { most: 3 }).lines).toEqual([
    "知之为知之，",
    "不知为不知，",
    "是知也。",
  ]);
  expect(broken("知之为知之，不知为不知，是知也。", { room: 1075 }).lines).toEqual([
    "知之为知之，",
    "不知为不知，是知也。",
  ]);
  expect(broken("停止内耗，从今天开始").lines).toEqual(["停止内耗，", "从今天开始"]);
});

test("space is a pause between two words of Chinese, and not around one of Latin", () => {
  expect(broken("停止内耗 从今天开始做自己").lines).toEqual(["停止内耗", "从今天开始做自己"]);
  const { lines } = broken("从零开始用 AI 做一条能火的短视频，只要十分钟", { room: 904 });
  expect(lines).toEqual(["从零开始用 AI 做一条", "能火的短视频，只要十分钟"]);
});

test("what fits at full size stays on one line", () => {
  expect(broken("我们都是星尘")).toEqual({ lines: ["我们都是星尘"], size: 180 });
});

test("every line fits, and there are no more than there may be", () => {
  const words = "为什么我们总是在深夜的时候最想吃东西而且停不下来呢这到底";
  for (let long = 1; long <= words.length; long += 1) {
    for (const [room, most] of [
      [1680, 2],
      [912, 3],
      [904, 2],
    ] as const) {
      const { lines, size } = broken(words.slice(0, long), { room, most });
      expect(lines.length).toBeLessThanOrEqual(most);
      expect(lines.join("")).toBe(words.slice(0, long));
      for (const line of lines) expect(widthOf(line) * size).toBeLessThanOrEqual(room);
      // Nothing gets a line of its own that looks like a slip.
      if (lines.length > 1 && long > 4) {
        expect(Math.min(...lines.map(widthOf)), lines.join("/")).toBeGreaterThan(1.6);
      }
    }
  }
});

test("space at the end of a line takes no room", () => {
  const { lines } = broken("Why is the sky blue at noon", { room: 800 });
  expect(lines.length).toBe(2);
  expect(lines.join(" ")).toBe("Why is the sky blue at noon");
});

test("nothing at all is one line", () => {
  expect(linesFor([], [], { room: 100, max: 50, most: 2 }).lines).toHaveLength(1);
});
