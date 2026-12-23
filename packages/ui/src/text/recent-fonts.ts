import type { SettingsStore } from "@animaquill/host";
import { Emitter } from "../workbench/emitter.ts";
import { readSetting } from "../workbench/settings.ts";

const SETTINGS_KEY = "recentFonts";
const FORMAT_VERSION = 1;
/** Few enough to be found at a glance above all of the others. */
const LIMIT = 4;

function parse(value: unknown): readonly string[] | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { version, recent } = value as { version?: unknown; recent?: unknown };
  if (version !== FORMAT_VERSION || !Array.isArray(recent)) return undefined;
  return recent.filter((name): name is string => typeof name === "string").slice(0, LIMIT);
}

/** The names of the fonts people chose last, in every window. Forgetting them costs little. */
export class RecentFonts {
  readonly #settings: SettingsStore;
  readonly #emitter = new Emitter();
  #recent: readonly string[] = [];

  constructor(settings: SettingsStore) {
    this.#settings = settings;
  }

  subscribe = this.#emitter.subscribe;
  /** The last one first. */
  getSnapshot = (): readonly string[] => this.#recent;

  async load(): Promise<void> {
    const reading = await readSetting(this.#settings, SETTINGS_KEY, parse);
    if (reading.kind === "ok") this.#adopt(reading.value);
    this.#settings.listen(SETTINGS_KEY, (value) => {
      const recent = parse(value);
      if (recent) this.#adopt(recent);
    });
  }

  used(name: string): void {
    if (this.#recent[0] === name) return;
    const recent = [name, ...this.#recent.filter((one) => one !== name)].slice(0, LIMIT);
    this.#adopt(recent);
    this.#settings
      .save(SETTINGS_KEY, { version: FORMAT_VERSION, recent })
      .catch((error: unknown) => console.warn("The fonts used last could not be saved", error));
  }

  #adopt(recent: readonly string[]): void {
    this.#recent = recent;
    this.#emitter.emit();
  }
}
