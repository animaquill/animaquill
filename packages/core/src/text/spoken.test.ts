import { describe, expect, it } from "vitest";
import { layoutText } from "./layout.ts";
import { textPosesAt, type TextPose, type TextPoses } from "./motion.ts";
import { heldPop, popReach, popsAt, speakingAt, withPops } from "./spoken.ts";
import type { TextLayout } from "./layout.ts";
import { layoutStyleOf, textLookAt } from "./style.ts";

/** Every character is as wide as it is high, 100. */
const layoutOf = (text: string, words: readonly string[], width?: number) =>
  layoutText(
    { text, words: words.map((word) => ({ text: word, time: "0" })) },
    layoutStyleOf({ "text.size": 100, ...(width && { "transform.width": width }) }),
    { measure: (said, { size }) => [...said].length * size },
  );

interface Moment {
  readonly moments: readonly number[];
  readonly clock: number;
  readonly pop: number;
}

const poppedAt = (layout: TextLayout, { moments, clock, pop }: Moment, poses?: TextPoses) =>
  withPops(layout, { left: popsAt(moments, clock) ?? [], pop }, poses);

/** Where a point of the box is. */
const at = ({ scale, x, y }: TextPose, [px, py]: readonly [number, number]) => [
  px * scale + x,
  py * scale + y,
];

const closeTo = (values: readonly number[]) => values.map((value) => expect.closeTo(value, 6));

describe("the word that is being said", () => {
  it("is the one whose moment came last, until the next moment", () => {
    const moments = [0.5, 1, 2];
    const found = [0, 0.4999, 0.5, 0.9, 1, 1.9, 2, 60].map((clock) => speakingAt(moments, clock));
    expect(found).toEqual([undefined, undefined, 0, 0, 1, 1, 2, 2]);
    // Clocks are floats.
    expect(speakingAt(moments, 1 - 1e-9)).toBe(1);
    expect(speakingAt([], 1)).toBeUndefined();
  });

  it("is the one written last of those with the same moment", () => {
    expect(speakingAt([0, 1, 1, 2], 1.5)).toBe(2);
  });

  it("goes by the moments and not by the order they are in", () => {
    const moments = [2, 0, 1];
    expect([0.5, 1.5, 2.5].map((clock) => speakingAt(moments, clock))).toEqual([1, 2, 0]);
  });
});

describe("a word that pops", () => {
  // From 0 to 200 and from 200 to 300 across.
  const layout = layoutOf("一二三", ["一二", "三"]);
  const [line] = layout.lines;
  /** The middle of the characters, as `middleOf` has it. */
  const middle = (line?.baseline ?? 0) - 38;
  const pops = (clock: number, moments = [1, 1.1], pop = 0.2) =>
    poppedAt(layout, { moments, clock, pop });

  it("is largest and highest at its moment, and goes back evenly in 0.3 seconds", () => {
    const pose = (clock: number) => pops(clock, [1, 9])?.glyphs[0] as TextPose;
    expect(pose(1).scale).toBeCloseTo(1.2, 9);
    // Up by half of the pop times the size.
    expect(at(pose(1), [100, middle])).toEqual(closeTo([100, middle - 10]));
    expect(at(pose(1), [0, middle])).toEqual(closeTo([-20, middle - 10]));
    expect(pose(1.15).scale).toBeCloseTo(1.1, 9);
    expect(at(pose(1.15), [100, middle])).toEqual(closeTo([100, middle - 5]));
    expect(pose(1.27).scale).toBeCloseTo(1.02, 9);
    expect(pops(0.99, [1, 9])).toBeUndefined();
    expect(pops(1.3, [1, 9])).toBeUndefined();
  });

  it("goes as one, by its own moment, in front of the others", () => {
    const both = pops(1.2);
    expect(both?.glyphs[0]).toBe(both?.glyphs[1]);
    expect(both?.glyphs[0]?.scale).toBeCloseTo(1 + 0.2 / 3, 9);
    // The next one came meanwhile, and neither stops the other.
    expect(both?.glyphs[2]?.scale).toBeCloseTo(1 + (0.2 * 2) / 3, 9);
    expect(at(both?.glyphs[2] as TextPose, [250, middle])[0]).toBeCloseTo(250, 6);
    expect([...(pops(1)?.front ?? [])]).toEqual([0, 1]);
    expect(pops(1)?.glyphs[2]).toEqual({ alpha: 1, scale: 1, x: 0, y: 0, blur: 0 });
    expect(pops(1)?.lines).toHaveLength(1);
    // A pause ends the word, not its way back.
    expect(
      poppedAt(layoutOf("一二三", ["一二", ""]), { moments: [1, 1.1], clock: 1.2, pop: 0.2 }),
    ).toMatchObject({ glyphs: [{ scale: expect.closeTo(1 + 0.2 / 3, 9) }, {}, { scale: 1 }] });
  });

  it("goes line by line where it goes on to another one", () => {
    const wrapped = layoutOf("一二三四五六", ["一二三四五六"], 400);
    const poses = poppedAt(wrapped, { moments: [1], clock: 1, pop: 0.2 });
    // Four characters and two, both in the middle of the box.
    expect(wrapped.glyphs.map(({ line: row }) => row)).toEqual([0, 0, 0, 0, 1, 1]);
    for (const index of [0, 3, 4, 5]) {
      const height = (wrapped.lines[index < 4 ? 0 : 1]?.baseline ?? 0) - 38;
      const pose = poses?.glyphs[index] as TextPose;
      expect(at(pose, [200, height])).toEqual(closeTo([200, height - 10]));
    }
  });

  it("pops first and then goes where the text is as it comes", () => {
    const how = { type: "text-rise", values: { by: "all", direction: "up" } };
    const text = {
      layout,
      align: "center",
      seed: "a",
      pictureWidth: 1920,
      inks: () => [],
    } as const;
    const comes = textPosesAt(text, { enter: { how, start: 0, duration: 4 } }, 1);
    const poses = poppedAt(layout, { moments: [1, 9], clock: 1, pop: 0.2 }, comes);
    const [rises, popped] = [comes?.glyphs[0] as TextPose, poses?.glyphs[0] as TextPose];
    expect(comes?.whole).toBeDefined();
    expect(poses?.whole).toBeUndefined();
    expect(poses?.glyphs[2]).toBe(comes?.glyphs[2]);
    expect(popped.alpha).toBe(rises.alpha);
    expect(at(popped, [100, middle])).toEqual(closeTo([100, middle - 10 + rises.y]));
    // Without one that pops, it is the same object.
    expect(poppedAt(layout, { moments: [5, 9], clock: 1, pop: 0.2 }, comes)).toBe(comes);
  });

  it("is up all the while that people set how far: the one said now, or last, or first", () => {
    const text = layoutOf("一二三", ["一", "二", "", "没有", "三"]);
    const up = (clock: number) => heldPop(text, [1, 2, 3, 3.5, 4], clock);
    expect([0, 1, 1.9, 2, 3.2, 3.7, 9].map((clock) => up(clock)?.indexOf(1))).toEqual([
      0, 0, 0, 1, 1, 1, 4,
    ]);
    expect(up(2)).toEqual([0, 1, 0, 0, 0]);
    expect(heldPop(layoutOf("一二三", ["", "没有"]), [0, 1], 2)).toBeUndefined();
  });

  it("stays within its reach, also where it goes on to another line", () => {
    for (const text of [layout, layoutOf("一二三四五六七八", ["一二三四五六七八"], 400)]) {
      const reach = popReach(text, 1, 12);
      const poses = poppedAt(text, { moments: [0], clock: 0, pop: 1 });
      text.glyphs.forEach(({ x, width, line: row }, index) => {
        const { baseline = 0 } = text.lines[row] ?? {};
        // With the outline, which grows along.
        const [left, top] = [x - 12, baseline - 88 - 12];
        const [right, bottom] = [x + width + 12, baseline + 12 + 12];
        const pose = poses?.glyphs[index] as TextPose;
        const [toLeft = 0, toTop = 0] = at(pose, [left, top]);
        const [toRight = 0, toBottom = 0] = at(pose, [right, bottom]);
        expect(Math.min(left - toLeft, top - toTop)).toBeLessThanOrEqual(reach);
        expect(toLeft).toBeGreaterThanOrEqual(-12 - reach);
        expect(toTop).toBeGreaterThanOrEqual(-12 - reach);
        expect(toRight).toBeLessThanOrEqual(text.width + 12 + reach);
        expect(toBottom).toBeLessThanOrEqual(text.height + 12 + reach);
      });
    }
    expect(popReach(layoutOf("一二三", []), 1, 12)).toBe(0);
  });
});

it("what does not show is not in the look of a text", () => {
  const still = (value: string | number) => ({ kind: "still", value }) as const;
  const off = { "text.speaking.color": still("#ff000000"), "text.speaking.pop": still(0) };
  expect(textLookAt(off, 0)).toEqual(textLookAt({}, 0));
  expect(Object.keys(textLookAt(off, 0)).join(" ")).not.toContain("speaking");
  const on = { "text.speaking.color": still("#ff0000"), "text.speaking.pop": still(0.1) };
  expect(textLookAt(on, 0)).toMatchObject({ speakingColor: "#ff0000", speakingPop: 0.1 });
});
