import type { RenderLayer, TextSource } from "@animaquill/core";
import {
  layoutStyleIn,
  layoutText,
  type TextLayout,
  type TextLayoutStyle,
} from "@animaquill/core/text";
import { TextFonts } from "./fonts.ts";

export { TextFonts };

/** A text laid out, with the fonts that are there. */
export interface LaidText {
  /** Tells it from every other one, for what is kept of it. */
  readonly id: number;
  readonly source: TextSource;
  readonly style: TextLayoutStyle;
  readonly layout: TextLayout;
}

const MOST_LAID = 300;

/**
 * The layouts of texts, for whoever draws them and for the editor page, which puts handles where
 * they are: with the same fonts from the same files, and the same code, both get the same.
 */
export class TextLayouts {
  readonly #fonts: TextFonts;
  #ids = 0;
  readonly #laid = new Map<string, LaidText>();
  readonly #byLayer = new WeakMap<
    RenderLayer,
    { readonly generation: number; readonly laid: LaidText }
  >();
  readonly #sourceIds = new WeakMap<TextSource, number>();

  constructor(fonts: TextFonts) {
    this.#fonts = fonts;
  }

  /** The layout of a layer, or nothing while no font for it is there. */
  layoutOf(layer: RenderLayer): LaidText | undefined {
    const { source } = layer;
    if (source.kind !== "text" || !this.#fonts.canShow(source.fonts)) return undefined;
    const { generation } = this.#fonts;
    const known = this.#byLayer.get(layer);
    if (known?.generation === generation) return known.laid;
    const style = layoutStyleIn(layer.channels);
    let sourceId = this.#sourceIds.get(source);
    if (sourceId === undefined) this.#sourceIds.set(source, (sourceId = ++this.#ids));
    const key = `${generation} ${sourceId} ${JSON.stringify(style)}`;
    let laid = this.#laid.get(key);
    if (!laid) {
      const { fonts, maxWidth } = source;
      const layout = layoutText(source, style, { measure: this.#fonts.measure(fonts), maxWidth });
      laid = { id: ++this.#ids, source, style, layout };
      if (this.#laid.size >= MOST_LAID) this.#laid.clear();
      this.#laid.set(key, laid);
    }
    this.#byLayer.set(layer, { generation, laid });
    return laid;
  }
}
