import type { PlaybackAudio } from "@animaquill/audio";
import { buildMixPlan, madeSoundsOf } from "@animaquill/core";
import type { DecodeWorker } from "../media/decoder.ts";
import type { MadeSounds } from "../media/sounds.ts";
import type { AuditionPlan } from "./plan.ts";
import type { AuditionSound } from "./player.ts";

interface AuditionAudioOptions {
  /** The project that is open, by the key its files are kept by. */
  readonly project: () => string | undefined;
  readonly media: (hash: string) => Promise<Blob | undefined>;
  readonly sounds: Pick<MadeSounds, "whenMade">;
  readonly decoder: Pick<DecodeWorker, "get">;
  readonly onProblem: () => void;
}

/**
 * The sound of what plays on its own: mixed as the timeline mixes it, in an audio context that only
 * starts when something is played for the first time.
 */
export class AuditionAudio implements AuditionSound {
  readonly #options: AuditionAudioOptions;
  #audio: PlaybackAudio | undefined;
  #loading: Promise<PlaybackAudio> | undefined;

  constructor(options: AuditionAudioOptions) {
    this.#options = options;
  }

  async #load(): Promise<PlaybackAudio> {
    const { PlaybackAudio, createMixer } = await import("@animaquill/audio");
    return new PlaybackAudio({
      fileOf: this.#options.media,
      onProblem: () => this.#options.onProblem(),
      decoder: () => this.#options.decoder.get(),
      mixer: async (context) => {
        const { default: url } = await import("@animaquill/audio/mixer-worklet?worker&url");
        return createMixer(context, url);
      },
    });
  }

  now(): number {
    return this.#audio?.now() ?? performance.now();
  }

  async ready(plan: AuditionPlan, signal: AbortSignal): Promise<boolean> {
    if (!plan.hasSound) return true;
    this.#loading ??= this.#load();
    this.#audio = await this.#loading;
    const project = this.#options.project();
    if (project === undefined) return false;
    for (const made of madeSoundsOf(plan.state, plan.timeline)) {
      const outcome = await this.#options.sounds.whenMade(made, plan.state, project, signal);
      if (outcome.state !== "ready") return false;
    }
    return true;
  }

  play({ state, timeline }: AuditionPlan, seconds: number, now: number): void {
    const mix = buildMixPlan(state, timeline);
    if (mix) this.#audio?.play(mix, seconds, now, 1);
  }

  stop(): void {
    this.#audio?.stop();
  }
}
