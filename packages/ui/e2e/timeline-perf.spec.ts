import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { importFolder, needsPlainStage, openForScenes, projectFolder } from "./scene-support.ts";
import { content, expect, test } from "./support.ts";

/**
 * What moving through a long timeline costs a frame: 5000 clips of scenes, colours and pictures of
 * their own, scrolled and zoomed. The numbers are the point: it only fails far off.
 */
const CLIPS = 5000;
const STEPS = 60;
const AVERAGE_FRAME_MS = 16;

test.use({ withProject: false });
test.setTimeout(300_000);
needsPlainStage();

const stage = (page: Page) =>
  content(page, "timeline").getByRole("group", { name: "时间轴", exact: true });

const card = (color: string, text: string) =>
  `<!doctype html><style>html,body{margin:0;height:100%}body{background:${color};color:#fff;font:120px sans-serif;display:grid;place-items:center}</style><p>${text}</p>`;

declare global {
  interface Window {
    frameSpent: Map<number, number>;
  }
}

const countFrames = (page: Page) =>
  page.addInitScript(() => {
    if (window !== window.top) return;
    window.frameSpent = new Map();
    const original = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) =>
      original((now) => {
        const started = performance.now();
        callback(now);
        const spent = performance.now() - started;
        window.frameSpent.set(now, (window.frameSpent.get(now) ?? 0) + spent);
      });
  });

async function measure(page: Page, name: string, act: () => Promise<void>) {
  await page.evaluate(() => window.frameSpent.clear());
  await act();
  const measured = await page.evaluate(() => {
    const costs = [...window.frameSpent.values()].toSorted((a, b) => a - b);
    const total = costs.reduce((sum, cost) => sum + cost, 0);
    return {
      frames: costs.length,
      average: Number((total / Math.max(costs.length, 1)).toFixed(2)),
      p95: Number((costs[Math.floor(costs.length * 0.95)] ?? 0).toFixed(2)),
      worst: Number((costs.at(-1) ?? 0).toFixed(2)),
    };
  });
  console.log(`${name}: ${JSON.stringify(measured)}`);
  expect(measured.average, name).toBeLessThan(AVERAGE_FRAME_MS);
}

test("scrolling and zooming a timeline of 5000 clips costs little a frame", async ({ page }) => {
  await countFrames(page);
  await openForScenes(page);
  const folder = projectFolder(
    {
      a: { "index.html": card("#7a3cc2", "甲") },
      b: { "index.html": card("#c2543c", "乙") },
      c: { "index.html": card("#2f7a5a", "丙") },
    },
    Array.from({ length: CLIPS }, (_, index) => ({
      id: `c${index}`,
      scene: "abc"[index % 3] as string,
      start: String(index),
      duration: "1",
    })),
  );
  const path = join(folder, "timelines/main/timeline.json");
  const timeline = JSON.parse(readFileSync(path, "utf8")) as { sections: { duration: string }[] };
  for (const section of timeline.sections) section.duration = String(CLIPS);
  writeFileSync(path, JSON.stringify(timeline));
  await importFolder(page, folder);
  await expect(stage(page)).toBeVisible();
  await stage(page).focus();
  const box = await stage(page).boundingBox();
  if (!box) throw new Error("no timeline");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);

  const wheel = (x: number, y: number) => async () => {
    for (let step = 0; step < STEPS; step += 1) {
      await page.mouse.wheel(x, y);
      await page.waitForTimeout(16);
    }
  };
  // Everything in the window: thousands of clips a few pixels wide.
  await page.keyboard.press("\\");
  await page.waitForTimeout(1000);
  await measure(page, "scrolling, all of it on screen", wheel(40, 0));
  await page.keyboard.down("Control");
  await measure(page, "zooming in", wheel(0, -60));
  await page.keyboard.up("Control");
  await measure(page, "scrolling, some clips on screen", wheel(300, 0));
  await page.waitForTimeout(4000);
  await measure(page, "scrolling back, over what has been shown", wheel(-300, 0));
  await page.keyboard.down("Control");
  await measure(page, "zooming out", wheel(0, 60));
  await page.keyboard.up("Control");
});
