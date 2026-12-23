import { ALL_FORMATS, BlobSource, Input } from "mediabunny";
import { animationLength, animationOf } from "./animation.ts";
import { startOf } from "./from-start.ts";
import { pictureFormatIn, type PictureFormat } from "./picture-format.ts";
import { readSvg } from "./svg.ts";

export {
  formatHash,
  hashFile,
  hashText,
  hashTextHex,
  hashingCopy,
  isSameHash,
  type HashOptions,
} from "./hash.ts";
export {
  codecsIn,
  looksLikeMedia,
  undecodableIn,
  whyUnreadable,
  type Undecodable,
  type Unreadable,
} from "./unreadable.ts";
export {
  containerOf,
  VideoFileWriter,
  type ByteSink,
  type EncodedFrame,
  type SoundCodecName,
  type VideoCodecName,
  type CoverPicture,
  type VideoFileOptions,
} from "./video-file.ts";

export type { PictureFormat } from "./picture-format.ts";

/** What a file contains, as far as the project cares. */
export interface MediaFacts {
  readonly kind: "video" | "audio" | "image";
  /** Seconds. A picture that stands still has none, and one that moves has. */
  readonly duration?: number;
  readonly width?: number;
  readonly height?: number;
  readonly fps?: number;
  readonly sampleRate?: number;
  /** Whether a video has sound, which then gets a clip of its own. */
  readonly hasAudio?: boolean;
}

async function probeImage(
  file: Blob,
  format: PictureFormat | undefined,
): Promise<MediaFacts | undefined> {
  try {
    if (format === "svg") {
      const drawing = readSvg(new Uint8Array(await file.arrayBuffer()));
      return drawing && { kind: "image", width: drawing.width, height: drawing.height };
    }
    const bitmap = await createImageBitmap(file);
    const { width, height } = bitmap;
    bitmap.close();
    const moving = animationOf(new Uint8Array(await file.arrayBuffer()), format);
    if (!moving) return { kind: "image", width, height };
    // It would stand still on the timeline, which is another picture than people brought in.
    if (typeof ImageDecoder === "undefined") return undefined;
    return { kind: "image", width, height, duration: animationLength(moving) };
  } catch {
    return undefined;
  }
}

/** Reads the container only. Nothing gets decoded, so this is quick also for long files. */
async function probeContainer(file: Blob): Promise<MediaFacts | undefined> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const video = await input.getPrimaryVideoTrack();
    const audio = await input.getPrimaryAudioTrack();
    if (!video && !audio) return undefined;
    const duration = (await input.computeDuration()) - (await startOf(input));
    if (!video) {
      return { kind: "audio", duration, sampleRate: audio?.sampleRate ?? 0 };
    }
    const stats = await video.computePacketStats(100);
    return {
      kind: "video",
      duration,
      width: video.displayWidth,
      height: video.displayHeight,
      fps: stats.averagePacketRate,
      hasAudio: audio !== null,
    };
  } catch {
    return undefined;
  } finally {
    input.dispose();
  }
}

/** Undefined when this browser cannot make sense of the file, see `whyUnreadable`. */
export async function probeMedia(file: Blob): Promise<MediaFacts | undefined> {
  // What is in the file counts: a name or a type can say anything, and a disk may say no type.
  const format = await pictureFormatIn(file).catch(() => undefined);
  return format || file.type.startsWith("image/")
    ? probeImage(file, format)
    : ((await probeContainer(file)) ?? probeImage(file, format));
}
