import type { Page } from "@playwright/test";
import { opusFile } from "./opus-support.ts";
import { hashOf } from "./proxy-support.ts";
import { folderOf, open } from "./speed-support.ts";
import { chooseLayout, content, expect } from "./support.ts";

/** Playing sound on a page that draws slowly, and what the meters show meanwhile. */

interface Song {
  readonly seconds: number;
  readonly speed?: number;
  /** Whether it gets higher as it gets faster, as a tape does. */
  readonly tape?: boolean;
  /** Cut into clips of so many seconds, one right after the other. */
  readonly cut?: number;
}

/** Opens a project with a compressed sound of so many seconds, a steady tone, next to the mixer. */
export async function openSong(
  page: Page,
  { seconds, speed = 1, tape = false, cut = seconds }: Song,
): Promise<void> {
  const song = await opusFile(page, seconds);
  const folder = folderOf({
    clips: [],
    sound: Array.from({ length: seconds / cut }, (_, index) => ({
      id: `song${index}`,
      start: `${index * cut}`,
      duration: `${cut}`,
      offset: `${index * cut}`,
      source: { kind: "audio", media: { asset: "song" } },
      ...(tape && { properties: { "audio.preservePitch": false } }),
    })),
    assets: {
      song: {
        name: "歌.webm",
        kind: "audio",
        path: "assets/song.webm",
        storage: "git",
        hash: hashOf(song),
        info: { duration: `${seconds}` },
      },
    },
    files: { "assets/song.webm": song },
    seconds,
    speed,
  });
  await open(page, folder);
  await chooseLayout(page, "音频");
  await expect(content(page, "mixer")).toBeVisible();
}

export interface Heard {
  /** From the press of the button to the first level, in milliseconds. */
  readonly first: number;
  /** How many frames were drawn from the first level on, and in how many there was no sound. */
  readonly frames: number;
  readonly empty: number;
}

/**
 * Plays for so many seconds while the page is busy for `busy` milliseconds in every frame, and looks
 * at the meter of the track in each of them. `keys` are what starts it, instead of the button.
 */
export async function playBusy(
  page: Page,
  busy: number,
  seconds: number,
  keys: readonly string[] = [],
): Promise<Heard> {
  const button = (name: string) =>
    content(page, "preview").getByRole("button", { name, exact: true });
  await button("播放").evaluate(
    (play: HTMLElement, options) => {
      const seen: { readonly at: number; readonly level: number }[] = [];
      const began = performance.now();
      const step = () => {
        const until = performance.now() + options.busy;
        while (performance.now() < until);
        const meter = document.querySelector(`[role="img"][aria-label="${options.name}"]`);
        const at = performance.now() - began;
        seen.push({ at, level: Number(meter?.getAttribute("data-level") || -Infinity) });
        if (at < options.seconds * 1000) requestAnimationFrame(step);
        else Object.assign(window, { aqSeen: seen });
      };
      requestAnimationFrame(step);
      if (options.isButton) play.click();
    },
    { busy, seconds, name: "音频 1 电平", isButton: keys.length === 0 },
  );
  for (const key of keys) await page.keyboard.press(key);
  const seen = await page.waitForFunction(
    () => (window as unknown as { aqSeen?: { at: number; level: number }[] }).aqSeen,
    undefined,
    { timeout: seconds * 1000 + 30_000 },
  );
  const levels = (await seen.jsonValue()) ?? [];
  await page.evaluate(() => Object.assign(window, { aqSeen: undefined }));
  await button("暂停").click();
  const isHeard = ({ level }: { level: number }) => level > -30;
  const first = levels.findIndex(isHeard);
  const from = first < 0 ? levels : levels.slice(first);
  return {
    first: levels[first]?.at ?? Number.POSITIVE_INFINITY,
    frames: from.length,
    empty: from.filter((each) => !isHeard(each)).length,
  };
}
