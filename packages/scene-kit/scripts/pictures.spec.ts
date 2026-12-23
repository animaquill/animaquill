/**
 * Takes the pictures that people choose a template by, in the real scene runtime: the moment that
 * shows it best, and a few seconds of it moving, wide and upright. They go next to the template:
 * cover.webp, motion.webm, cover-tall.webp, motion-tall.webm. Make all of them again with
 * `pnpm --filter @animaquill/scene-kit pictures` after changing a template or the kit, or those of
 * some with `pnpm … pictures -g title-hero`.
 */
import { readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { HEALTH } from "../../scene/e2e/hosts.ts";
import { example, openKit, SHAPES, TEMPLATES } from "../e2e/support.ts";
import { DEFAULT_FONT, builtInFont, fontFacesCss, namesOf } from "../../fonts/src/index.ts";
import { FONT_FILES } from "../../fonts/src/files.ts";
import { PAGE_STYLES, builtInPath } from "../src/names.ts";
import { fontsOfKit } from "../src/theme-fonts.ts";
import { MOST_BYTES, PICTURE_FILES } from "./templates.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const TEMPLATES_FOLDER = `${root}templates/`;

/** Frames of the scene in a second: fine enough to take any moment of it. */
const FPS = 60;
const MOTION = { fps: 24, seconds: 3, bitrate: 280_000 } as const;
/** How many pixels the long side has: twice as many as a picture is wide in the panel. */
const LONG_SIDE = 480;

/** What a template that leaves the picture open stands on: something like a video, out of focus. */
const BEHIND = `radial-gradient(circle at 74% 30%, #c9b79a 0, transparent 34%),
  radial-gradient(circle at 24% 72%, #45606e 0, transparent 46%),
  linear-gradient(150deg, #7d8f96, #39454f 58%, #252c36)`;

/** In the scene: whether it has nothing behind it, as with `data-bg="none"`, and lets through what is. */
function isOpen(): boolean {
  const { backgroundColor, backgroundImage } = getComputedStyle(document.documentElement);
  return backgroundColor === "rgba(0, 0, 0, 0)" && backgroundImage === "none";
}

const putBehind = (page: Page) =>
  page.evaluate((value) => {
    const { style } = document.documentElement;
    style.background = value;
    // Over all of the picture, however little there is on the page.
    style.backgroundAttachment = "fixed";
  }, BEHIND);

/** Turns pictures into the files, in a page of its own: browsers have both encoders. */
async function openEncoder(page: Page) {
  await page.goto(HEALTH);
  const bundle = createRequire(new URL("../../media/package.json", import.meta.url)).resolve(
    "mediabunny",
  );
  const code = readFileSync(bundle.replace(/[^/]+$/, "mediabunny.min.cjs"), "utf8");
  await page.evaluate(`{
    const module = { exports: {} }, exports = module.exports;
    ${code}
    window.mediabunny = module.exports;
    window.taken = [];
  }`);
  const size = (width: number, height: number) => {
    const scale = LONG_SIDE / Math.max(width, height);
    return { width: Math.round(width * scale), height: Math.round(height * scale) };
  };
  return {
    /** As the next frame, small. */
    add: (png: Buffer, view: { readonly width: number; readonly height: number }) =>
      page.evaluate(
        async ({ data, width, height }) => {
          const bytes = Uint8Array.from(atob(data), (each) => each.charCodeAt(0));
          const canvas = new OffscreenCanvas(width, height);
          const context = canvas.getContext("2d")!;
          context.imageSmoothingQuality = "high";
          const picture = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
          context.drawImage(picture, 0, 0, width, height);
          (window as never as { taken: OffscreenCanvas[] }).taken.push(canvas);
        },
        { data: png.toString("base64"), ...size(view.width, view.height) },
      ),
    /** The only frame there is, as a picture. */
    async picture(): Promise<Buffer> {
      const text = await page.evaluate(async () => {
        const [canvas] = (window as never as { taken: OffscreenCanvas[] }).taken.splice(0);
        const blob = await canvas!.convertToBlob({ type: "image/webp", quality: 0.86 });
        return btoa(String.fromCharCode(...new Uint8Array(await blob.arrayBuffer())));
      });
      return Buffer.from(text, "base64");
    },
    clear: () => page.evaluate(() => void Object.assign(window, { taken: [] })),
    /** All frames, as a video. */
    async video(fps: number, bitrate: number): Promise<Buffer> {
      const text = await page.evaluate(
        async ([rate, bits]) => {
          const { taken: frames, mediabunny } = window as never as {
            taken: OffscreenCanvas[];
            mediabunny: typeof import("../../media/node_modules/mediabunny/dist/mediabunny.js");
          };
          const { width, height } = frames[0]!;
          const canvas = new OffscreenCanvas(width, height);
          const target = new mediabunny.BufferTarget();
          const output = new mediabunny.Output({
            format: new mediabunny.WebMOutputFormat(),
            target,
          });
          const source = new mediabunny.CanvasSource(canvas, {
            codec: "vp9",
            bitrate: bits,
            keyFrameInterval: 60,
            latencyMode: "quality",
          });
          output.addVideoTrack(source, { frameRate: rate });
          await output.start();
          for (const [index, frame] of frames.entries()) {
            canvas.getContext("2d")!.drawImage(frame, 0, 0);
            await source.add(index / rate, 1 / rate);
          }
          await output.finalize();
          let binary = "";
          for (const byte of new Uint8Array(target.buffer!)) binary += String.fromCharCode(byte);
          return btoa(binary);
        },
        [fps, bitrate] as const,
      );
      return Buffer.from(text, "base64");
    },
  };
}

/** The fonts of every theme, where a scene has them in the editor, instead of those of this computer. */
function themeFonts() {
  const themes = readdirSync(TEMPLATES_FOLDER).map((id) =>
    readFileSync(`${TEMPLATES_FOLDER}${id}/scene.json`, "utf8"),
  );
  const own = fontsOfKit(themes).map((name) => {
    const font = builtInFont(name);
    if (!font) throw new Error(`The editor has no font called ${name}`);
    return font;
  });
  // As `sceneFontFiles` of the interface has them.
  const styles = fontFacesCss(
    own.map((font) => ({ names: namesOf(font), files: [{ ...font, style: "normal" as const }] })),
    ({ file }) => file,
    DEFAULT_FONT.file,
  );
  return Object.fromEntries([
    [builtInPath("fonts", PAGE_STYLES), styles],
    ...own.map(({ file }) => {
      const base64 = readFileSync(`${FONT_FILES}${file}`).toString("base64");
      return [builtInPath("fonts", file), { base64 }];
    }),
  ]) as Readonly<Record<string, string | { readonly base64: string }>>;
}

const fonts = themeFonts();

for (const name of TEMPLATES) {
  test(name, async ({ page, context }) => {
    const folder = `${root}${name}/`;
    const manifest = JSON.parse(readFileSync(`${folder}template.json`, "utf8")) as {
      readonly duration: number;
      readonly cover: number;
      readonly overlay?: boolean;
    };
    const { duration, cover } = manifest;
    // All that comes in, and a moment to look at it: what takes longer goes a little faster.
    const whole = Math.min(duration, cover + 0.5);
    const seconds = Math.min(MOTION.seconds, whole);
    const count = Math.round(seconds * MOTION.fps);
    const { html, params } = example(name);
    await page.setViewportSize({ width: 1920, height: 1920 });
    const encoder = await openEncoder(await context.newPage());
    await page.bringToFront();

    for (const [shape, files] of Object.entries(PICTURE_FILES)) {
      const view = SHAPES[shape as keyof typeof PICTURE_FILES];
      const scene = await openKit(page, html, { params, view, duration, fps: FPS, files: fonts });
      const shoot = async (at: number) => {
        expect(await scene.seek(Math.round(at * FPS))).toBe(true);
        return page.screenshot({ clip: { x: 0, y: 0, ...view }, animations: "allow" });
      };
      /** Twice the same: the first one can still be of the moment before. */
      const settled = async (at: number) => {
        let last = await shoot(at);
        for (let tried = 0; tried < 5; tried += 1) {
          const next = await shoot(at);
          if (next.equals(last)) break;
          last = next;
        }
        return last;
      };
      expect(await scene.seek(0)).toBe(true);
      const open = await scene.read(isOpen);
      if (shape === "wide" && open !== (manifest.overlay ?? false)) {
        const { overlay: _, ...rest } = manifest;
        const next = open ? { ...rest, overlay: true } : rest;
        rmSync(`${folder}template.json`);
        writeFileSync(`${folder}template.json`, `${JSON.stringify(next, null, 2)}\n`);
      }
      if (open) await putBehind(page);
      const write = (file: string, content: Buffer) => {
        rmSync(folder + file, { force: true });
        writeFileSync(folder + file, content);
      };
      await encoder.add(await settled(cover), view);
      write(files.cover, await encoder.picture());

      for (let index = 0; index < count; index += 1) {
        await encoder.add(await shoot((index / count) * whole), view);
      }
      let bitrate: number = MOTION.bitrate;
      let video = await encoder.video(MOTION.fps, bitrate);
      while (video.length > MOST_BYTES) {
        bitrate *= (MOST_BYTES / video.length) * 0.9;
        video = await encoder.video(MOTION.fps, bitrate);
      }
      write(files.motion, video);
      await encoder.clear();
      expect((await scene.info()).problems).toEqual([]);
      console.log(`${name} ${shape}: ${video.length} bytes${open ? ", open" : ""}`);
    }
  });
}
