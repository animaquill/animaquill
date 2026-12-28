/**
 * How much the preview works on frames of videos: it decodes no more than leads to the one that
 * somebody asks for, and one that stands still stays as it is.
 */
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createProject, writeProject } from "@animaquill/schema";
import type { Frame, Page } from "@playwright/test";
import {
  ALL_FORMATS,
  BufferSource,
  BufferTarget,
  EncodedPacket,
  EncodedPacketSink,
  EncodedVideoPacketSource,
  Input,
  Mp4OutputFormat,
  Output,
} from "mediabunny";
import { goTo } from "./property-helpers.ts";
import { encodeIn, hashOf, openProject } from "./proxy-support.ts";
import { FIXTURE_BARS, fixtureNumber, folderOf, levelsInPreview } from "./speed-support.ts";
import { compositor, content, expect, test } from "./support.ts";

test.use({
  folders: true,
  withProject: false,
  launchOptions: {
    ignoreDefaultArgs: ["--hide-scrollbars"],
    args: ["--site-per-process", "--enable-experimental-web-platform-features"],
  },
});
test.setTimeout(120_000);

const SHAPE = { width: 320, height: 180, fps: 30 };

/** The same video with every frame a little later, so that its first frame is not at its start. */
async function startingLate(video: Buffer, seconds: number): Promise<Buffer> {
  const input = new Input({ source: new BufferSource(video), formats: ALL_FORMATS });
  const track = await input.getPrimaryVideoTrack();
  if (!track) throw new Error("No video");
  const decoderConfig = await track.getDecoderConfig();
  const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });
  const source = new EncodedVideoPacketSource("avc");
  output.addVideoTrack(source, { frameRate: SHAPE.fps });
  await output.start();
  let first = true;
  for await (const packet of new EncodedPacketSink(track).packets()) {
    const later = new EncodedPacket(
      packet.data,
      packet.type,
      packet.timestamp + seconds,
      packet.duration,
    );
    await source.add(later, first && decoderConfig ? { decoderConfig } : undefined);
    first = false;
  }
  await output.finalize();
  input.dispose();
  return Buffer.from((output.target as BufferTarget).buffer as ArrayBuffer);
}

/** Two clips of one video: the middle of it, then its start, which comes up while on the first. */
function projectWith(video: Buffer, shape = SHAPE): string {
  const files = writeProject(
    createProject({ name: "解码", format: { id: "small", name: "小屏", ...SHAPE, fps: "30" } }),
  );
  const path = "timelines/main/timeline.json";
  const timeline = JSON.parse(files.get(path) as string) as {
    sections: { duration: string }[];
    tracks: { clips: unknown[] }[];
  };
  timeline.sections = timeline.sections.map((section) => ({ ...section, duration: "2" }));
  const source = { kind: "video", media: { asset: "video" } };
  (timeline.tracks[0] as { clips: unknown[] }).clips = [
    { id: "middle", start: "0", duration: "1", offset: "1", source },
    { id: "start", start: "1", duration: "1", offset: "0", source },
  ];
  files.set(path, JSON.stringify(timeline));
  const asset = {
    name: "手机.mp4",
    kind: "video",
    path: "assets/手机.mp4",
    hash: hashOf(video),
    size: video.length,
    info: { ...shape, fps: "30", duration: "3" },
  };
  files.set("assets.json", JSON.stringify({ assets: { video: asset } }));
  const disk = join(mkdtempSync(join(tmpdir(), "animaquill-decoding-")), "解码");
  for (const [name, text] of files) {
    mkdirSync(dirname(join(disk, name)), { recursive: true });
    writeFileSync(join(disk, name), text);
  }
  mkdirSync(join(disk, "assets"), { recursive: true });
  writeFileSync(join(disk, "assets/手机.mp4"), video);
  return disk;
}

interface Decoding {
  /** Decoders that were made, and frames that came out of them. */
  decoders: number;
  frames: number;
  /** How often a frame of a decoder was drawn, on the picture or on something on the way there. */
  drawn: number;
}

/** Counts what the decoders of every frame do, from before any code of the frame runs. */
const countDecoding = (page: Page) =>
  page.addInitScript(() => {
    if (typeof VideoDecoder === "undefined") return;
    const counts: Decoding = { decoders: 0, frames: 0, drawn: 0 };
    Object.assign(window, { aqDecoding: counts });
    for (const { prototype } of [CanvasRenderingContext2D, OffscreenCanvasRenderingContext2D]) {
      const { drawImage } = prototype;
      prototype.drawImage = function (this: unknown, ...all: unknown[]) {
        if (all[0] instanceof VideoFrame) counts.drawn += 1;
        return Reflect.apply(drawImage, this, all);
      };
    }
    const Real = VideoDecoder;
    window.VideoDecoder = class extends Real {
      constructor(init: VideoDecoderInit) {
        counts.decoders += 1;
        super({
          ...init,
          output: (frame) => {
            counts.frames += 1;
            init.output(frame);
          },
        });
      }
    };
  });

const decodingIn = (frame: Frame) =>
  frame.evaluate(() => (window as unknown as { aqDecoding: Decoding }).aqDecoding);

/**
 * Opens the project half a second into its first clip, with the start of the video coming up next,
 * and waits until the frame is there and the next clip is ready: nothing gets decoded for a while.
 */
async function standStill(page: Page, project: string) {
  await countDecoding(page);
  await page.reload();
  await openProject(page, project);
  const frame = await compositor(page);
  const picture = content(page, "preview").locator("iframe");
  const drawAgain = (jump = false) =>
    picture.evaluate(
      (element: HTMLIFrameElement, message) => element.contentWindow?.postMessage(message, "*"),
      { type: "seek", seconds: 0.5, jump },
    );
  await drawAgain(true);
  // What comes next is looked at while drawing, so it draws again, also where the files came in late.
  let last = await decodingIn(frame);
  await expect
    .poll(
      async () => {
        await drawAgain();
        const now = await decodingIn(frame);
        const still = now.frames > 0 && now.frames === last.frames;
        last = now;
        return still;
      },
      { intervals: [1000] },
    )
    .toBe(true);
  return { read: () => decodingIn(frame), drawAgain };
}

/**
 * Once the frame is there, nothing more, also when the picture gets drawn again, as a scene, a plan or
 * a file has it drawn. A clip at the start of a file that starts a little late, as phones record them,
 * coming up next is what used to start a decoder for each drawing.
 */
test("standing still on a video decodes nothing more, also when drawn again", async ({ page }) => {
  const video = await startingLate(await encodeIn(page, SHAPE, 90), 2 / SHAPE.fps);
  const { read, drawAgain } = await standStill(page, projectWith(video));
  const before = await read();
  for (let time = 0; time < 10; time += 1) {
    await drawAgain();
    await page.waitForTimeout(300);
  }
  const after = await read();
  expect(after.decoders - before.decoders).toBe(0);
  expect(after.frames - before.frames).toBeLessThanOrEqual(2);
});

test("a large frame that stands still is made small once, as while something on it is dragged", async ({
  page,
}) => {
  const shape = { width: 1920, height: 1080, fps: 30 };
  const video = await encodeIn(page, shape, 90, { codec: "avc1.640028" });
  const { read, drawAgain } = await standStill(page, projectWith(video, shape));
  const before = await read();
  expect(before.drawn).toBeGreaterThan(0);
  for (let time = 0; time < 10; time += 1) {
    await drawAgain();
    await page.waitForTimeout(100);
  }
  expect((await read()).drawn - before.drawn).toBe(0);
});

test("a short jump forwards reads on, also in a file that calls more frames key frames than there are", async ({
  page,
}) => {
  // It does so with every 30th of its 300 frames, and Chrome can only start at the first of all.
  const video = readFileSync(new URL("./fixtures/numbered/h264-open-300.mp4", import.meta.url));
  const info = { width: 144, height: 80, fps: "30", duration: "10" };
  const path = "assets/film.mp4";
  const film = { name: "数字.mp4", kind: "video", path, storage: "git", hash: hashOf(video), info };
  const source = { kind: "video", media: { asset: "film" } };
  const clips = [{ id: "film", start: "0", duration: "10", source }];
  await countDecoding(page);
  await page.reload();
  await openProject(page, folderOf({ assets: { film }, files: { [path]: video }, clips }));
  const frame = await compositor(page);
  const shown = async () => fixtureNumber((await levelsInPreview(page, FIXTURE_BARS)) ?? []);
  await goTo(page, "0:06/00");
  await expect.poll(shown).toBe(180);
  await page.waitForTimeout(1000);
  const { frames, decoders } = await decodingIn(frame);
  await goTo(page, "0:07/00");
  await expect.poll(shown).toBe(210);
  const after = await decodingIn(frame);
  expect(after.decoders).toBe(decoders);
  // Those in between, and a few that the decoder has ready.
  expect(after.frames - frames).toBeLessThanOrEqual(30 + 15);
});
