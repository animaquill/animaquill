import type { RenderLayer, RenderPlan } from "@animaquill/core";
import { boxOf, fitIn, layerMatrix, multiply, rangeOf, viewMatrix } from "@animaquill/core/view";
import { effectInputSize } from "./effects/size.ts";
import { pictureBytesOf, previewSizeOf, type CopiedFrame } from "./frame-copy.ts";
import { framesThatWait } from "./reverse-reader.ts";
import { isTurned, standsStill } from "./turned-reader.ts";

/** So much of the size of a video, and never less: a slightly larger one starts the reading over. */
const COPY_SIZES = [1 / 8, 1 / 4, 1 / 2, Math.SQRT1_2, 1];
/** At so many moments over a clip, how large it shows gets looked at. */
const SIZE_LOOKS = 8;
/** A clip that starts this soon after another gets ready while that one still shows. */
const SOON_SECONDS = 2;

interface Size {
  readonly width: number;
  readonly height: number;
}

/** A video that frames are copied of, as large as its file has it, see `VideoFrames`. */
export interface CopiedVideo extends Size {
  readonly standsFor?: Size | undefined;
}

/** How something of this size goes on such a picture in a clip, at a few moments over the clip. */
function looksAt(layer: RenderLayer, natural: Size, plan: RenderPlan, picture: Size) {
  const shown = { ...plan, width: picture.width, height: picture.height };
  const { start, end } = rangeOf(layer);
  return Array.from({ length: SIZE_LOOKS + 1 }, (_, index) => {
    const seconds = start + ((end - start) * index) / SIZE_LOOKS;
    const box = boxOf(layer, seconds, natural, shown.stage);
    const toPicture = multiply(viewMatrix(shown, seconds), layerMatrix(layer, seconds, box));
    const [a, b, c, d] = multiply(toPicture, fitIn(layer.fit, natural, box).matrix);
    /** One is pixel for pixel. */
    const scale = Math.max(Math.hypot(a, b), Math.hypot(c, d));
    return { box, toPicture, scale };
  });
}

/** How large copies of the frames of a clip have to be to be as sharp as ever on such a picture. */
export function sharpCopyOf(
  layer: RenderLayer,
  { width, height, standsFor }: CopiedVideo,
  plan: RenderPlan,
  picture: Size,
): Size {
  const asVideo = standsFor ?? { width, height };
  const scales = looksAt(layer, asVideo, plan, picture).map(({ scale }) => scale);
  const most = Math.max(0, ...scales.filter(Number.isFinite)) * (asVideo.width / width);
  const scale = COPY_SIZES.find((size) => size >= most) ?? 1;
  return previewSizeOf({ width, height }, { width: width * scale, height: height * scale });
}

/**
 * How small a picture gets in a clip on any of these, apart from where there is none of it, such as
 * before it grows from nothing. `Infinity` where there never is any.
 */
export function leastScaleOf(
  layer: RenderLayer,
  natural: Size,
  plan: RenderPlan,
  pictures: readonly Size[],
): number {
  const scales = pictures.flatMap((picture) =>
    looksAt(layer, natural, plan, picture).map(({ box, toPicture, scale }) => {
      if (!layer.effects?.length) return scale;
      // Effects get a picture of the box to work on, with fewer pixels where the box is very large.
      const input = effectInputSize(toPicture, box, picture).width / box.width;
      return scale * Math.min(input / Math.hypot(toPicture[0], toPicture[1]), 1);
    }),
  );
  return Math.min(...scales.filter((scale) => scale > 0));
}

/** How large a picture is: once it stands still, while it moves, and as it would be exported. */
export interface PictureSizes {
  readonly still: Size;
  readonly moving: Size;
  readonly full: Size;
}

/**
 * Whether a picture that moves has fewer pixels than people would see of the export, which is what a
 * lower quality does. That it gets even more than those once it stands still, as on a dense screen,
 * says nothing about the quality.
 */
export const isLowered = ({ still, moving, full }: PictureSizes): boolean =>
  moving.width < Math.min(still.width, full.width);

/** How large the frames are that are kept, and whether being in time matters more for them. */
export interface KeptCopy extends Size {
  /** See `VideoPictureOptions`: for those that only ever show while the picture moves. */
  readonly quick: boolean;
  /**
   * What one may take that stays as the decoder gave it, see `previewCopyOf`: as much as a picture for
   * the export would, however small it shows here. To make one smaller takes as long as to show it,
   * and many never show: those that come too late, and all before the one that somebody looks at.
   */
  readonly most: number;
}

export const isSameCopy = (a: KeptCopy, b: KeptCopy): boolean =>
  a.width === b.width && a.height === b.height && a.quick === b.quick && a.most === b.most;

/**
 * Whether a frame that was copied for another size will do where they are kept like this now. One that
 * was shrunk quickly is not for a picture that stands still, though it is as large. And of one that
 * stayed as the decoder gave it there is none better, also where it is smaller than the file says.
 */
export const isGoodEnoughFor = (
  { displayWidth, rough, standsFor }: Pick<CopiedFrame, "displayWidth" | "rough" | "standsFor">,
  { width, quick }: Pick<KeptCopy, "width" | "quick">,
): boolean => !standsFor || (displayWidth >= width && (quick || !rough));

/** How many clips that play backwards may be read while this one is, along with it. */
function readAlongWith(layer: RenderLayer, plan: RenderPlan): number {
  const { start, end } = rangeOf(layer);
  const along = plan.layers.filter((other) => {
    if (!isTurned(other) || standsStill(other)) return false;
    const range = rangeOf(other);
    return range.start < end + SOON_SECONDS && start < range.end + SOON_SECONDS;
  });
  return Math.max(along.length, 1);
}

/**
 * How large the frames are that are kept of a clip that plays backwards. As large as the picture
 * needs once it stands still, so that to stop and to go on keeps them. But where that leaves no room
 * for the frames between two key frames, playing decodes them over and over: then only as large as
 * the picture needs while it moves, and `SharpenedReader` gets the one it stops at.
 */
export function keptCopyOf(
  layer: RenderLayer,
  video: CopiedVideo & {
    /** The most frames there are from one key frame up to the next, as far as that is known. */
    readonly longest: number;
  },
  plan: RenderPlan,
  { limit, ...sizes }: PictureSizes & { readonly limit: number },
): KeptCopy {
  const { still, moving, full } = sizes;
  const whole = sharpCopyOf(layer, video, plan, full);
  const most = pictureBytesOf(whole.width, whole.height);
  const sharp = { ...sharpCopyOf(layer, video, plan, still), quick: false, most };
  if (still.width === moving.width && still.height === moving.height) return sharp;
  const part = limit / readAlongWith(layer, plan);
  const room = Math.floor(part / pictureBytesOf(sharp.width, sharp.height));
  if (video.longest <= framesThatWait(room)) return sharp;
  const small = sharpCopyOf(layer, video, plan, moving);
  return { ...small, quick: small.width < sharp.width && isLowered(sizes), most };
}
