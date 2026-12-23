import { describe, expect, it } from "vitest";
import type { DecodedChunk } from "../engine/samples.ts";
import { backwards, type SoundReader } from "./reverse-reader.ts";

const RATE = 1000;
const CHUNK = 128;

/** Two channels where each sample says which one it is, in chunks as decoders give them. */
function counting(seconds: number, silentUntil = 0) {
  const frames = seconds * RATE;
  const reads: { from: number; to: number }[] = [];
  let open = 0;
  const reader: SoundReader = {
    key: "counting",
    async *read(from, to): AsyncGenerator<DecodedChunk> {
      reads.push({ from, to });
      open += 1;
      try {
        const first = Math.max(Math.floor((from * RATE) / CHUNK), 0) * CHUNK;
        for (let start = first; start < Math.min(to * RATE, frames); start += CHUNK) {
          if (start < silentUntil * RATE) continue;
          const length = Math.min(CHUNK, frames - start);
          const left = Float32Array.from({ length }, (_, index) => start + index);
          yield { start, rate: RATE, channels: [left, left.map((value) => -value)] };
        }
      } finally {
        open -= 1;
      }
    },
  };
  return { reader, reads, open: () => open };
}

/** What a read gives for each frame of the time it reads, NaN where it gives nothing. */
async function samplesOf(reader: SoundReader, from: number, to: number, channel = 0) {
  const samples = Array.from({ length: Math.round((to - from) * RATE) }, () => Number.NaN);
  for await (const { start, channels } of reader.read(from, to)) {
    for (const [index, value] of (channels[channel] as Float32Array).entries()) {
      const at = start + index - Math.round(from * RATE);
      if (at < 0 || at >= samples.length) continue;
      expect(samples[at]).toBeNaN();
      samples[at] = value;
    }
  }
  return samples;
}

describe("a sound backwards", () => {
  it("starts with the last sample before the moment", async () => {
    const samples = await samplesOf(backwards(counting(10).reader, 7.3), 0, 7.3);
    expect(samples).toEqual(Array.from({ length: 7300 }, (_, index) => 7299 - index));
    const right = await samplesOf(backwards(counting(10).reader, 7.3), 0, 1, 1);
    expect(right[0]).toBe(-7299);
  });

  it("gives the same wherever a read starts and ends", async () => {
    const reader = backwards(counting(10).reader, 9);
    const all = await samplesOf(reader, 0, 9);
    for (const [from, to] of [
      [0.5, 0.501],
      [0.999, 3.001],
      [1.7, 8.9],
      [5, 7],
    ] as const) {
      expect(await samplesOf(reader, from, to)).toEqual(
        all.slice(Math.round(from * RATE), Math.round(to * RATE)),
      );
    }
  });

  it("has a time before zero for what comes after the moment", async () => {
    const samples = await samplesOf(backwards(counting(10).reader), -3, -2);
    expect(samples[0]).toBe(2999);
    expect(samples.at(-1)).toBe(2000);
  });

  it("is the sound itself when it is turned around twice", async () => {
    const twice = backwards(backwards(counting(10).reader, 8), 8);
    expect(await samplesOf(twice, 0, 8)).toEqual(Array.from({ length: 8000 }, (_, at) => at));
  });

  it("leaves out where the sound has nothing", async () => {
    const samples = await samplesOf(backwards(counting(4, 1.024).reader, 5), 0, 6);
    expect(samples.findIndex((value) => !Number.isNaN(value))).toBe(1000);
    expect(samples.filter((value) => !Number.isNaN(value))).toHaveLength(4000 - 1024);
  });

  it("reads a little at a time, and no more once nobody listens", async () => {
    const { reader, reads, open } = counting(600);
    for await (const { start } of backwards(reader, 600).read(0, 600)) if (start > 3000) break;
    expect(open()).toBe(0);
    expect(reads.length).toBeLessThanOrEqual(3);
    for (const { from, to } of reads) expect(to - from).toBeLessThanOrEqual(2);
  });

  it("ends at the start of the sound, however far somebody reads", async () => {
    const { reader, reads } = counting(10);
    let frames = 0;
    for await (const { channels } of backwards(reader, 5).read(0, Number.POSITIVE_INFINITY)) {
      frames += channels[0]?.length ?? 0;
    }
    expect(frames).toBe(5 * RATE);
    expect(reads.map(({ from }) => from)).toEqual([4, 2, 0]);
    for await (const chunk of backwards(reader, 5).read(6, 900)) expect(chunk).toBeUndefined();
    expect(reads).toHaveLength(3);
  });

  it("has a key of its own", () => {
    const { reader } = counting(1);
    const keys = [reader, backwards(reader), backwards(reader, 2), backwards(backwards(reader))];
    expect(new Set(keys.map(({ key }) => key)).size).toBe(4);
  });
});
