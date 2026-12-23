import type { Page } from "@playwright/test";
import {
  canCapture,
  colorAt,
  goTo,
  importFolder,
  openForScenes,
  projectFolder,
} from "./scene-support.ts";
import { content, expect, test } from "./support.ts";

/** The pictures of scenes on the timeline, and what they must not cost. */

test.use({ withProject: false });
// Pictures of scenes are captured ones: as normal pages they are only shown.
test.skip(!canCapture, "needs a browser that can capture");

const card = (color: string) => ({
  "index.html": `<!doctype html><style>html,body{margin:0;height:100%;background:${color}}</style>`,
});

/** How many pixels of the timeline have a color, or nearly: scenes fill their pictures with it. */
const pixelsOf = (page: Page, color: readonly [number, number, number]) =>
  content(page, "timeline")
    .locator("canvas")
    .evaluateAll((canvases, [red, green, blue]) => {
      let count = 0;
      for (const canvas of canvases as HTMLCanvasElement[]) {
        if (canvas.width === 0 || canvas.height === 0) continue;
        const copy = new OffscreenCanvas(canvas.width, canvas.height).getContext("2d");
        copy?.drawImage(canvas, 0, 0);
        const data = copy?.getImageData(0, 0, canvas.width, canvas.height).data ?? [];
        for (let at = 0; at < data.length; at += 4) {
          const off =
            Math.abs((data[at] ?? 0) - red) +
            Math.abs((data[at + 1] ?? 0) - green) +
            Math.abs((data[at + 2] ?? 0) - blue);
          if (off < 24) count += 1;
        }
      }
      return count;
    }, color);

test("show scenes on their clips", async ({ page }) => {
  await openForScenes(page);
  const pieces = Array.from({ length: 6 }, (_, index) => ({
    scene: "b",
    start: String(10 + index * 2),
    duration: "2",
    offset: String(index * 2),
  }));
  await importFolder(
    page,
    projectFolder({ a: card("#e02020"), b: card("#20c040"), c: card("#2040e0") }, [
      { scene: "a", start: "0", duration: "8" },
      ...pieces,
      { scene: "c", start: "0", duration: "20", above: true },
    ]),
  );
  for (const color of [
    [224, 32, 32],
    [32, 192, 64],
    [32, 64, 224],
  ] as const) {
    await expect.poll(() => pixelsOf(page, color), { timeout: 60_000 }).toBeGreaterThan(500);
  }
});

test("run a scene that hangs once, however it is cut, and leave the rest to the preview and exports", async ({
  page,
  problems,
}) => {
  test.setTimeout(300_000);
  const said: string[] = [];
  page.on("console", (message) => {
    if (message.text().includes("No picture of this scene")) said.push(message.text());
  });
  await openForScenes(page);
  await importFolder(
    page,
    projectFolder(
      {
        a: card("#c00000"),
        bad: { "index.html": `<!doctype html><script>for (;;);</script>` },
        b: card("#00c000"),
      },
      [
        { scene: "a", start: "0", duration: "5" },
        ...Array.from({ length: 10 }, (_, index) => ({
          scene: "bad",
          start: String(5 + index),
          duration: "1",
          offset: String(index),
        })),
        { scene: "b", start: "22", duration: "5" },
      ],
    ),
  );
  await expect.poll(() => colorAt(page, 10, 10), { timeout: 60_000 }).toEqual([192, 0, 0, 255]);
  await expect.poll(() => said.length, { timeout: 120_000 }).toBe(1);
  // Long enough for the next one to start, which would hang for as long again.
  await page.waitForTimeout(5000);
  await expect(page.locator('iframe[data-compositor="clips"]')).toHaveCount(0);
  await goTo(page, "0:24/00");
  await expect.poll(() => colorAt(page, 10, 10), { timeout: 60_000 }).toEqual([0, 192, 0, 255]);
  const download = page.waitForEvent("download", { timeout: 90_000 });
  await page.locator("header").getByRole("button", { name: "文件", exact: true }).click();
  await page.getByRole("menu").getByRole("menuitem", { name: "导出当前画面（PNG）" }).click();
  await download;
  expect(said).toHaveLength(1);
  // What the page says of the scene that hangs is what this is about.
  problems.splice(0);
});
