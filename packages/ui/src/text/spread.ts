import { entryOf } from "@animaquill/core";
import type { PropertyValue } from "@animaquill/schema";
import { trackOfClip } from "../mixer/track-clip.ts";
import type { PreviewedValues } from "../properties/trial.ts";
import type { TimelineModel } from "../timeline/model.ts";

/** How far from the playhead captions still show what people drag, in seconds: plenty to look at. */
const NEAR = 3;

/**
 * What a drag shows of a whole track of captions, on its captions: each of them has it that says
 * nothing about it itself. Only those by the playhead, as nobody sees the others while they drag.
 */
export function spread(
  model: TimelineModel | undefined,
  shown: PreviewedValues,
  frame: number,
): PreviewedValues {
  let values: Map<string, ReadonlyMap<string, PropertyValue | undefined>> | undefined;
  if (!model) return shown;
  const now = frame / model.rate.fps;
  for (const [id, ofTrack] of shown) {
    const track = trackOfClip(id);
    const row = track === undefined ? undefined : model.rows.find((one) => one.id === track);
    if (row?.track.kind !== "caption") continue;
    for (const { clip, start, end } of row.clips) {
      if (end < now - NEAR || start > now + NEAR) continue;
      const own = shown.get(clip.id);
      const theirs = [...ofTrack].filter(
        ([path]) => entryOf(clip.properties ?? {}, path) === undefined && !own?.has(path),
      );
      if (theirs.length === 0) continue;
      values ??= new Map(shown);
      values.set(clip.id, new Map([...theirs, ...(own ?? [])]));
    }
  }
  return values ?? shown;
}
