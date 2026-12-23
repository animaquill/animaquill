import { parseTime, toSeconds } from "@animaquill/schema";
import type { Page } from "@playwright/test";
import { clips, panel as properties } from "./property-helpers.ts";
import { exported, soundOf } from "./speed-support.ts";
import { content, devPageOnly, expect, resourcesIn, showTab, test } from "./support.ts";

/**
 * Music and sound effects that come with the editor: hearing one in the assets tab, putting them on
 * the timeline, giving a clip another one, and what comes out of the export.
 */

test.describe.configure({ timeout: 120_000 });
devPageOnly("window.aqTool and window.aqExecute");

const assets = (page: Page) => content(page, "assets");
const card = (page: Page, name: string) =>
  resourcesIn(page, "assets").filter({ hasText: name }).first();
const stage = (page: Page) => content(page, "timeline").getByRole("group", { name: "时间轴" });

async function openSounds(page: Page) {
  await showTab(page, "assets");
  await assets(page).getByRole("tab", { name: "内置" }).click();
  await assets(page).getByRole("radio", { name: "声音", exact: true }).check({ force: true });
  await expect(resourcesIn(page, "assets")).toHaveCount(12);
}

interface Clip {
  readonly id: string;
  readonly name?: string;
  readonly track: string;
  readonly start: string;
  readonly duration: string;
  readonly properties?: Readonly<Record<string, unknown>>;
}

const clipsOf = (page: Page) =>
  page.evaluate(() => {
    const { timelines } = (
      window as unknown as { aqState: () => { timelines: Record<string, { clips: object }> } }
    ).aqState();
    return Object.values(timelines["main"]!.clips) as Clip[];
  });

const run = (page: Page, call: object) =>
  page.evaluate((given) => {
    const { aqExecute } = window as unknown as { aqExecute: (call: object) => { ok: boolean } };
    return aqExecute(given).ok;
  }, call);

/** Something to look at for so many seconds, which says how long the film is. */
async function film(page: Page, seconds: number) {
  await run(page, {
    type: "track.add",
    params: { timeline: "main", id: "picture", kind: "video" },
  });
  const source = { kind: "color", color: "#204060" };
  const clip = { timeline: "main", track: "picture", id: "film", start: "0" };
  const params = { ...clip, duration: String(seconds), source };
  expect(await run(page, { type: "clip.add", params })).toBe(true);
}

/** What the mix of the export measures over a part of the timeline, or of one clip. */
const heard = (page: Page, args: object) =>
  page.evaluate(
    (given) =>
      (
        window as unknown as {
          aqTool: (
            name: string,
            args: object,
          ) => Promise<{
            isError: boolean;
            text: string;
            data?: { listen?: { silent?: boolean; peak?: number } };
          }>;
        }
      ).aqTool("aq_audio_analyze", given),
    args,
  );

test("music and an effect go on tracks of their own with a click each, and the export has both", async ({
  page,
}) => {
  await film(page, 4);
  await openSounds(page);
  await card(page, "明亮").click();
  await expect(clips(page)).toHaveCount(2);
  // People go on looking around: the tab stays, and says where it went.
  await expect(assets(page).getByRole("status")).toContainText("明亮");
  await card(page, "叮").click();
  await expect(clips(page)).toHaveCount(3);
  const [music, ding] = (await clipsOf(page)).filter(({ id }) => id !== "film");
  expect(music).toMatchObject({ name: "配乐 · 明亮", start: "0", duration: "4" });
  expect(ding).toMatchObject({ name: "叮", start: "0", duration: "1.5" });
  expect(ding!.track).not.toBe(music!.track);

  await page.evaluate(() => {
    const pick = async () => {
      const root = await navigator.storage.getDirectory();
      return root.getFileHandle("chosen-video", { create: true });
    };
    Object.assign(window, { showSaveFilePicker: pick });
  });
  const { rate, samples } = await soundOf(page, await exported(page));
  expect(samples.length / rate).toBeGreaterThan(3.5);
  // Sound all the way, up to where the music ends.
  for (const second of [0, 1, 2]) {
    const part = samples.slice(second * rate, (second + 1) * rate);
    const level = Math.sqrt(part.reduce((sum, value) => sum + value * value, 0) / part.length);
    expect(level, `second ${second}`).toBeGreaterThan(0.02);
  }
});

test("the properties give a clip another effect, with its name and its length", async ({
  page,
}) => {
  await film(page, 4);
  await openSounds(page);
  await card(page, "弹出").click();
  await expect(clips(page)).toHaveCount(2);
  // It is chosen already: people look at it when they want to.
  await showTab(page, "properties");
  await properties(page).getByRole("combobox", { name: "声音", exact: true }).selectOption("闪光");
  await expect
    .poll(async () => (await clipsOf(page)).find(({ id }) => id !== "film"))
    .toMatchObject({ name: "闪光", duration: "1.3", properties: { "param.kind": "闪光" } });
  await page.keyboard.press("Control+z");
  await expect
    .poll(async () => (await clipsOf(page)).find(({ id }) => id !== "film"))
    .toMatchObject({ name: "弹出", duration: "0.2" });
});

test("resting on a card plays it, the space bar too, and leaving it stops it", async ({ page }) => {
  await openSounds(page);
  const pause = assets(page).getByRole("button", { name: "暂停" });
  await card(page, "平静").hover();
  await expect(pause).toBeVisible();
  await expect(card(page, "平静").getByRole("button", { name: "暂停" })).toBeVisible();
  await page.mouse.move(700, 200);
  await expect(pause).toHaveCount(0);
  await expect(clips(page)).toHaveCount(0);

  await card(page, "闪光").focus();
  await page.keyboard.press("Space");
  await expect(clips(page)).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(clips(page)).toHaveCount(1);
});

test("dragged to the timeline, music goes on from there to the end", async ({ page }) => {
  await film(page, 10);
  await openSounds(page);
  const from = card(page, "紧张");
  await from.hover();
  await page.mouse.down();
  const box = (await from.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2 + 20, box.y + box.height / 2 + 20, { steps: 4 });
  const to = (await stage(page).boundingBox())!;
  await page.mouse.move(to.x + 420, to.y + to.height - 20, { steps: 8 });
  await page.mouse.up();
  await expect(clips(page)).toHaveCount(2);
  const music = (await clipsOf(page)).find(({ id }) => id !== "film")!;
  const [start, length] = [music.start, music.duration].map((time) => toSeconds(parseTime(time)));
  expect(start).toBeGreaterThan(0);
  expect(start! + length!).toBeCloseTo(10, 5);
});

test("every mood and every effect is heard in the mix", async ({ page }) => {
  await film(page, 6);
  await openSounds(page);
  const names = ["平静", "明亮", "好奇", "紧张"];
  names.push("转场呼啸", "弹出", "叮", "点击", "上升", "落地", "闪光", "打字");
  for (const [index, name] of names.entries()) {
    await card(page, name).click();
    // The timeline only lists the clips in sight.
    await expect.poll(async () => (await clipsOf(page)).length).toBe(index + 2);
  }
  const all = (await clipsOf(page)).filter(({ id }) => id !== "film");
  expect(all).toHaveLength(12);
  for (const { id, name } of all) {
    const { isError, text, data } = await heard(page, { clip: id });
    expect(isError, `${name}: ${text}`).toBe(false);
    expect(data?.listen?.silent, `${name}: ${text}`).not.toBe(true);
    console.log(name, text.split("\n").slice(0, 4).join(" | "));
  }
});
