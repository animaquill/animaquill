import { MIX_CHANNELS, MIX_PIECE_SECONDS, MIX_SAMPLE_RATE, type Measured } from "@animaquill/audio";
import type { MeterPort } from "../look/listens.ts";
import type { PieceMixer } from "./sound.ts";

/**
 * How loud an export is made. Players and platforms turn what is louder than about −14 LUFS down
 * and mostly leave what is quieter as it is, so an export goes there by itself: the mix is measured
 * first, as it is exported, then made louder or quieter as a whole, with the safe limiter of the
 * master behind it, see `louderMix`.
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

/** How many seconds of what was measured have a sound. */
export const soundingSeconds = ({ seconds, silences }: Pick<Measured, "seconds" | "silences">) =>
  Math.max(
    0,
    silences.reduce((left, { from, to }) => left - (to - from), seconds),
  );

/**
 * By how many decibels a mix goes to the loudness of an export. Nothing for silence, and for what is
 * too short to have a loudness.
 */
export function loudnessGain(
  measured: Pick<Measured, "seconds" | "silences" | "integrated" | "truePeak">,
  target = TARGET_LOUDNESS,
): number {
  const { integrated, truePeak } = measured;
  if (integrated === undefined || !Number.isFinite(truePeak)) return 0;
  const wanted = target - integrated;
  const room = LOUDNESS_CEILING - truePeak;
  if (wanted <= 0) return wanted > -CLOSE_ENOUGH ? Math.min(0, room) : wanted;
  const most =
    soundingSeconds(measured) < SPARSE_SECONDS
      ? Math.min(room, SPARSE_BOOST)
      : Math.min(room + MOST_LIMITING, MOST_BOOST);
  const gain = Math.min(wanted, most);
  // Peaks over the ceiling are for the limiter: a mix is not made quieter for them.
  return gain < CLOSE_ENOUGH ? 0 : gain;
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
