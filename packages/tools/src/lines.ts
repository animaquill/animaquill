import {
  clipEnd,
  clipNameOf,
  effectsOf,
  placedSections,
  type ClipState,
  type ProjectState,
  type TimelineState,
  clipOffset,
  clipStart,
  mediaAt,
  timeMapOf,
  timeOf,
  loopLength,
  mediaMapOf,
} from "@animaquill/core";
import { isAnimation, type Asset, type Transition, parseTime, toSeconds } from "@animaquill/schema";
import { named, quoted } from "./context.ts";
import { seconds } from "./times.ts";

/**
 * Objects as results show them: one compact line each, the id first and unquoted, the name quoted,
 * times in seconds as `start..end`, the rest as `key=value` with the keys that operations take, so
 * that what the model reads it can write back.
 */

const end = (clip: ClipState) => {
  try {
    return seconds(clipEnd(clip));
  } catch {
    return "?";
  }
};

/** What a clip shows, as `asset=…`, `scene=…` and the like. */
export function sourceText(source: unknown): string {
  const value = (source ?? {}) as Record<string, unknown>;
  const kind = String(value.kind ?? "?");
  const media = value.media as Record<string, unknown> | undefined;
  if (media?.asset !== undefined) return `${kind} asset=${String(media.asset)}`;
  if (kind === "scene" || kind === "sound") return `${kind}=${String(value[kind])}`;
  if (kind === "color") return `color=${String(value.color)}`;
  if (kind === "text") {
    const { text, second } = value;
    const said = typeof text === "string" ? `text=${quoted(text)}` : "text";
    return typeof second === "string" ? `${said} second=${quoted(second)}` : said;
  }
  return `kind=${kind}`;
}

/** A transition, as `fade(0.5)`. */
export function transitionText(transition: Partial<Transition> | undefined): string {
  if (!transition) return "none";
  return `${String(transition.type)}(${transition.duration === undefined ? "?" : seconds(String(transition.duration))})`;
}

const rounded = (value: number) => String(Math.round(value * 1000) / 1000);

/**
 * How fast a clip with a speed goes and which seconds of its media it goes over, first to last.
 * Nothing for one at its own speed: its media is where its clock is. Of one that starts over, where
 * it starts, and how many seconds of its media each time around has.
 */
function speedParts(state: ProjectState, clip: ClipState): readonly string[] {
  const time = timeOf(clip);
  if (!time) return [];
  const map = mediaMapOf(state, clip);
  let from: number;
  let to: number;
  try {
    from = toSeconds(clipOffset(clip));
    to = from + toSeconds(parseTime(clip.duration));
  } catch {
    return [];
  }
  const [first, last] = [mediaAt(map, from), mediaAt(map, to)];
  if (time.speed === 0) return [`frozen@${rounded(first)}`];
  // One that starts over keeps count of where it is in this too, at its own speed.
  if (clip.loop && time.speed === 1 && !time.reverse) return [];
  const speed =
    typeof time.speed === "number"
      ? String(time.speed)
      : `curve(${time.speed.map((point) => `${seconds(point.at)}@${point.speed}`).join(",")})`;
  return [
    `speed=${speed}`,
    ...(time.reverse ? ["reversed"] : []),
    ...(map?.loop === undefined
      ? [`media=${rounded(first)}..${rounded(last)}`]
      : [`media-start=${rounded(first)}`, `loop-length=${rounded(map.loop)}`]),
  ];
}

/**
 * Pairs of a second of the media of a clip and its moment on the timeline, where its speed changes
 * and at both ends: in between it goes evenly. Nothing for a clip without a speed. The seconds of
 * one that starts over go on past its length, which the line says then.
 */
export function mapLine(state: ProjectState, clip: ClipState): string | undefined {
  const map = timeMapOf(clip);
  if (!map) return undefined;
  try {
    const start = toSeconds(clipStart(clip));
    const offset = toSeconds(clipOffset(clip));
    const last = offset + toSeconds(parseTime(clip.duration));
    const inside = (map.knots ?? [])
      .map(({ clock }) => map.direction * (clock - (map.start ?? 0)))
      .filter((clock) => clock > offset && clock < last)
      .toSorted((a, b) => a - b);
    const pairs = [offset, ...inside, last].map((clock) => [
      rounded(mediaAt(map, clock)),
      rounded(start + clock - offset),
    ]);
    const length = loopLength(state, clip);
    const loops =
      length === undefined
        ? ""
        : `; it starts over every ${rounded(toSeconds(length))} seconds of media: take off or add that until a second is within it`;
    return `  map (seconds of its media, seconds on the timeline${loops}): ${JSON.stringify(pairs)}`;
  } catch {
    return undefined;
  }
}

/** One clip, as timeline lists show it, called what people see it called. Its words come later. */
export function clipLine(state: ProjectState, clip: ClipState): string {
  const words = typeof (clip.source as { readonly text?: unknown }).text === "string";
  const properties = Object.entries(clip.properties ?? {});
  const animated = properties.filter(([, value]) => isAnimation(value)).length;
  const effects = effectsOf(clip).map(({ id, type }) => (id === type ? type : `${id}:${type}`));
  const parts = [
    named(clip.id, clip.name || (words ? undefined : clipNameOf(state, clip))),
    `track=${clip.track}`,
    `${seconds(clip.start)}..${end(clip)}`,
    sourceText(clip.source),
    ...(clip.offset !== undefined ? [`offset=${seconds(clip.offset)}`] : []),
    ...speedParts(state, clip),
    ...(clip.loop ? ["loop"] : []),
    ...(clip.hidden ? ["hidden"] : []),
    ...(clip.draft ? ["draft"] : []),
    ...(clip.link !== undefined ? [`link=${clip.link}`] : []),
    ...(clip.enter ? [`enter=${transitionText(clip.enter)}`] : []),
    ...(clip.exit ? [`exit=${transitionText(clip.exit)}`] : []),
    ...(effects.length > 0 ? [`effects=${effects.join(",")}`] : []),
    ...(properties.length > 0 ? [`props=${properties.length}`] : []),
    ...(animated > 0 ? [`animated=${animated}`] : []),
  ];
  return parts.join(" ");
}

/** How much of the text of a caption its line has, in characters: nearly always all of it. */
const MAX_SAID = 300;

const said = (text: unknown): string => {
  if (typeof text !== "string") {
    const key = (text as { readonly string?: unknown } | undefined)?.string;
    return `string=${String(key)}`;
  }
  return JSON.stringify(text.length > MAX_SAID ? `${text.slice(0, MAX_SAID)}…` : text);
};

/** A caption, short, as there are many: `id start..end "text"`, and its track where that is open. */
export function captionLine(clip: ClipState, withTrack: boolean): string {
  const { text, second, words } = clip.source as Readonly<Record<string, unknown>>;
  const properties = Object.keys(clip.properties ?? {}).length;
  const parts = [
    named(clip.id, clip.name),
    ...(withTrack ? [`track=${clip.track}`] : []),
    `${seconds(clip.start)}..${end(clip)}`,
    said(text),
    ...(second !== undefined ? [`second=${said(second)}`] : []),
    ...(Array.isArray(words) ? [`words=${words.length}`] : []),
    ...(clip.hidden ? ["hidden"] : []),
    ...(clip.draft ? ["draft"] : []),
    ...(clip.link !== undefined ? [`link=${clip.link}`] : []),
    ...(clip.enter ? [`enter=${transitionText(clip.enter)}`] : []),
    ...(clip.exit ? [`exit=${transitionText(clip.exit)}`] : []),
    ...(properties > 0 ? [`props=${properties}`] : []),
  ];
  return parts.join(" ");
}

/** The sections of a timeline, end to end, in one line. */
export function sectionsLine(timeline: TimelineState): string {
  const parts = placedSections(timeline).map((section) => {
    const own = section.follows ? " (no duration: ends with the last clip)" : "";
    const span = `${seconds(section.start)}..${seconds(section.end)}`;
    return `${named(section.id, section.name)} ${span}${own}`;
  });
  return `sections: ${parts.join(" | ")}`;
}

/** An asset in a few words, with how many clips use it. */
export function assetLine(id: string, asset: Asset, uses = 0): string {
  const info = asset.info;
  const parts = [
    named(id, asset.name),
    asset.kind === "image" && info?.duration !== undefined ? "image (moving)" : asset.kind,
    `path=${quoted(asset.path)}`,
    ...(info?.duration !== undefined ? [`${seconds(info.duration)}s`] : []),
    ...(info?.width !== undefined && info.height !== undefined
      ? [`${info.width}x${info.height}`]
      : []),
    // Whether a video has sound, where the editor has found it out.
    ...(asset.kind === "video" && info?.hasAudio !== undefined
      ? [`audio=${info.hasAudio ? "yes" : "no"}`]
      : []),
    ...(asset.tags && asset.tags.length > 0
      ? [`tags=${asset.tags.map((tag) => quoted(tag)).join(",")}`]
      : []),
    `uses=${uses}`,
  ];
  return parts.join(" ");
}

/** A scene or sound in a few words. */
export const codeLine = (
  id: string,
  manifest: { readonly name?: string; readonly entry: string },
) => `${named(id, manifest.name)} entry=${manifest.entry}`;
