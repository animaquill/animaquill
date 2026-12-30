import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { encodeIn, hashOf } from "./proxy-support.ts";
import { field, typeInto } from "./property-helpers.ts";
import { canCapture, clickFirstClip, compositor, expect, goTo, test } from "./scene-support.ts";
import { content, previewAtFullSize, showTab } from "./support.ts";
import {
  BARS,
  FIXTURE_BARS,
  MOVING,
  SHAPE,
  brightness,
  clapAndTone,
  exported,
  fixtureNumber,
  folderOf,
  levelsInPreview,
  numberInPreview,
  middlesOf,
  numberOf,
  open,
  soundOf,
} from "./speed-support.ts";

/** Clips that play backwards and clips that stand still, in the preview and in what goes out. */

test.use({ withProject: false });

const FIXTURES = new URL("./fixtures/numbered/", import.meta.url);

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

/** What the page of the preview did, see `watch`. */
interface Watched {
  /** The start of each frame that a decoder got, in the order it got them. */
  given: number[];
  /** The size of each picture that was made of a frame. */
  made: string[];
  /** What decoded frames say about their format. */
  formats: Set<string | null>;
}

/** Notes what is decoded and copied. `onCard` has frames say as little as those of a graphics card. */
const watch = (page: Page, { onCard = false } = {}) =>
  page.context().addInitScript((hidden) => {
    const watched: Watched = { given: [], made: [], formats: new Set() };
    Object.assign(window, { watched });
    const { decode } = VideoDecoder.prototype;
    VideoDecoder.prototype.decode = function (chunk) {
      watched.given.push(chunk.timestamp);
      return decode.call(this, chunk);
    };
    const { transferToImageBitmap } = OffscreenCanvas.prototype;
    OffscreenCanvas.prototype.transferToImageBitmap = function (this: OffscreenCanvas) {
      watched.made.push(`${this.width}x${this.height}`);
      return transferToImageBitmap.call(this);
    };
    const format = Object.getOwnPropertyDescriptor(VideoFrame.prototype, "format")?.get;
    Object.defineProperty(VideoFrame.prototype, "format", {
      get(this: VideoFrame) {
        const told: string | null = hidden ? null : format?.call(this);
        watched.formats.add(told);
        return told;
      },
    });
  }, onCard);

const watchedIn = async (page: Page) => {
  const picture = await compositor(page);
  const read = () =>
    picture.evaluate(() => {
      const { given, made, formats } = (window as unknown as { watched: Watched }).watched;
      return { given, made, formats: [...formats] };
    });
  /** What there is once nothing more happens. */
  const settled = async () => {
    for (let before = -1; ;) {
      const now = await read();
      if (now.given.length + now.made.length === before) return now;
      before = now.given.length + now.made.length;
      await page.waitForTimeout(1000);
    }
  };
  return { read, settled };
};

/**
 * Has the clip at the start read once more, coming back from somewhere else. What there was before
 * can be larger than it has to be at another quality, and stays then. Says how many frames a decoder
 * had got when it came back: none of those is there any more.
 */
const readAgain = async (page: Page, elsewhere: string) => {
  const { settled } = await watchedIn(page);
  await goTo(page, elsewhere);
  const { given } = await settled();
  await goTo(page, "0:00/00");
  await settled();
  return given.length;
};

/** Frames that a decoder got again, of those it got since there were so many. */
const repeatedSince = (given: readonly number[], count: number) => {
  const [before, after] = [given.slice(0, count), given.slice(count)];
  return after.filter((at, index) => before.includes(at) || after.indexOf(at) < index);
};

/** The width of the picture, and how many pixels in a row are neither black nor white, at most. */
const softest = async (page: Page) =>
  (await compositor(page)).evaluate(() => {
    const canvas = document.querySelector("canvas") as HTMLCanvasElement;
    const copy = new OffscreenCanvas(canvas.width, 1);
    const context = copy.getContext("2d") as OffscreenCanvasRenderingContext2D;
    context.drawImage(canvas, 0, -Math.floor(canvas.height / 2));
    const { data } = context.getImageData(0, 0, canvas.width, 1);
    let [most, inARow] = [0, 0];
    for (let at = 0; at < data.length; at += 4) {
      const level = data[at] ?? 0;
      inARow = level > 30 && level < 225 ? inARow + 1 : 0;
      most = Math.max(most, inARow);
    }
    return { width: canvas.width, most };
  });

const chooseQuality = async (page: Page, name: RegExp) => {
  await content(page, "preview").getByRole("button", { name: "预览画质" }).click();
  await page.getByRole("radio", { name }).click();
  await page.keyboard.press("Escape");
};

/** Opens a film that fills the picture, whose key frames are further apart than there is room for. */
const openFarApart = async (page: Page, seconds: number) => {
  const shape = { width: 1920, height: 1080, fps: 30 };
  // The encoder puts in key frames of its own for such bars: the most from one to the next are 64.
  // As large as they are in the file there is room for half of those.
  const frames = seconds * shape.fps;
  const bytes = await encodeIn(page, shape, frames, { codec: "avc1.640028", keyEvery: frames });
  const made = { ...film(bytes, `${seconds}`, shape), clips: [clip("film", "0", `${seconds}`)] };
  const large = { id: "large", name: "大屏", width: 1920, height: 1080, fps: "30" };
  await open(page, folderOf({ ...made, format: large, commands: [reverse("film")] }));
  await previewAtFullSize(page);
};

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

test("a jump into a clip that plays backwards waits for no more than leads there", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await watch(page);
  // Small, so that there is room for all 300 frames, with a key frame every 30.
  const bytes = readFileSync(new URL("h264-30.mp4", FIXTURES));
  const shape = { width: 144, height: 80, fps: 30 };
  const clips = [clip("film", "0", "8", { offset: "1" })];
  await open(page, folderOf({ ...film(bytes, "10", shape), clips, commands: [reverse("film")] }));
  const shown = async () => fixtureNumber((await levelsInPreview(page, FIXTURE_BARS)) ?? []);
  const { settled } = await watchedIn(page);
  let seen = 0;
  /** Checks that a frame came after no more than so many, and what else was decoded by the time. */
  const check = async (frame: number, most: number) => {
    await expect.poll(shown).toBe(frame);
    const { given } = await settled();
    const since = given.slice(seen);
    seen = given.length;
    // Frames that depend on later ones have the decoder get a few more.
    const spare = 8;
    const place = since.findIndex((at) => Math.abs(at - (frame / 30) * 1e6) < 1000);
    expect(place, `where ${frame} is`).toBeGreaterThanOrEqual(0);
    expect(place, `what came before ${frame}`).toBeLessThan(most + spare);
    // To start playing with, 30 more come once the picture is there.
    expect(since.length, `all with ${frame}`).toBeLessThanOrEqual(most + 30 + 2 * spare);
    expect(repeatedSince(since, 0), `twice with ${frame}`).toEqual([]);
  };
  await check(269, 30);
  for (const [time, frame, most] of [
    ["0:04/10", 139, 20],
    ["0:01/10", 229, 20],
    ["0:03/28", 151, 2],
  ] as const) {
    await goTo(page, time);
    await check(frame, most);
  }
});

test("frames that are in memory already stay as they are, however small they show", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await watch(page);
  const shape = { width: 1920, height: 1080, fps: 30 };
  const bytes = await encodeIn(page, shape, 60, { codec: "avc1.640028", keyEvery: 30 });
  const large = { id: "large", name: "大屏", width: 1920, height: 1080, fps: "30" };
  const made = { ...film(bytes, "2", shape), clips: [clip("film", "0", "2")], format: large };
  await open(page, folderOf({ ...made, commands: [reverse("film")] }));
  const { settled } = await watchedIn(page);
  for (const [time, frame] of [
    ["0:00/00", 59],
    ["0:01/10", 19],
    ["0:00/10", 49],
  ] as const) {
    await goTo(page, time);
    await expect.poll(() => numberInPreview(page)).toBe(frame);
  }
  const { given, made: pictures, formats } = await settled();
  test.skip(!formats.includes("I420"), "The graphics card decodes");
  expect(given.length).toBeGreaterThan(0);
  expect(pictures).toEqual([]);
});

test("far apart key frames are decoded once at a low quality, and the one it stops at is sharp", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await watch(page, { onCard: true });
  await openFarApart(page, 8);
  await chooseQuality(page, /^1\/4/u);
  // Frames kept from before that are larger and take all the room. What was being read ahead then
  // waits for some and goes on once it plays, which would look like decoding it again.
  const gone = await readAgain(page, "0:07/20");
  const preview = content(page, "preview");
  const { read, settled } = await watchedIn(page);
  // The one it stands at was decoded once more, to be sharp.
  await expect.poll(async () => (await softest(page)).most).toBeLessThanOrEqual(2);
  const { given: before } = await settled();
  expect(before.length).toBeGreaterThan(gone);
  await preview.getByRole("button", { name: "播放", exact: true }).click();
  await expect.poll(async () => (await softest(page)).width).toBe(480);
  await page.waitForTimeout(2000);
  const { given } = await read();
  await preview.getByRole("button", { name: "暂停", exact: true }).click();
  expect(given.length).toBeGreaterThan(before.length);
  expect(repeatedSince(given.slice(gone), before.length - gone)).toEqual([]);
  await expect.poll(async () => (await softest(page)).width).toBe(1920);
  await expect.poll(async () => (await softest(page)).most).toBeLessThanOrEqual(2);
});

test("another quality leaves what was decoded while it plays, and once it stops the picture is sharp", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await watch(page, { onCard: true });
  await openFarApart(page, 8);
  await chooseQuality(page, /^1\/2/u);
  const gone = await readAgain(page, "0:07/20");
  const preview = content(page, "preview");
  const { read, settled } = await watchedIn(page);
  await expect.poll(() => softest(page)).toMatchObject({ width: 1920 });
  const { given: before } = await settled();
  await preview.getByRole("button", { name: "播放", exact: true }).click();
  await expect.poll(async () => (await softest(page)).width).toBe(960);
  await chooseQuality(page, /^1\/4/u);
  await expect.poll(async () => (await softest(page)).width).toBe(480);
  await chooseQuality(page, /^全分辨率/u);
  await expect.poll(async () => (await softest(page)).width).toBe(1920);
  // As soft as frames of half the size are, instead of a picture that stops until there are others.
  expect((await softest(page)).most).toBeGreaterThanOrEqual(2);
  const { given } = await read();
  expect(repeatedSince(given.slice(gone), before.length - gone)).toEqual([]);
  await preview.getByRole("button", { name: "暂停", exact: true }).click();
  await expect.poll(async () => (await softest(page)).most).toBeLessThan(2);
});

test("a clip that has no room for the frames of one key frame gets the one it stops at as large as it shows now", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await watch(page, { onCard: true });
  const shape = { width: 1920, height: 1080, fps: 30 };
  // One key frame for all of it: of a single colour, the encoder puts in none of its own.
  const look = { colour: "#808080" };
  const bytes = await encodeIn(page, shape, 330, { codec: "avc1.640028", keyEvery: 330, look });
  const properties = { "transform.scale": 0.2 };
  const clips = [clip("one", "0", "10", { properties }), clip("two", "10", "10", { properties })];
  const made = { ...film(bytes, "11", shape), clips, seconds: 20 };
  const large = { id: "large", name: "大屏", width: 1920, height: 1080, fps: "30" };
  await open(page, folderOf({ ...made, format: large, commands: [reverse("one", "two")] }));
  await previewAtFullSize(page);
  await chooseQuality(page, /^1\/4/u);
  await readAgain(page, "0:15/00");
  const preview = content(page, "preview");
  await clickFirstClip(page);
  await showTab(page, "properties");
  const { read, settled } = await watchedIn(page);
  /** Once no more is made: how many copies there were of each size since the last time. */
  let seen = 0;
  const sizes = async () => {
    const { made: all } = await settled();
    const since = all.slice(seen);
    seen = all.length;
    return (size: string) => since.filter((one) => one === size).length;
  };
  await sizes();
  const before = (await read()).given.length;
  await preview.getByRole("button", { name: "播放", exact: true }).click();
  await page.waitForTimeout(2000);
  const after = (await read()).given.length;
  await preview.getByRole("button", { name: "暂停", exact: true }).click();
  expect(after - before).toBe(0);
  await sizes();
  // The next clip gets ready there, and nobody sees it yet: only the first one gets a larger frame.
  await goTo(page, "0:09/20");
  expect((await sizes())("480x270")).toBe(1);
  const knob = content(page, "properties").getByRole("slider", { name: "缩放", exact: true });
  await knob.focus();
  const scale = field(page, "缩放");
  for (let index = 0; index < 60 && (await scale.inputValue()) !== "50%"; index += 1) {
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(40);
  }
  await expect(scale).toHaveValue("50%");
  expect((await sizes())("960x540")).toBeGreaterThan(0);
  // As large as that also where it goes on from there.
  await goTo(page, "0:09/10");
  expect((await sizes())("960x540")).toBe(1);
  // The kept ones are made small in one go for a picture that moves. When the clip gets smaller they
  // are large enough for one that stands still, and the one it stands on still gets made with care.
  await typeInto(scale, "100");
  expect((await sizes())("480x270")).toBeGreaterThan(1);
  await typeInto(scale, "25");
  expect((await sizes())("480x270")).toBe(1);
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
