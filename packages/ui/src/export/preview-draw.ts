import type { OutputFit, Size } from "@animaquill/core";

/** Where a picture goes on a frame, in shares of nothing: in pixels of the frame. */
export interface Placed extends Size {
  readonly x: number;
  readonly y: number;
}

/** A picture in the middle of a frame: all of it, or filling the frame. */
export function placeOn(frame: Size, picture: Size, fills: boolean): Placed {
  const across = frame.width / picture.width;
  const down = frame.height / picture.height;
  const scale = fills ? Math.max(across, down) : Math.min(across, down);
  const width = picture.width * scale;
  const height = picture.height * scale;
  return { x: (frame.width - width) / 2, y: (frame.height - height) / 2, width, height };
}

/** The largest size of a shape that fits in a box. */
export function sizeIn(shape: Size, box: Size): Size {
  const { width, height } = placeOn(box, shape, false);
  return { width: Math.max(Math.round(width), 1), height: Math.max(Math.round(height), 1) };
}

/**
 * Shows what an output makes of a picture, as `outputPlan` renders it: cut off, or with black or
 * itself around it. Small and good enough to choose by.
 */
export function drawOutput(
  canvas: HTMLCanvasElement,
  picture: CanvasImageSource & Size,
  size: Size,
  fit: OutputFit,
): void {
  if (canvas.width !== size.width) canvas.width = size.width;
  if (canvas.height !== size.height) canvas.height = size.height;
  const painter = canvas.getContext("2d", { alpha: false });
  if (!painter) return;
  painter.imageSmoothingQuality = "high";
  painter.fillStyle = "#000000";
  painter.fillRect(0, 0, size.width, size.height);
  const draw = ({ x, y, width, height }: Placed) => painter.drawImage(picture, x, y, width, height);
  if (fit === "blur") {
    painter.save();
    painter.filter = `blur(${Math.max(Math.min(size.width, size.height) / 24, 1)}px) brightness(0.65)`;
    // Larger than the frame, so that no edge of the blur shows.
    painter.translate(size.width / 2, size.height / 2);
    painter.scale(1.12, 1.12);
    painter.translate(-size.width / 2, -size.height / 2);
    draw(placeOn(size, picture, true));
    painter.restore();
  }
  draw(placeOn(size, picture, fit === "crop"));
}
