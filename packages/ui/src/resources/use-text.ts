import {
  orderedTracks,
  type ProjectState,
  type ResourceUse,
  type TimelineState,
} from "@animaquill/core";
import { parseTime, toSeconds } from "@animaquill/schema";
import type { TFunction } from "i18next";
import { textOf } from "../properties/names.ts";

/** What a track of the timeline is called, as its header says: its name, or "音频 2". */
function trackNameOf(t: TFunction, timeline: TimelineState, id: string): string | undefined {
  const track = timeline.tracks[id];
  if (!track) return undefined;
  const number = orderedTracks(timeline)
    .filter(({ kind }) => kind === track.kind)
    .findIndex((each) => each.id === id);
  return track.name ?? t(`timeline.track.${track.kind}`, { number: number + 1 });
}

/** Where an effect of the mix is, a track or the master, in words; undefined for a clip. */
function mixPlaceOf(
  t: TFunction,
  timeline: TimelineState | undefined,
  use: ResourceUse,
): string | undefined {
  if (use.master) return t("library.uses.master");
  if (use.track !== undefined) {
    const name = timeline && trackNameOf(t, timeline, use.track);
    return name === undefined ? t("library.uses.gone") : t("library.uses.track", { name });
  }
  return undefined;
}

/** Where a resource is used, in words: which clip, which part of it, when, and in which version. */
export function labelOfUse(t: TFunction, state: ProjectState, use: ResourceUse): string {
  const timeline = state.timelines[use.timeline];
  const mix = mixPlaceOf(t, timeline, use);
  if (mix !== undefined) return mix;
  const clip = use.clip === undefined ? undefined : timeline?.clips[use.clip];
  if (!clip) return t("library.uses.gone");
  const kind = clip.source.kind;
  const name = clip.name ?? textOf(t, `timeline.kind.${kind}`, kind);
  let seconds = 0;
  try {
    seconds = toSeconds(parseTime(clip.start));
  } catch {
    // The time shows as 0:00.
  }
  const whole = Math.floor(seconds);
  const time = `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
  const place =
    use.join !== undefined
      ? t("library.uses.join", { name, time })
      : use.edge !== undefined
        ? t(`library.uses.${use.edge}`, { name, time })
        : use.effect !== undefined
          ? t("library.uses.effect", { name, time })
          : t("library.uses.clip", { name, time });
  return use.version === undefined
    ? place
    : t("library.uses.version", { place, version: use.version });
}

/** Where a resource is used, with the timeline and the track: "主时间轴 · 视频 1 · 红，0:03". */
export function placeOfUse(t: TFunction, state: ProjectState, use: ResourceUse): string {
  const timeline = state.timelines[use.timeline];
  const clip = use.clip === undefined ? undefined : timeline?.clips[use.clip];
  const parts = [timeline?.name ?? use.timeline];
  const trackName = clip && timeline && trackNameOf(t, timeline, clip.track);
  if (trackName !== undefined) parts.push(trackName);
  parts.push(labelOfUse(t, state, use));
  return parts.join(" · ");
}
