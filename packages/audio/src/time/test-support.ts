import { clockAt, type SpeedKnot, type TimeMap } from "@animaquill/core/time-map";
import type { DecodedChunk } from "../engine/samples.ts";
import type { SoundReader } from "./reader.ts";

/** Sounds made of numbers, for the tests of what changes the speed, in Node and in a browser. */

export interface Made {
  readonly rate: number;
  readonly channels: readonly Float32Array[];
}

export const at = (speed: number, zero = 0): TimeMap => ({ speed, zero, direction: 1 });
export const back = (speed: number, zero = 0): TimeMap => ({ speed, zero, direction: -1 });

/** Knots from where the media changes speed, with the clock of each worked out. */
export function knotsOf(
  points: readonly { readonly media: number; readonly speed: number }[],
): SpeedKnot[] {
  const knots: SpeedKnot[] = [];
  for (const { media, speed } of points) {
    const last = knots.at(-1);
    const clock = last ? last.clock + (2 * (media - last.media)) / (last.speed + speed) : 0;
    knots.push({ media, clock, speed });
  }
  return knots;
}

/** Where a media time is on the clock of the knots: what `TimeMap.start` is for a `zero`. */
export const startOf = (knots: readonly SpeedKnot[], zero: number): number =>
  clockAt({ zero: 0, direction: 1, speed: 1, knots, start: 0 }, zero) as number;

const made = (
  seconds: number,
  rate: number,
  channels: number,
  value: (time: number, channel: number) => number,
): Made => ({
  rate,
  channels: Array.from({ length: channels }, (_, channel) =>
    Float32Array.from({ length: Math.round(seconds * rate) }, (_sample, index) =>
      value(index / rate, channel),
    ),
  ),
});

/** From −1 to 1, the same ones every time. */
export function noiseFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state / 1_073_741_824 - 1;
  };
}

export const tone = (frequency: number, seconds: number, rate = 48_000, channels = 1): Made =>
  made(seconds, rate, channels, (time) => 0.5 * Math.sin(2 * Math.PI * frequency * time));

/** Notes that have nothing to do with each other and go on all along, which is hard to join. */
export const chord = (seconds: number, rate = 48_000): Made =>
  made(seconds, rate, 2, (time, channel) =>
    [207.3, 311.9, 466.1, 701.7].reduce(
      (sum, frequency, index) =>
        sum + 0.12 * Math.sin(2 * Math.PI * frequency * time + index + channel),
      0,
    ),
  );

export function noise(seconds: number, rate = 48_000): Made {
  const next = noiseFrom(7);
  return made(seconds, rate, 1, () => 0.3 * next());
}

/**
 * Something like speech: a voice whose pitch goes up and down, in syllables of different vowels,
 * with a hiss at the start of some and pauses between groups of them.
 */
export function voice(seconds: number, rate = 48_000, pitch = 120): Made {
  const next = noiseFrom(11);
  let phase = 0;
  const vowels = [
    [700, 1200],
    [300, 2300],
    [500, 900],
    [350, 800],
  ] as const;
  return made(seconds, rate, 1, (time) => {
    const beat = time / 0.21;
    const syllable = Math.floor(beat);
    const within = beat - syllable;
    if (syllable % 9 === 8) return 0.0005 * next();
    phase += (pitch * (1 + 0.18 * Math.sin(time * 2.1) + 0.05 * Math.sin(time * 9))) / rate;
    const [first, second] = vowels[(syllable * 7) % 4] as readonly [number, number];
    let sample = 0;
    // Each harmonic from the two before it, which is quicker than its sine.
    const angle = 2 * Math.PI * (phase % 1);
    const twice = 2 * Math.cos(angle);
    let [before, now] = [0, Math.sin(angle)];
    for (let harmonic = 1; harmonic <= 24; harmonic += 1) {
      const frequency = harmonic * pitch;
      const shape =
        1 / (1 + ((frequency - first) / 120) ** 2) + 0.5 / (1 + ((frequency - second) / 160) ** 2);
      sample += shape * now;
      [before, now] = [now, twice * now - before];
    }
    const swell = Math.min(within / 0.15, 1) * Math.min((1 - within) / 0.2, 1);
    const hiss = syllable % 3 === 0 && within < 0.3 ? 0.08 * next() : 0;
    return 0.16 * sample * swell + hiss;
  });
}

/** Claps in near silence, and when each one is. */
export function claps(seconds: number, rate = 48_000): { sound: Made; times: number[] } {
  const next = noiseFrom(3);
  const times: number[] = [];
  for (let time = 0.4; time < seconds - 0.4; time += 0.4 + 0.12 * (next() + 1)) {
    times.push(Math.round(time * rate) / rate);
  }
  let coming = 0;
  const sound = made(seconds, rate, 1, (time) => {
    while (coming + 1 < times.length && (times[coming + 1] as number) <= time) coming += 1;
    const since = time - (times[coming] as number);
    const clap = since >= 0 ? 0.7 * Math.exp(-since / 0.015) * next() : 0;
    return clap + 0.03 * Math.sin(2 * Math.PI * 140 * time) + 0.002 * next();
  });
  return { sound, times };
}

/** Whether two sounds are the same, sample by sample. */
export const same = (a: readonly Float32Array[], b: readonly Float32Array[]): boolean =>
  a.length === b.length &&
  a.every((channel, index) => {
    const other = b[index] as Float32Array;
    return channel.length === other.length && channel.every((sample, at0) => sample === other[at0]);
  });

/** Reads a made sound as a decoder does, in chunks, and counts what it had to decode. */
export class MadeReader implements SoundReader {
  readonly key: string;
  readonly #sound: Made;
  frames = 0;

  constructor(sound: Made, key = "made") {
    this.#sound = sound;
    this.key = key;
  }

  async *read(from: number, to: number): AsyncGenerator<DecodedChunk> {
    const { rate, channels } = this.#sound;
    const length = channels[0]?.length ?? 0;
    const size = 1024;
    for (
      let start = Math.max(Math.floor((from * rate) / size), 0) * size;
      start < Math.min(length, to * rate);
      start += size
    ) {
      const parts = channels.map((channel) => channel.slice(start, start + size));
      this.frames += parts[0]?.length ?? 0;
      yield { start, rate, channels: parts };
    }
  }
}

/**
 * A made sound that starts over at its end and went on like that before 0, as that of a clip that
 * loops. Its chunks are as long as they happen to be.
 */
export class LoopedReader implements SoundReader {
  readonly key = "looped";
  readonly endless = true;
  readonly #sound: Made;

  constructor(sound: Made) {
    this.#sound = sound;
  }

  async *read(from: number, to: number): AsyncGenerator<DecodedChunk> {
    const { rate, channels } = this.#sound;
    const length = channels[0]?.length ?? 0;
    const last = to * rate;
    let start = Math.floor(from * rate);
    while (start < last) {
      const within = ((start % length) + length) % length;
      const parts = channels.map((channel) => channel.slice(within, within + 1024));
      yield { start, rate, channels: parts };
      start += parts[0]?.length ?? 0;
    }
  }
}

/** All that a reader has from `from` up to `to`, in seconds of its own. */
export async function readAll(
  reader: SoundReader,
  from: number,
  to: number,
  number = 1,
): Promise<Float32Array[]> {
  const first = Math.round(from * 48_000);
  const count = Math.round(to * 48_000) - first;
  const channels = Array.from({ length: number }, () => new Float32Array(count));
  for await (const chunk of reader.read(from, to)) {
    chunk.channels.forEach((channel, index) => {
      const skip = Math.max(first - chunk.start, 0);
      const start = chunk.start + skip - first;
      channels[index]?.set(channel.subarray(skip, skip + Math.max(count - start, 0)), start);
    });
  }
  return channels;
}
