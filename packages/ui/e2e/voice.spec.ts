import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { orderedTracks, type ProjectState } from "@animaquill/core";
import { parseTime, toSeconds } from "@animaquill/schema";
import type { Page } from "@playwright/test";
import {
  agreeToCode,
  exampleProject,
  installChosen,
  privateText,
  putPrivate,
} from "./folder-support.ts";
import {
  chooseLayout,
  content,
  devPageOnly,
  expect,
  group,
  showTab,
  test,
  waitSaved,
} from "./support.ts";

/**
 * Recording a voice, with the microphone that Chrome has for tests: it plays a file over and over.
 * What comes out is compared with that file, and with the moment it was heard.
 */

devPageOnly("window.aqState");
test.describe.configure({ timeout: 120_000 });

const RATE = 48_000;
const SETTINGS = "aq-offline-animaquill.voice";

/** Bursts of noise, each unlike all others, so that any part of it is found again for sure. */
function speech(seconds: number): Float32Array {
  let seed = 7;
  const random = () => (seed = (seed * 16_807) % 2_147_483_647) / 2_147_483_647;
  const samples = new Float32Array(seconds * RATE);
  let at = 0;
  let last = 0;
  while (at < samples.length) {
    const length = Math.round((0.06 + random() * 0.2) * RATE);
    const loud = 0.1 + random() * 0.35;
    for (let index = 0; index < length && at < samples.length; index += 1, at += 1) {
      last = last * 0.92 + (random() * 2 - 1) * 0.4;
      samples[at] = last * loud * Math.sin((Math.PI * index) / length) * 2;
    }
    at += Math.round((0.02 + random() * 0.08) * RATE);
  }
  const peak = samples.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
  return samples.map((value) => (value / peak) * 0.6);
}

function wavOf(samples: Float32Array): Buffer {
  const file = Buffer.alloc(44 + samples.length * 2);
  file.write("RIFF", 0, "ascii");
  file.writeUInt32LE(36 + samples.length * 2, 4);
  file.write("WAVEfmt ", 8, "ascii");
  file.writeUInt32LE(16, 16);
  file.writeUInt16LE(1, 20);
  file.writeUInt16LE(1, 22);
  file.writeUInt32LE(RATE, 24);
  file.writeUInt32LE(RATE * 2, 28);
  file.writeUInt16LE(2, 32);
  file.writeUInt16LE(16, 34);
  file.write("data", 36, "ascii");
  file.writeUInt32LE(samples.length * 2, 40);
  for (const [index, sample] of samples.entries())
    file.writeInt16LE(Math.round(sample * 32_767), 44 + index * 2);
  return file;
}

const SPOKEN = speech(10);
const spokenFile = join(mkdtempSync(join(tmpdir(), "animaquill-voice-")), "spoken.wav");
writeFileSync(spokenFile, wavOf(SPOKEN));

test.use({
  permissions: ["microphone"],
  launchOptions: {
    ignoreDefaultArgs: ["--hide-scrollbars"],
    args: [
      "--site-per-process",
      "--use-fake-device-for-media-stream",
      // The browser that comes with Playwright has nobody to ask, and without this no microphone.
      "--use-fake-ui-for-media-stream",
      `--use-file-for-fake-audio-capture=${spokenFile}`,
    ],
    ...(process.env["AQ_CHROME"] && { executablePath: process.env["AQ_CHROME"] }),
  },
});

const preview = (page: Page) => content(page, "preview");
const bar = (page: Page) => page.getByRole("region", { name: "录音", exact: true });
const time = (page: Page) => bar(page).getByTestId("voice-time");
const timecode = (page: Page) => preview(page).locator("output");

/** Frames of a thirtieth have no decimals: projects have those as fractions. */
const secondsOf = (text: string) => toSeconds(parseTime(text));

const stateOf = (page: Page) =>
  page.evaluate(() => (window as unknown as { aqState(): ProjectState }).aqState());

const execute = (page: Page, type: string, params: object) =>
  page.evaluate(
    (call) =>
      (window as unknown as { aqExecute(call: object): { ok: boolean } }).aqExecute(call).ok,
    { type, params },
  );

/** The clips with a recorded voice: on which track, from where, how long, and of which asset. */
async function voices(page: Page) {
  const { timelines, assets } = await stateOf(page);
  const [main] = Object.values(timelines);
  if (!main) throw new Error("no timeline");
  return orderedTracks(main).flatMap((track) =>
    Object.values(main.clips).flatMap((clip) => {
      if (clip.track !== track.id) return [];
      const { asset } = (clip.source as { media?: { asset?: string } }).media ?? {};
      const known = asset === undefined ? undefined : assets?.[asset];
      if (asset === undefined || !known?.name?.startsWith("录音")) return [];
      const [start, duration] = [clip.start, clip.duration].map(secondsOf);
      return [{ track: track.name ?? track.id, start, duration, asset }];
    }),
  );
}

/** The samples of the file of an asset, which has to be one channel in 24 bits. */
async function samplesOf(page: Page, asset: string): Promise<Float32Array> {
  const text = await page.evaluate(async (id) => {
    const { aqFileOf } = window as unknown as { aqFileOf(id: string): Promise<string> };
    const bytes = new Uint8Array(await (await fetch(await aqFileOf(id))).arrayBuffer());
    let binary = "";
    for (let at = 0; at < bytes.length; at += 32_768)
      binary += String.fromCharCode(...bytes.subarray(at, at + 32_768));
    return btoa(binary);
  }, asset);
  const file = Buffer.from(text, "base64");
  expect([file.readUInt16LE(20), file.readUInt16LE(22), file.readUInt16LE(34)]).toEqual([1, 1, 24]);
  expect(file.readUInt32LE(24)).toBe(RATE);
  const count = Math.floor(file.readUInt32LE(40) / 3);
  return Float32Array.from({ length: count }, (_, at) => file.readIntLE(44 + at * 3, 3) / 2 ** 23);
}

/**
 * Where in `source` a piece of a recording is, and how alike the two are there, up to 1: anywhere,
 * or not far from where it should be. The source goes round, as the microphone does with its file.
 */
function placeOf(piece: Float32Array, source: Float32Array, near?: number) {
  const { length } = piece;
  const from = near === undefined ? 0 : (near + source.length - NEAR) % source.length;
  const steps = near === undefined ? source.length : NEAR * 2;
  // All of it that counts in one stretch: going round for each sample takes minutes.
  const stretch = Float32Array.from(
    { length: steps + length },
    (_, index) => source[(from + index) % source.length] as number,
  );
  /** How alike they are from a step on, by every so many samples. */
  const alikeAt = (step: number, every: number) => {
    let [match, own, theirs] = [0, 0, 0];
    for (let index = 0; index < length; index += every) {
      const [mine, other] = [piece[index] as number, stretch[step + index] as number];
      match += mine * other;
      own += mine * mine;
      theirs += other * other;
    }
    return match / Math.sqrt(own * theirs || 1);
  };
  const best = (first: number, last: number, pace: number, every: number) => {
    let found = { step: first, alike: -1 };
    for (let step = Math.max(first, 0); step <= Math.min(last, steps); step += pace) {
      const alike = alikeAt(step, every);
      if (alike > found.alike) found = { step, alike };
    }
    return found;
  };
  // The voice has no high notes: a few of its samples find about where it is, and all of them where.
  const about = best(0, steps, 4, 12).step;
  const { step, alike } = best(about - 6, about + 6, 1, 1);
  return { at: near === undefined ? step : near - NEAR + step, alike };
}
const NEAR = 4800;
const PIECE = 2400;

/**
 * Where in `source` each part of a recording is, one after another, and which part of them that
 * is. Parts where nobody speaks say nothing, and neither do the ones with a gap in them.
 */
function placesOf(samples: Float32Array, source: Float32Array) {
  const loud: number[] = [];
  for (let at = 0; at + PIECE <= samples.length; at += PIECE) {
    const piece = samples.subarray(at, at + PIECE);
    if (Math.sqrt(piece.reduce((sum, value) => sum + value ** 2, 0) / PIECE) > 0.03) loud.push(at);
  }
  // Every half second has some of it.
  expect(loud.length).toBeGreaterThan(samples.length / RATE / 0.5);
  const places: { at: number; place: number }[] = [];
  let missed = 0;
  for (const at of loud) {
    const last = places.at(-1);
    // Not around there for a while: it is somewhere else, after a long gap.
    const near = missed < 3 ? last && last.place + at - last.at : undefined;
    const { at: place, alike } = placeOf(samples.subarray(at, at + PIECE), source, near);
    const isThere = alike > 0.98;
    if (isThere) places.push({ at, place });
    missed = isThere ? 0 : missed + 1;
  }
  return { places, share: places.length / loud.length };
}

/**
 * A recording is what was spoken, from its start to its end. On a busy computer the microphone of
 * the tests is late now and then, and then there is a gap in it.
 */
function expectSpoken(samples: Float32Array) {
  const { places, share } = placesOf(samples, SPOKEN);
  expect(share).toBeGreaterThan(0.6);
  expect(places.at(-1)?.at).toBeGreaterThan(samples.length - RATE / 2);
}

/** Some of what the microphone gave: when, by its clock, and when the page got it, by its own. */
interface Heard {
  readonly time: number;
  readonly now: number;
  readonly rate: number;
  readonly samples: number[];
}

/**
 * Keeps what the microphone gives, next to the editor, with the moment of each bit, and how the
 * clock of the speakers goes.
 */
const listenIn = (page: Page) =>
  page.addInitScript(() => {
    if (window !== window.top) return;
    const heard: Heard[] = [];
    // How far the clock of what plays is behind that of the computer, again and again.
    const behind: { now: number; by: number }[] = [];
    Object.assign(window, { aqHeard: heard, aqBehind: behind });
    window.AudioContext = class extends AudioContext {
      constructor(options?: AudioContextOptions) {
        super(options);
        setInterval(() => {
          const now = performance.now() / 1000;
          behind.push({ now, by: now - this.currentTime });
        }, 5);
      }
    };
    const { mediaDevices } = navigator;
    const ask = mediaDevices.getUserMedia.bind(mediaDevices);
    interface Data {
      readonly timestamp: number;
      readonly numberOfFrames: number;
      readonly sampleRate: number;
      copyTo(target: Float32Array, options: object): void;
      close(): void;
    }
    const Processor = (window as unknown as Record<string, unknown>)[
      "MediaStreamTrackProcessor"
    ] as new (init: object) => { readonly readable: ReadableStream<Data> };
    mediaDevices.getUserMedia = async (constraints) => {
      const stream = await ask(constraints);
      const track = stream.getAudioTracks()[0]?.clone();
      const reader = new Processor({ track, maxBufferSize: 500 }).readable.getReader();
      const read = async (): Promise<void> => {
        const { value, done } = await reader.read();
        if (done) return;
        const samples = new Float32Array(value.numberOfFrames);
        value.copyTo(samples, { planeIndex: 0, format: "f32-planar" });
        heard.push({
          time: value.timestamp / 1e6,
          now: performance.now() / 1000,
          rate: value.sampleRate,
          samples: [...samples],
        });
        value.close();
        return read();
      };
      void read();
      return stream;
    };
  });

/** The same sound at the rate of recordings: the microphone has one of its own. */
function resampled(samples: Float32Array, rate: number): Float32Array {
  const REACH = 16;
  return Float32Array.from({ length: Math.floor((samples.length * RATE) / rate) }, (_, index) => {
    const at = (index * rate) / RATE;
    let sum = 0;
    for (let from = Math.floor(at) - REACH + 1; from <= at + REACH; from += 1) {
      const away = Math.PI * (at - from);
      const weight = away === 0 ? 1 : Math.sin(away) / away;
      sum += (samples[from] ?? 0) * weight * (0.5 + 0.5 * Math.cos(away / REACH));
    }
    return sum;
  });
}

/**
 * By how much each part of a recording is not at the moment it came out of the microphone, in
 * seconds, for the longest while in which there is an answer. The microphone and the speakers of
 * the tests are programs, which leave out moments while the computer is busy, each on its own.
 * Nothing when that happened all the time.
 */
async function offMoments(page: Page, samples: Float32Array): Promise<number[]> {
  const { heard, behind, sound } = await page.evaluate(() => {
    const { aqHeard, aqBehind } = window as unknown as {
      aqHeard: Heard[];
      aqBehind: { now: number; by: number }[];
    };
    // As text, all in one: a list of numbers takes longer to get here than to record.
    const bytes = new Uint8Array(Float32Array.from(aqHeard.flatMap((bit) => bit.samples)).buffer);
    let binary = "";
    for (let at = 0; at < bytes.length; at += 32_768)
      binary += String.fromCharCode(...bytes.subarray(at, at + 32_768));
    return {
      heard: aqHeard.map(({ samples: some, ...bit }) => ({ ...bit, length: some.length })),
      behind: aqBehind,
      sound: btoa(binary),
    };
  });
  const given = new Float32Array(Uint8Array.from(Buffer.from(sound, "base64")).buffer);
  const { rate, time: beginning } = heard[0] as Omit<Heard, "samples">;
  // Each where it belongs by its time, one right after another unless something is missing.
  let next = 0;
  let missing = 0;
  let taken = 0;
  const bits = heard.map((bit) => {
    const start = Math.round((bit.time - beginning) * rate);
    if (Math.abs(start - next) > rate * 0.003) {
      missing += start - next;
      next = start;
    }
    next += bit.length;
    taken += bit.length;
    return {
      ...bit,
      some: given.subarray(taken - bit.length, taken),
      start: next - bit.length,
      missing: missing / rate,
    };
  });
  const all = new Float32Array(next);
  for (const { start, some } of bits) all.set(some, start);
  const source = resampled(all, rate);
  const places = placesOf(samples, source).places.map(({ at, place }) => ({
    at: at / RATE,
    moment: beginning + place / RATE,
  }));

  const least = (values: readonly number[]) => values.reduce((a, b) => Math.min(a, b), Infinity);
  // The clock of the page, as that of the microphone.
  const apart = least(bits.map(({ now, time: moment }) => now - moment));
  const WINDOW = 0.1;
  const steady = { from: 0, to: 0 };
  let since = { from: 0, late: Number.NaN, by: Number.NaN };
  const end = places.at(-1)?.moment as number;
  for (let from = places[0]?.moment as number; from + WINDOW <= end; from += WINDOW) {
    const within = (moment: number) => moment >= from && moment < from + WINDOW;
    const late = least(bits.filter((bit) => within(bit.time)).map((bit) => bit.missing));
    // It goes in steps of a hundredth of a second, and this is where they are.
    const by = least(behind.filter(({ now }) => within(now - apart)).map((each) => each.by));
    const goesOn = Math.abs(late - since.late) < 0.005 && Math.abs(by - since.by) < 0.006;
    if (!goesOn) since = { from, late, by };
    if (from + WINDOW - since.from > steady.to - steady.from)
      Object.assign(steady, { from: since.from, to: from + WINDOW });
  }
  if (steady.to - steady.from < 0.6) return [];

  // What is on its way when it gets busy comes out late.
  const lags = places
    .filter(({ moment }) => moment > steady.from + 0.1 && moment < steady.to - 0.15)
    .map(({ at, moment }) => at - moment);
  if (lags.length < 3) return [];
  const usual = lags.toSorted((a, b) => a - b)[Math.floor(lags.length / 2)] as number;
  return lags.map((lag) => lag - usual);
}

/** How people have it set up, before the editor reads that. */
const settle = (page: Page, settings: object) =>
  page.evaluate(
    ([key, value]) => localStorage.setItem(key as string, value as string),
    [
      SETTINGS,
      JSON.stringify({ version: 1, noiseSuppression: false, countdown: false, ...settings }),
    ],
  );

/** With recording set up like that, and the bar open. */
async function openBar(page: Page, settings: object = {}) {
  await waitSaved(page);
  await settle(page, settings);
  await page.reload();
  await expect(preview(page).getByRole("button", { name: "播放", exact: true })).toBeVisible();
  await showTab(page, "timeline");
  await page.keyboard.press("r");
  await expect(bar(page).getByRole("button", { name: "开始录音" })).not.toHaveAttribute(
    "aria-disabled",
  );
  await expect(bar(page).getByRole("meter")).toBeVisible();
}

const isPast = (page: Page, seconds: number) =>
  expect
    .poll(
      async () => {
        const [minutes = 0, rest = 0] = ((await time(page).textContent()) ?? "")
          .split(":")
          .map(Number);
        return minutes * 60 + rest;
      },
      // It takes as long as that itself, and longer where the sound cannot keep up.
      { timeout: seconds * 2000 + 5000 },
    )
    .toBeGreaterThanOrEqual(seconds);

/** Makes the timeline ten seconds long, whatever is on it: one with nothing on it has no length. */
async function tenSeconds(page: Page) {
  const main = (await stateOf(page)).timelines["main"];
  const [section] = Object.keys(main?.sections ?? {});
  expect(await execute(page, "section.update", { timeline: "main", section, duration: "10" })).toBe(
    true,
  );
}

/** The playhead goes to the start, with the key for it: the timeline has that. */
async function goToStart(page: Page) {
  await content(page, "timeline").getByRole("group", { name: "时间轴", exact: true }).focus();
  await page.keyboard.press("Home");
  await expect(timecode(page)).toHaveText("0:00/00");
}

/** Starts, waits as long, and stops with the space bar. */
async function record(page: Page, seconds: number) {
  await page.keyboard.press("r");
  await expect(bar(page).getByRole("button", { name: "停止录音" })).toBeVisible();
  await isPast(page, seconds);
  await page.keyboard.press("Space");
  await expect(bar(page).getByRole("button", { name: "开始录音" })).not.toHaveAttribute(
    "aria-disabled",
  );
}

/** The samples of the one voice there is, which starts with the timeline and is as long as it says. */
async function theVoice(page: Page) {
  const [voice, ...others] = await voices(page);
  expect(others).toEqual([]);
  expect(voice?.start).toBe(0);
  expect(voice?.duration).toBeGreaterThan(2.9);
  const samples = await samplesOf(page, voice?.asset as string);
  expect(samples.length / RATE).toBeGreaterThanOrEqual(voice?.duration as number);
  expect(samples.length / RATE).toBeLessThan((voice?.duration as number) + 0.05);
  return samples;
}

test("what is said goes on the timeline from the playhead on, sample by sample", async ({
  page,
}) => {
  await openBar(page);
  await record(page, 3);
  const samples = await theVoice(page);
  expectSpoken(samples);

  // It is an asset like any other, and one step to undo.
  await showTab(page, "assets");
  await expect(
    content(page, "assets")
      .getByText(/^录音 \d{4}-\d\d-\d\d/)
      .first(),
  ).toBeVisible();
  await showTab(page, "timeline");
  await page.keyboard.press("Control+z");
  expect(await voices(page)).toEqual([]);
  expect(Object.keys((await stateOf(page)).assets ?? {})).toEqual([]);
  await expect(timecode(page)).toHaveText("0:00/00");
});

test("everything in a recording is at the moment it was said", async ({ page }) => {
  // A busy computer needs a few tries, and a try that took too long is no answer at all.
  test.setTimeout(240_000);
  // The less there is to draw, the better the microphone and the speakers of the tests keep time.
  await page.setViewportSize({ width: 900, height: 600 });
  await listenIn(page);
  await openBar(page);
  // Of as many recordings as it takes: on a busy computer each has a short while that says something.
  const off: number[] = [];
  const end = Date.now() + 120_000;
  while (off.length < 6 && Date.now() < end) {
    await goToStart(page);
    await page.evaluate(() => {
      const kept = window as unknown as { aqHeard: unknown[]; aqBehind: unknown[] };
      kept.aqHeard.length = 0;
      kept.aqBehind.length = 0;
    });
    await record(page, 3);
    off.push(...(await offMoments(page, await theVoice(page))));
    await page.keyboard.press("Control+z");
  }
  test.skip(
    off.length < 6,
    "The computer is too busy for the microphone of the tests to keep time",
  );
  test.info().annotations.push({
    type: "off by milliseconds",
    description: off.map((each) => (each * 1000).toFixed(1)).join(" "),
  });
  expect(Math.max(...off.map(Math.abs))).toBeLessThanOrEqual(0.02);
});

/**
 * What the editor plays goes into its microphone, as it would through the air: as much later as the
 * speakers and the microphone say that they take, and `late` more, which they do not say.
 */
const throughTheAir = (page: Page, late: number) =>
  page.addInitScript((more) => {
    if (window !== window.top) return;
    let air: {
      context: AudioContext;
      delay: DelayNode;
      microphone: MediaStreamAudioDestinationNode;
    };
    const connect = AudioNode.prototype.connect as (
      this: AudioNode,
      target: AudioNode,
      ...rest: number[]
    ) => AudioNode;
    // The one that plays is made first: nothing in the page listens before that.
    window.AudioContext = class extends AudioContext {
      constructor(options?: AudioContextOptions) {
        super(options);
        const delay = this.createDelay(2);
        const microphone = this.createMediaStreamDestination();
        connect.call(delay, microphone);
        air = { context: this, delay, microphone };
      }
    };
    AudioNode.prototype.connect = function (this: AudioNode, target: AudioNode, ...rest: number[]) {
      if (target === air?.context.destination) connect.call(this, air.delay);
      return connect.call(this, target, ...rest);
    } as typeof AudioNode.prototype.connect;
    navigator.mediaDevices.getUserMedia = async () => {
      const { context, delay, microphone } = air;
      await context.resume();
      const out = context.outputLatency || context.baseLatency;
      delay.delayTime.value = out + 0.01 + context.baseLatency + more / 1000;
      return microphone.stream.clone();
    };
  }, late);

const CLICKS = [0.5, 1.25, 1.75, 2.5];

/** A sound of short clicks at `CLICKS`, on the timeline from the start. */
async function clickTrack(page: Page) {
  const code = `aq.sound(({ frames }) => {
    const samples = new Float32Array(frames);
    for (const at of ${JSON.stringify(CLICKS)})
      for (let index = 0; index < 200; index += 1)
        samples[Math.round(at * ${RATE}) + index] = 0.8 * Math.sin(index / 4) * (1 - index / 200);
    return samples;
  });`;
  const manifest = { name: "节拍", entry: "sound.js", runtime: 1 };
  expect(
    await execute(page, "sound.add", { id: "clicks", manifest, files: { "sound.js": code } }),
  ).toBe(true);
  const { timelines } = await stateOf(page);
  const main = timelines["main"] as NonNullable<(typeof timelines)["main"]>;
  const track = orderedTracks(main).find(({ kind }) => kind === "audio")?.id;
  expect(
    await execute(page, "clip.add", {
      timeline: "main",
      track,
      name: "节拍",
      start: "0",
      duration: "4",
      source: { kind: "sound", sound: "clicks" },
    }),
  ).toBe(true);
}

/** Plays until the clicks are made and come out of the speakers, into the microphone. */
async function hearClicks(page: Page) {
  const silent = bar(page).getByText("没有声音", { exact: true });
  await expect(silent).toBeVisible();
  await expect(async () => {
    await goToStart(page);
    await page.keyboard.press("Space");
    try {
      await expect(silent).toBeHidden({ timeout: 3000 });
    } finally {
      await page.keyboard.press("Space");
    }
  }).toPass({ timeout: 40_000 });
  await goToStart(page);
}

/**
 * By how much each of the clicks in a recording is late, in milliseconds. A busy computer starts
 * playing late, and leaves out the first ones.
 */
const lateClicks = (samples: Float32Array) =>
  CLICKS.flatMap((expected) => {
    const from = Math.max(Math.round((expected - 0.2) * RATE), 0);
    const near = samples.subarray(from, from + Math.round(0.4 * RATE));
    const loudest = near.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
    if (loudest < 0.05) return [];
    const at = (from + near.findIndex((value) => Math.abs(value) > loudest * 0.2)) / RATE;
    return [(at - expected) * 1000];
  });

test.describe("what is said along with what is heard", () => {
  test("lies next to it on the timeline, and measuring makes up for what the system does not say", async ({
    page,
  }) => {
    await throughTheAir(page, 60);
    await clickTrack(page);
    await openBar(page, { hearOthers: true });
    await hearClicks(page);
    await record(page, 3);
    const offBy = async () => {
      const voice = (await voices(page)).at(-1);
      expect(voice?.start).toBe(0);
      const found = lateClicks(await samplesOf(page, voice?.asset as string));
      expect(found.length).toBeGreaterThan(1);
      return found;
    };
    const before = await offBy();
    // As late as nobody told it, and what the browser takes to hand it round here. Nothing drifts.
    for (const off of before) expect(Math.abs(off - 80)).toBeLessThan(30);
    expect(Math.max(...before) - Math.min(...before)).toBeLessThan(3);

    await bar(page).getByRole("button", { name: "录音设置" }).click();
    const options = page.getByRole("dialog", { name: "录音设置" });
    await options.getByRole("button", { name: "自动测" }).click();
    await expect(options.getByText("测好了")).toBeVisible({ timeout: 15_000 });
    const adjust = Number(await options.getByRole("spinbutton", { name: "声音提前" }).inputValue());
    expect(Math.abs(adjust - (before[0] as number))).toBeLessThan(5);
    await page.keyboard.press("Escape");

    await goToStart(page);
    await record(page, 3);
    const after = await offBy();
    for (const off of after) expect(Math.abs(off)).toBeLessThan(5);
  });

  test("the other sounds are off unless people have headphones on", async ({ page }) => {
    await throughTheAir(page, 0);
    await clickTrack(page);
    await openBar(page);
    await hearClicks(page);
    await record(page, 2);
    const samples = await samplesOf(page, (await voices(page))[0]?.asset as string);
    expect(samples.reduce((most, value) => Math.max(most, Math.abs(value)), 0)).toBeLessThan(0.001);
  });
});

test("undoing while it records throws it away, and recording again starts at the same place", async ({
  page,
}) => {
  await tenSeconds(page);
  await openBar(page);
  await goToStart(page);
  for (let step = 0; step < 15; step += 1) await page.keyboard.press("ArrowRight");
  await expect(timecode(page)).toHaveText("0:00/15");
  await page.keyboard.press("r");
  await isPast(page, 1);
  await page.keyboard.press("Control+z");
  await expect(timecode(page)).toHaveText("0:00/15");
  expect(await voices(page)).toEqual([]);

  // Halfway through, and after it.
  await page.keyboard.press("r");
  await isPast(page, 1);
  await bar(page).getByRole("button", { name: "重录" }).click();
  await expect(bar(page).getByRole("button", { name: "停止录音" })).toBeVisible();
  await isPast(page, 2);
  await page.keyboard.press("Space");
  await expect.poll(async () => (await voices(page)).length).toBe(1);
  await page.keyboard.press("Alt+R");
  await expect.poll(async () => (await voices(page)).length).toBe(0);
  await isPast(page, 1);
  await page.keyboard.press("Space");
  await expect.poll(async () => (await voices(page)).length).toBe(1);
  const [voice] = await voices(page);
  expect(voice?.start).toBe(0.5);
  // The one before it is off the timeline, and still among the assets, should it have been better.
  const assets = Object.keys((await stateOf(page)).assets ?? {});
  expect(assets).toHaveLength(2);
  expect(assets).toContain(voice?.asset);
});

test("a long one that was thrown away waits until people say, also for the next page", async ({
  page,
}) => {
  await openBar(page);
  await page.keyboard.press("r");
  await isPast(page, 6);
  await page.keyboard.press("Control+z");
  const dropped = page.getByText(/^刚丢掉的 0:0\d 录音还留着/);
  await expect(dropped).toBeVisible();
  // Longer than what goes by itself stays.
  await page.waitForTimeout(11_000);
  await expect(dropped).toBeVisible();
  expect(await voices(page)).toEqual([]);
  await waitSaved(page);
  await page.reload();
  await expect(page.getByText(/^有一段 0:0\d 的录音还没放进时间轴/)).toBeVisible();
  await page.getByRole("button", { name: "放进时间轴" }).click();
  await expect.poll(async () => (await voices(page)).length).toBe(1);
  expect((await voices(page))[0]?.duration).toBeGreaterThan(5);
});

test("nobody is listened to without seeing it, and doing it over needs a microphone first", async ({
  page,
}) => {
  await page.addInitScript(() => {
    if (window !== window.top) return;
    const tracks: MediaStreamTrack[] = [];
    Object.assign(window, { aqTracks: tracks });
    const { mediaDevices } = navigator;
    const ask = mediaDevices.getUserMedia.bind(mediaDevices);
    mediaDevices.getUserMedia = async (wanted) => {
      const stream = await ask(wanted);
      tracks.push(...stream.getTracks());
      return stream;
    };
  });
  const listening = () =>
    page.evaluate(() => {
      const { aqTracks } = window as unknown as { aqTracks: MediaStreamTrack[] };
      return aqTracks.filter(({ readyState }) => readyState === "live").length;
    });
  await openBar(page);
  expect(await listening()).toBe(1);
  await page.keyboard.press("r");
  await isPast(page, 1);
  await group(page, "preview").locator('button[aria-label="关闭 预览"]').click();
  await expect(bar(page)).toHaveCount(0);
  // It stopped, and what was said is on the timeline.
  await expect.poll(async () => (await voices(page)).length).toBe(1);
  await expect.poll(listening).toBe(0);

  // Nothing is taken off for a recording that cannot begin yet.
  await content(page, "timeline").getByRole("group", { name: "时间轴", exact: true }).focus();
  await page.keyboard.press("Alt+R");
  await expect(bar(page).getByRole("meter")).toBeVisible();
  expect(await voices(page)).toHaveLength(1);
  expect(await listening()).toBe(1);

  // A preview that only moves takes the bar along.
  await chooseLayout(page, "动画");
  await page.waitForTimeout(500);
  await expect(bar(page).getByRole("meter")).toBeVisible();
  expect(await listening()).toBe(1);

  await bar(page).getByRole("button", { name: "重录" }).click();
  await expect.poll(async () => (await voices(page)).length).toBe(0);
  await isPast(page, 1);
  await page.keyboard.press("Control+z");
});

test("it goes on the track people choose, never over another voice, and past the end", async ({
  page,
}) => {
  await tenSeconds(page);
  expect(
    await execute(page, "track.add", { timeline: "main", id: "t2", kind: "audio", name: "旁白" }),
  ).toBe(true);
  await openBar(page);
  const target = bar(page).getByRole("button", { name: /^录到：/ });
  await target.click();
  await page.getByRole("menuitemradio", { name: "旁白" }).click();
  await expect(target).toHaveAccessibleName("录到：旁白");
  await showTab(page, "timeline");
  // Half a second before the end, which the voice takes along.
  await page.keyboard.press("End");
  for (let step = 0; step < 15; step += 1) await page.keyboard.press("ArrowLeft");
  await record(page, 2);
  const [first] = await voices(page);
  expect(first).toMatchObject({ track: "旁白", start: 9.5 });
  const last = async () => {
    const main = (await stateOf(page)).timelines["main"];
    return Object.values(main?.sections ?? {}).reduce(
      (sum, each) => sum + secondsOf(each.duration ?? "0"),
      0,
    );
  };
  expect(await last()).toBeCloseTo(9.5 + (first?.duration as number), 3);

  // Another one over the same place.
  for (let step = 0; step < 15; step += 1) await page.keyboard.press("ArrowLeft");
  await expect(target).toHaveAccessibleName("录到：新轨道");
  await record(page, 1);
  const all = await voices(page);
  expect(all).toHaveLength(2);
  expect(all.find(({ asset }) => asset !== first?.asset)?.track).toBe("配音");
});

test("counts down first, and Space or Escape calls that off", async ({ page }) => {
  await openBar(page, { countdown: true });
  for (const key of ["Space", "Escape"]) {
    await page.keyboard.press("r");
    await expect(preview(page).getByRole("status").filter({ hasText: /^3$/ })).toBeVisible();
    await page.keyboard.press(key);
    await expect(bar(page).getByRole("button", { name: "开始录音" })).toBeVisible();
    await expect(bar(page)).toBeVisible();
  }
  await page.keyboard.press("r");
  await expect(bar(page).getByRole("button", { name: "停止录音" })).toBeVisible({
    timeout: 10_000,
  });
  await page.keyboard.press("Control+z");
});

test("a page that goes away in the middle leaves what was said, to put on the timeline", async ({
  page,
}) => {
  await tenSeconds(page);
  await openBar(page);
  await goToStart(page);
  for (let step = 0; step < 30; step += 1) await page.keyboard.press("ArrowRight");
  await page.keyboard.press("r");
  await isPast(page, 4);
  // The browser asks first, since something is going on; then people leave all the same.
  const asked = page.waitForEvent("dialog");
  const leaving = page.reload();
  expect((await asked).type()).toBe("beforeunload");
  await (await asked).accept();
  await leaving;
  const found = page.getByText(/^有一段 0:0\d 的录音还没放进时间轴/);
  await expect(found).toBeVisible();
  await page.getByRole("button", { name: "放进时间轴" }).click();
  await expect.poll(async () => (await voices(page)).length).toBe(1);
  const [voice] = await voices(page);
  expect(voice?.start).toBe(1);
  // All but what was on its way to a slow disk.
  expect(voice?.duration).toBeGreaterThan(2);
  const samples = await samplesOf(page, voice?.asset as string);
  expectSpoken(samples);
  // Once: it is in the project now.
  await waitSaved(page);
  await page.reload();
  await expect(preview(page).getByRole("button", { name: "播放", exact: true })).toBeVisible();
  await expect(found).toHaveCount(0);
  expect(await voices(page)).toHaveLength(1);
});

test.describe("a project that is a folder", () => {
  test.use({ folders: true, withProject: false });

  test("gets the file next to its other assets", async ({ page }) => {
    await installChosen(page);
    await settle(page, {});
    await page.reload();
    await putPrivate(page, "选的", exampleProject());
    await page.getByRole("button", { name: /^打开文件夹/ }).click();
    await agreeToCode(page);
    await showTab(page, "timeline");
    await page.keyboard.press("r");
    await expect(bar(page).getByRole("meter")).toBeVisible();
    await record(page, 2);
    await expect.poll(async () => (await voices(page)).length).toBe(1);
    const [voice] = await voices(page);
    const asset = (await stateOf(page)).assets?.[voice?.asset as string];
    expect(asset?.path).toMatch(/^assets\/录音 \d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d\.wav$/);
    const samples = await samplesOf(page, voice?.asset as string);
    expectSpoken(samples);
    expect((await privateText(page, `选的/${asset?.path}`))?.slice(0, 4)).toBe("RIFF");
  });
});

test("says what to do when there is no microphone", async ({ page }) => {
  await page.addInitScript(() => {
    if (window !== window.top) return;
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (wanted) => {
      const { micError } = window as unknown as { micError?: string };
      if (micError) throw new DOMException("", micError);
      return real(wanted);
    };
  });
  await openBar(page);
  const fails = (name: string) =>
    page.evaluate((error) => Object.assign(window, { micError: error }), name);
  for (const [error, words] of [
    ["NotAllowedError", /没让用麦克风/],
    ["NotFoundError", /没有找到麦克风/],
    ["NotReadableError", /别的软件正在用/],
  ] as const) {
    await fails(error);
    await bar(page).getByRole("button", { name: "收起录音" }).click();
    await expect(bar(page)).toHaveCount(0);
    await preview(page).getByRole("button", { name: "录音", exact: true }).click();
    await expect(bar(page).getByRole("alert")).toHaveText(words);
  }
  await fails("");
  await bar(page).getByRole("button", { name: "再试一次" }).click();
  await expect(bar(page).getByRole("meter")).toBeVisible();
});

test("the script goes by while people read it out, and starts over", async ({ page }) => {
  await openBar(page);
  await bar(page).getByRole("button", { name: "提词" }).click();
  const script = bar(page).getByRole("textbox", { name: "提词" });
  await script.fill("今天我们来看看原子里面到底有什么。\n".repeat(30));
  // Space is for the text while people write.
  await script.press("End");
  await script.press("Space");
  await expect(bar(page).getByRole("button", { name: "开始录音" })).toBeVisible();
  await bar(page).getByRole("button", { name: "开始录音" }).click();
  const top = () => script.evaluate((element) => element.scrollTop);
  // As slowly as people read.
  await expect.poll(top, { timeout: 30_000 }).toBeGreaterThan(60);
  await page.keyboard.press("Control+z");
  await bar(page).getByRole("button", { name: "开始录音" }).click();
  await expect.poll(top).toBeLessThan(50);
  await page.keyboard.press("Control+z");
});
