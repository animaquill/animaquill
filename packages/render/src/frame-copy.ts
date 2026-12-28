import { VideoSample } from "mediabunny";
import { drawsOnCard } from "./graphics-card.ts";
import type { VideoSampleLike } from "./picture.ts";
import type { KeptFrame } from "./reverse-reader.ts";
import { halvingsOf, passing } from "./shrink.ts";

/** A copy of a frame that draws like the frame did, see `videoPicture`. */
export type CopiedFrame = KeptFrame &
  VideoSampleLike & {
    /** It was shrunk a lot in one go, see `quick` in `VideoPictureOptions`. */
    readonly rough?: boolean;
  };

/** What a frame takes in the usual format of decoders: 8 bits, colour at half the size. */
export const rawBytesOf = (width: number, height: number): number =>
  Math.ceil(width * height * 1.5);

/** What it takes as a picture. */
export const pictureBytesOf = (width: number, height: number): number => width * height * 4;

/**
 * Copies a frame with every value the decoder gave, for an export: it draws as the frame itself
 * would. Some decoders do not say what format their frames are in. Those become a picture.
 */
export async function rawCopyOf(sample: VideoSample): Promise<CopiedFrame> {
  const { format, visibleRect } = sample;
  if (format === null) return pictureCopyOf(sample, sample.displayWidth, sample.displayHeight);
  const data = new ArrayBuffer(sample.allocationSize());
  const bytes = data.byteLength;
  const layout = await sample.copyTo(data);
  const init: VideoFrameBufferInit & { readonly transfer: readonly ArrayBuffer[] } = {
    format: format as VideoPixelFormat,
    codedWidth: visibleRect.width,
    codedHeight: visibleRect.height,
    displayWidth: sample.squarePixelWidth,
    displayHeight: sample.squarePixelHeight,
    timestamp: sample.microsecondTimestamp,
    duration: sample.microsecondDuration,
    colorSpace: sample.colorSpace.toJSON(),
    layout,
    // The frame takes the memory over. Without this it would copy once more.
    transfer: [data],
  };
  const copy = new VideoSample(new VideoFrame(data, init), {
    timestamp: sample.timestamp,
    duration: sample.duration,
    rotation: sample.rotation,
    flip: sample.flip,
  });
  return {
    bytes,
    timestamp: copy.timestamp,
    displayWidth: copy.displayWidth,
    displayHeight: copy.displayHeight,
    rotation: copy.rotation,
    flip: copy.flip,
    draw: (...where) => copy.draw(...where),
    toCanvasImageSource: () => copy.toCanvasImageSource(),
    close: () => copy.close(),
  };
}

/** How large a copy for a preview is: it fills the room there is, and is never larger than the video. */
export function previewSizeOf(
  video: { readonly width: number; readonly height: number },
  room: { readonly width: number; readonly height: number },
): { width: number; height: number } {
  const scale = Math.min(Math.max(room.width / video.width, room.height / video.height), 1);
  return {
    width: Math.max(Math.round(video.width * scale), 1),
    height: Math.max(Math.round(video.height * scale), 1),
  };
}

/**
 * Copies a frame as a picture of this size, turned the way it shows, for the preview. It goes on
 * saying how large the frame was: a clip of a fixed size is as large as that, not as its copy.
 * `quick` as for `videoPicture`.
 */
export function pictureCopyOf(
  sample: VideoSample,
  width: number,
  height: number,
  quick = false,
): CopiedFrame {
  // A canvas has pixels of its own. An `ImageBitmap` made of the frame itself may only point to it.
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("No 2D context");
  const whole = { width: sample.displayWidth, height: sample.displayHeight };
  const halvings = halvingsOf(Math.max(width / whole.width, height / whole.height), whole);
  if (quick || halvings === 0) sample.draw(context, 0, 0, width, height);
  else {
    const frame = passing.of(
      { ...whole, draw: (target, ...where) => sample.draw(target, ...where) },
      halvings,
    );
    frame.draw(context, 0, 0, frame.width, frame.height, 0, 0, width, height);
  }
  const bitmap = canvas.transferToImageBitmap();
  const draw: VideoSampleLike["draw"] = (target, sx, sy, sw, sh, dx, dy, dw, dh) =>
    target.drawImage(bitmap, sx, sy, sw, sh, dx, dy, dw, dh);
  return {
    bytes: pictureBytesOf(width, height),
    timestamp: sample.timestamp,
    displayWidth: width,
    displayHeight: height,
    rotation: 0,
    flip: false,
    standsFor: { width: sample.displayWidth, height: sample.displayHeight },
    rough: quick && halvings > 0,
    draw,
    toCanvasImageSource: () => bitmap,
    close: () => bitmap.close(),
  };
}

export interface PreviewCopyOptions {
  /** See `VideoPictureOptions`. */
  readonly quick?: boolean;
  readonly onCard?: () => boolean;
}

/**
 * Copies a frame for the preview, as a picture of this size. Those that the processor decoded are in
 * memory already, and stay as they are where that takes no more room.
 *
 * Without a graphics card they do however much room it takes: to make a picture of one takes many
 * times as long there as to copy it, which holds up the first one that shows after a jump. Most never
 * show at all: those that come too late, and all those before the one that somebody looks at. With a
 * card it takes no longer, and more of them fit, so that fewer are decoded more than once.
 */
export function previewCopyOf(
  sample: VideoSample,
  { width, height }: { readonly width: number; readonly height: number },
  { quick = false, onCard = drawsOnCard }: PreviewCopyOptions = {},
): CopiedFrame | Promise<CopiedFrame> {
  const isInMemory = sample.format?.startsWith("I4") ?? false;
  const isNoLarger = () => sample.allocationSize() <= pictureBytesOf(width, height);
  return isInMemory && (isNoLarger() || !onCard())
    ? rawCopyOf(sample)
    : pictureCopyOf(sample, width, height, quick);
}
