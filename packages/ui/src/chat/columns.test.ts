import { expect, it } from "vitest";
import { columnsOf, isShort, leastOf } from "./columns.ts";

it.each([
  ["", 0],
  ["-206.25", 6.2],
  ["00:12/15", 7.4],
  ["125%", 4.4],
  ["#ff8800", 7.4],
  ["猫", 2],
  ["她们", 4],
  ["Her", 3],
  ["第 2 只猫", 9],
  ["🐱", 2],
  ["かに", 4],
])("counts how wide %o is", (text, columns) => {
  expect(columnsOf(text)).toBeCloseTo(columns);
});

it("tells how much of a name has to stay", () => {
  expect(["猫", "她们", "Her", "Logo"].map(isShort)).toEqual([true, true, true, true]);
  expect(["她自己", "Title"].map(isShort)).toEqual([false, false]);
  expect([leastOf("X"), leastOf("颜色"), leastOf("字体大小")]).toEqual([1, 4, 4]);
  // Of a thing in a scene, all that is said of it stays, and only its own name gives way.
  expect(leastOf("“合照里的她”的颜色", "合照里的她")).toBe(1 + 4 + 1 + 6);
  expect(leastOf("“猫”的颜色", "猫")).toBe(1 + 2 + 1 + 6);
  expect(leastOf("字体大小", "猫")).toBe(4);
});
