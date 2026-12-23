import { readFile } from "node:fs/promises";
import type { Download, Locator, Page } from "@playwright/test";
import { ALL_FORMATS, BufferSource, Input } from "mediabunny";
import { chooseFromMenu, content, devPageOnly, expect, showTab, tab, test } from "./support.ts";

/**
 * Captions as people make them: out of a file, a script or the keyboard, changed one by one or all
 * at once, and out again in the picture of a video or as a file next to it.
 */

devPageOnly("window.aqState");
test.use({ viewport: { width: 1440, height: 900 } });
test.setTimeout(180_000);

const MOD = process.platform === "darwin" ? "Meta" : "Control";

interface Said {
  readonly start: string;
  readonly text: string;
  readonly second?: string;
}

/** The captions of the project in the order of time, whatever track they are on. */
const captionsOf = (page: Page): Promise<readonly Said[]> =>
  page.evaluate(() => {
    type Clip = {
      readonly track: string;
      readonly start: string;
      readonly source: { readonly kind: string; readonly text: string; readonly second?: string };
    };
    const { timelines } = (
      window as unknown as {
        aqState(): {
          timelines: {
            main: { clips: Record<string, Clip>; tracks: Record<string, { kind: string }> };
          };
        };
      }
    ).aqState();
    const { clips, tracks } = timelines.main;
    const seconds = (time: string) => {
      const [n = 0, d = 1] = time.split("/").map(Number);
      return n / d;
    };
    return Object.values(clips)
      .filter(({ track }) => tracks[track]?.kind === "caption")
      .toSorted((a, b) => seconds(a.start) - seconds(b.start))
      .map(({ start, source: { text, second } }) => ({
        start,
        text,
        ...(second !== undefined && { second }),
      }));
  });
const textsOf = async (page: Page) => (await captionsOf(page)).map(({ text }) => text);

const panel = (page: Page) => content(page, "captions");
const rows = (page: Page) => panel(page).getByRole("listitem");
/** What a row says. The field for it is only there once the mouse or the keyboard is at the row. */
const said = (row: Locator, name: "text" | "second" = "text") =>
  row.locator(`[data-field="${name}"]`);
const field = (row: Locator) => said(row).locator("textarea");
async function undo(page: Page, what: string) {
  const header = page.locator("header");
  await header.getByRole("button", { name: "编辑", exact: true }).click();
  await page.getByRole("menuitem", { name: `撤销：${what}`, exact: true }).click();
}

const clock = (seconds: number, mark = ",") => {
  const ms = Math.round(seconds * 1000);
  const two = (value: number) => String(value).padStart(2, "0");
  const [h, m, s] = [Math.floor(ms / 3.6e6), Math.floor(ms / 6e4) % 60, Math.floor(ms / 1000) % 60];
  return `${two(h)}:${two(m)}:${two(s)}${mark}${String(ms % 1000).padStart(3, "0")}`;
};
const srt = (count: number, lines: (index: number) => readonly string[], every = 2) =>
  Array.from({ length: count }, (_, index) =>
    [
      index + 1,
      `${clock(index * every)} --> ${clock((index + 0.75) * every)}`,
      ...lines(index),
      "",
    ].join("\n"),
  ).join("\n");

/** Files from the computer that people drop somewhere. */
async function drop(
  target: Locator,
  files: readonly { readonly name: string; readonly text: string }[],
  at?: { readonly x: number; readonly y: number },
) {
  const dataTransfer = await target.page().evaluateHandle((all) => {
    const transfer = new DataTransfer();
    for (const { name, text } of all) transfer.items.add(new File([text], name));
    return transfer;
  }, files);
  const box = await target.boundingBox();
  if (!box) throw new Error("Nothing to drop on");
  const place = {
    clientX: box.x + (at?.x ?? box.width / 2),
    clientY: box.y + (at?.y ?? box.height / 2),
  };
  for (const type of ["dragenter", "dragover", "drop"])
    await target.dispatchEvent(type, { dataTransfer, ...place });
}

const assets = (page: Page) => content(page, "assets").locator("> *").first();
const bytesOf = async (download: Download) => readFile(await download.path());

test("two hundred bilingual captions: in, one changed, words replaced, shifted, and out again", async ({
  page,
}) => {
  await showTab(page, "assets");
  const file = srt(200, (index) => [
    `原子的中间是原子核 ${index}`,
    `The nucleus is inside ${index}`,
  ]);
  await drop(assets(page), [{ name: "旁白.srt", text: file }]);
  await expect(rows(page).first()).toBeVisible();
  await expect(panel(page)).toContainText("200 条");
  // The timeline stays in sight beside the list.
  await expect(content(page, "timeline")).toBeVisible();
  expect(await captionsOf(page)).toHaveLength(200);
  expect((await captionsOf(page))[199]).toEqual({
    start: "398",
    text: "原子的中间是原子核 199",
    second: "The nucleus is inside 199",
  });

  // One of them, in place.
  await said(rows(page).nth(2)).click();
  await page.keyboard.press("End");
  await page.keyboard.type("，很小");
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await textsOf(page))[2]).toBe("原子的中间是原子核 2，很小");

  // All of them: how many there are, and one step that takes them all back.
  await page.keyboard.press(`${MOD}+f`);
  await page.keyboard.type("原子核");
  await expect(panel(page).getByRole("search")).toContainText("/200");
  await panel(page).getByRole("textbox", { name: "替换成" }).fill("核");
  await panel(page).getByRole("button", { name: "全部替换" }).click();
  await expect.poll(async () => (await textsOf(page))[150]).toBe("原子的中间是核 150");
  expect((await textsOf(page)).filter((text) => text.includes("原子核"))).toEqual([]);
  await undo(page, "替换字幕里的字");
  await expect
    .poll(async () => (await textsOf(page)).filter((text) => text.includes("原子核")).length)
    .toBe(200);
  expect((await textsOf(page))[2]).toBe("原子的中间是原子核 2，很小");

  // Later by half a second, all of them.
  await panel(page).getByRole("button", { name: "平移时间" }).first().click();
  await panel(page).getByRole("button", { name: "推后" }).click();
  await expect.poll(async () => (await captionsOf(page))[1]?.start).toBe("2.5");

  // And out again, as it came in but for what was changed.
  await panel(page).getByRole("button", { name: "导出" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: /^SRT.*双语$/ }).click();
  const saved = (await bytesOf(await download)).toString();
  expect(saved.split("\n").slice(10, 14)).toEqual([
    "3",
    `${clock(4.5)} --> ${clock(6)}`,
    "原子的中间是原子核 2，很小",
    "The nucleus is inside 2",
  ]);
});

test("ten captions from nothing, without leaving the keyboard", async ({ page }) => {
  await chooseFromMenu(page, "视图", "字幕");
  await panel(page).getByRole("button", { name: "写第一条" }).click();
  const lines = Array.from({ length: 10 }, (_, index) => `第 ${index + 1} 句话`);
  for (const line of lines) {
    await page.keyboard.type(line);
    await page.keyboard.press("Enter");
  }
  await expect.poll(() => textsOf(page)).toEqual(lines);
  // The next one is only there once it says something.
  await expect(rows(page)).toHaveCount(11);
  await page.keyboard.press("Escape");

  // In the middle Enter makes two of one, and Backspace at the start one of two.
  await said(rows(page).nth(1)).click();
  await page.keyboard.press("Home");
  for (let step = 0; step < 3; step += 1) await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await textsOf(page)).slice(1, 3)).toEqual(["第 2", "句话"]);
  await page.keyboard.press("Backspace");
  await expect.poll(async () => (await textsOf(page))[1]).toMatch(/^第 2\s*句话$/);
  expect(await textsOf(page)).toHaveLength(10);
});

test("a file on the timeline starts where it is dropped, and a caption opens its row", async ({
  page,
}) => {
  const stage = content(page, "timeline").locator("canvas").last();
  await drop(stage, [{ name: "a.srt", text: srt(3, (index) => [`第 ${index + 1} 句`], 1) }], {
    x: 300,
    y: 90,
  });
  await expect(rows(page)).toHaveCount(3);
  const [first] = await captionsOf(page);
  expect(first?.start).not.toBe("0");

  // Twice on it: its row has the keyboard, whole. The first one is where the file was dropped, on
  // the track of captions, which is the first of all.
  await tab(page, "captions").getByRole("button").click();
  await expect(rows(page)).toHaveCount(0);
  const box = await stage.boundingBox();
  if (!box) throw new Error("No timeline");
  await expect
    .poll(async () => {
      await page.mouse.dblclick(box.x + 306, box.y + 45);
      return rows(page).count();
    })
    .toBe(3);
  await expect(field(rows(page).first())).toBeFocused();
});

test("two thousand captions scroll and take typing without holding anybody up", async ({
  page,
}) => {
  await showTab(page, "assets");
  const file = srt(2000, (index) => [`这是第 ${index} 条字幕，长一点的一句话`]);
  await drop(assets(page), [{ name: "长.srt", text: file }]);
  await expect(panel(page)).toContainText("2000 条", { timeout: 60_000 });
  // Only those that show are on the page.
  expect(await rows(page).count()).toBeLessThan(80);
  const list = panel(page).getByRole("list");
  const gaps = await list.evaluate(async (element) => {
    const between: number[] = [];
    let before = performance.now();
    for (let step = 0; step < 90; step += 1) {
      element.scrollTop += 60;
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const now = performance.now();
      between.push(now - before);
      before = now;
    }
    return between.toSorted((a, b) => a - b);
  });
  const at = (share: number) => (gaps[Math.floor(gaps.length * share)] ?? 0).toFixed(1);
  console.log(`Frames of scrolling: half within ${at(0.5)} ms, nine of ten within ${at(0.9)} ms`);
  expect(await rows(page).count()).toBeLessThan(80);
  await list.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await expect(rows(page).last()).toContainText("2000");
  const last = field(rows(page).last());
  await said(rows(page).last()).click({ position: { x: 20, y: 8 } });
  await page.keyboard.press("End");
  const typed = await page.evaluate(() => performance.now());
  await page.keyboard.type("一二三四五六七八九十");
  await expect(last).toHaveValue(/一二三四五六七八九十$/);
  const took = (await page.evaluate(() => performance.now())) - typed;
  console.log(`Ten characters: ${took.toFixed(0)} ms`);
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await textsOf(page)).at(-1)).toMatch(/一二三四五六七八九十$/);
});

test("a script becomes captions over a stretch, and one step takes it back", async ({ page }) => {
  await chooseFromMenu(page, "视图", "字幕");
  await panel(page).getByRole("button", { name: "粘贴文稿" }).click();
  const script = "大家好，今天我们聊聊复利。它为什么被叫做第八大奇迹？先看一个最简单的例子。";
  await page.keyboard.insertText(script);
  await page.getByRole("button", { name: "变成字幕" }).click();
  await expect(rows(page).first()).toBeVisible();
  expect((await textsOf(page)).join("")).toBe(script);
  await undo(page, "文稿变成字幕");
  await expect.poll(() => textsOf(page)).toEqual([]);
});

test("the captions of a track change their style together, or only the chosen ones, a step each", async ({
  page,
}) => {
  await showTab(page, "assets");
  await drop(assets(page), [{ name: "a.srt", text: srt(6, (index) => [`第 ${index + 1} 句`]) }]);
  await expect(rows(page)).toHaveCount(6);
  /** The look of the track, and how many captions have one of their own. */
  const looks = () =>
    page.evaluate(() => {
      type Main = {
        readonly tracks: Record<string, { readonly kind: string }>;
        readonly clips: Record<string, { readonly properties?: object }>;
      };
      const { aqState } = window as unknown as {
        aqState(): { readonly timelines: { readonly main: Main } };
      };
      const { tracks, clips } = aqState().timelines.main;
      return {
        track: JSON.stringify(Object.values(tracks).find(({ kind }) => kind === "caption")),
        own: Object.values(clips).filter(
          ({ properties }) => Object.keys(properties ?? {}).length > 0,
        ).length,
      };
    });
  const plain = await looks();
  const tools = panel(page).getByRole("toolbar", { name: "字幕", exact: true });
  await tools.getByRole("button", { name: "整轨的样式" }).click();
  const styles = page.getByRole("dialog", { name: "整轨的样式" });
  await styles.getByRole("button", { name: "黄字字幕" }).click();
  await expect(styles.getByRole("button", { name: "黄字字幕" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const yellow = await looks();
  expect(yellow.track).not.toBe(plain.track);
  expect(yellow.own).toBe(0);
  await page.keyboard.press("Escape");
  await expect(styles).toBeHidden();

  await said(rows(page).nth(1)).click();
  await rows(page)
    .nth(3)
    .locator('[class*="_number_"]')
    .click({ modifiers: ["Shift"] });
  const chosen = panel(page).getByRole("toolbar", { name: "选中的字幕" });
  await chosen.getByRole("button", { name: "样式", exact: true }).click();
  await page
    .getByRole("dialog", { name: "3 条字幕的样式" })
    .getByRole("button", { name: "底条字幕" })
    .click();
  await expect.poll(looks).toEqual({ track: yellow.track, own: 3 });
  await page.keyboard.press("Escape");

  // Those that have a look of their own can follow the others again.
  await tools.getByRole("button", { name: "整轨的样式" }).click();
  await styles.getByRole("button", { name: "3 条有自己的样式，也一起换" }).click();
  await expect.poll(looks).toEqual(yellow);
  await page.keyboard.press("Escape");
  await page.locator("header").getByRole("button", { name: "撤销", exact: true }).click();
  await expect.poll(async () => (await looks()).own).toBe(3);
  await page.locator("header").getByRole("button", { name: "撤销", exact: true }).click();
  await expect.poll(looks).toEqual(yellow);
  await page.locator("header").getByRole("button", { name: "撤销", exact: true }).click();
  await expect.poll(looks).toEqual(plain);
  await expect(rows(page)).toHaveCount(6);
});

/** How many pixels of a video are bright, half a second in: the words, on black. */
const brightIn = (page: Page, video: Buffer): Promise<number> =>
  page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const element = document.createElement("video");
    element.muted = true;
    element.src = URL.createObjectURL(new Blob([bytes], { type: "video/mp4" }));
    await new Promise((resolve, reject) => {
      element.addEventListener("seeked", resolve, { once: true });
      const fail = () => reject(new Error(element.error?.message));
      element.addEventListener("error", fail, { once: true });
      element.currentTime = 0.5;
    });
    const canvas = new OffscreenCanvas(element.videoWidth, element.videoHeight);
    const context = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D;
    context.drawImage(element, 0, 0);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    let count = 0;
    for (let at = 0; at < data.length; at += 4) if ((data[at] as number) > 128) count += 1;
    return count;
  }, video.toString("base64"));

/** Exports with the captions as told: the video, and what else landed in the downloads. */
async function exportVideo(page: Page, { inPicture }: { readonly inPicture: boolean }) {
  const downloads: Download[] = [];
  const note = (download: Download) => void downloads.push(download);
  page.on("download", note);
  await chooseFromMenu(page, "文件", "导出…");
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("checkbox", { name: "烧进画面" }).setChecked(inPicture);
  await dialog.getByRole("checkbox", { name: "另存 SRT" }).setChecked(true);
  await dialog.getByRole("button", { name: "导出", exact: true }).click();
  // The video and the subtitles, which go by the same name.
  await expect.poll(() => downloads.length, { timeout: 120_000 }).toBe(2);
  page.off("download", note);
  const named = (ending: string) =>
    downloads.find((each) => each.suggestedFilename().endsWith(ending)) as Download;
  const [video, subtitles] = [named(".mp4"), named(".srt")];
  expect(subtitles.suggestedFilename()).toBe(video.suggestedFilename().replace(/\.mp4$/, ".srt"));
  const bytes = await bytesOf(video);
  const input = new Input({
    formats: ALL_FORMATS,
    source: new BufferSource(new Uint8Array(bytes).buffer),
  });
  return {
    seconds: await input.computeDuration(),
    bright: await brightIn(page, bytes),
    subtitles: (await bytesOf(subtitles)).toString(),
  };
}

test("a video has the captions in its picture, or none, and the file next to it matches", async ({
  page,
}) => {
  await showTab(page, "assets");
  const file = srt(2, (index) => [`第 ${index + 1} 句字幕，写得长一点`], 1);
  await drop(assets(page), [{ name: "a.srt", text: file }]);
  await expect(rows(page)).toHaveCount(2);
  const burned = await exportVideo(page, { inPicture: true });
  const clean = await exportVideo(page, { inPicture: false });
  expect(clean.seconds).toBeCloseTo(burned.seconds, 2);
  expect(burned.bright).toBeGreaterThan(1000);
  expect(clean.bright).toBe(0);
});
