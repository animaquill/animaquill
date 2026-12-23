import type { CoverPicture } from "@animaquill/media";

/** Players show a cover small, and it goes into every copy of the file: no larger than this. */
const MOST_ACROSS = 1920;
const QUALITY = 0.9;

/** A picture as the cover of a video: a JPEG, which players take, and no larger than one needs. */
export async function coverPicture(picture: ImageBitmap | Blob): Promise<CoverPicture> {
  const image = picture instanceof Blob ? await createImageBitmap(picture) : picture;
  try {
    const scale = Math.min(MOST_ACROSS / Math.max(image.width, image.height), 1);
    const width = Math.max(Math.round(image.width * scale), 1);
    const height = Math.max(Math.round(image.height * scale), 1);
    const canvas = new OffscreenCanvas(width, height);
    const painter = canvas.getContext("2d", { alpha: false });
    if (!painter) throw new Error("No 2D context");
    painter.imageSmoothingQuality = "high";
    // A picture with holes in it shows on black, as a player shows it.
    painter.fillRect(0, 0, width, height);
    painter.drawImage(image, 0, 0, width, height);
    const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: QUALITY });
    return { data: new Uint8Array(await blob.arrayBuffer()), mimeType: "image/jpeg" };
  } finally {
    image.close();
  }
}
