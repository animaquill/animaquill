import { describe, expect, it } from "vitest";
import {
  anyInk,
  contrastOf,
  forgiveDim,
  isFlat,
  markMoving,
  measuredContrast,
  pictureIssues,
  placeTexts,
  safeInsets,
  type PageText,
  type PlacedText,
} from "./look.ts";

/**
 * What is said of the text on a picture, and mostly what is not: a word about a picture that is as
 * somebody meant it does more harm than one that is missing.
 */

const stage = { width: 1920, height: 1080 };

/** A text in the middle of the picture, with one line as large as its box. */
function placed(
  text: string,
  extra: Partial<Omit<PlacedText, "said">> & { said?: Partial<PageText> } = {},
) {
  const box = extra.box ?? { x: -200, y: -40, width: 400, height: 60 };
  return {
    layer: "clip",
    index: 0,
    text,
    lines: [box],
    size: 60,
    opacity: 1,
    unsure: false,
    ...extra,
    box,
    said: { text, ...box, ...extra.said },
  } as PlacedText;
}

const kinds = (texts: readonly PlacedText[], strict = false) =>
  pictureIssues(texts, stage, { safe: safeInsets("title", stage), strict }).map(({ kind }) => kind);

describe("what is wrong with the text of a picture", () => {
  it("is nothing for one that is fine", () => {
    expect(kinds([placed("好好的标题")])).toEqual([]);
  });

  it("tells text on text, with how much of it", () => {
    const issues = pictureIssues(
      [placed("重叠的标题"), placed("压在上面的说明", { index: 1 })],
      stage,
    );
    expect(issues).toMatchObject([{ kind: "overlap", share: 1 }]);
  });

  it("leaves out shadows, patterns, backdrops, what is on its way, and what is behind something", () => {
    for (const other of [
      placed("标题", { index: 1 }),
      placed("— · —", { index: 1 }),
      placed("大字", { index: 1, size: 300 }),
      placed("进场中", { index: 1, unsure: true }),
      placed("淡的", { index: 1, opacity: 0.8 }),
      placed("挡住的", { index: 1, said: { covered: true } }),
    ])
      expect(kinds([placed("标题"), other]), other.text).toEqual([]);
  });

  it("tells text cut off by its box or the picture, and not large type that runs off", () => {
    expect(
      kinds([placed("长长的一行", { said: { cut: { share: 0.4, by: "div.card" } } })]),
    ).toEqual(["cut"]);
    const off = { x: 800, y: 0, width: 400, height: 60 };
    expect(kinds([placed("出了画面", { box: off })])).toEqual(["cut"]);
    expect(kinds([placed("装饰", { box: off, size: 500 })])).toEqual([]);
    // One that waits outside the picture.
    expect(kinds([placed("没进来", { box: { ...off, x: 1000 } })])).toEqual([]);
    expect(kinds([placed("正好在外面", { box: { ...off, x: 960 } })])).toEqual([]);
    expect(kinds([placed("在下面等", { box: { ...off, x: 0, y: 540 } })], true)).toEqual([]);
  });

  it("tells text at the very edge, and all of the margin only when asked", () => {
    const near = placed("贴着边", { box: { x: -955, y: 0, width: 200, height: 60 } });
    const inside = placed("离边 40", { box: { x: -920, y: 0, width: 200, height: 60 } });
    expect(kinds([near])).toEqual(["edge"]);
    expect(kinds([inside])).toEqual([]);
    expect(kinds([inside], true)).toEqual(["edge"]);
  });

  it("tells letters nobody can read, once for a scene, and lets small print be", () => {
    expect(
      pictureIssues(
        [
          placed("小字", { size: 14 }),
          placed("更小", { size: 12, box: { x: -200, y: 100, width: 400, height: 60 } }),
        ],
        stage,
      ),
    ).toMatchObject([{ kind: "small", size: 12, more: 1 }]);
    const print = { x: -200, y: 480, width: 400, height: 18 };
    expect(kinds([placed("数据来源", { size: 16, box: print })])).toEqual([]);
    expect(kinds([placed("看不见的", { size: 14, said: { covered: true } })])).toEqual([]);
  });

  it("tells letters in the color of what is behind them, and fonts that are nowhere", () => {
    expect(kinds([placed("看不清", { said: { contrast: 1.4 } })])).toEqual(["contrast"]);
    expect(kinds([placed("浅灰", { said: { contrast: 2.6 } })])).toEqual([]);
    expect(kinds([placed("字体", { said: { fonts: ["My Brand Sans"] } })])).toEqual(["font"]);
    expect(kinds([placed("字体", { said: { fonts: ["PingFang SC"] } })])).toEqual([]);
  });
});

describe("text that is hard to see until its turn comes", () => {
  const box = { x: 0, y: 0, width: 80, height: 100 };
  const pale = [160, 199, 183, 1] as const;
  const number = (more: Partial<PageText> = {}): PageText => ({
    ...box,
    text: "2",
    name: ".number",
    color: pale,
    contrast: 1.3,
    ...more,
  });
  const says = (now: PageText, ...others: readonly PageText[][]) =>
    forgiveDim([now], others)[0]?.contrast;

  it("is let be, whether it gets another color or comes out of the haze", () => {
    expect(says(number(), [number({ color: [0, 128, 90, 1] })])).toBeUndefined();
    expect(says(number({ opacity: 0.25 }), [], [number({ opacity: 1 })])).toBeUndefined();
    const hazy = number({ color: [0, 128, 90, 0.2] });
    expect(says(hazy, [number({ color: [0, 128, 90, 1] })])).toBeUndefined();
  });

  it("is told where it stays that way, or something else gets the color", () => {
    expect(says(number())).toBe(1.3);
    expect(says(number(), [number()], [number({ color: [150, 190, 175, 1] })])).toBe(1.3);
    expect(says(number(), [number({ text: "3", color: [0, 128, 90, 1] })])).toBe(1.3);
    // Another color that only shows on its way out.
    expect(says(number(), [number({ color: [0, 128, 90, 1], opacity: 0.1 })])).toBe(1.3);
  });

  it("keeps what is said of a text that can be seen", () => {
    expect(says(number({ contrast: 4 }), [number({ color: [0, 128, 90, 1] })])).toBe(4);
  });
});

describe("text that does not show at all", () => {
  it("is told, and nothing else of it", () => {
    const away = { x: 1140, y: 0, width: 96, height: 60 };
    expect(
      pictureIssues([placed("画外的标题", { box: away, said: { outside: true } })], stage),
    ).toMatchObject([{ kind: "outside", side: "right" }]);
    expect(
      kinds([
        placed("盖住的", { said: { behindCanvas: true, contrast: 1.1, cut: { share: 0.5 } } }),
      ]),
    ).toEqual(["canvas"]);
  });

  it("is left alone where it may be on purpose", () => {
    for (const extra of [
      { unsure: true, said: { outside: true } },
      { said: { outside: true, covered: true } },
      { size: 500, said: { outside: true } },
    ])
      expect(kinds([placed("等着进场", extra)])).toEqual([]);
  });
});

describe("faint letters", () => {
  it("are decoration by the alpha of their color as by their opacity", () => {
    const layer = {
      id: "clip",
      source: { kind: "scene", scene: "a" },
      start: 0,
      end: 5,
      offset: 0,
      channels: {},
    };
    const unsure = (alpha: number) =>
      placeTexts({ layers: [layer], stage } as never, 1, [
        {
          layer: "clip",
          texts: [{ text: "01", x: 0, y: 0, width: 9, height: 9, color: [255, 255, 255, alpha] }],
        },
      ])[0]?.unsure;
    expect(unsure(0.07)).toBe(true);
    expect(unsure(0.9)).toBe(false);
    // No fill at all: a gradient shows through the letters.
    expect(unsure(0)).toBe(false);
  });
});

describe("text that moves", () => {
  const text = (extra: Partial<PageText> = {}): PageText => ({
    text: "字",
    name: "p",
    x: 10,
    y: 10,
    width: 100,
    height: 40,
    size: 30,
    ...extra,
  });

  it("is marked where it is somewhere else, or as opaque, a moment later", () => {
    const moving = (later: PageText[]) => markMoving([text()], later)[0]?.moving === true;
    expect(moving([text()])).toBe(false);
    expect(moving([text({ x: 40 })])).toBe(true);
    expect(moving([text({ opacity: 0.5 })])).toBe(true);
    expect(moving([])).toBe(true);
    // A box opens up over it.
    const cut = (share: number) => text({ cut: { share, by: "div" } });
    expect(markMoving([cut(0.5)], [cut(0.46)])[0]?.moving).toBe(true);
    expect(markMoving([cut(0.5)], [cut(0.5)])[0]?.moving).toBeUndefined();
  });
});

describe("the pixels of a picture", () => {
  const pixels = (count: number, color: (at: number) => readonly number[]) =>
    Uint8ClampedArray.from(Array.from({ length: count }, (_, at) => [...color(at), 255]).flat());

  it("give the contrast of a text with the color behind it, or nothing on a photo", () => {
    expect(contrastOf([255, 255, 255], [0, 0, 0])).toBeCloseTo(21, 5);
    const dark = pixels(400, (at) => (at % 10 === 0 ? [34, 51, 68] : [17, 34, 51]));
    expect(measuredContrast(dark, [34, 51, 68, 1], 1)).toBeLessThan(1.8);
    const light = pixels(400, (at) => (at % 10 === 0 ? [255, 255, 255] : [17, 34, 51]));
    expect(measuredContrast(light, [255, 255, 255, 1], 1)).toBeGreaterThan(10);
    const photo = pixels(400, (at) => [(at * 53) % 256, (at * 97) % 256, (at * 31) % 256]);
    expect(measuredContrast(photo, [255, 255, 255, 1], 1)).toBeUndefined();
  });

  it("tell letters that something covers from thin ones that show", () => {
    const white = [255, 255, 255, 1] as const;
    const over = (ink: number[]) => pixels(1000, (at) => (at % 100 === 0 ? ink : [32, 48, 80]));
    expect(anyInk(over([32, 48, 80]), white, 1)).toBe(false);
    // One in a hundred, and only half of the way to their color.
    expect(anyInk(over([150, 160, 175]), white, 1)).toBe(true);
    // A gradient has no letters on it, and in the color of the letters nobody can tell.
    expect(
      anyInk(
        pixels(1000, (at) => [20 + at / 25, 40, 60]),
        white,
        1,
      ),
    ).toBe(false);
    expect(
      anyInk(
        pixels(1000, () => [250, 250, 250]),
        white,
        1,
      ),
    ).toBeUndefined();
  });

  it("tell a color or a gradient from a picture with something on it", () => {
    expect(
      isFlat(
        pixels(100, () => [10, 20, 30]),
        10,
        10,
      ),
    ).toBe(true);
    expect(
      isFlat(
        pixels(100, (at) => [at % 10, 0, Math.floor(at / 10)]),
        10,
        10,
      ),
    ).toBe(true);
    expect(
      isFlat(
        pixels(100, (at) => (at === 55 ? [200, 0, 0] : [0, 0, 0])),
        10,
        10,
      ),
    ).toBe(false);
  });
});
