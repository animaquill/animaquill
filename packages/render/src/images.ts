import {
  animationFrameAt,
  animationLength,
  animationOf,
  pictureFormatIn,
  readSvg,
  type Animation,
} from "@animaquill/media/pictures";
import { FrameCache } from "./frame-cache.ts";
import type { Picture } from "./picture.ts";
import { drawPart, halvingsOf, KeptHalves, passing, type Drawable } from "./shrink.ts";

/** An image file, opened. */
export interface OpenedImage {
  /**
   * What it shows at this second of it: the same at any moment, unless it moves. Past its end it
   * stays on its last frame. Whether it starts over is for its clip to say, see `mediaTimeOf`. With
   * `before`, for a clip that plays backwards, it is the frame before this second.
   */
  at(seconds: number, before?: boolean): Promise<Picture>;
  /** Seconds that it takes once, when it moves. */
  readonly duration?: number;
  close(): void;
}

/** The frames of one picture that moves may take this much memory: a few hundred small ones. */
const ROOM_FOR_FRAMES = 96 * 1024 * 1024;

const drawableOf = (bitmap: ImageBitmap | OffscreenCanvas): Drawable => ({
  width: bitmap.width,
  height: bitmap.height,
  draw: (target, ...where) => target.drawImage(bitmap, ...where),
});

/** With `kept`, for one that stays: what it takes to draw it small is only made once. */
export function imagePicture(
  bitmap: ImageBitmap | OffscreenCanvas,
  close: () => void = () => {},
  kept?: KeptHalves,
): Picture {
  const drawable = drawableOf(bitmap);
  const pictureOf = (halvesOf: (halvings: number) => Drawable): Picture => ({
    width: bitmap.width,
    height: bitmap.height,
    draw: (target, x, y, width, height) =>
      drawPart(target, drawable, halvesOf, { x, y, width, height }),
    close,
  });
  if (!kept) return pictureOf((halvings) => passing.of(drawable, halvings));
  return {
    ...pictureOf((halvings) => kept.of(halvings)),
    getReady: (scale, turn) => kept.getReady(halvingsOf(scale, drawable), turn),
    soFar: pictureOf((halvings) => kept.soFar(halvings)),
  };
}

/** Without anything that would need more than the file: an address with the content in it. */
async function addressOf(markup: string): Promise<string> {
  const reader = new FileReader();
  const done = new Promise<string>((resolve, reject) => {
    reader.addEventListener("load", () => resolve(reader.result as string));
    reader.addEventListener("error", () => reject(reader.error ?? new Error("Not read")));
  });
  reader.readAsDataURL(new Blob([markup], { type: "image/svg+xml" }));
  return done;
}

/**
 * A drawing. It is drawn as shapes every time, right at the pixels where it goes, so that it is
 * sharp at any size, and the same in a preview and an export of the same size. As an image, a
 * browser runs no code of it and loads nothing for it. It comes in an address of its own content,
 * because of all others Chrome thinks that HTML inside of it may have come from somewhere else, and
 * then nothing of the canvas can be read any more.
 */
async function openSvg(file: Blob): Promise<OpenedImage> {
  const facts = readSvg(new Uint8Array(await file.arrayBuffer()));
  if (!facts) throw new Error("Not a drawing");
  const image = new Image();
  image.src = await addressOf(facts.markup);
  await image.decode();
  const { width, height } = facts;
  const picture: Picture = {
    width,
    height,
    draw(target, x, y, partWidth, partHeight) {
      target.drawImage(image, x, y, partWidth, partHeight, x, y, partWidth, partHeight);
    },
    close() {},
  };
  return { at: async () => picture, close() {} };
}

function openMoving(bytes: Uint8Array<ArrayBuffer>, animation: Animation): OpenedImage {
  const decoder = new ImageDecoder({
    data: bytes,
    type: animation.type,
    preferAnimation: true,
  });
  // Closed before it is through, which is no failure.
  decoder.completed.catch(() => {});
  decoder.tracks.ready.catch(() => {});
  const frames = new FrameCache<ImageBitmap>(
    {
      async make(index) {
        await decoder.completed;
        await decoder.tracks.ready;
        const there = decoder.tracks.selectedTrack?.frameCount ?? 1;
        // A file that was cut off says more than it has.
        const { image } = await decoder.decode({ frameIndex: Math.min(index, there - 1) });
        try {
          return await createImageBitmap(image);
        } finally {
          image.close();
        }
      },
      bytesOf: ({ width, height }) => width * height * 4,
      close: (bitmap) => bitmap.close(),
    },
    ROOM_FOR_FRAMES,
  );
  return {
    duration: animationLength(animation),
    async at(seconds, before) {
      const { frame, release } = await frames.hold(animationFrameAt(animation, seconds, before));
      return imagePicture(frame, release);
    },
    close() {
      frames.close();
      // What it is still decoding fails, which nobody waits for any more.
      decoder.close();
    },
  };
}

async function openStill(file: Blob): Promise<OpenedImage> {
  const bitmap = await createImageBitmap(file);
  const halves = new KeptHalves(drawableOf(bitmap));
  const picture = imagePicture(bitmap, () => {}, halves);
  return {
    at: async () => picture,
    close() {
      halves.close();
      bitmap.close();
    },
  };
}

/** Rejects when the browser cannot read it. */
export async function openImage(file: Blob): Promise<OpenedImage> {
  const format = await pictureFormatIn(file);
  if (format === "svg") return openSvg(file);
  if (format === "gif" || format === "png" || format === "webp" || format === "avif") {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const animation = animationOf(bytes, format);
    if (animation) return openMoving(bytes, animation);
  }
  return openStill(file);
}
