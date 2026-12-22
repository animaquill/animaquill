import { describe, expect, it } from "vitest";
import { PEAKS_PER_SECOND, computePeaks } from "./peaks.ts";
import type { SoundChunk } from "./index.ts";
import {
  TakePeaks,
  TakeTape,
  chirp,
  decodeTake,
  encodeTake,
  firstFrame,
  loopDelay,
  peakOf,
  takeFile,
  takeFrames,
} from "./take.ts";

const RATE = 48_000;

/** Samples that say where they are: the frame of the clock, as a small number. */
const numbered = (frame: number, length: number) => ({
  frame,
  samples: Float32Array.from({ length }, (_, index) => frame + index),
});

const joined = (pieces: readonly Float32Array[]) => pieces.flatMap((piece) => [...piece]);

describe("the file of a take", () => {
  it("is a WAV file of one channel in 24 bits, as long as what was written", async () => {
    const pieces = [
      new Blob([encodeTake(Float32Array.of(0, 0.5))]),
      new Blob([encodeTake(Float32Array.of(-1))]),
    ];
    const file = takeFile(pieces, RATE, "录音.wav");
    const bytes = await file.arrayBuffer();
    const view = new DataView(bytes);
    const text = (at: number, length: number) =>
      String.fromCharCode(...new Uint8Array(bytes, at, length));
    expect(file.name).toBe("录音.wav");
    expect([text(0, 4), text(8, 8), text(36, 4)]).toEqual(["RIFF", "WAVEfmt ", "data"]);
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(RATE);
    expect(view.getUint32(28, true)).toBe(RATE * 3);
    expect(view.getUint16(32, true)).toBe(3);
    expect(view.getUint16(34, true)).toBe(24);
    // Nine bytes of sound, and one so that the file is even, which the size of the sound leaves out.
    expect(view.getUint32(40, true)).toBe(9);
    expect(bytes.byteLength).toBe(44 + 10);
    expect(view.getUint32(4, true)).toBe(bytes.byteLength - 8);
  });

  it("has the samples to 24 bits, and nothing louder than full scale", () => {
    const bytes = encodeTake(Float32Array.of(0.5, -0.5, 2, -2, Number.NaN));
    const read = Array.from({ length: 5 }, (_, index) => {
      const [low = 0, middle = 0, high = 0] = bytes.subarray(index * 3, index * 3 + 3);
      return ((high << 24) | (middle << 16) | (low << 8)) >> 8;
    });
    const full = 2 ** 23 - 1;
    expect(read).toEqual([Math.round(full / 2), Math.round(-full / 2), full, -full, 0]);
    expect([...decodeTake(bytes)]).toEqual(read.map((value) => Math.fround(value / full)));
  });

  it("leaves out what is no whole sample, as where writing stopped halfway", async () => {
    const pieces = [new Blob([new Uint8Array(7)])];
    expect(takeFrames(pieces)).toBe(2);
    const view = new DataView(await takeFile(pieces, RATE, "a.wav").arrayBuffer());
    expect(view.getUint32(40, true)).toBe(6);
  });
});

describe("cutting a take out of what the microphone gives", () => {
  it("has every sample from its start to its end once, whichever blocks they came in", () => {
    const tape = new TakeTape(1000);
    // Where it starts turns out only after that moment came by.
    expect(tape.push(numbered(0, 100))).toEqual([]);
    expect(tape.push(numbered(100, 100))).toEqual([]);
    const got = joined(tape.start(130));
    got.push(...joined(tape.push(numbered(200, 100))));
    tape.endAfter(250);
    expect(tape.isDone).toBe(false);
    got.push(...joined(tape.push(numbered(300, 100))), ...joined(tape.push(numbered(400, 100))));
    expect(got).toEqual(Array.from({ length: 250 }, (_, index) => 130 + index));
    expect(tape.isDone).toBe(true);
    expect(tape.frames).toBe(250);
  });

  it("starts later than now as well", () => {
    const tape = new TakeTape(1000);
    tape.start(150);
    expect(joined(tape.push(numbered(0, 100)))).toEqual([]);
    expect(joined(tape.push(numbered(100, 100)))[0]).toBe(150);
  });

  it("is silent where nothing came, so that what comes after stays in its place", () => {
    const tape = new TakeTape(1000);
    tape.start(0);
    tape.push(numbered(0, 10));
    const got = joined(tape.push(numbered(15, 5)));
    expect(got).toEqual([0, 0, 0, 0, 0, 15, 16, 17, 18, 19]);
    expect(tape.frames).toBe(20);
  });

  it("keeps only a moment from before it starts, however long that takes", () => {
    const tape = new TakeTape(100);
    for (let frame = 0; frame < 10_000; frame += 50) tape.push(numbered(frame, 50));
    // What went is silence, and what was kept is there.
    const got = joined(tape.start(9_800));
    expect(got.length).toBe(200);
    expect(got.slice(0, 100).every((sample) => sample === 0)).toBe(true);
    expect(got.slice(100)).toEqual(Array.from({ length: 100 }, (_, index) => 9_900 + index));
  });

  it("ends in the middle of what came already", () => {
    const tape = new TakeTape(1000);
    tape.start(0);
    tape.push(numbered(0, 100));
    tape.endAfter(80);
    expect(tape.isDone).toBe(true);
    expect(tape.push(numbered(100, 100))).toEqual([]);
  });
});

describe("where a take starts", () => {
  it("is as much later than the timeline as sound takes to get here", () => {
    // The clock showed 5000 ms at 2 s of the audio thread; playing began 500 ms before that.
    const clock = { context: 2, clock: 5000, rate: RATE };
    expect(firstFrame(clock, 4500, 0)).toBe(1.5 * RATE);
    expect(firstFrame(clock, 4500, 0.02)).toBe(1.52 * RATE);
    expect(firstFrame(clock, 4500, -0.05)).toBe(1.45 * RATE);
  });
});

describe("the waveform of a take", () => {
  it("is what its file gives, however it came", async () => {
    const samples = Float32Array.from(
      { length: 30_011 },
      (_, index) => Math.sin(index / 20) * (index / 30_011),
    );
    const peaks = new TakePeaks(RATE);
    for (let at = 0; at < samples.length; at += 1024) peaks.add(samples.subarray(at, at + 1024));
    const buffer = {
      duration: samples.length / RATE,
      sampleRate: RATE,
      numberOfChannels: 1,
      getChannelData: () => samples,
    } as unknown as AudioBuffer;
    async function* file(): AsyncGenerator<SoundChunk> {
      yield { buffer, timestamp: 0, duration: buffer.duration };
    }
    expect([...peaks.peaks]).toEqual([...(await computePeaks(file()))]);
  });

  it("grows past a minute", () => {
    const peaks = new TakePeaks(1000);
    for (let second = 0; second < 130; second += 1) peaks.add(new Float32Array(1000).fill(1));
    expect(peaks.peaks.length).toBe(130 * PEAKS_PER_SECOND);
    expect(peaks.peaks.every((level) => level === 255)).toBe(true);
  });

  it("has a loudest sample", () => {
    expect(peakOf(Float32Array.of(0.1, -0.7, 0.3))).toBeCloseTo(0.7);
    expect(peakOf(new Float32Array(0))).toBe(0);
  });
});

describe("how long sound takes out of the speakers and back in", () => {
  /** Steady noise, the same every time. */
  const noise = (length: number, level: number) => {
    let seed = 1;
    return Float32Array.from({ length }, () => {
      seed = (seed * 16_807) % 2_147_483_647;
      return ((seed / 2_147_483_647) * 2 - 1) * level;
    });
  };
  const played = [4800, 24_000, 41_000];
  const recording = (delay: number, loudness: number, hiss: number) => {
    const samples = noise(RATE * 2, hiss);
    const shape = chirp(RATE);
    for (const start of played)
      for (const [index, sample] of shape.entries())
        samples[start + delay + index] = (samples[start + delay + index] ?? 0) + sample * loudness;
    return samples;
  };

  it("comes out to the sample, also when quiet and under noise", () => {
    expect(loopDelay(recording(3123, 0.1, 0.01), played, RATE)).toBe(3123);
    // Speakers and microphones can turn a wave upside down.
    expect(loopDelay(recording(700, -0.05, 0.005), played, RATE)).toBe(700);
  });

  it("is not known when the microphone did not hear it, as with headphones", () => {
    expect(loopDelay(noise(RATE * 2, 0.02), played, RATE)).toBeUndefined();
    expect(loopDelay(new Float32Array(RATE * 2), played, RATE)).toBeUndefined();
  });
});
