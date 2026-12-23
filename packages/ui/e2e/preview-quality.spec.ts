import type { Download, Page } from "@playwright/test";
import { openFile, replaceAll, save } from "./code-support.ts";
import { canCapture, goTo, openForScenes, openScene, sceneFrames } from "./scene-support.ts";
import { compositor, content, expect, test } from "./support.ts";

/**
 * What the quality of the preview changes, and what it does not: a scene that runs goes on, its code
 * sees what it would see in an export, and the picture is the same one with fewer pixels.
 */

test.use({ withProject: false });
test.skip(!canCapture, "needs a browser that can capture");

/** Text, boxes, and a canvas its code draws as sharp as it is told. */
const sceneCode = (extra = "") => `<!doctype html><style>
  body { margin: 0; background: #234; color: #fff; font: 41px sans-serif }
  #box { position: absolute; left: 200px; top: 600px; width: 300px; height: 200px; background: #f80;
    animation: move 4s linear both }
  @keyframes move { to { transform: translateX(900px) rotate(90deg) } }
  canvas { position: absolute; left: 1300px; top: 200px; width: 400px; height: 400px }
</style><p>画质 quality 1/4${extra}</p><div id="box"></div><canvas></canvas><script>
  window.ratio = aq.view.pixelRatio;
  const canvas = document.querySelector("canvas");
  canvas.width = canvas.height = 400 * aq.view.pixelRatio;
  const painter = canvas.getContext("2d");
  aq.frame((seconds) => {
    painter.reset();
    painter.fillStyle = "#0fc";
    painter.arc(canvas.width / 2, canvas.width / 2, canvas.width * (0.2 + seconds / 20), 0, 7);
    painter.fill();
  });
</script>`;

const choose = async (page: Page, quality: "全分辨率" | "1/2" | "1/4") => {
  await content(page, "preview").getByRole("button", { name: "预览画质" }).click();
  await page.getByRole("radio", { name: new RegExp(`^${quality}`) }).click();
  await page.keyboard.press("Escape");
};

interface Seen {
  ratio?: number;
  marked?: boolean;
}

/** What the code of every scene page there is was told, and whether it is one from before. */
const scenesIn = (page: Page) =>
  Promise.all(
    sceneFrames(page).map((frame) =>
      frame
        .evaluate(() => {
          const { ratio, marked = false } = window as unknown as Seen;
          return { ratio, marked };
        })
        .catch(() => undefined),
    ),
  );

/** Marks the pages of the scenes, which is gone in one that loads again. */
const mark = (page: Page) =>
  Promise.all(
    sceneFrames(page).map((frame) =>
      frame.evaluate(() => {
        (window as unknown as Seen).marked = true;
      }),
    ),
  );

/** The width of the canvas and all of its pixels as one number, and as a very small picture. */
const pictureOf = async (page: Page) =>
  (await compositor(page)).evaluate(async () => {
    const canvas = document.querySelector("canvas") as HTMLCanvasElement;
    const frame = new VideoFrame(canvas, { timestamp: 0 });
    const pixels = new Uint8Array(frame.allocationSize({ format: "RGBA" }));
    await frame.copyTo(pixels, { format: "RGBA" });
    let hash = 2166136261;
    for (const part of pixels) hash = Math.imul(hash ^ part, 16777619);
    const small = new OffscreenCanvas(64, 36);
    const painter = small.getContext("2d", { willReadFrequently: true });
    if (painter) painter.imageSmoothingQuality = "high";
    painter?.drawImage(frame, 0, 0, 64, 36);
    frame.close();
    const reduced = painter?.getImageData(0, 0, 64, 36).data ?? [];
    return { width: canvas.width, hash, small: [...reduced] };
  });

/** The picture once it has this width and stopped changing. */
async function settledPicture(page: Page, width: number) {
  let last = await pictureOf(page);
  await expect
    .poll(
      async () => {
        const before = last;
        last = await pictureOf(page);
        return last.width === width && last.hash === before.hash;
      },
      { intervals: [300] },
    )
    .toBe(true);
  return last;
}

const bytesOf = async (download: Download) => {
  const chunks: Buffer[] = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
};

async function open(page: Page): Promise<void> {
  await openForScenes(page);
  await openScene(page, sceneCode());
  await expect.poll(() => scenesIn(page)).toEqual([{ ratio: 1, marked: false }]);
  await goTo(page, "2");
}

test("a scene that runs goes on, and shows the same frame with fewer pixels", async ({ page }) => {
  await open(page);
  const full = await settledPicture(page, 1920);
  await mark(page);
  for (const [quality, width] of [
    ["1/4", 480],
    ["1/2", 960],
  ] as const) {
    await choose(page, quality);
    const picture = await settledPicture(page, width);
    const off = picture.small.map((part, index) => Math.abs(part - (full.small[index] ?? 0)));
    expect(off.reduce((sum, part) => sum + part, 0) / off.length).toBeLessThan(4);
  }
  await choose(page, "全分辨率");
  expect((await settledPicture(page, 1920)).hash).toBe(full.hash);
  expect(await scenesIn(page)).toEqual([{ ratio: 1, marked: true }]);
});

test("the picture stays in the middle before the editor has said where it goes", async ({
  page,
}) => {
  await open(page);
  await settledPicture(page, 1920);
  const frame = await compositor(page);
  const placeOf = () =>
    frame.evaluate(() => {
      const box = (document.querySelector("canvas") as HTMLCanvasElement).getBoundingClientRect();
      const left = box.x + box.width / 2 - innerWidth / 2;
      const top = box.y + box.height / 2 - innerHeight / 2;
      return { inner: innerWidth, width: box.width, off: Math.max(Math.abs(left), Math.abs(top)) };
    });
  const before = await placeOf();
  expect(before.off).toBeLessThan(0.1);
  // As while the edge of the panel moves: the frame has its new size, and the editor has not noticed.
  await page.locator('iframe[data-compositor="preview"]').evaluate((element) => {
    for (const name of ["clientWidth", "clientHeight"] as const) {
      Object.defineProperty(element, name, { value: element[name] });
    }
  });
  await page.setViewportSize({ width: 1000, height: 640 });
  await expect.poll(async () => (await placeOf()).inner).toBeLessThan(before.inner);
  const { width, off } = await placeOf();
  expect(width).toBeCloseTo(before.width);
  expect(off).toBeLessThan(0.1);
});

test("code that loads again sees the size of the export at every quality", async ({ page }) => {
  await open(page);
  // The layout for code has the code next to the preview.
  await page.keyboard.press("Alt+Shift+2");
  await openFile(page, "index.html");
  for (const quality of ["1/4", "1/2", "全分辨率"] as const) {
    await choose(page, quality);
    await mark(page);
    await replaceAll(page, sceneCode(` ${quality}`));
    await save(page);
    await expect.poll(() => scenesIn(page)).toEqual([{ ratio: 1, marked: false }]);
  }
});

test("an export is the frame of the preview pixel by pixel, whatever quality came before", async ({
  page,
}) => {
  await open(page);
  await choose(page, "1/4");
  await settledPicture(page, 480);
  await choose(page, "全分辨率");
  const shown = await settledPicture(page, 1920);
  const exportNow = async () => {
    const download = page.waitForEvent("download");
    await page.locator("header").getByRole("button", { name: "文件", exact: true }).click();
    await page
      .getByRole("menu")
      .getByRole("menuitem", { name: "导出当前画面（PNG）", exact: true })
      .click();
    return bytesOf(await download);
  };
  const hashOf = (png: Buffer) =>
    page.evaluate(async (base64) => {
      const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
      const frame = new VideoFrame(await createImageBitmap(new Blob([bytes])), { timestamp: 0 });
      const pixels = new Uint8Array(frame.allocationSize({ format: "RGBA" }));
      await frame.copyTo(pixels, { format: "RGBA" });
      frame.close();
      let hash = 2166136261;
      for (const part of pixels) hash = Math.imul(hash ^ part, 16777619);
      return hash;
    }, png.toString("base64"));
  expect(await hashOf(await exportNow())).toBe(shown.hash);
  await choose(page, "1/4");
  await settledPicture(page, 480);
  expect(await hashOf(await exportNow())).toBe(shown.hash);
});
