import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { RenderLayer } from "@animaquill/core";
import { BUILT_IN_EFFECTS, BUILT_IN_TRANSITIONS } from "@animaquill/schema";
import {
  EFFECT_ROWS,
  colorsOf,
  differenceOf,
  effectSheet,
  isForText,
  planOf,
  sampleLayer,
  sheetOf,
  still,
  transitionPlan,
  transitionSheet,
  withEffects,
  type Moment,
} from "./looks-support.ts";
import { expect, test } from "./support.ts";

/**
 * What each transition and effect looks like: small pictures of a few points of it next to those
 * that people looked at and agreed on, in fixtures/looks. When one is meant to look different, run
 * this with AQ_LOOKS=<folder>, which writes the new ones there, look at them, and take them over.
 */

const FIXTURES = join(import.meta.dirname, "fixtures/looks");
const WRITE = process.env["AQ_LOOKS"];
const CELL = 96;
const COLUMNS = 5;
/** Graphics cards and browsers round differently, which nobody sees; another picture is far more. */
const SAME = 2.5;

test.setTimeout(300_000);

const transitions = Object.keys(BUILT_IN_TRANSITIONS.picture);
const effects = Object.entries(BUILT_IN_EFFECTS)
  .filter(([, { media }]) => media.includes("picture"))
  .map(([type]) => type);

/** The effects that were there before these pictures, whose numbers effects.spec.ts checks. */
const BY_NUMBERS = ["brightness", "contrast", "saturation", "temperature", "blur", "crop", "lut"];

test("every effect has pictures, or is checked by its numbers", () => {
  expect([...Object.keys(EFFECT_ROWS), ...BY_NUMBERS].toSorted()).toEqual(effects.toSorted());
});

const sheets = [
  ...transitions.map((type) => [`transition-${type}`, () => transitionSheet(type)] as const),
  ...Object.keys(EFFECT_ROWS).map((type) => [`effect-${type}`, () => effectSheet(type)] as const),
];
/** Many on one page, as opening one takes far longer than the pictures of any of them. */
const AT_ONCE = 10;
for (let first = 0; first < sheets.length; first += AT_ONCE) {
  const some = sheets.slice(first, first + AT_ONCE);
  test(`pictures ${first + 1} to ${first + some.length} look as agreed`, async ({ page }) => {
    for (const [name, sheet] of some) {
      const made = await sheetOf(page, sheet(), COLUMNS, CELL);
      writeFileSync(test.info().outputPath(`${name}.png`), made);
      if (WRITE) {
        mkdirSync(WRITE, { recursive: true });
        writeFileSync(join(WRITE, `${name}.png`), made);
        continue;
      }
      const file = join(FIXTURES, `${name}.png`);
      expect.soft(existsSync(file), `no picture of ${name} to compare with`).toBe(true);
      if (!existsSync(file)) continue;
      const cells = await differenceOf(page, made, readFileSync(file), COLUMNS, CELL);
      const apart = `${name}: ${JSON.stringify(cells.map(Math.round))}`;
      expect.soft(Math.max(...cells), apart).toBeLessThan(SAME);
    }
  });
}

/** Whole pictures of moments, one to a row, to compare them pixel by pixel. */
const whole = (page: Parameters<typeof sheetOf>[0], moments: readonly Moment[]) =>
  sheetOf(page, moments, moments.length, 480);

test("transitions begin with the side before and end with the side after, whole", async ({
  page,
}) => {
  const { layers } = transitionPlan("fade", "join");
  const sides = layers.map((layer) => ({
    plan: planOf([{ ...layer, start: 0, end: 4 }], [], [960, 540]),
    seconds: 1,
  }));
  const [from, to] = [await whole(page, sides.slice(0, 1)), await whole(page, sides.slice(1))];
  for (const type of transitions) {
    const spec = BUILT_IN_TRANSITIONS.picture[type];
    if (!spec?.uses.includes("join")) continue;
    const plan = transitionPlan(type, "join", { size: [960, 540] });
    const start = await whole(page, [{ plan, seconds: 1 }]);
    const end = await whole(page, [{ plan, seconds: 3 - 1e-6 }]);
    expect((await differenceOf(page, start, from, 1, 480))[0], `${type} at 0`).toBeLessThan(0.6);
    expect((await differenceOf(page, end, to, 1, 480))[0], `${type} at 1`).toBeLessThan(0.6);
  }
});

/** What a transition at the edge of a clip shows next to nothing of the clip, and all of it. */
async function aroundEdge(
  page: Parameters<typeof sheetOf>[0],
  type: string,
  use: "enter" | "exit",
) {
  const base = transitionPlan(type, use, { size: [960, 540] });
  const [behind, clip] = base.layers as [RenderLayer, RenderLayer];
  const dressed = withEffects(clip, [
    { type: "shadow", values: { opacity: 0.8, distance: 60, angle: 150, blur: 0 } },
  ]);
  const { enter: _enter, exit: _exit, ...whenThere } = dressed;
  const at = (layers: readonly RenderLayer[], progress: number) =>
    whole(page, [{ plan: { ...base, layers: [...layers] }, seconds: 1 + 2 * progress }]);
  const apart = async (one: Buffer, other: Buffer) =>
    (await differenceOf(page, one, other, 1, 480))[0] ?? 255;
  const without = await at([behind], 0.5);
  const full = await at([behind, whenThere], 0.5);
  const all = await apart(full, without);
  return {
    /** How much of the clip shows, as a share of all of it. */
    shows: async (progress: number) =>
      (await apart(await at([behind, dressed], progress), without)) / all,
    /** How far it is from all of the clip, on the same scale. */
    lacks: async (progress: number) =>
      (await apart(await at([behind, dressed], progress), full)) / all,
  };
}

test("a small clip shows for most of the time it comes in and goes out, with its shadow", async ({
  page,
}) => {
  // A push goes in from outside of the picture, and a dip has its color all over it. Those of texts
  // do nothing to a picture.
  const types = transitions.filter(
    (type) =>
      BUILT_IN_TRANSITIONS.picture[type]?.uses.includes("enter") &&
      !["push", "dip"].includes(type) &&
      !isForText(type),
  );
  for (const type of types) {
    const enter = await aroundEdge(page, type, "enter");
    expect.soft(await enter.shows(0), `${type} in at 0`).toBeLessThan(0.01);
    expect.soft(await enter.shows(0.3), `${type} in at 0.3`).toBeGreaterThan(0.08);
    expect.soft(await enter.lacks(0.99999), `${type} in at 1`).toBeLessThan(0.02);
    const exit = await aroundEdge(page, type, "exit");
    expect.soft(await exit.lacks(0), `${type} out at 0`).toBeLessThan(0.02);
    expect.soft(await exit.shows(0.7), `${type} out at 0.7`).toBeGreaterThan(0.08);
    expect.soft(await exit.shows(0.99999), `${type} out at 1`).toBeLessThan(0.01);
  }
});

test("a cut-out that moves is there once, with nothing at the edges of the picture", async ({
  page,
}) => {
  const channels = { "transform.width": still(500), "transform.height": still(500) };
  const [behind] = transitionPlan("fade", "enter").layers as [RenderLayer];
  const paper = await whole(page, [{ plan: planOf([behind], [], [960, 540]), seconds: 2 }]);
  const edges = [0.004, 0.03, 0.97, 0.995].flatMap((x) =>
    [0.3, 0.45, 0.6, 0.75].map((y) => [x, y] as const),
  );
  const wanted = await colorsOf(page, paper, edges);
  for (const [type, values, points] of [
    ["zoom", { way: "in" }, [0.55, 0.7, 0.9]],
    ["zoom", { way: "out" }, [0.1, 0.3, 0.45]],
    ["spin", {}, [0.1, 0.5, 0.9]],
    ["whip", {}, [0.5]],
  ] as const) {
    const base = transitionPlan(type, "join", { values, size: [960, 540] });
    const cats = base.layers.map((layer) => ({
      ...sampleLayer(layer.id, "sticker", layer.start, layer.end, { shows: layer.shows! }),
      channels: channels as unknown as RenderLayer["channels"],
    }));
    const plan = { ...base, layers: [behind, ...cats] };
    for (const point of points) {
      const made = await whole(page, [{ plan, seconds: 1 + 2 * point }]);
      const found = await colorsOf(page, made, edges);
      const most = Math.max(
        ...found.flatMap((color, at) =>
          color.map((part, index) => Math.abs(part - (wanted[at]?.[index] ?? 255))),
        ),
      );
      expect.soft(most, `${type} ${JSON.stringify(values)} at ${point}`).toBeLessThan(6);
    }
  }
});

test("a green screen goes with its shade, and gray, white, black and skin stay", async ({
  page,
}) => {
  const behind = "#ff00ff";
  const keyed = (color: string, values: Readonly<Record<string, unknown>>): Moment => ({
    plan: planOf(
      [
        withEffects(sampleLayer("c", "landscape", 0, 5, { source: { kind: "color", color } }), [
          { type: "chroma-key", values },
        ]),
      ],
      [],
      [96, 54],
      behind,
    ),
    seconds: 1,
  });
  const partsOf = (color: string) =>
    [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16));
  // Screens as people film them, pale and dark, and a pure one.
  for (const [screen, shades] of [
    ["#4bae5a", ["#4bae5a", "#2f6b3d", "#276438", "#61c56d"]],
    ["#2f6fb0", ["#2f6fb0", "#1f4c7a", "#3b86d2"]],
    ["#00b140", ["#00b140", "#007a2c", "#12d152"]],
  ] as const) {
    const values = { color: screen, tolerance: 0.35 };
    const kept = ["#c7c7cc", "#ffffff", "#000000", "#38302c", "#808080", "#e6ae8d"];
    const colors = [...shades, ...kept];
    const made = await sheetOf(
      page,
      colors.map((color) => keyed(color, values)),
      1,
      96,
    );
    const found = await colorsOf(
      page,
      made,
      colors.map((_, index) => [0.5, (index + 0.5) / colors.length] as const),
    );
    colors.forEach((color, index) => {
      const goes = (shades as readonly string[]).includes(color);
      const wanted = partsOf(goes ? behind : color);
      const apart = Math.max(
        ...wanted.map((part, at) => Math.abs(part - (found[index]?.[at] ?? 999))),
      );
      expect.soft(apart, `${color} on ${screen}`).toBeLessThan(goes ? 8 : 4);
    });
  }
});

/** Everything on one clip that is turned, cut, half clear and mixed with what is below. */
const together: readonly Moment[] = [
  ["pixelate", "multiply"],
  ["glitch", "screen"],
  ["shape", "softLight"],
  ["blur", "normal"],
].map(([type, blend]) => {
  const dressed = withEffects(
    sampleLayer("b", "landscape", 2, 4, {
      shows: { from: 0, to: 4 },
      channels: {
        "transform.scale": still(0.6),
        "transform.rotation": still(20),
        opacity: still(0.8),
        blend: still(blend),
      } as never,
    }),
    [
      { type: "crop", values: { left: 0.1, top: 0.1 } },
      { type: "tones", values: { shadows: 0.6 } },
      { type: "round", values: { radius: 90 } },
      { type: "grain", values: { amount: 0.4 } },
      { type: "shadow", values: { opacity: 0.8, distance: 40 } },
      { type: "aberration", values: { amount: 12 } },
    ],
  );
  const base = transitionPlan(type as string, "join", { size: [960, 540] });
  const [first] = base.layers;
  const plan = planOf(
    [sampleLayer("page", "lesson", 0, 5), first!, dressed],
    base.joins,
    [960, 540],
  );
  return { plan, seconds: 2.3 };
});

test("transitions and effects on turned, cut and mixed clips are the same in any order", async ({
  page,
}) => {
  const once = await sheetOf(page, together, 2, 480);
  writeFileSync(test.info().outputPath("together.png"), once);
  // Drawn after others, and backwards, each moment is what it was: nothing is left over.
  for (const moment of together.toReversed()) {
    const first = await sheetOf(page, [moment], 1, 480);
    const others = [1.2, 2.9].map((seconds) => ({ ...moment, seconds }));
    await sheetOf(page, others, 2, 96);
    const again = await sheetOf(page, [moment], 1, 480);
    expect((await differenceOf(page, first, again, 1, 480))[0]).toBe(0);
  }
  const twice = await sheetOf(page, together, 2, 480);
  expect(Math.max(...(await differenceOf(page, once, twice, 2, 480)))).toBe(0);
});
