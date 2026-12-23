import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { ProjectStore } from "@animaquill/core";
import { createProject, writeProject, type SceneManifest } from "@animaquill/schema";
import type { Page } from "@playwright/test";
import { ALL_FORMATS, BufferSource, EncodedPacketSink, Input } from "mediabunny";
import { clips as clipsOn, row as rowOf } from "./property-helpers.ts";
import { BITS, encodeIn, hashOf } from "./proxy-support.ts";
import {
  canCapture,
  chooseFolder,
  compositor,
  expect,
  goTo,
  openAnyway,
  tab,
  test,
} from "./scene-support.ts";
import { showTab } from "./support.ts";

/**
 * Clips at another speed, as `clip.setSpeed` leaves them, in the file an export writes and in the
 * preview: which frame of a video, which moment of a scene, and where and how high a sound is.
 */

const SHAPE = { width: 640, height: 360, fps: 30 };
const FORMAT = { id: "small", name: "小屏", width: 640, height: 360, fps: "30" };
const PATH = "timelines/main/timeline.json";

test.use({ withProject: false });

interface Made {
  readonly clips: readonly object[];
  readonly sound?: readonly object[];
  readonly assets?: Record<string, object>;
  readonly files?: Readonly<Record<string, Buffer>>;
  readonly scene?: string;
  readonly speed: number;
}

/** A project folder with these clips, all of them at a speed the way the command does it. */
function folderOf({ clips, sound = [], assets, files = {}, scene, speed }: Made): string {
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
    ...createProject({ name: "变速", format: FORMAT }),
    ...(scene !== undefined && { scenes: new Map([["a", manifest]]) }),
  });
  if (scene !== undefined) written.set("scenes/a/index.html", scene);
  const timeline = JSON.parse(written.get(PATH) as string);
  // As long as what is on it, which `clip.setSpeed` makes longer or shorter along with that.
  const lengths = [...clips, ...sound].map((clip) => (clip as { duration: string }).duration);
  timeline.sections[0].duration = lengths.toSorted((a, b) => Number(b) - Number(a))[0];
  timeline.tracks[0].clips = clips;
  timeline.tracks[1].clips = sound;
  written.set(PATH, JSON.stringify(timeline));
  if (assets) written.set("assets.json", JSON.stringify({ assets }));
  const { store, problems } = ProjectStore.open(written);
  if (!store) throw new Error(JSON.stringify(problems));
  const ids = [...clips, ...sound].map((clip) => (clip as { id: string }).id);
  if (speed !== 1) {
    const result = store.execute({
      type: "clip.setSpeed",
      params: { timeline: "main", clips: ids, speed, ripple: true },
    });
    if (!result.ok) throw new Error(JSON.stringify(result.error));
  }
  const root = join(mkdtempSync(join(tmpdir(), "animaquill-speed-")), "项目");
  const all: [string, string | Buffer][] = [...store.exportFiles().files, ...Object.entries(files)];
  for (const [name, text] of all) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  return root;
}

async function open(page: Page, folder: string, code = false): Promise<void> {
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
  await expect(tab(page, "preview")).toBeVisible({ timeout: 30_000 });
}

async function exported(page: Page): Promise<Buffer> {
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
async function brightness(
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
const BARS = Array.from(
  { length: BITS },
  (_, bit) => [((bit + 0.5) * SHAPE.width) / BITS, SHAPE.height / 2] as const,
);
const numberOf = (bars: readonly number[] | undefined) =>
  !bars ? -1 : bars.reduce((sum, level, bit) => sum + (level > 128 ? 1 << bit : 0), 0);

/** The number of the frame that the preview shows, −1 while there is no picture yet. */
const numberInPreview = async (page: Page) =>
  numberOf(
    await (
      await compositor(page)
    ).evaluate(async (places) => {
      const canvas = document.querySelector("canvas");
      if (!canvas) return undefined;
      const small = new OffscreenCanvas(640, 360);
      const context = small.getContext("2d") as OffscreenCanvasRenderingContext2D;
      context.drawImage(canvas, 0, 0, 640, 360);
      return places.map(([x = 0, y = 0]) => context.getImageData(x, y, 1, 1).data[0] ?? 0);
    }, BARS),
  );

/** Silence, a clap of 0.1 seconds at 1 second, and a tone of 1 kHz from 2 seconds on: 48 kHz mono. */
function clapAndTone(): Buffer {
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
async function soundOf(page: Page, file: Buffer) {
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
function pitchOf({ rate, samples }: Awaited<ReturnType<typeof soundOf>>, from: number, to: number) {
  let crossings = 0;
  for (let index = Math.round(from * rate) + 1; index < to * rate; index += 1) {
    if ((samples[index - 1] ?? 0) < 0 && (samples[index] ?? 0) >= 0) crossings += 1;
  }
  return crossings / (to - from);
}

test.describe("a video with its sound at another speed", () => {
  for (const [speed, seconds] of [
    [2, 1.5],
    [0.5, 6],
    [4, 0.75],
  ] as const) {
    test(`shows and sounds what it should at ${speed}×`, async ({ page }) => {
      test.setTimeout(150_000);
      const video = await encodeIn(page, SHAPE, 90);
      const tone = clapAndTone();
      const folder = folderOf({
        clips: [
          {
            id: "film",
            start: "0",
            duration: "3",
            link: "l",
            source: { kind: "video", media: { asset: "film" } },
          },
        ],
        sound: [
          {
            id: "heard",
            start: "0",
            duration: "3",
            link: "l",
            source: { kind: "audio", media: { asset: "tone" } },
          },
        ],
        assets: {
          film: {
            name: "数字.mp4",
            kind: "video",
            path: "assets/film.mp4",
            storage: "git",
            hash: hashOf(video),
            info: { ...SHAPE, fps: "30", duration: "3" },
          },
          tone: {
            name: "声音.wav",
            kind: "audio",
            path: "assets/tone.wav",
            storage: "git",
            hash: hashOf(tone),
            info: { duration: "3" },
          },
        },
        files: { "assets/film.mp4": video, "assets/tone.wav": tone },
        speed,
      });
      await open(page, folder);
      const wanted = (frame: number) => Math.floor(frame * speed + 1e-6);
      for (const frame of [0, 7, 20]) {
        await goTo(page, `0:00/${String(frame).padStart(2, "0")}`);
        await expect.poll(() => numberInPreview(page)).toBe(wanted(frame));
      }
      const file = await exported(page);
      const numbers = (await brightness(page, file, BARS)).map(numberOf);
      const count = Math.floor(seconds * 30);
      expect(numbers.slice(0, count)).toEqual(
        Array.from({ length: count }, (_, frame) => wanted(frame)),
      );
      const sound = await soundOf(page, file);
      // The clap is heard when the frame of it is seen, by a frame at most.
      const onset = sound.samples.findIndex((value) => Math.abs(value) > 0.1) / sound.rate;
      const seen = numbers.findIndex((number) => number >= 30) / 30;
      expect(Math.abs(onset - seen)).toBeLessThanOrEqual(1 / 30);
      // Out of silence, a sound that keeps its pitch can begin a grain early.
      expect(Math.abs(onset - 1 / speed)).toBeLessThan(0.03);
      // As high as at its own speed.
      const hz = pitchOf(sound, 2.1 / speed, 2.9 / speed);
      expect(Math.abs(hz - 1000)).toBeLessThan(10);
    });
  }
});

/**
 * Three squares, one below the other: one that CSS moves, one that a frame of animation moves by a
 * step, and one that follows a parameter with keys. They go 120 pixels a second.
 */
const MOVING = `<!doctype html><style>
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

test.describe("a scene at another speed", () => {
  test.skip(!canCapture, "needs a browser that can capture");

  /** Where each square is, in world pixels, in every frame of the export. */
  const squares = async (page: Page, speed: number) => {
    const folder = folderOf({
      clips: [
        {
          id: "scene",
          start: "0",
          duration: "2",
          source: { kind: "scene", scene: "a" },
          properties: {
            "param.x": {
              keys: [
                { time: "0", value: 0, interp: "bezier", out: [0.4, 0] },
                { time: "2", value: 900, in: [0.6, 1] },
              ],
            },
          },
        },
      ],
      scene: MOVING,
      speed,
    });
    await open(page, folder, true);
    const file = await exported(page);
    const xs = Array.from({ length: 640 }, (_, x) => x);
    const levels = await brightness(
      page,
      file,
      [60, 180, 300].flatMap((y) => xs.map((x) => [x, y] as const)),
    );
    return levels.map((row) =>
      [0, 1, 2].map((square) => {
        const line = row.slice(square * 640, (square + 1) * 640);
        const total = line.reduce((sum, level) => sum + level, 0);
        return (line.reduce((sum, level, x) => sum + level * x, 0) / total) * 3;
      }),
    );
  };

  test("is smooth in slow motion, and at its own frames otherwise", async ({ page }) => {
    test.setTimeout(240_000);
    const own = await squares(page, 1);
    const close = (a: readonly number[] | undefined, b: readonly number[] | undefined) =>
      Math.max(...[0, 1, 2].map((at) => Math.abs((a?.[at] ?? 0) - (b?.[at] ?? NaN))));

    const fast = await squares(page, 2);
    for (let frame = 0; frame < 30; frame += 1) {
      expect(close(fast[frame], own[2 * frame]), `2× frame ${frame}`).toBeLessThan(1.5);
    }

    const slow = await squares(page, 0.5);
    for (let frame = 0; frame < 59; frame += 1) {
      expect(close(slow[2 * frame], own[frame]), `0.5× frame ${2 * frame}`).toBeLessThan(1.5);
      const [before, between, after] = [0, 1, 2].map((by) => slow[2 * frame + by] ?? []);
      // CSS and keys go on in between; code that steps by frames only steps on its frames.
      const css = (between?.[0] ?? 0) - (before?.[0] ?? 0);
      expect(css, `0.5× frame ${2 * frame}`).toBeGreaterThan(3);
      expect(css, `0.5× frame ${2 * frame}`).toBeLessThan(9);
      expect(Math.abs((between?.[1] ?? 0) - (before?.[1] ?? 0))).toBeLessThan(1.5);
      expect((after?.[1] ?? 0) - (between?.[1] ?? 0)).toBeGreaterThan(9);
      if (frame > 15 && frame < 45) {
        expect((between?.[2] ?? 0) - (before?.[2] ?? 0)).toBeGreaterThan(4);
      }
    }
  });
});

test.describe("clips that start over", () => {
  test("have their frames and their sound again, however long the clip is", async ({ page }) => {
    test.setTimeout(150_000);
    const video = await encodeIn(page, SHAPE, 30);
    const tone = clapAndTone();
    const folder = folderOf({
      clips: [
        {
          id: "film",
          start: "0",
          duration: "3.5",
          offset: "1/3",
          loop: true,
          source: { kind: "video", media: { asset: "film" } },
        },
      ],
      sound: [
        {
          id: "heard",
          start: "0",
          duration: "3.5",
          loop: true,
          source: { kind: "audio", media: { asset: "tone" } },
        },
      ],
      assets: {
        film: {
          name: "数字.mp4",
          kind: "video",
          path: "assets/film.mp4",
          storage: "git",
          hash: hashOf(video),
          info: { ...SHAPE, fps: "30", duration: "1" },
        },
        // Only the first 1.2 seconds of it: silence, and the clap.
        tone: {
          name: "声音.wav",
          kind: "audio",
          path: "assets/tone.wav",
          storage: "git",
          hash: hashOf(tone),
          info: { duration: "1.2" },
        },
      },
      files: { "assets/film.mp4": video, "assets/tone.wav": tone },
      speed: 1,
    });
    await open(page, folder);
    const wanted = (frame: number) => (frame + 10) % 30;
    for (const [time, frame] of [
      ["0:00/19", 19],
      ["0:00/20", 20],
      ["0:02/05", 65],
      ["0:00/05", 5],
    ] as const) {
      await goTo(page, time);
      await expect.poll(() => numberInPreview(page)).toBe(wanted(frame));
    }
    const file = await exported(page);
    const numbers = (await brightness(page, file, BARS)).map(numberOf);
    expect(numbers.slice(0, 105)).toEqual(Array.from({ length: 105 }, (_, frame) => wanted(frame)));
    const { rate, samples } = await soundOf(page, file);
    const isLoud = (from: number, to: number) =>
      samples.slice(from * rate, to * rate).some((value) => Math.abs(value) > 0.2);
    for (const lap of [0, 1.2]) {
      expect(isLoud(lap + 1.02, lap + 1.08), `lap at ${lap}`).toBe(true);
      expect(isLoud(lap + 0.1, lap + 0.95), `lap at ${lap}`).toBe(false);
    }
  });

  test("are switched on in the properties, a video along with its sound", async ({ page }) => {
    const video = await encodeIn(page, SHAPE, 30);
    const tone = clapAndTone();
    const info = { ...SHAPE, fps: "30", duration: "1" };
    const files = { "assets/film.mp4": video, "assets/tone.wav": tone };
    const asset = (kind: string, path: string, bytes: Buffer, more: object) => {
      return { name: path, kind, path, storage: "git", hash: hashOf(bytes), info: more };
    };
    const clip = (id: string, kind: string) => {
      const source = { kind, media: { asset: id } };
      return { id, start: "0", duration: "1", link: "l", source };
    };
    const folder = folderOf({
      clips: [clip("film", "video")],
      sound: [clip("tone", "audio")],
      assets: {
        film: asset("video", "assets/film.mp4", video, info),
        tone: asset("audio", "assets/tone.wav", tone, { duration: "3" }),
      },
      files,
      speed: 1,
    });
    await open(page, folder);
    const loops = () =>
      page.evaluate(() => {
        const state = (window as unknown as { aqState: () => never }).aqState() as {
          timelines: Record<string, { clips: Record<string, { loop?: boolean }> }>;
        };
        const on = state.timelines["main"]?.clips ?? {};
        return [on["film"]?.loop, on["tone"]?.loop];
      });
    const box = await clipsOn(page).first().boundingBox();
    if (!box) throw new Error("No clip");
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 3);
    await showTab(page, "properties");
    const loop = rowOf(page, "循环").getByRole("switch");
    await expect(loop).toHaveAttribute("aria-checked", "false");
    await loop.click();
    await expect(loop).toHaveAttribute("aria-checked", "true");
    expect(await loops()).toEqual([true, true]);
    // One step, which takes both back.
    await page.keyboard.press("Control+z");
    await expect(loop).toHaveAttribute("aria-checked", "false");
    expect(await loops()).toEqual([undefined, undefined]);
  });

  test("have their scene from its first frame on again, also one that keeps count", async ({
    page,
  }) => {
    test.skip(!canCapture, "needs a browser that can capture");
    test.setTimeout(150_000);
    const folder = folderOf({
      clips: [
        {
          id: "scene",
          start: "0",
          duration: "2",
          loop: true,
          source: { kind: "scene", scene: "a" },
          properties: { "param.duration": 0.8 },
        },
      ],
      scene: MOVING,
      speed: 1,
    });
    await open(page, folder, true);
    const file = await exported(page);
    const xs = Array.from({ length: 640 }, (_, x) => x);
    const rows = await brightness(
      page,
      file,
      [60, 180].flatMap((y) => xs.map((x) => [x, y] as const)),
    );
    const middles = rows.map((row) =>
      [0, 1].map((square) => {
        const line = row.slice(square * 640, (square + 1) * 640);
        const total = line.reduce((sum, level) => sum + level, 0);
        return (line.reduce((sum, level, x) => sum + level * x, 0) / total) * 3;
      }),
    );
    for (let frame = 0; frame < 60; frame += 1) {
      for (const square of [0, 1]) {
        const [here, first] = [middles[frame]?.[square] ?? 0, middles[frame % 24]?.[square] ?? 0];
        expect(Math.abs(here - first), `frame ${frame}`).toBeLessThan(1.5);
      }
    }
    expect((middles[23]?.[0] ?? 0) - (middles[0]?.[0] ?? 0)).toBeGreaterThan(200);
  });
});
