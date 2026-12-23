import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BUILT_IN_EFFECTS, BUILT_IN_TRANSITIONS } from "@animaquill/schema";
import {
  EFFECT_ROWS,
  differenceOf,
  effectSheet,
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
