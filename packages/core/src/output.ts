import type { RenderPlan } from "./render-plan.ts";
import { STAGE_SHORT_SIDE, viewMatrix, type Rect, type Size } from "./view.ts";

/**
 * What an export makes of a picture format of the project: another resolution of the same picture, or
 * another shape, which cuts off what does not fit in it or leaves room around it. The editor asks
 * people for one, and AI names one (`aq_export`), so what they are called is the same for both.
 */

/** How a picture goes into an output of another shape. */
export type OutputFit =
  /** It fills the output, from its middle, and what sticks out is cut off. */
  | "crop"
  /** All of it shows, with black around it. */
  | "bars"
  /** All of it shows, with itself around it, larger and blurred. */
  | "blur";
export const OUTPUT_FITS: readonly OutputFit[] = ["crop", "bars", "blur"];

/** The outputs that have a name. `project` is the format as it is; the others have a short side. */
export const OUTPUT_PRESETS = [
  "project",
  "720p",
  "1080p",
  "1440p",
  "4k",
  "landscape",
  "vertical",
  "portrait",
  "square",
] as const;
export type OutputPreset = (typeof OUTPUT_PRESETS)[number];

/** The short sides people choose from, with the preset that is the same shape at that size. */
export const SHORT_SIDES = { "720p": 720, "1080p": 1080, "1440p": 1440, "4k": 2160 } as const;

/** The presets with a shape of their own, as shares of the short side. */
const SHAPES = {
  landscape: [16, 9],
  vertical: [9, 16],
  portrait: [3, 4],
  square: [1, 1],
} as const;

/** The largest side that H.264 and its players take. */
export const MAX_OUTPUT_SIDE = 8192;
export const MIN_OUTPUT_SIDE = 16;

/** Encoders of H.264 take only even sides: each pixel of color is two by two of the picture. */
const even = (value: number) =>
  Math.min(Math.max(Math.round(value / 2) * 2, MIN_OUTPUT_SIDE), MAX_OUTPUT_SIDE);

/** A size people typed, as an encoder takes it. */
export const encodableSize = ({ width, height }: Size): Size => ({
  width: even(width),
  height: even(height),
});

/** A shape at a size, given by its short side. */
export function sizeWithShortSide(shape: Size, short: number): Size {
  const scale = short / Math.min(shape.width, shape.height);
  return encodableSize({ width: shape.width * scale, height: shape.height * scale });
}

/** The size of a preset for a format of the project. */
export function presetSize(preset: OutputPreset, format: Size): Size {
  if (preset === "project") return encodableSize(format);
  if (preset in SHORT_SIDES) {
    return sizeWithShortSide(format, SHORT_SIDES[preset as keyof typeof SHORT_SIDES]);
  }
  const [width, height] = SHAPES[preset as keyof typeof SHAPES];
  return sizeWithShortSide({ width, height }, 1080);
}

/** Sides are whole pixels, so two sizes of one shape can be off by a little. */
const SHAPE_TOLERANCE = 0.01;

/** Whether two sizes have the same shape, so that one is only the other with more pixels. */
export function isSameShape(a: Size, b: Size): boolean {
  const ratio = (a.width * b.height) / (a.height * b.width);
  return Math.abs(ratio - 1) < SHAPE_TOLERANCE;
}

/**
 * The presets worth offering for a format, best guess first: as it is, the same picture larger, and
 * the shapes that other places take. None of them is the same as another one.
 */
export function presetsFor(format: Size): readonly OutputPreset[] {
  const project = presetSize("project", format);
  const found: OutputPreset[] = ["project"];
  const sizes: Size[] = [project];
  const isNew = (size: Size) =>
    !sizes.some(({ width, height }) => width === size.width && height === size.height);
  for (const preset of ["1080p", "4k", "landscape", "vertical", "portrait", "square"] as const) {
    const size = presetSize(preset, format);
    // A shape the project has already is there as itself and as its larger sizes.
    if (preset in SHAPES && isSameShape(size, format)) continue;
    if (!isNew(size)) continue;
    found.push(preset);
    sizes.push(size);
  }
  return found;
}

/** What to export of a format: how large, how fast, and what becomes of another shape. */
export interface OutputShape extends Size {
  /** Frames per second, as a fraction. */
  readonly fps: { readonly num: number; readonly den: number };
  readonly fit: OutputFit;
}

/**
 * The plan of a format, for an output of another size, rate or shape. What is on the picture does not
 * move: it is laid out in world units, for the stage of its format, and only gets more pixels or
 * another cut-out. So scenes are drawn at the size they show, and not blown up. With room around it
 * the picture is rendered as always, at the size it shows, and then goes onto the frame.
 */
export function outputPlan(plan: RenderPlan, shape: OutputShape): RenderPlan {
  const { width, height, fps, fit } = shape;
  const scenes =
    fps.num === plan.scenes.fps.num && fps.den === plan.scenes.fps.den
      ? plan.scenes
      : { ...plan.scenes, fps };
  // Sizes of one shape fill the output exactly, whichever way their pixels were rounded.
  if (isSameShape(plan, { width, height })) return { ...plan, scenes, width, height };
  const across = width / plan.stage.width;
  const down = height / plan.stage.height;
  if (fit !== "crop") {
    const pixels = Math.min(across, down);
    return {
      ...plan,
      scenes,
      width: Math.min(Math.round(plan.stage.width * pixels), width),
      height: Math.min(Math.round(plan.stage.height * pixels), height),
      onto: { width, height, around: fit === "blur" ? "blur" : "black" },
    };
  }
  // `viewMatrix` has the short side of the picture show `STAGE_SHORT_SIDE` units at a zoom of 1.
  const zoom = (Math.max(across, down) * STAGE_SHORT_SIDE) / Math.min(width, height);
  return {
    ...plan,
    scenes,
    width,
    height,
    camera: { ...plan.camera, "camera.zoom": { kind: "still", value: zoom } },
  };
}

/** The size of the frames of an output: of the picture, or of what it goes onto. */
export const outputSize = ({
  width,
  height,
  onto,
}: Pick<RenderPlan, "width" | "height" | "onto">): Size =>
  onto ? { width: onto.width, height: onto.height } : { width, height };

/** Where the picture goes on the frame, in its middle, in whole pixels. */
export function pictureOnFrame(plan: Pick<RenderPlan, "width" | "height" | "onto">): Rect {
  const frame = outputSize(plan);
  return {
    x: Math.floor((frame.width - plan.width) / 2),
    y: Math.floor((frame.height - plan.height) / 2),
    width: plan.width,
    height: plan.height,
  };
}

/** Pixels of the picture for a unit of the world at a moment. */
export function pixelsPerUnit(
  plan: Pick<RenderPlan, "width" | "height" | "camera">,
  time: number,
): number {
  const [a, b] = viewMatrix(plan, time);
  return Math.hypot(a, b);
}
