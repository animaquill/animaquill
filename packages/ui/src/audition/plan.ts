import {
  madeSoundsOf,
  sceneSourceOf,
  type ClipState,
  type ProjectState,
  type TimelineState,
  type TrackState,
} from "@animaquill/core";
import { formatTime, fromSeconds, parseTime, toSeconds } from "@animaquill/schema";

/** Something of the project to look at or listen to on its own, off the timeline. */
export interface AuditionTarget {
  readonly kind: "asset" | "scene" | "sound";
  readonly id: string;
}

/** The project as it would be with only that one thing on its timeline. */
export interface AuditionPlan {
  readonly state: ProjectState;
  readonly timeline: string;
  /** How long it plays. */
  readonly seconds: number;
  /** Of its picture; nothing where it has none. */
  readonly picture: { readonly width: number; readonly height: number } | undefined;
  readonly hasSound: boolean;
}

/** How long before its end the last picture of something is for certain. */
const LAST_PICTURE = 1 / 60;
/** At the very end there is nothing to see any more: this is the last moment that shows. */
export const lastMomentOf = ({ seconds }: Pick<AuditionPlan, "seconds">): number =>
  Math.max(seconds - LAST_PICTURE, 0);

/** Nothing that a timeline of a project can be called. */
export const AUDITION_TIMELINE = "_audition";
/** How long what has no length of its own plays, such as a scene: what a new clip of it takes. */
export const AUDITION_SECONDS = 5;

/**
 * How large the picture is across or down at least: a compositor never shows one larger than it
 * is, and a small video fills its card all the same.
 */
const LEAST_PIXELS = 640;

function atLeast(pixels: number, width: number, height: number) {
  const scale = Math.max(1, pixels / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

const videoTrack: TrackState = { id: "picture", kind: "video", order: 0 };
const audioTrack: TrackState = { id: "sound", kind: "audio", order: 1 };

/**
 * A timeline with one thing on it, for the compositor and the mixer to play as they play any other:
 * what people hear and see before they use something is what they get when they do. Nothing for
 * what does not play, such as a font.
 */
export function auditionPlan(
  project: ProjectState,
  target: AuditionTarget,
): AuditionPlan | undefined {
  const { manifest } = project;
  const [format] = manifest.formats;
  let seconds = AUDITION_SECONDS;
  let picture = format && { width: format.width, height: format.height };
  const parts: { readonly track: TrackState; readonly source: ClipState["source"] }[] = [];
  if (target.kind === "asset") {
    const asset = project.assets?.[target.id];
    if (!asset) return undefined;
    const { kind, info } = asset;
    if (kind !== "video" && kind !== "audio" && kind !== "image") return undefined;
    if (info?.duration !== undefined) seconds = toSeconds(parseTime(info.duration));
    const media = { asset: target.id };
    if (kind !== "audio") parts.push({ track: videoTrack, source: { kind, media } });
    if (kind === "audio" || info?.hasAudio === true)
      parts.push({ track: audioTrack, source: { kind: "audio", media } });
    // In its own shape, not between bars in that of the project.
    if (info?.width && info.height) picture = atLeast(LEAST_PIXELS, info.width, info.height);
  } else if (target.kind === "scene") {
    if (!project.scenes[target.id]) return undefined;
    parts.push({ track: videoTrack, source: { kind: "scene", scene: target.id } });
  } else {
    const stated = project.sounds[target.id]?.params?.find(({ id }) => id === "duration")?.default;
    if (!project.sounds[target.id]) return undefined;
    if (typeof stated === "number" && stated > 0) seconds = stated;
    parts.push({ track: audioTrack, source: { kind: "sound", sound: target.id } });
  }
  if (!(seconds > 0)) return undefined;
  const clips = parts.map(({ track, source }): ClipState => ({
    id: track.id,
    track: track.id,
    start: "0",
    duration: formatTime(fromSeconds(seconds)),
    source,
    ...(target.kind === "sound" && { properties: { "param.duration": seconds } }),
  }));
  const timeline: TimelineState = {
    name: "",
    sections: {},
    tracks: Object.fromEntries(parts.map(({ track }) => [track.id, track])),
    clips: Object.fromEntries(clips.map((clip) => [clip.id, clip])),
    markers: {},
    overrides: {},
  };
  const hasPicture = parts.some(({ track }) => track.kind === "video");
  return {
    state: {
      ...project,
      manifest: {
        ...manifest,
        timelines: [AUDITION_TIMELINE],
        ...(picture && format && { formats: [{ ...format, ...picture }] }),
      },
      // Those of the project play no part. But what their clips say to a scene, such as which font,
      // goes into its revision, and it has to be the same scene here: one that hung in the preview,
      // or took the page down, is known by that.
      timelines: { ...project.timelines, [AUDITION_TIMELINE]: timeline },
    },
    timeline: AUDITION_TIMELINE,
    seconds,
    picture: hasPicture ? picture : undefined,
    hasSound: parts.some(({ track }) => track.kind === "audio"),
  };
}

/**
 * What the plan of something comes to: another one once its file, its code or its parameters are
 * others, and the same whatever else changes in the project.
 */
export function auditionVersion(project: ProjectState, target: AuditionTarget): string {
  if (target.kind === "asset") {
    const asset = project.assets?.[target.id];
    return `${asset?.hash ?? ""}\n${asset?.path ?? ""}`;
  }
  if (target.kind === "scene") {
    const [format] = project.manifest.formats;
    const revision = sceneSourceOf(project, target.id)?.revision ?? "";
    return `${revision} ${format?.width}x${format?.height}`;
  }
  const plan = auditionPlan(project, target);
  const made = plan ? madeSoundsOf(plan.state, plan.timeline) : [];
  return made.map(({ file }) => file).join(" ");
}

/** The most pixels a picture has across or down where it is only a small one on a panel. */
const MOST_PIXELS = 960;

/** How much smaller a picture is drawn there: no more pixels than anybody sees. */
export const auditionScale = ({ width, height }: { width: number; height: number }): number =>
  Math.min(1, MOST_PIXELS / Math.max(width, height));
