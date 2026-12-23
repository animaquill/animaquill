import { describe, expect, it } from "vitest";
import { MIX_RATE } from "../engine/resample.ts";
import type { DecodedChunk } from "../engine/samples.ts";
import { chunksOf } from "../engine/test-support.ts";
import { SEAM_SECONDS, looped } from "./loop.ts";
import type { SoundReader } from "./reader.ts";
import { readerOf, type Stretch } from "./resample.ts";
import { stretchHere } from "./stretch-reader.ts";

function sourceOf(
  value: (frame: number, channel: number) => number,
  { rate = MIX_RATE, seconds = 1, channels = 1 } = {},
) {
  const frames = Math.round(seconds * rate);
  let reads = 0;
  const source: SoundReader = {
    key: "f",
    read: async function* (from, to) {
      reads += 1;
      for (const chunk of chunksOf({ frames, size: 1024, rate, channels, value })) {
        const start = chunk.start / rate;
        const end = start + (chunk.channels[0]?.length ?? 0) / rate;
        if (end > from && start < to) yield chunk;
      }
    },
  };
  return { source, reads: () => reads };
}

/** Samples `from` up to `to` of what a reader gives, at its rate, as a player takes them. */
async function heard(reader: SoundReader, from: number, to: number, rate = MIX_RATE, channel = 0) {
  const first = Math.round(from * rate);
  const out = new Float32Array(Math.round(to * rate) - first);
  const chunks: DecodedChunk[] = [];
  for await (const chunk of reader.read(from, to)) {
    chunks.push(chunk);
    chunk.channels[channel]?.forEach((sample, index) => {
      const at = chunk.start + index - first;
      if (at >= 0 && at < out.length) out[at] = sample;
    });
    // It goes to the thread that plays it, and is gone here.
    structuredClone(chunk.channels, { transfer: chunk.channels.map(({ buffer }) => buffer) });
  }
  return { out, chunks };
}

const ramp = (length: number) => (frame: number) => (frame / length) * 0.9 - 0.4;
const SEAM = Math.round(SEAM_SECONDS * MIX_RATE);

/** For sounds that nothing stretches. */
const none: Stretch = () => {
  throw new Error("nothing to stretch here");
};

describe("a sound that starts over", () => {
  it("is the sound again and again, but for a moment after each seam", async () => {
    const { source, reads } = sourceOf(ramp(MIX_RATE));
    const { out } = await heard(looped(source, 1), 0, 4.5);
    let wrong = 0;
    for (let index = 0; index < out.length; index += 1) {
      const inside = index % MIX_RATE;
      if (index >= MIX_RATE && inside < SEAM) continue;
      if (out[index] !== Math.fround(ramp(MIX_RATE)(inside))) wrong += 1;
    }
    expect(wrong).toBe(0);
    // Its end once, and all of it once, however often it comes.
    expect(reads()).toBe(2);
  });

  it("does not click where it starts over, however far apart its ends are", async () => {
    const { source } = sourceOf(ramp(MIX_RATE));
    const { out } = await heard(looped(source, 1), 0, 3);
    let jump = 0;
    for (let index = 1; index < out.length; index += 1)
      jump = Math.max(jump, Math.abs((out[index] as number) - (out[index - 1] as number)));
    // From one end to the other in 5 milliseconds, and not in one sample, which would be 0.9.
    expect(jump).toBeLessThan(0.006);
  });

  it("gives the same samples wherever reading starts, also before the first time around", async () => {
    for (const { rate, length } of [
      { rate: MIX_RATE, length: 0.7123 },
      { rate: 44_100, length: 0.31 },
    ]) {
      const { source } = sourceOf((frame) => Math.sin(frame * 0.05), { rate, seconds: 0.72 });
      const reader = looped(source, length, true);
      const whole = await heard(reader, -2, 3, rate);
      for (const from of [-1.5, -0.001, 0.4, 1.77]) {
        const part = await heard(reader, from, 3, rate);
        const skipped = Math.round(from * rate) + 2 * rate;
        expect(part.out).toEqual(whole.out.subarray(skipped));
      }
      expect(whole.out.some((sample) => sample !== 0)).toBe(true);
    }
  });

  it("does not drift, whatever part of a sample its length is", async () => {
    const length = 0.1 + 1 / 3 / MIX_RATE;
    const { source } = sourceOf((frame) => (frame === 2000 ? 1 : 0), { seconds: 0.2 });
    const { out } = await heard(looped(source, length), 0, 60);
    const clicks = [...out.keys()].filter((index) => (out[index] as number) > 0.5);
    expect(clicks).toHaveLength(600);
    clicks.forEach((at, lap) => {
      expect(Math.abs(at - 2000 - lap * length * MIX_RATE)).toBeLessThanOrEqual(0.5);
    });
  });

  it("reads a long one as it goes, and only what is needed", async () => {
    const { source, reads } = sourceOf(ramp(25 * MIX_RATE), { seconds: 25 });
    const { chunks } = await heard(looped(source, 25), 24, 26);
    expect(reads()).toBe(3);
    expect(chunks.length).toBeLessThan(110);
    const joined = chunks.toSorted((a, b) => a.start - b.start);
    expect(joined).toEqual(chunks);
  });

  it("goes at the speed of its clip as well, without a hole at the seam", async () => {
    // Ten whole waves, so that its ends fit, one 0.1 seconds long.
    const { source } = sourceOf((frame) => 0.5 * Math.sin((2 * Math.PI * 100 * frame) / MIX_RATE), {
      seconds: 0.1,
    });
    const sound = { start: 0, end: 1, offset: 0, tape: true as const };
    const time = { zero: 0, direction: 1 as const, speed: 1.5, loop: 0.1 };
    const { out } = await heard(readerOf({ ...sound, time }, source, none), 0, 1);
    let worst = 0;
    for (let index = 2000; index < out.length - 2000; index += 1) {
      const seconds = index / MIX_RATE;
      const since = (seconds * 1.5) % 0.1;
      if (since < SEAM_SECONDS * 1.2 || since > 0.0985) continue;
      const wanted = 0.5 * Math.sin(2 * Math.PI * 150 * seconds);
      worst = Math.max(worst, Math.abs((out[index] as number) - wanted));
    }
    expect(worst).toBeLessThan(2e-3);
    const backwards = { ...time, direction: -1 as const, zero: 0.35 };
    const back = await heard(readerOf({ ...sound, time: backwards }, source, none), 0.1, 0.9);
    const power = back.out.reduce((sum, sample) => sum + sample * sample, 0) / back.out.length;
    expect(Math.sqrt(power)).toBeGreaterThan(0.32);
  });

  it("keeps its pitch at another speed over the seam, both ways", async () => {
    // A tenth of a second at 100 Hz: at the seam it fits.
    const { source } = sourceOf((frame) => 0.5 * Math.sin((2 * Math.PI * 100 * frame) / MIX_RATE), {
      seconds: 0.5,
    });
    const sound = { start: 0, end: 4, offset: 0 };
    for (const direction of [1, -1] as const) {
      const time = { zero: 0.35, direction, speed: 1.5, loop: 0.5 };
      const stretch = stretchHere(source, "wait", new Map());
      const { out } = await heard(readerOf({ ...sound, time }, source, stretch), 0.1, 3.9);
      let ups = 0;
      for (let index = 1; index < out.length; index += 1) {
        if ((out[index - 1] as number) < 0 && (out[index] as number) >= 0) ups += 1;
      }
      expect(Math.abs(ups / 3.8 - 100), `${direction}`).toBeLessThan(2);
      for (let at = 0; at + 960 <= out.length; at += 960) {
        const part = out.subarray(at, at + 960);
        const power = part.reduce((sum, sample) => sum + sample * sample, 0) / 960;
        expect(Math.sqrt(power), `${direction} at ${at}`).toBeGreaterThan(0.25);
      }
    }
  });

  it("is only the sound itself where a clip has no more of it", async () => {
    const { source } = sourceOf(ramp(MIX_RATE));
    const time = { zero: 0, direction: 1 as const, speed: 1, loop: 1 };
    const { out } = await heard(
      readerOf({ start: 3, end: 4, offset: 0, time }, source, none),
      0,
      1,
    );
    expect(out[0]).toBe(Math.fround(-0.4));
  });
});
