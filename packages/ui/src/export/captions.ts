import {
  buildRenderPlan,
  subtitlesOf,
  writeSubtitles,
  type ProjectState,
  type RenderPlan,
} from "@animaquill/core";
import { fromSeconds } from "@animaquill/schema";
import type { CaptionsChoice } from "./request.ts";

/** What becomes of captions in an export: in the picture, in a file next to the video, or both. */

export const IN_PICTURE: CaptionsChoice = { inPicture: true, file: false };

/** Whether a timeline has captions that show. */
export function hasCaptions(state: ProjectState, timeline: string): boolean {
  const found = state.timelines[timeline];
  return found !== undefined && subtitlesOf(state, found).length > 0;
}

/** The plan of a version of a timeline, with its captions in the picture or without them. */
export const captionedPlan = (
  state: ProjectState,
  timeline: string,
  format: string,
  { inPicture }: Pick<CaptionsChoice, "inPicture"> = IN_PICTURE,
): RenderPlan | undefined =>
  buildRenderPlan(state, timeline, { format }, undefined, { captions: inPicture });

/** The captions of a stretch as the file next to a video of it. Nothing where it has none. */
export function captionFileOf(
  state: ProjectState,
  timeline: string,
  { from, to }: { readonly from: number; readonly to: number },
): string | undefined {
  const found = state.timelines[timeline];
  if (!found) return undefined;
  const text = writeSubtitles(subtitlesOf(state, found), {
    format: "srt",
    from: fromSeconds(from),
    to: fromSeconds(to),
  });
  return text === "" ? undefined : text;
}
