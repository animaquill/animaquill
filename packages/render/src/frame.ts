import type { RenderPlan } from "@animaquill/core";
import { outputSize, pictureOnFrame } from "@animaquill/core/output";

/** The short side of the copy that gets blurred: what is this small is soft already. */
const SOFT_SIDE = 90;
/** Of that copy, in its pixels. */
const SOFT_BLUR = 4;
/** How much darker than the picture what is around it is, so that the picture stands out. */
const SHADE = "rgba(0, 0, 0, 0.35)";

let soft: OffscreenCanvasRenderingContext2D | undefined;

/** The picture over all of the frame, blurred and a little darker. */
function putBehind(
  onto: CanvasRenderingContext2D,
  picture: CanvasImageSource,
  plan: Pick<RenderPlan, "width" | "height" | "onto">,
): void {
  const frame = outputSize(plan);
  const scale = SOFT_SIDE / Math.min(frame.width, frame.height);
  const width = Math.max(1, Math.round(frame.width * scale));
  const height = Math.max(1, Math.round(frame.height * scale));
  soft ??= new OffscreenCanvas(width, height).getContext("2d", { alpha: false }) ?? undefined;
  if (!soft) return;
  if (soft.canvas.width !== width) soft.canvas.width = width;
  if (soft.canvas.height !== height) soft.canvas.height = height;
  // Past the edges by what the blur takes in from there, so that no dark rim shows.
  const cover = Math.max(
    (width + SOFT_BLUR * 6) / plan.width,
    (height + SOFT_BLUR * 6) / plan.height,
  );
  const across = plan.width * cover;
  const down = plan.height * cover;
  soft.imageSmoothingQuality = "high";
  soft.filter = `blur(${SOFT_BLUR}px)`;
  soft.drawImage(picture, (width - across) / 2, (height - down) / 2, across, down);
  soft.filter = "none";
  onto.imageSmoothingEnabled = true;
  onto.imageSmoothingQuality = "high";
  onto.drawImage(soft.canvas, 0, 0, frame.width, frame.height);
  onto.fillStyle = SHADE;
  onto.fillRect(0, 0, frame.width, frame.height);
}

/** Puts a picture in the middle of its frame, with what the plan has around it. */
export function putOnFrame(
  onto: CanvasRenderingContext2D,
  picture: CanvasImageSource,
  plan: Pick<RenderPlan, "width" | "height" | "onto">,
): void {
  const frame = outputSize(plan);
  onto.resetTransform();
  onto.globalAlpha = 1;
  onto.globalCompositeOperation = "source-over";
  onto.fillStyle = "#000";
  onto.fillRect(0, 0, frame.width, frame.height);
  if (plan.onto?.around === "blur") putBehind(onto, picture, plan);
  const place = pictureOnFrame(plan);
  onto.drawImage(picture, place.x, place.y);
}
