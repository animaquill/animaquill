import type { Context2D } from "./compose.ts";
import { drawPart, passing, type Drawable, type PassingHalves } from "./shrink.ts";

/** Something the compositor draws: a picture, a frame of a video, or of a scene. */
export interface Picture {
  readonly width: number;
  readonly height: number;
  /** Draws a part of it, in its pixels, on the same pixels of whatever the matrix says. */
  draw(target: Context2D, x: number, y: number, width: number, height: number): void;
  /**
   * For one that stays: has what it takes to draw it this much smaller ahead of the first frame that
   * shows it. That is many small steps. Each waits for its `turn`, which may put off the rest.
   */
  getReady?(scale: number, turn: () => Promise<boolean>): Promise<void>;
  /** The same, drawn from as much of that as there is by now: less even, and nothing waits for it. */
  readonly soFar?: Picture;
  close(): void;
}

/** What a frame of a video gives to draw it, as mediabunny has it. */
export interface VideoSampleLike {
  readonly displayWidth: number;
  readonly displayHeight: number;
  readonly rotation: number;
  readonly flip: boolean;
  /** For a smaller copy of a frame: how large the frame itself shows. */
  readonly standsFor?: { readonly width: number; readonly height: number };
  /** Draws a part of it, in pixels as it shows, turned the way the video says. */
  draw(
    target: Context2D,
    sx: number,
    sy: number,
    sWidth: number,
    sHeight: number,
    dx: number,
    dy: number,
    dWidth: number,
    dHeight: number,
  ): void;
  toCanvasImageSource(): CanvasImageSource;
}

export interface VideoPictureOptions {
  readonly standsFor?: VideoSampleLike["standsFor"];
  /**
   * Drawn small in one go, without halving it first: for a picture that moves at a lowered quality,
   * and for a video that decodes too slowly while it plays, see `isQuick` of the compositor. Halving
   * a frame of 4K takes longer than drawing it, for every frame anew. Of one that stands still while
   * something else moves, the halves are there already, and to draw those takes the least.
   */
  readonly quick?: boolean;
  readonly halves?: PassingHalves;
}

/**
 * A frame of a video, as large as the video it is of shows. Of a smaller copy that stands in for a
 * video, `standsFor` is how large that one shows: the frame is drawn that large, so that where things
 * are on the picture does not change, only how sharp they are. A frame that is a smaller copy says so
 * by itself.
 *
 * What a phone records upright is stored on its side with a note to turn it, and only the sample
 * knows how to read parts of that. Going around it for all the other videos keeps the numbers that
 * reach the canvas the same as for a picture.
 */
export function videoPicture(
  sample: VideoSampleLike,
  { standsFor = sample.standsFor, quick = false, halves = passing }: VideoPictureOptions = {},
): Picture {
  const width = standsFor?.width ?? sample.displayWidth;
  const height = standsFor?.height ?? sample.displayHeight;
  const unit = { x: sample.displayWidth / width, y: sample.displayHeight / height };
  const frame: Drawable = {
    width: sample.displayWidth,
    height: sample.displayHeight,
    frame: sample,
    draw(target, ...where) {
      if (sample.rotation !== 0 || sample.flip) sample.draw(target, ...where);
      else target.drawImage(sample.toCanvasImageSource(), ...where);
    },
  };
  return {
    width,
    height,
    draw(target, x, y, partWidth, partHeight) {
      const part = { x, y, width: partWidth, height: partHeight };
      const halvesOf = (halvings: number) =>
        quick && !halves.has(frame) ? frame : halves.of(frame, halvings);
      drawPart(target, frame, halvesOf, part, unit);
    },
    close() {},
  };
}
