import {
  ProjectStore,
  buildRenderPlan,
  type PlannedFont,
  type RenderLayer,
  type TextAddParams,
} from "@animaquill/core";
import { CATALOG } from "@animaquill/fonts";
import { createProject, parseTime, toSeconds } from "@animaquill/schema";
import type { Drawn } from "../resources/transition-preview.ts";

/**
 * Small pictures of texts, for the tiles of styles and motions: drawn by the code that draws the
 * texts of a project, from the same commands, so that a tile is what comes of it. They get by with a
 * few characters of each font (`SAMPLES`), so nothing downloads a font to be looked at.
 */

/** What a picture shows: words with a look, and with a way to come or go. */
export type Sample = Omit<TextAddParams, "timeline" | "start" | "id" | "track">;

interface Tools {
  readonly painter: import("@animaquill/render/text-painter").TextPainter;
  /** Gets fonts, and says whether they are there: without one, the words show in another. */
  readonly load: (fonts: readonly PlannedFont[]) => boolean;
}

interface Made {
  readonly layer: RenderLayer;
  /** How long it takes to come and to go, in seconds; 0 where it does not. */
  readonly enter: number;
  readonly exit: number;
}

/** How long drawing them takes of a frame, in milliseconds. */
const FRAME_MS = 6;
/** How long a sample is there, in seconds: it only matters that it comes and goes on its own. */
const LENGTH = 8;
/** Between two rounds of a motion, and before the first, in seconds. */
const REST = 0.9;
/** Where in its motion a sample shows best which one it is. */
const HALF = 0.4;
/** How much of a tile its words take. */
const ACROSS = 0.8;
const DOWN = 0.56;
/** What the words stand on, as a picture is behind them: neither white nor black gets lost on it. */
const GROUND = ["#6a6a6a", "#3b3b3b"] as const;
/**
 * A font of a few characters goes by its id, where the whole one goes by its content: nothing on the
 * page takes the one for the other.
 */
const sampleOf = (hash: string): string =>
  CATALOG.find((font) => font.hash === hash)?.id ?? `other-${hash}`;

export class TextSamples {
  readonly #made = new Map<string, Made | undefined>();
  readonly #store = ProjectStore.create(createProject({ name: "Samples" }));
  #tools: Tools | undefined;
  #loading: Promise<void> | undefined;
  /** The pictures that wait for their turn, and those that wait for a font. */
  readonly #waiting = new Set<() => Drawn>();
  readonly #lacking = new Set<() => Drawn>();
  #scheduled = false;

  /** Draws a picture in one of the next frames, once its fonts are there. What this gives calls it off. */
  soon(draw: () => Drawn): () => void {
    this.#waiting.add(draw);
    this.#schedule();
    return () => {
      this.#waiting.delete(draw);
      this.#lacking.delete(draw);
    };
  }

  #schedule(): void {
    if (this.#scheduled || this.#waiting.size === 0) return;
    this.#scheduled = true;
    requestAnimationFrame(this.#drawSome);
  }

  /** As many as fit into a frame beside everything else, so that a whole grid is there at once. */
  readonly #drawSome = (): void => {
    this.#scheduled = false;
    const until = performance.now() + FRAME_MS;
    for (const draw of this.#waiting) {
      this.#waiting.delete(draw);
      if (draw() === "later") this.#lacking.add(draw);
      if (performance.now() > until) break;
    }
    this.#schedule();
  };

  /** Something came that pictures wait for. */
  #changed(): void {
    for (const draw of this.#lacking) this.#waiting.add(draw);
    this.#lacking.clear();
    this.#schedule();
  }

  /** What draws them loads with the first of them. */
  #load(): void {
    this.#loading ??= Promise.all([
      import("@animaquill/render/text"),
      import("@animaquill/render/text-painter"),
      import("@animaquill/fonts/samples"),
    ]).then(([{ TextFonts }, { TextPainter }, { SAMPLES }]) => {
      const fonts = new TextFonts(document.fonts);
      const fileOf = async (id: string) => {
        const packed = SAMPLES[id];
        if (packed === undefined) return undefined;
        const bytes = Uint8Array.from(atob(packed), (char) => char.charCodeAt(0));
        return new Blob([bytes]);
      };
      /** By family: whether it is over with, also where it did not work. */
      const asked = new Map<string, boolean>();
      const load = (all: readonly PlannedFont[]) => {
        for (const font of all) {
          if (fonts.isReady(font) || asked.has(font.family)) continue;
          asked.set(font.family, false);
          void fonts.load(font, fileOf).finally(() => {
            asked.set(font.family, true);
            this.#changed();
          });
        }
        return all.every((font) => fonts.isReady(font) || asked.get(font.family) === true);
      };
      this.#tools = { painter: new TextPainter(fonts), load };
      this.#changed();
    });
    this.#loading.catch(() => {
      // Without a network it fails now, and the next picture that shows tries again.
      this.#loading = undefined;
    });
  }

  /** The layer of a sample: the text that `text.add` makes, on a project of its own. */
  #make(sample: Sample): Made | undefined {
    const key = JSON.stringify(sample);
    if (this.#made.has(key)) return this.#made.get(key);
    const id = `sample-${this.#made.size}`;
    const state = this.#store.getState();
    const timeline = Object.keys(state.timelines)[0] as string;
    const add = { duration: String(LENGTH), ...sample, timeline, id, start: "0" };
    const result = this.#store.execute({ type: "text.add", params: add });
    const now = this.#store.getState();
    const clip = now.timelines[timeline]?.clips[id];
    const layer = buildRenderPlan(now, timeline)?.layers.find((one) => one.id === id);
    let made: Made | undefined;
    if (result.ok && clip && layer?.source.kind === "text") {
      const lengthOf = (edge: "enter" | "exit") => {
        const transition = clip[edge];
        return transition ? toSeconds(parseTime(transition.duration)) : 0;
      };
      const fonts = layer.source.fonts.map((font) => ({
        ...font,
        files: font.files.map((file) => ({ ...file, file: sampleOf(file.file) })),
      }));
      made = {
        layer: { ...layer, source: { ...layer.source, fonts } },
        enter: lengthOf("enter"),
        exit: lengthOf("exit"),
      };
    }
    this.#made.set(key, made);
    return made;
  }

  /** Whether a sample moves at all. */
  moves(sample: Sample): boolean {
    const made = this.#make(sample);
    return made !== undefined && made.enter + made.exit > 0;
  }

  /**
   * Draws a sample as large as the canvas: standing still, half on its way for telling motions apart,
   * or as it is so many milliseconds into its motion, which goes round and round.
   */
  draw(canvas: HTMLCanvasElement, sample: Sample, at: number | "still" | "half" = "still"): Drawn {
    this.#load();
    const context = canvas.getContext("2d");
    const { width, height } = canvas;
    if (!context || width === 0 || height === 0) return "later";
    const made = this.#make(sample);
    if (!made || !this.#tools) return made ? "later" : false;
    const { layer, enter, exit } = made;
    const { painter, load } = this.#tools;
    if (layer.source.kind !== "text") return false;
    if (!load(layer.source.fonts)) return "later";
    const laid = painter.layoutOf(layer);
    if (!laid) return "later";

    context.setTransform(1, 0, 0, 1, 0, 0);
    const ground = context.createLinearGradient(0, 0, width * 0.4, height);
    ground.addColorStop(0, GROUND[0]);
    ground.addColorStop(1, GROUND[1]);
    context.fillStyle = ground;
    context.fillRect(0, 0, width, height);

    // As large as it is at rest, so that nothing grows or shrinks but the words themselves.
    const still = LENGTH / 2;
    const ink = painter.extentOf(layer, laid, still);
    const scale = Math.min((width * ACROSS) / ink.width, (height * DOWN) / ink.height);
    const x = width / 2 - (ink.x + ink.width / 2) * scale;
    const y = height / 2 - (ink.y + ink.height / 2) * scale;
    painter.paint(context, layer, laid, [scale, 0, 0, scale, x, y], momentOf(), 1, "source-over");
    painter.end();
    return true;

    function momentOf(): number {
      if (at === "still" || enter + exit === 0) return still;
      if (at === "half") return enter > 0 ? enter * HALF : LENGTH - exit * HALF;
      // Coming, a rest to read it, and going.
      const round = enter + REST + exit + (exit > 0 ? REST / 3 : 0);
      const into = (at / 1000) % round;
      if (into < enter) return into;
      return into < enter + REST ? still : Math.min(LENGTH - exit + (into - enter - REST), LENGTH);
    }
  }
}

/** The pictures of this editor. */
export const textSamples = new TextSamples();
