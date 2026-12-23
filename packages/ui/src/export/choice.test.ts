import { createProject } from "@animaquill/schema";
import { buildRenderPlan, outputSize, ProjectStore } from "@animaquill/core";
import { describe, expect, it } from "vitest";
import {
  bitrateOf,
  cardFor,
  cardsOf,
  changesShape,
  cleanFileName,
  encodable,
  estimatedBytes,
  firstChoice,
  isQualityChoice,
  isRate,
  lengthText,
  planOfOutput,
  rateOf,
  ratesFor,
  resolutionsFor,
  sizeText,
  type ExportChoice,
  type Format,
} from "./choice.ts";

const WIDE = { id: "wide", name: "横屏", width: 1920, height: 1080, fps: "30" } as Format;
const TALL = { id: "tall", name: "竖屏", width: 1080, height: 1920, fps: "30" } as Format;

const choiceOf = (changes: Partial<ExportChoice> = {}): ExportChoice => ({
  ...(firstChoice([WIDE]) as ExportChoice),
  ...changes,
});

describe("the cards of a project", () => {
  it("start with the project as it is, and have what else it is good for", () => {
    const cards = cardsOf([WIDE]);
    expect(cards.map(({ preset }) => preset)).toEqual([
      "project",
      "4k",
      "vertical",
      "portrait",
      "square",
    ]);
    expect(cards[1]).toMatchObject({ width: 3840, height: 2160 });
    expect(cards[2]).toMatchObject({ width: 1080, height: 1920 });
  });

  it("offer the versions people made, and no cut-out of the same shape", () => {
    const cards = cardsOf([WIDE, TALL]);
    expect(cards.map(({ id }) => id)).toEqual([
      "format:wide",
      "format:tall",
      "preset:4k",
      "preset:portrait",
      "preset:square",
    ]);
  });

  it("know which of them a choice is, or none once something else is set", () => {
    const cards = cardsOf([WIDE]);
    expect(cardFor(cards, choiceOf())?.id).toBe("format:wide");
    expect(cardFor(cards, choiceOf({ width: 1080, height: 1920 }))?.id).toBe("preset:vertical");
    expect(cardFor(cards, choiceOf({ width: 1000, height: 700 }))).toBeUndefined();
  });

  it("offer a small project its larger sizes of the same shape", () => {
    const small = { ...WIDE, width: 640, height: 360 };
    expect(cardsOf([small]).slice(0, 3)).toMatchObject([
      { width: 640, height: 360 },
      { width: 1920, height: 1080 },
      { width: 3840, height: 2160 },
    ]);
  });
});

describe("the size and the rate", () => {
  it("are those of the project first, with even sides for the encoder", () => {
    expect(firstChoice([{ ...WIDE, width: 1921, height: 1081 }])).toMatchObject({
      width: 1922,
      height: 1082,
      fps: "30",
      loudness: true,
    });
    expect(firstChoice([])).toBeUndefined();
  });

  it("keep the shape in every resolution", () => {
    const sizes = resolutionsFor({ width: 1080, height: 1920 });
    expect(sizes).toContainEqual({ width: 720, height: 1280 });
    expect(sizes).toContainEqual({ width: 2160, height: 3840 });
    for (const size of sizes) expect(changesShape(TALL, size)).toBe(false);
    expect(resolutionsFor({ width: 1000, height: 500 })).toContainEqual({
      width: 1000,
      height: 500,
    });
  });

  it("have the rate of the project among the common ones, once", () => {
    expect(ratesFor("30")).toEqual(["24", "25", "30", "50", "60"]);
    expect(ratesFor("30000/1001")).toEqual(["24", "25", "30000/1001", "30", "50", "60"]);
    expect(rateOf("30000/1001")).toBeCloseTo(29.97, 2);
  });

  it("take nothing that is no size or rate, as what was kept may say", () => {
    expect([undefined, "", "0", "abc", "30/0", "500"].some(isRate)).toBe(false);
    expect(isRate("24000/1001")).toBe(true);
    expect(encodable(Number.NaN, 100)).toBeUndefined();
    expect(encodable(100_000, 100)).toBeUndefined();
    expect(encodable(101, 99)).toEqual({ width: 102, height: 100 });
    expect([0, 1000, "best", null].some(isQualityChoice)).toBe(false);
    expect(isQualityChoice(12) && isQualityChoice("high")).toBe(true);
  });
});

describe("the plan of an output", () => {
  const store = ProjectStore.create(createProject({ name: "a", format: WIDE }));
  const plan = buildRenderPlan(store.getState(), "main");
  if (!plan) throw new Error("no plan");

  it("has as many pixels as were chosen, whichever fit", () => {
    for (const fit of ["crop", "bars", "blur"] as const) {
      const size = { width: 1080, height: 1920 };
      expect(outputSize(planOfOutput(plan, choiceOf({ ...size, fit })))).toEqual(size);
    }
  });

  it("has scenes run at the rate that was chosen", () => {
    expect(planOfOutput(plan, choiceOf({ fps: "60000/1001" })).scenes.fps).toEqual({
      num: 60_000,
      den: 1001,
    });
  });
});

describe("how large a file gets", () => {
  const video = { seconds: 60, fps: 30, soundBitrate: 192_000, keyEverySeconds: 2 };

  it("is the bitrate at most before anything was encoded", () => {
    const bytes = estimatedBytes({ ...video, bitrate: 12_000_000 });
    expect(bytes / 1e6).toBeGreaterThan(90);
    expect(bytes / 1e6).toBeLessThan(97);
  });

  it("follows the samples, which plain pictures make far smaller", () => {
    const samples = { key: 40_000, delta: 1000 };
    const bytes = estimatedBytes({ ...video, bitrate: 12_000_000, samples });
    // 30 key frames, 1770 others, and the sound.
    expect(bytes / 1e6).toBeCloseTo(1.2 + 1.77 + 1.44 + 0.05, 1);
  });

  it("never says more than the encoder is allowed", () => {
    const samples = { key: 5_000_000, delta: 5_000_000 };
    const most = estimatedBytes({ ...video, bitrate: 12_000_000 });
    expect(estimatedBytes({ ...video, bitrate: 12_000_000, samples })).toBe(most);
  });

  it("takes megabits people typed, within reason", () => {
    expect(bitrateOf(choiceOf({ quality: 8 }))).toBe(8_000_000);
    expect(bitrateOf(choiceOf({ quality: 100_000 }))).toBe(200_000_000);
    expect(bitrateOf(choiceOf({ quality: "high" }))).toBeGreaterThan(
      bitrateOf(choiceOf({ quality: "small" })),
    );
  });
});

describe("words for people", () => {
  it("say sizes and lengths short", () => {
    expect([500, 640_000, 8_640_000, 86_400_000, 1_240_000_000].map(sizeText)).toEqual([
      "1 KB",
      "640 KB",
      "8.6 MB",
      "86 MB",
      "1.2 GB",
    ]);
    expect([4, 92.4, 3723].map(lengthText)).toEqual(["0:04", "1:32", "1:02:03"]);
  });

  it("make a file name of whatever people type", () => {
    expect(cleanFileName(' 我的/片子:"终版" .mp4 ')).toBe("我的 片子 终版");
    expect(cleanFileName("a".repeat(300))).toHaveLength(80);
    expect(cleanFileName("///")).toBe("");
  });
});
