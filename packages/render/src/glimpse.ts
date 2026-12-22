import type { RenderPlan } from "@animaquill/core";
import { GLIMPSE_SIZE, type GlimpsedText } from "@animaquill/core/output-check";
import { outputSize } from "@animaquill/core/output";
import {
  boxOf,
  layerMatrix,
  multiply,
  sceneMatrix,
  sceneViewOf,
  transformPoint,
  viewMatrix,
  type Rect,
} from "@animaquill/core/view";

/** What a glimpse is drawn on: read back every time, which the processor does best. */
let small: OffscreenCanvasRenderingContext2D | undefined;

/** How bright a picture is, small: see `Glimpse` of the core. */
export function grayOf(picture: HTMLCanvasElement): Uint8Array {
  const { width, height } = GLIMPSE_SIZE;
  small ??=
    new OffscreenCanvas(width, height).getContext("2d", {
      alpha: false,
      willReadFrequently: true,
    }) ?? undefined;
  if (!small) return new Uint8Array();
  small.imageSmoothingQuality = "medium";
  small.drawImage(picture, 0, 0, width, height);
  return luma(small.getImageData(0, 0, width, height).data);
}

/** Pixels as how bright they are, as Rec. 709 weighs the colors. */
export function luma(pixels: Uint8ClampedArray): Uint8Array {
  const gray = new Uint8Array(pixels.length / 4);
  for (let at = 0; at < gray.length; at += 1) {
    const pixel = at * 4;
    gray[at] = Math.round(
      0.2126 * (pixels[pixel] as number) +
        0.7152 * (pixels[pixel + 1] as number) +
        0.0722 * (pixels[pixel + 2] as number),
    );
  }
  return gray;
}

/** Words of a glimpse are to know them by, not to read. */
const TEXT_LENGTH = 40;

/** Where text of the page of a scene is on the frame of an output, in shares of that. */
export function placeText(
  plan: RenderPlan,
  layerId: string,
  text: Rect & { readonly text: string },
  seconds: number,
): GlimpsedText | undefined {
  const layer = plan.layers.find(({ id }) => id === layerId);
  if (!layer) return undefined;
  const box = boxOf(layer, seconds, undefined, plan.stage);
  const scene = sceneMatrix(sceneViewOf(layer, plan.stage), box);
  // Text is measured from the corner of the page, and a scene has its origin in the middle.
  const [a, , , d] = scene;
  const page = [a, 0, 0, d, 0, 0] as const;
  const matrix = multiply(
    viewMatrix(plan, seconds),
    multiply(layerMatrix(layer, seconds, box), page),
  );
  const corners = [
    { x: text.x, y: text.y },
    { x: text.x + text.width, y: text.y },
    { x: text.x, y: text.y + text.height },
    { x: text.x + text.width, y: text.y + text.height },
  ].map((corner) => transformPoint(matrix, corner));
  const frame = outputSize(plan);
  // With room around it, the picture sits in the middle of the frame, and its own edge cuts.
  const size = plan.onto ? { width: plan.width, height: plan.height } : frame;
  const xs = corners.map(({ x }) => x / size.width);
  const ys = corners.map(({ y }) => y / size.height);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return {
    layer: layerId,
    text: text.text.slice(0, TEXT_LENGTH),
    x,
    y,
    width: Math.max(...xs) - x,
    height: Math.max(...ys) - y,
  };
}
