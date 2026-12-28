import { describe, expect, it } from "vitest";
import type { Context2D } from "./compose.ts";
import { imagePicture } from "./images.ts";
import { KeptHalves, type Drawable } from "./shrink.ts";

/** A photo of 4000 by 3000, drawn at a fifth of its size, and how wide what gets drawn there is. */
function photo() {
  const drawn: number[] = [];
  const bitmapOf = (width: number, height: number) =>
    ({ width, height, close: () => {} }) as unknown as ImageBitmap;
  const bitmap = bitmapOf(4000, 3000);
  const contextOf = (canvas: object, draw: (image: ImageBitmap) => void) => ({
    canvas,
    clearRect: () => {},
    drawImage: draw,
    getTransform: () => ({ a: 0.2, b: 0, c: 0, d: 0.2 }),
  });
  const make = (width: number, height: number) =>
    contextOf(
      { width, height, transferToImageBitmap: () => bitmapOf(width, height) },
      () => {},
    ) as unknown as OffscreenCanvasRenderingContext2D;
  const target = contextOf({}, (image) => void drawn.push(image.width)) as unknown as Context2D;
  const itself: Drawable = {
    width: 4000,
    height: 3000,
    draw: (onto, ...where) => onto.drawImage(bitmap, ...where),
  };
  return { bitmap, target, drawn, kept: new KeptHalves(itself, make) };
}

describe("a photo that is drawn small", () => {
  const everything = [0, 0, 4000, 3000] as const;

  it("is made small first, or drawn from what there is by now", async () => {
    const { bitmap, target, drawn, kept } = photo();
    const picture = imagePicture(bitmap, () => {}, kept);
    const { soFar } = picture;
    expect([soFar?.width, soFar?.height]).toEqual([4000, 3000]);
    soFar?.draw(target, ...everything);
    picture.draw(target, ...everything);
    soFar?.draw(target, ...everything);
    expect(drawn).toEqual([4000, 1000, 1000]);
  });

  it("gets ready for as small as it is asked to", async () => {
    const { bitmap, target, drawn, kept } = photo();
    const picture = imagePicture(bitmap, () => {}, kept);
    await picture.getReady?.(0.3, async () => true);
    picture.soFar?.draw(target, ...everything);
    await picture.getReady?.(0.2, async () => true);
    picture.soFar?.draw(target, ...everything);
    expect(drawn).toEqual([2000, 1000]);
  });

  it("has nothing to get ready where it is there for one frame", () => {
    const { bitmap } = photo();
    const picture = imagePicture(bitmap);
    expect(picture.getReady).toBeUndefined();
    expect(picture.soFar).toBeUndefined();
  });
});
