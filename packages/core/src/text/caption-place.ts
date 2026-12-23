import type { Properties } from "@animaquill/schema";
import { isCaption } from "../caption-time.ts";
import {
  entryOf,
  orderedTracks,
  type ClipState,
  type ProjectState,
  type TimelineState,
} from "../model.ts";
import { firstValue, formatOf } from "../render-plan.ts";
import { inherited } from "./inherit.ts";
import { layoutText, type Measure } from "./layout.ts";
import { textWidth } from "./script.ts";
import { textAreaOf, textContentOf, widestIn } from "./source.ts";
import { layoutStyleOf, textValue } from "./style.ts";
import { NEW_CAPTIONS, textStyleOf } from "./styles.ts";

/** Between the captions of two tracks, as a share of the size of the new ones. */
const GAP = 0.3;
/** However many are below, new ones stay in this share of where texts go. */
const MOST = 0.6;

/** About how wide a text gets: close enough to know its lines, without a font. */
const measure: Measure = (text, { size }) => textWidth(text) * size;

/** How far up from their line at the bottom the captions of the tracks there reach, as a number below 0. */
function reachOf(state: ProjectState, timeline: TimelineState, maxWidth: number): number {
  const byTrack = new Map<string, ClipState[]>();
  for (const clip of Object.values(timeline.clips)) {
    if (!isCaption(timeline, clip)) continue;
    const there = byTrack.get(clip.track);
    if (there) there.push(clip);
    else byTrack.set(clip.track, [clip]);
  }
  let reach = 0;
  for (const track of orderedTracks(timeline)) {
    if (track.kind !== "caption") continue;
    const looks = (byTrack.get(track.id) ?? []).flatMap((clip) => {
      // One that people put somewhere else says nothing about where the others are.
      const own = Object.keys(clip.properties ?? {});
      if (own.some((path) => path === "text.place" || path === "transform.y")) return [];
      const { properties } = inherited(clip, track);
      return [{ properties, content: textContentOf(state, clip) }];
    });
    // Nothing on it yet: as high as one line.
    if (looks.length === 0)
      looks.push({ properties: track.properties ?? {}, content: { text: "字" } });
    for (const { properties, content } of looks) {
      const valueOf = (path: string) => firstValue(entryOf(properties, path));
      const number = (path: string) => textValue(path, valueOf) as number;
      if (!String(textValue("text.place", valueOf)).startsWith("bottom")) continue;
      const { height } = layoutText(content, layoutStyleOf(properties), { measure, maxWidth });
      reach = Math.min(reach, number("transform.y") - height * number("transform.scale"));
    }
  }
  return reach;
}

/**
 * How a new track of captions has them look, whoever makes it: as all new ones do, and above the
 * captions of the tracks that are there already, so that two at once can both be read.
 */
export function newCaptionLook(state: ProjectState, timeline: TimelineState): Properties {
  const look = textStyleOf(state, NEW_CAPTIONS);
  const format = formatOf(state);
  if (!format) return look;
  const reach = reachOf(state, timeline, widestIn(format));
  if (reach === 0) return look;
  const { top, bottom } = textAreaOf(format);
  const gap = GAP * (firstValue(entryOf(look, "text.size")) as number);
  const up = Math.max(reach - gap, (top - bottom) * MOST);
  return { ...look, "transform.y": Math.round(up) };
}
