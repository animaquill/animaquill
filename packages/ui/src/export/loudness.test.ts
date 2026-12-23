import { SoundMeter, type Measured } from "@animaquill/audio/meter";
import { describe, expect, it } from "vitest";
import { localMeter } from "../look/listens.ts";
import { LOUDNESS_CEILING, loudnessGain, measureMix, TARGET_LOUDNESS } from "./loudness.ts";

const RATE = 48_000;

const measured = (changes: Partial<Measured> = {}) => ({
  seconds: 60,
  silences: [],
  integrated: -23,
  truePeak: -8,
  ...changes,
});

describe("the gain to the loudness of an export", () => {
  it("is what is missing to −14 LUFS", () => {
    expect(loudnessGain(measured())).toBeCloseTo(9);
    expect(loudnessGain(measured({ integrated: -9, truePeak: 0 }))).toBeCloseTo(-5);
  });

  it("does not press a mix with large peaks into the limiter", () => {
    // 9 dB are missing, and there are 0.5 to the ceiling: 6 more is all the limiter takes.
    expect(loudnessGain(measured({ truePeak: -2 }))).toBeCloseTo(6.5);
  });

  it("does not bring up the noise of what is nearly silent", () => {
    expect(loudnessGain(measured({ integrated: -60, truePeak: -45 }))).toBeCloseTo(24);
  });

  it("leaves silence and what is too short alone", () => {
    expect(loudnessGain(measured({ integrated: undefined }))).toBe(0);
    expect(loudnessGain(measured({ integrated: undefined, truePeak: -Infinity }))).toBe(0);
  });

  it("does not shout with a few single sounds", () => {
    const silences = [
      { from: 0, to: 20 },
      { from: 21, to: 60 },
    ];
    expect(loudnessGain(measured({ integrated: -35, truePeak: -20, silences }))).toBeCloseTo(6);
    expect(loudnessGain(measured({ integrated: -35, truePeak: -4, silences }))).toBeCloseTo(2.5);
    // What is loud already stays as it is; the limiter is there for its peaks.
    expect(loudnessGain(measured({ integrated: -16, truePeak: 0, silences }))).toBe(0);
  });

  it("does not touch what is right already", () => {
    expect(loudnessGain(measured({ integrated: -14.2, truePeak: -3 }))).toBe(0);
  });
});

/** Two tones with a beat, so that it has peaks, at a level. */
const tone = (level: number, seconds: number) => {
  const samples = Float32Array.from(
    { length: seconds * RATE },
    (_, at) =>
      level *
      (Math.sin((2 * Math.PI * 440 * at) / RATE) + Math.sin((2 * Math.PI * 447 * at) / RATE)),
  );
  return {
    mix: async (from: number, frames: number) => {
      const start = Math.round(from * RATE);
      const part = samples.slice(start, start + frames);
      return { length: frames, numberOfChannels: 2, getChannelData: () => part } as never;
    },
  };
};

describe("measuring a mix", () => {
  it("measures all of a stretch, piece by piece, and says how far it is", async () => {
    const said: number[] = [];
    const found = await measureMix(
      tone(0.05, 25),
      localMeter({ rate: RATE, channels: 2, seconds: 25 }),
      { from: 0, to: 25 },
      new AbortController().signal,
      (done) => said.push(done),
    );
    expect(found.seconds).toBeCloseTo(25);
    expect(said.length).toBeGreaterThan(1);
    const gain = loudnessGain(found);
    const again = new SoundMeter({ rate: RATE, channels: 2, seconds: 25 });
    const louder = await tone(0.05 * 10 ** (gain / 20), 25).mix(0, 25 * RATE);
    const channel = (louder as AudioBuffer).getChannelData(0);
    again.push([channel, channel]);
    expect(again.result().integrated).toBeCloseTo(TARGET_LOUDNESS, 1);
  });

  it("stops when asked", async () => {
    const controller = new AbortController();
    controller.abort();
    const meter = localMeter({ rate: RATE, channels: 2, seconds: 1 });
    const run = measureMix(tone(0.1, 1), meter, { from: 0, to: 1 }, controller.signal);
    await expect(run).rejects.toThrow();
  });
});

it("has the limiter under what the file may peak at", () => {
  expect(LOUDNESS_CEILING).toBeLessThan(-1);
});
