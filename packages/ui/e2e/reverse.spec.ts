import { readdirSync, readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { devPageOnly, expect, test } from "./support.ts";

/**
 * Reading backwards with the decoders of the browser: videos whose frames say which one they are,
 * with key frames near and far, frames that depend on later ones, and as large as people have them.
 */

test.use({ withProject: false });
devPageOnly("window.aqReverseLab");

interface Lab {
  aqReverseLab: () => Promise<typeof import("../dev/reverse-lab.ts")>;
}

const FPS = 30;
const folder = new URL("./fixtures/numbered/", import.meta.url);

/** Opens the page, with a file in `window.file`. */
async function open(page: Page, name: string, from = folder) {
  await page.goto("/");
  await page.waitForFunction(() => "aqReverseLab" in window);
  const base64 = readFileSync(new URL(name, from)).toString("base64");
  await page.evaluate(async (data) => {
    const response = await fetch(`data:application/octet-stream;base64,${data}`);
    Object.assign(window, { file: await response.blob() });
  }, base64);
}

type Options = Parameters<Awaited<ReturnType<Lab["aqReverseLab"]>>["readBackwards"]>[1];
const readBackwards = (page: Page, options: Options) =>
  page.evaluate(async (how) => {
    const { aqReverseLab, file } = window as unknown as Lab & { file: Blob };
    return (await aqReverseLab()).readBackwards(file, how);
  }, options);

/** What the frames of a video should say, backwards. */
const downFrom = (count: number) => Array.from({ length: count }, (_, index) => count - 1 - index);

/** How many frames may decode, with a key frame every `gop` and blocks of so many. */
const mostDecoded = (count: number, gop: number, block: number) =>
  count * Math.max((gop / block + 1) / 2, 1) * 1.2;

for (const name of readdirSync(folder).toSorted()) {
  if (/-(4k|1080p)\./.test(name)) continue;
  const gop = Number(/-(\d+)\./.exec(name)?.[1] ?? 30);

  test(`gives every frame of ${name} backwards`, async ({ page }) => {
    await open(page, name);
    const raw = await readBackwards(page, { kind: "raw", fps: FPS });
    test.skip(!raw, "This browser does not decode it");
    if (!raw) return;
    expect(raw.numbers).toEqual(downFrom(300));
    expect(raw.held).toBe(0);
    // All of it fits: each frame decodes once.
    expect(raw.decoded).toBeLessThanOrEqual(mostDecoded(300, gop, 300));
    expect(raw.mostDecoders).toBeLessThanOrEqual(2);

    // As a 1080p export has room for, by frames: the video itself is small.
    const size = 144 * 80 * 1.5;
    const tight = await readBackwards(page, { kind: "raw", fps: FPS, limit: 102 * size });
    expect(tight?.numbers).toEqual(downFrom(300));
    expect(tight?.mostHeld).toBeLessThanOrEqual(102 * size);
    expect(tight?.decoded).toBeLessThanOrEqual(mostDecoded(300, gop, 100));

    const picture = await readBackwards(page, {
      kind: "picture",
      fps: FPS,
      room: { width: 72, height: 40 },
    });
    expect(picture?.numbers).toEqual(downFrom(300));

    // Of a video this small, frames that are in memory stay as they are.
    const preview = await readBackwards(page, { kind: "preview", fps: FPS });
    expect(preview?.numbers).toEqual(downFrom(300));
  });

  test(`copies of ${name} look the same, and the decoder goes on while all of them stay`, async ({
    page,
  }) => {
    await open(page, name);
    for (const kind of ["raw", "picture"] as const) {
      const compared = await page.evaluate(async (how) => {
        const { aqReverseLab, file } = window as unknown as Lab & { file: Blob };
        return (await aqReverseLab()).compareCopies(file, how);
      }, kind);
      test.skip(!compared, "This browser does not decode it");
      expect(compared?.numbers).toEqual(downFrom(300).toReversed());
      expect(compared?.largest).toBe(0);
    }
  });
}

test("keeps to its memory with 4K, and decodes no more than it has to", async ({ page }) => {
  test.setTimeout(180_000);
  await open(page, "h264-4k.mp4");
  const raw = await readBackwards(page, { kind: "raw", fps: FPS });
  test.skip(!raw, "This browser does not decode it");
  if (!raw) return;
  expect(raw.numbers).toEqual(downFrom(130));
  expect(raw.mostHeld).toBeLessThanOrEqual(512 * 1024 * 1024);
  // It uses what it may.
  expect(raw.mostHeld).toBeGreaterThan(400 * 1024 * 1024);
  const block = Math.floor((512 * 1024 * 1024) / (3840 * 2160 * 1.5)) - 2;
  expect(raw.decoded).toBeLessThanOrEqual(mostDecoded(130, 60, block));

  const preview = await readBackwards(page, {
    kind: "preview",
    fps: FPS,
    room: { width: 1280, height: 720 },
  });
  expect(preview?.numbers).toEqual(downFrom(130));
  expect(preview?.mostHeld).toBeLessThanOrEqual(256 * 1024 * 1024);
});

for (const kind of ["raw", "picture"] as const) {
  test(`gives every ${kind} copy back when it is left in the middle, however often`, async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await open(page, "h264-1080p.mp4");
    const browser = await page.context().browser()?.newBrowserCDPSession();
    if (!browser) throw new Error("No browser");
    const collect = await page.context().newCDPSession(page);
    /** What all processes of the browser have in memory, in MB. */
    const memory = async () => {
      await collect.send("HeapProfiler.collectGarbage");
      await page.waitForTimeout(500);
      const { processInfo } = await browser.send("SystemInfo.getProcessInfo");
      return processInfo.reduce((sum, { id }) => {
        const status = readFileSync(`/proc/${id}/status`, "utf8");
        return sum + Number(/RssAnon:\s+(\d+)/.exec(status)?.[1] ?? 0) / 1024;
      }, 0);
    };
    const comeAndGo = (rounds: number) =>
      page.evaluate(
        async ([how, count]) => {
          const { aqReverseLab, file } = window as unknown as Lab & { file: Blob };
          return (await aqReverseLab()).comeAndGo(file, how, count);
        },
        [kind, rounds] as const,
      );
    const warm = await comeAndGo(20);
    test.skip(!warm, "This browser does not decode it");
    const before = await memory();
    expect(await comeAndGo(60)).toEqual({ held: 0, wrong: 0, open: 0 });
    // A single frame that stayed each time would be 120 MB and more.
    const grown = (await memory()) - before;
    test.info().annotations.push({ type: "memory", description: `${grown.toFixed(0)} MB more` });
    expect(grown).toBeLessThan(80);
  });
}

for (const [name, rate] of [
  ["sweep-aac.m4a", 48_000],
  ["sweep-opus.ogg", 48_000],
  ["sweep.flac", 44_100],
  // These count from where the decoder starts, or in milliseconds, or both: see `engine/place.ts`.
  ["sweep-vorbis.ogg", 44_100],
  ["sweep-vorbis.webm", 48_000],
  ["sweep-opus.webm", 48_000],
  ["sweep-aac.mkv", 48_000],
  ["sweep-flac.mkv", 44_100],
] as const) {
  test(`gives the samples of ${name} backwards`, async ({ page }) => {
    await open(page, name, new URL("./fixtures/", import.meta.url));
    const compared = await page.evaluate(
      async ([hertz]) => {
        const { aqReverseLab, file } = window as unknown as Lab & { file: Blob };
        return (await aqReverseLab()).compareSound(file, hertz, 6.3);
      },
      [rate] as const,
    );
    expect(compared.peak).toBeGreaterThan(0.2);
    expect(compared.given).toBeGreaterThan(compared.count * 0.98);
    // Where a block starts in the file, the decoder starts: that must not be heard.
    expect(compared.largest).toBeLessThan(1e-4);
    // Some values of AAC depend on more than the packet before. Out of place it is a hundred times as much.
    expect(compared.middle).toBeLessThan(1e-3);
  });
}
