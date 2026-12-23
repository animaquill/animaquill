import type { PlannedFont } from "@animaquill/core";
import type { Measure, TextFont } from "@animaquill/core/text";
import { DEFAULT_FONT, EMOJI_FONT, facesOf } from "@animaquill/fonts";
import { BLANK_FONT } from "@animaquill/fonts/characters";

/**
 * The fonts that texts are laid out and drawn with, in the compositor and on the page of the editor
 * alike: the same files under the same names, so that both come to the same widths. A font goes by
 * its content and never by its real name, which a browser would look for among the fonts of the
 * computer, and a list of them ends with one that has nothing to show for every character: no
 * computer adds a character of its own.
 */

/** What takes faces: the fonts of a page or of a worker. */
interface FaceSet {
  add(face: FontFace): unknown;
}

const BLANK = "aq-blank";
/** Which file is not there is asked again only after this long, where nobody waits for it. */
const AGAIN_AFTER_MS = 5000;

const nameOfFile = (file: string) => file.replace(/^sha256-/, "").replaceAll(/[^\w]/g, "_");

/** What a family is called here: by all of its files, as another one can share some of them. */
const faceName = ({ files }: PlannedFont) =>
  `aq-${files.map(({ file }) => nameOfFile(file).slice(0, 16)).join("-")}`;

const bytesOf = (base64: string): ArrayBuffer =>
  Uint8Array.from(atob(base64), (char) => char.charCodeAt(0)).buffer;

const isOf = (family: string) => (font: PlannedFont) => font.family === family;

/** The size at which characters are measured, whatever size they show at: a multiple of it. */
const MEASURED_AT = 200;
/** Widths kept, which are forgotten all at once: the next layout measures again. */
const MOST_WIDTHS = 50_000;
/**
 * Any space between characters keeps a browser from drawing two of them as one, as fonts want for
 * "fi": every character here is one of its own. This much of a pixel shows nowhere.
 */
const APART = "0.001px";

/** Has a context draw and measure text the way all of it here is: the same at every size. */
export function setUp(context: OffscreenCanvasRenderingContext2D): void {
  context.fontKerning = "normal";
  context.textRendering = "geometricPrecision";
  context.letterSpacing = APART;
}

/** Where the ink of some text is around the point it is drawn at, as shares of the size. */
export interface Ink {
  readonly left: number;
  readonly right: number;
  readonly ascent: number;
  readonly descent: number;
}

export class TextFonts {
  readonly #faces: FaceSet;
  readonly #ready = new Set<string>();
  readonly #coming = new Map<string, Promise<boolean>>();
  readonly #failedAt = new Map<string, number>();
  #blank: Promise<unknown> | undefined;
  #generation = 0;
  #lists = new WeakMap<readonly PlannedFont[], Map<string, string>>();
  #context: OffscreenCanvasRenderingContext2D | undefined;
  readonly #widths = new Map<string, number>();
  readonly #inks = new Map<string, Ink>();

  constructor(faces: FaceSet) {
    this.#faces = faces;
  }

  /** Goes up whenever a font comes: what was laid out before may be wider now. */
  get generation(): number {
    return this.#generation;
  }

  /** Whether a font can be drawn. One that nobody has is as ready as it gets. */
  isReady(font: PlannedFont): boolean {
    return font.files.length === 0 || this.#ready.has(faceName(font));
  }

  /** Whether there is any font to show a text in: its own, or the default one. */
  canShow(fonts: readonly PlannedFont[]): boolean {
    return fonts.some((font) => font.files.length > 0 && this.isReady(font));
  }

  /** Whether it is worth asking for the files of a font once more, see `AGAIN_AFTER_MS`. */
  mayAsk(font: PlannedFont, now: number): boolean {
    const failed = this.#failedAt.get(faceName(font));
    return failed === undefined || now - failed > AGAIN_AFTER_MS;
  }

  /**
   * Gets a font ready from its files, and resolves to whether it is. All its files have to be
   * there: one weight in place of another would be another picture.
   */
  load(font: PlannedFont, fileOf: (id: string) => Promise<Blob | undefined>): Promise<boolean> {
    if (this.isReady(font)) return Promise.resolve(true);
    const name = faceName(font);
    const known = this.#coming.get(name);
    if (known) return known;
    const coming = this.#load(font, name, fileOf)
      .catch(() => false)
      .then((isHere) => {
        this.#coming.delete(name);
        if (isHere) {
          this.#failedAt.delete(name);
          this.#ready.add(name);
          this.#generation += 1;
          this.#lists = new WeakMap();
        } else this.#failedAt.set(name, performance.now());
        return isHere;
      });
    this.#coming.set(name, coming);
    return coming;
  }

  async #load(
    font: PlannedFont,
    name: string,
    fileOf: (id: string) => Promise<Blob | undefined>,
  ): Promise<boolean> {
    this.#blank ??= this.#add(BLANK, bytesOf(BLANK_FONT), "1 1000", "normal");
    await this.#blank;
    const files = await Promise.all(font.files.map(({ file }) => fileOf(file)));
    if (files.includes(undefined)) return false;
    const bytes = new Map(font.files.map((file, index) => [file, files[index] as Blob]));
    await Promise.all(
      facesOf(font.files).map(async ({ font: file, weight, style }) =>
        this.#add(name, await (bytes.get(file) as Blob).arrayBuffer(), weight.join(" "), style),
      ),
    );
    return true;
  }

  async #add(name: string, bytes: ArrayBuffer, weight: string, style: string): Promise<void> {
    const face = new FontFace(name, bytes, { weight, style });
    await face.load();
    this.#faces.add(face);
  }

  /** The list of families that text of a family is drawn with: first its own, blank at the end. */
  #listOf(fonts: readonly PlannedFont[], family: string): string {
    let lists = this.#lists.get(fonts);
    if (!lists) this.#lists.set(fonts, (lists = new Map()));
    const known = lists.get(family);
    if (known !== undefined) return known;
    const wanted = [family, DEFAULT_FONT.family, EMOJI_FONT.family].flatMap(
      (name) => fonts.find(isOf(name)) ?? [],
    );
    const names = wanted
      .filter((font) => font.files.length > 0 && this.isReady(font))
      .map(faceName);
    const list = [...new Set(names), BLANK].map((name) => `"${name}"`).join(", ");
    lists.set(family, list);
    return list;
  }

  /** Whether text of a family that is to lean has a font drawn that way. Others are leant here. */
  hasItalic(fonts: readonly PlannedFont[], family: string): boolean {
    const font = fonts.find(isOf(family));
    return font !== undefined && this.isReady(font) && font.files.some(isItalic);
  }

  /** A font as a canvas has it, at this many pixels. */
  cssOf(fonts: readonly PlannedFont[], font: TextFont, pixels: number): string {
    const leans = font.italic && this.hasItalic(fonts, font.family) ? "italic " : "";
    return `${leans}${Math.round(font.weight)} ${pixels}px ${this.#listOf(fonts, font.family)}`;
  }

  #measuring(css: string): OffscreenCanvasRenderingContext2D {
    if (!this.#context) {
      const context = new OffscreenCanvas(1, 1).getContext("2d");
      if (!context) throw new Error("No 2D context");
      setUp(context);
      this.#context = context;
    }
    if (this.#context.font !== css) this.#context.font = css;
    return this.#context;
  }

  /** How wide text is in these fonts, for `layoutText`. */
  measure(fonts: readonly PlannedFont[]): Measure {
    return (text, font) => {
      const css = this.cssOf(fonts, font, MEASURED_AT);
      const key = `${css}\n${text}`;
      let share = this.#widths.get(key);
      if (share === undefined) {
        share = this.#measuring(css).measureText(text).width / MEASURED_AT;
        if (this.#widths.size >= MOST_WIDTHS) this.#widths.clear();
        this.#widths.set(key, share);
      }
      return share * font.size;
    };
  }

  /** Where a character has its ink, for how much room to draw it in. */
  inkOf(fonts: readonly PlannedFont[], font: TextFont, text: string): Ink {
    const css = this.cssOf(fonts, font, MEASURED_AT);
    const key = `${css}\n${text}`;
    let ink = this.#inks.get(key);
    if (!ink) {
      const seen = this.#measuring(css).measureText(text);
      ink = {
        left: seen.actualBoundingBoxLeft / MEASURED_AT,
        right: seen.actualBoundingBoxRight / MEASURED_AT,
        ascent: seen.actualBoundingBoxAscent / MEASURED_AT,
        descent: seen.actualBoundingBoxDescent / MEASURED_AT,
      };
      if (this.#inks.size >= MOST_WIDTHS) this.#inks.clear();
      this.#inks.set(key, ink);
    }
    return ink;
  }
}

const isItalic = ({ style }: PlannedFont["files"][number]) => style === "italic";
