import type { TimeMap } from "@animaquill/core/time-map";
import { describe, expect, it } from "vitest";
import { MIX_RATE } from "../engine/resample.ts";
import type { DecodedChunk } from "../engine/samples.ts";
import { chunksOf } from "../engine/test-support.ts";
import type { SoundReader } from "./reader.ts";
import { FASTEST_HEARD, retimed } from "./resample.ts";

/** A source of a signal, that counts how often it was read. */
function sourceOf(
  value: (frame: number, channel: number) => number,
  { rate = MIX_RATE, seconds = 10, channels = 1 } = {},
) {
  const chunks = chunksOf({ frames: seconds * rate, size: 1024, rate, channels, value });
  const asked: [number, number][] = [];
  const source: SoundReader = {
    key: "f",
    read: async function* (from, to) {
      asked.push([from, to]);
      for (const chunk of chunks) {
        const start = chunk.start / rate;
        const end = start + (chunk.channels[0]?.length ?? 0) / rate;
        if (end > from && start < to) yield chunk;
      }
    },
  };
  return { source, asked };
}

const sine =
  (frequency: number, rate = MIX_RATE) =>
  (frame: number) =>
    0.5 * Math.sin((2 * Math.PI * frequency * frame) / rate);

/** The samples from `from` up to `to`, in seconds of the clock. */
async function heard(reader: SoundReader, from: number, to: number, channel = 0) {
  const first = Math.round(from * MIX_RATE);
  const out = new Float32Array(Math.round(to * MIX_RATE) - first);
  const chunks: DecodedChunk[] = [];
  for await (const chunk of reader.read(from, to)) {
    chunks.push(chunk);
    chunk.channels[channel]?.forEach((value, index) => {
      const at = chunk.start + index - first;
      if (at >= 0 && at < out.length) out[at] = value;
    });
  }
  return { out, chunks };
}

const worst = (a: ArrayLike<number>, b: (index: number) => number, from = 0, to = a.length) => {
  let most = 0;
  for (let index = from; index < to; index += 1)
    most = Math.max(most, Math.abs((a[index] as number) - b(index)));
  return most;
};

describe("sound at another speed", () => {
  it.each([2, 0.5, 1.25, 0.1, 3.7])("is that much higher or lower: at %f", async (speed) => {
    const { source } = sourceOf(sine(1000));
    const { out } = await heard(retimed(source, { zero: 0.25, direction: 1, speed }), 0.5, 1);
    const wanted = (index: number) =>
      sine(1000)((0.25 + speed * (0.5 + index / MIX_RATE)) * MIX_RATE);
    // −70 dB of what it is: the ripple of the kernel.
    expect(worst(out, wanted)).toBeLessThan(2e-4);
  });

  it("does not fold what is too high for its speed back down", async () => {
    const { source } = sourceOf(sine(15000));
    const { out } = await heard(retimed(source, { zero: 0, direction: 1, speed: 2 }), 1, 1.5);
    expect(worst(out, () => 0)).toBeLessThan(1e-3);
  });

  it("takes files at any rate", async () => {
    const { source } = sourceOf(sine(1000, 44100), { rate: 44100 });
    const { out } = await heard(retimed(source, { zero: 0, direction: 1, speed: 1.5 }), 0.5, 1);
    expect(worst(out, (index) => sine(1500)(24000 + index))).toBeLessThan(2e-4);
  });

  it("is the file itself at its own speed, on either side of it", async () => {
    const value = (frame: number) => ((frame * 7919) % 2000) / 2000 - 0.5;
    const { source } = sourceOf(value);
    const { out } = await heard(retimed(source, { zero: 0.5, direction: 1, speed: 1 }), 1, 1.2);
    expect(worst(out, (index) => Math.fround(value(1.5 * MIX_RATE + index)))).toBe(0);
  });

  it("gives the same samples wherever reading starts", async () => {
    const { source } = sourceOf((frame, channel) => sine(700)(frame) * (channel ? 0.5 : 1), {
      channels: 2,
    });
    for (const map of [
      { zero: 0.3, direction: 1, speed: 1.37 },
      { zero: 8, direction: -1, speed: 0.8 },
    ] satisfies TimeMap[]) {
      const whole = await heard(retimed(source, map), 0, 4, 1);
      for (const from of [0.01, 1.2345, 2.9]) {
        const part = await heard(retimed(source, map), from, 4, 1);
        const first = Math.round(from * MIX_RATE);
        expect(worst(part.out, (index) => whole.out[first + index] as number)).toBe(0);
      }
    }
  });

  it("is there before 0 of the clock too, and silent before the file", async () => {
    const { source } = sourceOf(sine(500));
    const { out } = await heard(retimed(source, { zero: 1, direction: 1, speed: 2 }), -1, 0);
    expect(worst(out, () => 0, 0, 0.49 * MIX_RATE)).toBe(0);
    expect(worst(out, (index) => sine(1000)(index), 0.51 * MIX_RATE)).toBeLessThan(2e-4);
  });

  it("goes backwards, and through changes of the speed", async () => {
    const ramp = sourceOf((frame) => frame / (20 * MIX_RATE));
    const back = await heard(retimed(ramp.source, { zero: 9, direction: -1, speed: 2 }), 0.5, 4);
    expect(worst(back.out, (index) => (9 - 2 * (0.5 + index / MIX_RATE)) / 20)).toBeLessThan(1e-3);
    // It reads pieces of the file, and not one per chunk of what it gives.
    expect(ramp.asked.length).toBeLessThan(12);
  });

  it("is silent where nobody could make anything of it, or it stands still", async () => {
    const { source, asked } = sourceOf(sine(500));
    for (const map of [
      { zero: 2, direction: 1, speed: 0 },
      { zero: 0, direction: 1, speed: FASTEST_HEARD * 1.01 },
    ] as const) {
      expect((await heard(retimed(source, map), 0, 0.5)).chunks).toEqual([]);
    }
    expect(asked).toEqual([]);
  });

  it("is over when the file is", async () => {
    const { source } = sourceOf(sine(500), { seconds: 2 });
    const { chunks } = await heard(retimed(source, { zero: 0, direction: 1, speed: 2 }), 0, 100);
    expect((chunks.at(-1)?.start ?? 0) / MIX_RATE).toBeLessThan(1.1);
  });
});
