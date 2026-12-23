import type { EncodedChunk, FrameToEncode } from "@animaquill/render";
import type { EncodedSamples } from "./choice.ts";
import type { ExportCompositor } from "./compositor.ts";

/** So many places of a video are tried, and so many frames at each. */
const PLACES = 4;
const FRAMES = 12;

export type SampleCompositor = Pick<
  ExportCompositor,
  "startEncoding" | "encodeFrame" | "finishEncoding"
>;

/** Which frames stand for all of them: a few short runs, spread over the video. */
export function sampleRuns(
  total: number,
): readonly { readonly from: number; readonly to: number }[] {
  if (total <= PLACES * FRAMES) return total > 0 ? [{ from: 0, to: total }] : [];
  return Array.from({ length: PLACES }, (_, place) => {
    // In the middle of its part, so that what comes in at the start does not count twice.
    const from = Math.round(((place + 0.5) / PLACES) * total - FRAMES / 2);
    return { from, to: from + FRAMES };
  });
}

/**
 * Encodes a few frames of an export the way all of them are going to be, to tell how large the file
 * gets. What comes out goes nowhere. Rejects like the export would when a frame has no picture.
 */
export async function sampleEncoding(
  compositor: SampleCompositor,
  config: VideoEncoderConfig,
  frames: { readonly total: number; at(index: number): FrameToEncode },
  signal: AbortSignal,
): Promise<EncodedSamples | undefined> {
  const runs = sampleRuns(frames.total);
  const keys: number[] = [];
  const deltas: number[] = [];
  await compositor.startEncoding(config, ({ data, key }: EncodedChunk) => {
    (key ? keys : deltas).push(data.byteLength);
  });
  let clock = 0;
  for (const { from, to } of runs) {
    for (let index = from; index < to; index += 1) {
      signal.throwIfAborted();
      const frame = frames.at(index);
      // Times go up by one frame, as an encoder that is told a rate counts on.
      await compositor.encodeFrame({ ...frame, timestamp: clock, keyFrame: index === from });
      clock += frame.duration;
    }
  }
  signal.throwIfAborted();
  await compositor.finishEncoding();
  if (keys.length === 0) return undefined;
  const mean = (sizes: readonly number[]) =>
    sizes.length === 0 ? 0 : sizes.reduce((sum, size) => sum + size, 0) / sizes.length;
  return { key: mean(keys), delta: mean(deltas) };
}
