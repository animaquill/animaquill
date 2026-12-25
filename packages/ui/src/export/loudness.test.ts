import { SoundMeter, type Measured } from "@animaquill/audio/meter";
import type { MixMaster, MixPlan } from "@animaquill/core";
import { describe, expect, it, vi } from "vitest";
import { localMeter } from "../look/listens.ts";
import { bangMixer, gainOf, songMixer, SOUND_SECONDS, speechMixer } from "./loudness-support.ts";
import {
  exportedMix,
  fitLoudness,
  LOUDNESS_CEILING,
  loudnessGain,
  measureMix,
  TARGET_LOUDNESS,
} from "./loudness.ts";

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
    expect(loudnessGain(measured({ integrated: -13.8, truePeak: -3 }))).toBe(0);
  });

  it("leaves large peaks to the limiter, and does not make the whole quieter for them", () => {
    expect(loudnessGain(measured({ integrated: -13.8, truePeak: 2 }))).toBeCloseTo(-0.2);
    expect(loudnessGain(measured({ integrated: -14.2, truePeak: 2 }))).toBeCloseTo(0.2);
  });

  it("presses no further into a limiter that has a lower ceiling", () => {
    expect(loudnessGain(measured({ integrated: -23, truePeak: -6 }), -6)).toBeCloseTo(6);
  });
});

/** A project with one sound and nothing done to it, but for its master. */
const planOf = (master?: MixMaster): MixPlan => ({
  sounds: [{ id: "s", file: "f", track: "t", start: 0, end: SOUND_SECONDS, offset: 0, gain: 1 }],
  tracks: [{ id: "t", gain: 1, muted: false, solo: false }],
  ...(master && { master }),
});
/** As it is where people did nothing to it: with the safe limiter on. */
const LIMITED: MixMaster = { gain: 1, limit: { ceiling: -1 } };

/** Measures all of a mix. */
const measureAll = (mixer: ReturnType<typeof songMixer>, plan: MixPlan) =>
  measureMix(
    mixer(plan),
    localMeter({ rate: RATE, channels: 2, seconds: SOUND_SECONDS }),
    { from: 0, to: SOUND_SECONDS },
    new AbortController().signal,
  );

describe("the mix of an export", () => {
  const samplesOf = async (mixer: ReturnType<typeof songMixer>, plan: MixPlan) =>
    (await mixer(plan).mix(0, RATE)).getChannelData(0);

  it("has its limiter even without any gain, which leaves alone what is under its ceiling", async () => {
    const plan = planOf({ gain: 1 });
    expect(exportedMix(plan, 0).master?.limit?.ceiling).toBe(LOUDNESS_CEILING);
    const quiet = songMixer(-3);
    const asIs = await samplesOf(quiet, plan);
    expect(await samplesOf(quiet, exportedMix(plan, 0))).toEqual(asIs);
  });

  it("is that of the project, only quieter, where its ceiling is as much lower", async () => {
    // That is why the mix as it is tells how loud it is in a file: nobody has to measure that.
    const plan = planOf(LIMITED);
    const asIs = await measureAll(speechMixer(4), plan);
    const file = await measureAll(speechMixer(4), exportedMix(plan, LOUDNESS_CEILING + 1));
    expect(asIs.truePeak).toBeCloseTo(-1, 1);
    expect(file.integrated).toBeCloseTo((asIs.integrated ?? NaN) - 0.5, 3);
    expect(file.truePeak).toBeCloseTo(asIs.truePeak - 0.5, 3);
  });
});

describe("fitting a mix to the loudness of an export", () => {
  /** Fits a mix, and measures what goes into the file then. `passes` is how often it was measured. */
  const fitted = async (mixer: ReturnType<typeof songMixer>, master: MixMaster) => {
    const plan = planOf(master);
    const measure = vi.fn((of: MixPlan) => measureAll(mixer, of));
    const found = await fitLoudness(plan, measure);
    const passes = measure.mock.calls.length;
    const inFile = async (gain: number) => await measure(exportedMix(plan, gain));
    const file = await inFile(found.gain);
    return {
      ...found,
      passes,
      inFile: file.integrated ?? NaN,
      peak: file.truePeak,
      loudnessWith: async (gain: number) => (await inFile(gain)).integrated ?? NaN,
    };
  };
  const expectRight = ({ inFile, loudness, peak }: Awaited<ReturnType<typeof fitted>>) => {
    expect(Math.abs(inFile - TARGET_LOUDNESS)).toBeLessThan(0.3);
    expect(loudness).toBeCloseTo(inFile, 1);
    expect(peak).toBeLessThanOrEqual(LOUDNESS_CEILING);
  };

  it("brings a loud mix to it whose peaks the limiter of the project holds", async () => {
    const song = await fitted(songMixer(2), LIMITED);
    expect(song.asIs.truePeak).toBeCloseTo(-1, 1);
    expectRight(song);
    // Turned down, nothing gets to the limiter any more, and the second time says all there is.
    expect(song.inFile).toBeCloseTo(TARGET_LOUDNESS, 2);
    expect(song.passes).toBe(2);
    // Here the limiter still has something to do at the loudness of an export.
    expectRight(await fitted(speechMixer(6), LIMITED));
  });

  it("brings a quiet mix to it whose peaks the limiter holds then", async () => {
    const speech = await fitted(speechMixer(-8), LIMITED);
    expect(speech.asIs.integrated).toBeLessThan(-23);
    expect(speech.peak).toBeCloseTo(LOUDNESS_CEILING, 1);
    expectRight(speech);
  });

  it("brings a mix to it whose peaks were cut off, without a limiter", async () => {
    expectRight(await fitted(songMixer(6), { gain: 1 }));
    expectRight(await fitted(speechMixer(3), { gain: 1 }));
  });

  it("holds the peaks of what is about as loud as it should be", async () => {
    for (const [peak, now] of [
      [2.2, -14.2],
      [2.6, -13.8],
    ] as const) {
      const speech = await fitted(speechMixer(peak), { gain: 1 });
      expect(speech.asIs.integrated).toBeCloseTo(now, 1);
      expect(speech.asIs.truePeak).toBeGreaterThan(0);
      expectRight(speech);
    }
  });

  it("measures a mix once where the limiter has nothing to do", async () => {
    for (const [peak, change] of [
      [-12, 5.5],
      [-3, -3.5],
    ] as const) {
      const song = await fitted(songMixer(peak), LIMITED);
      expect(song.gain).toBeCloseTo(change, 0);
      expectRight(song);
      expect(song.passes).toBe(1);
    }
  });

  it("measures a mix once that its own limiter holds, where it is right with the one of a file", async () => {
    const speech = await fitted(speechMixer(3.8), LIMITED);
    expect(speech.gain).toBeCloseTo(-0.5);
    expectRight(speech);
    expect(speech.passes).toBe(1);
  });

  it("does not press a mix that only gets quieter for it", async () => {
    // The limiter holds the bang, and the speech comes up beside it until it counts too.
    const bang = await fitted(bangMixer(-6), LIMITED);
    expect(bang.inFile - (await bang.loudnessWith(bang.gain + 6))).toBeGreaterThan(1);
    // So it gets all the gain that leaves the limiter with nothing to do, and no more.
    expect(bang.gain).toBeCloseTo(LOUDNESS_CEILING - bang.asIs.truePeak);
    expect(bang.loudness).toBeCloseTo(bang.inFile, 1);
  });

  it("leaves a mix alone whose limiter holds it at the same loudness with any gain", async () => {
    const song = await fitted(songMixer(8), { gain: 1, limit: { ceiling: -12 } });
    expect(await song.loudnessWith(6)).toBeCloseTo(song.inFile, 1);
    expect(song.gain).toBe(0);
    expect(song.loudness).toBeCloseTo(song.inFile, 3);
  });

  /** Fits a mix that a meter says this of, first of all and then of every gain. */
  const told = async (
    first: Partial<Measured>,
    then: (gain: number) => Partial<Measured>,
    master = LIMITED,
  ) => {
    const gains: number[] = [];
    const found = await fitLoudness(planOf(master), async (of) => {
      const gain = gainOf(of);
      const levels = gains.length === 0 ? first : then(gain);
      gains.push(gain);
      return { ...measured(), ...levels } as Measured;
    });
    return { ...found, gains };
  };
  /** Peaks that a limiter holds, as they are in a file. */
  const HELD_PEAK = LOUDNESS_CEILING - 0.01;
  /**
   * A mix at −20 LUFS that needs 6 dB more and may get 7.5, with this loudness then for every gain:
   * the limiter has something to do from 1.5 dB on.
   */
  const pressed = (loudnessWith: (gain: number) => number) =>
    told({ integrated: -20, truePeak: -3 }, (gain) => ({
      integrated: loudnessWith(gain),
      truePeak: HELD_PEAK,
    }));

  it("does not measure again what stays as it is", async () => {
    const right = await told({ integrated: -14.1, truePeak: -2 }, () => ({}));
    expect(right).toMatchObject({ gain: 0, loudness: -14.1, gains: [0] });
    const silent = await told({ integrated: undefined, truePeak: -Infinity }, () => ({}));
    expect(silent).toMatchObject({ gain: 0, gains: [0] });
    expect(silent.loudness).toBeUndefined();
  });

  it("measures again what is about right, where an export takes more off its peaks", async () => {
    const quieter = () => ({ integrated: -14.2, truePeak: HELD_PEAK });
    // The ceiling of an export is half a decibel lower than the one that held these peaks,
    const held = await told({ integrated: -13.9, truePeak: -1.01 }, quieter);
    expect(held.gains).toEqual([0, expect.closeTo(-0.1)]);
    // and these were cut off so far, which says nothing of what a limiter makes of them.
    const cut = await told({ integrated: -12.5, truePeak: 3 }, quieter, { gain: 1 });
    expect(cut.gains).toEqual([0, expect.closeTo(-1.5)]);
  });

  it("does not measure a third time where the limiter hardly works any more", async () => {
    // One peak is still over the ceiling at the first gain: 0.8 dB are missing, with 0.9 for each.
    const { gain, loudness, gains } = await told({ integrated: -7, truePeak: -1.01 }, () => ({
      integrated: -13.2,
      truePeak: HELD_PEAK,
    }));
    expect(gains).toEqual([0, expect.closeTo(-7)]);
    expect(gain).toBeCloseTo(-7.85, 1);
    expect(loudness).toBe(TARGET_LOUDNESS);
  });

  it("takes a gain that is close as it was measured, and does not guess at a better one", async () => {
    const { gain, loudness, gains } = await pressed(() => -14.25);
    expect(gains).toEqual([0, expect.closeTo(6)]);
    expect(gain).toBeCloseTo(6);
    expect(loudness).toBe(-14.25);
  });

  it("finds what is between a gain that is too little and one that is too much", async () => {
    // A decibel is missing at the first try, and 3 dB more gain, by how it went so far, are 0.8 too
    // many: the limiter took less of those than of the ones before.
    const { gain, loudness, gains } = await told({ integrated: -24, truePeak: -10 }, (tried) => ({
      integrated: -15 + 0.6 * (tried - 10),
      truePeak: HELD_PEAK,
    }));
    expect(gains).toEqual([0, expect.closeTo(10), expect.closeTo(13), expect.closeTo(gain)]);
    expect(gain).toBeCloseTo(10 + 1 / 0.6);
    expect(loudness).toBeCloseTo(TARGET_LOUDNESS);
  });

  it("gets no louder for the limiter than it may, and says how loud that is", async () => {
    // It takes half of every decibel over its ceiling, and 6 dB over that is all it may.
    const { gain, loudness, gains } = await pressed((tried) => -18.5 + 0.5 * (tried - 1.5));
    expect(gains).toEqual([0, expect.closeTo(6), expect.closeTo(7.5)]);
    expect(gain).toBeCloseTo(7.5);
    expect(loudness).toBeCloseTo(-15.5);
    // This one may only get as loud as the first try, which gets measured all the same.
    const far = await told({ integrated: -26, truePeak: -4 }, (tried) => ({
      integrated: -26 + tried - 1.5,
      truePeak: HELD_PEAK,
    }));
    expect(far.gains).toEqual([0, expect.closeTo(8.5)]);
    expect(far.gain).toBeCloseTo(8.5);
    expect(far.loudness).toBeCloseTo(-19);
  });

  it("tries no more gain where that made it quieter, and takes the best of what it tried", async () => {
    const turning = (at: number) => (tried: number) =>
      tried < at ? -18.5 + 0.5 * (tried - 1.5) : -17 - (tried - at);
    // Quieter at the first try than before the limiter had anything to do,
    const soon = await pressed(turning(3));
    expect(soon.gains).toEqual([0, expect.closeTo(6)]);
    expect(soon.gain).toBeCloseTo(1.5);
    expect(soon.loudness).toBeCloseTo(-18.5);
    // and only with all the gain it may get.
    const late = await pressed(turning(6.5));
    expect(late.gains).toEqual([0, expect.closeTo(6), expect.closeTo(7.5)]);
    expect(late.gain).toBeCloseTo(6);
    expect(late.loudness).toBeCloseTo(-16.25);
  });

  it("does not press a mix harder for what nobody hears", async () => {
    // Out of reach either way, and 1.5 dB more in the limiter would get 0.4 dB closer.
    const drums = await pressed((tried) => -15.5 + 0.4 * ((tried - 6) / 1.5));
    expect(drums.gains).toEqual([0, expect.closeTo(6), expect.closeTo(7.5)]);
    expect(drums.gain).toBeCloseTo(6);
    expect(drums.loudness).toBeCloseTo(-15.5);
  });

  it("goes by the ceiling the project has, where that is lower than the one of an export", async () => {
    const low = { gain: 1, limit: { ceiling: -6 } };
    const held = () => ({ integrated: -18, truePeak: -6.01 });
    const { gain, gains } = await told({ integrated: -23, truePeak: -7 }, held, low);
    expect(gain).toBeCloseTo(7);
    expect(gains).toEqual([0, expect.closeTo(7)]);
  });

  it("gets a loud mix out of a limiter that holds all of it, however little is too much", async () => {
    // Down to 9.5 dB less the limiter keeps it at one loudness, which is half a decibel too much.
    const { gain, loudness, gains } = await told({ integrated: -13, truePeak: -1.01 }, (tried) => {
      const under = Math.min(0, tried + 9.5);
      return { integrated: -13.5 + under, truePeak: Math.min(HELD_PEAK, LOUDNESS_CEILING + under) };
    });
    expect(gains.length).toBeLessThanOrEqual(4);
    expect(gain).toBeCloseTo(-10);
    expect(loudness).toBeCloseTo(TARGET_LOUDNESS);
  });

  it("comes to an end where no gain changes a thing, and changes nothing then", async () => {
    const stuck = () => ({ integrated: -12, truePeak: -12.01 });
    const found = await told(stuck(), stuck, { gain: 1, limit: { ceiling: -12 } });
    expect(found.gains.length).toBeLessThanOrEqual(5);
    expect(found).toMatchObject({ gain: 0, loudness: -12 });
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
