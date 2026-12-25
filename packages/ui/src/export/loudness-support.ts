import { MIX_SAMPLE_RATE, SoundMixer, type Measured } from "@animaquill/audio";
import type { MixPlan } from "@animaquill/core";
import type { MeterPort } from "../look/listens.ts";
import type { PieceMixer } from "./sound.ts";

/** Mixes to measure, without files and without a browser, for the tests of the loudness. */

/** So long are the sounds here, in seconds. After that they start over. */
export const SOUND_SECONDS = 4;
/** Samples in a syllable. */
const SYLLABLE = MIX_SAMPLE_RATE / 4;

/** Muffled noise, the same every time, with its peaks at 1. */
function noise(levelAt: (at: number, random: () => number) => number): Float32Array {
  let seed = 7;
  const random = () => {
    seed = (seed * 48_271) % 2_147_483_647;
    return (2 * seed) / 2_147_483_647 - 1;
  };
  let low = 0;
  const samples = Float32Array.from({ length: SOUND_SECONDS * MIX_SAMPLE_RATE }, (_, at) => {
    low += 0.15 * (random() - low);
    return low * levelAt(at, random);
  });
  const top = samples.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
  return samples.map((value) => value / top);
}

/** As even as a loud song: its peaks are not far above its loudness. */
const song = noise(() => 1);
/** In syllables, each at its own level, as speech is: its peaks are far above its loudness. */
const syllables = () => {
  let level = 1;
  return (at: number, random: () => number) => {
    if (at % SYLLABLE === 0) level = 10 ** ((random() * 12) / 20);
    return level * Math.sin((Math.PI * (at % SYLLABLE)) / SYLLABLE) ** 2;
  };
};
const speech = noise(syllables());
/** Such speech, and a short bang in it that is 25 dB louder. */
const quietly = syllables();
const bang = noise((at, random) => {
  const isBang = at >= 1.5 * MIX_SAMPLE_RATE && at < 1.65 * MIX_SAMPLE_RATE;
  return 0.055 * quietly(at, random) + (isBang ? 1 : 0);
});

/**
 * Mixes plans with the engine of the exports, limiter and all. Every file in them has the same
 * sound, with its peaks at so many dBFS.
 */
const mixerOf =
  (samples: Float32Array) =>
  (peak: number) =>
  (plan: MixPlan): PieceMixer =>
    new SoundMixer(plan, {
      fileOf: async () => new Blob(),
      read: async function* (_, from, to) {
        const start = Math.max(0, Math.floor(from * MIX_SAMPLE_RATE));
        const length = Math.ceil(to * MIX_SAMPLE_RATE) - start;
        const channel = Float32Array.from(
          { length },
          (_value, at) => (samples[(start + at) % samples.length] ?? 0) * 10 ** (peak / 20),
        );
        yield { start, rate: MIX_SAMPLE_RATE, channels: [channel, channel] };
      },
    });
export const songMixer = mixerOf(song);
export const speechMixer = mixerOf(speech);
export const bangMixer = mixerOf(bang);

/** By how many decibels a plan is made louder than the project has it: see `louderMix`. */
export const gainOf = ({ master }: MixPlan): number => 20 * Math.log10(master?.loudness ?? 1);

/** What a meter says of nothing in particular. */
const MEASURED: Measured = {
  seconds: 60,
  integrated: -14,
  shortTermMax: -13,
  momentaryMax: -12,
  truePeak: -3,
  samplePeak: -3,
  clipping: { places: 0, samples: 0 },
  clips: [],
  silences: [],
  silent: false,
  envelope: undefined,
  wave: [],
};

/** A mixer without a sound, with a meter that says what it is told of the plan it had last. */
export function pretended(
  measuredOf: (plan: MixPlan) => Partial<Pick<Measured, "integrated" | "truePeak">>,
) {
  const plans: MixPlan[] = [];
  return {
    plans,
    mixer: (plan: MixPlan): PieceMixer => {
      plans.push(plan);
      return {
        mix: async (_, length) => ({
          length,
          numberOfChannels: 2,
          getChannelData: () => new Float32Array(length),
        }),
      };
    },
    meter: (): MeterPort => ({
      push: () => {},
      result: async () => {
        const plan = plans.at(-1);
        return { ...MEASURED, ...(plan && measuredOf(plan)) };
      },
      close: () => {},
    }),
  };
}
