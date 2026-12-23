import { describe, expect, it } from "vitest";
import { settled, unrounded, vorbisSizes } from "./place.ts";

const inMilliseconds = (seconds: number) => Math.round(seconds * 1000) / 1000;

describe("the place of a packet in a file that keeps time in milliseconds", () => {
  it("is exact for every packet, also where all but the first are a millisecond off", () => {
    for (const [samples, rate, off] of [
      [1024, 44_100, 0],
      [1024, 48_000, 0],
      [576, 48_000, 0],
      [120, 48_000, 0.0005],
    ] as const) {
      const step = samples / rate;
      const wrong: number[] = [];
      for (let index = 0; index < 5000; index += 1) {
        const time = index === 0 ? 0 : inMilliseconds(index * step + off);
        const place = unrounded(time, 0, step, 0.0015);
        if (Math.round(place * rate) !== index * samples) wrong.push(index);
      }
      expect(wrong).toEqual([]);
    }
  });

  it("stays where the sound has a gap", () => {
    expect(unrounded(1.01, 0, 1024 / 48_000, 0.0015)).toBe(1.01);
  });

  it("is exact for Vorbis, whose packets have different lengths, by the times around it", () => {
    let seed = 5;
    const random = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
    for (const rate of [44_100, 48_000]) {
      const lengths = [128, 576, 1024].map((size) => size / rate);
      const places = [0];
      let isShort = true;
      for (let index = 0; index < 5000; index += 1) {
        const next: boolean = random() < (isShort ? 0.6 : 0.1);
        places.push((places.at(-1) ?? 0) + (isShort === next ? (next ? 128 : 1024) : 576));
        isShort = next;
      }
      // The file starts anywhere, so that the first one is rounded as well.
      const times = places.map((place) => inMilliseconds(place / rate - 0.00267));
      const second = settled(times.slice(0, 5), 1, lengths);
      const wrong: number[] = [];
      for (let index = 5; index < 4990; index += 1) {
        const around = settled(times.slice(index - 4, index + 3), 4, lengths);
        const place = unrounded(around, second, 64 / rate, 0.0015) - second;
        if (Math.round(place * rate) !== (places[index] ?? 0) - (places[1] ?? 0)) wrong.push(index);
      }
      expect(wrong).toEqual([]);
    }
  });
});

it("reads how long the packets of Vorbis are from its headers", () => {
  const headers = new Uint8Array(400);
  // Three headers: 30 bytes, 255 + 10, and the rest.
  headers.set([2, 30, 255, 10]);
  headers[4 + 28] = 0xb8;
  expect(vorbisSizes(headers)).toEqual([128, 576, 1024]);
  expect(vorbisSizes(headers.subarray(0, 20))).toBeUndefined();
});
