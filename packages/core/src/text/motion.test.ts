import type { TransitionValues } from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import { layoutText, type TextContent } from "./layout.ts";
import {
  AT_REST,
  isInMotion,
  motionReach,
  textPosesAt,
  type MovingText,
  type TextMotion,
  type TextMotions,
  type TextPoses,
} from "./motion.ts";
import { layoutStyleOf } from "./style.ts";

/** Every character is as wide as it is high. */
const layoutOf = (content: TextContent, align = "center") =>
  layoutText(content, layoutStyleOf({ "text.size": 100, "text.align": align }), {
    measure: (text, { size }) => [...text].length * size,
  });

const textOf = (text: string, seed = "clip", align: MovingText["align"] = "center"): MovingText => {
  const layout = layoutOf({ text }, align);
  return {
    layout,
    align,
    seed,
    pictureWidth: 1920,
    inks: () => layout.lines.map(({ y, height }) => ({ top: y, bottom: y + height })),
  };
};

/** From 0 to 1, which makes the time the share of it. */
const motion = (type: string, values: TransitionValues = {}, more: Partial<TextMotion> = {}) => ({
  how: { type, values: { by: "char", stagger: 0.15, order: "forward", ...values } },
  start: 0,
  duration: 1,
  ...more,
});

const alphas = (text: MovingText, motions: TextMotions, at: number) =>
  textPosesAt(text, motions, at)?.glyphs.map(({ alpha }) => Math.round(alpha * 1000) / 1000);

/** When each of the characters is there, as the turns they take. */
function turns(text: MovingText, values: TransitionValues): readonly number[] {
  const enter = motion("typewriter", { stagger: 1, ...values });
  const steps = 400;
  const found = text.layout.glyphs.map(() => -1);
  for (let step = 0; step <= steps; step += 1) {
    alphas(text, { enter }, step / steps)?.forEach((alpha, index) => {
      if (alpha === 1 && found[index] === -1) found[index] = step;
    });
  }
  const order = [...new Set(found)].toSorted((a, b) => a - b);
  return found.map((step) => order.indexOf(step));
}

describe("the order characters come in", () => {
  it("follows the formula of the format: one long stretch each, a share of it apart", () => {
    const enter = motion("text-fade", { stagger: 0.5 });
    // Three of them: each takes half of the time, and starts a quarter after the one before.
    const text = textOf("一二三");
    expect(alphas(text, { enter }, 0)).toEqual([0, 0, 0]);
    expect(alphas(text, { enter }, 0.25)).toEqual([0.5, 0, 0]);
    expect(alphas(text, { enter }, 0.5)).toEqual([1, 0.5, 0]);
    expect(alphas(text, { enter }, 0.75)).toEqual([1, 1, 0.5]);
    expect(textPosesAt(text, { enter }, 1)).toBeUndefined();
  });

  it("goes from the start, the end or the middle of each line", () => {
    const text = textOf("一二三四五\n六七八九");
    expect(turns(textOf("一二三"), {})).toEqual([0, 1, 2]);
    expect(turns(textOf("一二三"), { order: "backward" })).toEqual([2, 1, 0]);
    expect(turns(text, { order: "center" })).toEqual([2, 1, 0, 1, 2, 1, 0, 0, 1]);
    expect(turns(textOf("一\n二\n三"), { order: "center", by: "line" })).toEqual([1, 0, 1]);
  });

  it("is another one by chance for each clip, and always the same for one", () => {
    const text = "一二三四五六七八";
    const one = turns(textOf(text, "clip_a"), { order: "random" });
    expect(turns(textOf(text, "clip_a"), { order: "random" })).toEqual(one);
    expect(turns(textOf(text, "clip_b"), { order: "random" })).not.toEqual(one);
    expect(one.toSorted()).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    // The numbers are part of the format, so no change may make others of them.
    expect(one).toMatchInlineSnapshot(`
      [
        5,
        1,
        2,
        0,
        7,
        3,
        4,
        6,
      ]
    `);
  });

  it("goes by words, lines or all of it, and leaves spaces out", () => {
    const spaces = (values: TransitionValues) => {
      const text = textOf("ab cd\ne");
      return turns(text, values).filter((_, index) => !text.layout.glyphs[index]?.space);
    };
    // Spaces are always there: they show nothing.
    expect(spaces({ by: "char" })).toEqual([1, 2, 3, 4, 5]);
    expect(spaces({ by: "word" })).toEqual([1, 1, 2, 2, 3]);
    expect(spaces({ by: "line" })).toEqual([1, 1, 1, 1, 2]);
    expect(spaces({ by: "all" })).toEqual([1, 1, 1, 1, 1]);
  });

  it("takes a joined word as one", () => {
    const text = textOf("سلام");
    expect(text.layout.glyphs).toHaveLength(1);
    expect(alphas(text, { enter: motion("text-fade") }, 0.5)).toEqual([0.5]);
  });
});

describe("how characters move", () => {
  const TYPES = [
    "typewriter",
    "text-fade",
    "text-rise",
    "text-pop",
    "text-blur",
    "text-reveal",
    "text-spread",
  ];

  it.each(TYPES)("%s starts with nothing to see and ends at rest", (type) => {
    const text = textOf("为什么 天是蓝的");
    const enter = motion(type);
    const first = textPosesAt(text, { enter }, 0);
    text.layout.glyphs.forEach(({ space, line }, index) => {
      if (space) return;
      const { alpha, y, cut } = first?.glyphs[index] ?? AT_REST;
      const ink = text.inks()[line];
      // Out of its line, or see-through.
      expect(alpha === 0 || (cut !== undefined && y + (ink?.top ?? 0) >= cut)).toBe(true);
    });
    expect(isInMotion({ enter }, 0.999)).toBe(true);
    expect(isInMotion({ enter }, 1)).toBe(false);
    expect(textPosesAt(text, { enter }, 1)).toBeUndefined();
    // The first one is long there while the last one comes.
    expect(textPosesAt(text, { enter }, 0.9)?.glyphs[0]).toBe(AT_REST);
  });

  it.each(TYPES)("%s goes out as it comes in, backward", (type) => {
    const text = textOf("一二三四");
    // One that moves goes on the way it says: what comes from below goes back there downward.
    const enter = motion(type, { cursor: true, direction: "up" });
    const exit = motion(type, { cursor: true, direction: "down" }, { start: 5 });
    const numbers = (value: unknown): readonly number[] =>
      typeof value === "number"
        ? [value]
        : Object.values((value as object | undefined) ?? {}).flatMap(numbers);
    const posesOf = (motions: TextMotions, at: number) => {
      const { cursor, ...poses } = textPosesAt(text, motions, at) as TextPoses;
      return { ...poses, cursor: cursor && [cursor.x, cursor.y, cursor.width] };
    };
    for (const share of [0.1, 0.35, 0.6, 0.85]) {
      const goes = numbers(posesOf({ exit }, 6 - share));
      const comes = numbers(posesOf({ enter }, share));
      expect(comes.length).toBeGreaterThan(0);
      expect(goes).toEqual(comes.map((value) => expect.closeTo(value, 6) as number));
    }
    expect(textPosesAt(text, { exit }, 5)).toBeUndefined();
  });

  it.each(TYPES)("%s never goes further than it says", (type) => {
    for (const by of ["char", "all"]) {
      const text = textOf("为什么天是蓝的\n二");
      const motions = { enter: motion(type, { by, cursor: true }) };
      for (let at = 0.01; at < 1; at += 0.01) {
        const reach = motionReach(motions, text, at);
        const poses = textPosesAt(text, motions, at);
        text.layout.glyphs.forEach(({ x, width, line }, index) => {
          const pose = poses?.glyphs[index] ?? AT_REST;
          const { y = 0, height = 0 } = text.layout.lines[line] ?? {};
          if (pose.alpha === 0) return;
          expect(x * pose.scale + pose.x).toBeGreaterThanOrEqual(-reach);
          expect((x + width) * pose.scale + pose.x).toBeLessThanOrEqual(text.layout.width + reach);
          expect(y * pose.scale + pose.y).toBeGreaterThanOrEqual(-reach);
          const bottom = Math.min((y + height) * pose.scale + pose.y, pose.cut ?? Infinity);
          expect(bottom).toBeLessThanOrEqual(text.layout.height + reach);
        });
      }
      expect(motionReach(motions, text, 1)).toBe(0);
    }
  });

  it("rises the way it says", () => {
    const at = (direction: string) => {
      const enter = motion("text-rise", { direction });
      const { x = 0, y = 0 } = textPosesAt(textOf("一"), { enter }, 0)?.glyphs[0] ?? {};
      return [x, y].map((value) => Math.round(value) + 0);
    };
    expect(at("up")).toEqual([0, 60]);
    expect(at("down")).toEqual([0, -60]);
    expect(at("left")).toEqual([60, 0]);
    expect(at("right")).toEqual([-60, 0]);
  });

  it("goes away the way it says as well", () => {
    const shift = (motions: TextMotions, at: number) => {
      const { x = 0, y = 0 } = textPosesAt(textOf("一"), motions, at)?.glyphs[0] ?? {};
      return [Math.round(x) + 0, Math.round(y) + 0];
    };
    const exit = (direction?: string) =>
      motion("text-rise", direction ? { direction } : {}, { start: 1 });
    expect(shift({ exit: exit("up") }, 2)).toEqual([0, -60]);
    expect(shift({ exit: exit() }, 2)).toEqual([0, -60]);
    expect(shift({ exit: exit("down") }, 2)).toEqual([0, 60]);
    expect(shift({ exit: exit("left") }, 2)).toEqual([-60, 0]);
    expect(shift({ exit: exit("right") }, 2)).toEqual([60, 0]);
    // Up in, up out: it goes on upward all the while, also where both happen at once.
    const enter = motion("text-rise", { direction: "up" });
    const through = { enter, exit: motion("text-rise", { direction: "up" }, { start: 0.5 }) };
    const ys = Array.from({ length: 16 }, (_, step) => shift(through, step / 10)[1] ?? 0);
    expect(ys).toEqual(ys.toSorted((a, b) => b - a));
    expect([ys[0], ys.at(-1)]).toEqual([60, -60]);
  });

  it("springs past its size around its own middle", () => {
    const text = textOf("一二");
    const enter = motion("text-pop", { stagger: 0 });
    const middle = 50;
    let most = 0;
    for (let at = 0.05; at < 1; at += 0.05) {
      const pose = textPosesAt(text, { enter }, at)?.glyphs[0] ?? AT_REST;
      expect(middle * pose.scale + pose.x).toBeCloseTo(middle);
      most = Math.max(most, pose.scale);
    }
    expect(most).toBeGreaterThan(1.04);
    expect(most).toBeLessThan(1.1);
  });

  it("spreads from where the lines are aligned", () => {
    const shifts = (align: MovingText["align"]) =>
      textPosesAt(
        textOf("一二三", "clip", align),
        { enter: motion("text-spread", { stagger: 0 }) },
        0,
      )?.glyphs.map(({ x }) => Math.round(x) + 0);
    expect(shifts("left")).toEqual([20, 60, 100]);
    expect(shifts("center")).toEqual([-40, 0, 40]);
    expect(shifts("right")).toEqual([-100, -60, -20]);
  });

  it("spreads no wider than the picture", () => {
    const enter = motion("text-spread", { stagger: 0 });
    // 1500 wide in one of 1920: there is room for 1.28 times that, not for 1.4.
    const text = textOf("一二三四五六七八九十甲乙丙丁戊\n短");
    const { spans = [], glyphs = [] } = textPosesAt(text, { enter }, 0) ?? {};
    expect(spans[0]?.width).toBeCloseTo(1920);
    expect(spans[1]?.width).toBeCloseTo(128);
    expect(glyphs[0]?.x).toBeCloseTo(-700 * 0.28);
    const narrow = { ...text, pictureWidth: 1080 };
    expect(textPosesAt(narrow, { enter }, 0)?.glyphs[0]?.x).toBeCloseTo(0);
  });

  it("goes along its curve one by one, and a typewriter all in all", () => {
    const curve = [1, 0, 1, 0] as const;
    const text = textOf("一二三四");
    const plain = alphas(text, { enter: motion("text-fade", { stagger: 1 }) }, 0.375);
    expect(plain).toEqual([1, 0.5, 0, 0]);
    const slow = motion("text-fade", { stagger: 1 }, { curve });
    expect(alphas(text, { enter: slow }, 0.375)?.[0]).toBe(1);
    expect(alphas(text, { enter: slow }, 0.375)?.[1]).toBeLessThan(0.2);
    const typed = motion("typewriter", { stagger: 1 }, { curve });
    expect(alphas(text, { enter: typed }, 0.7)).toEqual([1, 0, 0, 0]);
    // A curve that goes too far has nowhere to go: each motion springs by itself.
    const wild = motion("text-fade", { by: "all" }, { curve: [0.3, 3, 0.6, 3] });
    for (let at = 0; at < 1; at += 0.1) {
      expect(alphas(textOf("一"), { enter: wild }, at)?.[0] ?? 1).toBeLessThanOrEqual(1);
    }
  });
});

describe("what goes along with the characters", () => {
  it("has a background come with the first of its line, or with all that moves as one", () => {
    const text = textOf("一二\n三四");
    const by = (type: string, unit: string, at: number) =>
      textPosesAt(text, { enter: motion(type, { by: unit, stagger: 1 }) }, at);
    const typed = by("typewriter", "char", 0.3);
    expect(typed?.lines.map(({ alpha }) => alpha)).toEqual([1, 0]);
    expect(typed?.block).toBe(AT_REST);
    const lines = by("text-rise", "line", 0.25);
    expect(lines?.lines[0]).toBe(lines?.glyphs[0]);
    expect(lines?.lines[1]?.alpha).toBe(0);
    const all = by("text-pop", "all", 0.2);
    expect(all?.block).toBe(all?.whole);
    // Behind characters that rise out of their line, it stays and gets clearer.
    expect(by("text-reveal", "all", 0.5)?.block).toEqual({ ...AT_REST, alpha: 0.5 });
  });

  it.each(["left", "center", "right"] as const)(
    "has a line go around its characters while they are apart (%s)",
    (align) => {
      const text = textOf("一二三四\n五六", "clip", align);
      for (const stagger of [0, 0.5]) {
        const enter = motion("text-spread", { stagger });
        let last = Infinity;
        for (let at = 0; at < 1; at += 0.05) {
          const { spans = [], glyphs = [] } = textPosesAt(text, { enter }, at) ?? {};
          text.layout.glyphs.forEach(({ x, width, line }, index) => {
            const span = spans[line] ?? { x: 0, width: 0 };
            const left = x + (glyphs[index]?.x ?? 0);
            expect(left).toBeGreaterThanOrEqual(span.x - 1e-6);
            expect(left + width).toBeLessThanOrEqual(span.x + span.width + 1e-6);
          });
          expect(spans[0]?.width).toBeLessThanOrEqual(last);
          last = spans[0]?.width ?? 0;
        }
        // It closes in on the line, so nothing jumps at the end.
        expect(textPosesAt(text, { enter }, 0.999)?.spans?.[0]?.width).toBeCloseTo(400, 0);
      }
      expect(textPosesAt(text, { enter: motion("text-fade") }, 0.5)?.spans).toBeUndefined();
    },
  );

  it("has the cursor after what was written, and before all of it at first", () => {
    const text = textOf("一二\n三");
    const enter = motion("typewriter", { stagger: 1, cursor: true });
    const cursor = (at: number) => textPosesAt(text, { enter }, at)?.cursor;
    const [first, second, third] = text.layout.glyphs;
    expect((cursor(0)?.x ?? 0) + (cursor(0)?.width ?? 0)).toBeLessThan(first?.x ?? 0);
    expect(cursor(0.2)?.glyph).toBe(first);
    expect(cursor(0.2)?.x).toBeGreaterThanOrEqual((first?.x ?? 0) + 100);
    expect(cursor(0.5)?.glyph).toBe(second);
    expect(cursor(0.9)?.glyph).toBe(third);
    expect(cursor(0.9)?.y).toBeGreaterThan((cursor(0.5)?.y ?? 0) + 99);
    expect(textPosesAt(text, { enter: motion("typewriter") }, 0.5)?.cursor).toBeUndefined();
  });

  it("puts one after the other where a text comes and goes at once", () => {
    const text = textOf("一");
    const enter = motion("text-rise");
    const exit = motion("text-pop", {}, { start: 0.5 });
    const both = textPosesAt(text, { enter, exit }, 0.8)?.glyphs[0] ?? AT_REST;
    const comes = textPosesAt(text, { enter }, 0.8)?.glyphs[0] ?? AT_REST;
    const goes = textPosesAt(text, { exit }, 0.8)?.glyphs[0] ?? AT_REST;
    expect(both.alpha).toBeCloseTo(comes.alpha * goes.alpha);
    expect(both.y).toBeCloseTo(comes.y * goes.scale + goes.y);
    const { whole, glyphs } = textPosesAt(text, { enter, exit }, 0.8) ?? {};
    expect(whole).toBe(glyphs?.[0]);
  });

  it("does nothing to a text without anything to read, and is over at once without a length", () => {
    expect(textPosesAt(textOf("  "), { enter: motion("text-pop") }, 0.5)).toBeUndefined();
    const enter = motion("text-pop", {}, { duration: 0 });
    expect(textPosesAt(textOf("一"), { enter }, 0)).toBeUndefined();
  });
});
