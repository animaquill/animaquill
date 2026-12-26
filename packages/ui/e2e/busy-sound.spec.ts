import { readFileSync } from "node:fs";
import type { Page, Route } from "@playwright/test";
import type { DecodedChunk } from "../../audio/src/index.ts";
import type { Decoder } from "../../audio/src/time/reader-port.ts";
import { openSong, playBusy } from "./busy-support.ts";
import { content, devPageOnly, expect, test } from "./support.ts";

/**
 * Sound goes on while the page draws slowly: what plays is decoded in a worker. On the page a
 * decoder gave 20 milliseconds of sound a frame, and what was ready ahead was over in a second.
 */

test.use({ withProject: false });
test.describe.configure({ timeout: 120_000 });

/** Work in every frame, as scenes make it on a computer without a graphics card. */
const SLOW_MS = 50;
/**
 * What changes the speed in the same pitch was in a worker before, and gave a fifth of a second for
 * each message: that lasts until a page draws only four or five times a second.
 */
const VERY_SLOW_MS = 200;
/** Two pictures a second. */
const SLOWEST_MS = 500;

for (const { name, busy, silent, keys, ...song } of [
  { name: "a compressed sound", busy: SLOW_MS, silent: 0 },
  { name: "one that is faster and higher", busy: SLOW_MS, silent: 0, speed: 1.25, tape: true },
  // It takes a moment to get ahead of a page like this.
  { name: "one that is faster in the same pitch", busy: VERY_SLOW_MS, silent: 0.2, speed: 1.25 },
  { name: "a compressed sound at two pictures a second", busy: SLOWEST_MS, silent: 0.1 },
  {
    name: "one cut into short pieces at two pictures a second",
    busy: SLOWEST_MS,
    silent: 0.1,
    cut: 2,
  },
  {
    name: "one that is backwards, twice as fast",
    busy: VERY_SLOW_MS,
    silent: 0.2,
    keys: ["j", "j"],
  },
]) {
  test(`${name} plays on while the page is busy`, async ({ page }) => {
    const seconds = 11;
    await openSong(page, { seconds: 2 * seconds + 5, ...song });
    if (keys) await page.keyboard.press("End");
    const heard = await playBusy(page, busy, seconds, keys);
    console.log(`${name}, busy ${busy} ms a frame:`, JSON.stringify(heard));
    // Most of the time it was heard, and from then on it was not gone again.
    expect(heard.first).toBeLessThan(8000);
    expect(heard.frames).toBeGreaterThan(5);
    expect(heard.empty / heard.frames).toBeLessThanOrEqual(silent);
  });
}

test.describe("the worker", () => {
  devPageOnly("window.aqDecoder");

  interface Lab {
    aqAudio: () => Promise<typeof import("../../audio/src/index.ts")>;
    aqDecoder: () => Decoder | undefined;
  }

  test("gives the samples that the page decodes itself, each in its place", async ({ page }) => {
    await page.goto("/");
    await page.waitForFunction(() => (window as unknown as Partial<Lab>).aqDecoder?.());
    for (const name of [
      "sweep-aac.m4a",
      "sweep-opus.ogg",
      "sweep-opus.webm",
      "sweep-vorbis.ogg",
      "sweep.flac",
      "tone.mp3",
      "interview.mp4",
    ]) {
      const base64 = readFileSync(new URL(`fixtures/${name}`, import.meta.url)).toString("base64");
      const compared = await page.evaluate(async (data) => {
        const lab = window as unknown as Lab;
        const { readSamples } = await lab.aqAudio();
        const decoder = lab.aqDecoder();
        if (!decoder) throw new Error("No worker");
        const file = new Blob([Uint8Array.from(atob(data), (each) => each.charCodeAt(0))]);
        const all = async (chunks: AsyncIterable<DecodedChunk>) => {
          const read: DecodedChunk[] = [];
          for await (const chunk of chunks) read.push(chunk);
          return read;
        };
        const lengthOf = ({ channels }: DecodedChunk) => channels[0]?.length ?? 0;
        let differ = 0;
        let samples = 0;
        const counts: [number, number][] = [];
        for (const from of [0, 0.777]) {
          const here = await all(readSamples(file, from, 1e6));
          const there = await all(decoder.read(file, from, 1e6));
          counts.push([here.length, there.length]);
          let index = 0;
          let at = 0;
          for (const chunk of here) {
            const other = there[index];
            if (
              !other ||
              other.start + at !== chunk.start ||
              other.rate !== chunk.rate ||
              other.channels.length !== chunk.channels.length
            ) {
              differ += 1;
              break;
            }
            for (const [channel, values] of chunk.channels.entries()) {
              samples += values.length;
              for (const [frame, value] of values.entries()) {
                if (other.channels[channel]?.[at + frame] !== value) differ += 1;
              }
            }
            at += lengthOf(chunk);
            if (at === lengthOf(other)) {
              index += 1;
              at = 0;
            }
          }
          if (index !== there.length || at !== 0) differ += 1;
        }
        return { differ, samples, counts };
      }, base64);
      console.log(name, JSON.stringify(compared));
      expect(compared.samples, name).toBeGreaterThan(0);
      expect(compared.differ, name).toBe(0);
    }
  });
});

/**
 * What a page does when a worker is missing: it decodes itself, however long that takes here. So
 * this looks at what goes to the mixer, and not at whether it came in time.
 */
test.describe("without a worker", () => {
  interface Sent {
    /** The frames of the file that went to the mixer, from one up to another, piece by piece. */
    readonly aqSent: [number, number][];
    readonly aqBreakDown: () => void;
  }

  /** Notes what goes to the mixer, and lets a test break down the worker with this file. */
  const watch = (page: Page, worker: string) =>
    page.addInitScript((name) => {
      const aqSent: [number, number][] = [];
      Object.assign(window, { aqSent });
      const { postMessage } = MessagePort.prototype;
      MessagePort.prototype.postMessage = function post(this: MessagePort, ...sent: unknown[]) {
        const message = sent[0] as { kind?: string; start: number; channels: Float32Array[] };
        if (message?.kind === "chunk") {
          aqSent.push([message.start, message.start + (message.channels[0]?.length ?? 0)]);
        }
        Reflect.apply(postMessage, this, sent);
      };
      const Real = Worker;
      window.Worker = class extends Real {
        constructor(url: string | URL, options?: WorkerOptions) {
          super(url, options);
          if (!`${url}`.includes(name) || "aqBreakDown" in window) return;
          // As when what runs in it throws.
          const aqBreakDown = () =>
            this.dispatchEvent(new ErrorEvent("error", { message: "broke down" }));
          Object.assign(window, { aqBreakDown });
        }
      };
    }, worker);

  const play = (page: Page) =>
    content(page, "preview").getByRole("button", { name: "播放", exact: true }).click();
  const sent = (page: Page) => page.evaluate(() => (window as unknown as Sent).aqSent);
  const secondsSent = async (page: Page) => ((await sent(page)).at(-1)?.[1] ?? 0) / 48_000;
  /** Each piece begins where the one before it ends. */
  const isWhole = (pieces: readonly (readonly [number, number])[]) =>
    pieces.every(([start], index) => index === 0 || start === pieces[index - 1]?.[1]);

  for (const { what, answer } of [
    { what: "does not start", answer: (route: Route) => route.abort() },
    // As on a network that takes long for its file.
    { what: "is not there yet", answer: () => undefined },
  ]) {
    test(`sound plays where the one that decodes ${what}`, async ({ page, problems }) => {
      await page.route(/decode-worker/, answer);
      await watch(page, "decode-worker");
      await openSong(page, { seconds: 10 });
      await play(page);
      await expect.poll(() => secondsSent(page), { timeout: 30_000 }).toBeGreaterThan(3);
      expect(isWhole(await sent(page))).toBe(true);
      const others = problems.filter(
        (each) => !/Failed to load resource.*decode-worker/.test(each),
      );
      problems.splice(0, problems.length, ...others);
    });
  }

  for (const [worker, speed] of [
    ["decode-worker", 1],
    ["stretch-worker", 1.25],
  ] as const) {
    test(`sound that plays goes on when ${worker} breaks down`, async ({ page }) => {
      await watch(page, worker);
      await openSong(page, { seconds: 20, speed });
      await play(page);
      await expect.poll(() => secondsSent(page), { timeout: 30_000 }).toBeGreaterThan(1.5);
      const before = await page.evaluate(() => {
        const { aqBreakDown, aqSent } = window as unknown as Sent;
        aqBreakDown();
        return (aqSent.at(-1)?.[1] ?? 0) / 48_000;
      });
      await expect.poll(() => secondsSent(page), { timeout: 60_000 }).toBeGreaterThan(before + 3);
      expect(isWhole(await sent(page))).toBe(true);
    });
  }
});
