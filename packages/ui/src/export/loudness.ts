import { MIX_CHANNELS, MIX_PIECE_SECONDS, MIX_SAMPLE_RATE, type Measured } from "@animaquill/audio";
import { louderMix, type MixPlan } from "@animaquill/core";
import type { MeterPort } from "../look/listens.ts";
import type { PieceMixer } from "./sound.ts";

/**
 * How loud an export is made. Players and platforms turn what is louder than about −14 LUFS down
 * and mostly leave what is quieter as it is, so an export goes there by itself: the mix is measured
 * first, as the project has it, then made louder or quieter as a whole, with the safe limiter of the
 * master behind it, see `louderMix`. What that limiter takes off is not the same before and after,
 * so where it has something to do the mix is measured again as it goes into the file, until that is
 * as loud as it should be, see `fitLoudness`.
 */

/** What an export aims at, in LUFS. */
export const TARGET_LOUDNESS = -14;
/** What the peaks of the finished file stay under, in dBTP. */
export const MOST_TRUE_PEAK = -1;
/**
 * What the limiter holds peaks to, in dBTP: encoding a sound moves its peaks a little, mostly up by
 * less than half a decibel.
 */
export const LOUDNESS_CEILING = -1.5;
/** The most a limiter takes off peaks for the sake of loudness: more can be heard as pumping. */
const MOST_LIMITING = 6;
/** The most a mix is made louder. What is quieter than that has noise that would come up with it. */
const MOST_BOOST = 24;
/** Less sound than this, in seconds, is a few single sounds, which nobody means to be loud. */
const SPARSE_SECONDS = 3;
/** Those get no louder than this, in decibels, and never into the limiter. */
const SPARSE_BOOST = 6;
/** Less than this apart nobody hears, and the mix stays as the project has it. */
const CLOSE_ENOUGH = 0.3;
/** Where no gain gets close, getting closer by less than this is not worth pressing a mix for. */
const HARDLY_CLOSER = 0.5;
/** A guess that can be off by no more than this is not worth measuring for. */
const SURE_ENOUGH = 0.1;
/** Peaks that a limiter held end up a hair under its ceiling: from here on it may have worked. */
const HELD = 0.02;
/** However hard the limiter works, a decibel of gain counts as changing the loudness by this much. */
const LEAST_CHANGE = 0.1;
/** A mix that is too loud, and that less gain made hardly quieter, gets at least this much less. */
const STRIDE = 6;
/** A mix is measured this many times at most, the first time as the project has it. */
const MOST_PASSES = 5;

/** How many seconds of what was measured have a sound. */
export const soundingSeconds = ({ seconds, silences }: Pick<Measured, "seconds" | "silences">) =>
  Math.max(
    0,
    silences.reduce((left, { from, to }) => left - (to - from), seconds),
  );

type Levels = Pick<Measured, "seconds" | "silences" | "integrated" | "truePeak">;

/** The most a mix is made louder: up to the ceiling, and some way into the limiter. */
function mostGain(measured: Levels, ceiling: number): number {
  const room = ceiling - measured.truePeak;
  return soundingSeconds(measured) < SPARSE_SECONDS
    ? Math.min(room, SPARSE_BOOST)
    : Math.min(room + MOST_LIMITING, MOST_BOOST);
}

/**
 * By how many decibels a mix goes to the loudness of an export, if the limiter takes nothing off it.
 * Nothing for silence, and for what is too short to have a loudness.
 */
export function loudnessGain(measured: Levels, ceiling = LOUDNESS_CEILING): number {
  const { integrated, truePeak } = measured;
  if (integrated === undefined || !Number.isFinite(truePeak)) return 0;
  const wanted = TARGET_LOUDNESS - integrated;
  // Peaks over the ceiling are for the limiter: a mix is not made quieter for them.
  const gain = Math.min(wanted, Math.max(0, mostGain(measured, ceiling)));
  // What is right already stays as it is, unless its peaks need the ceiling of an export.
  return Math.abs(gain) < CLOSE_ENOUGH && truePeak <= ceiling ? 0 : gain;
}

/**
 * The mix as it goes into the file: so many decibels louder, with its peaks under the ceiling. With
 * none too, for the peaks; where these are under it already, that leaves every sample as it is.
 */
export const exportedMix = (plan: MixPlan, gain: number): MixPlan =>
  louderMix(plan, gain, LOUDNESS_CEILING);

export interface FittedLoudness {
  /** The mix as the project has it. */
  readonly asIs: Measured;
  /** By how many decibels an export makes it louder, see `exportedMix`. */
  readonly gain: number;
  /** How loud that is then, in LUFS. Nothing for a mix without a loudness. */
  readonly loudness?: number | undefined;
}

/** What an export makes of a mix with some gain. */
interface Reading {
  readonly gain: number;
  readonly loudness: number;
  /** The limiter does nothing with this gain: with less, the mix is as much quieter. */
  readonly free: boolean;
}

/**
 * A reading of a mix that was measured. Where the limiter had nothing to do the loudness goes with
 * the gain: such a reading goes for the most gain that leaves the limiter with nothing to do.
 */
function readingOf(gain: number, loudness: number, truePeak: number, ceiling: number): Reading {
  const room = ceiling - truePeak;
  if (room <= HELD) return { gain, loudness, free: false };
  return { gain: gain + room, loudness: loudness + room, free: true };
}

/** How many decibels are missing to the loudness of an export: less than none where it is too loud. */
const missingTo = ({ loudness }: Reading) => TARGET_LOUDNESS - loudness;
const isClose = (reading: Reading) => Math.abs(missingTo(reading)) <= CLOSE_ENOUGH;
/** How much louder a decibel of gain made a mix, from one reading to another. */
const riseBetween = (a: Reading, b: Reading) => (b.loudness - a.loudness) / (b.gain - a.gain);
const within = (rise: number) => Math.min(1, Math.max(LEAST_CHANGE, rise));
/**
 * How much quieter a decibel less makes a mix that is too loud: the limiter lets go of it, so that is
 * more than it was between the last two readings, and 1 at most.
 */
const fallAfter = (rise: number) => (1 + within(rise)) / 2;

/** The gain to measure after a reading that is not close, or nothing where none does any better. */
function nextGain(before: readonly Reading[], now: Reading, most: number): number | undefined {
  const missing = missingTo(now);
  const [ahead] = before
    .filter(({ gain }) => (gain - now.gain) * missing > 0)
    .toSorted((a, b) => Math.abs(a.gain - now.gain) - Math.abs(b.gain - now.gain));
  if (ahead) {
    // One of the two is too loud and the other too quiet: what is right is between them.
    const isBetween = missingTo(ahead) * missing < 0;
    return isBetween ? now.gain + missing / riseBetween(now, ahead) : undefined;
  }
  const last = before.at(-1);
  if (missing < 0) {
    const rise = last ? riseBetween(last, now) : 0;
    const step = missing / fallAfter(rise);
    return now.gain + (last && rise < LEAST_CHANGE ? Math.min(step, -STRIDE) : step);
  }
  // More gain can also make it quieter, and then no more of it helps: where a bang is louder than
  // the speech around it, the limiter holds the bang, the speech comes up beside it until it counts
  // too, and the whole reads quieter.
  const rise = last ? riseBetween(last, now) : 1;
  if (rise <= 0 || now.gain >= most) return undefined;
  return Math.min(most, now.gain + missing / within(rise));
}

/**
 * Where no reading is close: the one that comes closest, or one that comes nearly as close and
 * changes the mix less. Nobody hears half a decibel, but the punch that is gone from a drum.
 */
function bestOf(readings: readonly Reading[]): Reading | undefined {
  const farFrom = (reading: Reading) => Math.abs(missingTo(reading));
  const closest = Math.min(...readings.map(farFrom));
  return readings
    .filter((reading) => farFrom(reading) < closest + HARDLY_CLOSER)
    .toSorted((a, b) => Math.abs(a.gain) - Math.abs(b.gain))[0];
}

/**
 * Finds the gain that brings a mix to the loudness of an export, and how loud that makes it. While
 * the limiter has nothing to do, the loudness goes with the gain decibel for decibel, and measuring
 * once is enough. Where it works, in the mix as it is or at its new gain, the mix is measured again
 * as the file would get it. What a limiter leaves of the loudness only measuring tells, even whether
 * more gain makes a mix louder at all. So what comes of this was measured, but for a last bit less
 * that can hardly be off: the first that is close, or else the best of what was tried. The first try
 * is what would be right without the limiter. `measure` gets the mix to measure.
 */
export async function fitLoudness(
  plan: MixPlan,
  measure: (plan: MixPlan) => Promise<Measured>,
): Promise<FittedLoudness> {
  const asIs = await measure(plan);
  const { integrated, truePeak } = asIs;
  if (integrated === undefined) return { asIs, gain: 0 };
  const own = plan.master?.limit?.ceiling;
  const ceiling = exportedMix(plan, 0).master?.limit?.ceiling ?? LOUDNESS_CEILING;
  const guess = loudnessGain(asIs, ceiling);
  const most = Math.max(guess, mostGain(asIs, ceiling));
  const readings: Reading[] = [];
  // What a limiter takes only depends on how far the peaks are over its ceiling. So the mix as it is
  // tells what an export makes of it, whose ceiling is lower, with as much less gain: the same, and
  // that much quieter. Without a limiter what is over 0 dBFS was cut off, which tells nothing.
  const lower = ceiling - (own ?? 0);
  const first = readingOf(lower, integrated + lower, truePeak + lower, ceiling);
  if (own !== undefined || first.free) {
    if (first.free && guess <= first.gain) {
      return { asIs, gain: guess, loudness: integrated + guess };
    }
    if (isClose(first)) return { asIs, gain: first.gain, loudness: first.loudness };
    readings.push(first);
  }
  let gain: number | undefined = guess;
  for (let pass = 2; pass <= MOST_PASSES; pass += 1) {
    if (gain === undefined || readings.some((reading) => reading.gain === gain)) break;
    const found = await measure(exportedMix(plan, gain));
    if (found.integrated === undefined) break;
    const now = readingOf(gain, found.integrated, found.truePeak, ceiling);
    const missing = missingTo(now);
    if (missing <= 0) {
      const last = readings.at(-1);
      const fall = now.free ? 1 : fallAfter(last ? riseBetween(last, now) : 0);
      // Without the limiter that is as good as exact, and where it took little it takes next to
      // nothing now.
      if (-missing * (1 / fall - 1) <= SURE_ENOUGH) {
        return { asIs, gain: now.gain + missing / fall, loudness: TARGET_LOUDNESS };
      }
    }
    if (isClose(now)) return { asIs, gain: now.gain, loudness: now.loudness };
    gain = nextGain(readings, now, most);
    readings.push(now);
  }
  const best = bestOf(readings);
  return { asIs, gain: best?.gain ?? guess, loudness: best?.loudness };
}

/** Mixes a stretch piece by piece and measures it. `onProgress` gets how much of it is done, 0–1. */
export async function measureMix(
  mixer: Pick<PieceMixer, "mix">,
  meter: MeterPort,
  { from, to }: { readonly from: number; readonly to: number },
  signal: AbortSignal,
  onProgress?: (done: number) => void,
): Promise<Measured> {
  const total = Math.round((to - from) * MIX_SAMPLE_RATE);
  const piece = MIX_PIECE_SECONDS * MIX_SAMPLE_RATE;
  for (let done = 0; done < total; done += piece) {
    signal.throwIfAborted();
    onProgress?.(done / total);
    const frames = Math.min(piece, total - done);
    const mixed = await mixer.mix(from + done / MIX_SAMPLE_RATE, frames);
    meter.push(
      Array.from({ length: MIX_CHANNELS }, (_, channel) =>
        mixed.getChannelData(Math.min(channel, mixed.numberOfChannels - 1)).subarray(0, frames),
      ),
    );
  }
  signal.throwIfAborted();
  return meter.result(false);
}
