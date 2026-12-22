import type { Size } from "@animaquill/core";

/** A picture that stands still is drawn with this many pixels at most: a frame of 4K, 33 MB. */
export const STILL_PIXELS = 3840 * 2160;

/** What a moving picture can be drawn at for the room it has on the screen. Finer steps gain nothing. */
const SCREEN_STEPS = [0.25, 0.5, 0.75, 1] as const;

/** The pixels of a picture at this scale. Never none, which a canvas cannot have. */
export function scaledSize(width: number, height: number, scale: number): Size {
  return {
    width: Math.max(Math.round(width * scale), 1),
    height: Math.max(Math.round(height * scale), 1),
  };
}

export interface DrawSizeInput {
  /** The picture as it would be exported. */
  readonly full: Size;
  /** How much of that people chose, or the automatic choice is at. */
  readonly quality: number;
  /**
   * How large the picture is on the screen, in pixels of the screen. Without it the picture is drawn
   * at the quality, whatever room it has.
   */
  readonly screen?: Size | undefined;
  /** Whether it plays, or somebody drags the playhead or makes the picture larger right now. */
  readonly moving: boolean;
}

/**
 * How many pixels the preview draws. A picture that moves gets what the quality says and never more
 * than it has room for on the screen, in steps, so that dragging the edge of the panel does not
 * change it all the time. One that stands still gets the pixels of the screen, whatever the quality:
 * past the size of the export too, where that is not too much to draw, because text and shapes get
 * sharper there.
 */
export function drawSize({ full, quality, screen, moving }: DrawSizeInput): Size {
  if (!screen || !(screen.width > 0 && screen.height > 0)) {
    return scaledSize(full.width, full.height, quality);
  }
  const onScreen = Math.max(screen.width / full.width, screen.height / full.height);
  if (moving) {
    // A hair over a step, from rounding, is not worth the next one.
    const step = SCREEN_STEPS.find((scale) => scale >= onScreen - 0.001) ?? 1;
    return scaledSize(full.width, full.height, Math.min(quality, step));
  }
  const pixels = full.width * full.height;
  const most = Math.sqrt(Math.max(STILL_PIXELS, pixels) / pixels);
  return scaledSize(full.width, full.height, Math.min(onScreen, most));
}
