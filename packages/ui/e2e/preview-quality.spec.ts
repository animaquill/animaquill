import type { Download, Frame, Page } from "@playwright/test";
import { openFile, replaceAll, save } from "./code-support.ts";
import { encodeIn, hashOf } from "./proxy-support.ts";
import { canCapture, goTo, openForScenes, openScene, sceneFrames } from "./scene-support.ts";
import { folderOf, open as openFolder } from "./speed-support.ts";
import { compositor, content, expect, previewAtFullSize, test } from "./support.ts";

/**
 * How many pixels the preview draws, and what does not change with that: a scene that runs goes on,
 * its code sees what it would see in an export, and the picture is the same one with fewer pixels.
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
const scenesIn = async (page: Page) =>
  Promise.all(
    (await sceneFrames(page)).map((frame) =>
      frame
        .evaluate(() => {
          const { ratio, marked = false } = window as unknown as Seen;
          return { ratio, marked };
        })
        .catch(() => undefined),
    ),
  );

/** Marks the pages of the scenes, which is gone in one that loads again. */
const mark = async (page: Page) =>
  Promise.all(
    (await sceneFrames(page)).map((frame) =>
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

/**
 * The picture once it stopped changing, with this width if there is one. As wide as the screen has it
 * is read each time: a window of another size gets its layout in a few steps.
 */
async function settledPicture(page: Page, width?: number | "screen") {
  let last = await pictureOf(page);
  await expect
    .poll(
      async () => {
        const before = last;
        last = await pictureOf(page);
        const wanted = width === "screen" ? (await widthsOf(page)).screen : (width ?? last.width);
        return last.width === wanted && last.hash === before.hash;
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

/**
 * How many pixels it draws across, how many the screen has there, and how far the edges of the picture
 * are from pixels of the screen, at most. The browser of the tests only tells the page of the editor
 * that its screen has small pixels, and not the frames in it.
 */
const widthsOf = async (page: Page) =>
  (await compositor(page)).evaluate(
    (ratio) => {
      const canvas = document.querySelector("canvas") as HTMLCanvasElement;
      const box = canvas.getBoundingClientRect();
      const edges = [box.left, box.top, box.right, box.bottom].map((edge) => edge * ratio);
      return {
        drawn: canvas.width,
        screen: Math.round(box.width * ratio),
        off: Math.max(...edges.map((edge) => Math.abs(edge - Math.round(edge)))),
      };
    },
    await page.evaluate(() => devicePixelRatio),
  );

test("a scene that runs goes on, and shows the same frame with fewer pixels", async ({ page }) => {
  await open(page);
  await previewAtFullSize(page);
  const full = await settledPicture(page, 1920);
  await mark(page);
  for (const size of [
    { width: 1440, height: 900 },
    { width: 1000, height: 700 },
  ]) {
    await page.setViewportSize(size);
    await expect.poll(async () => (await widthsOf(page)).drawn).toBeLessThan(size.width);
    const picture = await settledPicture(page, "screen");
    const off = picture.small.map((part, index) => Math.abs(part - (full.small[index] ?? 0)));
    expect(off.reduce((sum, part) => sum + part, 0) / off.length).toBeLessThan(4);
  }
  await previewAtFullSize(page);
  expect((await settledPicture(page, 1920)).hash).toBe(full.hash);
  expect(await scenesIn(page)).toEqual([{ ratio: 1, marked: true }]);
});

for (const [ratio, name] of [
  [1, "a usual screen"],
  [2, "a screen with small pixels"],
] as const) {
  test.describe(`on ${name}`, () => {
    // Room for more than half of the picture, so that both of the smaller ones make a difference.
    test.use({ deviceScaleFactor: ratio, viewport: { width: 2400, height: 1500 } });

    test("it draws what the screen shows, and while it plays no more than the quality", async ({
      page,
    }) => {
      await open(page);
      await settledPicture(page);
      await mark(page);
      const { screen } = await widthsOf(page);
      expect(screen).toBeGreaterThan(1000);
      for (const [quality, most] of [
        ["1/4", 480],
        ["1/2", 960],
        ["全分辨率", 1920],
      ] as const) {
        await choose(page, quality);
        const still = await widthsOf(page);
        expect(still.drawn).toBe(screen);
        expect(still.off).toBeLessThan(0.01);
        await page.keyboard.press("Space");
        await expect.poll(async () => (await widthsOf(page)).drawn).toBe(Math.min(screen, most));
        // The picture stays where it is.
        expect((await widthsOf(page)).screen).toBe(screen);
        await page.keyboard.press("Space");
        await expect.poll(async () => (await widthsOf(page)).drawn).toBe(screen);
      }
      expect(await scenesIn(page)).toEqual([{ ratio: 1, marked: true }]);
    });
  });
}

test("no frame is empty while the panel gets another size and playing starts and stops", async ({
  page,
}) => {
  await open(page);
  await choose(page, "1/4");
  await settledPicture(page);
  const frame = await compositor(page);
  // On every frame of the screen, how many pixels it has and whether the background is there.
  await frame.evaluate(() => {
    const seen = { widths: new Set<number>(), empty: 0, frames: 0 };
    Object.assign(window, { seen });
    const canvas = document.querySelector("canvas") as HTMLCanvasElement;
    const small = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });
    const look = () => {
      small?.drawImage(canvas, 4, 4, 1, 1, 0, 0, 1, 1);
      const [red = 0, green = 0, blue = 0] = small?.getImageData(0, 0, 1, 1).data ?? [];
      seen.frames += 1;
      seen.widths.add(canvas.width);
      if (Math.abs(red - 0x22) + Math.abs(green - 0x33) + Math.abs(blue - 0x44) > 12) {
        seen.empty += 1;
      }
      requestAnimationFrame(look);
    };
    look();
  });
  for (const width of [1200, 1500, 1300, 1700]) {
    await page.setViewportSize({ width, height: 1000 });
    await expect
      .poll(async () => {
        const { drawn, screen } = await widthsOf(page);
        return drawn === screen;
      })
      .toBe(true);
    await page.keyboard.press("Space");
    await expect.poll(async () => (await widthsOf(page)).drawn).toBe(480);
    await page.keyboard.press("Space");
  }
  const seen = await frame.evaluate(() => {
    const { widths, empty, frames } = (
      window as unknown as { seen: { widths: Set<number>; empty: number; frames: number } }
    ).seen;
    return { widths: widths.size, empty, frames };
  });
  expect(seen.widths).toBeGreaterThan(3);
  expect(seen.frames).toBeGreaterThan(20);
  expect(seen.empty).toBe(0);
});

test("a canvas that goes by `aq.canvasRatio` has the pixels of the preview", async ({ page }) => {
  await openForScenes(page);
  await openScene(
    page,
    `<!doctype html><style>body { margin: 0; background: #234 }</style>
    <canvas style="width: 400px; height: 400px"></canvas><script>
      const canvas = document.querySelector("canvas");
      aq.frame(() => { canvas.width = canvas.height = Math.round(400 * aq.canvasRatio); });
    </script>`,
  );
  const wide = async () => {
    const [scene] = await sceneFrames(page);
    return scene?.evaluate(() => document.querySelector("canvas")?.width).catch(() => undefined);
  };
  // The preview starts anew for a project, and until then it has no picture to measure.
  await expect.poll(wide).toBeGreaterThan(0);
  const isAsLarge = async () => {
    const { drawn, screen } = await widthsOf(page);
    return drawn === screen && (await wide()) === Math.round((400 * drawn) / 1920);
  };
  await expect.poll(isAsLarge).toBe(true);
  const before = (await wide()) ?? 0;
  await page.setViewportSize({ width: 2000, height: 1300 });
  await expect.poll(async () => (await wide()) ?? 0).toBeGreaterThan(before);
  await expect.poll(isAsLarge).toBe(true);
});

test("the picture stays in the middle before the editor has said where it goes", async ({
  page,
}) => {
  await open(page);
  await settledPicture(page);
  const frame = await compositor(page);
  const placeOf = () =>
    frame.evaluate(() => {
      const box = (document.querySelector("canvas") as HTMLCanvasElement).getBoundingClientRect();
      const left = box.x + box.width / 2 - innerWidth / 2;
      const top = box.y + box.height / 2 - innerHeight / 2;
      return { inner: innerWidth, width: box.width, off: Math.max(Math.abs(left), Math.abs(top)) };
    });
  const before = await placeOf();
  // Its edges are on pixels of the screen, so that it can be half of one away from the middle.
  expect(before.off).toBeLessThanOrEqual(0.5);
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
  expect(off).toBeLessThanOrEqual(0.5);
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
  await previewAtFullSize(page);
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
  const hashInPreview = (png: Buffer) =>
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
  expect(await hashInPreview(await exportNow())).toBe(shown.hash);
  await choose(page, "1/4");
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect.poll(async () => (await widthsOf(page)).drawn).toBeLessThan(1440);
  expect(await hashInPreview(await exportNow())).toBe(shown.hash);
});

test("each choice says how large it draws while it plays, and that is what it draws", async ({
  page,
}) => {
  await open(page);
  const button = content(page, "preview").getByRole("button", { name: "预览画质" });
  const choices = page.getByRole("dialog", { name: "预览画质" });
  await button.click();
  const { screen } = await widthsOf(page);
  const sizes: string[] = [];
  for (const name of ["自动", "全分辨率", "1/2", "1/4"]) {
    const choice = choices.getByRole("radio", { name: new RegExp(`^${name}`) });
    sizes.push((await choice.innerText()).match(/\d+×\d+/)?.[0] ?? "");
  }
  await page.keyboard.press("Escape");
  // In this window there is room for less than half of the export, which makes no difference then.
  expect(screen).toBeLessThan(960);
  expect(sizes.map((size) => Number(size.split("×")[0]))).toEqual([screen, screen, screen, 480]);
  await page.setViewportSize({ width: 2400, height: 1400 });
  await expect
    .poll(async () => {
      const { drawn, screen: now } = await widthsOf(page);
      return drawn > 960 && drawn === now;
    })
    .toBe(true);
  for (const quality of ["全分辨率", "1/2", "1/4"] as const) {
    await choose(page, quality);
    await button.click();
    const says = await choices.getByRole("radio", { name: new RegExp(`^${quality}`) }).innerText();
    await page.keyboard.press("Escape");
    await goTo(page, "0:00/00");
    const preview = content(page, "preview");
    await preview.getByRole("button", { name: "播放", exact: true }).click();
    const size = async () =>
      (await compositor(page)).evaluate(() => {
        const { width, height } = document.querySelector("canvas") as HTMLCanvasElement;
        return `${width}×${height}`;
      });
    await expect.poll(async () => says.includes(await size()), { message: says }).toBe(true);
    await preview.getByRole("button", { name: "暂停", exact: true }).click();
  }
});

/**
 * Another tab of the editor over the preview does not come into this: it goes on drawing there. A
 * page behind another gets next to no frames here, but is told that it shows, which people's are not.
 */
test("a page that nobody looks at does not count as one that cannot keep up", async ({ page }) => {
  const show = (as: "hidden" | "visible") =>
    page.evaluate((state) => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
      document.dispatchEvent(new Event("visibilitychange"));
    }, as);
  await open(page);
  const quality = content(page, "preview").getByRole("button", { name: "预览画质" });
  await quality.click();
  await page.getByRole("radio", { name: /^自动/ }).click();
  await goTo(page, "0:00/00");
  await content(page, "preview").getByRole("button", { name: "播放", exact: true }).click();
  const status = page.getByRole("contentinfo").getByLabel(/^预览帧率/);
  await expect(status).toHaveText(/^预览 [1-9]/);
  const before = await quality.innerText();
  const other = await page.context().newPage();
  await other.bringToFront();
  await show("hidden");
  // Longer than it takes to go down for frames that do not come.
  await other.waitForTimeout(6000);
  expect(await status.count()).toBe(0);
  await other.close();
  await show("visible");
  await expect(status).toHaveText(/^预览 [1-9]/);
  expect(await quality.innerText()).toBe(before);
});

test.describe("a large photo", () => {
  const [width, height] = [4000, 3000];

  /** Opens one that shows from the second second on, and notes what of it gets drawn. */
  async function openPhoto(page: Page, fps = "30") {
    const jpeg = await page.evaluate(
      async (size) => {
        const canvas = new OffscreenCanvas(size.width, size.height);
        const painter = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D;
        for (let x = 0; x < size.width; x += 100) {
          painter.fillStyle = `hsl(${x / 12} 80% 60%)`;
          painter.fillRect(x, 0, 60, size.height);
        }
        const bytes = new Uint8Array(
          await (await canvas.convertToBlob({ type: "image/jpeg" })).arrayBuffer(),
        );
        return [...bytes];
      },
      { width, height },
    );
    const bytes = Buffer.from(jpeg);
    const photo = {
      name: "照片.jpg",
      kind: "image",
      path: "assets/photo.jpg",
      storage: "git",
      hash: hashOf(bytes),
      info: { width, height },
    };
    const source = { kind: "image", media: { asset: "photo" } };
    // So long that playing does not come to its end, which would draw it once more.
    const clips = [{ id: "photo", start: "2", duration: "58", source }];
    const files = { "assets/photo.jpg": bytes };
    // More than the preview has pixels, so that it is as large while it plays as when it stands.
    const format = { id: "wide", name: "横屏", width: 1920, height: 1080, fps };
    await openFolder(page, folderOf({ assets: { photo }, files, clips, format, seconds: 60 }));
    const picture = await compositor(page);
    await picture.evaluate((wide) => {
      const drawn: string[] = [];
      Object.assign(window, { drawn });
      // A strip of it, on a small sheet.
      const sheet = OffscreenCanvasRenderingContext2D.prototype;
      const { drawImage: drawOnSheet } = sheet;
      sheet.drawImage = function (this: OffscreenCanvasRenderingContext2D, ...rest: unknown[]) {
        const [image] = rest;
        if (image instanceof ImageBitmap && image.width === wide) drawn.push("strip");
        return Reflect.apply(drawOnSheet, this, rest);
      } as typeof drawOnSheet;
      // On what people see: less than half as large, it leaves out pixels.
      const screen = CanvasRenderingContext2D.prototype;
      const { drawImage } = screen;
      screen.drawImage = function (this: CanvasRenderingContext2D, ...rest: unknown[]) {
        const [image, , , from, , , , to] = rest as [CanvasImageSource, ...number[]];
        if (image instanceof ImageBitmap) {
          const scale = ((to ?? 0) * this.getTransform().a) / (from ?? 1);
          drawn.push(scale < 0.49 ? "rough" : "even");
        }
        return Reflect.apply(drawImage, this, rest);
      } as typeof drawImage;
    }, width);
    const drawn = () =>
      picture.evaluate(() => [...(window as unknown as { drawn: string[] }).drawn]);
    const strips = async () => (await drawn()).filter((each) => each === "strip").length;
    return { picture, drawn, strips };
  }

  // Three thousand rows, 524 at a time.
  const STRIPS = 6;

  test("is made small before it shows, and not while it does", async ({ page }) => {
    test.setTimeout(120_000);
    const { drawn, strips } = await openPhoto(page);
    await goTo(page, "0:01/00");
    await expect.poll(strips).toBe(STRIPS);
    expect(new Set(await drawn())).toEqual(new Set(["strip"]));
    await goTo(page, "0:03/00");
    await expect.poll(async () => (await drawn()).at(-1)).toBe("even");
    expect(await drawn()).not.toContain("rough");
    expect(await strips()).toBe(STRIPS);
  });

  /** Plays from one moment, and lets the browser read the photo once the clock says another. */
  async function playInto(page: Page, picture: Frame, from: string, until: RegExp) {
    await picture.evaluate(() => {
      const { createImageBitmap } = window;
      const read = new Promise<void>((resolve) => Object.assign(window, { read: resolve }));
      window.createImageBitmap = (async (...rest: unknown[]) => {
        await read;
        return Reflect.apply(createImageBitmap, window, rest);
      }) as typeof createImageBitmap;
    });
    await goTo(page, from);
    await page.keyboard.press("Space");
    const clock = page.getByRole("contentinfo").getByRole("button", { name: "当前时间和总时长" });
    await expect(clock).toHaveText(until);
    await picture.evaluate(() => (window as unknown as { read(): void }).read());
  }

  for (const [name, from, until] of [
    ["that comes too late to be made small", "0:01/00", /^0:02/u],
    ["that playing starts in the middle of", "0:05/00", /^0:06/u],
  ] as const) {
    test(`${name} is drawn all the same, and gets even while it shows`, async ({ page }) => {
      test.setTimeout(120_000);
      const { picture, drawn, strips } = await openPhoto(page);
      await playInto(page, picture, from, until);
      await expect.poll(async () => (await drawn()).at(-1)).toBe("even");
      expect((await drawn())[0]).toBe("rough");
      expect(await strips()).toBe(STRIPS);
    });
  }

  test("that is not small yet is so once playing stops", async ({ page }) => {
    test.setTimeout(120_000);
    // So few frames that it stops at the one it is at, which is no news to the picture.
    const { picture, drawn, strips } = await openPhoto(page, "2");
    // Each strip waits for a timer then, which takes long enough to stop in between.
    await picture.evaluate(() => void (window.requestAnimationFrame = () => 0));
    await playInto(page, picture, "0:01/00", /^0:02/u);
    await expect.poll(drawn, { intervals: [20] }).toContain("rough");
    await page.keyboard.press("Space");
    await expect.poll(async () => (await drawn()).at(-1)).toBe("even");
    expect(await strips()).toBe(STRIPS);
  });
});

test.describe("on a dense screen, where the preview is larger than the export", () => {
  test.use({ deviceScaleFactor: 2, viewport: { width: 2000, height: 1300 } });

  test("a small video is shrunk evenly while it plays, as long as nobody lowered the quality", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const shape = { width: 1280, height: 720, fps: 30 };
    const bytes = await encodeIn(page, shape, 180);
    const film = {
      name: "数字.mp4",
      kind: "video",
      path: "assets/film.mp4",
      storage: "git",
      hash: hashOf(bytes),
      info: { ...shape, fps: "30", duration: "6" },
    };
    const source = { kind: "video", media: { asset: "film" } };
    const properties = { "transform.scale": 0.3 };
    const clips = [{ id: "film", start: "0", duration: "6", source, properties }];
    await openFolder(
      page,
      folderOf({ assets: { film }, files: { "assets/film.mp4": bytes }, clips }),
    );
    const picture = await compositor(page);
    await picture.evaluate(() => {
      const seen = Object.assign(window, { halves: 0 });
      const { drawImage } = OffscreenCanvasRenderingContext2D.prototype;
      OffscreenCanvasRenderingContext2D.prototype.drawImage = function (
        this: OffscreenCanvasRenderingContext2D,
        ...rest: unknown[]
      ) {
        if (this.canvas.width === 640) seen.halves += 1;
        return Reflect.apply(drawImage, this, rest);
      } as typeof drawImage;
    });
    const preview = content(page, "preview");
    /** How many frames of the video were halved in a second and a half of playing, and at what size. */
    const played = async () => {
      await goTo(page, "0:00/00");
      await preview.getByRole("button", { name: "播放", exact: true }).click();
      await page.waitForTimeout(700);
      const read = () =>
        picture.evaluate(() => {
          const seen = window as unknown as { halves: number };
          const halves = seen.halves;
          seen.halves = 0;
          return { halves, width: document.querySelector("canvas")?.width };
        });
      await read();
      await page.waitForTimeout(1500);
      const now = await read();
      await preview.getByRole("button", { name: "暂停", exact: true }).click();
      return now;
    };
    await choose(page, "全分辨率");
    const full = await played();
    // Fewer pixels than it has on the screen, and still all of the export.
    expect(full.width).toBe(640);
    expect(full.halves).toBeGreaterThan(0);
    await choose(page, "1/2");
    expect(await played()).toEqual({ halves: 0, width: 320 });
  });
});
