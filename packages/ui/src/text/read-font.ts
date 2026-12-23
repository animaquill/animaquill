import { fontFormatOf, fontNameOfFile, readFontFile, type FontFacts } from "@animaquill/core";
import { isInvisible, packRanges, type Ranges } from "@animaquill/fonts";
import type { Asset } from "@animaquill/schema";

export type FontInfo = NonNullable<Asset["font"]>;

/** Why a file cannot be used as a font. */
export type FontProblem =
  /** Several fonts in one file, which browsers do not read. */
  | { readonly reason: "font-collection" }
  /** The browser does not take it: cut off, or not what its name says. */
  | { readonly reason: "broken" };

/** No name of a font is longer in a project. */
const LONGEST_NAME = 200;

const inflate = async (bytes: Uint8Array): Promise<Uint8Array> => {
  const packed = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream();
  const open = packed.pipeThrough(new DecompressionStream("deflate"));
  return new Uint8Array(await new Response(open).arrayBuffer());
};

/** Whether a file is a font, going by how it begins. */
export async function isFont(file: Blob): Promise<boolean> {
  return fontFormatOf(new Uint8Array(await file.slice(0, 4).arrayBuffer())) !== undefined;
}

/**
 * What the project keeps of a font: what it is called, how heavy it is, and which characters it
 * has, so that what lacks one is known without opening the file.
 */
export async function fontInfoOf(file: Blob, name: string): Promise<FontInfo | FontProblem> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (fontFormatOf(bytes) === "collection") return { reason: "font-collection" };
  const facts: FontFacts | undefined = await readFontFile(bytes, inflate);
  const covers = facts && (await coversOf(bytes));
  if (!covers || covers.length === 0) return { reason: "broken" };
  const { family = fontNameOfFile(name), weight = [400, 400], style = "normal" } = facts;
  return {
    family: family.slice(0, LONGEST_NAME),
    weight: [...weight],
    style,
    covers: packRanges(covers),
  };
}

/** Where characters are that a font can have: all but the empty planes. */
const PLANES: Ranges = [
  [0x20, 0xd7ff],
  [0xe000, 0xffff],
  [0x1_0000, 0x1_ffff],
  [0x2_0000, 0x3_3fff],
];
/** As many as are measured before the page gets to do something else. */
const AT_ONCE = 4000;
const SIZE = 100;
const UNASSIGNED = /^\p{Cn}$/u;

let imported = 0;

/**
 * Which characters a font has: each is measured with the font and behind it one that has them all
 * and shows nothing. What has no width and no ink then is not in it. That works for every format a
 * browser reads. Nothing where the browser does not take the font.
 */
async function coversOf(bytes: Uint8Array): Promise<Ranges | undefined> {
  const { BLANK_FONT } = await import("@animaquill/fonts/characters");
  imported += 1;
  const names = [`aq-import-${imported}`, `aq-import-${imported}-blank`] as const;
  const blank = Uint8Array.from(atob(BLANK_FONT), (char) => char.charCodeAt(0));
  const faces = [
    new FontFace(names[0], bytes as Uint8Array<ArrayBuffer>),
    new FontFace(names[1], blank),
  ];
  try {
    await Promise.all(faces.map((face) => face.load()));
  } catch {
    return undefined;
  }
  for (const face of faces) document.fonts.add(face);
  try {
    const context = new OffscreenCanvas(1, 1).getContext("2d");
    if (!context) return undefined;
    context.font = `${SIZE}px "${names[0]}", "${names[1]}"`;
    const found: [number, number][] = [];
    let measured = 0;
    for (const [first, last] of PLANES) {
      for (let code = first; code <= last; code += 1) {
        const char = String.fromCodePoint(code);
        if (UNASSIGNED.test(char) || isInvisible(char)) continue;
        measured += 1;
        if (measured % AT_ONCE === 0) await new Promise((resolve) => setTimeout(resolve));
        const { width, actualBoundingBoxAscent, actualBoundingBoxDescent } =
          context.measureText(char);
        if (width <= 0 && actualBoundingBoxAscent + actualBoundingBoxDescent <= 0) continue;
        const before = found.at(-1);
        if (before?.[1] === code - 1) before[1] = code;
        else found.push([code, code]);
      }
    }
    return found;
  } finally {
    for (const face of faces) document.fonts.delete(face);
  }
}
