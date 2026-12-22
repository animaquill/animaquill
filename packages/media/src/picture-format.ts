/** What a file is by its first bytes, whatever its name or type says. */
export type PictureFormat =
  | "png"
  | "jpeg"
  | "gif"
  | "webp"
  | "avif"
  | "bmp"
  | "ico"
  | "svg"
  | "heic"
  | "jxl"
  | "tiff"
  | "psd";

/** As much of a file as `pictureFormatOf` looks at: a drawing can start with long comments. */
export const PICTURE_HEAD_BYTES = 64 * 1024;

const isAt = (bytes: Uint8Array, at: number, wanted: readonly number[]): boolean =>
  wanted.every((byte, index) => bytes[at + index] === byte);

export const textAt = (bytes: Uint8Array, at: number, length: number): string =>
  String.fromCharCode(...bytes.subarray(at, at + length));

/** The kinds of file that an ISO file (`ftyp`) says it is, the main one first. */
function brandsOf(bytes: Uint8Array): readonly string[] {
  if (textAt(bytes, 4, 4) !== "ftyp") return [];
  const size = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0);
  const brands = [textAt(bytes, 8, 4)];
  for (let at = 16; at + 4 <= Math.min(size, bytes.length); at += 4)
    brands.push(textAt(bytes, at, 4));
  return brands;
}

/** Sizes of the header of a BMP, which tell it from other files that start with "BM". */
const BMP_HEADERS = new Set([12, 16, 40, 52, 56, 64, 108, 124]);

/** What may come before the first element of an XML file, by how it starts and ends. */
const ASIDES = [
  ["<?", "?>"],
  ["<!--", "-->"],
] as const;
const SPACE = /[\uFEFF\s]*/y;
const DOCTYPE = /<!DOCTYPE(?:[^[>]|\[[^\]]*\])*>/iy;
const SVG_TAG = /<(?:[\w.-]+:)?svg[\s/>]/iy;

/** Where a sticky pattern ends that is looked for at one place. Undefined when it is not there. */
function endOf(pattern: RegExp, text: string, at: number): number | undefined {
  pattern.lastIndex = at;
  return pattern.test(text) ? pattern.lastIndex : undefined;
}

/**
 * Where the first element of a file starts, if it is `<svg>`. Every file that comes in is looked at,
 * so this goes over the text once: one pattern for all of it can take forever with many comments.
 */
export function svgStartIn(text: string): number | undefined {
  let at = 0;
  for (;;) {
    at = endOf(SPACE, text, at) ?? at;
    const aside = ASIDES.find(([start]) => text.startsWith(start, at));
    if (aside) {
      const [start, end] = aside;
      const found = text.indexOf(end, at + start.length);
      if (found < 0) return undefined;
      at = found + end.length;
      continue;
    }
    const after = endOf(DOCTYPE, text, at);
    if (after === undefined) return endOf(SVG_TAG, text, at) === undefined ? undefined : at;
    at = after;
  }
}

function headText(bytes: Uint8Array): string {
  const encoding = isAt(bytes, 0, [0xff, 0xfe])
    ? "utf-16le"
    : isAt(bytes, 0, [0xfe, 0xff])
      ? "utf-16be"
      : "utf-8";
  return new TextDecoder(encoding).decode(bytes);
}

/** Undefined for what is no picture that this knows. */
export function pictureFormatOf(head: Uint8Array): PictureFormat | undefined {
  if (head.length < 4) return undefined;
  if (isAt(head, 0, [0x89, 0x50, 0x4e, 0x47])) return "png";
  if (isAt(head, 0, [0xff, 0xd8, 0xff])) return "jpeg";
  if (textAt(head, 0, 4) === "GIF8") return "gif";
  if (textAt(head, 0, 4) === "RIFF" && textAt(head, 8, 4) === "WEBP") return "webp";
  if (textAt(head, 0, 2) === "BM" && BMP_HEADERS.has(head[14] ?? 0) && head[15] === 0) return "bmp";
  if (isAt(head, 0, [0, 0, 1, 0]) && (head[4] ?? 0) > 0 && head[5] === 0) return "ico";
  if (isAt(head, 0, [0x49, 0x49, 0x2a, 0]) || isAt(head, 0, [0x4d, 0x4d, 0, 0x2a])) return "tiff";
  if (textAt(head, 0, 4) === "8BPS") return "psd";
  if (isAt(head, 0, [0xff, 0x0a]) || textAt(head, 4, 4) === "JXL ") return "jxl";
  const brands = brandsOf(head);
  // A HEIC and an AVIF can both name the general kind they are of first.
  if (brands.some((brand) => brand === "avif" || brand === "avis")) return "avif";
  if (brands.some((brand) => /^(?:hei[cxms]|hev[cxms]|mif1|msf1)$/.test(brand))) return "heic";
  return svgStartIn(headText(head)) === undefined ? undefined : "svg";
}

/** What the first bytes of a file say it is, see `pictureFormatOf`. */
export async function pictureFormatIn(file: Blob): Promise<PictureFormat | undefined> {
  const head = await file.slice(0, PICTURE_HEAD_BYTES).arrayBuffer();
  return pictureFormatOf(new Uint8Array(head));
}
