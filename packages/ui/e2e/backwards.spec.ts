import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { encodeIn, hashOf } from "./proxy-support.ts";
import { canCapture, compositor, expect, goTo, test } from "./scene-support.ts";
import {
  BARS,
  MOVING,
  SHAPE,
  brightness,
  clapAndTone,
  exported,
  folderOf,
  numberInPreview,
  middlesOf,
  numberOf,
  open,
  soundOf,
} from "./speed-support.ts";

/** Clips that play backwards and clips that stand still, in the preview and in what goes out. */

test.use({ withProject: false });

const FIXTURES = new URL("./fixtures/numbered/", import.meta.url);
/** Their frames have nine bars, the first one the highest. */
const FIXTURE_BARS = Array.from(
  { length: 9 },
  (_, bit) => [Math.round(((bit + 0.5) * 640) / 9), 180] as const,
);
const fixtureNumber = (bars: readonly number[]) =>
  bars.reduce((sum, level) => sum * 2 + (level > 127 ? 1 : 0), 0);

const film = (bytes: Buffer, duration: string, shape = SHAPE) => ({
  assets: {
    film: {
      name: "数字.mp4",
      kind: "video",
      path: "assets/film.mp4",
      storage: "git",
      hash: hashOf(bytes),
      info: { ...shape, fps: "30", duration },
    },
  },
  files: { "assets/film.mp4": bytes },
});
const clip = (id: string, start: string, duration: string, more: object = {}) => {
  const source = { kind: "video", media: { asset: "film" } };
  return { id, start, duration, source, ...more };
};
const reverse = (...clips: string[]) => ({
  type: "clip.setSpeed",
  params: { clips, reverse: true },
});

/** The number each frame of the exported file shows. */
const numbersIn = async (page: Page, file: Buffer, isFixture = false) =>
  (await brightness(page, file, isFixture ? FIXTURE_BARS : BARS)).map(
    isFixture ? fixtureNumber : numberOf,
  );

for (const gop of [1, 30, 250]) {
  test(`every frame of a video comes backwards, with a key frame every ${gop}`, async ({
    page,
  }) => {
    test.setTimeout(150_000);
    const bytes = readFileSync(new URL(`h264-${gop}.mp4`, FIXTURES));
    const shape = { width: 144, height: 80, fps: 30 };
    const made = {
      ...film(bytes, "10", shape),
      clips: [clip("film", "0", "8", { offset: "1" })],
    };
    await open(page, folderOf({ ...made, commands: [reverse("film")] }));
    const back = await numbersIn(page, await exported(page), true);
    expect(back.slice(0, 240)).toEqual(Array.from({ length: 240 }, (_, frame) => 269 - frame));
  });
}

test("backwards twice is what it was, and the preview shows what the export has", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const bytes = await encodeIn(page, SHAPE, 90);
  const made = { ...film(bytes, "3"), clips: [clip("film", "0", "2", { offset: "0.5" })] };
  await open(page, folderOf({ ...made, commands: [reverse("film")] }));
  // To and fro, and a step at a time.
  for (const frame of [0, 1, 2, 40, 39, 38, 37, 36, 59, 10]) {
    await goTo(page, `0:0${Math.floor(frame / 30)}/${String(frame % 30).padStart(2, "0")}`);
    await expect.poll(() => numberInPreview(page)).toBe(74 - frame);
  }
  const back = await numbersIn(page, await exported(page));
  expect(back.slice(0, 60)).toEqual(Array.from({ length: 60 }, (_, frame) => 74 - frame));

  const twice = [
    reverse("film"),
    { type: "clip.setSpeed", params: { clips: ["film"], reverse: false } },
  ];
  await open(page, folderOf({ ...made, commands: twice }));
  const again = await numbersIn(page, await exported(page));
  expect(again.slice(0, 60)).toEqual(Array.from({ length: 60 }, (_, frame) => 15 + frame));
});

/** Which part of the picture, of 640 × 360, is lit: what of its middle row and of its middle column. */
const CROSS = [
  ...Array.from({ length: 640 }, (_, x) => [x, 180] as const),
  ...Array.from({ length: 360 }, (_, y) => [320, y] as const),
];
const litIn = (levels: readonly number[]) =>
  [levels.slice(0, 640), levels.slice(640)].flatMap((line) => [
    line.findIndex((level) => level > 127),
    line.findLastIndex((level) => level > 127) + 1,
  ]);

test("a large video of a fixed size is as large backwards, in the preview and in the export", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const shape = { width: 1920, height: 1080, fps: 30 };
  const bytes = await encodeIn(page, shape, 30, {
    codec: "avc1.640028",
    look: { colour: "#ffffff" },
  });
  const properties = { fit: "fixed", "transform.scale": 0.3 };
  const made = { ...film(bytes, "1", shape), clips: [clip("film", "0", "1", { properties })] };
  // 0.3 of the 1920 × 1080 of the picture, in the middle, on a stage of a third of that.
  const wanted = [224, 416, 126, 234];
  const isThere = (lit: readonly number[]) =>
    lit.every((edge, index) => Math.abs(edge - (wanted[index] ?? 0)) <= 1);
  await open(page, folderOf({ ...made, commands: [reverse("film")] }));
  await goTo(page, "0:00/15");
  const picture = await compositor(page);
  const litInPreview = async () =>
    litIn(
      await picture.evaluate((places) => {
        const canvas = document.querySelector("canvas");
        if (!canvas) return [];
        const small = new OffscreenCanvas(640, 360);
        const context = small.getContext("2d") as OffscreenCanvasRenderingContext2D;
        context.drawImage(canvas, 0, 0, 640, 360);
        const { data } = context.getImageData(0, 0, 640, 360);
        return places.map(([x = 0, y = 0]) => data[(y * 640 + x) * 4] ?? 0);
      }, CROSS),
    );
  await expect.poll(async () => isThere(await litInPreview())).toBe(true);
  const frames = await brightness(page, await exported(page), CROSS);
  const lit = litIn(frames[15] ?? []);
  expect(isThere(lit), String(lit)).toBe(true);
});

test("a picture that moves shows each frame for as long backwards", async ({ page }) => {
  test.setTimeout(150_000);
  const bytes = readFileSync(new URL("./fixtures/moving.gif", import.meta.url));
  const made = {
    assets: {
      moving: {
        name: "动图.gif",
        kind: "image",
        path: "assets/moving.gif",
        storage: "git",
        hash: hashOf(bytes),
        info: { width: 64, height: 36, duration: "1" },
      },
    },
    files: { "assets/moving.gif": bytes },
    clips: [
      {
        id: "moving",
        start: "0",
        duration: "1",
        source: { kind: "image", media: { asset: "moving" } },
      },
    ],
  };
  const isRed = async () =>
    (await brightness(page, await exported(page), [[320, 180]]))
      .slice(0, 30)
      .map(([red = 0]) => red > 127);
  await open(page, folderOf(made));
  const own = await isRed();
  expect(new Set(own).size).toBe(2);
  await open(page, folderOf({ ...made, commands: [reverse("moving")] }));
  expect(await isRed()).toEqual(own.toReversed());
});

test("a join next to a clip that plays backwards goes on with its frames", async ({ page }) => {
  test.setTimeout(150_000);
  const bytes = await encodeIn(page, SHAPE, 90);
  const made = {
    ...film(bytes, "3"),
    clips: [clip("one", "0", "1", { offset: "1" }), clip("two", "1", "1", { offset: "1" })],
  };
  const join = {
    type: "join.add",
    params: { from: "one", to: "two", type: "fade", duration: "0.4" },
  };
  await open(page, folderOf({ ...made, commands: [reverse("one", "two"), join] }));
  const seen = await numbersIn(page, await exported(page));
  expect(seen.slice(0, 20)).toEqual(Array.from({ length: 20 }, (_, frame) => 59 - frame));
  expect(seen.slice(37, 60)).toEqual(Array.from({ length: 23 }, (_, frame) => 52 - frame));
});

test("a still is the frame that showed, for as long as it stands, and then it goes on", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const bytes = await encodeIn(page, SHAPE, 90);
  const places = Array.from({ length: 160 }, (_, x) => [x * 4, 180] as const);
  for (const backwards of [false, true]) {
    const turn = backwards ? [reverse("film")] : [];
    const made = { ...film(bytes, "3"), clips: [clip("film", "0", "2")] };
    await open(page, folderOf({ ...made, commands: turn }));
    const before = await brightness(page, await exported(page), places);
    const freeze = {
      type: "clip.freeze",
      params: { clip: "film", at: "0.7", duration: "1", id: "still" },
    };
    await open(page, folderOf({ ...made, commands: [...turn, freeze] }));
    const at = (frame: number) => (backwards ? 59 - frame : frame);
    // The preview has the very pixels of the frame that showed there.
    await goTo(page, "0:01/00");
    await expect.poll(() => numberInPreview(page)).toBe(at(21));
    const file = await exported(page);
    const numbers = await numbersIn(page, file);
    expect(numbers.slice(0, 90)).toEqual([
      ...Array.from({ length: 21 }, (_, frame) => at(frame)),
      ...Array.from({ length: 30 }, () => at(21)),
      ...Array.from({ length: 39 }, (_, frame) => at(21 + frame)),
    ]);
    // An encoder makes a little of each frame its own.
    const after = await brightness(page, file, places);
    const off = (after[35] ?? []).map((level, x) => Math.abs(level - (before[21]?.[x] ?? 0)));
    expect(Math.max(...off)).toBeLessThan(8);
  }
});

test("a narration a quarter faster, a video backwards and a still in it, all in one", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const bytes = await encodeIn(page, SHAPE, 90);
  const tone = clapAndTone();
  const { assets, files } = film(bytes, "3");
  const folder = folderOf({
    clips: [clip("film", "0", "2")],
    sound: [
      {
        id: "voice",
        start: "0",
        duration: "3",
        source: { kind: "audio", media: { asset: "tone" } },
      },
    ],
    assets: {
      ...assets,
      tone: {
        name: "声音.wav",
        kind: "audio",
        path: "assets/tone.wav",
        storage: "git",
        hash: hashOf(tone),
        info: { duration: "3" },
      },
    },
    files: { ...files, "assets/tone.wav": tone },
    commands: [
      { type: "clip.setSpeed", params: { clips: ["voice"], speed: 1.25 } },
      reverse("film"),
      { type: "clip.freeze", params: { clip: "film", at: "1", duration: "3" } },
    ],
  });
  await open(page, folder);
  const wanted = (frame: number) => 59 - (frame < 30 ? frame : frame < 120 ? 30 : frame - 90);
  for (const frame of [5, 29, 30, 100, 119, 120, 121, 149]) {
    await goTo(page, `0:0${Math.floor(frame / 30)}/${String(frame % 30).padStart(2, "0")}`);
    await expect.poll(() => numberInPreview(page), `frame ${frame}`).toBe(wanted(frame));
  }
  const file = await exported(page);
  const numbers = await numbersIn(page, file);
  expect(numbers.slice(0, 150)).toEqual(Array.from({ length: 150 }, (_, frame) => wanted(frame)));
  const { rate, samples } = await soundOf(page, file);
  const onset = samples.findIndex((value) => Math.abs(value) > 0.1) / rate;
  expect(Math.abs(onset - 0.8)).toBeLessThan(0.03);
});

test.describe("a scene that plays backwards", () => {
  test.skip(!canCapture, "needs a browser that can capture");

  const made = {
    clips: [
      {
        id: "scene",
        start: "0",
        duration: "2",
        source: { kind: "scene", scene: "a" },
        properties: {
          "param.x": {
            keys: [
              { time: "0", value: 0, interp: "bezier", out: [0.4, 0] },
              { time: "2", value: 900, in: [0.6, 1] },
            ],
          },
        },
      },
    ],
    scene: MOVING,
  };

  test("has every frame it has forwards, also of code that keeps count", async ({ page }) => {
    test.setTimeout(240_000);
    await open(page, folderOf(made), true);
    const own = await middlesOf(page, await exported(page));
    await open(page, folderOf({ ...made, commands: [reverse("scene")] }), true);
    const back = await middlesOf(page, await exported(page));
    expect(back.length).toBe(own.length);
    for (let frame = 0; frame < 60; frame += 1) {
      const off = [0, 1, 2].map((at) =>
        Math.abs((back[frame]?.[at] ?? 0) - (own[59 - frame]?.[at] ?? NaN)),
      );
      expect(Math.max(...off), `frame ${frame}`).toBeLessThan(1.5);
    }
  });

  test("goes on while it plays, one frame of it after the other", async ({ page }) => {
    // On a busy machine it takes seconds until there are any, and then they come.
    const clips = made.clips.map((each) => ({ ...each, duration: "5" }));
    await open(page, folderOf({ ...made, clips, commands: [reverse("scene")] }), true);
    await goTo(page, "0:00/00");
    const picture = await compositor(page);
    const middle = () =>
      picture.evaluate(() => {
        const canvas = document.querySelector("canvas");
        if (!canvas) return -1;
        const small = new OffscreenCanvas(640, 360);
        const context = small.getContext("2d") as OffscreenCanvasRenderingContext2D;
        context.drawImage(canvas, 0, 0, 640, 360);
        const { data } = context.getImageData(0, 180, 640, 1);
        return Array.from({ length: 640 }, (_, x) => x).find((x) => (data[x * 4] ?? 0) > 128) ?? -1;
      });
    await expect.poll(middle).toBeGreaterThan(200);
    const seen = new Set<number>();
    await page.keyboard.press("Space");
    const until = Date.now() + 4900;
    while (Date.now() < until && seen.size < 30) seen.add(await middle());
    await page.keyboard.press("Space");
    expect(seen.size).toBeGreaterThan(10);
  });
});
