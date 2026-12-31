import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createProject, writeProject, type SoundManifest } from "@animaquill/schema";
import type { Frame, Page } from "@playwright/test";
import { ALL_FORMATS, BufferSource, EncodedPacketSink, Input } from "mediabunny";
import { holdAt, letGo } from "./export-support.ts";
import { png } from "./property-helpers.ts";
import {
  chooseLayout,
  createProject as newProject,
  resourcesIn,
  showTab,
  waitSaved,
} from "./support.ts";
import {
  canCapture,
  chooseFolder,
  content,
  expect,
  goTo,
  openAnyway,
  projectFolder as sceneFolder,
  tab,
  test,
} from "./scene-support.ts";

const WIDTH = 640;
const HEIGHT = 360;
const FORMAT = { id: "small", name: "小屏", width: WIDTH, height: HEIGHT, fps: "30" };

const dialog = (page: Page) => page.getByRole("dialog");
const exportStatus = (page: Page) =>
  page.getByRole("contentinfo").getByRole("status").filter({ hasText: "正在导出视频" });

interface Clip {
  readonly id: string;
  readonly name?: string;
  readonly start: string;
  readonly duration: string;
  readonly offset?: string;
  readonly source: Record<string, unknown>;
  readonly properties?: Record<string, unknown>;
  readonly enter?: Record<string, unknown>;
  readonly exit?: Record<string, unknown>;
}

/** A red square that goes from left to right, so that where it is says which frame it is. */
const movingSquare = (seconds: number, id = "square"): Clip => ({
  id,
  start: "0",
  duration: String(seconds),
  source: { kind: "color", color: "#ff0000" },
  properties: {
    "transform.width": 120,
    "transform.height": 120,
    "transform.x": {
      keys: [
        { time: "0", value: -800 },
        { time: String(seconds), value: 800 },
      ],
    },
  },
});

/** Writes a project to a folder, for what the interface has no quick way of making. */
function projectFolder(
  seconds: number,
  clips: readonly Clip[],
  files: Readonly<Record<string, Buffer>> = {},
  assets: Record<string, unknown> = {},
  sound: readonly {
    readonly muted?: boolean;
    readonly clips: readonly Clip[];
    readonly joins?: readonly Record<string, unknown>[];
    /** Effects of sound on the track, and its properties. */
    readonly effects?: readonly Record<string, unknown>[];
    readonly properties?: Record<string, unknown>;
  }[] = [],
  /** Sounds that code makes, by id: what is in their `sound.js`. */
  codes: Readonly<Record<string, string>> = {},
  /** Joins between the clips of the first track. */
  joins: readonly Record<string, unknown>[] = [],
  /** The mix of the timeline: its master. */
  mix?: Record<string, unknown>,
): string {
  const manifests = Object.keys(codes).map((id): [string, SoundManifest] => [
    id,
    { name: `声音 ${id}`, entry: "sound.js", runtime: 1 },
  ]);
  const project = {
    ...createProject({ name: "视频项目", format: FORMAT }),
    sounds: new Map(manifests),
  };
  const written = writeProject(project);
  for (const [id, code] of Object.entries(codes)) written.set(`sounds/${id}/sound.js`, code);
  const path = "timelines/main/timeline.json";
  const timeline = JSON.parse(written.get(path) as string) as {
    sections: { duration: string }[];
    tracks: { clips: unknown[] }[];
  };
  timeline.sections = timeline.sections.map((section) => ({
    ...section,
    duration: String(seconds),
  }));
  (timeline.tracks[0] as { clips: unknown[] }).clips = [...clips];
  if (joins.length > 0) Object.assign(timeline.tracks[0] as object, { joins });
  if (mix) Object.assign(timeline, { mix });
  sound.forEach(({ muted, clips: heard, joins: crossing, effects, properties }, index) => {
    const more = {
      ...(muted && { muted }),
      ...(crossing && { joins: crossing }),
      ...(effects && { effects }),
      ...(properties && { properties }),
    };
    const track = { id: `sound${index}`, kind: "audio", clips: heard, ...more };
    if (index === 0) Object.assign(timeline.tracks[1] as object, { clips: heard, ...more });
    else timeline.tracks.push(track as never);
  });
  written.set(path, JSON.stringify(timeline));
  if (Object.keys(assets).length > 0) written.set("assets.json", JSON.stringify({ assets }));
  const root = join(mkdtempSync(join(tmpdir(), "animaquill-video-")), "项目");
  const all: [string, string | Buffer][] = [...written, ...Object.entries(files)];
  for (const [name, text] of all) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  return root;
}

/**
 * Where the dialog for saving would put the file: the private folder of the site, because a test
 * cannot operate that dialog. Applies from the next page on.
 */
const installSavePicker = (page: Page) =>
  // For every page, also those after a crash.
  page.context().addInitScript(() => {
    const pick = async ({ suggestedName }: { suggestedName: string }) => {
      Object.assign(window, { savedName: suggestedName });
      const root = await navigator.storage.getDirectory();
      return root.getFileHandle("chosen-video", { create: true });
    };
    Object.assign(window, { showSaveFilePicker: pick });
  });

async function open(page: Page, folder: string, code = false): Promise<void> {
  await installSavePicker(page);
  await page.reload();
  await chooseFolder(page, folder);
  // A project with code says so first.
  if (code) await openAnyway(page);
  // The folders here hold pictures and sound to read in, which takes longer than the 5 seconds of
  // the rest on the site, where the 24 pictures of the slide show once did not make it.
  await expect(tab(page, "preview")).toBeVisible({ timeout: 30_000 });
}

/** What is in the file the export wrote, or undefined when there is none. */
const savedFile = (page: Page) =>
  page
    .evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      const handle = await root.getFileHandle("chosen-video").catch(() => undefined);
      if (!handle) return undefined;
      const bytes = new Uint8Array(await (await handle.getFile()).arrayBuffer());
      let text = "";
      for (let at = 0; at < bytes.length; at += 0x8000) {
        text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
      }
      return btoa(text);
    })
    .then((base64) => (base64 === undefined ? undefined : Buffer.from(base64, "base64")));

/**
 * Waits until the export wrote the file of the save dialog again, after the test took the old one
 * away. The notices of exports go after a while: on a busy site the one of the export before can be
 * gone when the next is done, so counting them says nothing (2026-11-23). The file is empty until
 * the export closes it.
 */
const fileWritten = (page: Page, timeout = 60_000) =>
  expect
    .poll(
      () =>
        page.evaluate(async () => {
          const root = await navigator.storage.getDirectory();
          const handle = await root.getFileHandle("chosen-video").catch(() => undefined);
          return handle ? (await handle.getFile()).size : 0;
        }),
      { timeout },
    )
    .toBeGreaterThan(0);

/** Clicks a clip on the canvas, where the list of clips says it is. */
async function clickClip(page: Page, index: number): Promise<void> {
  await showTab(page, "timeline");
  const box = await content(page, "timeline").getByRole("option").nth(index).boundingBox();
  if (!box) throw new Error("No clip");
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

const chooseFrom = async (page: Page, item: string) => {
  await page.locator("header").getByRole("button", { name: "文件", exact: true }).click();
  await page.getByRole("menu").getByRole("menuitem", { name: item, exact: true }).click();
};

/** The dialog of an export, through the menu. */
async function openExport(page: Page): Promise<void> {
  await chooseFrom(page, "导出…");
  await expect(dialog(page).getByRole("heading", { name: "导出", exact: true })).toBeVisible();
}

/**
 * Goes with what the dialog has. The file goes to the dialog for saving, which these tests stand in
 * for, and the sound stays as loud as the project has it, which is what they measure.
 */
async function goExport(page: Page): Promise<void> {
  const places = dialog(page).getByLabel("存到");
  if ((await places.getByRole("option", { name: "每次选位置" }).count()) > 0) {
    await places.selectOption("ask");
  }
  const loudness = dialog(page).getByRole("checkbox", { name: /响度/u });
  if (await loudness.isVisible()) await loudness.uncheck();
  await dialog(page).getByRole("button", { name: "导出", exact: true }).click();
}

/** Starts an export through the menu, with what the dialog offers first unless told otherwise. */
async function startExport(page: Page, choices: Record<string, string> = {}): Promise<void> {
  await openExport(page);
  for (const [label, option] of Object.entries(choices)) {
    await dialog(page).getByLabel(label).selectOption({ label: option });
  }
  await goExport(page);
}

const exported = (page: Page, timeout = 60_000) =>
  expect(page.getByRole("status").getByText("已导出“")).toBeVisible({ timeout });

interface Facts {
  readonly codec: string | null;
  readonly width: number;
  readonly height: number;
  readonly frames: number;
  readonly duration: number;
  readonly keys: number;
  readonly firstIsKey: boolean;
}

/** Reads a file the way a player does: Mediabunny, which wrote it, but nothing of the editor. */
async function factsOf(file: Buffer): Promise<Facts> {
  const input = new Input({ source: new BufferSource(file), formats: ALL_FORMATS });
  const track = await input.getPrimaryVideoTrack();
  if (!track) throw new Error("No video");
  const packets = [];
  for await (const packet of new EncodedPacketSink(track).packets()) packets.push(packet);
  return {
    codec: track.codec,
    width: track.displayWidth,
    height: track.displayHeight,
    frames: packets.length,
    duration: await track.computeDuration(),
    keys: packets.filter(({ type }) => type === "key").length,
    firstIsKey: packets[0]?.type === "key",
  };
}

/** What it takes to decode one frame: everything from the key frame before it. */
async function framePackets(file: Buffer, index: number) {
  const input = new Input({ source: new BufferSource(file), formats: ALL_FORMATS });
  const track = await input.getPrimaryVideoTrack();
  if (!track) throw new Error("No video");
  const config = await track.getDecoderConfig();
  if (!config) throw new Error("No decoder config");
  const all = [];
  for await (const packet of new EncodedPacketSink(track).packets()) all.push(packet);
  let from = index;
  while (from > 0 && all[from]?.type !== "key") from -= 1;
  const description = config.description
    ? Buffer.from(config.description as Uint8Array).toString("base64")
    : undefined;
  return {
    config: {
      codec: config.codec,
      codedWidth: config.codedWidth ?? WIDTH,
      codedHeight: config.codedHeight ?? HEIGHT,
    },
    description,
    packets: all.slice(from, index + 1).map((packet) => ({
      data: Buffer.from(packet.data).toString("base64"),
      key: packet.type === "key",
      timestamp: Math.round(packet.timestamp * 1e6),
    })),
  };
}

interface Comparison {
  /** Of the whole picture, against the still, in dB. */
  readonly psnr: number;
  /** Where the middle of what has the color is, in the video and in the still. */
  readonly video: readonly [number, number];
  readonly still: readonly [number, number];
}

/** Decodes a frame of the file in the page and compares it with a still of the same moment. */
async function compare(
  page: Page,
  file: Buffer,
  index: number,
  still: Buffer,
  color: readonly number[] = [255, 0, 0],
) {
  const packets = await framePackets(file, index);
  return page.evaluate(
    async ({
      packets: { config, description, packets: chunks },
      still: stillBase64,
      color: target,
    }) => {
      const bytes = (base64: string) => Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
      const frames: VideoFrame[] = [];
      const decoder = new VideoDecoder({
        output: (frame) => frames.push(frame),
        error: (error) => {
          throw error;
        },
      });
      decoder.configure(
        description === undefined ? config : { ...config, description: bytes(description) },
      );
      for (const { data, key, timestamp } of chunks) {
        decoder.decode(
          new EncodedVideoChunk({ type: key ? "key" : "delta", timestamp, data: bytes(data) }),
        );
      }
      await decoder.flush();
      const last = frames.at(-1);
      if (!last) throw new Error("Nothing decoded");
      const rgbaOf = async (source: CanvasImageSource, width: number, height: number) => {
        const canvas = new OffscreenCanvas(width, height);
        canvas.getContext("2d")?.drawImage(source, 0, 0, width, height);
        const frame = new VideoFrame(canvas, { timestamp: 0 });
        const pixels = new Uint8Array(frame.allocationSize({ format: "RGBA" }));
        await frame.copyTo(pixels, { format: "RGBA" });
        frame.close();
        return pixels;
      };
      const { displayWidth: width, displayHeight: height } = last;
      const video = await rgbaOf(last, width, height);
      for (const frame of frames) frame.close();
      const image = await createImageBitmap(new Blob([bytes(stillBase64)]));
      const picture = await rgbaOf(image, width, height);
      let squares = 0;
      for (let at = 0; at < video.length; at += 4) {
        if (at % 4 === 3) continue;
        for (let part = 0; part < 3; part += 1) {
          const difference = (video[at + part] ?? 0) - (picture[at + part] ?? 0);
          squares += difference * difference;
        }
      }
      const mse = squares / (width * height * 3);
      const middleOfRed = (pixels: Uint8Array): [number, number] => {
        let x = 0;
        let y = 0;
        let count = 0;
        for (let at = 0; at < pixels.length; at += 4) {
          const [red = 0, green = 0, blue = 0] = pixels.subarray(at, at + 3);
          const [r = 0, g = 0, b = 0] = target;
          if (Math.abs(red - r) < 100 && Math.abs(green - g) < 100 && Math.abs(blue - b) < 100) {
            x += (at / 4) % width;
            y += Math.floor(at / 4 / width);
            count += 1;
          }
        }
        return count === 0 ? [-1, -1] : [x / count, y / count];
      };
      return {
        psnr: mse === 0 ? Infinity : 10 * Math.log10((255 * 255) / mse),
        video: middleOfRed(video),
        still: middleOfRed(picture),
      };
    },
    { packets, still: still.toString("base64"), color },
  ) as Promise<Comparison>;
}

/** A still of the frame at the playhead, through the menu. */
async function stillAt(page: Page, time: string): Promise<Buffer> {
  await goTo(page, time);
  const download = page.waitForEvent("download");
  await chooseFrom(page, "导出当前画面（PNG）");
  const stream = await (await download).createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

test.use({ withProject: false });

/** How bright frames of the file are, from 0 to 1, and its sound: how long and how loud. */
async function seenAndHeard(page: Page, file: Buffer, frames: readonly number[]) {
  const packets = await Promise.all(frames.map((index) => framePackets(file, index)));
  return page.evaluate(
    async ({ packets: all, base64 }) => {
      const bytes = (text: string) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
      const brightness = [];
      for (const { config, description, packets: chunks } of all) {
        let last: VideoFrame | undefined;
        const decoder = new VideoDecoder({
          output: (frame) => {
            last?.close();
            last = frame;
          },
          error: (error) => {
            throw error;
          },
        });
        decoder.configure({ ...config, ...(description && { description: bytes(description) }) });
        for (const { data, key, timestamp } of chunks) {
          const type = key ? "key" : "delta";
          decoder.decode(new EncodedVideoChunk({ type, timestamp, data: bytes(data) }));
        }
        await decoder.flush();
        if (!last) throw new Error("Nothing decoded");
        const canvas = new OffscreenCanvas(32, 18);
        const context = canvas.getContext("2d", { willReadFrequently: true });
        context?.drawImage(last, 0, 0, 32, 18);
        last.close();
        const pixels = context?.getImageData(0, 0, 32, 18).data ?? new Uint8ClampedArray(4);
        let sum = 0;
        for (let at = 0; at < pixels.length; at += 4) {
          sum += Math.max(pixels[at] ?? 0, pixels[at + 1] ?? 0, pixels[at + 2] ?? 0) / 255;
        }
        brightness.push(sum / (pixels.length / 4));
      }
      const heard = await new OfflineAudioContext(2, 1, 48_000).decodeAudioData(
        bytes(base64).buffer,
      );
      const loudest = heard
        .getChannelData(0)
        .reduce((most, one) => Math.max(most, Math.abs(one)), 0);
      return { brightness, seconds: heard.duration, loudest };
    },
    { packets, base64: file.toString("base64") },
  );
}

test.describe("a new project", () => {
  test("with a video of two seconds exports two seconds, with its sound and no black", async ({
    page,
  }) => {
    // The whole of 1080p, which the processor encodes here.
    test.setTimeout(120_000);
    await installSavePicker(page);
    await page.reload();
    await newProject(page, "第一条");
    // Nothing on it yet: there is nothing to export, and it says so.
    await chooseFrom(page, "导出…");
    await expect(dialog(page)).toContainText("时间轴是空的");
    await dialog(page).getByRole("button", { name: "关闭" }).click();

    await showTab(page, "assets");
    const chooser = page.waitForEvent("filechooser");
    await content(page, "assets").getByRole("button", { name: "导入" }).click();
    await (
      await chooser
    ).setFiles({
      name: "两秒.mp4",
      mimeType: "video/mp4",
      buffer: readFileSync(new URL("./fixtures/clip.mp4", import.meta.url)),
    });
    const card = resourcesIn(page, "assets").first();
    await expect(card).toBeVisible();
    await card.click();
    await expect(
      page.getByRole("contentinfo").getByRole("button", { name: "当前时间和总时长" }),
    ).toContainText("| 0:02/00");
    await startExport(page);
    await exported(page);
    const file = (await savedFile(page)) as Buffer;
    const facts = await factsOf(file);
    expect(facts.duration).toBeCloseTo(2, 1);
    expect(facts.frames).toBe(60);
    const { brightness, seconds, loudest } = await seenAndHeard(page, file, [0, 30, 58, 59]);
    for (const each of brightness) expect(each).toBeGreaterThan(0.1);
    expect(Math.abs(seconds - 2)).toBeLessThan(0.1);
    expect(loudest).toBeGreaterThan(0.01);
  });
});

test.describe("a video", () => {
  test("has the frames, the size and the length of the timeline", async ({ page }) => {
    await open(page, projectFolder(2, [movingSquare(2)]));
    await startExport(page);
    await exported(page);
    const file = await savedFile(page);
    if (!file) throw new Error("No file");
    const facts = await factsOf(file);
    expect(facts).toMatchObject({ width: WIDTH, height: HEIGHT, frames: 60, firstIsKey: true });
    expect(facts.codec).toBe("avc");
    expect(facts.duration).toBeCloseTo(2, 2);
    // One every two seconds.
    expect(facts.keys).toBe(1);
    expect(await page.evaluate(() => (window as unknown as { savedName: string }).savedName)).toBe(
      "视频项目.mp4",
    );
  });

  test("shows what a still of the same moment shows", async ({ page }) => {
    await open(page, projectFolder(2, [movingSquare(2)]));
    await startExport(page);
    await exported(page);
    const file = (await savedFile(page)) as Buffer;
    for (const [index, time] of [
      [0, "0:00/00"],
      [29, "0:00/29"],
      [59, "0:01/29"],
    ] as const) {
      const still = await stillAt(page, time);
      const { psnr, video, still: expected } = await compare(page, file, index, still);
      console.log(`frame ${index}: ${psnr.toFixed(1)} dB, ${video} / ${expected}`);
      expect(psnr).toBeGreaterThan(35);
      expect(Math.abs(video[0] - expected[0])).toBeLessThan(1.5);
      expect(Math.abs(video[1] - expected[1])).toBeLessThan(1.5);
    }
  });

  test("of a part of the timeline is that part", async ({ page }) => {
    await open(
      page,
      projectFolder(4, [movingSquare(1, "first"), { ...movingSquare(1, "second"), start: "2" }]),
    );
    await clickClip(page, 1);
    await startExport(page, { 范围: "选中的片段，0:02/00 – 0:03/00，长 0:01/00" });
    await exported(page);
    const facts = await factsOf((await savedFile(page)) as Buffer);
    expect(facts.frames).toBe(30);
  });

  test("is all of the timeline unless in and out are marked, whatever is selected", async ({
    page,
  }) => {
    await open(
      page,
      projectFolder(4, [movingSquare(1, "first"), { ...movingSquare(1, "second"), start: "2" }]),
    );
    await clickClip(page, 1);
    const range = dialog(page).getByLabel("范围");
    const chosen = () =>
      range.evaluate((select: HTMLSelectElement) => select.selectedOptions[0]?.textContent);
    await openExport(page);
    await expect(range).toBeVisible();
    expect(await chosen()).toBe("整条时间轴");
    await expect(range.getByRole("option")).toHaveText([
      "整条时间轴",
      "选中的片段，0:02/00 – 0:03/00，长 0:01/00",
    ]);
    await page.keyboard.press("Escape");

    await goTo(page, "0:01/00");
    await showTab(page, "timeline");
    await content(page, "timeline").getByRole("group", { name: "时间轴" }).focus();
    await page.keyboard.press("KeyI");
    await goTo(page, "0:02/14");
    await content(page, "timeline").getByRole("group", { name: "时间轴" }).focus();
    await page.keyboard.press("KeyO");
    await openExport(page);
    await expect(range).toBeVisible();
    expect(await chosen()).toBe("入点到出点，0:01/00 – 0:02/15，长 0:01/15");
    await goExport(page);
    await exported(page);
    const facts = await factsOf((await savedFile(page)) as Buffer);
    expect(facts.frames).toBe(45);
  });

  test("has all the pixels of the format whatever the preview draws at", async ({ page }) => {
    const quality = async (name: string) => {
      await content(page, "preview").getByRole("button", { name: "预览画质" }).click();
      await page.getByRole("radio", { name: new RegExp(`^${name}`) }).click();
    };
    await open(page, projectFolder(2, [movingSquare(2)]));
    await quality("1/4");
    await expect(content(page, "preview").getByRole("button", { name: "预览画质" })).toHaveText(
      "画质 1/4",
    );
    await startExport(page);
    await exported(page);
    const file = (await savedFile(page)) as Buffer;
    expect(await factsOf(file)).toMatchObject({ width: WIDTH, height: HEIGHT, frames: 60 });
    // A still is at full resolution too, and the frame is the same as it.
    const still = await stillAt(page, "0:01/00");
    expect([still.readUInt32BE(16), still.readUInt32BE(20)]).toEqual([WIDTH, HEIGHT]);
    // Drawn at a quarter and made larger, the edges of the square are soft: about 42 dB, against 70.
    expect((await compare(page, file, 30, still)).psnr).toBeGreaterThan(55);
  });

  test("goes to the downloads where there is no dialog for saving", async ({ page }) => {
    await chooseFolder(page, projectFolder(1, [movingSquare(1)]));
    await expect(tab(page, "preview")).toBeVisible();
    await page.evaluate(() => {
      delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
    });
    const download = page.waitForEvent("download", { timeout: 60_000 });
    await startExport(page);
    const stream = await (await download).createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(chunk as Buffer);
    expect((await factsOf(Buffer.concat(chunks))).frames).toBe(30);
    await expect(page.getByRole("status").getByText("在浏览器的下载里")).toBeVisible();
  });

  test("is WebM with VP9 where H.264 cannot be encoded, and says so first", async ({ page }) => {
    await page.addInitScript(() => {
      const { isConfigSupported } = VideoEncoder;
      VideoEncoder.isConfigSupported = (config) =>
        config.codec.startsWith("avc")
          ? Promise.resolve({ supported: false, config })
          : isConfigSupported.call(VideoEncoder, config);
    });
    await open(page, projectFolder(1, [movingSquare(1)]));
    await openExport(page);
    await expect(dialog(page)).toContainText("改用 VP9");
    await goExport(page);
    await exported(page);
    const facts = await factsOf((await savedFile(page)) as Buffer);
    expect(facts.codec).toBe("vp9");
    expect(facts.frames).toBe(30);
  });
});

test.describe("an export under way", () => {
  test("can be stopped, and then there is no file", async ({ page }) => {
    await open(page, projectFolder(60, [movingSquare(60)]));
    await startExport(page);
    await expect(exportStatus(page)).toBeVisible();
    await expect.poll(async () => (await savedFile(page)) !== undefined).toBe(true);
    await page.getByRole("button", { name: "取消导出" }).click();
    await expect(page.getByRole("status").getByText("视频导出已取消，没有留下文件")).toBeVisible();
    await expect(exportStatus(page)).toHaveCount(0);
    expect(await savedFile(page)).toBeUndefined();
  });

  test("leaves the preview and the project to people, and takes what was there", async ({
    page,
  }) => {
    // Twenty seconds of video, which next to other browsers takes longer than that.
    test.setTimeout(90_000);
    await open(page, projectFolder(20, [movingSquare(20)]));
    await startExport(page);
    await expect(exportStatus(page)).toBeVisible();
    // It is what goes on now, which is on the right of the status bar.
    const bar = await page.locator("footer").boundingBox();
    const status = await exportStatus(page).boundingBox();
    expect(status && bar && status.x > bar.x + bar.width / 2).toBe(true);
    // The square goes, while the export goes on.
    await clickClip(page, 0);
    await page.keyboard.press("Delete");
    await expect(content(page, "timeline").getByRole("option")).toHaveCount(0);
    await goTo(page, "0:10/00");
    await exported(page);
    const file = (await savedFile(page)) as Buffer;
    expect((await factsOf(file)).frames).toBe(600);
    // It is still there, in the video.
    await page.keyboard.press("Control+z");
    await expect(content(page, "timeline").getByRole("option")).toHaveCount(1);
    const still = await stillAt(page, "0:10/00");
    const { psnr } = await compare(page, file, 300, still);
    expect(psnr).toBeGreaterThan(35);
  });

  test("stops where a file is missing, and goes there", async ({ page }) => {
    const square = png(64, 64, () => [0, 0, 255]);
    await open(
      page,
      projectFolder(
        3,
        [
          movingSquare(1),
          {
            id: "picture",
            start: "1",
            duration: "2",
            source: { kind: "image", media: { asset: "blue" } },
          },
        ],
        { "assets/blue.png": square },
        { blue: { name: "蓝色", kind: "image", path: "assets/blue.png" } },
      ),
    );
    await page.evaluate(async () => {
      const database = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open("aq-offline-animaquill");
        request.addEventListener("success", () => resolve(request.result));
        request.addEventListener("error", () => reject(request.error));
      });
      const transaction = database.transaction("media", "readwrite");
      transaction.objectStore("media").clear();
      await new Promise((resolve) => transaction.addEventListener("complete", resolve));
      database.close();
    });
    // The dialog has it before anything is exported, and they go on all the same.
    await openExport(page);
    await expect(dialog(page)).toContainText("“蓝色”的素材文件不在这台设备上");
    await goExport(page);
    await expect(dialog(page)).toContainText("视频没有导出", { timeout: 60_000 });
    await expect(dialog(page)).toContainText("第 31 帧（0:01/00）");
    await expect(dialog(page)).toContainText("“蓝色”的素材文件不在这台设备上");
    // Three seconds are less than a place to go on from, which it does not say. It stays in the
    // list of exports to be retried, with the same choices and the same file, which is empty.
    await expect(dialog(page)).not.toContainText("已经导好的部分留着");
    await expect(dialog(page)).toContainText("点“重试”");
    await dialog(page).getByRole("button", { name: "关闭" }).click();
    await expect(
      page.getByRole("contentinfo").getByRole("button", { name: "当前时间和总时长" }),
    ).toContainText("0:01/00");
    await expect(content(page, "timeline").getByRole("option", { selected: true })).toHaveCount(1);
    expect((await keptExports(page)).exports).toBe(1);
    expect((await savedFile(page))?.length).toBe(0);
    // Taken out of the list, nothing of it stays: not what it kept, and not its empty file.
    await page.getByRole("contentinfo").getByRole("button", { name: "导出：1 个没完成" }).click();
    await page.getByRole("button", { name: /^移除：/u }).click();
    await expect.poll(async () => (await keptExports(page)).exports).toBe(0);
    await expect.poll(() => savedFile(page)).toBeUndefined();
  });
});

/** The color of a pixel of a still, as the browser reads the file. */
const pixelOfStill = (page: Page, still: Buffer, x: number, y: number) =>
  page.evaluate(
    async ({ base64, x: left, y: top }) => {
      const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
      const image = await createImageBitmap(new Blob([bytes]));
      const canvas = new OffscreenCanvas(image.width, image.height);
      const context = canvas.getContext("2d");
      context?.drawImage(image, 0, 0);
      return [...(context?.getImageData(left, top, 1, 1).data ?? [])].slice(0, 3);
    },
    { base64: still.toString("base64"), x, y },
  );

test.describe("a video with transitions", () => {
  /** Red that fades in over a second, and out over half of one, slowly at first. */
  const fading: Clip = {
    id: "fading",
    start: "0",
    duration: "2",
    source: { kind: "color", color: "#ff0000" },
    enter: { type: "fade", duration: "1" },
    exit: { type: "fade", duration: "0.5", curve: [0.42, 0, 1, 1] },
  };

  test("fades in and out frame by frame as a still of the same moment does", async ({ page }) => {
    await open(page, projectFolder(2, [fading]));
    await startExport(page);
    await exported(page);
    const file = (await savedFile(page)) as Buffer;
    for (const [index, time, red] of [
      [0, "0:00/00", 0],
      [15, "0:00/15", 128],
      [29, "0:00/29", 247],
      [45, "0:01/15", 255],
      // A third of the way into an ease in, which has done about a quarter of its work by then.
      [52, "0:01/22", 184],
    ] as const) {
      const still = await stillAt(page, time);
      expect(Math.abs(((await pixelOfStill(page, still, 320, 180))[0] ?? 0) - red)).toBeLessThan(3);
      const { psnr } = await compare(page, file, index, still);
      console.log(`frame ${index}: ${psnr.toFixed(1)} dB`);
      expect(psnr).toBeGreaterThan(35);
    }
  });

  test("goes across a cut frame by frame as a still of the same moment does", async ({ page }) => {
    const red: Clip = {
      id: "red",
      start: "0",
      duration: "1",
      source: { kind: "color", color: "#ff0000" },
      // Comes in from the left, which is more than a fade, before the join.
      enter: { type: "push", values: { direction: "right" }, duration: "0.4" },
    };
    const green: Clip = {
      id: "green",
      start: "1",
      duration: "1",
      source: { kind: "color", color: "#00ff00" },
    };
    const wipe = {
      id: "j",
      from: "red",
      to: "green",
      type: "wipe",
      values: { direction: "right", softness: 0.05 },
      duration: "1",
    };
    await open(page, projectFolder(2, [red, green], {}, {}, [], {}, [wipe]));
    await startExport(page);
    await exported(page);
    const file = (await savedFile(page)) as Buffer;
    // Half way into the wipe, which goes to the right: the green has come in on the left half.
    for (const [index, time] of [
      [6, "0:00/06"],
      [15, "0:00/15"],
      [22, "0:00/22"],
      [30, "0:01/00"],
      [44, "0:01/14"],
    ] as const) {
      const still = await stillAt(page, time);
      const { psnr } = await compare(page, file, index, still, [0, 255, 0]);
      console.log(`frame ${index}: ${psnr.toFixed(1)} dB`);
      expect(psnr).toBeGreaterThan(35);
    }
    const middle = await stillAt(page, "0:01/00");
    expect(await pixelOfStill(page, middle, WIDTH / 4, HEIGHT / 2)).toEqual([0, 255, 0]);
    expect(await pixelOfStill(page, middle, (WIDTH * 3) / 4, HEIGHT / 2)).toEqual([255, 0, 0]);
  });

  test("stops where a transition is that this editor cannot do, and goes there", async ({
    page,
  }) => {
    const starry = {
      ...fading,
      id: "starry",
      name: "星形入场的红色",
      enter: { type: "plugin.star", duration: "1" },
    };
    await open(page, projectFolder(2, [starry]));
    // Opening it says so first, with what will happen.
    await expect(dialog(page)).toContainText("没有安装提供这个转场的插件：plugin.star");
    await dialog(page).getByRole("button", { name: "关闭" }).click();
    await startExport(page);
    await expect(dialog(page)).toContainText("视频没有导出", { timeout: 60_000 });
    await expect(dialog(page)).toContainText("第 1 帧（0:00/00）");
    await expect(dialog(page)).toContainText("编辑器认不出“星形入场的红色”的转场");
    await dialog(page).getByRole("button", { name: "关闭" }).click();
    await expect(content(page, "timeline").getByRole("option", { selected: true })).toHaveCount(1);
  });
});

test.describe("a long export", () => {
  test("takes no more memory the longer it goes", async ({ page }) => {
    // How long it takes is not what this is about: a slow machine, or one busy with other tests,
    // encodes noise at a few frames a second. See `goingTo` for what makes it fail.
    test.setTimeout(900_000);
    const seconds = 60;
    // Noise does not compress, so the file grows as fast as the bitrate lets it.
    const noise = png(WIDTH, HEIGHT, () => [
      Math.floor(Math.random() * 256),
      Math.floor(Math.random() * 256),
      Math.floor(Math.random() * 256),
    ]);
    const picture: Clip = {
      id: "noise",
      start: "0",
      duration: String(seconds),
      source: { kind: "image", media: { asset: "noise" } },
      properties: {
        "transform.x": {
          keys: [
            { time: "0", value: -400 },
            { time: String(seconds), value: 400 },
          ],
        },
      },
    };
    const tone = {
      id: "tone",
      start: "0",
      duration: String(seconds),
      source: { kind: "audio", media: { asset: "tone" } },
    };
    await open(
      page,
      projectFolder(
        seconds,
        [picture],
        { "assets/noise.png": noise, "assets/tone.wav": tones([{ hz: 440, seconds }]) },
        {
          noise: { name: "噪点", kind: "image", path: "assets/noise.png" },
          tone: { name: "测试音", kind: "audio", path: "assets/tone.wav" },
        },
        [{ clips: [tone] }],
      ),
    );
    const editor = await page.context().newCDPSession(page);
    const heapOf = async (session: typeof editor) => {
      await session.send("HeapProfiler.collectGarbage");
      // Bytes of files and frames are outside of the heap of objects, in what backs them.
      const { usedSize, embedderHeapUsedSize, backingStorageSize } =
        await session.send("Runtime.getHeapUsage");
      return usedSize + embedderHeapUsedSize + backingStorageSize;
    };
    const percent = async () => {
      const text =
        (await exportStatus(page)
          .textContent()
          .catch(() => "")) ?? "";
      return Number(/(\d+)%/u.exec(text)?.[1] ?? -1);
    };
    await startExport(page, { 画质: "高" });
    await expect(exportStatus(page)).toBeVisible();
    const shown = await (
      await content(page, "preview").locator("iframe").elementHandle()
    )?.contentFrame();
    // In the window of the export, which is a page of its own here.
    const findExporting = () =>
      page
        .context()
        .pages()
        .flatMap((each) => each.frames())
        .find((frame) => frame.url().includes("compositor.html") && frame !== shown);
    await expect.poll(() => findExporting() !== undefined).toBe(true);
    const box = await page.context().newCDPSession(findExporting() as Frame);
    /**
     * Until the export is this far, for as long as it gets further: an export that stands still
     * for a minute is what is wrong, not one that takes its time.
     */
    const goingTo = async (wanted: number) => {
      let last = -1;
      let movedAt = Date.now();
      for (;;) {
        const now = await percent();
        if (now >= wanted) return now;
        if (now > last) {
          last = now;
          movedAt = Date.now();
        }
        expect(Date.now() - movedAt, `the export stood still at ${last}%`).toBeLessThan(60_000);
        await page.waitForTimeout(500);
      }
    };
    const from = await goingTo(15);
    const fromAt = Date.now();
    const early = { editor: await heapOf(editor), compositor: await heapOf(box) };
    const to = await goingTo(90);
    const late = { editor: await heapOf(editor), compositor: await heapOf(box) };
    const frames = ((to - from) / 100) * seconds * 30;
    console.log(`${(frames / ((Date.now() - fromAt) / 1000)).toFixed(1)} frames a second`);
    await exported(page);
    const file = (await savedFile(page)) as Buffer;
    const megabytes = (bytes: number) => (bytes / 1024 / 1024).toFixed(1);
    console.log(
      `memory at 15%: editor ${megabytes(early.editor)} MB, compositor ${megabytes(early.compositor)} MB; ` +
        `at 90%: editor ${megabytes(late.editor)} MB, compositor ${megabytes(late.compositor)} MB; ` +
        `file ${megabytes(file.byteLength)} MB`,
    );
    expect((await factsOf(file)).frames).toBe(seconds * 30);
    const sound = await soundOf(page, file);
    expect(sound?.duration).toBeGreaterThan(seconds - 0.001);
    // The file grows by about three quarters of its size in between, which is what memory would
    // grow by if any of it stayed there. Collected heaps still move by a few megabytes either way:
    // half of what the file grew by tells the one from the other.
    expect(file.byteLength).toBeGreaterThan(8 * 1024 * 1024);
    const grown = (file.byteLength * (to - from)) / 100;
    expect(late.editor - early.editor).toBeLessThan(grown / 2);
    expect(late.compositor - early.compositor).toBeLessThan(grown / 2);
  });
});

/** A white square on black that goes from left to right, at 192 world units a second. */
const SLIDE = `<!doctype html><style>
  body { background: #000 }
  #square { position: absolute; left: 0; top: 490px; width: 100px; height: 100px; background: #fff;
    animation: slide 10s linear both }
  @keyframes slide { to { transform: translateX(1920px) } }
</style><div id="square"></div>`;

test.describe("a video with a scene", () => {
  test.skip(!canCapture, "needs a browser that can capture");

  test("has each frame of the scene, as a still of it has", async ({ page }) => {
    // Opening, exporting and two stills each wait for what they need. Alone that takes 15 seconds,
    // next to other browsers 25 and more.
    test.setTimeout(60_000);
    await installSavePicker(page);
    await page.reload();
    const folder = sceneFolder({ a: { "index.html": SLIDE } }, [{ duration: "2" }], FORMAT);
    await chooseFolder(page, folder);
    await openAnyway(page);
    await expect(tab(page, "preview")).toBeVisible();
    // The timeline is longer than the clip, which is all there is to see.
    await clickClip(page, 0);
    await startExport(page, { 范围: "选中的片段，0:00/00 – 0:02/00，长 0:02/00" });
    await exported(page);
    const file = (await savedFile(page)) as Buffer;
    const facts = await factsOf(file);
    expect(facts.width).toBe(WIDTH);
    for (const [index, time] of [
      [15, "0:00/15"],
      [45, "0:01/15"],
    ] as const) {
      const still = await stillAt(page, time);
      const {
        psnr,
        video,
        still: expected,
      } = await compare(page, file, index, still, [255, 255, 255]);
      console.log(`scene frame ${index}: ${psnr.toFixed(1)} dB, ${video} / ${expected}`);
      expect(psnr).toBeGreaterThan(35);
      expect(Math.abs(video[0] - expected[0])).toBeLessThan(1.5);
    }
  });
});

/** A WAV file of sine tones, one after the other, mono at 48 kHz. */
function tones(parts: readonly { readonly hz: number; readonly seconds: number }[], level = 0.5) {
  const rate = 48_000;
  const total = parts.reduce((all, { seconds }) => all + Math.round(seconds * rate), 0);
  const data = Buffer.alloc(total * 2);
  let at = 0;
  for (const { hz, seconds } of parts) {
    const count = Math.round(seconds * rate);
    for (let index = 0; index < count; index += 1) {
      const value = Math.sin((2 * Math.PI * hz * index) / rate) * level;
      data.writeInt16LE(Math.round(value * 32767), (at + index) * 2);
    }
    at += count;
  }
  return waveFile(data, rate);
}

/** Clicks of only four samples each, at these seconds; the rest is silence. */
function clicks(seconds: number, places: readonly number[], rate = 48_000): Buffer {
  const data = Buffer.alloc(Math.round(seconds * rate) * 2);
  for (const place of places) {
    [0.45, 0.9, 0.9, 0.45].forEach((value, index) =>
      data.writeInt16LE(Math.round(value * 32767), (Math.round(place * rate) + index) * 2),
    );
  }
  return waveFile(data, rate);
}

function waveFile(data: Buffer, rate: number): Buffer {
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

/** The sound of a file, decoded in the page, as samples of a channel (the first) from time zero. */
async function soundOf(page: Page, file: Buffer, channel = 0) {
  const input = new Input({ source: new BufferSource(file), formats: ALL_FORMATS });
  const track = await input.getPrimaryAudioTrack();
  if (!track) return undefined;
  const config = await track.getDecoderConfig();
  if (!config) throw new Error("No decoder config");
  const packets = [];
  for await (const packet of new EncodedPacketSink(track).packets()) {
    packets.push({
      data: Buffer.from(packet.data).toString("base64"),
      timestamp: Math.round(packet.timestamp * 1e6),
    });
  }
  const description = config.description
    ? Buffer.from(config.description as Uint8Array).toString("base64")
    : undefined;
  const decoded = await page.evaluate(
    async ({
      config: { codec, sampleRate, numberOfChannels },
      description: head,
      packets: all,
      plane,
    }) => {
      const bytes = (base64: string) => Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
      const pieces: { timestamp: number; samples: Float32Array }[] = [];
      const decoder = new AudioDecoder({
        output: (data) => {
          const samples = new Float32Array(data.numberOfFrames);
          data.copyTo(samples, { planeIndex: plane, format: "f32-planar" });
          pieces.push({ timestamp: data.timestamp, samples });
          data.close();
        },
        error: (error) => {
          throw error;
        },
      });
      decoder.configure({
        codec,
        sampleRate,
        numberOfChannels,
        ...(head === undefined ? {} : { description: bytes(head) }),
      });
      for (const { data, timestamp } of all) {
        decoder.decode(new EncodedAudioChunk({ type: "key", timestamp, data: bytes(data) }));
      }
      await decoder.flush();
      const end = pieces.reduce(
        (last, { timestamp, samples }) =>
          Math.max(last, Math.round((timestamp * sampleRate) / 1e6) + samples.length),
        0,
      );
      const joined = new Float32Array(end);
      for (const { timestamp, samples } of pieces) {
        // What has a negative time is extra from the encoder: a player does not play it.
        const at = Math.round((timestamp * sampleRate) / 1e6);
        joined.set(samples.subarray(Math.min(Math.max(-at, 0), samples.length)), Math.max(at, 0));
      }
      let text = "";
      const raw = new Uint8Array(joined.buffer);
      for (let at = 0; at < raw.length; at += 0x8000) {
        text += String.fromCharCode(...raw.subarray(at, at + 0x8000));
      }
      return { rate: sampleRate, samples: btoa(text) };
    },
    {
      config: {
        codec: config.codec,
        sampleRate: config.sampleRate,
        numberOfChannels: config.numberOfChannels,
      },
      description,
      packets,
      plane: channel,
    },
  );
  const raw = Buffer.from(decoded.samples, "base64");
  const samples = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4);
  return {
    codec: track.codec,
    duration: await track.computeDuration(),
    rate: decoded.rate,
    samples,
  };
}

/** What a stretch of sound measures, in seconds of it. */
function measure(samples: Float32Array, rate: number, from: number, to: number) {
  const part = samples.subarray(Math.round(from * rate), Math.round(to * rate));
  let squares = 0;
  let crossings = 0;
  for (let index = 0; index < part.length; index += 1) {
    const value = part[index] ?? 0;
    squares += value * value;
    if (index > 0 && (part[index - 1] ?? 0) < 0 && value >= 0) crossings += 1;
  }
  return { rms: Math.sqrt(squares / Math.max(part.length, 1)), hz: crossings / (to - from) };
}

/** Where something can first and last be heard, in seconds. */
function audible(samples: Float32Array, rate: number, threshold = 0.05) {
  let first = -1;
  let last = -1;
  for (let index = 0; index < samples.length; index += 1) {
    if (Math.abs(samples[index] ?? 0) > threshold) {
      if (first < 0) first = index;
      last = index;
    }
  }
  return { first: first / rate, last: last / rate };
}

const decibels = (ratio: number) => 20 * Math.log10(ratio);

test.describe("the sound of a video", () => {
  test("is the mix: in its place, from its offset, at its volume, without muted tracks", async ({
    page,
  }) => {
    const wanted = {
      id: "tone",
      start: "1",
      duration: "2",
      offset: "0.5",
      source: { kind: "audio", media: { asset: "tone" } },
      properties: { "audio.volume": -6 },
    };
    const muted = {
      id: "high",
      start: "0",
      duration: "4",
      source: { kind: "audio", media: { asset: "high" } },
    };
    await open(
      page,
      projectFolder(
        4,
        [movingSquare(4)],
        {
          // The first half second is another tone, which an offset of half a second leaves out.
          "assets/tone.wav": tones([
            { hz: 220, seconds: 0.5 },
            { hz: 440, seconds: 3 },
          ]),
          "assets/high.wav": tones([{ hz: 1000, seconds: 4 }], 0.9),
        },
        {
          tone: { name: "测试音", kind: "audio", path: "assets/tone.wav" },
          high: { name: "高音", kind: "audio", path: "assets/high.wav" },
        },
        [{ clips: [wanted] }, { muted: true, clips: [muted] }],
      ),
    );
    await openExport(page);
    const notes = (await dialog(page).textContent()) ?? "";
    const opus = notes.includes("H.264 + Opus");
    expect(opus || notes.includes("H.264 + AAC")).toBe(true);
    await goExport(page);
    await exported(page);
    const file = (await savedFile(page)) as Buffer;
    const video = await factsOf(file);
    const sound = await soundOf(page, file);
    if (!sound) throw new Error("No sound");
    expect(sound.codec).toBe(opus ? "opus" : "aac");
    const { rate, samples } = sound;
    const heard = audible(samples, rate);
    const tone = measure(samples, rate, 1.2, 2.8);
    const before = measure(samples, rate, 0, 0.95);
    const after = measure(samples, rate, 3.05, 3.9);
    console.log(
      `sound ${sound.codec}: ${sound.duration.toFixed(3)} s against ${video.duration.toFixed(3)} s, ` +
        `heard ${heard.first.toFixed(4)} to ${heard.last.toFixed(4)} s, ${tone.hz.toFixed(1)} Hz, ` +
        `${decibels(tone.rms).toFixed(2)} dBFS, before ${decibels(before.rms).toFixed(1)}, after ${decibels(after.rms).toFixed(1)}`,
    );
    // One frame of the codec at most: Opus has 20 ms, AAC 21.
    expect(Math.abs(sound.duration - video.duration)).toBeLessThan(0.025);
    // Its place, to a few milliseconds: the window of 1 ms that is loud enough, and codec delay.
    expect(Math.abs(heard.first - 1)).toBeLessThan(0.01);
    expect(Math.abs(heard.last - 3)).toBeLessThan(0.01);
    // From its offset: what is heard is the second tone.
    expect(Math.abs(tone.hz - 440)).toBeLessThan(2);
    // At its volume: half of 0.5, as a sine, is −15.0 dBFS. A codec at 192 kbit/s keeps that.
    const expected = decibels((0.5 * 10 ** (-6 / 20)) / Math.SQRT2);
    expect(Math.abs(decibels(tone.rms) - expected)).toBeLessThan(0.5);
    // Nothing of the muted track, which is louder and higher.
    expect(decibels(before.rms)).toBeLessThan(-60);
    expect(decibels(after.rms)).toBeLessThan(-60);
  });
});

test.describe("the time of the sound of a video", () => {
  test("is that of the project, to a millisecond, from the first sound to the last", async ({
    page,
  }) => {
    // Were what the encoder adds at the start not cut, every click would be late: 44 ms with the AAC
    // of a Mac, 6.5 ms with Opus.
    const places = [0.1, 1, 3.95];
    const clip = {
      id: "clicks",
      start: "0",
      duration: "4",
      source: { kind: "audio", media: { asset: "clicks" } },
    };
    await open(
      page,
      projectFolder(
        4,
        [movingSquare(4)],
        { "assets/clicks.wav": clicks(4, places) },
        { clicks: { name: "脆响", kind: "audio", path: "assets/clicks.wav" } },
        [{ clips: [clip] }],
      ),
    );
    await startExport(page);
    await exported(page);
    const file = (await savedFile(page)) as Buffer;
    const video = await factsOf(file);
    const sound = await soundOf(page, file);
    if (!sound) throw new Error("No sound");
    const { rate, samples } = sound;
    const heard = places.map((place) => {
      // Within 90 ms on either side, the loudest sample is the click.
      const from = Math.round((place - 0.09) * rate);
      const part = samples.subarray(from, from + Math.round(0.18 * rate));
      const loudest = part.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
      expect(loudest).toBeGreaterThan(0.2);
      return (from + part.findIndex((value) => Math.abs(value) === loudest)) / rate;
    });
    console.log(`clicks ${sound.codec}: ${heard.map((each) => each.toFixed(5)).join(", ")} s`);
    heard.forEach((each, index) => {
      expect(Math.abs(each - (places[index] as number))).toBeLessThan(0.001);
    });
    // With its start cut, the sound still covers the whole picture.
    expect(sound.duration).toBeGreaterThan(video.duration - 0.001);
    expect(sound.duration - video.duration).toBeLessThan(0.045);
  });
});

test.describe("the effects of sound and the safe limiter in the sound of a video", () => {
  /** A track of a tone of 1 kHz at `level`, as long as the timeline. */
  const toneClip = (id: string): Clip => ({
    id,
    start: "0",
    duration: "3",
    source: { kind: "audio", media: { asset: "tone" } },
  });
  const toneAssets = {
    tone: { name: "测试音", kind: "audio", path: "assets/tone.wav" },
  };
  /** The level of a channel of the export from 1 to 2 s, in dBFS of a sine's RMS. */
  const levelOf = async (page: Page) => {
    const file = (await savedFile(page)) as Buffer;
    const sound = await soundOf(page, file);
    if (!sound) throw new Error("No sound");
    const { rms } = measure(sound.samples, sound.rate, 1, 2);
    const peak = sound.samples.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
    return { rms: decibels(rms * Math.SQRT2), peak: decibels(peak) };
  };
  /** Exports again: the file of the one before goes first. */
  const exportAgain = async (page: Page) => {
    await page.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      await root.removeEntry("chosen-video").catch(() => {});
    });
    await startExport(page);
    await fileWritten(page);
  };

  test("keeps an old project that would clip under −1 dBTP, where it was over", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    // Two tones of 0.9 at once: 1.8, which clipped before.
    await open(
      page,
      projectFolder(
        3,
        [movingSquare(3)],
        { "assets/tone.wav": tones([{ hz: 1000, seconds: 3 }], 0.9) },
        toneAssets,
        [{ clips: [toneClip("a")] }, { clips: [toneClip("b")] }],
      ),
    );
    await startExport(page);
    await exported(page);
    const { rms, peak } = await levelOf(page);
    console.log(
      `two tones of 0.9 at once, limited: peak ${peak.toFixed(2)} dBFS, sine ${rms.toFixed(2)} dB`,
    );
    // The limiter keeps it at −1 dBTP; the codec rings a little around that.
    expect(peak).toBeLessThan(-0.5);
    expect(rms).toBeGreaterThan(-2);
  });

  test("takes 12 dB off 1 kHz with an equalizer", async ({ page }) => {
    test.setTimeout(120_000);
    const eq = { id: "fx_eq", type: "eq" };
    await open(
      page,
      projectFolder(
        3,
        [movingSquare(3)],
        { "assets/tone.wav": tones([{ hz: 1000, seconds: 3 }]) },
        toneAssets,
        [
          {
            clips: [toneClip("a")],
            effects: [eq],
            properties: { "effect.fx_eq.mid2.gain": -12, "effect.fx_eq.mid2.freq": 1000 },
          },
        ],
      ),
    );
    await startExport(page);
    await exported(page);
    const { rms } = await levelOf(page);
    console.log(`1 kHz at 0.5 through −12 dB at 1 kHz: ${rms.toFixed(2)} dB`);
    expect(Math.abs(rms - (decibels(0.5) - 12))).toBeLessThan(0.3);
  });

  test("sounds otherwise when the mixer puts the compressor before the equalizer, and undo brings it back", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    const effects = [
      { id: "fx_eq", type: "eq" },
      { id: "fx_comp", type: "compressor" },
    ];
    await open(
      page,
      projectFolder(
        3,
        [movingSquare(3)],
        { "assets/tone.wav": tones([{ hz: 1000, seconds: 3 }]) },
        toneAssets,
        [
          {
            clips: [toneClip("a")],
            effects,
            properties: {
              "effect.fx_eq.mid2.gain": 12,
              "effect.fx_comp.threshold": -20,
              "effect.fx_comp.ratio": 8,
              "effect.fx_comp.attack": 1,
            },
          },
        ],
      ),
    );
    await startExport(page);
    await exported(page);
    const first = (await levelOf(page)).rms;
    await chooseLayout(page, "音频");
    const slots = content(page, "mixer").getByRole("listitem");
    await slots.nth(1).dragTo(slots.nth(0), { targetPosition: { x: 10, y: 2 } });
    await expect(slots.nth(0)).toContainText("压缩");
    await exportAgain(page);
    const moved = (await levelOf(page)).rms;
    await page.keyboard.press("Control+z");
    await expect(slots.nth(0)).toContainText("均衡");
    await exportAgain(page);
    const back = (await levelOf(page)).rms;
    console.log(
      `equalizer then compressor ${first.toFixed(2)}, the other way ${moved.toFixed(2)}, undone ${back.toFixed(2)} dB`,
    );
    expect(Math.abs(first - moved)).toBeGreaterThan(3);
    expect(Math.abs(first - back)).toBeLessThan(0.05);
  });
});

test.describe("the volume and the pan of a clip in the sound of a video", () => {
  test("follow its keys, in decibels at every sample, and its pan, which undo takes back", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    // From 0 dB at 1 s to −20 dB at 2 s on the clock of the clip, which is the timeline here.
    const keyed = {
      id: "tone",
      start: "0",
      duration: "4",
      source: { kind: "audio", media: { asset: "tone" } },
      properties: {
        "audio.volume": {
          keys: [
            { time: "1", value: 0 },
            { time: "2", value: -20 },
          ],
        },
      },
    };
    await open(
      page,
      projectFolder(
        4,
        [movingSquare(4)],
        { "assets/tone.wav": tones([{ hz: 1000, seconds: 4 }]) },
        { tone: { name: "测试音", kind: "audio", path: "assets/tone.wav" } },
        [{ clips: [keyed] }],
      ),
    );
    // Of the tone as it is in the file: 0.5 as a sine. Twenty periods around each moment.
    const full = 0.5 / Math.SQRT2;
    const levels = async () => {
      const file = (await savedFile(page)) as Buffer;
      const [left, right] = await Promise.all([soundOf(page, file, 0), soundOf(page, file, 1)]);
      if (!left || !right) throw new Error("No sound");
      const at = (sound: typeof left, seconds: number) =>
        decibels(measure(sound.samples, sound.rate, seconds - 0.01, seconds + 0.01).rms / full);
      return {
        left: [0.5, 1.5, 2.5].map((seconds) => at(left, seconds)),
        right: [0.5, 1.5, 2.5].map((seconds) => at(right, seconds)),
      };
    };
    await startExport(page);
    await exported(page);
    const middle = await levels();
    console.log(`volume keys, left and right at 0.5, 1.5, 2.5 s: ${JSON.stringify(middle)}`);
    // Halfway in decibels: −10 dB, where halfway in gain would be −5.2 dB.
    for (const side of [middle.left, middle.right]) {
      expect(Math.abs((side[0] as number) - 0)).toBeLessThan(0.1);
      expect(Math.abs((side[1] as number) + 10)).toBeLessThan(0.1);
      expect(Math.abs((side[2] as number) + 20)).toBeLessThan(0.1);
    }

    // All the way left, from the properties tab: the right is silent, the left 3 dB up.
    const timelineBox = await content(page, "timeline").getByRole("option").nth(1).boundingBox();
    if (!timelineBox) throw new Error("No clip");
    await page.mouse.click(timelineBox.x + timelineBox.width / 2, timelineBox.y + 6);
    await showTab(page, "properties");
    const pan = content(page, "properties").getByRole("slider", { name: "声像" });
    await expect(pan).toHaveAttribute("aria-valuetext", "C");
    const box = await pan.boundingBox();
    if (!box) throw new Error("No slider");
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x - 40, box.y + box.height / 2, { steps: 4 });
    await page.mouse.up();
    await expect(pan).toHaveAttribute("aria-valuetext", "L 100");
    // The file of the first export goes, so that what is read next is the second.
    await page.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      await root.removeEntry("chosen-video");
    });
    await chooseFrom(page, "导出…");
    await goExport(page);
    // The file is written again: it is the new one.
    await fileWritten(page);
    const left = await levels();
    console.log(`all the way left, left and right at 0.5, 1.5, 2.5 s: ${JSON.stringify(left)}`);
    const up = decibels(Math.SQRT2);
    expect(Math.abs((left.left[1] as number) - (up - 10))).toBeLessThan(0.1);
    for (const level of left.right) expect(level).toBeLessThan(-60);

    // One step back, and it is in the middle again.
    await showTab(page, "timeline");
    await page.keyboard.press("Control+z");
    await expect(pan).toHaveAttribute("aria-valuetext", "C");
  });
});

test.describe("the sound of a video with transitions", () => {
  test("goes in, out and across as their gain curves say, with the sound past the cuts", async ({
    page,
  }) => {
    const tone = { kind: "audio", media: { asset: "tone" } };
    /** A part of the file where it is on the timeline, so that the sound goes on across a cut. */
    const part = (id: string, start: number, more: Record<string, unknown> = {}): Clip => ({
      id,
      start: String(start),
      duration: "2",
      offset: String(start),
      source: tone,
      ...more,
    });
    const clips = [
      part("in", 0, { enter: { type: "fade-linear", duration: "1" } }),
      part("b", 2),
      part("c", 4),
      part("d", 6),
      part("e", 8, { exit: { type: "fade", duration: "1" } }),
    ];
    const joins = [
      // The same recording on both sides: equal gain keeps it as it is.
      { id: "linear", from: "b", to: "c", type: "fade-linear", duration: "1" },
      // Equal power is 3 dB up in the middle of the same recording.
      { id: "power", from: "d", to: "e", type: "fade", duration: "1" },
    ];
    await open(
      page,
      projectFolder(
        10,
        [movingSquare(10)],
        { "assets/tone.wav": tones([{ hz: 440, seconds: 11 }]) },
        { tone: { name: "测试音", kind: "audio", path: "assets/tone.wav" } },
        [{ clips, joins }],
      ),
    );
    await openExport(page);
    await goExport(page);
    await exported(page);
    const file = (await savedFile(page)) as Buffer;
    const sound = await soundOf(page, file);
    if (!sound) throw new Error("No sound");
    const { rate, samples } = sound;
    // Of the tone as it is in the file: 0.5 as a sine.
    const full = 0.5 / Math.SQRT2;
    // 22 periods of 440 Hz, around each moment.
    const at = (seconds: number) =>
      measure(samples, rate, seconds - 0.025, seconds + 0.025).rms / full;
    const wanted: readonly (readonly [number, number])[] = [
      [0.25, 0.25],
      [0.5, 0.5],
      [0.75, 0.75],
      [1.5, 1],
      [3.6, 1],
      [4, 1],
      [4.4, 1],
      [7.75, Math.cos(Math.PI / 8) + Math.sin(Math.PI / 8)],
      [8, Math.SQRT2],
      [9.5, Math.SQRT1_2],
    ];
    const heard = wanted.map(([seconds]) => at(seconds));
    console.log(
      `sound transitions ${sound.codec}: ` +
        wanted
          .map(
            ([seconds, gain], index) =>
              `${seconds} s ${heard[index]?.toFixed(3)} (${gain.toFixed(3)})`,
          )
          .join(", "),
    );
    wanted.forEach(([seconds, gain], index) => {
      // Half a decibel, as the level of the mix itself.
      expect(Math.abs(decibels((heard[index] as number) / gain)), `at ${seconds} s`).toBeLessThan(
        0.5,
      );
    });
  });
});

test.describe("a video of what this editor does not do yet", () => {
  test("stops first and says where, and goes on only when people say so", async ({ page }) => {
    const pitched = {
      id: "tone",
      name: "变速的音",
      start: "0",
      duration: "2",
      source: { kind: "audio", media: { asset: "tone" } },
      time: {
        speed: [
          { at: "0", speed: 1 },
          { at: "2", speed: 0.5 },
        ],
      },
    };
    await open(
      page,
      projectFolder(
        2,
        [movingSquare(2)],
        { "assets/tone.wav": tones([{ hz: 440, seconds: 2 }]) },
        { tone: { name: "测试音", kind: "audio", path: "assets/tone.wav" } },
        [{ clips: [pitched] }],
      ),
    );
    // The list of problems has it, as what makes the video otherwise than the project.
    await showTab(page, "problems");
    // The innermost line: the group of the problems without a file holds it too.
    const listed = content(page, "problems")
      .getByRole("listitem")
      .filter({ hasText: "速度中途变化" })
      .last();
    await expect(listed).toContainText("速度中途变化不起作用");
    await expect(listed).toContainText("成片会不同");
    await expect(listed).toContainText("变速的音");

    // The dialog has it in a line, which goes to where it is.
    await openExport(page);
    await expect(dialog(page)).toContainText("变速的音：速度中途变化不起作用");
    await dialog(page).getByRole("button", { name: "去看看" }).click();
    await expect(dialog(page)).toBeHidden();
    await expect(exportStatus(page)).toBeHidden();
    expect(await savedFile(page)).toBeUndefined();

    // It is no reason to ask again.
    await startExport(page);
    await exported(page);
    const file = (await savedFile(page)) as Buffer;
    expect((await factsOf(file)).frames).toBe(60);
    const selected = content(page, "timeline").getByRole("option", { selected: true });
    await expect(selected).toHaveCount(1);
    await expect(selected).toHaveAttribute("aria-label", /^变速的音，/);
  });

  test("goes as before where the project has nothing of that", async ({ page }) => {
    await open(page, projectFolder(1, [movingSquare(1)]));
    await startExport(page);
    await exported(page);
    expect(await savedFile(page)).toBeDefined();
  });
});

test.describe("the sound of a video with a sound that code makes", () => {
  test("waits for the sound, and has it in its place", async ({ page }) => {
    test.setTimeout(120_000);
    // It takes a while, so that the export gets there first and has to wait.
    const sine = `aq.sound(async ({ frames, sampleRate }) => {
      await new Promise((resolve) => setTimeout(resolve, 12000));
      const samples = new Float32Array(frames);
      for (let at = 0; at < frames; at += 1) {
        samples[at] = 0.5 * Math.sin((2 * Math.PI * 440 * at) / sampleRate);
      }
      return samples;
    });`;
    const made = {
      id: "bell",
      start: "1",
      duration: "2",
      source: { kind: "sound", sound: "s" },
      properties: { "param.duration": 2 },
    };
    await open(
      page,
      projectFolder(4, [movingSquare(4)], {}, {}, [{ clips: [made] }], { s: sine }),
      true,
    );
    await startExport(page);
    const status = page.getByRole("contentinfo").getByRole("status");
    await expect(status.filter({ hasText: "正在生成要用到的声音" })).toBeVisible();
    // The window of the export says so too, which is where people look while it runs.
    await expect.poll(() => windowText(page)).toContain("正在生成要用到的声音");
    await exported(page, 90_000);
    const file = (await savedFile(page)) as Buffer;
    const video = await factsOf(file);
    const sound = await soundOf(page, file);
    if (!sound) throw new Error("No sound");
    const { rate, samples } = sound;
    const heard = audible(samples, rate);
    const tone = measure(samples, rate, 1.2, 2.8);
    console.log(
      `made sound ${sound.codec}: heard ${heard.first.toFixed(4)} to ${heard.last.toFixed(4)} s, ` +
        `${tone.hz.toFixed(1)} Hz, ${decibels(tone.rms).toFixed(2)} dBFS`,
    );
    expect(Math.abs(sound.duration - video.duration)).toBeLessThan(0.025);
    expect(Math.abs(heard.first - 1)).toBeLessThan(0.01);
    expect(Math.abs(heard.last - 3)).toBeLessThan(0.01);
    expect(Math.abs(tone.hz - 440)).toBeLessThan(2);
    expect(Math.abs(decibels(tone.rms) - decibels(0.5 / Math.SQRT2))).toBeLessThan(0.5);
  });

  test("stops with what went wrong when the code does not make it", async ({ page, problems }) => {
    test.setTimeout(120_000);
    const made = {
      id: "bell",
      start: "1",
      duration: "2",
      source: { kind: "sound", sound: "s" },
      properties: { "param.duration": 2 },
    };
    const broken = `aq.sound(() => { throw new Error("坏了"); });`;
    await open(
      page,
      projectFolder(4, [movingSquare(4)], {}, {}, [{ clips: [made] }], { s: broken }),
      true,
    );
    await startExport(page);
    await expect(dialog(page)).toContainText("“声音 s”运行失败", { timeout: 90_000 });
    await expect(dialog(page)).toContainText("第 31 帧");
    // The code threw, which is what this is about.
    problems.splice(0);
  });
});

/** What the window of the export says, or null while there is none. */
const windowText = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { documentPictureInPicture?: { window: Window | null } })
        .documentPictureInPicture?.window?.document.body.innerText ?? null,
  );

const closeWindow = (page: Page) =>
  page.evaluate(() =>
    (
      window as unknown as { documentPictureInPicture?: { window: Window | null } }
    ).documentPictureInPicture?.window?.close(),
  );

/** The frames of compositors in this page, which do not include those in a window of its own. */
const compositorsHere = (page: Page) =>
  page.frames().filter((frame) => frame.url().includes("compositor.html")).length;

const percentOf = async (page: Page) => {
  // Whether it goes on or waits.
  const status = page
    .getByRole("contentinfo")
    .getByRole("status")
    .filter({ hasText: /导出.*%/u });
  const text = (await status.textContent({ timeout: 1000 }).catch(() => "")) ?? "";
  return Number(/(\d+)%/u.exec(text)?.[1] ?? -1);
};

test.describe("the window of an export", () => {
  test("is where it runs, and says how far it is", async ({ page }) => {
    await open(page, projectFolder(10, [movingSquare(10)]));
    const started = Date.now();
    await startExport(page);
    await expect.poll(() => windowText(page)).toContain("第 ");
    expect(await windowText(page)).toContain("关掉这个小窗会暂停导出");
    // Nothing in there finds the editor through its window, to write to it.
    const opener = await page.evaluate(
      () =>
        (window as unknown as { documentPictureInPicture: { window: Window } })
          .documentPictureInPicture.window.opener as unknown,
    );
    expect(opener).toBeNull();
    await expect.poll(() => compositorsHere(page)).toBe(1);
    await exported(page);
    console.log(
      `in a window: ${(300 / ((Date.now() - started) / 1000)).toFixed(1)} frames a second`,
    );
    await expect.poll(() => windowText(page)).toBeNull();
    expect((await factsOf((await savedFile(page)) as Buffer)).frames).toBe(300);
  });

  test("pauses when it is closed, keeps what was written, and goes on in a new one", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await open(page, projectFolder(10, [movingSquare(10)]));
    await holdAt(page, 100);
    await startExport(page);
    await expect.poll(() => percentOf(page), { timeout: 60_000 }).toBeGreaterThanOrEqual(20);
    await closeWindow(page);
    await expect(page.getByRole("contentinfo")).toContainText("视频导出已暂停");
    await expect(page.getByRole("status").getByText("导出的小窗关掉了")).toBeVisible();
    // Nothing holds it any more, and it stays where it is.
    await letGo(page);
    const paused = await percentOf(page);
    await page.waitForTimeout(500);
    expect(await percentOf(page)).toBe(paused);
    await page.getByRole("contentinfo").getByRole("button", { name: "继续导出" }).click();
    await expect.poll(() => windowText(page)).toContain("第 ");
    await exported(page);
    const file = (await savedFile(page)) as Buffer;
    const facts = await factsOf(file);
    expect(facts.frames).toBe(300);
    expect(facts.duration).toBeCloseTo(10, 2);
    // A frame on each side of where it went on, and the last one, as the stills have them.
    for (const [index, time] of [
      [Math.floor((paused / 100) * 300) - 5, ""],
      [Math.floor((paused / 100) * 300) + 20, ""],
      [299, "0:09/29"],
    ] as const) {
      const at =
        time ||
        `0:${String(Math.floor(index / 30)).padStart(2, "0")}/${String(index % 30).padStart(2, "0")}`;
      const still = await stillAt(page, at);
      const { psnr, video, still: expected } = await compare(page, file, index, still);
      console.log(`after a pause, frame ${index}: ${psnr.toFixed(1)} dB, ${video} / ${expected}`);
      expect(psnr).toBeGreaterThan(35);
      expect(Math.abs(video[0] - expected[0])).toBeLessThan(1.5);
    }
  });

  test("can be stopped from the window, and then there is no file", async ({ page }) => {
    await open(page, projectFolder(30, [movingSquare(30)]));
    await startExport(page);
    await expect.poll(() => windowText(page)).toContain("第 ");
    await page.evaluate(() =>
      (
        window as unknown as { documentPictureInPicture: { window: Window } }
      ).documentPictureInPicture.window.document
        .querySelector("button")
        ?.click(),
    );
    await expect(page.getByRole("status").getByText("视频导出已取消，没有留下文件")).toBeVisible();
    await expect.poll(() => windowText(page)).toBeNull();
    expect(await savedFile(page)).toBeUndefined();
  });

  // It asked for another press before: one more question for something people had not asked for.
  test("is left out when the dialog for saving took the press, and the page goes on", async ({
    page,
  }) => {
    await open(page, projectFolder(2, [movingSquare(2)]));
    // A real dialog for saving takes the press that opened it, and a window needs one too. The
    // dialog here is no real one, so the press is taken away for it.
    await page.evaluate(() => {
      Object.defineProperty(navigator, "userActivation", {
        configurable: true,
        value: { isActive: false, hasBeenActive: true },
      });
    });
    await startExport(page);
    await exported(page);
    expect(await windowText(page)).toBeNull();
    expect((await factsOf((await savedFile(page)) as Buffer)).frames).toBe(60);
  });

  test("is not there without the browser having them", async ({ page }) => {
    await page.addInitScript(() => {
      delete (window as { documentPictureInPicture?: unknown }).documentPictureInPicture;
    });
    await open(page, projectFolder(10, [movingSquare(10)]));
    await openExport(page);
    await dialog(page).getByRole("button", { name: "更多" }).click();
    await expect(dialog(page).getByRole("checkbox", { name: /小窗/u })).toHaveCount(0);
    const started = Date.now();
    await goExport(page);
    await expect(exportStatus(page)).toBeVisible();
    await expect.poll(() => compositorsHere(page)).toBe(2);
    await exported(page);
    console.log(
      `in the page: ${(300 / ((Date.now() - started) / 1000)).toFixed(1)} frames a second`,
    );
    expect((await factsOf((await savedFile(page)) as Buffer)).frames).toBe(300);
  });
});

/** What exports keep for after a reload, as it is in the browser. */
const keptExports = (page: Page) =>
  page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("aq-offline-animaquill-exports");
      request.addEventListener("success", () => resolve(request.result));
      request.addEventListener("error", () => reject(request.error));
    });
    if (!database.objectStoreNames.contains("exports")) return { exports: 0, pieces: 0 };
    const transaction = database.transaction(["exports", "pieces"]);
    const count = (name: string) =>
      new Promise<number>((resolve) => {
        const request = transaction.objectStore(name).count();
        request.addEventListener("success", () => resolve(request.result));
      });
    const found = { exports: await count("exports"), pieces: await count("pieces") };
    database.close();
    return found;
  });

const offer = (page: Page) => dialog(page).filter({ hasText: "有一个没完成的导出" });

/** The frame of the last place to go on from that an export has on the disk, or -1. */
const keptFrame = (page: Page) =>
  page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("aq-offline-animaquill-exports");
      request.addEventListener("success", () => resolve(request.result));
      request.addEventListener("error", () => reject(request.error));
    });
    if (!database.objectStoreNames.contains("exports")) return -1;
    const request = database.transaction("exports").objectStore("exports").getAll();
    const all = await new Promise<{ state: { progress: { frame: number } } }[]>((resolve) => {
      request.addEventListener("success", () => resolve(request.result));
    });
    database.close();
    return Math.max(-1, ...all.map(({ state }) => state.progress.frame));
  });

test.describe("an export after a reload", () => {
  /** Where it goes on from: forty seconds have places for that every ten, and it stops after two. */
  const KEPT = 600;

  async function stopHalfway(page: Page, how: "reload" | "crash"): Promise<Page> {
    await open(page, projectFolder(40, [movingSquare(40)]));
    await holdAt(page, KEPT + 100);
    await startExport(page);
    await expect.poll(() => keptFrame(page), { timeout: 60_000 }).toBe(KEPT);
    if (how === "reload") {
      // The page asks first, which people would answer.
      const asked = page.waitForEvent("dialog");
      page.once("dialog", (question) => void question.accept());
      await page.reload();
      expect((await asked).type()).toBe("beforeunload");
      return page;
    }
    // A crash says nothing first.
    const address = page.url();
    const next = await page.context().newPage();
    await page.close({ runBeforeUnload: false });
    await next.goto(address);
    return next;
  }

  test("goes on where it was, and the file is as one made in one go", async ({ page }) => {
    test.setTimeout(120_000);
    const again = await stopHalfway(page, "reload");
    await expect(offer(again)).toContainText(`导到了第 ${KEPT} / 1200 帧`);
    // It goes on from where it was kept: from the start, it would stop a frame before that.
    await holdAt(again, KEPT - 1);
    await offer(again).getByRole("button", { name: "继续导出" }).click();
    await expect.poll(() => percentOf(again)).toBe(50);
    await letGo(again);
    await exported(again);
    const file = (await savedFile(again)) as Buffer;
    const facts = await factsOf(file);
    expect(facts.frames).toBe(1200);
    expect(facts.duration).toBeCloseTo(40, 2);
    expect(await keptExports(again)).toEqual({ exports: 0, pieces: 0 });
    const at = (index: number) =>
      `0:${String(Math.floor(index / 30)).padStart(2, "0")}/${String(index % 30).padStart(2, "0")}`;
    // A frame on each side of where it went on, and others before and after.
    for (const index of [299, KEPT - 1, KEPT, 1199]) {
      const still = await stillAt(again, at(index));
      const { psnr, video, still: expected } = await compare(again, file, index, still);
      console.log(`after a reload, frame ${index}: ${psnr.toFixed(1)} dB, ${video} / ${expected}`);
      expect(psnr).toBeGreaterThan(35);
      expect(Math.abs(video[0] - expected[0])).toBeLessThan(1.5);
    }
  });

  test("goes on after a crash too", async ({ page }) => {
    test.setTimeout(120_000);
    const again = await stopHalfway(page, "crash");
    await offer(again).getByRole("button", { name: "继续导出" }).click();
    await exported(again);
    expect((await factsOf((await savedFile(again)) as Buffer)).frames).toBe(1200);
  });

  test("starts over with a project that changed since, when people say so", async ({ page }) => {
    test.setTimeout(240_000);
    const again = await stopHalfway(page, "crash");
    await offer(again).getByRole("button", { name: "取消" }).click();
    await again.locator("header").getByRole("button", { name: "文件", exact: true }).click();
    await again
      .getByRole("menu")
      .getByRole("menuitem", { name: "重命名项目", exact: true })
      .click();
    await again.getByRole("textbox", { name: "项目名称" }).fill("改过的项目");
    await again.keyboard.press("Enter");
    await again.keyboard.press("Escape");
    await waitSaved(again);
    await again.reload();
    await offer(again).getByRole("button", { name: "继续导出" }).click();
    await expect(dialog(again)).toContainText("项目在这次导出之后改过了");
    // From the start: going on from where it was kept, it would be at half right away.
    await holdAt(again, 60);
    await dialog(again).getByRole("button", { name: "用现在的内容重新导出" }).click();
    await expect.poll(() => percentOf(again)).toBe(5);
    await letGo(again);
    // All forty seconds again, which a busy machine takes more than a minute for.
    await exported(again, 120_000);
    expect((await factsOf((await savedFile(again)) as Buffer)).frames).toBe(1200);
  });

  test("goes somewhere else when the file is gone", async ({ page }) => {
    test.setTimeout(120_000);
    const again = await stopHalfway(page, "crash");
    await again.evaluate(async () => {
      await (await navigator.storage.getDirectory()).removeEntry("chosen-video");
    });
    await offer(again).getByRole("button", { name: "继续导出" }).click();
    await expect(dialog(again)).toContainText("不在了");
    await dialog(again).getByRole("button", { name: "另选位置" }).click();
    await exported(again);
    expect((await factsOf((await savedFile(again)) as Buffer)).frames).toBe(1200);
  });

  test("starts over when the encoder now encodes another way, and says so", async ({ page }) => {
    test.setTimeout(240_000);
    const again = await stopHalfway(page, "crash");
    await offer(again).getByRole("button", { name: "取消" }).click();
    // As on another computer, or after an update: what the encoder said about decoding differs.
    await again.evaluate(async () => {
      const database = await new Promise<IDBDatabase>((resolve) => {
        const request = indexedDB.open("aq-offline-animaquill-exports");
        request.addEventListener("success", () => resolve(request.result));
      });
      const transaction = database.transaction("exports", "readwrite");
      const store = transaction.objectStore("exports");
      const all = store.getAll();
      all.addEventListener("success", () => {
        for (const saved of all.result) {
          saved.state.progress.decoderConfig.description = new Uint8Array([1, 2, 3]);
          store.put(saved);
        }
      });
      await new Promise((resolve) => transaction.addEventListener("complete", resolve));
      database.close();
    });
    await again.reload();
    await offer(again).getByRole("button", { name: "继续导出" }).click();
    await expect(again.getByRole("status").getByText("视频从头重新导出")).toBeVisible();
    // All of it again, which takes as long as the first time.
    await exported(again, 150_000);
    const file = (await savedFile(again)) as Buffer;
    expect((await factsOf(file)).frames).toBe(1200);
    const still = await stillAt(again, "0:30/00");
    expect((await compare(again, file, 900, still)).psnr).toBeGreaterThan(35);
  });

  test("can be given up, and leaves nothing", async ({ page }) => {
    test.setTimeout(120_000);
    const again = await stopHalfway(page, "crash");
    await offer(again).getByRole("button", { name: "放弃" }).click();
    await expect(again.getByRole("status").getByText("没完成的导出已经放弃")).toBeVisible();
    expect(await keptExports(again)).toEqual({ exports: 0, pieces: 0 });
    expect(await savedFile(again)).toBeUndefined();
  });
});

test.describe("a scene that keeps its own state, after a crash", () => {
  test.skip(!canCapture, "needs a browser that can capture");

  test("goes through its frames again up to where the export goes on", async ({ page }) => {
    test.setTimeout(120_000);
    // Where the square is depends on every frame the code went through, and on nothing else.
    const counting = `<!doctype html><style>
      body { background: #000 }
      #square { position: absolute; left: 0; top: 490px; width: 100px; height: 100px; background: #fff }
    </style><div id="square"></div><script>
      let x = 0;
      requestAnimationFrame(function step() {
        x += 4;
        document.getElementById("square").style.left = x + "px";
        requestAnimationFrame(step);
      });
    </script>`;
    await installSavePicker(page);
    await page.reload();
    await chooseFolder(
      page,
      sceneFolder({ a: { "index.html": counting } }, [{ duration: "20" }], FORMAT),
    );
    await openAnyway(page);
    await clickClip(page, 0);
    await holdAt(page, 400);
    await startExport(page, { 范围: "选中的片段，0:00/00 – 0:20/00，长 0:20/00" });
    await expect.poll(() => keptFrame(page), { timeout: 60_000 }).toBe(300);
    const address = page.url();
    const again = await page.context().newPage();
    await page.close({ runBeforeUnload: false });
    await again.goto(address);
    await holdAt(again, 400);
    await offer(again).getByRole("button", { name: "继续导出" }).click();
    await expect.poll(() => percentOf(again)).toBeGreaterThanOrEqual(50);
    await letGo(again);
    await exported(again);
    const file = (await savedFile(again)) as Buffer;
    expect((await factsOf(file)).frames).toBe(600);
    for (const [index, time] of [
      [299, "0:09/29"],
      [300, "0:10/00"],
      [450, "0:15/00"],
    ] as const) {
      const still = await stillAt(again, time);
      const found = await compare(again, file, index, still, [255, 255, 255]);
      console.log(
        `stateful after a crash, frame ${index}: ${found.psnr.toFixed(1)} dB, ${found.video} / ${found.still}`,
      );
      expect(found.psnr).toBeGreaterThan(35);
      expect(found.video[0]).toBeGreaterThan(0);
      expect(Math.abs(found.video[0] - found.still[0])).toBeLessThan(1.5);
    }
  });
});

async function middleColor(page: Page, file: Buffer, index: number): Promise<number[]> {
  const packets = await framePackets(file, index);
  return page.evaluate(async ({ config, description, packets: chunks }) => {
    const bytes = (base64: string) => Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const frames: VideoFrame[] = [];
    const decoder = new VideoDecoder({ output: (frame) => frames.push(frame), error: () => {} });
    decoder.configure(
      description === undefined ? config : { ...config, description: bytes(description) },
    );
    for (const { data, key, timestamp } of chunks) {
      decoder.decode(
        new EncodedVideoChunk({ type: key ? "key" : "delta", timestamp, data: bytes(data) }),
      );
    }
    await decoder.flush();
    const last = frames.at(-1) as VideoFrame;
    const canvas = new OffscreenCanvas(last.displayWidth, last.displayHeight);
    canvas.getContext("2d")?.drawImage(last, 0, 0);
    for (const frame of frames) frame.close();
    const frame = new VideoFrame(canvas, { timestamp: 0 });
    const pixels = new Uint8Array(frame.allocationSize({ format: "RGBA" }));
    await frame.copyTo(pixels, { format: "RGBA" });
    frame.close();
    const at = ((canvas.height >> 1) * canvas.width + (canvas.width >> 1)) * 4;
    return [...pixels.subarray(at, at + 3)];
  }, packets);
}

test.describe("cuts and encoders", () => {
  test("of a selection has its cuts on their frames", async ({ page }) => {
    const color = (id: string, start: string, duration: string, value: string): Clip => ({
      id,
      start,
      duration,
      source: { kind: "color", color: value },
    });
    await open(
      page,
      projectFolder(2, [
        color("red", "1/30", "5/30", "#ff0000"),
        color("blue", "6/30", "24/30", "#0000ff"),
      ]),
    );
    await showTab(page, "timeline");
    await clickClip(page, 0);
    await page.keyboard.press("Control+a");
    await startExport(page, { 范围: "选中的片段，0:00/01 – 0:01/00，长 0:00/29" });
    await exported(page);
    const file = (await savedFile(page)) as Buffer;
    const facts = await factsOf(file);
    const colors = [];
    for (const index of [3, 4, 5, 6])
      colors.push(`${index}:${(await middleColor(page, file, index)).join(",")}`);
    console.log(
      "frames:",
      facts.frames,
      "| middle colors (frame 5 is where blue starts):",
      colors.join(" "),
    );
    const fifth = await middleColor(page, file, 5);
    expect((fifth[2] ?? 0) > 200 && (fifth[0] ?? 0) < 60).toBe(true);
  });
});

test("goes over to the processor when the graphics card says yes and then does not start", async ({
  page,
}) => {
  // In every frame: the main page chooses, the compositor encodes.
  await page.context().addInitScript(`(() => {
    if (typeof VideoEncoder === "undefined") return;
    const Original = VideoEncoder;
    const supported = Original.isConfigSupported.bind(Original);
    function Flaky(init) {
      const encoder = new Original(init);
      const configure = encoder.configure.bind(encoder);
      encoder.configure = (config) => {
        if (config.hardwareAcceleration !== "prefer-hardware") return configure(config);
        // As WebCodecs reports it: configure returns, and the error comes after.
        configure({ ...config, hardwareAcceleration: "no-preference" });
        setTimeout(() => {
          encoder.close();
          init.error(new DOMException("Encoder creation error.", "EncodingError"));
        }, 0);
      };
      return encoder;
    }
    Flaky.isConfigSupported = (config) =>
      config.hardwareAcceleration === "prefer-hardware"
        ? Promise.resolve({ supported: true, config })
        : supported(config);
    globalThis.VideoEncoder = Flaky;
  })()`);
  await open(page, projectFolder(2, [movingSquare(2)]));
  await openExport(page);
  await dialog(page).getByRole("button", { name: "更多" }).click();
  await expect(dialog(page)).toContainText("显卡编码");
  await goExport(page);
  const done = page.getByRole("status").getByText("已导出“");
  const failed = dialog(page).filter({ hasText: "视频没有导出" });
  await expect(done.or(failed)).toBeVisible({ timeout: 60_000 });
  console.log(
    "outcome:",
    (await failed.isVisible()) ? `failed: ${await failed.textContent()}` : await done.textContent(),
  );
  await expect(done).toBeVisible();
});

test("goes over to the processor with every frame when the graphics card took a few and then fails", async ({
  page,
}) => {
  await page.context().addInitScript(`(() => {
    if (typeof VideoEncoder === "undefined") return;
    const Original = VideoEncoder;
    const supported = Original.isConfigSupported.bind(Original);
    function Flaky(init) {
      let flaky = false;
      const encoder = new Original({
        output: (chunk, meta) => { if (!flaky) init.output(chunk, meta); },
        error: (error) => init.error(error),
      });
      const configure = encoder.configure.bind(encoder);
      const encode = encoder.encode.bind(encoder);
      let encodes = 0;
      encoder.configure = (config) => {
        if (config.hardwareAcceleration !== "prefer-hardware") return configure(config);
        flaky = true;
        configure({ ...config, hardwareAcceleration: "no-preference" });
      };
      encoder.encode = (frame, options) => {
        encode(frame, options);
        if (!flaky) return;
        encodes += 1;
        // A graphics card that takes a moment to find out it cannot: a few frames went in.
        if (encodes === 3) {
          setTimeout(() => {
            encoder.close();
            init.error(new DOMException("Encoder creation error.", "EncodingError"));
          }, 0);
        }
      };
      return encoder;
    }
    Flaky.isConfigSupported = (config) =>
      config.hardwareAcceleration === "prefer-hardware"
        ? Promise.resolve({ supported: true, config })
        : supported(config);
    globalThis.VideoEncoder = Flaky;
  })()`);
  await open(page, projectFolder(2, [movingSquare(2)]));
  await openExport(page);
  await goExport(page);
  const done = page.getByRole("status").getByText("已导出“");
  const failed = dialog(page).filter({ hasText: "视频没有导出" });
  await expect(done.or(failed)).toBeVisible({ timeout: 60_000 });
  await expect(done).toBeVisible();
  expect((await factsOf((await savedFile(page)) as Buffer)).frames).toBe(60);
  // The next one goes over the processor from the start, unless people want the card tried again.
  await openExport(page);
  await dialog(page).getByRole("button", { name: "更多" }).click();
  await expect(dialog(page)).toContainText("处理器编码");
  await expect(dialog(page).getByRole("checkbox", { name: /重新试显卡/u })).toBeVisible();
});

test("exporting again when people say so replaces the old export, and leaves the file the new one makes", async ({
  page,
}) => {
  test.setTimeout(240_000);
  // An export that stopped halfway: the page went away.
  await open(page, projectFolder(40, [movingSquare(40)]));
  await holdAt(page, 400);
  await startExport(page);
  await expect.poll(() => keptFrame(page), { timeout: 60_000 }).toBe(300);
  page.once("dialog", (question) => void question.accept());
  await page.reload();
  // People leave the question for later, and export again, to the same file.
  await offer(page).getByRole("button", { name: "取消" }).click();
  await expect(offer(page)).toHaveCount(0);
  // Exporting again asks about the old one first, and people say they want a new one.
  await chooseFrom(page, "导出…");
  await offer(page).getByRole("button", { name: "重新导出" }).click();
  await goExport(page);
  // Once the new one has a place to go on from of its own, ten seconds in, the old one goes, and
  // the empty file they share stays for the new one.
  await expect(page.getByRole("status").getByText("已经换成这一次的")).toBeVisible({
    timeout: 60_000,
  });
  await exported(page, 150_000);
  const finished = (await savedFile(page)) as Buffer;
  expect((await factsOf(finished)).frames).toBe(1200);
  expect(await keptExports(page)).toEqual({ exports: 0, pieces: 0 });
  // Nothing is left to ask about the next time.
  await page.reload();
  await expect(tab(page, "preview")).toBeVisible();
  await page.waitForTimeout(2000);
  await expect(offer(page)).toHaveCount(0);
  expect((await savedFile(page))?.length).toBe(finished.length);
});

test("a new export that stops early leaves the file of the one left for later, which then goes on", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const square = png(64, 64, () => [0, 0, 255]);
  await open(
    page,
    projectFolder(
      40,
      [
        movingSquare(1),
        {
          id: "picture",
          start: "1",
          duration: "2",
          source: { kind: "image", media: { asset: "blue" } },
        },
        { ...movingSquare(37, "rest"), start: "3" },
      ],
      { "assets/blue.png": square },
      { blue: { name: "蓝色", kind: "image", path: "assets/blue.png" } },
    ),
  );
  await holdAt(page, 700);
  await startExport(page);
  await expect.poll(() => keptFrame(page), { timeout: 60_000 }).toBe(600);
  // A crash.
  const address = page.url();
  const again = await page.context().newPage();
  await page.close({ runBeforeUnload: false });
  await again.goto(address);
  await offer(again).getByRole("button", { name: "取消" }).click();
  await expect(offer(again)).toHaveCount(0);
  expect((await keptExports(again)).exports).toBe(1);
  // The picture is not on this device any more, so the next export stops at frame 31.
  await again.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("aq-offline-animaquill");
      request.addEventListener("success", () => resolve(request.result));
      request.addEventListener("error", () => reject(request.error));
    });
    const transaction = database.transaction("media", "readwrite");
    transaction.objectStore("media").clear();
    await new Promise((resolve) => transaction.addEventListener("complete", resolve));
    database.close();
  });
  // Another quality, to the same file.
  await chooseFrom(again, "导出…");
  await offer(again).getByRole("button", { name: "取消" }).click();
  await dialog(again).getByLabel("画质").selectOption({ label: "高" });
  await goExport(again);
  await expect(dialog(again)).toContainText("视频没有导出", { timeout: 60_000 });
  await dialog(again).getByRole("button", { name: "关闭" }).click();
  const left = await keptExports(again);
  const file = await savedFile(again);
  // The first one is still there, with its empty file, and goes on into it. The new one stays in
  // the list too, failed, for a retry.
  expect(left.exports).toBe(2);
  expect(file?.length).toBe(0);
  await again.reload();
  await offer(again).getByRole("button", { name: "继续导出" }).click();
  await exported(again, 150_000);
  expect((await factsOf((await savedFile(again)) as Buffer)).frames).toBe(1200);
});

test.describe("a slide show", () => {
  test("keeps only the pictures around the frame it draws", async ({ page }) => {
    test.setTimeout(180_000);
    const count = 24;
    const pictures: Clip[] = [];
    const files: Record<string, Buffer> = {};
    const assets: Record<string, unknown> = {};
    for (let index = 0; index < count; index += 1) {
      const shade = (index * 37) % 256;
      files[`assets/slide${index}.png`] = png(960, 540, (x, y) => [
        shade,
        (x + index) % 256,
        (y * 3) % 256,
      ]);
      assets[`slide${index}`] = {
        name: `第 ${index} 张`,
        kind: "image",
        path: `assets/slide${index}.png`,
      };
      pictures.push({
        id: `slide${index}`,
        start: String(index),
        duration: "1",
        source: { kind: "image", media: { asset: `slide${index}` } },
      });
    }
    await open(page, projectFolder(count, pictures, files, assets));
    await startExport(page);
    await expect(exportStatus(page)).toBeVisible();
    const held: number[] = [];
    const watch = async () => {
      const frame = page
        .context()
        .pages()
        .flatMap((each) => each.frames())
        .find(
          (candidate) =>
            candidate.url().includes("compositor.html") &&
            candidate.parentFrame() !== null &&
            !candidate.page().url().includes("/p/"),
        );
      const value = await frame
        ?.evaluate(() => Number(document.documentElement.dataset["pictures"] ?? 0))
        .catch(() => undefined);
      if (value !== undefined) held.push(value);
    };
    const done = page.getByRole("status").getByText("已导出“");
    while (!(await done.isVisible())) {
      await watch();
      await page.waitForTimeout(200);
    }
    console.log(
      `pictures held while ${count} were shown one after the other: at most ${Math.max(...held)}`,
    );
    expect(held.length).toBeGreaterThan(5);
    // The ones on the screen, and a few that were, for going back and forth.
    expect(Math.max(...held)).toBeLessThanOrEqual(8);
    expect((await factsOf((await savedFile(page)) as Buffer)).frames).toBe(count * 30);
  });
});
