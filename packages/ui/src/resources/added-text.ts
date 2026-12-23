import type { TFunction } from "i18next";
import type { MediaAdded } from "../timeline/editor.ts";
import { formatTimecode, type FrameRate } from "../timeline/frames.ts";

/** A moment as people read it, without the frame when it is on a whole second: 0:12. */
function shortTimecode(frame: number, rate: FrameRate | undefined): string {
  if (!rate) return "";
  const full = formatTimecode(frame, rate);
  return frame % rate.nominal === 0 ? full.replace(/\/\d+$/, "") : full;
}

/** Where something went on the timeline, in words: which tracks, and when. */
export const addedText = (
  t: TFunction,
  { tracks, frame }: MediaAdded,
  rate: FrameRate | undefined,
): string =>
  t("assetPanel.added", {
    tracks: tracks
      .map(({ kind, number, name }) => name ?? t(`timeline.track.${kind}`, { number }))
      .join("、"),
    start: shortTimecode(frame, rate),
  });
