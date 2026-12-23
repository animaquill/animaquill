import { ALL_FORMATS, BlobSource, Input } from "mediabunny";
import { animationOf } from "./animation.ts";
import { pictureFormatIn, type PictureFormat } from "./picture-format.ts";

/** Why a file cannot be used as a picture, a video or a sound here, as far as the file says. */
export type Unreadable =
  /** Something else altogether, such as a document. */
  | { readonly reason: "type" }
  /** A file of a format that this browser does not read, by its name. */
  | { readonly reason: "format"; readonly format: string; readonly kind: MediaKind }
  /** The browser reads the file, but has no decoder for what is in it. */
  | { readonly reason: "codec"; readonly track: "video" | "audio"; readonly codec: string }
  /** A picture that moves, which this browser cannot take apart. */
  | { readonly reason: "moving" }
  /** A drawing that is not whole. */
  | { readonly reason: "svg" }
  /** It says it is media, and cannot be read: cut off, or not what its name says. */
  | { readonly reason: "broken" };

type MediaKind = "video" | "audio" | "image";

/** WMV and WMA are the same container: only what a file is called tells the two apart. */
const beginsAsWindowsMedia = (head: Uint8Array) =>
  hasBytes(head, [0x30, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11]);

/** Formats people have files of, which browsers do not read, by how the files begin. */
const FOREIGN: readonly {
  readonly format: string;
  readonly kind: MediaKind;
  readonly extensions: readonly string[];
  readonly begins: (head: Uint8Array) => boolean;
}[] = [
  {
    format: "AVI",
    kind: "video",
    extensions: ["avi"],
    begins: (head) => text(head, 0, 4) === "RIFF" && text(head, 8, 4) === "AVI ",
  },
  {
    format: "WMV",
    kind: "video",
    extensions: ["wmv", "asf"],
    begins: beginsAsWindowsMedia,
  },
  {
    format: "FLV",
    kind: "video",
    extensions: ["flv", "f4v"],
    begins: (head) => text(head, 0, 3) === "FLV",
  },
  {
    format: "MPG",
    kind: "video",
    extensions: ["mpg", "mpeg", "vob"],
    begins: (head) => hasBytes(head, [0, 0, 1, 0xba]),
  },
  {
    format: "RMVB",
    kind: "video",
    extensions: ["rm", "rmvb"],
    begins: (head) => text(head, 0, 4) === ".RMF",
  },
  {
    format: "WMA",
    kind: "audio",
    extensions: ["wma"],
    begins: beginsAsWindowsMedia,
  },
  {
    format: "APE",
    kind: "audio",
    extensions: ["ape"],
    begins: (head) => text(head, 0, 4) === "MAC ",
  },
  {
    format: "AIFF",
    kind: "audio",
    extensions: ["aif", "aiff", "aifc"],
    begins: (head) => text(head, 0, 4) === "FORM" && text(head, 8, 3) === "AIF",
  },
  {
    format: "MIDI",
    kind: "audio",
    extensions: ["mid", "midi"],
    begins: (head) => text(head, 0, 4) === "MThd",
  },
  {
    format: "HEIC",
    kind: "image",
    extensions: ["heic", "heif"],
    begins: (head) => text(head, 4, 4) === "ftyp" && /^(hei|hev|mif1|msf1)/.test(text(head, 8, 4)),
  },
  {
    format: "PSD",
    kind: "image",
    extensions: ["psd", "psb"],
    begins: (head) => text(head, 0, 4) === "8BPS",
  },
  {
    format: "TIFF",
    kind: "image",
    extensions: ["tif", "tiff"],
    begins: (head) =>
      hasBytes(head, [0x49, 0x49, 0x2a, 0]) || hasBytes(head, [0x4d, 0x4d, 0, 0x2a]),
  },
  {
    format: "RAW",
    kind: "image",
    extensions: ["cr2", "cr3", "nef", "arw", "dng", "orf", "rw2", "raf"],
    begins: () => false,
  },
];

/** What the names of files of media and of fonts end in that browsers read, or may. */
const READABLE: ReadonlySet<string> = new Set(
  [
    "mp4 m4v mov webm mkv ogv ts mts m2ts 3gp",
    "mp3 wav m4a aac flac ogg oga opus weba",
    "png jpg jpeg jfif gif webp avif bmp ico svg jxl",
    "ttf otf woff woff2 ttc",
  ].flatMap((kind) => kind.split(" ")),
);

const hasBytes = (head: Uint8Array, bytes: readonly number[]) =>
  bytes.every((byte, index) => head[index] === byte);

const text = (head: Uint8Array, from: number, length: number) =>
  String.fromCharCode(...head.subarray(from, from + length));

const extensionOf = (name: string) => /\.([A-Za-z0-9]{1,8})$/.exec(name)?.[1]?.toLowerCase() ?? "";

/** Whether a file is media or a font going by its name alone, also of a format that browsers do not read. */
export function looksLikeMedia(name: string): boolean {
  const extension = extensionOf(name);
  return READABLE.has(extension) || FOREIGN.some((each) => each.extensions.includes(extension));
}

/** Why nothing was found in a file, by how it begins, what it is called and what type it says. */
export function unreadableBy(head: Uint8Array, name: string, type: string): Unreadable {
  const extension = extensionOf(name);
  // What is in the file counts more than its name.
  const foreign =
    FOREIGN.find((each) => each.extensions.includes(extension) && each.begins(head)) ??
    FOREIGN.find((each) => each.begins(head)) ??
    FOREIGN.find((each) => each.extensions.includes(extension));
  if (foreign && head.length > 0)
    return { reason: "format", format: foreign.format, kind: foreign.kind };
  return READABLE.has(extension) || foreign || /^(video|audio|image)\//.test(type)
    ? { reason: "broken" }
    : { reason: "type" };
}

/** What people call the formats of pictures that browsers may not have. */
const NAMES: Partial<Record<PictureFormat, string>> = {
  avif: "AVIF",
  heic: "HEIC",
  jxl: "JPEG XL",
  psd: "PSD",
  tiff: "TIFF",
  webp: "WebP",
};

/** What a picture says about itself, by more of the file than how it begins. */
async function unreadablePicture(file: Blob): Promise<Unreadable | undefined> {
  const format = await pictureFormatIn(file).catch(() => undefined);
  if (!format) return undefined;
  if (format === "svg") return { reason: "svg" };
  if (typeof ImageDecoder === "undefined") {
    if (animationOf(new Uint8Array(await file.arrayBuffer()), format)) return { reason: "moving" };
  }
  const name = NAMES[format];
  // These are in every browser that has them at all, so the file itself is broken.
  if (name === undefined || (await decodesPicture(format))) return undefined;
  return { reason: "format", format: name, kind: "image" };
}

async function decodesPicture(format: PictureFormat): Promise<boolean> {
  if (typeof ImageDecoder === "undefined") return false;
  return ImageDecoder.isTypeSupported(`image/${format}`).catch(() => false);
}

/** Says why `probeMedia` found nothing in a file. */
export async function whyUnreadable(file: Blob, name: string): Promise<Unreadable> {
  const picture = await unreadablePicture(file).catch(() => undefined);
  if (picture) return picture;
  const head = await file
    .slice(0, 16)
    .arrayBuffer()
    .catch(() => new ArrayBuffer(0));
  return unreadableBy(new Uint8Array(head), name, file.type);
}

/** What people call the codecs that browsers may have no decoder for. */
const CODECS: Readonly<Record<string, string>> = {
  avc: "H.264",
  hevc: "H.265（HEVC）",
  av1: "AV1",
  vp8: "VP8",
  vp9: "VP9",
  aac: "AAC",
  ac3: "AC-3",
  eac3: "E-AC-3",
  apch: "ProRes",
  apcn: "ProRes",
  apcs: "ProRes",
  apco: "ProRes",
  ap4h: "ProRes",
  ap4x: "ProRes",
  AVdh: "DNxHR",
  AVdn: "DNxHD",
  mp4v: "MPEG-4",
  "ac-3": "AC-3",
  "ec-3": "E-AC-3",
  A_AC3: "AC-3",
  A_EAC3: "E-AC-3",
  A_DTS: "DTS",
  dtsc: "DTS",
  alac: "ALAC",
  mjpa: "MJPEG",
  jpeg: "MJPEG",
};

const codecName = (codec: string | null, inside: unknown): string => {
  const id =
    typeof inside === "string" ? inside.trim() : typeof inside === "number" ? `${inside}` : "";
  return CODECS[codec ?? id] ?? codec?.toUpperCase() ?? (/^[\w./-]{1,20}$/.test(id) ? id : "?");
};

/** The codecs of a file that this browser has no decoder for, by name. */
export interface Undecodable {
  readonly video?: string;
  readonly audio?: string;
}

/**
 * Which tracks of a video or a sound this browser cannot decode. Only the container is read, and the
 * browser is asked. Nothing where it cannot be asked: playing says so then.
 */
export async function undecodableIn(file: Blob): Promise<Undecodable> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const video = typeof VideoDecoder === "undefined" ? null : await input.getPrimaryVideoTrack();
    const audio = typeof AudioDecoder === "undefined" ? null : await input.getPrimaryAudioTrack();
    const decodes = (track: { canDecode(): Promise<boolean> }) =>
      track.canDecode().catch(() => true);
    return {
      ...(video &&
        !(await decodes(video)) && { video: codecName(video.codec, video.internalCodecId) }),
      ...(audio &&
        !(await decodes(audio)) && { audio: codecName(audio.codec, audio.internalCodecId) }),
    };
  } catch {
    return {};
  } finally {
    input.dispose();
  }
}

/** What the picture and the sound of a file are encoded as, by name, as far as there are any. */
export async function codecsIn(file: Blob): Promise<readonly string[]> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const tracks = [await input.getPrimaryVideoTrack(), await input.getPrimaryAudioTrack()];
    return tracks.flatMap((track) =>
      track ? [codecName(track.codec, track.internalCodecId)] : [],
    );
  } catch {
    return [];
  } finally {
    input.dispose();
  }
}
