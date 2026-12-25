import { describe, expect, it } from "vitest";
import type { AiMark } from "../workbench/ai-presence.ts";
import { around, paintAiMarks } from "./ai-marks.ts";
import type { Mark } from "./extension.ts";

const VIEW = { width: 960, height: 540 };
const theme = {
  line: "#00f",
  fill: "#fff",
  halo: "#000",
  path: "#fa0",
  muted: "#ccc",
  onLine: "#111",
  ai: "#6ec",
  onAi: "#021",
  font: "sans-serif",
  fontScale: 1,
};

const box = (x: number, y: number, width: number, height: number) => [
  { x, y },
  { x: x + width, y },
  { x: x + width, y: y + height },
  { x, y: y + height },
];

const mark = (corners: ReturnType<typeof box>, label: string, doing?: AiMark["doing"]): Mark => ({
  kind: "ai",
  corners,
  mark: {
    ref: { kind: "clip", id: label, timeline: "main" },
    worker: label,
    label,
    ...(doing ? { doing } : { changed: true }),
  },
});

/** What it wrote and where the boxes of the words are, drawn on a canvas of 6 pixels a letter. */
function drawn(...marks: Mark[]) {
  const texts: string[] = [];
  const tags: number[][] = [];
  const dashes: number[][] = [];
  const nothing = () => {};
  const context = {
    save: nothing,
    restore: nothing,
    beginPath: nothing,
    closePath: nothing,
    moveTo: nothing,
    lineTo: nothing,
    stroke: nothing,
    fill: nothing,
    getLineDash: () => dashes.at(-1) ?? [],
    setLineDash: (each: number[]) => dashes.push(each),
    measureText: (text: string) => ({ width: text.length * 6 }),
    roundRect: (...args: number[]) => tags.push(args.slice(0, 4)),
    fillText: (text: string) => texts.push(text),
  };
  paintAiMarks(context as unknown as CanvasRenderingContext2D, theme, VIEW, marks);
  return { texts, tags, dashed: dashes.some((each) => each.length > 0) };
}

describe("the marks of AI on the picture", () => {
  it("go around what they are about, past its handles, and stay in the view", () => {
    expect(around(box(100, 100, 50, 50), 6, VIEW)).toEqual(box(94, 94, 62, 62));
    expect(around(box(0, 0, 960, 540), 6, VIEW)).toEqual(box(2, 2, 956, 536));
    expect(around(box(-500, 100, 2000, 50), 6, VIEW)).toEqual(box(2, 94, 956, 62));
  });

  it("go around a turned box along its own sides", () => {
    const turned = [
      { x: 200, y: 100 },
      { x: 300, y: 200 },
      { x: 200, y: 300 },
      { x: 100, y: 200 },
    ];
    const [top] = around(turned, 10, VIEW);
    expect(top?.x).toBeCloseTo(200, 6);
    expect(top?.y).toBeCloseTo(100 - 10 * Math.SQRT2, 6);
  });

  it("say who, but not of what is only looked at, which is dashed", () => {
    expect(drawn(mark(box(100, 100, 50, 50), "AI", "looking"))).toEqual({
      texts: [],
      tags: [],
      dashed: true,
    });
    expect(drawn(mark(box(100, 100, 50, 50), "AI", "changing"))).toMatchObject({
      texts: ["AI"],
      dashed: false,
    });
  });

  it("keep names apart, shorten long ones, and say the same one in one place once", () => {
    const one = box(100, 100, 50, 50);
    expect(drawn(mark(one, "剪开场"), mark(one, "剪开场")).texts).toEqual(["剪开场"]);
    const two = drawn(mark(one, "剪开场"), mark(one, "配字幕"));
    expect(two.texts).toEqual(["剪开场", "配字幕"]);
    const [[, first = 0, , height = 0] = [], [, second = 0] = []] = two.tags;
    expect(second).toBeGreaterThanOrEqual(first + height);
    expect(drawn(mark(one, "很长".repeat(40))).texts[0]).toMatch(/…$/);
  });

  it("have their name inside where there is no room above", () => {
    const { tags } = drawn(mark(box(0, 0, 960, 540), "AI", "changing"));
    expect(tags[0]?.[1]).toBeGreaterThanOrEqual(0);
    const far = drawn(mark(box(940, 100, 15, 15), "Claude Code", "changing")).tags[0]!;
    expect(far[0]! + far[2]!).toBeLessThanOrEqual(VIEW.width);
  });

  it("have their name at the highest corner of a box that is turned, on its frame", () => {
    const turned = [
      { x: 300, y: 100 },
      { x: 500, y: 300 },
      { x: 300, y: 500 },
      { x: 100, y: 300 },
    ];
    const [x = 0, y = 0, width = 0, height = 0] = drawn(mark(turned, "AI", "changing")).tags[0]!;
    // Its frame is 6 pixels away on both sides.
    expect(x).toBeCloseTo(299, 6);
    expect(y + height).toBeCloseTo(100 - 6 * Math.SQRT2 + 1, 6);
    expect(width).toBe(24);
  });
});
