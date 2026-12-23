import type { PlannedFont } from "@animaquill/core";
import type { TextGlyph } from "@animaquill/core/text";
import { EMOJI_FONT } from "@animaquill/fonts";
import { setUp, type Ink, type TextFonts } from "./fonts.ts";

/** How far a font without letters that lean gets leant, instead of whatever the browser would do. */
const LEANING = Math.tan((12 * Math.PI) / 180);
/** Between where a character is and the next pixel, its picture knows this many places. */
const PLACES = 4;
/** The least width and height of a sheet, in pixels. */
const SHEET_SIDE = 512;
/** Around each picture, so that none has something of its neighbour. */
const GAP = 1;

export interface Sheet {
  readonly canvas: OffscreenCanvas;
  readonly context: OffscreenCanvasRenderingContext2D;
  /** Where the next picture goes: left to right, in rows as high as the highest on them. */
  x: number;
  y: number;
  row: number;
}

/** The picture of a character, on a sheet with others. */
export interface GlyphPicture {
  readonly sheet: Sheet;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** From the whole pixel the character is drawn at to the top left of its picture. */
  readonly left: number;
  readonly top: number;
}

/** What a character is drawn with: its color, or that of its outline and how wide that is, in pixels. */
export interface GlyphPaint {
  readonly color: string;
  readonly outline?: number;
}

/** Where the ink of a character is, once it leans. */
export function leaningInk(ink: Ink, leans: boolean): Ink {
  if (!leans) return ink;
  return {
    ...ink,
    left: ink.left + Math.max(ink.descent, 0) * LEANING,
    right: ink.right + Math.max(ink.ascent, 0) * LEANING,
  };
}

/** Whether a character leans by being drawn that way here, and not by its font. */
export const leansHere = (
  fonts: TextFonts,
  planned: readonly PlannedFont[],
  { font }: TextGlyph,
): boolean =>
  font.italic && font.family !== EMOJI_FONT.family && !fonts.hasItalic(planned, font.family);

/**
 * Pictures of the characters of one text at one size. Every character, or word of a script that joins
 * up, is drawn once and then put where it goes, whether it stands still or moves: so there is no way
 * for a text to look otherwise once it comes to rest. A picture has where between two pixels its
 * character starts, so that it is as sharp as if it was drawn in place. They only go all together,
 * so whoever has them gives each look that can change over time a set of its own.
 */
export class GlyphPictures {
  readonly #fonts: TextFonts;
  readonly #planned: readonly PlannedFont[];
  /** Pixels per world unit. */
  readonly #scale: number;
  readonly #pictures = new Map<string, GlyphPicture | undefined>();
  readonly #sheets: Sheet[] = [];

  constructor(fonts: TextFonts, planned: readonly PlannedFont[], scale: number) {
    this.#fonts = fonts;
    this.#planned = planned;
    this.#scale = scale;
  }

  /** The memory it takes. */
  get bytes(): number {
    return this.#sheets.reduce((sum, { canvas }) => sum + canvas.width * canvas.height * 4, 0);
  }

  letGo(): void {
    for (const { canvas } of this.#sheets.splice(0)) {
      canvas.width = 0;
      canvas.height = 0;
    }
    this.#pictures.clear();
  }

  /** The whole pixel that a character at `x` is drawn from, and which place after it. */
  static placeOf(x: number): { readonly pixel: number; readonly place: number } {
    const places = Math.round(x * PLACES);
    const pixel = Math.floor(places / PLACES);
    return { pixel, place: places - pixel * PLACES };
  }

  /** The picture of a character. Nothing for one without ink. */
  of(glyph: TextGlyph, paint: GlyphPaint, place: number): GlyphPicture | undefined {
    const { text, font } = glyph;
    const leans = leansHere(this.#fonts, this.#planned, glyph);
    const css = this.#fonts.cssOf(this.#planned, font, font.size * this.#scale);
    const { color, outline = 0 } = paint;
    const key = `${css}\n${leans}\n${place}\n${color}\n${outline}\n${text}`;
    if (this.#pictures.has(key)) return this.#pictures.get(key);
    const pixels = font.size * this.#scale;
    const ink = leaningInk(this.#fonts.inkOf(this.#planned, font, text), leans);
    const picture =
      ink.right + ink.left <= 0 || ink.ascent + ink.descent <= 0
        ? undefined
        : this.#draw(css, text, paint, leans, place / PLACES, {
            left: ink.left * pixels + outline,
            right: ink.right * pixels + outline,
            ascent: ink.ascent * pixels + outline,
            descent: ink.descent * pixels + outline,
          });
    this.#pictures.set(key, picture);
    return picture;
  }

  #draw(
    css: string,
    text: string,
    { color, outline = 0 }: GlyphPaint,
    leans: boolean,
    after: number,
    ink: Ink,
  ): GlyphPicture {
    // A pixel more on every side, for the soft edge.
    const left = Math.ceil(ink.left) + 1;
    const top = Math.ceil(ink.ascent) + 1;
    const width = Math.max(left + Math.ceil(ink.right + after) + 1, 1);
    const height = Math.max(top + Math.ceil(ink.descent) + 1, 1);
    const sheet = this.#roomFor(width, height);
    const { context, x, y } = sheet;
    sheet.x += width + GAP;
    sheet.row = Math.max(sheet.row, height + GAP);
    if (context.font !== css) context.font = css;
    const lean = leans ? LEANING : 0;
    context.setTransform(1, 0, -lean, 1, x + left + after, y + top);
    if (outline > 0) {
      context.lineJoin = "round";
      // Half of the line is under the character.
      context.lineWidth = outline * 2;
      context.strokeStyle = color;
      context.strokeText(text, 0, 0);
    } else {
      context.fillStyle = color;
      context.fillText(text, 0, 0);
    }
    return { sheet, x, y, width, height, left: -left, top: -top };
  }

  #roomFor(width: number, height: number): Sheet {
    const last = this.#sheets.at(-1);
    if (last) {
      if (last.x + width > last.canvas.width) {
        last.x = 0;
        last.y += last.row;
        last.row = 0;
      }
      if (last.x + width <= last.canvas.width && last.y + height <= last.canvas.height) return last;
    }
    const canvas = new OffscreenCanvas(
      Math.max(width, Math.min(SHEET_SIDE, width * 8)),
      Math.max(height, SHEET_SIDE),
    );
    const context = canvas.getContext("2d");
    if (!context) throw new Error("No 2D context");
    setUp(context);
    const sheet = { canvas, context, x: 0, y: 0, row: 0 };
    this.#sheets.push(sheet);
    return sheet;
  }
}
