import type { SettingsStore } from "@animaquill/host";
import { Emitter } from "../workbench/emitter.ts";
import { readSetting } from "../workbench/settings.ts";

const SETTINGS_KEY = "voice";
const VERSION = 1;

/** How far recorded voices can be moved to fit the picture, either way, in milliseconds. */
export const MOST_ADJUST = 500;
/** How fast the script goes by, in characters a minute. People read out about 240. */
export const SCRIPT_SPEEDS = { min: 80, max: 480, step: 20 } as const;

/** How people record their voice in this browser. */
export interface VoiceSettings {
  /** The microphone, as the browser names it to this site. None is the one of the system. */
  readonly device?: string;
  /** What the browser does to the sound before it gets here. */
  readonly noiseSuppression: boolean;
  readonly echoCancellation: boolean;
  readonly autoGainControl: boolean;
  /** Counts down from three first. */
  readonly countdown: boolean;
  /** Plays the other sounds while recording, for people with headphones on. */
  readonly hearOthers: boolean;
  /** How much earlier voices go than where they came in, on top of what is measured, in ms. */
  readonly adjust: number;
  /** The script shows under the bar. */
  readonly scriptOpen: boolean;
  /** Characters a minute. */
  readonly scriptSpeed: number;
}

/**
 * Noise goes, as few people record in a quiet room. The level stays as it is, because evening it
 * out pumps up the room between words, and there is no echo to take out while nothing else plays.
 */
export const DEFAULT_VOICE: VoiceSettings = {
  noiseSuppression: true,
  echoCancellation: false,
  autoGainControl: false,
  countdown: true,
  hearOthers: false,
  adjust: 0,
  scriptOpen: false,
  scriptSpeed: 240,
};

const within = (value: unknown, low: number, high: number, other: number) =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.min(Math.max(Math.round(value), low), high)
    : other;

/** What was saved, with what is missing or makes no sense as it is by default. */
export function parseVoice(value: unknown): VoiceSettings | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const saved = value as Readonly<Record<string, unknown>>;
  if (saved["version"] !== VERSION) return undefined;
  const on = (key: keyof VoiceSettings) =>
    typeof saved[key] === "boolean" ? saved[key] : (DEFAULT_VOICE[key] as boolean);
  const device = saved["device"];
  return {
    ...(typeof device === "string" && device !== "" && { device }),
    noiseSuppression: on("noiseSuppression"),
    echoCancellation: on("echoCancellation"),
    autoGainControl: on("autoGainControl"),
    countdown: on("countdown"),
    hearOthers: on("hearOthers"),
    adjust: within(saved["adjust"], -MOST_ADJUST, MOST_ADJUST, DEFAULT_VOICE.adjust),
    scriptOpen: on("scriptOpen"),
    scriptSpeed: within(
      saved["scriptSpeed"],
      SCRIPT_SPEEDS.min,
      SCRIPT_SPEEDS.max,
      DEFAULT_VOICE.scriptSpeed,
    ),
  };
}

/** The settings of the bar for recording, shared by every window. */
export class VoicePreferences {
  readonly #settings: SettingsStore;
  readonly #emitter = new Emitter();
  #now = DEFAULT_VOICE;

  constructor(settings: SettingsStore) {
    this.#settings = settings;
  }

  subscribe = this.#emitter.subscribe;
  getSnapshot = (): VoiceSettings => this.#now;

  /** Reads what was saved. Whatever goes wrong, it is as it is by default. */
  async load(): Promise<void> {
    const reading = await readSetting(this.#settings, SETTINGS_KEY, parseVoice);
    if (reading.kind === "ok") this.#adopt(reading.value);
    this.#settings.listen(SETTINGS_KEY, (value) => {
      const saved = parseVoice(value);
      if (saved) this.#adopt(saved);
    });
  }

  change(changes: Partial<VoiceSettings>): void {
    this.#adopt({ ...this.#now, ...changes });
    this.#save();
  }

  /** Goes by the microphone of the system from now on. */
  forgetDevice(): void {
    const { device: _device, ...rest } = this.#now;
    this.#adopt(rest);
    this.#save();
  }

  #save(): void {
    this.#settings
      .save(SETTINGS_KEY, { version: VERSION, ...this.#now })
      .catch((error: unknown) => console.warn("How people record could not be saved", error));
  }

  #adopt(now: VoiceSettings): void {
    this.#now = now;
    this.#emitter.emit();
  }
}
