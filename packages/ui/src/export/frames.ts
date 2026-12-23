import type { RenderPlan } from "@animaquill/core";
import type { FrameToEncode } from "@animaquill/render";

/** A key frame every this many seconds, which is what seeking in a player costs at most. */
export const KEY_FRAME_SECONDS = 2;
/**
 * What an export keeps of where it got, every ten seconds of the video. A crash costs at most that,
 * and each time the encoder has to empty itself, which costs a moment.
 */
const KEY_FRAMES_PER_SEGMENT = 5;
/** Seconds are floats, frames are not. */
export const FRAME_TOLERANCE = 1e-6;

/** The frames of a range, at the rate of the format. Times of the file start at zero. */
export function framesOf(
  { from, to }: { readonly from: number; readonly to: number },
  { num, den }: RenderPlan["scenes"]["fps"],
): {
  readonly total: number;
  /** Frames from one place to go on from to the next. Each of them is a key frame. */
  readonly segment: number;
  at(index: number): FrameToEncode;
} {
  const total = Math.max(Math.ceil(((to - from) * num) / den - FRAME_TOLERANCE), 0);
  const keyEvery = Math.max(Math.round((KEY_FRAME_SECONDS * num) / den), 1);
  const micros = (index: number) => Math.round((index * 1e6 * den) / num);
  return {
    total,
    segment: keyEvery * KEY_FRAMES_PER_SEGMENT,
    at: (index) => ({
      index,
      seconds: from + (index * den) / num,
      timestamp: micros(index),
      duration: micros(index + 1) - micros(index),
      keyFrame: index % keyEvery === 0,
    }),
  };
}
