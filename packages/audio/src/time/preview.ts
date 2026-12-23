import type { MixPlan, MixSound } from "@animaquill/core";
import { readSamples, type SampleReader } from "../engine/decode.ts";
import { fileReader, type SoundReader } from "./reader.ts";
import { readerOf, stretchOf, type StretchWanted } from "./resample.ts";
import { stretchHere, stretchKey } from "./stretch-reader.ts";
import type { OpenStretch, Stretcher } from "./stretch-port.ts";
import type { StretchTable } from "./table.ts";
import { loopedKey } from "./loop.ts";

/** So long nothing may change before places get worked out: not for each speed a drag goes past. */
const SETTLED_MS = 600;

export interface PreviewStretchesOptions {
  readonly fileOf: (file: string) => Promise<Blob | undefined>;
  readonly read?: SampleReader;
  /**
   * Starts a worker that changes speeds, or gives the one that runs. Without it, or where it cannot
   * start, that happens on the page.
   */
  readonly stretcher?: (() => Stretcher) | undefined;
}

/**
 * The sounds of the preview that play at another speed in the same pitch, or in another pitch. What
 * is not worked out yet when it plays starts from where it plays; meanwhile, and while nothing
 * plays, the places of all of a plan get worked out, those near the playhead first.
 */
export class PreviewStretches {
  readonly #options: PreviewStretchesOptions;
  /** Without a worker. */
  readonly #tables = new Map<string, StretchTable>();
  #waiting: ReturnType<typeof setTimeout> | undefined;
  #preparing: AbortController | undefined;

  constructor(options: PreviewStretchesOptions) {
    this.#options = options;
  }

  /**
   * A sound of a plan on the clock of its clip, and how to let go of it. `missing` as in
   * `StretchOptions`.
   */
  open(
    sound: MixSound,
    file: Blob,
    missing: "wait" | "start",
  ): { readonly reader: SoundReader; readonly close: () => void } {
    const source = fileReader(sound.file, file, this.#options.read ?? readSamples);
    const open: OpenStretch[] = [];
    const reader = readerOf(sound, source, (wanted) => {
      const there = this.#inWorker(sound.file, file, wanted, missing);
      if (!there) return stretchHere(source, missing, this.#tables)(wanted);
      open.push(there);
      return there;
    });
    return { reader, close: () => open.forEach((stretch) => stretch.close()) };
  }

  #inWorker(
    key: string,
    file: Blob,
    { loop, map, pitch }: StretchWanted,
    missing: "wait" | "start",
  ): OpenStretch | undefined {
    try {
      const source = { key, file, ...(loop && { loop }) };
      return this.#options.stretcher?.().open({ source, map, pitch, missing });
    } catch (error) {
      console.warn("Sound changes its speed on the page", error);
      return undefined;
    }
  }

  /** Has the places for a plan worked out, once nothing else is asked for, from `seconds` on. */
  prepare(plan: MixPlan, seconds: number): void {
    this.stop();
    if (!this.#options.stretcher) return;
    const sounds = plan.sounds.filter((sound) => stretchOf(sound));
    if (sounds.length === 0) return;
    this.#waiting = setTimeout(() => {
      const abort = new AbortController();
      this.#preparing = abort;
      this.#work(sounds, seconds, abort.signal).catch((error: unknown) => {
        if (!abort.signal.aborted) console.warn("A speed could not be prepared", error);
      });
    }, SETTLED_MS);
  }

  /** Works out no more ahead of time. */
  stop(): void {
    clearTimeout(this.#waiting);
    this.#preparing?.abort();
    this.#preparing = undefined;
  }

  async #work(sounds: readonly MixSound[], seconds: number, signal: AbortSignal): Promise<void> {
    // What plays next comes first, then what is before it.
    const wait = ({ start, end }: MixSound) =>
      end > seconds ? Math.max(start - seconds, 0) : 1e9 + seconds - end;
    const done = new Set<string>();
    for (const sound of sounds.toSorted((a, b) => wait(a) - wait(b))) {
      const wanted = stretchOf(sound);
      if (!wanted) continue;
      const length = sound.end - sound.start;
      const { map, pitch, loop } = wanted;
      // A tape is read elsewhere than at its clock: what it needs is worked out when it plays.
      if (sound.tape && sound.time) continue;
      const source = loop ? loopedKey(sound.file, loop) : sound.file;
      const key = `${stretchKey(source, map, pitch)} ${sound.offset} ${length}`;
      if (done.has(key)) continue;
      done.add(key);
      const file = await this.#options.fileOf(sound.file).catch(() => undefined);
      if (signal.aborted) return;
      const open = file && this.#inWorker(sound.file, file, wanted, "wait");
      if (!open) continue;
      try {
        const from = Math.min(Math.max(seconds - sound.start, 0), length);
        const { offset } = sound;
        await open.prepare(offset, offset + length, offset + from, signal);
      } catch (error) {
        // It says so when it plays, where it would be heard.
        console.warn("A speed could not be prepared", error);
      } finally {
        open.close();
      }
      if (signal.aborted) return;
    }
  }
}
