import type { TransitionImplementation, TransitionNotDone } from "@animaquill/core";
import type { Point } from "@animaquill/core/view";
import type { ShaderRun, ShaderTexture, Shaders } from "../shaders.ts";

/** Where a transition is: at the start of a clip, at its end, or on the cut between two. */
export type TransitionUse = TransitionNotDone["use"];

/** What a transition gets as it is: a value for each of its properties. */
export type TransitionValues = NonNullable<TransitionImplementation["values"]>;

/**
 * The code of a transition, the way any transition is written: a module that gets ready once with
 * `aq` at hand, and says with `aq.render` what draws a frame.
 * The ones that come with the editor are written that way, with nothing that code from elsewhere
 * could not do, and run right here in the compositor because they are the editor's own: the
 * pictures do not have to go anywhere. Code from elsewhere gets `ImageBitmap`s in a sandbox. Here
 * it gets the pictures of the layers as the compositor has them: both go into `drawImage` and
 * `texImage2D` the same way, and code leaves them as they are.
 */
export type TransitionPicture = ImageBitmap | OffscreenCanvas;

/** The corners of a clip box on the picture, in pixels, clockwise from the top left. */
export type Corners = readonly [Point, Point, Point, Point];

/** What the code of a transition gets for each frame. */
export interface TransitionFrame {
  /** The two sides, each a whole picture. Nothing on a side is a picture where nothing shows. */
  readonly from: TransitionPicture;
  readonly to: TransitionPicture;
  /** How far it got, after the speed curve: 0 to 1, or past that for one that may overshoot. */
  readonly progress: number;
  /** Seconds since it started. */
  readonly time: number;
  /** How long it takes, in seconds, as far as there is room for it. */
  readonly duration: number;
  readonly use: TransitionUse;
  /** Where the clip boxes of the sides are, or null for nothing, or for more than one clip. */
  readonly boxes: { readonly from: Corners | null; readonly to: Corners | null };
  /** What people set for its properties, with the defaults for the rest. They have no keys. */
  readonly values: TransitionValues;
  /** Pixels of the picture, which the canvas and both sides have. */
  readonly width: number;
  readonly height: number;
  /** Pixels per unit of the world: fewer while the preview draws with fewer pixels. */
  readonly pixelRatio: number;
  /** Where the frame goes. Each frame paints all of it, with premultiplied colors. */
  readonly canvas: OffscreenCanvas;
}

/** What code gets as `aq`. */
export interface TransitionHost {
  readonly canvas: OffscreenCanvas;
  /** What draws a frame. When it returns, the canvas is the frame. The last one said counts. */
  render(draw: (frame: TransitionFrame) => void): void;
  /**
   * A clear canvas of this size for steps in between, while a frame gets drawn: it goes back when
   * the frame is done, and its memory goes once frames stop taking it for a while. Code that keeps
   * canvases of its own keeps their memory as long as it runs.
   */
  scratch(width: number, height: number): OffscreenCanvas;
  /** Runs shaders, which everything on the page shares, see ../shaders.ts. */
  readonly shaders: Pick<Shaders, "shade">;
}

/**
 * The code of a transition, which runs once with `aq`, like the top of a module. `shaders` says that
 * it cannot do without them, see `shaded`.
 */
export type TransitionCode = ((aq: TransitionHost) => void) & { readonly shaders?: true };

/** A share, as the canvas takes one: it leaves the one before in place for anything else. */
export const share = (value: number): number =>
  Number.isFinite(value) ? Math.min(Math.max(value, 0), 1) : 0;

/** Which way each direction goes, as x and y, with y down as on the screen. */
const DIRECTIONS: Readonly<Record<string, readonly [number, number]>> = {
  left: [-1, 0],
  right: [1, 0],
  up: [0, -1],
  down: [0, 1],
};

/** Which way something goes, as x and y of length one, from the `direction` of a transition. */
export function directionOf(value: unknown): readonly [number, number] {
  const known = typeof value === "string" && Object.hasOwn(DIRECTIONS, value);
  return known ? (DIRECTIONS[value] as readonly [number, number]) : [1, 0];
}

/** Gets a canvas ready for a new frame: nothing on it, and nothing left of the one before. */
export function clear(
  context: OffscreenCanvasRenderingContext2D,
  width: number,
  height: number,
): void {
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.globalCompositeOperation = "source-over";
  context.globalAlpha = 1;
  context.clearRect(0, 0, width, height);
}

/** A 2D context, which every canvas has one way or another. */
export function contextOf(canvas: OffscreenCanvas): OffscreenCanvasRenderingContext2D {
  const context = canvas.getContext("2d");
  if (!context) throw new Error("No 2D context");
  return context;
}

/**
 * A transition that is drawn by shaders, from the two sides as textures. Nothing on a side is a
 * texture of one clear pixel.
 */
export function shaded(
  draw: (run: ShaderRun, from: ShaderTexture, to: ShaderTexture, frame: TransitionFrame) => void,
): TransitionCode {
  const code = (aq: TransitionHost) => {
    const context = contextOf(aq.canvas);
    aq.render((frame) =>
      aq.shaders.shade(context, frame.width, frame.height, (run) =>
        draw(run, run.picture(frame.from), run.picture(frame.to), frame),
      ),
    );
  };
  return Object.assign(code, { shaders: true as const });
}

/** A number that a transition sets, or what stands in for it. */
export const numberOf = (values: TransitionValues, name: string, fallback = 0): number => {
  const value = values[name];
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
};

/** A stretch of the picture, in pixels. */
export interface Region {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * What a transition works across: the whole picture between two clips, and at the edge of one the
 * place its box takes, so that it goes the same on a small clip as on one that fills the picture.
 */
export function regionOf({ use, boxes, width, height }: TransitionFrame): Region {
  const box = use === "enter" ? boxes.to : use === "exit" ? boxes.from : null;
  if (!box) return { x: 0, y: 0, width, height };
  const xs = box.map(({ x }) => x);
  const ys = box.map(({ y }) => y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return {
    x,
    y,
    width: Math.max(Math.max(...xs) - x, 1),
    height: Math.max(Math.max(...ys) - y, 1),
  };
}

/**
 * As much of that as is on the picture, for what goes from one side of it to the other: a clip far
 * larger than the picture has nothing to show while an edge crosses the parts outside.
 */
export function regionOnPicture(frame: TransitionFrame): Region {
  const { x, y, width, height } = regionOf(frame);
  const [left, top] = [Math.max(x, 0), Math.max(y, 0)];
  const [right, bottom] = [Math.min(x + width, frame.width), Math.min(y + height, frame.height)];
  if (right - left < 1 || bottom - top < 1) {
    return { x: 0, y: 0, width: frame.width, height: frame.height };
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** How much is going on at a point of a transition between two clips: nothing at its two ends. */
export const swell = (progress: number): number => Math.sin(Math.PI * share(progress));

/** From 0 to 1 between two points, slowly at both, as GLSL has it. */
export function smoothstep(from: number, to: number, value: number): number {
  const at = share((value - from) / (to - from));
  return at * at * (3 - 2 * at);
}
