import type { Page } from "@playwright/test";
import { clips as clipsOn, row as rowOf } from "./property-helpers.ts";
import { encodeIn, hashOf } from "./proxy-support.ts";
import { canCapture, expect, goTo, test } from "./scene-support.ts";
import { content, needsDevPage, showTab } from "./support.ts";
import {
  BARS,
  MOVING,
  SHAPE,
  brightness,
  clapAndTone,
  exported,
  folderOf,
  middlesOf,
  numberInPreview,
  numberOf,
  open,
  pitchOf,
  soundOf,
} from "./speed-support.ts";

/**
 * Clips at another speed, as `clip.setSpeed` leaves them, in the file an export writes and in the
 * preview: which frame of a video, which moment of a scene, and where and how high a sound is.
 */

test.use({ withProject: false });

test.describe("a video with its sound at another speed", () => {
  for (const [speed, seconds] of [
    [2, 1.5],
    [0.5, 6],
    [4, 0.75],
  ] as const) {
    test(`shows and sounds what it should at ${speed}×`, async ({ page }) => {
      test.setTimeout(150_000);
      const video = await encodeIn(page, SHAPE, 90);
      const tone = clapAndTone();
      const folder = folderOf({
        clips: [
          {
            id: "film",
            start: "0",
            duration: "3",
            link: "l",
            source: { kind: "video", media: { asset: "film" } },
          },
        ],
        sound: [
          {
            id: "heard",
            start: "0",
            duration: "3",
            link: "l",
            source: { kind: "audio", media: { asset: "tone" } },
          },
        ],
        assets: {
          film: {
            name: "数字.mp4",
            kind: "video",
            path: "assets/film.mp4",
            storage: "git",
            hash: hashOf(video),
            info: { ...SHAPE, fps: "30", duration: "3" },
          },
          tone: {
            name: "声音.wav",
            kind: "audio",
            path: "assets/tone.wav",
            storage: "git",
            hash: hashOf(tone),
            info: { duration: "3" },
          },
        },
        files: { "assets/film.mp4": video, "assets/tone.wav": tone },
        speed,
      });
      await open(page, folder);
      const wanted = (frame: number) => Math.floor(frame * speed + 1e-6);
      for (const frame of [0, 7, 20]) {
        await goTo(page, `0:00/${String(frame).padStart(2, "0")}`);
        await expect.poll(() => numberInPreview(page)).toBe(wanted(frame));
      }
      const file = await exported(page);
      const numbers = (await brightness(page, file, BARS)).map(numberOf);
      const count = Math.floor(seconds * 30);
      expect(numbers.slice(0, count)).toEqual(
        Array.from({ length: count }, (_, frame) => wanted(frame)),
      );
      const sound = await soundOf(page, file);
      // The clap is heard when the frame of it is seen, by a frame at most.
      const onset = sound.samples.findIndex((value) => Math.abs(value) > 0.1) / sound.rate;
      const seen = numbers.findIndex((number) => number >= 30) / 30;
      expect(Math.abs(onset - seen)).toBeLessThanOrEqual(1 / 30);
      // Out of silence, a sound that keeps its pitch can begin a grain early.
      expect(Math.abs(onset - 1 / speed)).toBeLessThan(0.03);
      // As high as at its own speed.
      const hz = pitchOf(sound, 2.1 / speed, 2.9 / speed);
      expect(Math.abs(hz - 1000)).toBeLessThan(10);
    });
  }
});

test.describe("a scene at another speed", () => {
  test.skip(!canCapture, "needs a browser that can capture");

  /** Where each square is, in world pixels, in every frame of the export. */
  const squares = async (page: Page, speed: number) => {
    const folder = folderOf({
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
      speed,
    });
    await open(page, folder, true);
    return middlesOf(page, await exported(page));
  };

  test("is smooth in slow motion, and at its own frames otherwise", async ({ page }) => {
    test.setTimeout(240_000);
    const own = await squares(page, 1);
    const close = (a: readonly number[] | undefined, b: readonly number[] | undefined) =>
      Math.max(...[0, 1, 2].map((at) => Math.abs((a?.[at] ?? 0) - (b?.[at] ?? NaN))));

    const fast = await squares(page, 2);
    for (let frame = 0; frame < 30; frame += 1) {
      expect(close(fast[frame], own[2 * frame]), `2× frame ${frame}`).toBeLessThan(1.5);
    }

    const slow = await squares(page, 0.5);
    for (let frame = 0; frame < 59; frame += 1) {
      expect(close(slow[2 * frame], own[frame]), `0.5× frame ${2 * frame}`).toBeLessThan(1.5);
      const [before, between, after] = [0, 1, 2].map((by) => slow[2 * frame + by] ?? []);
      // CSS and keys go on in between; code that steps by frames only steps on its frames.
      const css = (between?.[0] ?? 0) - (before?.[0] ?? 0);
      expect(css, `0.5× frame ${2 * frame}`).toBeGreaterThan(3);
      expect(css, `0.5× frame ${2 * frame}`).toBeLessThan(9);
      expect(Math.abs((between?.[1] ?? 0) - (before?.[1] ?? 0))).toBeLessThan(1.5);
      expect((after?.[1] ?? 0) - (between?.[1] ?? 0)).toBeGreaterThan(9);
      if (frame > 15 && frame < 45) {
        expect((between?.[2] ?? 0) - (before?.[2] ?? 0)).toBeGreaterThan(4);
      }
    }
  });
});

test.describe("clips that start over", () => {
  test("have their frames and their sound again, however long the clip is", async ({ page }) => {
    test.setTimeout(150_000);
    const video = await encodeIn(page, SHAPE, 30);
    const tone = clapAndTone();
    const folder = folderOf({
      clips: [
        {
          id: "film",
          start: "0",
          duration: "3.5",
          offset: "1/3",
          loop: true,
          source: { kind: "video", media: { asset: "film" } },
        },
      ],
      sound: [
        {
          id: "heard",
          start: "0",
          duration: "3.5",
          loop: true,
          source: { kind: "audio", media: { asset: "tone" } },
        },
      ],
      assets: {
        film: {
          name: "数字.mp4",
          kind: "video",
          path: "assets/film.mp4",
          storage: "git",
          hash: hashOf(video),
          info: { ...SHAPE, fps: "30", duration: "1" },
        },
        // Only the first 1.2 seconds of it: silence, and the clap.
        tone: {
          name: "声音.wav",
          kind: "audio",
          path: "assets/tone.wav",
          storage: "git",
          hash: hashOf(tone),
          info: { duration: "1.2" },
        },
      },
      files: { "assets/film.mp4": video, "assets/tone.wav": tone },
      speed: 1,
    });
    await open(page, folder);
    const wanted = (frame: number) => (frame + 10) % 30;
    for (const [time, frame] of [
      ["0:00/19", 19],
      ["0:00/20", 20],
      ["0:02/05", 65],
      ["0:00/05", 5],
    ] as const) {
      await goTo(page, time);
      await expect.poll(() => numberInPreview(page)).toBe(wanted(frame));
    }
    const file = await exported(page);
    const numbers = (await brightness(page, file, BARS)).map(numberOf);
    expect(numbers.slice(0, 105)).toEqual(Array.from({ length: 105 }, (_, frame) => wanted(frame)));
    const { rate, samples } = await soundOf(page, file);
    const isLoud = (from: number, to: number) =>
      samples.slice(from * rate, to * rate).some((value) => Math.abs(value) > 0.2);
    for (const lap of [0, 1.2]) {
      expect(isLoud(lap + 1.02, lap + 1.08), `lap at ${lap}`).toBe(true);
      expect(isLoud(lap + 0.1, lap + 0.95), `lap at ${lap}`).toBe(false);
    }
  });

  test("are switched on in the properties, a video along with its sound", async ({
    page,
    devPage,
  }) => {
    test.skip(!devPage, needsDevPage("window.aqState"));
    const video = await encodeIn(page, SHAPE, 30);
    const tone = clapAndTone();
    const info = { ...SHAPE, fps: "30", duration: "1" };
    const files = { "assets/film.mp4": video, "assets/tone.wav": tone };
    const asset = (kind: string, path: string, bytes: Buffer, more: object) => {
      return { name: path, kind, path, storage: "git", hash: hashOf(bytes), info: more };
    };
    const clip = (id: string, kind: string) => {
      const source = { kind, media: { asset: id } };
      return { id, start: "0", duration: "1", link: "l", source };
    };
    const folder = folderOf({
      clips: [clip("film", "video")],
      sound: [clip("tone", "audio")],
      assets: {
        film: asset("video", "assets/film.mp4", video, info),
        tone: asset("audio", "assets/tone.wav", tone, { duration: "3" }),
      },
      files,
      speed: 1,
    });
    await open(page, folder);
    const loops = () =>
      page.evaluate(() => {
        const state = (window as unknown as { aqState: () => never }).aqState() as {
          timelines: Record<string, { clips: Record<string, { loop?: boolean }> }>;
        };
        const on = state.timelines["main"]?.clips ?? {};
        return [on["film"]?.loop, on["tone"]?.loop];
      });
    const box = await clipsOn(page).first().boundingBox();
    if (!box) throw new Error("No clip");
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 3);
    await showTab(page, "properties");
    const loop = rowOf(page, "循环").getByRole("switch");
    await expect(loop).toHaveAttribute("aria-checked", "false");
    await loop.click();
    await expect(loop).toHaveAttribute("aria-checked", "true");
    expect(await loops()).toEqual([true, true]);
    // One step, which takes both back.
    await page.keyboard.press("Control+z");
    await expect(loop).toHaveAttribute("aria-checked", "false");
    expect(await loops()).toEqual([undefined, undefined]);
  });

  test("have their scene from its first frame on again, also one that keeps count", async ({
    page,
  }) => {
    test.skip(!canCapture, "needs a browser that can capture");
    test.setTimeout(150_000);
    const folder = folderOf({
      clips: [
        {
          id: "scene",
          start: "0",
          duration: "2",
          loop: true,
          source: { kind: "scene", scene: "a" },
          properties: { "param.duration": 0.8 },
        },
      ],
      scene: MOVING,
      speed: 1,
    });
    await open(page, folder, true);
    const middles = await middlesOf(page, await exported(page));
    for (let frame = 0; frame < 60; frame += 1) {
      for (const square of [0, 1]) {
        const [here, first] = [middles[frame]?.[square] ?? 0, middles[frame % 24]?.[square] ?? 0];
        expect(Math.abs(here - first), `frame ${frame}`).toBeLessThan(1.5);
      }
    }
    expect((middles[23]?.[0] ?? 0) - (middles[0]?.[0] ?? 0)).toBeGreaterThan(200);
  });
});

test.describe("the speed in the properties", () => {
  /** A voice with a caption and a picture on it, and another clip after it. */
  async function talk(page: Page) {
    const tone = clapAndTone();
    const folder = folderOf({
      clips: [
        { id: "paper", start: "1", duration: "1", source: { kind: "color", color: "#446677" } },
      ],
      sound: [
        {
          id: "voice",
          start: "0",
          duration: "2",
          source: { kind: "audio", media: { asset: "tone" } },
        },
        {
          id: "next",
          start: "2",
          duration: "1",
          source: { kind: "audio", media: { asset: "tone" } },
        },
      ],
      assets: {
        tone: {
          name: "声音.wav",
          kind: "audio",
          path: "assets/tone.wav",
          storage: "git",
          hash: hashOf(tone),
          info: { duration: "3" },
        },
      },
      files: { "assets/tone.wav": tone },
      speed: 1,
    });
    await open(page, folder);
  }
  const spans = (page: Page) =>
    page.evaluate(() => {
      const state = (window as unknown as { aqState: () => never }).aqState() as {
        timelines: Record<string, { clips: Record<string, { start: string; duration: string }> }>;
      };
      const all = Object.values(state.timelines["main"]?.clips ?? {});
      return Object.fromEntries(all.map(({ start, duration }, at) => [at, `${start}+${duration}`]));
    });
  const shown = (page: Page) =>
    clipsOn(page).evaluateAll((all) =>
      all.map((each) => {
        const { left, width } = each.getBoundingClientRect();
        return [Math.round(left), Math.round(width)];
      }),
    );
  const choose = async (page: Page, name: string) => {
    const named = page.getByRole("option", { name });
    const box = await clipsOn(page).and(named).first().boundingBox();
    if (!box) throw new Error("No clip");
    await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.7);
  };

  test("takes along what is on the clip while it is dragged, writes it once people let go", async ({
    page,
  }) => {
    test.skip(!(await page.evaluate(() => "aqState" in window)), "only the development page");
    await talk(page);
    await choose(page, "声音.wav");
    await showTab(page, "properties");
    const whole = await shown(page);
    const before = [await spans(page), whole];
    const speed = rowOf(page, "倍数");
    const slider = await speed.getByRole("slider").boundingBox();
    if (!slider) throw new Error("No slider");
    const y = slider.y + slider.height / 2;
    const xAt = (value: number) => slider.x + slider.width * (Math.log10(value * 10) / 2);
    const drag = async () => {
      await page.mouse.move(xAt(1), y);
      await page.mouse.down();
      await page.mouse.move(xAt(1.5), y, { steps: 5 });
      // Near enough to twice as fast to stick to it.
      await page.mouse.move(xAt(2) + 1, y, { steps: 5 });
      await expect(speed.getByRole("spinbutton")).toHaveValue("2×");
    };
    await drag();
    // The clips follow a frame after the number: the longest is half as long.
    const longest = (all: readonly number[][]) => Math.max(...all.map(([, width = 0]) => width));
    const half = longest(whole) / 2;
    await expect
      .poll(async () => Math.abs(longest(await shown(page)) - half))
      .toBeLessThanOrEqual(1);
    const during = await shown(page);
    expect(await spans(page)).toEqual(before[0]);
    await page.keyboard.press("Escape");
    await expect.poll(() => shown(page)).toEqual(before[1]);
    await page.mouse.up();
    expect(await spans(page)).toEqual(before[0]);

    await drag();
    await page.mouse.up();
    const after = await spans(page);
    expect(Object.values(after).toSorted()).toEqual(["0+1", "0.5+0.5", "1+1"]);
    await expect.poll(() => shown(page)).toEqual(during);
    await page.keyboard.press("Control+z");
    expect(await spans(page)).toEqual(before[0]);
    await expect.poll(() => shown(page)).toEqual(before[1]);
  });

  test("is one key away, for a speed that people type or a length", async ({ page }) => {
    await talk(page);
    await choose(page, "声音.wav");
    await page.keyboard.press("Shift+R");
    await page.keyboard.type("1.25");
    await page.keyboard.press("Enter");
    await expect(rowOf(page, "倍数").getByRole("spinbutton")).toHaveValue("1.25×");
    const length = rowOf(page, "时长").getByRole("textbox");
    await expect(length).toHaveValue("0:01/18");
    await length.fill("0:01/00");
    await length.press("Enter");
    await expect(rowOf(page, "倍数").getByRole("spinbutton")).toHaveValue("2×");
  });

  test("keeps all that people type into a number, also where frames are slow", async ({ page }) => {
    await talk(page);
    // The box is behind another tab, and its key brings it up.
    await showTab(page, "chat");
    await choose(page, "声音.wav");
    // As on a slow computer: several keys come before the next frame does.
    await page.evaluate(() => {
      window.requestAnimationFrame = (run) => window.setTimeout(() => run(performance.now()), 400);
      window.cancelAnimationFrame = (frame) => window.clearTimeout(frame);
    });
    const box = rowOf(page, "倍数").getByRole("spinbutton");
    await expect(box).toBeHidden();
    await page.keyboard.press("Shift+R");
    await page.keyboard.type("1.25", { delay: 150 });
    await page.keyboard.press("Enter");
    await expect(box).toHaveValue("1.25×");
    // Clicked, it has all of its number selected for the next one.
    await box.click();
    await page.keyboard.type("0.75", { delay: 150 });
    await page.keyboard.press("Enter");
    await expect(box).toHaveValue("0.75×");
  });

  const pick = async (page: Page, at: number, more = false) => {
    const voices = clipsOn(page).and(page.getByRole("option", { name: "声音.wav" }));
    const box = await voices.nth(at).boundingBox();
    if (!box) throw new Error("No clip");
    if (more) await page.keyboard.down("Shift");
    await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.7);
    if (more) await page.keyboard.up("Shift");
  };

  test("takes clips that differ so many times as fast, from the box as from the slider", async ({
    page,
  }) => {
    await talk(page);
    await showTab(page, "properties");
    const speed = rowOf(page, "倍数");
    const box = speed.getByRole("spinbutton");
    const speedsAre = async (first: string, second: string) => {
      await pick(page, 0);
      await expect(box).toHaveValue(first);
      await pick(page, 1);
      await expect(box).toHaveValue(second);
      await pick(page, 0, true);
      await expect(box).toHaveAttribute("aria-valuetext", "混合");
    };
    await pick(page, 0);
    await page.keyboard.press("Shift+R");
    await page.keyboard.type("2");
    await page.keyboard.press("Enter");
    await speedsAre("2×", "1×");

    const at = await box.boundingBox();
    if (!at) throw new Error("No box");
    const y = at.y + at.height / 2;
    await page.mouse.move(at.x + 20, y);
    await page.mouse.down();
    await page.mouse.move(at.x + 70, y, { steps: 5 });
    await expect(box).toHaveValue("×1.5");
    await page.mouse.up();
    await speedsAre("3×", "1.5×");

    await box.focus();
    await page.keyboard.press("Shift+ArrowUp");
    await page.keyboard.press("Enter");
    await speedsAre("4.5×", "2.25×");

    const slider = speed.getByRole("slider");
    const track = await slider.boundingBox();
    if (!track) throw new Error("No slider");
    const middle = track.y + track.height / 2;
    await page.mouse.move(track.x + track.width * 0.8, middle);
    await page.mouse.down();
    await page.mouse.move(track.x + track.width * 0.65, middle, { steps: 5 });
    await expect(box).toHaveValue("×0.5");
    await expect(slider).toHaveAttribute("aria-valuetext", "×0.5");
    await page.mouse.up();
    await speedsAre("2.25×", "1.13×");
  });

  test("offers to let the rest go along where slower does not fit", async ({ page }) => {
    await talk(page);
    await showTab(page, "properties");
    await pick(page, 0);
    const along = page.getByRole("button", { name: "其他内容跟着走" });
    await along.click();
    const box = rowOf(page, "倍数").getByRole("spinbutton");
    await box.focus();
    await page.keyboard.type("0.5");
    await page.keyboard.press("Enter");
    await expect(page.getByText("后面紧挨着别的片段，放不下")).toBeVisible();
    await expect(box).toHaveValue("1×");
    await page.getByRole("button", { name: "让后面的跟着走" }).click();
    await expect(box).toHaveValue("0.5×");
    await expect(along).toHaveAttribute("aria-pressed", "true");
  });

  test("shows only for clips that have one, in the toolbar as well", async ({ page }) => {
    await talk(page);
    const tools = content(page, "timeline").getByRole("toolbar").first();
    const change = tools.getByRole("button", { name: "变速", exact: true });
    await expect(change).toHaveCount(0);
    await choose(page, "纯色");
    await showTab(page, "properties");
    await expect(rowOf(page, "倍数")).toHaveCount(0);
    await expect(change).toHaveCount(0);
    await choose(page, "声音.wav");
    await expect(rowOf(page, "倍数")).toBeVisible();
    await change.click();
    await page.getByRole("menuitemradio", { name: "1.5×" }).click();
    await expect(rowOf(page, "倍数").getByRole("spinbutton")).toHaveValue("1.5×");
  });
});
