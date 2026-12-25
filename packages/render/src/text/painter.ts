import type { RenderLayer, TextSource } from "@animaquill/core";
import {
  AT_REST,
  heldPop,
  isInMotion,
  layoutText,
  motionReach,
  popReach,
  popsAt,
  speakingAt,
  textLookAt,
  textPosesAt,
  withPops,
  type TextGlyph,
  type TextLayout,
  type TextLook,
  type TextPose,
  type TextPoses,
  type TextSpan,
} from "@animaquill/core/text";
import { secondsOf } from "@animaquill/core/curve";
import { clockOf, multiply, type Matrix, type Rect, type Size } from "@animaquill/core/view";
import { EMOJI_FONT } from "@animaquill/fonts";
import type { Context2D } from "../compose.ts";
import { GlyphPictures, leaningInk, leansHere, type GlyphPaint } from "./glyphs.ts";
import type { TextFonts } from "./fonts.ts";
import { TextLayouts, type LaidText } from "./layouts.ts";
import { asOne, posedAround, putMoved, putBlurred, type Place } from "./motions.ts";

/** A text as it looks at a moment, on a canvas as large as its ink takes. */
interface Finished {
  readonly canvas: OffscreenCanvas;
  /** Pixels per world unit. */
  readonly scale: number;
  /** Where the top left of the box is on the canvas, which is a whole pixel. */
  readonly x: number;
  readonly y: number;
}

/** Which of the words with moments have been said, and which one is being said, for their colors. */
interface Told {
  readonly said: readonly boolean[];
  readonly speaking?: number | undefined;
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
/** Up to this much larger than it is drawn, a character that springs still looks sharp. */
const SHARP_UP_TO = 1.02;
/** Less blur than this, in pixels, is none. */
const LEAST_BLUR = 0.05;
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

/** How many steps of `SCALE_STEP` a size is above 1. */
const steps = (size: number) => Math.log(size) / Math.log(SCALE_STEP) - ALMOST;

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
    const layout = this.#layoutAt(laid, look);
    const reach = this.#reachOf(laid, layout, look);
    return unionOf(box, grown(reach, this.#movesBy(laid, layout, look, seconds)));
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
    const { poses, whole } = this.#posesOf(layer, laid, look, seconds, clock);
    const larger = whole && whole.scale > SHARP_UP_TO ? size * whole.scale : size;
    const wanted = grows || larger !== size ? SCALE_STEP ** Math.ceil(steps(larger)) : size;
    const made =
      whole?.alpha === 0
        ? undefined
        : poses
          ? this.#compose(laid, look, wanted, clock, { poses, seconds })
          : this.#finish(laid, look, wanted, clock);
    if (made) {
      const { canvas, scale, x, y } = made;
      const isStill = b === 0 && c === 0 && a > 0 && d > 0 && !isMoving(layer);
      const drawn = size / scale;
      const atRest: Matrix = isStill
        ? [drawn, 0, 0, drawn, Math.round(e) - x * drawn, Math.round(f) - y * drawn]
        : multiply(toTarget, [1 / scale, 0, 0, 1 / scale, -x / scale, -y / scale]);
      const matrix = whole ? multiply(atRest, posedAround(whole, made)) : atRest;
      target.setTransform(...matrix);
      target.globalCompositeOperation = operation;
      target.globalAlpha = Math.min(opacity, 1) * (whole?.alpha ?? 1);
      target.imageSmoothingQuality = "medium";
      target.drawImage(canvas, 0, 0);
      target.imageSmoothingQuality = "low";
      target.globalAlpha = 1;
      target.globalCompositeOperation = "source-over";
      // While its characters move it never looks the same twice, so nothing of it is kept.
      if (poses) this.#give(canvas);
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

  /** How far past where they are at rest its characters may go, at any moment of a motion. */
  #movesBy({ source }: LaidText, layout: TextLayout, look: TextLook, seconds: number): number {
    const { motion } = source;
    const pop = popOf(source, look);
    return (
      (motion ? motionReach(motion, { layout }, seconds) : 0) +
      (pop > 0 ? popReach(layout, pop, look.stroke?.width ?? 0) : 0)
    );
  }

  /**
   * Where the characters of a text are while it comes or goes or a word of it pops. What moves as one
   * is `whole`, for what is drawn once for all of it, and see-through as one: a word that pops
   * meanwhile does so within that. Nothing is there while the text just stands.
   */
  #posesOf(
    layer: RenderLayer,
    laid: LaidText,
    look: TextLook,
    seconds: number,
    clock: number,
  ): { readonly poses?: TextPoses; readonly whole?: TextPose } {
    const { motion } = laid.source;
    const comes = motion !== undefined && isInMotion(motion, seconds);
    const pop = popOf(laid.source, look);
    const moments = pop > 0 ? this.#momentsOf(laid.source) : [];
    const left =
      laid.source.popped === 1 ? heldPop(laid.layout, moments, clock) : popsAt(moments, clock);
    if (!comes && !left) return {};
    const layout = this.#layoutAt(laid, look);
    const inks = () => {
      const { width = 0 } = look.stroke ?? {};
      return layout.lines.map((line) => {
        const glyphs = layout.glyphs.slice(line.from, line.to).filter(({ space }) => !space);
        const all = glyphs.map((glyph) => this.#inkOn(laid, layout, glyph));
        return {
          top: Math.min(...all.map(({ y }) => y)) - width,
          bottom: Math.max(...all.map(({ y, height }) => y + height)) + width,
        };
      });
    };
    const { align } = laid.style;
    const { pictureWidth } = laid.source;
    const moved = comes
      ? textPosesAt({ layout, align, seed: layer.id, pictureWidth, inks }, motion, seconds)
      : undefined;
    const whole = moved && asOne(moved, look.background?.shape);
    const under = whole ? undefined : moved;
    const poses = left ? withPops(layout, { left, pop }, under) : under;
    return { ...(poses && { poses }), ...(whole && { whole }) };
  }

  /** Where the ink of a character is in the box. */
  #inkOn({ source }: LaidText, layout: TextLayout, glyph: TextGlyph): Rect {
    const { size } = glyph.font;
    const ink = leaningInk(
      this.#fonts.inkOf(source.fonts, glyph.font, glyph.text),
      leansHere(this.#fonts, source.fonts, glyph),
    );
    const { baseline = 0 } = layout.lines[glyph.line] ?? {};
    return {
      x: glyph.x - ink.left * size,
      y: baseline - ink.ascent * size,
      width: Math.max((ink.left + ink.right) * size, 0),
      height: Math.max((ink.ascent + ink.descent) * size, 0),
    };
  }

  /** What the ink of a text, its outline, its shadow and its background take. */
  #reachOf(laid: LaidText, layout: TextLayout, look: TextLook): Rect {
    const { padding } = laid.layout;
    let all: Rect | undefined;
    const take = (rect: Rect) => {
      all = all ? unionOf(all, rect) : rect;
    };
    for (const glyph of layout.glyphs) {
      if (!glyph.space) take(this.#inkOn(laid, layout, glyph));
    }
    if (all && look.stroke) all = grown(all, look.stroke.width);
    if (all && look.shadow) {
      const { x, y, blur } = look.shadow;
      take(grown({ ...all, x: all.x + x, y: all.y + y }, blur * 2));
    }
    if (look.background)
      for (const { rect } of backgroundsOf(layout, padding, look.background)) take(rect);
    return all ?? { x: 0, y: 0, width: 0, height: 0 };
  }

  /** When the words of a text are said, in seconds on its clock. */
  #momentsOf(source: TextSource): readonly number[] {
    let moments = this.#moments.get(source);
    if (!moments) {
      moments = (source.words ?? []).map(({ time }) => secondsOf(time));
      this.#moments.set(source, moments);
    }
    return moments;
  }

  /** As far as the colors of a text go by it: what they do not is not looked at, nor a new picture. */
  #toldBy(source: TextSource, look: TextLook, clock: number): Told {
    const moments = this.#momentsOf(source);
    return {
      said: look.spokenColor === undefined ? [] : moments.map((at) => at <= clock + ALMOST),
      speaking: look.speakingColor === undefined ? undefined : speakingAt(moments, clock),
    };
  }

  #finish(laid: LaidText, look: TextLook, wanted: number, clock: number): Finished | undefined {
    const { source } = laid;
    const { said, speaking } = this.#toldBy(source, look, clock);
    const words = said.map((is) => (is ? "1" : "0")).join("");
    const now = speaking === undefined ? "" : `@${speaking}`;
    const key = `${laid.id} ${wanted} ${words}${now} ${JSON.stringify(look)}`;
    const known = this.#finished.get(key);
    if (known) {
      known.used = this.#frame;
      return known.value;
    }
    const made = this.#compose(laid, look, wanted, clock);
    if (made) this.#finished.set(key, { value: made, used: this.#frame });
    return made;
  }

  /** Puts a text together, at rest or with its characters where they are at a moment. */
  #compose(
    laid: LaidText,
    look: TextLook,
    wanted: number,
    clock: number,
    moving?: { readonly poses: TextPoses; readonly seconds: number },
  ): Finished | undefined {
    const { source } = laid;
    const told = this.#toldBy(source, look, clock);
    const layout = this.#layoutAt(laid, look);
    let reach = this.#reachOf(laid, layout, look);
    if (reach.width <= 0 || reach.height <= 0) return undefined;
    if (moving) reach = grown(reach, this.#movesBy(laid, layout, look, moving.seconds));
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
    this.#draw(context, laid, layout, look, told, made, moving?.poses);
    return made;
  }

  #draw(
    context: OffscreenCanvasRenderingContext2D,
    { source, layout: { padding } }: LaidText,
    layout: TextLayout,
    look: TextLook,
    told: Told,
    made: Finished,
    poses?: TextPoses,
  ): void {
    const { canvas, scale, x, y } = made;
    const { stroke, shadow, background } = look;
    if (background) this.#putBackground(context, layout, padding, background, made, poses);
    const picturesOf = this.#glyphsOf(source, scale);
    const baselineOf = ({ line }: TextGlyph) =>
      Math.round(y + (layout.lines[line]?.baseline ?? 0) * scale);
    /** What is drawn of a character that is not where it is at rest, and where that is there. */
    const movedOf = (glyph: TextGlyph, paint: GlyphPaint, pose: TextPose): Place | undefined => {
      // One that is larger for a while has a picture of its own, that is only made smaller.
      const times = pose.scale > SHARP_UP_TO ? SCALE_STEP ** Math.ceil(steps(pose.scale)) : 1;
      const at = x + glyph.x * scale;
      const { pixel, place } = times === 1 ? GlyphPictures.placeOf(at) : { pixel: at, place: 0 };
      const { outline = 0 } = paint;
      const larger = times === 1 ? paint : { ...paint, outline: outline * times };
      const set = times === 1 ? picturesOf : this.#glyphsOf(source, scale * times);
      const picture = set(glyph.font.weight, larger).of(glyph, larger, place);
      return (
        picture && {
          picture,
          x: pixel + picture.left / times,
          y: baselineOf(glyph) + picture.top / times,
          width: picture.width / times,
          height: picture.height / times,
        }
      );
    };
    const all = [...layout.glyphs.entries()];
    const front = poses?.front;
    const inOrder = front
      ? [
          ...all.filter(([index]) => !front.has(index)),
          ...all.filter(([index]) => front.has(index)),
        ]
      : all;
    const put = (
      on: OffscreenCanvasRenderingContext2D,
      paintOf: (glyph: TextGlyph) => GlyphPaint | undefined,
      step?: "cut-out" | "fill-in",
    ) => {
      const blurred = new Map<TextPose, Place[]>();
      for (const [index, glyph] of inOrder) {
        const paint = glyph.space ? undefined : paintOf(glyph);
        if (!paint) continue;
        const pose = poses?.glyphs[index] ?? AT_REST;
        if (step === "cut-out" && pose.alpha >= 1) continue;
        if (pose !== AT_REST) {
          const moved = pose.alpha > 0 && pose.scale > 0 ? movedOf(glyph, paint, pose) : undefined;
          if (!moved) continue;
          if (pose.blur * scale <= LEAST_BLUR) putMoved(on, moved, pose, made, step);
          else if (blurred.has(pose)) blurred.get(pose)?.push(moved);
          else blurred.set(pose, [moved]);
          continue;
        }
        const { pixel, place } = GlyphPictures.placeOf(x + glyph.x * scale);
        const picture = picturesOf(glyph.font.weight, paint).of(glyph, paint, place);
        if (!picture) continue;
        const { sheet, width, height, left, top } = picture;
        const [toX, toY] = [pixel + left, baselineOf(glyph) + top];
        on.drawImage(sheet.canvas, picture.x, picture.y, width, height, toX, toY, width, height);
      }
      if (blurred.size === 0) return;
      const apart = this.#take(canvas.width, canvas.height);
      for (const [pose, places] of blurred) {
        putBlurred(on, apart.context, places, pose, made, step);
      }
      this.#give(apart.canvas);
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
      const fill = (glyph: TextGlyph) => ({ color: colorOf(glyph, look, told) });
      if (outline && poses) {
        // A character that is see-through does not show its own outline through itself: it takes the
        // place of that part. Once it is not see-through any more, this comes to drawing over it.
        put(on, fill, "cut-out");
        put(on, fill, "fill-in");
      } else put(on, fill);
      if (poses?.cursor) {
        const { cursor } = poses;
        on.setTransform(scale, 0, 0, scale, x, y);
        on.fillStyle = colorOf(cursor.glyph, look, told);
        on.fillRect(cursor.x, cursor.y, cursor.width, cursor.height);
        on.setTransform(1, 0, 0, 1, 0, 0);
      }
    };
    // Characters that take the place of their outline would take that of the background as well.
    const overBackground = background !== undefined && outline !== undefined && poses !== undefined;
    if (!shadow && !overBackground) {
      letters(context);
      return;
    }
    const apart = this.#take(canvas.width, canvas.height);
    letters(apart.context);
    if (shadow) {
      context.shadowColor = shadow.color;
      context.shadowOffsetX = shadow.x * scale;
      context.shadowOffsetY = shadow.y * scale;
      context.shadowBlur = shadow.blur * scale;
    }
    context.drawImage(apart.canvas, 0, 0);
    context.shadowColor = "transparent";
    this.#give(apart.canvas);
  }

  #putBackground(
    context: OffscreenCanvasRenderingContext2D,
    layout: TextLayout,
    room: number,
    background: NonNullable<TextLook["background"]>,
    made: Finished,
    poses: TextPoses | undefined,
  ): void {
    const { scale, x, y, canvas } = made;
    const rects = backgroundsOf(layout, room, background, poses?.spans);
    const poseOf = (line: number | undefined) =>
      (line === undefined ? poses?.block : poses?.lines[line]) ?? AT_REST;
    const add = (on: OffscreenCanvasRenderingContext2D, { rect }: (typeof rects)[number]) => {
      const most = Math.min(rect.width, rect.height) / 2;
      const radius = Math.min(background.radius, most);
      on.roundRect(rect.x, rect.y, rect.width, rect.height, radius);
    };
    if (rects.every(({ line }) => poseOf(line) === AT_REST)) {
      context.setTransform(scale, 0, 0, scale, x, y);
      context.fillStyle = background.color;
      context.beginPath();
      for (const each of rects) add(context, each);
      // One path for all lines, so that no part gets twice the color where they meet.
      context.fill();
      context.setTransform(1, 0, 0, 1, 0, 0);
      return;
    }
    // Lines that come one after another meet as well. Where they do, it is as clear as the clearer of
    // them, never darker: each takes the place of what is there and is less clear. All of it is
    // see-through as one, so that the color does not jump when the last one is there.
    const { color, alpha } = opaqueOf(background.color);
    const apart = this.#take(canvas.width, canvas.height);
    const { context: on } = apart;
    on.fillStyle = color;
    const posed = rects.map((each) => ({ ...each, pose: poseOf(each.line) }));
    for (const { pose, ...each } of posed.toSorted((a, b) => a.pose.alpha - b.pose.alpha)) {
      if (pose.alpha <= 0) continue;
      on.setTransform(...multiply(posedAround(pose, made), [scale, 0, 0, scale, x, y]));
      on.beginPath();
      add(on, each);
      on.globalAlpha = 1;
      on.globalCompositeOperation = "destination-out";
      on.fill();
      on.globalAlpha = Math.min(pose.alpha, 1);
      on.globalCompositeOperation = "lighter";
      on.fill();
    }
    context.globalAlpha = alpha;
    context.drawImage(apart.canvas, 0, 0);
    context.globalAlpha = 1;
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

/** As many as one text takes at once: itself, its letters, its outlines and what is blurred. */
const MOST_SPARE = 4;

const bytesOf = ({ width, height }: Size) => width * height * 4;

function letGo(canvas: OffscreenCanvas): void {
  canvas.width = 0;
  canvas.height = 0;
}

/** How much larger the words of a text get at their moments. */
const popOf = ({ words, popped }: TextSource, { speakingPop = 0 }: TextLook): number =>
  words && popped !== 0 ? speakingPop : 0;

/**
 * What color a character has now: of what is being said, of what was said, of what stands out, or of
 * its text.
 */
function colorOf(glyph: TextGlyph, look: TextLook, { said, speaking }: Told): string {
  const { spoken } = glyph;
  if (spoken !== undefined) {
    if (look.speakingColor !== undefined && spoken === speaking) return look.speakingColor;
    if (look.spokenColor !== undefined && said[spoken]) return look.spokenColor;
  }
  if (glyph.emphasis) return look.emphasisColor;
  return glyph.second ? look.secondColor : look.color;
}

/**
 * What the background covers: the box, or each line with as much around it. `room` is what the box
 * has around the lines; a padding that changes over time grows out of it, and the text stays.
 * `spans` is where the lines go while their characters are apart: it goes around those as well.
 */
function backgroundsOf(
  { width, height, lines, glyphs }: TextLayout,
  room: number,
  { shape, padding }: NonNullable<TextLook["background"]>,
  spans?: readonly TextSpan[],
): readonly { readonly rect: Rect; readonly line?: number }[] {
  // A text without anything to read has no background: it would be a patch out of nowhere.
  if (glyphs.every(({ space }) => space)) return [];
  const around = lines.flatMap(({ x, y, width: long, height: high }, line) =>
    long > 0
      ? [{ rect: grown({ x, y, width: long, height: high, ...spans?.[line] }, padding), line }]
      : [],
  );
  if (shape === "line") return around;
  const box = grown({ x: 0, y: 0, width, height }, padding - room);
  return [{ rect: spans ? around.map(({ rect }) => rect).reduce(unionOf, box) : box }];
}
