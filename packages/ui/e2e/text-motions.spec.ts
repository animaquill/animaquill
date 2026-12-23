import { readFile } from "node:fs/promises";
import type { Frame, Page } from "@playwright/test";
import { goTo } from "./scene-support.ts";
import { chooseFromMenu, content, devPageOnly, expect, showTab, test } from "./support.ts";

/**
 * The characters of a text coming and going one after another: what the preview shows at a moment is
 * the same however somebody got there, the same in a still, and at the end nothing but the text.
 */

devPageOnly("window.aqExecute");
test.setTimeout(240_000);

const TYPES = [
  "typewriter",
  "text-fade",
  "text-rise",
  "text-pop",
  "text-blur",
  "text-reveal",
  "text-spread",
];

const LOOK = {
  "text.size": 130,
  "text.stroke.color": "#e0245e",
  "text.stroke.width": 10,
  "text.shadow.color": "#ffffff80",
  "text.shadow.y": 10,
  "text.shadow.blur": 14,
};

const run = (page: Page, type: string, params: object) =>
  page.evaluate(
    (call) => {
      const { ok, error } = (
        window as unknown as { aqExecute(sent: unknown): { ok: boolean; error?: unknown } }
      ).aqExecute(call);
      if (!ok) throw new Error(JSON.stringify(error));
    },
    { type, params: { timeline: "main", ...params } },
  );

const addText = (page: Page, track: string, id: string, start: number, more: object = {}) =>
  run(page, "clip.add", {
    track,
    id,
    start: String(start),
    duration: "2",
    source: { kind: "text", text: "天为什么是蓝的\nWhy AVATAR 3.5kg" },
    properties: LOOK,
    ...more,
  });

async function compositor(page: Page): Promise<Frame> {
  const element = await content(page, "preview").locator("iframe").elementHandle();
  const frame = await element?.contentFrame();
  if (!frame) throw new Error("No compositor");
  return frame;
}

interface Seen {
  /** A number that is another one for another picture. */
  readonly sum: number;
  /** How bright all of it is. */
  readonly light: number;
  /** Where the middle of the light is, in pixels from the top. */
  readonly middle: number;
  /** How far the brightest part of any pixel is from that of the file. */
  readonly difference: number;
}

const look = async (page: Page, png?: Buffer): Promise<Seen> =>
  (await compositor(page)).evaluate(async (base64) => {
    const pixelsOf = async (source: CanvasImageSource) => {
      const frame = new VideoFrame(source, { timestamp: 0 });
      const pixels = new Uint8Array(frame.allocationSize({ format: "RGBA" }));
      await frame.copyTo(pixels, { format: "RGBA" });
      frame.close();
      return pixels;
    };
    const canvas = document.querySelector("canvas") as HTMLCanvasElement;
    const shown = await pixelsOf(canvas);
    let [sum, light, weighed] = [0, 0, 0];
    for (let index = 0; index < shown.length; index += 4) {
      const [r = 0, g = 0, b = 0] = [shown[index], shown[index + 1], shown[index + 2]];
      sum = Math.imul(sum ^ (r | (g << 8) | (b << 16)), 0x01000193);
      light += r + g + b;
      weighed += (r + g + b) * Math.floor(index / 4 / canvas.width);
    }
    let difference = 0;
    if (base64 !== undefined) {
      const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
      const file = await pixelsOf(await createImageBitmap(new Blob([bytes])));
      difference = file.length === shown.length ? 0 : 255;
      for (let index = 0; difference < 255 && index < file.length; index += 1) {
        difference = Math.max(difference, Math.abs((file[index] ?? 0) - (shown[index] ?? 0)));
      }
    }
    return { sum, light, middle: weighed / light, difference };
  }, png?.toString("base64"));

/** What the preview shows once it stays. */
async function settled(page: Page): Promise<Seen> {
  let last: Seen | undefined;
  await expect
    .poll(
      async () => {
        const before = last;
        last = await look(page);
        return last.sum === before?.sum;
      },
      { intervals: [500], timeout: 60_000 },
    )
    .toBe(true);
  return last as Seen;
}

const seenAt = async (page: Page, second: number, frame: number): Promise<Seen> => {
  await goTo(page, `0:${String(second).padStart(2, "0")}/${String(frame).padStart(2, "0")}`);
  return settled(page);
};

async function still(page: Page): Promise<Buffer> {
  const download = page.waitForEvent("download");
  await chooseFromMenu(page, "文件", "导出当前画面（PNG）");
  return readFile(await (await download).path());
}

test.beforeEach(async ({ page }) => {
  await run(page, "track.add", { id: "words", kind: "video" });
  await content(page, "preview").getByRole("button", { name: "预览画质" }).click();
  await page.getByRole("radio", { name: /^全分辨率/ }).click();
});

/** Once there is a font, a text is seen. */
const fontsCame = (page: Page) =>
  expect.poll(async () => (await look(page)).light, { timeout: 60_000 }).toBeGreaterThan(0);

test("a text comes in and is then what it is without that, to the pixel", async ({ page }) => {
  await addText(page, "words", "plain", 0);
  for (const [index, type] of TYPES.entries()) {
    const enter = { type, duration: "1" };
    await addText(page, "words", type, 2 * index + 2, { enter, exit: enter, duration: "2" });
  }
  await goTo(page, "0:01/00");
  await fontsCame(page);
  const plain = await seenAt(page, 1, 0);
  for (const [index, type] of TYPES.entries()) {
    const start = 2 * index + 2;
    expect((await seenAt(page, start, 0)).light, `${type} at the start`).toBe(0);
    const part = await seenAt(page, start, 9);
    expect(part.light, `${type} on its way`).toBeGreaterThan(plain.light * 0.02);
    expect(part.light, `${type} on its way`).toBeLessThan(plain.light);
    expect((await look(page, await still(page))).difference, type).toBeLessThanOrEqual(2);
    expect((await seenAt(page, start + 1, 0)).sum, `${type} at the end`).toBe(plain.sum);
    // It goes as it came: 21 frames into the exit are 9 before its end.
    const goes = await seenAt(page, start + 1, 21);
    expect(goes.light / part.light, `${type} on its way out`).toBeCloseTo(1, 2);
  }
});

for (const by of ["all", "word"]) {
  test(`a text that rises slowly by ${by} never jumps by a pixel`, async ({ page }) => {
    const enter = { type: "text-rise", duration: "5", values: { by, stagger: 0 } };
    await addText(page, "words", "slow", 0, { duration: "6", enter });
    await goTo(page, "0:03/00");
    await fontsCame(page);
    const middles: number[] = [];
    // At first 0.4 pixels a frame, at last less than 0.1.
    for (let frame = 0; frame < 24; frame += 1) {
      middles.push((await seenAt(page, 3, frame)).middle);
    }
    const steps = middles.slice(1).map((middle, index) => (middles[index] as number) - middle);
    expect(Math.min(...steps)).toBeGreaterThan(0);
    expect(Math.max(...steps)).toBeLessThan(0.4);
  });
}

test("captions come in as their track says, whichever way somebody gets there", async ({
  page,
}) => {
  await run(page, "track.add", { id: "captions", kind: "caption" });
  await addText(page, "captions", "one", 0, { properties: {} });
  await addText(page, "captions", "two", 2, { properties: {} });
  await goTo(page, "0:01/00");
  await fontsCame(page);
  const there = [await seenAt(page, 0, 12), await seenAt(page, 2, 12)];
  const enter = { type: "text-fade", duration: "0.8", values: { by: "char", order: "random" } };
  await run(page, "track.update", { track: "captions", changes: { enter } });
  const moments = [0, 2].flatMap((second) => [6, 12, 18].map((frame) => [second, frame] as const));
  const forward: Seen[] = [];
  for (const [second, frame] of moments) forward.push(await seenAt(page, second, frame));
  expect(forward[1]?.light).toBeLessThan(there[0]?.light as number);
  expect(forward[4]?.light).toBeLessThan(there[1]?.light as number);
  // By chance, but not the same for both, and the same whenever it is looked at.
  expect(forward[4]?.sum).not.toBe(forward[1]?.sum);
  const backward: Seen[] = [];
  for (const [second, frame] of moments.toReversed()) {
    backward.unshift(await seenAt(page, second, frame));
  }
  expect(backward.map(({ sum }) => sum)).toEqual(forward.map(({ sum }) => sum));
  expect((await seenAt(page, 1, 0)).sum).toBe(there[0]?.sum);
});

test("backgrounds of lines that meet are no darker there while they come in", async ({ page }) => {
  // Nothing of the characters shows, so all there is to see is the background, in one color.
  const properties = {
    "text.size": 130,
    "text.color": "#ffffff00",
    "text.background.color": "#ffffffb3",
    "text.background.shape": "line",
    "text.background.padding": 40,
  };
  const enter = { type: "text-blur", duration: "1", values: { by: "all" } };
  await addText(page, "words", "bars", 0, { properties, enter });
  await goTo(page, "0:01/00");
  await fontsCame(page);
  const shades = async () =>
    (await compositor(page)).evaluate(async () => {
      const frame = new VideoFrame(document.querySelector("canvas") as HTMLCanvasElement, {
        timestamp: 0,
      });
      const pixels = new Uint8Array(frame.allocationSize({ format: "RGBA" }));
      await frame.copyTo(pixels, { format: "RGBA" });
      frame.close();
      const counts = Array.from({ length: 256 }, () => 0);
      for (let index = 0; index < pixels.length; index += 4) {
        const shade = pixels[index] as number;
        if (shade > 0) counts[shade] = (counts[shade] as number) + 1;
      }
      return {
        usual: counts.indexOf(Math.max(...counts)),
        brightest: counts.findLastIndex((count) => count > 0),
      };
    });
  for (const [second, frame] of [
    [0, 9],
    [0, 18],
    [1, 0],
  ] as const) {
    await seenAt(page, second, frame);
    const { usual, brightest } = await shades();
    expect(usual).toBeGreaterThan(20);
    expect(brightest - usual).toBeLessThanOrEqual(2);
  }
});

test("a motion of a text says its speed is its own, and points to no transitions to drag", async ({
  page,
}) => {
  const enter = { type: "text-rise", duration: "1" };
  await addText(page, "words", "title", 0, { enter, exit: { ...enter, type: "typewriter" } });
  await showTab(page, "timeline");
  const clip = content(page, "timeline").getByRole("option").first();
  const box = await clip.boundingBox();
  if (!box) throw new Error("no clip on screen");
  await page.mouse.click(box.x + box.width * 0.2, box.y + 6);
  await showTab(page, "properties");
  const properties = content(page, "properties");
  const rise = properties.getByRole("region", { name: "移入" });
  await expect(rise).toBeVisible();
  await expect(rise).not.toContainText("转场选项卡");
  await expect(rise.getByRole("button", { name: "匀速" })).toHaveCount(0);
  const own = rise.getByRole("button", { name: "默认", exact: true });
  await expect(own).toHaveAttribute("aria-pressed", "true");
  // There is a curve to show and to drag once one goes on top.
  const curve = rise.getByRole("group", { name: "速度曲线" });
  await expect(curve).toHaveCount(0);
  await rise.getByRole("button", { name: "缓入", exact: true }).click();
  await expect(curve).toBeVisible();
  await own.click();
  await expect(curve).toHaveCount(0);
  // What is written evenly is even.
  await page.mouse.click(box.x + box.width * 0.8, box.y + 6);
  const types = properties.getByRole("region").filter({ hasText: "的出转场" });
  await expect(types.getByRole("button", { name: "匀速" })).toHaveAttribute("aria-pressed", "true");
  await expect(types.getByRole("group", { name: "速度曲线" })).toBeVisible();
});
