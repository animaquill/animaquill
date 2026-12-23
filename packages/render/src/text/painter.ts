import type { RenderLayer, TextSource } from "@animaquill/core";
import {
  layoutText,
  textLookAt,
  type TextGlyph,
  type TextLayout,
  type TextLook,
} from "@animaquill/core/text";
import { secondsOf } from "@animaquill/core/curve";
import { clockOf, multiply, type Matrix, type Rect, type Size } from "@animaquill/core/view";
import { EMOJI_FONT } from "@animaquill/fonts";
import type { Context2D } from "../compose.ts";
import { GlyphPictures, leaningInk, type GlyphPaint } from "./glyphs.ts";
import type { TextFonts } from "./fonts.ts";
import { TextLayouts, type LaidText } from "./layouts.ts";

/** A text as it looks at a moment, on a canvas as large as its ink takes. */
interface Finished {
  readonly canvas: OffscreenCanvas;
  /** Pixels per world unit. */
  readonly scale: number;
  /** Where the top left of the box is on the canvas, which is a whole pixel. */
  readonly x: number;
  readonly y: number;
}

interface Kept<T> {
  readonly value: T;
  /** The frame it was last drawn in. */
  used: number;
}

/** What may be kept of characters and texts, in bytes: more only makes scrubbing back faster. */
export const KEPT_BYTES = 64 * 1024 * 1024;
/** The same for an export, which can be in 4K. */
export const KEPT_BYTES_EXPORT = 192 * 1024 * 1024;

/** While a text grows, it is drawn anew at every step this much larger, and only made smaller. */
const SCALE_STEP = 1.25;
/** Sides and pixels that a canvas of a text has at most. A larger text gets fewer pixels. */
const MOST_SIDE = 8192;
const MOST_PIXELS = 3840 * 2160 * 2;
/** Moments this close are the same, as in `view.ts`. */
const ALMOST = 1e-6;

const MOVING = [
  "transform.x",
  "transform.y",
  "transform.anchorX",
  "transform.anchorY",
  "transform.scale",
  "transform.rotation",
];

const isMoving = ({ channels }: Pick<RenderLayer, "channels">, paths = MOVING): boolean =>
  paths.some((path) => channels[path]?.kind === "curve");

/** A color without its transparency, and that. */
function opaqueOf(color: string): { readonly color: string; readonly alpha: number } {
  return color.length === 9
    ? { color: color.slice(0, 7), alpha: Number.parseInt(color.slice(7), 16) / 255 }
    : { color, alpha: 1 };
}

const unionOf = (a: Rect, b: Rect): Rect => {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
};

const grown = ({ x, y, width, height }: Rect, by: number): Rect => ({
  x: x - by,
  y: y - by,
  width: width + 2 * by,
  height: height + 2 * by,
});

/**
 * Draws texts, for the preview, exports and pictures for AI alike. A text is put together on a
 * transparent canvas of its own, back to front over all of its characters: the background, the
 * shadow, the outlines and the characters. So no outline covers a neighbour, a shadow is one shadow,
 * and no browser smooths letters with colors, as it does on a canvas without transparency. What
 * was put together is kept for as long as the text looks the same.
 */
export class TextPainter {
  readonly #fonts: TextFonts;
  readonly #layouts: TextLayouts;
  /** How many bytes to keep. */
  most = KEPT_BYTES;
  #frame = 0;
  /** How long texts took since the last frame was over, for measuring. */
  #spent = 0;
  readonly #glyphs = new Map<string, Kept<GlyphPictures>>();
  readonly #finished = new Map<string, Kept<Finished>>();
  readonly #spare: OffscreenCanvas[] = [];
  readonly #moments = new WeakMap<TextSource, readonly number[]>();

  constructor(fonts: TextFonts) {
    this.#fonts = fonts;
    this.#layouts = new TextLayouts(fonts);
  }

  /** What is kept, in bytes. */
  get bytes(): number {
    let sum = 0;
    for (const { value } of this.#glyphs.values()) sum += value.bytes;
    for (const { value } of this.#finished.values()) sum += bytesOf(value.canvas);
    return sum;
  }

  /** The layout of a layer, or nothing while no font for it is there. */
  layoutOf(layer: RenderLayer): LaidText | undefined {
    const startedAt = performance.now();
    const laid = this.#layouts.layoutOf(layer);
    this.#spent += performance.now() - startedAt;
    return laid;
  }

  /**
   * All that a text puts on the picture, around the top left of its box, in world units: its box, and
   * outlines, shadows and letters that go past it.
   */
  extentOf(layer: RenderLayer, laid: LaidText, seconds: number): Rect {
    const clock = clockOf(layer, seconds);
    const look = textLookAt(layer.channels, clock);
    const box = { x: 0, y: 0, width: laid.layout.width, height: laid.layout.height };
    return unionOf(box, this.#reachOf(laid, this.#layoutAt(laid, look), look));
  }

  /**
   * Draws a text at a moment, with its box where `toTarget` says. A text that stands still starts on
   * a whole pixel, which is what makes it sharp; one that moves never does, or it would jump there.
   */
  paint(
    target: Context2D,
    layer: RenderLayer,
    laid: LaidText,
    toTarget: Matrix,
    seconds: number,
    opacity: number,
    operation: GlobalCompositeOperation,
  ): void {
    const startedAt = performance.now();
    const [a, b, c, d, e, f] = toTarget;
    const size = Math.hypot(a, b);
    if (!(size > 0) || !Number.isFinite(size)) return;
    const clock = clockOf(layer, seconds);
    const look = textLookAt(layer.channels, clock);
    const grows = isMoving(layer, ["transform.scale"]);
    const wanted = grows
      ? SCALE_STEP ** Math.ceil(Math.log(size) / Math.log(SCALE_STEP) - ALMOST)
      : size;
    const made = this.#finish(laid, look, wanted, clock);
    if (made) {
      const { canvas, scale, x, y } = made;
      const isStill = b === 0 && c === 0 && a > 0 && d > 0 && scale === size && !isMoving(layer);
      const matrix: Matrix = isStill
        ? [1, 0, 0, 1, Math.round(e) - x, Math.round(f) - y]
        : multiply(toTarget, [1 / scale, 0, 0, 1 / scale, -x / scale, -y / scale]);
      target.setTransform(...matrix);
      target.globalCompositeOperation = operation;
      target.globalAlpha = Math.min(opacity, 1);
      target.imageSmoothingQuality = "medium";
      target.drawImage(canvas, 0, 0);
      target.imageSmoothingQuality = "low";
      target.globalAlpha = 1;
      target.globalCompositeOperation = "source-over";
    }
    this.#spent += performance.now() - startedAt;
  }

  /** The frame is over: what takes too much memory goes, oldest first. Gives how long texts took. */
  end(): number {
    const spent = this.#spent;
    this.#spent = 0;
    let left = this.bytes - this.most;
    const old = <T>(kept: ReadonlyMap<string, Kept<T>>) =>
      [...kept]
        .filter(([, { used }]) => used < this.#frame)
        .map(([key, { used }]) => ({ key, used }));
    if (left > 0) {
      const all = [
        ...old(this.#glyphs).map((one) => ({ ...one, isGlyphs: true })),
        ...old(this.#finished).map((one) => ({ ...one, isGlyphs: false })),
      ].toSorted((one, other) => one.used - other.used);
      for (const { key, isGlyphs } of all) {
        if (left <= 0) break;
        if (isGlyphs) {
          const pictures = this.#glyphs.get(key)?.value;
          left -= pictures?.bytes ?? 0;
          pictures?.letGo();
          this.#glyphs.delete(key);
        } else {
          const canvas = this.#finished.get(key)?.value.canvas;
          if (canvas) {
            left -= bytesOf(canvas);
            this.#give(canvas);
          }
          this.#finished.delete(key);
        }
      }
    }
    for (const canvas of this.#spare.splice(MOST_SPARE)) letGo(canvas);
    this.#frame += 1;
    return spent;
  }

  /** The layout at a moment: another weight or spacing moves characters and keeps the lines. */
  #layoutAt({ source, style, layout }: LaidText, look: TextLook): TextLayout {
    const { weight, spacing } = look;
    if (weight === style.weight && spacing === style.spacing) return layout;
    const measure = this.#fonts.measure(source.fonts);
    return layoutText(
      source,
      { ...style, weight: Math.round(weight), spacing },
      { measure, keep: layout },
    );
  }

  /** What the ink of a text, its outline, its shadow and its background take. */
  #reachOf({ source, layout: { padding } }: LaidText, layout: TextLayout, look: TextLook): Rect {
    let all: Rect | undefined;
    const take = (rect: Rect) => {
      all = all ? unionOf(all, rect) : rect;
    };
    const pictures = new GlyphPictures(this.#fonts, source.fonts, 1);
    for (const glyph of layout.glyphs) {
      if (glyph.space) continue;
      const { size } = glyph.font;
      const ink = leaningInk(
        this.#fonts.inkOf(source.fonts, glyph.font, glyph.text),
        pictures.leans(glyph),
      );
      const { baseline = 0 } = layout.lines[glyph.line] ?? {};
      take({
        x: glyph.x - ink.left * size,
        y: baseline - ink.ascent * size,
        width: Math.max((ink.left + ink.right) * size, 0),
        height: Math.max((ink.ascent + ink.descent) * size, 0),
      });
    }
    if (all && look.stroke) all = grown(all, look.stroke.width);
    if (all && look.shadow) {
      const { x, y, blur } = look.shadow;
      take(grown({ ...all, x: all.x + x, y: all.y + y }, blur * 2));
    }
    if (look.background)
      for (const rect of backgroundsOf(layout, padding, look.background)) take(rect);
    return all ?? { x: 0, y: 0, width: 0, height: 0 };
  }

  /** How many of the words were said by now. */
  #saidBy(source: TextSource, clock: number): readonly boolean[] {
    let moments = this.#moments.get(source);
    if (!moments) {
      moments = (source.words ?? []).map(({ time }) => secondsOf(time));
      this.#moments.set(source, moments);
    }
    return moments.map((at) => at <= clock + ALMOST);
  }

  #finish(laid: LaidText, look: TextLook, wanted: number, clock: number): Finished | undefined {
    const { source } = laid;
    const said = look.spokenColor === undefined ? [] : this.#saidBy(source, clock);
    const words = said.map((is) => (is ? "1" : "0")).join("");
    const key = `${laid.id} ${wanted} ${words} ${JSON.stringify(look)}`;
    const known = this.#finished.get(key);
    if (known) {
      known.used = this.#frame;
      return known.value;
    }
    const layout = this.#layoutAt(laid, look);
    const reach = this.#reachOf(laid, layout, look);
    if (reach.width <= 0 || reach.height <= 0) return undefined;
    const scale = Math.min(
      wanted,
      (MOST_SIDE - 4) / Math.max(reach.width, reach.height),
      Math.sqrt(MOST_PIXELS / (reach.width * reach.height)),
    );
    const left = Math.floor(reach.x * scale) - 2;
    const top = Math.floor(reach.y * scale) - 2;
    const width = Math.ceil((reach.x + reach.width) * scale) + 2 - left;
    const height = Math.ceil((reach.y + reach.height) * scale) + 2 - top;
    const { canvas, context } = this.#take(width, height);
    const made: Finished = { canvas, scale, x: -left, y: -top };
    this.#draw(context, laid, layout, look, said, made);
    this.#finished.set(key, { value: made, used: this.#frame });
    return made;
  }

  #draw(
    context: OffscreenCanvasRenderingContext2D,
    { source, layout: { padding } }: LaidText,
    layout: TextLayout,
    look: TextLook,
    said: readonly boolean[],
    { canvas, scale, x, y }: Finished,
  ): void {
    const { stroke, shadow, background } = look;
    if (background) {
      context.setTransform(scale, 0, 0, scale, x, y);
      context.fillStyle = background.color;
      context.beginPath();
      for (const rect of backgroundsOf(layout, padding, background)) {
        const most = Math.min(rect.width, rect.height) / 2;
        context.roundRect(
          rect.x,
          rect.y,
          rect.width,
          rect.height,
          Math.min(background.radius, most),
        );
      }
      // One path for all lines, so that no part gets twice the color where they meet.
      context.fill();
      context.setTransform(1, 0, 0, 1, 0, 0);
    }
    const picturesOf = this.#glyphsOf(source, scale);
    const put = (
      on: OffscreenCanvasRenderingContext2D,
      paintOf: (glyph: TextGlyph) => GlyphPaint | undefined,
    ) => {
      for (const glyph of layout.glyphs) {
        const paint = glyph.space ? undefined : paintOf(glyph);
        if (!paint) continue;
        const { pixel, place } = GlyphPictures.placeOf(x + glyph.x * scale);
        const picture = picturesOf(glyph.font.weight, paint).of(glyph, paint, place);
        if (!picture) continue;
        const { sheet, width, height, left, top } = picture;
        const baseline = Math.round(y + (layout.lines[glyph.line]?.baseline ?? 0) * scale);
        const [toX, toY] = [pixel + left, baseline + top];
        on.drawImage(sheet.canvas, picture.x, picture.y, width, height, toX, toY, width, height);
      }
    };
    const outline = stroke && { ...opaqueOf(stroke.color), width: stroke.width * scale };
    const letters = (on: OffscreenCanvasRenderingContext2D) => {
      if (outline) {
        // Outlines of neighbours lie over each other: all of them get transparent as one.
        const apart = outline.alpha < 1 ? this.#take(canvas.width, canvas.height) : undefined;
        put(apart?.context ?? on, ({ font }) =>
          // An emoji is a picture, which no pen goes around.
          font.family === EMOJI_FONT.family
            ? undefined
            : { color: outline.color, outline: outline.width },
        );
        if (apart) {
          on.globalAlpha = outline.alpha;
          on.drawImage(apart.canvas, 0, 0);
          on.globalAlpha = 1;
          this.#give(apart.canvas);
        }
      }
      put(on, (glyph) => ({ color: colorOf(glyph, look, said) }));
    };
    if (!shadow) {
      letters(context);
      return;
    }
    const apart = this.#take(canvas.width, canvas.height);
    letters(apart.context);
    context.shadowColor = shadow.color;
    context.shadowOffsetX = shadow.x * scale;
    context.shadowOffsetY = shadow.y * scale;
    context.shadowBlur = shadow.blur * scale;
    context.drawImage(apart.canvas, 0, 0);
    context.shadowColor = "transparent";
    this.#give(apart.canvas);
  }

  /**
   * The pictures of characters for one drawing. Each weight, color and width of an outline has a set
   * of its own: when one of them changes over time, the sets of the frames before are no longer used
   * and can go, while an outline that stays the same is not drawn anew.
   */
  #glyphsOf(
    source: TextSource,
    scale: number,
  ): (weight: number, paint: GlyphPaint) => GlyphPictures {
    const fonts = source.fonts
      .map(({ family, files }) => `${family}:${files.map(({ file }) => file).join(",")}`)
      .join(";");
    const all = `${this.#fonts.generation} ${scale} ${fonts}`;
    const sets = new Map<string, GlyphPictures>();
    return (weight, { color, outline = 0 }) => {
      const paint = `${weight} ${color} ${outline}`;
      const known = sets.get(paint);
      if (known) return known;
      const key = `${paint} ${all}`;
      let kept = this.#glyphs.get(key);
      if (!kept) {
        kept = { value: new GlyphPictures(this.#fonts, source.fonts, scale), used: this.#frame };
        this.#glyphs.set(key, kept);
      }
      kept.used = this.#frame;
      sets.set(paint, kept.value);
      return kept.value;
    };
  }

  /** An empty canvas of this size. */
  #take(
    width: number,
    height: number,
  ): { readonly canvas: OffscreenCanvas; readonly context: OffscreenCanvasRenderingContext2D } {
    const canvas = this.#spare.pop() ?? new OffscreenCanvas(width, height);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("No 2D context");
    // Another size empties it, and all that was set.
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    } else context.reset();
    return { canvas, context };
  }

  #give(canvas: OffscreenCanvas): void {
    this.#spare.push(canvas);
  }
}

const MOST_SPARE = 2;

const bytesOf = ({ width, height }: Size) => width * height * 4;

function letGo(canvas: OffscreenCanvas): void {
  canvas.width = 0;
  canvas.height = 0;
}

/** What color a character has now: of what was said, of what stands out, or of its text. */
function colorOf(glyph: TextGlyph, look: TextLook, said: readonly boolean[]): string {
  if (look.spokenColor !== undefined && glyph.spoken !== undefined && said[glyph.spoken]) {
    return look.spokenColor;
  }
  if (glyph.emphasis) return look.emphasisColor;
  return glyph.second ? look.secondColor : look.color;
}

/**
 * What the background covers: the box, or each line with as much around it. `room` is what the box
 * has around the lines; a padding that changes over time grows out of it, and the text stays.
 */
function backgroundsOf(
  { width, height, lines, glyphs }: TextLayout,
  room: number,
  { shape, padding }: NonNullable<TextLook["background"]>,
): readonly Rect[] {
  // A text without anything to read has no background: it would be a patch out of nowhere.
  if (glyphs.every(({ space }) => space)) return [];
  if (shape === "block") return [grown({ x: 0, y: 0, width, height }, padding - room)];
  return lines
    .filter((line) => line.width > 0)
    .map(({ x, y, width: long, height: high }) =>
      grown({ x, y, width: long, height: high }, padding),
    );
}
