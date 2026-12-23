import type { PlannedFont, RenderLayer, Size } from "@animaquill/core";
import type { TextLayout } from "@animaquill/core/text";
import type { TextFonts, TextLayouts } from "@animaquill/render/text";
import { Emitter } from "../workbench/emitter.ts";

interface Loaded {
  readonly fonts: TextFonts;
  readonly layouts: TextLayouts;
}

/**
 * How large the boxes of texts are, for the page of the editor: handles go around them, the
 * properties tab says it, and AI gets told. It lays them out with the code and the fonts the
 * compositor draws them with, so it comes to the same. All of that loads with the first text, and
 * until then, and until a font is there, nobody knows the size: `subscribe` says when it may be
 * known, or another.
 */
export class TextSizes {
  readonly #fileOf: (hash: string) => Promise<Blob | undefined>;
  readonly #emitter = new Emitter();
  #loading: Promise<Loaded> | undefined;
  #loaded: Loaded | undefined;
  #version = 0;

  /** `fileOf` gives the file of a font by its hash, from the project or the editor. */
  constructor(fileOf: (hash: string) => Promise<Blob | undefined>) {
    this.#fileOf = fileOf;
  }

  subscribe = this.#emitter.subscribe;

  /** Goes up when sizes may be others than before. */
  getVersion = (): number => this.#version;

  #load(): Promise<Loaded> {
    this.#loading ??= import("@animaquill/render/text").then(({ TextFonts, TextLayouts }) => {
      const fonts = new TextFonts(document.fonts);
      this.#loaded = { fonts, layouts: new TextLayouts(fonts) };
      this.#changed();
      return this.#loaded;
    });
    this.#loading.catch(() => {
      // Without a network it fails now, and may load later.
      this.#loading = undefined;
    });
    return this.#loading;
  }

  /** Gets the code before there is a text, for when there is no network then. */
  async getAhead(): Promise<void> {
    await this.#load();
  }

  #changed(): void {
    this.#version += 1;
    this.#emitter.emit();
  }

  #get({ fonts }: Loaded, font: PlannedFont): Promise<boolean> {
    if (fonts.isReady(font)) return Promise.resolve(true);
    const had = fonts.generation;
    return fonts.load(font, this.#fileOf).then((isHere) => {
      if (fonts.generation !== had) this.#changed();
      return isHere;
    });
  }

  /** The box of a text, or nothing for another layer, or while nobody can tell. */
  sizeOf = (layer: RenderLayer): Size | undefined => this.layoutOf(layer);

  /** The same with where each line and character is. */
  layoutOf(layer: RenderLayer): TextLayout | undefined {
    const { source } = layer;
    if (source.kind !== "text") return undefined;
    if (!this.#loaded) {
      this.#load().catch(() => {});
      return undefined;
    }
    const { fonts, layouts } = this.#loaded;
    const now = performance.now();
    for (const font of source.fonts) {
      if (fonts.isReady(font) || !fonts.mayAsk(font, now)) continue;
      void this.#get(this.#loaded, font);
    }
    return layouts.layoutOf(layer)?.layout;
  }

  /** The boxes of all texts among these layers, by layer, once all of their fonts are there. */
  async ready(layers: readonly RenderLayer[]): Promise<ReadonlyMap<string, Size>> {
    const sizes = new Map<string, Size>();
    const texts = layers.filter(({ source }) => source.kind === "text");
    if (texts.length === 0) return sizes;
    const loaded = await this.#load();
    const fonts = new Set(
      texts.flatMap(({ source }) => (source.kind === "text" ? source.fonts : [])),
    );
    await Promise.all([...fonts].map((font) => this.#get(loaded, font)));
    for (const layer of texts) {
      const laid = loaded.layouts.layoutOf(layer);
      if (laid) sizes.set(layer.id, laid.layout);
    }
    return sizes;
  }
}
