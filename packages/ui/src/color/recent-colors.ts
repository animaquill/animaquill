import type { SettingsStore } from "@animaquill/host";
import { Emitter } from "../workbench/emitter.ts";
import { readSetting } from "../workbench/settings.ts";
import { parseColor } from "./color.ts";

const RECENT_COLORS_KEY = "recentColors";
const FORMAT_VERSION = 1;
/** Two rows of them in the picker. */
export const RECENT_LIMIT = 16;

function parse(value: unknown): readonly string[] | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { version, colors } = value as { readonly version?: unknown; readonly colors?: unknown };
  if (version !== FORMAT_VERSION || !Array.isArray(colors)) return undefined;
  return colors
    .flatMap((color) => (typeof color === "string" ? (parseColor(color) ?? []) : []))
    .slice(0, RECENT_LIMIT);
}

/**
 * The colors people used last, the latest first, for all projects. Forgetting them costs little, so
 * nobody hears of a failure to save them.
 */
export class RecentColors {
  readonly #settings: SettingsStore;
  readonly #emitter = new Emitter();
  #colors: readonly string[] = [];

  constructor(settings: SettingsStore) {
    this.#settings = settings;
  }

  subscribe = this.#emitter.subscribe;
  getColors = (): readonly string[] => this.#colors;

  async load(): Promise<void> {
    const reading = await readSetting(this.#settings, RECENT_COLORS_KEY, parse);
    if (reading.kind === "ok") this.#adopt(reading.value);
    this.#settings.listen(RECENT_COLORS_KEY, (value) => {
      const colors = parse(value);
      if (colors) this.#adopt(colors);
    });
  }

  #adopt(colors: readonly string[]): void {
    this.#colors = colors;
    this.#emitter.emit();
  }

  /** Takes note of a color that somebody gave to something. */
  note(color: string): void {
    const own = parseColor(color);
    if (own === undefined || own === this.#colors[0]) return;
    this.#adopt([own, ...this.#colors.filter((one) => one !== own)].slice(0, RECENT_LIMIT));
    this.#settings
      .save(RECENT_COLORS_KEY, { version: FORMAT_VERSION, colors: this.#colors })
      .catch((error: unknown) => console.warn("The recent colors could not be saved", error));
  }
}
