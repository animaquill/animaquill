import type { ShaderRun, ShaderTexture, Shaders } from "../shaders.ts";

/**
 * The code of an effect, the way any effect is written: a module that gets ready once with `aq` at
 * hand, and says with `aq.render` what draws a frame. It is the same as for transitions (see
 * ../transitions/code.ts), with one picture instead of two. The ones that come with the editor run
 * right here in the compositor, because they are the editor's own: the pictures do not have to go
 * anywhere. Code from elsewhere gets `ImageBitmap`s in a sandbox.
 */
export type EffectPicture = ImageBitmap | OffscreenCanvas;

/** A stretch of a picture, in pixels. */
export interface EffectBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Room around the clip box, in pixels, for what effects paint outside it. */
export interface Room {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** What an effect goes by to say how much room it takes, see `EffectCode.room`. */
export interface RoomFrame {
  readonly values: Readonly<Record<string, unknown>>;
  /** Pixels of the clip box. */
  readonly width: number;
  readonly height: number;
  readonly pixelRatio: number;
  /** What the effects before this one take. */
  readonly before: Room;
}

export const NO_ROOM: Room = { left: 0, top: 0, right: 0, bottom: 0 };

/** The same room on every side, on top of what there is. */
export const roomier = (before: Room, by: number): Room => ({
  left: before.left + by,
  top: before.top + by,
  right: before.right + by,
  bottom: before.bottom + by,
});

/** Whether there is any room around the box at all. */
export const hasRoom = ({ left, top, right, bottom }: Room): boolean =>
  left > 0 || top > 0 || right > 0 || bottom > 0;

/** What the code of an effect gets for each frame. */
export interface EffectFrame {
  /**
   * What the clip shows in its box, with what the effects before this one made of it: as large as
   * the box is on the picture, with premultiplied colors.
   */
  readonly input: EffectPicture;
  /** What each parameter is at this moment, after its keys, by parameter. */
  readonly values: Readonly<Record<string, unknown>>;
  /** What the clock of the clip reads. */
  readonly time: number;
  /** Pixels of the input, which the canvas has too. */
  readonly width: number;
  readonly height: number;
  /**
   * Where the clip box is on them, in pixels: all of them, unless a text or an effect of the
   * clip paints outside the box, as a shadow does, which takes some room around it.
   */
  readonly box: EffectBox;
  /** A text, or an effect before this one, painted outside the box, so what is there counts as well. */
  readonly grown: boolean;
  /**
   * Pixels per unit of the world in the box: fewer while the preview draws with fewer pixels, and
   * fewer for a clip that is scaled down. Code that goes by it looks the same at any size.
   */
  readonly pixelRatio: number;
  /** Where the frame goes. Each frame paints all of it, with premultiplied colors. */
  readonly canvas: OffscreenCanvas;
}

/** What code gets as `aq`. */
export interface EffectHost {
  readonly canvas: OffscreenCanvas;
  /** What draws a frame. When it returns, the canvas is the frame. The last one said counts. */
  render(draw: (frame: EffectFrame) => void): void;
  /** Runs shaders, which everything on the page shares, see ../shaders.ts. */
  readonly shaders: Pick<Shaders, "shade">;
}

/**
 * The code of an effect, which runs once with `aq`, like the top of a module. `shaders` says that it
 * cannot do without them, see `shadedEffect`. An effect that paints outside the clip box says how
 * much room it and the ones before it take, in all. Without `room` it takes no more than they do.
 */
export type EffectCode = ((aq: EffectHost) => void) & {
  readonly shaders?: true;
  readonly room?: (frame: RoomFrame) => Room;
};

/** An effect that is drawn by shaders, from its input as a texture. */
export function shadedEffect(
  draw: (run: ShaderRun, input: ShaderTexture, frame: EffectFrame) => void,
  room?: EffectCode["room"],
): EffectCode {
  const code = (aq: EffectHost) => {
    const context = contextOf(aq.canvas);
    aq.render((frame) =>
      aq.shaders.shade(context, frame.width, frame.height, (run) =>
        draw(run, run.picture(frame.input), frame),
      ),
    );
  };
  return Object.assign(code, { shaders: true as const, ...(room && { room }) });
}

/** What effects drawn on a 2D canvas keep for their steps in between, from frame to frame. */
export interface Scratch {
  readonly canvas: OffscreenCanvas;
  readonly context: OffscreenCanvasRenderingContext2D;
}

export function scratch(): Scratch {
  const canvas = new OffscreenCanvas(1, 1);
  return { canvas, context: contextOf(canvas) };
}

/** A canvas of this size with nothing on it and nothing left of the frame before. */
export function ready({ canvas, context }: Scratch, width: number, height: number): void {
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  clear(context, width, height);
}

/** An effect drawn on a 2D canvas. */
export function drawnEffect(
  draw: (context: OffscreenCanvasRenderingContext2D, frame: EffectFrame, spare: Scratch) => void,
  room?: EffectCode["room"],
): EffectCode {
  const code = (aq: EffectHost) => {
    const context = contextOf(aq.canvas);
    const spare = scratch();
    aq.render((frame) => {
      clear(context, frame.width, frame.height);
      draw(context, frame, spare);
    });
  };
  return Object.assign(code, room && { room });
}

/** A color that a parameter has, or what stands in for it, as its parts from 0 to 1. */
export function colorOf(
  values: EffectFrame["values"],
  name: string,
  fallback: readonly [number, number, number],
): readonly [number, number, number] {
  const value = values[name];
  const digits = typeof value === "string" ? /^#([0-9a-f]{6})/i.exec(value)?.[1] : undefined;
  if (!digits) return fallback;
  const number = Number.parseInt(digits, 16);
  return [(number >> 16) / 255, ((number >> 8) & 255) / 255, (number & 255) / 255];
}

/** What a choice of a parameter is, or what stands in for it. */
export const wordOf = (values: EffectFrame["values"], name: string, fallback: string): string => {
  const value = values[name];
  return typeof value === "string" ? value : fallback;
};

/** A number that a parameter has, or what stands in for it where it has none. */
export const numberOf = (values: EffectFrame["values"], name: string, fallback = 0): number => {
  const value = values[name];
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
};

/** A 2D context, which every canvas has one way or another. */
export function contextOf(canvas: OffscreenCanvas): OffscreenCanvasRenderingContext2D {
  const context = canvas.getContext("2d");
  if (!context) throw new Error("No 2D context");
  return context;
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
  context.filter = "none";
  context.clearRect(0, 0, width, height);
}

/**
 * An effect that is a filter of the canvas, as CSS has it, from what the parameters are. The filter
 * works on the colors without their transparency, and puts it back, which is what the format says.
 * A canvas without filters would leave the picture as it is and say nothing, so it says so.
 */
export function filterEffect(
  filterOf: (values: EffectFrame["values"], frame: EffectFrame) => string,
): EffectCode {
  return (aq) => {
    const context = contextOf(aq.canvas);
    if (typeof context.filter !== "string") throw new Error("This browser has no canvas filters");
    aq.render((frame) => {
      const { input, values, width, height } = frame;
      clear(context, width, height);
      context.filter = filterOf(values, frame);
      context.drawImage(input, 0, 0);
      context.filter = "none";
    });
  };
}
