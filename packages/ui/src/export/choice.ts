import {
  encodableSize,
  isSameShape,
  MAX_OUTPUT_SIDE,
  MIN_OUTPUT_SIDE,
  outputPlan,
  presetSize,
  presetsFor,
  SHORT_SIDES,
  sizeWithShortSide,
  type OutputFit,
  type OutputPreset,
  type ProjectState,
  type RenderPlan,
  type Size,
} from "@animaquill/core";
import { containerOf, type VideoCodecName } from "@animaquill/media";
import { bitrateFor, QUALITIES, type Quality, type VideoShape } from "./codecs.ts";

/**
 * What people, and AI, choose of an export, and what follows from it: no page and no browser, so
 * that the dialog, the tools and the tests all work it out the same way.
 */

export type Format = ProjectState["manifest"]["formats"][number];

/** A picture of an export: which version of the project, how large, how fast, and what is around it. */
export interface OutputChoice {
  /** The version of the project it is of. */
  readonly format: string;
  readonly width: number;
  readonly height: number;
  /** Frames per second, as the project writes them, such as "30" or "30000/1001". */
  readonly fps: string;
  readonly fit: OutputFit;
}

/** How large the file gets: one of three, or megabits a second. */
export type QualityChoice = Quality | number;

/** Where a file goes. */
export type PlaceId =
  /** The `exports` folder of the project, for a project that is a folder. */
  | "project"
  /** A folder people chose, which this browser remembers. */
  | "folder"
  /** The browser asks each time. */
  | "ask"
  /** The downloads of the browser. */
  | "download";

/** The picture that stands for a video in folders and players. */
export type CoverChoice =
  | { readonly kind: "frame"; readonly seconds: number }
  | { readonly kind: "image"; readonly image: Blob };

export interface ExportChoice extends OutputChoice {
  readonly quality: QualityChoice;
  /** Brings the sound to the loudness that players expect, see `loudness.ts`. */
  readonly loudness: boolean;
}

/** A card of the dialog: a version of the project as it is, or an output with a name. */
export interface OutputCard extends Size {
  /** `format:<id>` for a version, or `preset:<preset>`. */
  readonly id: string;
  readonly preset: OutputPreset;
  /** The version it is of. */
  readonly format: string;
}

export const cardOfFormat = (format: string): string => `format:${format}`;

/**
 * What a project can be exported as at one press: its versions as they are, first, and outputs of
 * the first one that no version is already.
 */
export function cardsOf(formats: readonly Format[]): readonly OutputCard[] {
  const [first] = formats;
  if (!first) return [];
  const own = formats.map((format): OutputCard => ({
    id: cardOfFormat(format.id),
    preset: "project",
    format: format.id,
    ...presetSize("project", format),
  }));
  const others = presetsFor(first)
    .filter((preset) => preset !== "project")
    .map((preset): OutputCard => ({
      id: `preset:${preset}`,
      preset,
      format: first.id,
      ...presetSize(preset, first),
    }))
    // A project with an upright version of its own does not need one cut out of the other.
    .filter((card) =>
      isSameShape(card, first)
        ? !own.some((each) => sameSize(each, card))
        : !own.some((each) => isSameShape(each, card)),
    );
  return [...own, ...others];
}

const sameSize = (a: Size, b: Size) => a.width === b.width && a.height === b.height;

/** The card a choice is of, or none where people set something else. */
export const cardFor = (
  cards: readonly OutputCard[],
  choice: Pick<OutputChoice, "format" | "width" | "height">,
): OutputCard | undefined =>
  cards.find((card) => card.format === choice.format && sameSize(card, choice));

export const formatOfChoice = (
  formats: readonly Format[],
  { format }: Pick<OutputChoice, "format">,
): Format | undefined => formats.find(({ id }) => id === format) ?? formats[0];

/** Whether a choice has another shape than the version it is of, so that it needs a fit. */
export const changesShape = (format: Size, choice: Size): boolean => !isSameShape(format, choice);

/** What people start with: the project as it is. */
export function firstChoice(formats: readonly Format[]): ExportChoice | undefined {
  const [format] = formats;
  if (!format) return undefined;
  return {
    format: format.id,
    ...presetSize("project", format),
    fps: format.fps,
    fit: "crop",
    quality: "standard",
    loudness: true,
  };
}

/** The resolutions to choose from for a shape, with the one it has. */
export function resolutionsFor(shape: Size): readonly Size[] {
  const sizes = Object.values(SHORT_SIDES).map((side) => sizeWithShortSide(shape, side));
  const own = encodableSize(shape);
  const all = sizes.some((size) => sameSize(size, own)) ? sizes : [...sizes, own];
  return all.toSorted((a, b) => a.width * a.height - b.width * b.height);
}

const COMMON_RATES = ["24", "25", "30", "50", "60"] as const;

/** A rate as the project writes it, such as "30" or "30000/1001", as a number. */
export function rateOf(rate: string): number {
  const [num = "30", den = "1"] = rate.split("/");
  return Number(num) / Number(den);
}

/** The rates to choose from: the common ones, and that of the project. */
export const ratesFor = (own: string): readonly string[] =>
  [...new Set([...COMMON_RATES, own])].toSorted((a, b) => rateOf(a) - rateOf(b));

export const isRate = (value: unknown): value is string =>
  typeof value === "string" &&
  /^\d{1,6}(?:\/[1-9]\d{0,5})?$/.test(value) &&
  rateOf(value) >= 1 &&
  rateOf(value) <= 120;

/** A size from numbers of anywhere, as an encoder takes it, or nothing for what is no size. */
export function encodable(width: unknown, height: unknown): Size | undefined {
  const isSide = (value: unknown): value is number =>
    typeof value === "number" && value >= MIN_OUTPUT_SIDE && value <= MAX_OUTPUT_SIDE;
  return isSide(width) && isSide(height) ? encodableSize({ width, height }) : undefined;
}

/** The plan of an export, from that of its version: used wherever an export draws or is counted. */
export function planOfOutput(plan: RenderPlan, choice: OutputChoice): RenderPlan {
  const [num = "30", den = "1"] = choice.fps.split("/");
  return outputPlan(plan, {
    width: choice.width,
    height: choice.height,
    fit: choice.fit,
    fps: { num: Number(num), den: Number(den) },
  });
}

export const shapeOf = ({ width, height, fps }: OutputChoice): VideoShape => ({
  width,
  height,
  fps: rateOf(fps),
});

/** What an encoder is told to make of a second, in bits. */
export const MIN_MEGABITS = 0.5;
export const MAX_MEGABITS = 200;
export const bitrateOf = (choice: ExportChoice): number =>
  typeof choice.quality === "number"
    ? Math.round(Math.min(Math.max(choice.quality, MIN_MEGABITS), MAX_MEGABITS) * 1e6)
    : bitrateFor(shapeOf(choice), choice.quality);

/** What samples of the picture came to, encoded as the export is going to be. */
export interface EncodedSamples {
  /** Bytes of a key frame, on average. */
  readonly key: number;
  /** Bytes of a frame between them, on average. */
  readonly delta: number;
}

/** Of a file, for its index and so on: a little more for each frame. */
const BYTES_PER_FRAME = 24;
const BYTES_PER_FILE = 4096;
/** An encoder that is told a rate goes a little over it now and then. */
const OVER_BITRATE = 1.05;

/**
 * About how large a file gets. An encoder uses the rate it is told only where the picture needs it:
 * plain pictures take far less, so what a few samples of it took says more than the rate.
 */
export function estimatedBytes({
  seconds,
  fps,
  bitrate,
  soundBitrate,
  samples,
  keyEverySeconds,
}: {
  readonly seconds: number;
  readonly fps: number;
  readonly bitrate: number;
  /** 0 without sound. */
  readonly soundBitrate: number;
  readonly samples?: EncodedSamples | undefined;
  readonly keyEverySeconds: number;
}): number {
  const frames = Math.ceil(seconds * fps);
  const most = (bitrate * OVER_BITRATE * seconds) / 8;
  const keys = Math.ceil(seconds / keyEverySeconds);
  const picture = samples
    ? Math.min(keys * samples.key + Math.max(frames - keys, 0) * samples.delta, most)
    : most;
  return Math.round(
    picture + (soundBitrate * seconds) / 8 + frames * BYTES_PER_FRAME + BYTES_PER_FILE,
  );
}

/** What an encoding is called in a list: letters, not words. */
export const containerName = (codec: VideoCodecName): string =>
  containerOf(codec) === "mp4" ? "MP4" : "WebM";

export const isQualityChoice = (value: unknown): value is QualityChoice =>
  (typeof value === "string" && (QUALITIES as readonly string[]).includes(value)) ||
  (typeof value === "number" && value >= MIN_MEGABITS && value <= MAX_MEGABITS);

/** A size for people, as the disks and platforms count: 1 MB is a million bytes. */
export function sizeText(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e7) return `${Math.round(bytes / 1e6)} MB`;
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`;
  return `${Math.max(Math.round(bytes / 1000), 1)} KB`;
}

/** Hours, minutes and seconds of a video, such as 1:32 or 1:02:03. */
export function lengthText(seconds: number): string {
  const whole = Math.max(Math.round(seconds), 0);
  const two = (value: number) => String(value).padStart(2, "0");
  const minutes = Math.floor(whole / 60);
  return minutes >= 60
    ? `${Math.floor(minutes / 60)}:${two(minutes % 60)}:${two(whole % 60)}`
    : `${minutes}:${two(whole % 60)}`;
}

/** What people type for a file, without what no system takes in a name; the host does the rest. */
export function cleanFileName(name: string): string {
  return name
    .replaceAll(/[<>:"/\\|?*\p{Cc}]/gu, " ")
    .replaceAll(/\s+/g, " ")
    .trim()
    .replace(/ ?\.(?:mp4|webm|mov)$/i, "")
    .slice(0, 80);
}
