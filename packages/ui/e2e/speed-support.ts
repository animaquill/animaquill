import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { ProjectStore } from "@animaquill/core";
import {
  createProject,
  writeProject,
  type NewProject,
  type SceneManifest,
} from "@animaquill/schema";
import type { Page } from "@playwright/test";
import { ALL_FORMATS, BufferSource, EncodedPacketSink, Input } from "mediabunny";
import { BITS } from "./proxy-support.ts";
import { chooseFolder, compositor, expect, openAnyway } from "./scene-support.ts";
import { projectOpen } from "./support.ts";

/** Projects with clips at a speed, and what the file of an export has in each of its frames. */

export const SHAPE = { width: 640, height: 360, fps: 30 };
/** What a project is made in unless it says so. */
const FORMAT = { id: "small", name: "小屏", width: 640, height: 360, fps: "30" };
const PATH = "timelines/main/timeline.json";

export interface Made {
  readonly clips: readonly object[];
  readonly sound?: readonly object[];
  readonly assets?: Record<string, object>;
  readonly files?: Readonly<Record<string, Buffer>>;
  readonly scene?: string;
  readonly format?: NewProject["format"];
  /** How long the timeline is, where that is not the longest clip. */
  readonly seconds?: number;
  /** All clips go at this speed then. */
  readonly speed?: number;
  /** What else gets done to them, in one step each. */
  readonly commands?: readonly { readonly type: string; readonly params: object }[];
}

/** A project folder with these clips, all of them at a speed the way the command does it. */
export function folderOf({
  clips,
  sound = [],
  assets,
  files = {},
  scene,
  format = FORMAT,
  seconds,
  speed = 1,
  commands = [],
}: Made): string {
  const manifest: SceneManifest = {
    name: "场景",
    entry: "index.html",
    runtime: 1,
    params: [
      { id: "x", name: "位置", type: "number", default: 0 },
      { id: "duration", name: "时长", type: "number", default: 5 },
    ],
  };
  const written = writeProject({
    ...createProject({ name: "变速", format }),
    ...(scene !== undefined && { scenes: new Map([["a", manifest]]) }),
  });
  if (scene !== undefined) written.set("scenes/a/index.html", scene);
  const timeline = JSON.parse(written.get(PATH) as string);
  // As long as what is on it, which `clip.setSpeed` makes longer or shorter along with that.
  const lengths = [...clips, ...sound].map((clip) => (clip as { duration: string }).duration);
  const longest = lengths.toSorted((a, b) => Number(b) - Number(a))[0];
  timeline.sections[0].duration = seconds === undefined ? longest : `${seconds}`;
  timeline.tracks[0].clips = clips;
  timeline.tracks[1].clips = sound;
  written.set(PATH, JSON.stringify(timeline));
  if (assets) written.set("assets.json", JSON.stringify({ assets }));
  const { store, problems } = ProjectStore.open(written);
  if (!store) throw new Error(JSON.stringify(problems));
  const ids = [...clips, ...sound].map((clip) => (clip as { id: string }).id);
  const all = [
    ...(speed === 1
      ? []
      : [{ type: "clip.setSpeed", params: { clips: ids, speed, ripple: true } }]),
    ...commands,
  ];
  for (const { type, params } of all) {
    const result = store.execute({ type, params: { timeline: "main", ...params } });
    if (!result.ok) throw new Error(JSON.stringify(result.error));
  }
  const root = join(mkdtempSync(join(tmpdir(), "animaquill-speed-")), "项目");
  const toWrite: [string, string | Buffer][] = [
    ...store.exportFiles().files,
    ...Object.entries(files),
  ];
  for (const [name, text] of toWrite) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  return root;
}

export async function open(page: Page, folder: string, code = false): Promise<void> {
  await page.context().addInitScript(() => {
    const pick = async () => {
      const root = await navigator.storage.getDirectory();
      return root.getFileHandle("chosen-video", { create: true });
    };
    Object.assign(window, { showSaveFilePicker: pick });
  });
  await page.reload();
  await chooseFolder(page, folder);
  if (code) await openAnyway(page);
  await projectOpen(page, { timeout: 30_000 });
}

export async function exported(page: Page): Promise<Buffer> {
  await page.locator("header").getByRole("button", { name: "文件", exact: true }).click();
  await page.getByRole("menu").getByRole("menuitem", { name: "导出…", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("存到").selectOption("ask");
  // Louder or quieter as a whole, the sound could not be compared.
  const loudness = dialog.getByRole("checkbox", { name: /响度/u });
  if (await loudness.isVisible()) await loudness.uncheck();
  await dialog.getByRole("button", { name: "导出", exact: true }).click();
  await expect(page.getByRole("status").getByText("已导出“")).toBeVisible({ timeout: 90_000 });
  const base64 = await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const file = await (await root.getFileHandle("chosen-video")).getFile();
    const bytes = new Uint8Array(await file.arrayBuffer());
    let text = "";
    for (let at = 0; at < bytes.length; at += 0x8000) {
      text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
    }
    return btoa(text);
  });
  return Buffer.from(base64, "base64");
}

/** How bright each of these places is, in every frame of a file. */
export async function brightness(
  page: Page,
  file: Buffer,
  places: readonly (readonly [number, number])[],
): Promise<number[][]> {
  const input = new Input({ source: new BufferSource(file), formats: ALL_FORMATS });
  const track = await input.getPrimaryVideoTrack();
  const config = await track?.getDecoderConfig();
  if (!track || !config) throw new Error("No video");
  const packets = [];
  for await (const packet of new EncodedPacketSink(track).packets()) {
    packets.push({
      data: Buffer.from(packet.data).toString("base64"),
      key: packet.type === "key",
      timestamp: Math.round(packet.timestamp * 1e6),
    });
  }
  const description =
    config.description && Buffer.from(config.description as Uint8Array).toString("base64");
  return page.evaluate(
    async ({ codec, head, all, at }) => {
      const bytes = (base64: string) => Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
      const canvas = new OffscreenCanvas(640, 360);
      const context = canvas.getContext("2d", {
        willReadFrequently: true,
      }) as OffscreenCanvasRenderingContext2D;
      const out: number[][] = [];
      const decoder = new VideoDecoder({
        output: (frame) => {
          context.drawImage(frame, 0, 0, 640, 360);
          frame.close();
          const { data } = context.getImageData(0, 0, 640, 360);
          out.push(at.map(([x = 0, y = 0]) => data[(y * 640 + x) * 4] ?? 0));
        },
        error: (error) => {
          throw error;
        },
      });
      decoder.configure({
        codec,
        codedWidth: 640,
        codedHeight: 360,
        ...(head && { description: bytes(head) }),
      });
      for (const { data, key, timestamp } of all) {
        decoder.decode(
          new EncodedVideoChunk({ type: key ? "key" : "delta", timestamp, data: bytes(data) }),
        );
      }
      await decoder.flush();
      return out;
    },
    { codec: config.codec, head: description, all: packets, at: places },
  );
}

/** The middle of each bar of a numbered frame, see `encodeIn`. */
export const BARS = Array.from(
  { length: BITS },
  (_, bit) => [((bit + 0.5) * SHAPE.width) / BITS, SHAPE.height / 2] as const,
);
export const numberOf = (bars: readonly number[] | undefined) =>
  !bars ? -1 : bars.reduce((sum, level, bit) => sum + (level > 128 ? 1 << bit : 0), 0);

/** The same for the files in `fixtures/numbered`: nine bars, the first one the highest. */
export const FIXTURE_BARS = Array.from(
  { length: 9 },
  (_, bit) => [Math.round(((bit + 0.5) * 640) / 9), 180] as const,
);
export const fixtureNumber = (bars: readonly number[]) =>
  bars.reduce((sum, level) => sum * 2 + (level > 127 ? 1 : 0), 0);

/** How bright the preview is at these places of a picture of 640 × 360, if there is one yet. */
export const levelsInPreview = async (page: Page, places: readonly (readonly [number, number])[]) =>
  (await compositor(page)).evaluate((wanted) => {
    const canvas = document.querySelector("canvas");
    if (!canvas) return undefined;
    const small = new OffscreenCanvas(640, 360);
    const context = small.getContext("2d") as OffscreenCanvasRenderingContext2D;
    context.drawImage(canvas, 0, 0, 640, 360);
    return wanted.map(([x = 0, y = 0]) => context.getImageData(x, y, 1, 1).data[0] ?? 0);
  }, places);

/** The number of the frame that the preview shows, −1 while there is no picture yet. */
export const numberInPreview = async (page: Page) => numberOf(await levelsInPreview(page, BARS));

/** Silence, a clap of 0.1 seconds at 1 second, and a tone of 1 kHz from 2 seconds on: 48 kHz mono. */
export function clapAndTone(): Buffer {
  const rate = 48_000;
  const data = Buffer.alloc(3 * rate * 2);
  for (let index = 0; index < 3 * rate; index += 1) {
    const t = index / rate;
    const on = (t >= 1 && t < 1.1) || t >= 2;
    data.writeInt16LE(on ? Math.round(Math.sin(2 * Math.PI * 1000 * t) * 16000) : 0, index * 2);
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

/** The sound of a file as samples, from time zero. */
export async function soundOf(page: Page, file: Buffer) {
  const input = new Input({ source: new BufferSource(file), formats: ALL_FORMATS });
  const track = await input.getPrimaryAudioTrack();
  const config = await track?.getDecoderConfig();
  if (!track || !config) throw new Error("No sound");
  const packets = [];
  for await (const packet of new EncodedPacketSink(track).packets()) {
    packets.push({
      data: Buffer.from(packet.data).toString("base64"),
      timestamp: Math.round(packet.timestamp * 1e6),
    });
  }
  const { codec, sampleRate, numberOfChannels } = config;
  const head =
    config.description && Buffer.from(config.description as Uint8Array).toString("base64");
  const samples = await page.evaluate(
    async ({ config: { rate, ...shape }, description, all }) => {
      const bytes = (base64: string) => Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
      const out: number[] = [];
      const decoder = new AudioDecoder({
        output: (data) => {
          const part = new Float32Array(data.numberOfFrames);
          data.copyTo(part, { planeIndex: 0, format: "f32-planar" });
          const first = Math.round((data.timestamp * rate) / 1e6);
          part.forEach((value, index) => {
            if (first + index >= 0) out[first + index] = value;
          });
          data.close();
        },
        error: (error) => {
          throw error;
        },
      });
      decoder.configure({
        ...shape,
        sampleRate: rate,
        ...(description && { description: bytes(description) }),
      });
      for (const { data, timestamp } of all) {
        decoder.decode(new EncodedAudioChunk({ type: "key", timestamp, data: bytes(data) }));
      }
      await decoder.flush();
      return Array.from(out, (value) => value ?? 0);
    },
    { config: { codec, rate: sampleRate, numberOfChannels }, description: head, all: packets },
  );
  return { rate: sampleRate, samples };
}

/** How often a second a stretch of sound goes up through zero. */
export function pitchOf(
  { rate, samples }: Awaited<ReturnType<typeof soundOf>>,
  from: number,
  to: number,
) {
  let crossings = 0;
  for (let index = Math.round(from * rate) + 1; index < to * rate; index += 1) {
    if ((samples[index - 1] ?? 0) < 0 && (samples[index] ?? 0) >= 0) crossings += 1;
  }
  return crossings / (to - from);
}

/**
 * Three squares, one below the other: one that CSS moves, one that a frame of animation moves by a
 * step, and one that follows a parameter with keys. They go 120 pixels a second.
 */
export const MOVING = `<!doctype html><style>
  body { margin: 0; background: #000 }
  div { position: absolute; left: 0; width: 120px; height: 240px; background: #fff }
  #css { top: 60px; animation: go 10s linear both }
  #step { top: 420px }
  #param { top: 780px }
  @keyframes go { to { transform: translateX(3600px) } }
</style><div id="css"></div><div id="step"></div><div id="param"></div>
<script type="module">
  const step = document.querySelector("#step");
  let steps = 0;
  const loop = () => {
    step.style.transform = \`translateX(\${steps * 12}px)\`;
    steps += 1;
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  const param = document.querySelector("#param");
  aq.frame((seconds) => {
    param.style.transform = \`translateX(\${aq.param("x", seconds)}px)\`;
  });
</script>`;

/** Where the squares of `MOVING` are in each frame of a file, in world pixels, from the top one. */
export async function middlesOf(page: Page, file: Buffer): Promise<number[][]> {
  const xs = Array.from({ length: 640 }, (_, x) => x);
  const places = [60, 180, 300].flatMap((y) => xs.map((x) => [x, y] as const));
  return (await brightness(page, file, places)).map((row) =>
    [0, 1, 2].map((square) => {
      const line = row.slice(square * 640, (square + 1) * 640);
      const total = line.reduce((sum, level) => sum + level, 0);
      return (line.reduce((sum, level, x) => sum + level * x, 0) / total) * 3;
    }),
  );
}
