import {
  multiply,
  viewMatrix,
  type Matrix,
  type Rect,
  type RenderPlan,
  type Size,
} from "@animaquill/core";
import type { PictureSizes } from "../preview/quality.ts";

/**
 * Where the picture of the preview goes in its frame, in CSS pixels: as large as there is room for,
 * never larger than the full resolution, in the middle, keeping its shape. This is the one place that
 * works it out. The compositor puts its canvas there, see its "view" message, and everything drawn
 * over the picture and every pointer on it goes by the same numbers. A preview drawn at a lower
 * quality has fewer pixels in the same place.
 */
export function placePicture(frame: Size, { full, shown }: PictureSizes): Rect {
  const width = Math.min(frame.width, full.width);
  const height = Math.min(frame.height, full.height);
  const scale = Math.min(width / shown.width, height / shown.height);
  const drawnWidth = shown.width * scale;
  const drawnHeight = shown.height * scale;
  return {
    x: (frame.width - width) / 2 + (width - drawnWidth) / 2,
    y: (frame.height - height) / 2 + (height - drawnHeight) / 2,
    width: drawnWidth,
    height: drawnHeight,
  };
}

/** What the preview shows, as far as where things go on it. */
export interface ScreenSizes extends PictureSizes {
  /** The frame of the compositor, in CSS pixels. */
  readonly frame: Size;
}

/**
 * From the world to the frame of the compositor, in CSS pixels: the view of the compositor, at the
 * pixels it draws, and those pixels where its picture is. Undefined while there is no picture.
 */
export function worldToScreen(
  plan: Pick<RenderPlan, "camera">,
  { frame, full, shown }: ScreenSizes,
  time: number,
): Matrix | undefined {
  if (!(frame.width > 0 && frame.height > 0 && shown.width > 0 && shown.height > 0))
    return undefined;
  const rect = placePicture(frame, { full, shown });
  const toScreen: Matrix = [
    rect.width / shown.width,
    0,
    0,
    rect.height / shown.height,
    rect.x,
    rect.y,
  ];
  const view = viewMatrix({ width: shown.width, height: shown.height, camera: plan.camera }, time);
  return multiply(toScreen, view);
}
