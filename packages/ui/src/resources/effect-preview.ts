import { builtInEffect } from "@animaquill/schema";
import type { Cube } from "@animaquill/core/cube";
import { effectCodeOf, type EffectBox, type EffectFrame } from "@animaquill/render/effects";
import { GettingReady } from "@animaquill/render/transitions";
import { PREVIEW_HEIGHT, PREVIEW_WIDTH, previewShaders, type Drawn } from "./transition-preview.ts";

/**
 * The small pictures of effects in their tab: the picture of the clip that people are at, or a
 * sample, with the effect on it, drawn by the same code the compositor runs. Still, each one shows
 * what it does at some strength; under the pointer the strength goes back and forth. The editor's
 * own code is trusted, so it runs right here, one canvas for each kind of effect.
 */

/** The background where an effect leaves nothing, as transparent shows on the timeline. */
const NOTHING = "#1b1d22";
/** What shows around a clip that is smaller, light enough for a shadow. */
const SURFACE = "#8b95a5";

/** How long one way back and forth takes, in milliseconds. */
export const SWING_MS = 2400;

type Values = Readonly<Record<string, unknown>>;

/** Pixels per unit of the world on a small picture: more than there would be, so that it shows. */
const PIXEL_RATIO = 0.25;

/** Colors that go both ways, from −1 to 1 of a swing. */
const BOTH_WAYS: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  brightness: { brightness: 0.6 },
  contrast: { contrast: 0.8 },
  saturation: { saturation: 1 },
  temperature: { temperature: 1 },
};

/** Teal in the dark and orange in the light, which is what people know such a table for. */
function sampleTable(): Cube {
  const size = 9;
  const table = new Float32Array(size ** 3 * 4);
  let at = 0;
  for (let b = 0; b < size; b += 1) {
    for (let g = 0; g < size; g += 1) {
      for (let r = 0; r < size; r += 1) {
        const [red, green, blue] = [r, g, b].map((value) => value / (size - 1)) as [
          number,
          number,
          number,
        ];
        const light = 0.3 * red + 0.6 * green + 0.1 * blue;
        const push = (light - 0.45) * 0.5;
        table[at++] = Math.min(Math.max(red + push, 0), 1);
        table[at++] = Math.min(Math.max(green + push * 0.15, 0), 1);
        table[at++] = Math.min(Math.max(blue - push, 0), 1);
        table[at++] = 1;
      }
    }
  }
  return { kind: "3d", size, low: [0, 0, 0], high: [1, 1, 1], table };
}

/** The others at their strongest: from nothing to this and back. */
const STRONGEST: Readonly<Record<string, Values>> = {
  hue: { hue: 150 },
  tones: { highlights: -0.4, shadows: 0.9 },
  lut: { file: sampleTable(), strength: 1 },
  blur: { radius: 24 },
  "motion-blur": { distance: 90, angle: 0 },
  sharpen: { amount: 3, radius: 5 },
  crop: { left: 0.2, top: 0.15, right: 0.2, bottom: 0.15 },
  round: { radius: 90 },
  outline: { width: 14, color: "#ffffff" },
  shadow: { opacity: 0.9, distance: 24, angle: 60, blur: 30, color: "#000000" },
  reflection: { opacity: 0.6, length: 0.7, gap: 4 },
  glow: { amount: 1.6, threshold: 0.5, radius: 50 },
  vignette: { amount: 0.9, size: 0.4, softness: 0.6, color: "#000000" },
  grain: { amount: 0.7, size: 6 },
  aberration: { amount: 14, way: "side", angle: 0 },
  pixelate: { size: 32 },
  mosaic: { size: 34, centerX: 0.5, centerY: 0.5, width: 0.5, height: 0.6 },
  "chroma-key": { color: "#00b140", tolerance: 0.4, softness: 0.2, spill: 0.6 },
};

/** Which parameters say how strong an effect is, where not all of its numbers do. */
const GOES_BY: Readonly<Record<string, readonly string[]>> = {
  lut: ["strength"],
  "motion-blur": ["distance"],
  sharpen: ["amount"],
  shadow: ["opacity", "distance"],
  reflection: ["opacity"],
  glow: ["amount"],
  vignette: ["amount"],
  grain: ["amount"],
  mosaic: ["size"],
  "chroma-key": ["tolerance"],
};

/**
 * Where the clip is on the small picture, for effects that paint around it: in the middle, with a
 * dark surface around it, which is what they need to be seen on.
 */
const SMALLER: Readonly<Record<string, EffectBox>> = {
  round: { x: 16, y: 9, width: 128, height: 72 },
  outline: { x: 24, y: 13, width: 112, height: 63 },
  shadow: { x: 24, y: 11, width: 112, height: 63 },
  reflection: { x: 36, y: 6, width: 88, height: 50 },
};
const WHOLE: EffectBox = { x: 0, y: 0, width: PREVIEW_WIDTH, height: PREVIEW_HEIGHT };

/** Those that change nothing on a picture of one color: they show on the sample then. */
const NEEDS_DETAIL: ReadonlySet<string> = new Set([
  "blur",
  "motion-blur",
  "sharpen",
  "aberration",
  "pixelate",
  "mosaic",
]);

/** How far apart the lightest and darkest of a channel are, out of 255, in a picture of one color. */
const FLAT = 6;

const flat = new WeakMap<OffscreenCanvas, boolean>();

/** Whether a picture is of one color, as far as a coarse look at it can tell. */
function isFlat(picture: OffscreenCanvas): boolean {
  const known = flat.get(picture);
  if (known !== undefined) return known;
  const small = new OffscreenCanvas(PREVIEW_WIDTH / 4, PREVIEW_HEIGHT / 4);
  const context = small.getContext("2d");
  context?.drawImage(picture, 0, 0, small.width, small.height);
  const data = context?.getImageData(0, 0, small.width, small.height).data ?? [];
  const low = [255, 255, 255, 255];
  const high = [0, 0, 0, 0];
  data.forEach((value, index) => {
    const channel = index % 4;
    low[channel] = Math.min(low[channel] as number, value);
    high[channel] = Math.max(high[channel] as number, value);
  });
  const result = high.every((value, channel) => value - (low[channel] as number) <= FLAT);
  flat.set(picture, result);
  return result;
}

/** Where the still picture of an effect is, as a point of the swing. */
export const stillSwing = (type: string): number => (Object.hasOwn(BOTH_WAYS, type) ? 0.75 : 0.5);

/** Where a swing is at a moment: up, back, down and back again, from 0 to 1 and round. */
export const swingAt = (elapsedMs: number): number => (((elapsedMs / SWING_MS) % 1) + 1) % 1;

/** What the parameters of an effect are at a point of its swing. */
export function valuesAt(type: string, swing: number): Values {
  const wave = Math.sin(swing * Math.PI * 2);
  const both = Object.hasOwn(BOTH_WAYS, type) ? BOTH_WAYS[type] : undefined;
  if (both) {
    return Object.fromEntries(Object.entries(both).map(([name, most]) => [name, most * wave]));
  }
  const share = (1 - Math.cos(swing * Math.PI * 2)) / 2;
  if (type === "flip") return { horizontal: share > 0.5 };
  const strongest = STRONGEST[type] ?? {};
  const by = GOES_BY[type];
  return Object.fromEntries(
    Object.entries(strongest).map(([name, most]) => [
      name,
      typeof most === "number" && (by?.includes(name) ?? true) ? most * share : most,
    ]),
  );
}

interface Runner {
  readonly canvas: OffscreenCanvas;
  draw: ((frame: EffectFrame) => void) | undefined;
}

/** The sample: a sky, a sun, ground and a figure, which shows colors, edges and detail. */
function sample(): OffscreenCanvas {
  const canvas = new OffscreenCanvas(PREVIEW_WIDTH, PREVIEW_HEIGHT);
  const context = canvas.getContext("2d");
  if (!context) return canvas;
  const sky = context.createLinearGradient(0, 0, 0, PREVIEW_HEIGHT);
  sky.addColorStop(0, "#3b6fd1");
  sky.addColorStop(1, "#f2b46b");
  context.fillStyle = sky;
  context.fillRect(0, 0, PREVIEW_WIDTH, PREVIEW_HEIGHT);
  context.fillStyle = "#ffe08a";
  context.beginPath();
  context.arc(PREVIEW_WIDTH * 0.72, PREVIEW_HEIGHT * 0.38, PREVIEW_HEIGHT * 0.16, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = "#2f7d4a";
  context.fillRect(0, PREVIEW_HEIGHT * 0.7, PREVIEW_WIDTH, PREVIEW_HEIGHT * 0.3);
  context.fillStyle = "#c2412d";
  context.fillRect(
    PREVIEW_WIDTH * 0.22,
    PREVIEW_HEIGHT * 0.42,
    PREVIEW_WIDTH * 0.12,
    PREVIEW_HEIGHT * 0.3,
  );
  context.fillStyle = "#ffffff";
  context.fillRect(
    PREVIEW_WIDTH * 0.25,
    PREVIEW_HEIGHT * 0.48,
    PREVIEW_WIDTH * 0.06,
    PREVIEW_HEIGHT * 0.08,
  );
  return canvas;
}

/** Somebody in front of a green screen, for the effect that takes one away. */
function greenScreen(): OffscreenCanvas {
  const canvas = new OffscreenCanvas(PREVIEW_WIDTH, PREVIEW_HEIGHT);
  const context = canvas.getContext("2d");
  if (!context) return canvas;
  const screen = context.createLinearGradient(0, 0, PREVIEW_WIDTH, PREVIEW_HEIGHT);
  screen.addColorStop(0, "#12c451");
  screen.addColorStop(1, "#009a38");
  context.fillStyle = screen;
  context.fillRect(0, 0, PREVIEW_WIDTH, PREVIEW_HEIGHT);
  const middle = PREVIEW_WIDTH / 2;
  context.fillStyle = "#d9573b";
  context.beginPath();
  context.ellipse(middle, PREVIEW_HEIGHT * 1.02, 34, 38, 0, Math.PI, 0);
  context.fill();
  context.fillStyle = "#f0c3a0";
  context.beginPath();
  context.arc(middle, PREVIEW_HEIGHT * 0.38, 17, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = "#3a2a24";
  context.beginPath();
  context.arc(middle, PREVIEW_HEIGHT * 0.34, 18, Math.PI, 0);
  context.fill();
  return canvas;
}

class EffectPreviews {
  #sample: OffscreenCanvas | undefined;
  #green: OffscreenCanvas | undefined;
  /** The clip smaller, with room around it, see `SMALLER`. */
  #inset: OffscreenCanvas | undefined;
  readonly #runners = new Map<string, Runner | null>();

  /** Whether this browser can draw them at all. Without, the tab shows names only. */
  get works(): boolean {
    return typeof OffscreenCanvas === "function";
  }

  /**
   * Draws an effect at a point of its swing onto a canvas of the page, on a picture as large as
   * these are, or on the sample. Says whether it could: one that this editor does not have, or
   * cannot run here, draws nothing, and one whose shaders are being compiled does "later".
   */
  draw(target: HTMLCanvasElement, type: string, swing: number, picture?: OffscreenCanvas): Drawn {
    const context = target.getContext("2d");
    if (!context || !this.works || !builtInEffect(type)) return false;
    const runner = this.#runnerOf(type);
    if (!runner) return false;
    const box = SMALLER[type] ?? WHOLE;
    const input = this.#inputOf(type, box, picture);
    try {
      runner.draw?.({
        input,
        values: valuesAt(type, swing),
        time: 0,
        width: PREVIEW_WIDTH,
        height: PREVIEW_HEIGHT,
        pixelRatio: PIXEL_RATIO,
        box,
        grown: false,
        canvas: runner.canvas,
      });
    } catch (error) {
      if (error instanceof GettingReady) return "later";
      if (!previewShaders.works) return false;
      console.warn("A preview of an effect could not be drawn", error);
      return false;
    }
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.globalAlpha = 1;
    context.globalCompositeOperation = "source-over";
    context.fillStyle = box === WHOLE ? NOTHING : SURFACE;
    context.fillRect(0, 0, target.width, target.height);
    context.drawImage(runner.canvas, 0, 0, target.width, target.height);
    return true;
  }

  #inputOf(type: string, box: EffectBox, picture: OffscreenCanvas | undefined): OffscreenCanvas {
    if (type === "chroma-key") return (this.#green ??= greenScreen());
    const usable = picture && !(NEEDS_DETAIL.has(type) && isFlat(picture)) ? picture : undefined;
    const whole = usable ?? (this.#sample ??= sample());
    if (box === WHOLE) return whole;
    const inset = (this.#inset ??= new OffscreenCanvas(PREVIEW_WIDTH, PREVIEW_HEIGHT));
    const context = inset.getContext("2d");
    context?.clearRect(0, 0, PREVIEW_WIDTH, PREVIEW_HEIGHT);
    context?.drawImage(whole, box.x, box.y, box.width, box.height);
    return inset;
  }

  /** The code of a kind of effect, ready on a canvas of its own, as the compositor has it. */
  #runnerOf(type: string): Runner | undefined {
    const known = this.#runners.get(type);
    if (known !== undefined) return known ?? undefined;
    const code = effectCodeOf(type);
    const made: Runner = {
      canvas: new OffscreenCanvas(PREVIEW_WIDTH, PREVIEW_HEIGHT),
      draw: undefined,
    };
    try {
      code?.({
        canvas: made.canvas,
        shaders: previewShaders,
        render: (draw) => {
          made.draw = draw;
        },
      });
    } catch (error) {
      console.warn("An effect could not get ready for its preview", error);
      this.#runners.set(type, null);
      return undefined;
    }
    this.#runners.set(type, code ? made : null);
    return code ? made : undefined;
  }
}

/** One for the page: the canvases are the same for every tab. */
export const effectPreviews = new EffectPreviews();
