import type { TextLook, TextPose, TextPoses } from "@animaquill/core/text";
import type { Matrix } from "@animaquill/core/view";
import type { GlyphPicture } from "./glyphs.ts";

/**
 * Draws what of a text is not where it is at rest: see `textPosesAt`. The pictures are those a text
 * at rest is made of, so there is nothing for it to jump to once it gets there.
 */

/** The canvas a text is put together on: pixels per world unit, and where its box starts. */
interface Ground {
  readonly scale: number;
  readonly x: number;
  readonly y: number;
}

/** The picture of a character, and where that goes when it is at rest, in pixels. */
export interface Place {
  readonly picture: GlyphPicture;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** From where something is at rest to where it is, in pixels of the canvas. */
export const posedAround = (pose: TextPose, { scale, x, y }: Ground): Matrix => [
  pose.scale,
  0,
  0,
  pose.scale,
  x * (1 - pose.scale) + pose.x * scale,
  y * (1 - pose.scale) + pose.y * scale,
];

const isLike = (a: TextPose, b: TextPose) =>
  a === b || (a.alpha === b.alpha && a.scale === b.scale && a.x === b.x && a.y === b.y);

/**
 * How all of a text moves where it does that as one, with its background: then it is a picture that
 * is made once. Not while it is blurred, partly hidden or spread, which the background is not in the
 * same way, nor with a cursor, which comes and goes on its own.
 */
export function asOne(
  { whole, block, lines, cursor, spans }: TextPoses,
  background: NonNullable<TextLook["background"]>["shape"] | undefined,
): TextPose | undefined {
  if (!whole || cursor || spans || whole.blur > 0 || whole.cut !== undefined) return undefined;
  const behind = background === "block" ? [block] : background === "line" ? lines : [];
  return behind.every((pose) => isLike(pose, whole)) ? whole : undefined;
}

/**
 * How a see-through character takes the place of its outline below it: first all of what it covers
 * goes, then as much of it comes as shows. Without one, it goes over what is there.
 */
export type Step = "cut-out" | "fill-in" | undefined;

function setStep(on: OffscreenCanvasRenderingContext2D, { alpha }: TextPose, step: Step): void {
  on.globalAlpha = step === "cut-out" ? 1 : Math.min(alpha, 1);
  if (alpha >= 1 || !step) return;
  on.globalCompositeOperation = step === "cut-out" ? "destination-out" : "lighter";
}

function resetStep(on: OffscreenCanvasRenderingContext2D): void {
  on.globalAlpha = 1;
  on.globalCompositeOperation = "source-over";
}

/** Where a picture goes, and how much of its height still shows there. */
function placed({ x, y, width, height }: Place, pose: TextPose, ground: Ground) {
  const [scale, , , , moveX, moveY] = posedAround(pose, ground);
  const top = y * scale + moveY;
  const high = height * scale;
  const cut = pose.cut === undefined ? Infinity : Math.ceil(ground.y + pose.cut * ground.scale) + 1;
  return {
    x: x * scale + moveX,
    y: top,
    width: width * scale,
    height: Math.min(high, cut - top),
    share: Math.min((cut - top) / high, 1),
  };
}

/** Puts a character where it is now. */
export function putMoved(
  on: OffscreenCanvasRenderingContext2D,
  place: Place,
  pose: TextPose,
  ground: Ground,
  step?: Step,
): void {
  const { x, y, width, height, share } = placed(place, pose, ground);
  if (share <= 0) return;
  const { picture } = place;
  setStep(on, pose, step);
  // Between pixels, and never smaller than half without all of its pixels counting.
  on.imageSmoothingQuality = "medium";
  on.drawImage(
    picture.sheet.canvas,
    picture.x,
    picture.y,
    picture.width,
    picture.height * share,
    x,
    y,
    width,
    height,
  );
  on.imageSmoothingQuality = "low";
  resetStep(on);
}

/** Puts characters that move as one where they are now, blurred together, by way of a spare canvas. */
export function putBlurred(
  on: OffscreenCanvasRenderingContext2D,
  spare: OffscreenCanvasRenderingContext2D,
  places: readonly Place[],
  pose: TextPose,
  ground: Ground,
  step?: Step,
): void {
  const clear = { ...pose, alpha: 1 };
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const place of places) {
    putMoved(spare, place, clear, ground);
    const { x, y, width, height } = placed(place, clear, ground);
    left = Math.min(left, Math.floor(x) - 1);
    top = Math.min(top, Math.floor(y) - 1);
    right = Math.max(right, Math.ceil(x + width) + 1);
    bottom = Math.max(bottom, Math.ceil(y + height) + 1);
  }
  left = Math.max(left, 0);
  top = Math.max(top, 0);
  const width = Math.min(right, spare.canvas.width) - left;
  const height = Math.min(bottom, spare.canvas.height) - top;
  if (width <= 0 || height <= 0) return;
  const blur = pose.blur * ground.scale;
  const past = Math.ceil(3 * blur) + 2;
  on.save();
  // A browser filters all that may be drawn on, which without this is all of the text, for each of
  // its characters.
  on.beginPath();
  on.rect(left - past, top - past, width + 2 * past, height + 2 * past);
  on.clip();
  setStep(on, pose, step);
  on.filter = `blur(${blur}px)`;
  on.drawImage(spare.canvas, left, top, width, height, left, top, width, height);
  on.restore();
  spare.clearRect(left, top, width, height);
}
