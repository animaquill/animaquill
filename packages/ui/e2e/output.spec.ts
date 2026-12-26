import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { SoundMeter } from "@animaquill/audio/meter";
import { createProject, writeProject } from "@animaquill/schema";
import type { Download, Page } from "@playwright/test";
import { ALL_FORMATS, BufferSource, EncodedPacketSink, Input } from "mediabunny";
import {
  canCapture,
  chooseFolder,
  content,
  expect,
  importFolder,
  tab,
  test,
} from "./scene-support.ts";

/**
 * Exporting as people do it the first time: the button of the title bar, one more press, and there
 * is the file. What the dialog says of it is what the file then is.
 */

const FORMAT = { id: "wide", name: "横屏", width: 1280, height: 720, fps: "30" };
const dialog = (page: Page) => page.getByRole("dialog");
const shoot = (page: Page, name: string) =>
  page.screenshot({ path: test.info().outputPath(`${name}.png`) });
const exportButton = (page: Page) => page.getByTestId("title-export");
const summary = (page: Page) => dialog(page).locator("output").last();

/** A tone in a WAV file. */
function tone(seconds: number, level: number): Buffer {
  const rate = 48_000;
  const count = Math.round(seconds * rate);
  const data = Buffer.alloc(count * 2);
  for (let index = 0; index < count; index += 1) {
    const value = Math.sin((2 * Math.PI * 440 * index) / rate) * level;
    data.writeInt16LE(Math.round(value * 32767), index * 2);
  }
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

interface Clip {
  readonly id: string;
  readonly start: string;
  readonly duration: string;
  readonly source: Record<string, unknown>;
  readonly properties?: Record<string, unknown>;
}

const color = (id: string, start: number, duration: number, value: string, properties = {}) => ({
  id,
  start: String(start),
  duration: String(duration),
  source: { kind: "color", color: value },
  properties,
});

/** Green all over, with a red square that moves, and a quiet tone. */
function projectFolder(
  seconds: number,
  more: {
    readonly pictures?: readonly Clip[];
    readonly heard?: number;
    /** How loud the tone is, up to 1. */
    readonly level?: number;
    /** The page of a scene that covers the picture. */
    readonly scene?: string;
  } = {},
): string {
  const back = color("back", 0, seconds, "#208040");
  const { pictures = [back], heard = seconds, level = 0.05 } = more;
  const square = color("square", 0, seconds, "#ff0000", {
    "transform.width": 200,
    "transform.height": 200,
    "transform.x": {
      keys: [
        { time: "0", value: -500 },
        { time: String(seconds), value: 500 },
      ],
    },
  });
  const written = writeProject(createProject({ name: "第一条", format: FORMAT }));
  const path = "timelines/main/timeline.json";
  const timeline = JSON.parse(written.get(path) as string) as {
    sections: { duration?: string }[];
    tracks: { id: string; kind: string; clips: unknown[] }[];
  };
  timeline.sections = timeline.sections.map((section) => ({
    ...section,
    duration: String(seconds),
  }));
  const [video, audio] = timeline.tracks;
  if (!video || !audio) throw new Error("No tracks");
  video.clips = [...pictures];
  const sound = { kind: "audio", media: { asset: "tone" } };
  audio.clips = [{ id: "tone", start: "0", duration: String(heard), source: sound }];
  if (pictures.length === 1) {
    timeline.tracks.splice(1, 0, { id: "over", kind: "video", clips: [square] });
  }
  if (more.scene !== undefined) {
    const source = { kind: "scene", scene: "title" };
    const title = { id: "words", name: "标题", start: "0", duration: String(seconds), source };
    timeline.tracks.splice(1, 0, { id: "title", kind: "video", clips: [title] });
    const about = { name: "标题", entry: "index.html", runtime: 1 };
    written.set("scenes/title/scene.json", JSON.stringify(about));
    written.set("scenes/title/index.html", more.scene);
  }
  written.set(path, JSON.stringify(timeline));
  const asset = { name: "测试音", kind: "audio", path: "assets/tone.wav" };
  written.set("assets.json", JSON.stringify({ assets: { tone: asset } }));
  const root = join(mkdtempSync(join(tmpdir(), "animaquill-output-")), "项目");
  for (const [name, text] of [...written, ["assets/tone.wav", tone(heard, level)] as const]) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  return root;
}

async function open(page: Page, folder: string): Promise<void> {
  await chooseFolder(page, folder);
  await expect(tab(page, "preview")).toBeVisible({ timeout: 30_000 });
}

async function bytesOf(download: Download): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

/** What a player reads of a file. */
async function factsOf(file: Buffer) {
  const input = new Input({ source: new BufferSource(file), formats: ALL_FORMATS });
  const video = await input.getPrimaryVideoTrack();
  const sound = await input.getPrimaryAudioTrack();
  if (!video) throw new Error("No video");
  let frames = 0;
  for await (const _ of new EncodedPacketSink(video).packets()) frames += 1;
  return {
    codec: video.codec,
    width: video.displayWidth,
    height: video.displayHeight,
    seconds: await video.computeDuration(),
    frames,
    sound: sound?.codec,
    tags: await input.getMetadataTags(),
  };
}

/** The picture at moments of a file, as the browser plays it: how bright the middle and a corner are. */
const seenIn = (page: Page, file: Buffer, moments: readonly number[]) =>
  page.evaluate(
    async ({ base64, at }) => {
      const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
      const video = document.createElement("video");
      video.muted = true;
      video.src = URL.createObjectURL(new Blob([bytes], { type: "video/mp4" }));
      await new Promise((resolve, reject) => {
        video.addEventListener("loadeddata", resolve, { once: true });
        video.addEventListener("error", () => reject(new Error(video.error?.message)));
      });
      const seen = [];
      for (const seconds of at) {
        await new Promise((resolve) => {
          video.addEventListener("seeked", resolve, { once: true });
          video.currentTime = seconds;
        });
        const canvas = new OffscreenCanvas(video.videoWidth, video.videoHeight);
        const context = canvas.getContext("2d", { willReadFrequently: true });
        context?.drawImage(video, 0, 0);
        const pixel = (x: number, y: number) =>
          Array.from(context?.getImageData(x, y, 1, 1).data ?? []).slice(0, 3);
        seen.push({
          top: pixel(Math.floor(video.videoWidth / 2), 4),
          middle: pixel(Math.floor(video.videoWidth / 2), Math.floor(video.videoHeight / 4)),
        });
      }
      URL.revokeObjectURL(video.src);
      return seen;
    },
    { base64: file.toString("base64"), at: moments },
  );

/**
 * Starts what the dialog has and waits for the video in the downloads. A cover that goes beside it
 * can be there first.
 */
async function goAndGet(page: Page): Promise<{ readonly name: string; readonly file: Buffer }> {
  const download = page.waitForEvent("download", {
    predicate: (one) => !/\.(?:jpg|png)$/u.test(one.suggestedFilename()),
    timeout: 120_000,
  });
  await dialog(page).getByRole("button", { name: "导出", exact: true }).click();
  const got = await download;
  return { name: got.suggestedFilename(), file: await bytesOf(got) };
}

const green = ([r = 0, g = 0, b = 0]: readonly number[]) => g > 90 && r < 90 && b < 110;
const black = (pixel: readonly number[]) => Math.max(...pixel) < 24;

/** How loud the sound of a file is, in LUFS, once it is decoded. */
async function loudnessOf(page: Page, file: Buffer): Promise<number> {
  const decoded = await page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const heard = await new OfflineAudioContext(2, 1, 48_000).decodeAudioData(bytes.buffer);
    return Array.from({ length: 2 }, (_, side) => {
      const samples = new Uint8Array(heard.getChannelData(side).slice().buffer);
      let text = "";
      for (let at = 0; at < samples.length; at += 8192) {
        text += String.fromCharCode(...samples.subarray(at, at + 8192));
      }
      return btoa(text);
    });
  }, file.toString("base64"));
  const sides = decoded.map((base64) => {
    const { buffer } = Uint8Array.from(Buffer.from(base64, "base64"));
    return new Float32Array(buffer);
  });
  const seconds = (sides[0]?.length ?? 0) / 48_000;
  const meter = new SoundMeter({ rate: 48_000, channels: 2, seconds });
  meter.push(sides);
  return meter.result().integrated ?? NaN;
}

/** Levels and lengths a listener hears: the root mean square of the sound, in dB. */
async function levelOf(page: Page, file: Buffer): Promise<number> {
  return page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const heard = await new OfflineAudioContext(2, 1, 48_000).decodeAudioData(bytes.buffer);
    const samples = heard.getChannelData(0).subarray(24_000, 72_000);
    const sum = samples.reduce((all, one) => all + one * one, 0);
    return 10 * Math.log10(sum / samples.length);
  }, file.toString("base64"));
}

test.use({ withProject: false });

test("two presses make the file, and what the dialog said of it is so", async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, projectFolder(3));
  await exportButton(page).click();
  await expect(dialog(page).getByRole("button", { name: "导出", exact: true })).toBeFocused();
  await expect(summary(page)).toHaveText(
    /^MP4 · H\.264 \+ (?:AAC|Opus) · 1280×720 · 30 帧 · 0:03 · 约 /u,
    { timeout: 60_000 },
  );
  const said = (await summary(page).textContent()) ?? "";
  const { name, file } = await goAndGet(page);
  expect(name).toBe("第一条.mp4");
  const facts = await factsOf(file);
  expect(facts).toMatchObject({ codec: "avc", width: 1280, height: 720, frames: 90 });
  expect(facts.seconds).toBeCloseTo(3, 1);
  expect(facts.tags.title).toBe("第一条");
  // About as large as it said: within three tenths of what came of it.
  const [, amount = "0", unit] = /约 ([\d.]+) (KB|MB)/u.exec(said) ?? [];
  const about = Number(amount) * (unit === "MB" ? 1e6 : 1e3);
  console.log(`said ${about}, is ${file.length}`);
  expect(Math.abs(about / file.length - 1)).toBeLessThan(0.3);
  // The picture is there from the first frame to the last one.
  const seen = await seenIn(page, file, [0, 1.5, 2.98]);
  for (const { top } of seen) expect(green(top), String(top)).toBe(true);
  // A tone of -26 dB peak comes out at the loudness of players: -14 LUFS, and a sine at 440 Hz in
  // both channels reads within a decibel of its level summed over them.
  const level = await levelOf(page, file);
  expect(level).toBeGreaterThan(-19);
  expect(level).toBeLessThan(-15);
  // What came of it is behind the button, until people looked.
  await expect(exportButton(page)).toHaveAttribute("data-state", "done");
  await exportButton(page).click();
  await expect(dialog(page)).toContainText("1280×720 · 0:03");
  await expect(dialog(page)).toContainText("-14.0 LUFS");
  await expect(dialog(page)).toContainText("没有发现问题");
  await page.keyboard.press("Escape");
  await expect(exportButton(page)).toHaveAttribute("data-state", "idle");
});

test("the file plays right where it says that it is done", async ({ page }) => {
  test.setTimeout(120_000);
  // Where the dialog for saving would put it: a test cannot answer that one.
  await page.addInitScript(() => {
    const pick = async ({ suggestedName }: { suggestedName: string }) =>
      (await navigator.storage.getDirectory()).getFileHandle(suggestedName, { create: true });
    Object.assign(window, { showSaveFilePicker: pick });
  });
  await page.reload();
  await open(page, projectFolder(1));
  await page.keyboard.press("Control+m");
  await dialog(page).getByLabel("存到").selectOption({ label: "每次选位置" });
  await dialog(page).getByRole("button", { name: "导出", exact: true }).click();
  await expect(exportButton(page)).toHaveAttribute("data-state", "done", { timeout: 90_000 });
  await exportButton(page).click();
  // Of a place people picked the page knows only the name, which is said once.
  await expect(dialog(page).getByText(/\.mp4$/u)).toHaveCount(1);
  await expect(dialog(page).getByRole("button", { name: "复制位置" })).toHaveCount(0);
  await dialog(page).getByRole("button", { name: "播放", exact: true }).click();
  const player = dialog(page).locator("video");
  await expect
    .poll(() => player.evaluate((video: HTMLVideoElement) => video.currentTime))
    .toBeGreaterThan(0.2);
  await shoot(page, "output-plays");
});

test("another shape shows what becomes of the picture, and is exported so", async ({ page }) => {
  test.setTimeout(180_000);
  await open(page, projectFolder(1));
  await page.keyboard.press("Control+m");
  const card = dialog(page).getByRole("radio", { name: /^竖屏/u });
  await expect(dialog(page).getByRole("radiogroup", { name: "比例不同时" })).toHaveCount(0);
  await card.click();
  await expect(card).toHaveAttribute("aria-checked", "true");
  await expect(summary(page)).toContainText("1080×1920");
  const fits = dialog(page).getByRole("radiogroup", { name: "比例不同时" });
  await expect(fits.getByRole("radio")).toHaveText(["裁满", "留黑边", "模糊背景"]);
  // Each is drawn from the picture of the project, not described.
  await expect(fits.locator("canvas[data-ready=true]")).toHaveCount(3, { timeout: 30_000 });
  await expect(dialog(page).getByLabel("文件名")).toHaveValue("第一条-竖屏");
  const cut = await goAndGet(page);
  expect(cut.name).toBe("第一条-竖屏.mp4");
  expect(await factsOf(cut.file)).toMatchObject({ width: 1080, height: 1920, frames: 30 });
  expect(green((await seenIn(page, cut.file, [0.5]))[0]?.top ?? [])).toBe(true);

  // The dialog has what was chosen last for this project.
  await page.keyboard.press("Control+m");
  await expect(card).toHaveAttribute("aria-checked", "true");
  await fits.getByRole("radio", { name: "留黑边" }).click();
  const whole = await goAndGet(page);
  const facts = await factsOf(whole.file);
  expect(facts).toMatchObject({ width: 1080, height: 1920, frames: 30 });
  expect(black((await seenIn(page, whole.file, [0.5]))[0]?.top ?? [255])).toBe(true);
});

test("the keyboard goes through it, and people's own preset is there the next time", async ({
  page,
}) => {
  await open(page, projectFolder(1));
  await page.keyboard.press("Control+m");
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);

  await page.keyboard.press("Control+m");
  const project = dialog(page).getByRole("radio", { name: /^和项目一样/u });
  await project.focus();
  await page.keyboard.press("ArrowRight");
  await expect(dialog(page).getByRole("radio", { checked: true })).toBeFocused();
  await expect(project).toHaveAttribute("aria-checked", "false");
  await page.keyboard.press("ArrowLeft");
  await dialog(page).getByLabel("帧率").selectOption("24");
  await dialog(page).getByLabel("画质").selectOption({ label: "文件小" });
  await dialog(page).getByRole("button", { name: "存为预设" }).click();
  await dialog(page).getByLabel("预设的名字").fill("发给客户看");
  await page.keyboard.press("Enter");
  const own = dialog(page).getByRole("radio", { name: /^发给客户看/u });
  await expect(own).toHaveAttribute("aria-checked", "true");
  await project.click();
  await expect(dialog(page).getByLabel("帧率")).toHaveValue("30");
  await expect(own).toHaveAttribute("aria-checked", "false");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+m");
  await own.click();
  await expect(summary(page)).toContainText("24 帧");
  // Enter exports, from a field too.
  const download = page.waitForEvent("download", { timeout: 60_000 });
  await dialog(page).getByLabel("文件名").fill("给客户：第一版");
  await page.keyboard.press("Enter");
  const got = await download;
  expect(got.suggestedFilename()).toBe("给客户：第一版.mp4");
  expect((await factsOf(await bytesOf(got))).frames).toBe(24);
});

test("the button shows how far it is, while people go on, and stops it", async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, projectFolder(60));
  await exportButton(page).click();
  await dialog(page).getByRole("button", { name: "导出", exact: true }).click();
  await expect(exportButton(page)).toHaveAttribute("data-state", "running", { timeout: 30_000 });
  await expect.poll(() => page.title(), { timeout: 60_000 }).toMatch(/^\d+% · /u);
  await exportButton(page).click();
  await expect(dialog(page)).toContainText("第一条.mp4");
  await expect(dialog(page).getByRole("status")).toContainText("%", { timeout: 60_000 });
  // It is no wall: the timeline is there to work on.
  await page.keyboard.press("Escape");
  const clips = content(page, "timeline").getByRole("option");
  const before = await clips.count();
  const clip = await clips.last().boundingBox();
  if (!clip) throw new Error("No clip");
  await page.mouse.click(clip.x + 40, clip.y + clip.height / 2);
  await page.keyboard.press("Delete");
  await expect(clips).toHaveCount(before - 1);
  await expect(exportButton(page)).toHaveAttribute("data-state", "running");
  await exportButton(page).click();
  await dialog(page).getByRole("button", { name: "取消导出" }).click();
  await expect(exportButton(page)).toHaveAttribute("data-state", "idle", { timeout: 30_000 });
  await expect.poll(() => page.title()).not.toMatch(/%/u);
});

test("a cover goes into the file, and beside it where people want one", async ({ page }) => {
  await open(page, projectFolder(1));
  await exportButton(page).click();
  await dialog(page).getByRole("button", { name: "用当前画面" }).click();
  await dialog(page).getByRole("checkbox", { name: "另存一张图片" }).check();
  const names: string[] = [];
  page.on("download", (download) => names.push(download.suggestedFilename()));
  const { file } = await goAndGet(page);
  const { tags } = await factsOf(file);
  expect(tags.images?.[0]?.kind).toBe("coverFront");
  expect(tags.images?.[0]?.data.length).toBeGreaterThan(500);
  await expect.poll(() => names.length).toBe(2);
  expect(names.some((name) => /\.(?:jpg|png)$/u.test(name))).toBe(true);
});

test("looking it over first lists what to look at, and goes there", async ({ page }) => {
  await open(
    page,
    projectFolder(8, {
      pictures: [color("a", 0, 2, "#208040"), color("b", 5, 3, "#204080")],
      heard: 4,
    }),
  );
  await page.locator("header").getByRole("button", { name: "文件", exact: true }).click();
  await page.getByRole("menu").getByRole("menuitem", { name: "检查成片" }).click();
  const found = page.getByRole("region", { name: "成片检查" });
  const places = found.getByRole("list", { name: "要看一眼的地方" }).getByRole("button");
  await expect(places.filter({ hasText: "黑屏" })).toHaveText(/0:02\/00/u, { timeout: 60_000 });
  await expect(places.filter({ hasText: "没有声音" })).toHaveText(/0:0[34]\//u);
  await places.filter({ hasText: "黑屏" }).click();
  await expect(content(page, "preview").locator("output")).toHaveText("0:02/00");
});

test("a mix that the limiter of the project holds gets to −14 LUFS, as looking it over says", async ({
  page,
}) => {
  test.setTimeout(120_000);
  // The limiter takes a decibel off this, and nothing once the export has made it quieter.
  await open(page, projectFolder(4, { level: 1 }));
  await page.locator("header").getByRole("button", { name: "文件", exact: true }).click();
  await page.getByRole("menu").getByRole("menuitem", { name: "检查成片" }).click();
  const found = page.getByRole("region", { name: "成片检查" });
  await expect(found).toContainText(/-1\.\d → -14\.0 LUFS/u, { timeout: 60_000 });
  await exportButton(page).click();
  const { file } = await goAndGet(page);
  const loudness = await loudnessOf(page, file);
  console.log(`the file has ${loudness.toFixed(2)} LUFS`);
  expect(Math.abs(loudness + 14)).toBeLessThan(0.3);
  await exportButton(page).click();
  await expect(dialog(page)).toContainText("-14.0 LUFS");
});

/** A square that moves across, whose code fails 1.2 seconds in: it stands still from there on. */
const FAILING = `<!doctype html><style>body{margin:0}
#box{position:absolute;top:200px;width:120px;height:120px;background:#fff}</style>
<div id="box"></div><script>
aq.frame((time) => {
  if (time > 1.2) throw new Error("算不出来");
  document.getElementById("box").style.left = time * 200 + "px";
});
</script>`;

test("a scene whose code fails is no video without problems, wherever people look", async ({
  page,
  problems,
}) => {
  test.skip(!canCapture, "needs a browser that can capture");
  test.setTimeout(180_000);
  await importFolder(page, projectFolder(3, { scene: FAILING }));
  // The preview only showed the first frame, where all is well: the dialog finds out by itself.
  await exportButton(page).click();
  const line = dialog(page).getByRole("status").filter({ hasText: "算不出来" });
  await expect(line).toBeVisible({ timeout: 60_000 });
  await shoot(page, "scene-1-dialog");
  await goAndGet(page);
  await exportButton(page).click();
  const places = dialog(page).getByRole("list", { name: "要看一眼的地方" }).getByRole("button");
  await expect(places.filter({ hasText: "场景代码出错" })).toHaveText(/0:01\/0[5-9].*算不出来/u);
  await expect(dialog(page)).not.toContainText("没有发现问题");
  await shoot(page, "scene-2-done");
  await places.filter({ hasText: "场景代码出错" }).click();
  await expect(content(page, "preview").locator("output")).toHaveText(/0:01\/0[5-9]/u);
  await page.keyboard.press("Escape");

  await page.locator("header").getByRole("button", { name: "文件", exact: true }).click();
  await page.getByRole("menu").getByRole("menuitem", { name: "检查成片" }).click();
  const found = page.getByRole("region", { name: "成片检查" });
  await expect(found.getByRole("button", { name: /场景代码出错/u })).toBeVisible({
    timeout: 60_000,
  });
  // It says what an export makes of the sound, not only that it is quiet now.
  await expect(found).toContainText(/-\d+\.\d → -14\.0 LUFS/u);
  await shoot(page, "scene-3-check");

  // What the preview saw go wrong is in the way of the next one right as the dialog opens.
  await exportButton(page).click();
  await expect(line).toBeVisible();
  await line.getByRole("button", { name: "去看看" }).click();
  await expect(dialog(page)).toHaveCount(0);
  // The browser says it too, once in every page that ran the scene.
  expect(new Set(problems.splice(0))).toEqual(new Set(["算不出来"]));
});

test("Enter exports from a card and from a list, and picks in a list that is open", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await open(page, projectFolder(1));
  for (const from of ["card", "list"] as const) {
    await page.keyboard.press("Control+m");
    const card = dialog(page).getByRole("radio", { name: /^方形/u });
    await card.click();
    await expect(card).toBeFocused();
    if (from === "list") {
      const quality = dialog(page).getByLabel("画质");
      await quality.focus();
      // Open, the list has the key to itself.
      await page.keyboard.press("Space");
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
      await expect(quality).toHaveValue("small");
      await expect(dialog(page)).toBeVisible();
    }
    const download = page.waitForEvent("download", { timeout: 60_000 });
    await page.keyboard.press("Enter");
    await expect(dialog(page)).toHaveCount(0);
    await download;
  }
  // A button that is no choice still does what it says.
  await page.keyboard.press("Control+m");
  await dialog(page).getByRole("button", { name: "更多" }).focus();
  await page.keyboard.press("Enter");
  await expect(dialog(page).getByRole("button", { name: "更多" })).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  await dialog(page).getByRole("button", { name: "取消" }).focus();
  await page.keyboard.press("Enter");
  await expect(dialog(page)).toHaveCount(0);
});

test("in a low window the choices scroll, and the button stays there", async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 600 });
  await open(page, projectFolder(1));
  await page.keyboard.press("Control+m");
  await dialog(page).getByRole("radio", { name: /^竖屏/u }).click();
  await dialog(page).getByRole("button", { name: "用当前画面" }).click();
  // The frame that was chosen is there to see.
  const chosen = dialog(page).getByRole("button", { name: /^0:00\/00$/u });
  await expect(chosen.locator("canvas[data-ready=true]")).toBeVisible({ timeout: 30_000 });
  await dialog(page).getByRole("button", { name: "更多" }).click();
  const box = await dialog(page).boundingBox();
  const button = await dialog(page)
    .getByRole("button", { name: "导出", exact: true })
    .boundingBox();
  if (!box || !button) throw new Error("Not there");
  expect(button.y + button.height).toBeLessThanOrEqual(box.y + box.height - 8);
  await shoot(page, "low-1");
  const own = dialog(page).getByRole("checkbox", { name: "另存一张图片" });
  await own.scrollIntoViewIfNeeded();
  await own.check();
  const last = dialog(page).getByRole("radio", { name: "模糊背景" });
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport({ ratio: 1 });
  await last.click();
  await shoot(page, "low-2");
});
