import { MIX_CHANNELS, MIX_SAMPLE_RATE, type Measured } from "@animaquill/audio";
import {
  buildMixPlan,
  buildRenderPlan,
  GLIMPSE_SECONDS,
  outputIssues,
  type Glimpse,
  type MixPlan,
  type OutputIssue,
  type OutputSound,
  type ProjectState,
  type RenderPlan,
} from "@animaquill/core";
import { StillFailed } from "@animaquill/render";
import { workerMeter, type MeterPort } from "../look/listens.ts";
import { Emitter } from "../workbench/emitter.ts";
import type { ExportCompositor } from "./compositor.ts";
import { fitLoudness, measureMix, TARGET_LOUDNESS } from "./loudness.ts";
import { smallPlan } from "./preview-plan.ts";
import { SceneTroubles, type SceneTrouble } from "./scene-troubles.ts";
import type { PieceMixer } from "./sound.ts";

/** A stretch of a timeline to look over, as it would be exported. */
export interface CheckupRequest {
  readonly state: ProjectState;
  readonly timeline: string;
  readonly range: { readonly from: number; readonly to: number };
  /** The version of the project; without it the first. */
  readonly format?: string;
  /** Whether the export brings the sound to the loudness of players; without it, it does. */
  readonly levels?: boolean;
  /** Only the sound, which takes much less time: how loud it is as a whole. */
  readonly only?: "sound";
}

/** What there is to say about a stretch, before it is exported. */
export interface CheckupResult extends Pick<CheckupRequest, "state" | "timeline" | "range"> {
  /** Measured of the mix as the project has it, in LUFS and dBTP; nothing where nothing sounds. */
  readonly loudness?: number;
  readonly truePeak?: number;
  /** What an export makes of the loudness, in LUFS, where it changes it. */
  readonly exported?: number;
  /** Nothing when only the sound was measured. */
  readonly issues?: readonly OutputIssue[];
}

export interface CheckupSnapshot {
  /** How much of what runs now is done, 0 to 1. */
  readonly running?: { readonly done: number; readonly only: "sound" | undefined };
  /** The last one, and the last measured sound, which may be of the project as it was. */
  readonly result?: CheckupResult;
  readonly sound?: CheckupResult;
  readonly failed?: string;
}

export interface CheckupOptions {
  /** Draws a plan, out of sight. */
  readonly compositor: (
    state: ProjectState,
    plan: RenderPlan,
    onTrouble: (layer: string, trouble: SceneTrouble) => void,
  ) => Pick<ExportCompositor, "glimpse" | "dispose">;
  readonly mixer: (
    plan: MixPlan,
    state: ProjectState,
    timeline: string,
    signal: AbortSignal,
  ) => PieceMixer;
  /** For tests; otherwise in a worker. */
  readonly meter?: (options: { rate: number; channels: number; seconds: number }) => MeterPort;
  /** What a moment without a picture, or a mix that failed, says to people. */
  readonly words: (failure: unknown, state: ProjectState) => string;
}

/** Each time the sound gets measured takes this much of what is left of the progress. */
const SOUND_SHARE = 0.15;
/** A glimpse has no side longer than this, in pixels: enough to tell a picture from none. */
const GLIMPSE_SIDE = 480;

export const soundOf = (measured: Measured): OutputSound => ({
  integrated: measured.integrated,
  truePeak: measured.truePeak,
  silent: measured.silent,
  silences: measured.silences,
  clips: measured.clips.map(({ from, to }) => ({ from, to })),
});

/** What there is to say of the sound; nothing where nothing sounds. */
interface Heard {
  /** The mix as the project has it. */
  readonly measured?: Measured;
  /** The loudness an export makes of it, where it changes it. */
  readonly exported?: number | undefined;
}

/** Moments one after another without a picture for the same reason are one thing to look at. */
function withBroken(
  found: OutputIssue[],
  issue: Omit<OutputIssue, "kind" | "to">,
  to: number,
): void {
  const last = found.at(-1);
  if (last?.text === issue.text && last?.layer === issue.layer && last?.to === issue.from) {
    found[found.length - 1] = { ...last, to };
  } else found.push({ kind: "broken", ...issue, to });
}

/**
 * Looks a stretch over as an export would make it, without making a file: a small picture twice a
 * second through the same compositor, and the sound through the same mixer. What it finds is the
 * list an export gives once it is done, so that nobody has to export to find out.
 */
export class Checkup {
  readonly #options: CheckupOptions;
  readonly #emitter = new Emitter();
  #snapshot: CheckupSnapshot = {};
  #stop: AbortController | undefined;

  constructor(options: CheckupOptions) {
    this.#options = options;
  }

  subscribe = this.#emitter.subscribe;
  getSnapshot = (): CheckupSnapshot => this.#snapshot;

  #set(snapshot: CheckupSnapshot): void {
    this.#snapshot = snapshot;
    this.#emitter.emit();
  }

  /**
   * With how far it is and what came of it for people to see, whoever asked. A new one takes the
   * place of the last, which resolves to nothing, as one that is stopped does.
   */
  async start(request: CheckupRequest): Promise<Pick<CheckupSnapshot, "result" | "failed">> {
    this.#stop?.abort();
    const stop = new AbortController();
    this.#stop = stop;
    const { running: _, failed: __, ...before } = this.#snapshot;
    this.#set({ ...before, running: { done: 0, only: request.only } });
    try {
      const result = await this.run(request, stop.signal, (done) => {
        if (this.#stop === stop) this.#set({ ...before, running: { done, only: request.only } });
      });
      if (this.#stop !== stop) return {};
      this.#set({ ...before, sound: result, ...(request.only === undefined && { result }) });
      return { result };
    } catch (error) {
      if (this.#stop !== stop) return {};
      if (stop.signal.aborted) {
        this.#set(before);
        return {};
      }
      const failed = this.#options.words(error, request.state);
      this.#set({ ...before, failed });
      return { failed };
    }
  }

  stop(): void {
    this.#stop?.abort();
  }

  /** Another project is open. */
  clear(): void {
    this.#stop?.abort();
    this.#stop = undefined;
    this.#set({});
  }

  /** Looks it over, for people and for AI. Rejects when it is stopped, or where nothing can be made. */
  async run(
    request: CheckupRequest,
    signal: AbortSignal,
    onProgress?: (done: number) => void,
  ): Promise<CheckupResult> {
    const { state, timeline, range, only, levels = true } = request;
    const about = { state, timeline, range };
    const broken: OutputIssue[] = [];
    /** How much of all of it is done. */
    let done = 0;
    const measure = async (plan: MixPlan) => {
      const before = done;
      const share = only === "sound" ? 1 : SOUND_SHARE * (1 - before);
      const tell = (part: number) => onProgress?.(before + part * share);
      try {
        return await this.#measure(plan, request, signal, tell);
      } finally {
        done = before + share;
      }
    };
    let heard: Heard = {};
    try {
      heard = await this.#hear(request, measure);
    } catch (error) {
      if (signal.aborted || only === "sound") throw error;
      broken.push({ kind: "broken", ...range, text: this.#options.words(error, state) });
    }
    const { measured, exported } = heard;
    const loudness = {
      ...(measured?.integrated !== undefined && { loudness: measured.integrated }),
      ...(measured && Number.isFinite(measured.truePeak) && { truePeak: measured.truePeak }),
    };
    if (only === "sound") return { ...about, ...loudness };
    const seen = await this.#look(request, signal, (part) =>
      onProgress?.(done + part * (1 - done)),
    );
    const issues = outputIssues({
      range,
      glimpses: seen.glimpses,
      ...(measured && { sound: soundOf(measured) }),
      target: TARGET_LOUDNESS,
    });
    // The export brings the whole to the loudness of players by itself: that is no thing to look at.
    const listed = levels ? issues.filter(({ kind }) => kind !== "loudness") : issues;
    return {
      ...about,
      ...loudness,
      ...(exported !== undefined && { exported }),
      issues: [...broken, ...seen.broken, ...listed].toSorted((a, b) => a.from - b.from),
    };
  }

  /** Measures the mix as the project has it, and finds out what an export makes of its loudness. */
  async #hear(
    { state, timeline, range, only, levels = true }: CheckupRequest,
    measure: (plan: MixPlan) => Promise<Measured>,
  ): Promise<Heard> {
    const plan = buildMixPlan(state, timeline);
    if (!plan.sounds.some(({ start, end }) => start < range.to && end > range.from)) return {};
    if (only === "sound" || !levels) return { measured: await measure(plan) };
    const { asIs, loudness } = await fitLoudness(plan, measure);
    // Only the limiter had something to do, and nobody sees a change in what is said of it.
    const isSame = loudness?.toFixed(1) === asIs.integrated?.toFixed(1);
    return { measured: asIs, ...(!isSame && { exported: loudness }) };
  }

  async #measure(
    plan: MixPlan,
    { state, timeline, range }: CheckupRequest,
    signal: AbortSignal,
    onProgress: (done: number) => void,
  ): Promise<Measured> {
    const meter = (this.#options.meter ?? workerMeter)({
      rate: MIX_SAMPLE_RATE,
      channels: MIX_CHANNELS,
      seconds: range.to - range.from,
    });
    const mixer = this.#options.mixer(plan, state, timeline, signal);
    try {
      return await measureMix(mixer, meter, range, signal, onProgress);
    } finally {
      mixer.close?.();
      meter.close();
    }
  }

  async #look(
    { state, timeline, range, format }: CheckupRequest,
    signal: AbortSignal,
    onProgress: (done: number) => void,
  ): Promise<{ readonly glimpses: readonly Glimpse[]; readonly broken: OutputIssue[] }> {
    const plan = buildRenderPlan(state, timeline, format === undefined ? {} : { format });
    if (!plan) throw new Error("Nothing to look at");
    const troubles = new SceneTroubles(range);
    let now = range.from;
    const compositor = this.#options.compositor(
      state,
      smallPlan(plan, GLIMPSE_SIDE),
      (layer, trouble) => void troubles.note(plan, layer, trouble, now),
    );
    const stop = () => compositor.dispose();
    signal.addEventListener("abort", stop, { once: true });
    const glimpses: Glimpse[] = [];
    const broken: OutputIssue[] = [];
    const total = Math.max(Math.ceil((range.to - range.from) / GLIMPSE_SECONDS - 1e-9), 1);
    // The last one is the last frame there is, not the moment after it.
    const last = Math.max(range.from, range.to - plan.scenes.fps.den / plan.scenes.fps.num);
    try {
      for (let index = 0; index < total; index += 1) {
        signal.throwIfAborted();
        onProgress(index / total);
        const seconds = Math.min(range.from + index * GLIMPSE_SECONDS, last);
        now = seconds;
        try {
          const seen = await compositor.glimpse(seconds);
          if (seen) glimpses.push({ seconds, ...seen });
        } catch (error) {
          signal.throwIfAborted();
          if (!(error instanceof StillFailed) || error.failure.reason === "compositor") throw error;
          const { failure } = error;
          const layer = "layer" in failure ? failure.layer : undefined;
          const text = this.#options.words(error, state);
          const to = Math.min(seconds + GLIMPSE_SECONDS, range.to);
          withBroken(broken, { from: seconds, text, ...(layer !== undefined && { layer }) }, to);
        }
      }
    } finally {
      signal.removeEventListener("abort", stop);
      compositor.dispose();
    }
    return { glimpses, broken: [...broken, ...troubles.issues] };
  }
}
