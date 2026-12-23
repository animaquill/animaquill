import type { NumberScale } from "../parts/number-entry.ts";
import { formatTimecode, parseTimecode, type FrameRate } from "../timeline/frames.ts";

/** Pixels of dragging that make a frame. */
const PIXELS_PER_FRAME = 4;

/** Moments of a caption in frames, as the timeline writes them, between those next to it. */
export function momentScale(rate: FrameRate, from: number, to: number): NumberScale {
  const kept = (frame: number) => Math.min(Math.max(Math.round(frame), from), Math.max(from, to));
  // A second with Shift, as an arrow key does on the timeline.
  const reach = (shift: boolean) => (shift ? rate.nominal : 1);
  return {
    min: from,
    max: to,
    format: (frame) => formatTimecode(Math.max(0, Math.round(frame)), rate),
    parse(text) {
      const frame = parseTimecode(text.normalize("NFKC"), rate);
      return frame === undefined ? undefined : kept(frame);
    },
    dragged: (start, pixels, { shift }) =>
      kept(start + (pixels / PIXELS_PER_FRAME) * (shift ? 10 : 1)),
    stepped: (start, direction, { shift }) => kept(start + direction * reach(shift)),
  };
}
