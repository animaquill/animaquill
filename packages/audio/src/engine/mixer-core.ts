import type { MixPlan, MixSound } from "@animaquill/core";
import { BLOCK, MixEngine } from "./engine.ts";
import { LEVELS_PER_SECOND, MasterLevels, type Levels } from "./levels.ts";
import { MIX_RATE } from "./resample.ts";
import { SampleStore, firstFrameOf } from "./samples.ts";

/** What the page tells the mixer in the audio thread. `run` tells one playing from the next. */
export type MixerMessage =
  | { readonly kind: "plan"; readonly plan: MixPlan }
  /**
   * Plays from now on: the context's frame `frame` is sample `sample` of the timeline, which goes
   * by `rate` samples of the timeline for each frame of the context (negative backwards).
   */
  | {
      readonly kind: "play";
      readonly run: number;
      readonly plan: MixPlan;
      readonly frame: number;
      readonly sample: number;
      readonly rate: number;
      /**
       * Goes on with what played last, which was playing until now or is the same plan: from about
       * where that was, effects keep what they remember (see `MixEngine.restart`).
       */
      readonly goesOn?: boolean;
    }
  | { readonly kind: "stop" }
  /** A sound is being read: from now on, what of it is not here is late. */
  | { readonly kind: "open"; readonly run: number; readonly id: string }
  | {
      readonly kind: "chunk";
      readonly run: number;
      readonly id: string;
      readonly rate: number;
      readonly start: number;
      readonly channels: readonly Float32Array[];
      /** All of the file from this frame up to the end of the chunk was read. */
      readonly since: number;
    }
  /**
   * The file of a sound ends before this frame. 0 without an `open`: there is nothing to wait for,
   * as when the file is missing, or code is still making it (then an `open` can still come).
   */
  | { readonly kind: "end"; readonly run: number; readonly id: string; readonly frame: number }
  /** For tests: sends what the engine gives, before it goes to the browser, see `captured`. */
  | { readonly kind: "capture"; readonly on: boolean };

/** What the mixer in the audio thread tells the page. */
export type MixerReport =
  /** A sound was silent for `ms` from `seconds` on the timeline, because its samples were late. */
  | { readonly kind: "late"; readonly id: string; readonly ms: number; readonly seconds: number }
  /** What the engine gave for samples `sample` on of the timeline, one quantum. */
  | {
      readonly kind: "captured";
      readonly sample: number;
      readonly rate: number;
      readonly left: Float32Array;
      readonly right: Float32Array;
    }
  /** What the meters show, `LEVELS_PER_SECOND` times a second while playing. */
  | ({ readonly kind: "levels" } & Levels);

/** How much of a sound to keep behind where playing is, in samples of the timeline. */
const KEEP_BEHIND = MIX_RATE / 2;
/**
 * Milliseconds of a quantum (2.67 ms) it spends at most working out what effects remember before
 * playing (see `MixEngine.ready`), so that the audio thread is never stuck: about as many blocks as
 * the engine gets done in that time, two at a time. While it does, the quantum is silent anyway.
 */
const PREROLL_MS = 1.75;
/**
 * The same while it plays, for the safe limiter it works out on the side (see
 * `MixEngine.quickStart`): what is left of the quantum after mixing it.
 */
const CATCH_UP_MS = 1;
const PREROLL_STEP = 2;
const clock: () => number =
  typeof performance === "object" ? () => performance.now() : () => Date.now();
/**
 * Quanta it waits at most for the samples that come before where playing starts, so that effects
 * remember what they would: about half a second. Then it goes on without what is not there.
 */
const MOST_WAIT = 190;
/** How often to let go of what was played, in quanta. */
const TIDY_EVERY = 32;

interface Late {
  readonly from: number;
  count: number;
  /** Whether it was still late in this quantum. */
  now: boolean;
}

/**
 * The mixer of the preview, as the audio thread runs it (`mixer-worklet.ts`): the mix engine, the
 * samples the page sends it, and playing, from a sample of the timeline at a rate. Kept apart from
 * the worklet so that it can be tested without one.
 */
export class MixerCore {
  readonly #post: (report: MixerReport, transfer?: Transferable[]) => void;
  /** Frames of the context per second. */
  readonly #contextRate: number;
  readonly #stores = new Map<string, SampleStore>();
  readonly #engine: MixEngine;
  readonly #late = new Map<string, Late>();
  #run = -1;
  #sounds = new Map<string, MixSound>();
  #playing: { frame: number; sample: number; rate: number } | undefined;
  #capture = false;
  #quanta = 0;
  #tracks: readonly string[] = [];
  #levels: MasterLevels;
  /** Frames of the context between two reports of levels, and since the last one. */
  readonly #levelEvery: number;
  #sinceLevels = 0;
  #scratch = [new Float32Array(BLOCK + 2), new Float32Array(BLOCK + 2)] as const;
  /**
   * Since when it has been getting ready to play, in samples of the timeline, and for how many
   * quanta it waited for samples meanwhile.
   */
  #warming: { readonly from: number; waits: number } | undefined;
  /** Quanta that the safe limiter on the side waited for samples, see `#catchUp`. */
  #caughtWaits = 0;

  constructor(post: (report: MixerReport, transfer?: Transferable[]) => void, contextRate: number) {
    this.#post = post;
    this.#contextRate = contextRate;
    this.#engine = new MixEngine(
      { sounds: [], tracks: [] },
      (sound) => this.#stores.get(sound.id),
      (sound, from, count) => this.#missing(sound, from, count),
    );
    this.#engine.metering = true;
    // Sound at once where only the safe limiter remembers anything.
    this.#engine.quickStart = true;
    this.#levels = new MasterLevels(contextRate);
    this.#levelEvery = Math.round(contextRate / LEVELS_PER_SECOND);
  }

  receive(message: MixerMessage): void {
    switch (message.kind) {
      case "plan":
        this.#setPlan(message.plan);
        return;
      case "play":
        this.#stop();
        this.#run = message.run;
        this.#setPlan(message.plan);
        this.#playing = { frame: message.frame, sample: message.sample, rate: message.rate };
        // Backwards, effects cannot remember what comes after; faster, they would cost as many
        // times as much: they are left out, as for finding a place with J, K and L.
        this.#engine.dry = message.rate < 0 || message.rate > 1;
        this.#warming = undefined;
        // Nothing of what it gave out before: things may have changed since, and sounds are read anew.
        this.#engine.restart(message.goesOn);
        // The loudness of what plays now, not of what played before.
        this.#levels = new MasterLevels(this.#contextRate);
        this.#sinceLevels = 0;
        for (const track of this.#tracks) this.#engine.takePeak(track);
        return;
      case "stop":
        this.#stop();
        return;
      case "open":
        if (message.run !== this.#run) return;
        // One that ended with nothing in it was not there before, and is now.
        if (this.#stores.get(message.id)?.rate === undefined) {
          this.#stores.set(message.id, this.#newStore(message.id));
        }
        return;
      case "chunk": {
        if (message.run !== this.#run) return;
        const store = this.#storeOf(message.id);
        store.add(message);
        store.cover(message.since, message.start + (message.channels[0]?.length ?? 0));
        return;
      }
      case "end":
        if (message.run === this.#run) this.#storeOf(message.id).endAt(message.frame);
        return;
      case "capture":
        this.#capture = message.on;
        return;
    }
  }

  /** One quantum of the context, from its frame `frame` on, into `left` and `right`. */
  process(frame: number, left: Float32Array, right: Float32Array): void {
    const playing = this.#playing;
    const frames = left.length;
    if (!playing) {
      left.fill(0);
      right.fill(0);
      return;
    }
    const rate = playing.rate * (MIX_RATE / this.#contextRate);
    const first = playing.sample + (frame - playing.frame) * rate;
    if (rate > 0 && !this.#ready(Math.floor(first))) {
      left.fill(0);
      right.fill(0);
    } else if (rate === 1) this.#engine.render(first, frames, left, right);
    else this.#stretch(first, rate, left, right);
    // What lies before where it started is not played, as with a player.
    const before = rate > 0 ? playing.sample - first : first - playing.sample;
    if (before > 0) {
      const silent = Math.min(Math.ceil(before / Math.abs(rate)), frames);
      left.fill(0, 0, silent);
      right.fill(0, 0, silent);
    }
    this.#catchUp();
    this.#reportLate();
    this.#measure(left, right);
    if (this.#capture) {
      const copies = { left: left.slice(), right: right.slice() };
      this.#post({ kind: "captured", sample: first, rate, ...copies }, [
        copies.left.buffer,
        copies.right.buffer,
      ]);
    }
    this.#quanta += 1;
    if (this.#quanta % TIDY_EVERY === 0) {
      // Also what comes before, as long as effects have yet to take it in.
      this.#tidy(rate > 0 ? Math.min(first, this.#engine.behind) : first, rate);
    }
  }

  /**
   * Faster, slower or backwards: the timeline as the engine has it, read at that rate, linear
   * between samples, as the browser plays a buffer at another rate. Only for J, K and L, and for a
   * device that cannot run at the rate of the mix.
   */
  #stretch(first: number, rate: number, left: Float32Array, right: Float32Array): void {
    const frames = left.length;
    const last = first + (frames - 1) * rate;
    const low = Math.floor(Math.min(first, last));
    const length = Math.floor(Math.max(first, last)) - low + 2;
    if (this.#scratch[0].length < length) {
      this.#scratch = [new Float32Array(length), new Float32Array(length)];
    }
    const [mixedLeft, mixedRight] = this.#scratch;
    this.#engine.render(low, length, mixedLeft, mixedRight);
    for (let index = 0; index < frames; index += 1) {
      const at = first + index * rate - low;
      const whole = Math.floor(at);
      const share = at - whole;
      const l0 = mixedLeft[whole] ?? 0;
      const r0 = mixedRight[whole] ?? 0;
      left[index] = l0 + share * ((mixedLeft[whole + 1] ?? 0) - l0);
      right[index] = r0 + share * ((mixedRight[whole + 1] ?? 0) - r0);
    }
  }

  /**
   * Whether the engine can give out sample `first` now: when it starts over there, it first works
   * out what effects remember, a little in each quantum, waiting for the samples of sounds that come
   * before. Until then this quantum is silent, which counts as late.
   */
  #ready(first: number): boolean {
    const warming = this.#warming;
    const wait = (warming?.waits ?? 0) < MOST_WAIT;
    const started = clock();
    let ready = this.#engine.ready(first, PREROLL_STEP, wait);
    while (!ready && !this.#engine.waiting && clock() - started < PREROLL_MS) {
      ready = this.#engine.ready(first, PREROLL_STEP, wait);
    }
    if (ready) {
      if (warming) {
        this.#warming = undefined;
        const ms = Math.round(((first - warming.from) / MIX_RATE) * 1000);
        if (ms > 0)
          this.#post({ kind: "late", id: "~preroll", ms, seconds: warming.from / MIX_RATE });
      }
      return true;
    }
    const waited = this.#engine.waiting ? 1 : 0;
    if (warming) warming.waits += waited;
    else this.#warming = { from: first, waits: waited };
    return false;
  }

  /**
   * Works out the safe limiter that should be there on the side, a little in each quantum, waiting
   * a while for the samples of sounds from before where playing started.
   */
  #catchUp(): void {
    const engine = this.#engine;
    if (!engine.catchingUp) {
      this.#caughtWaits = 0;
      return;
    }
    const wait = this.#caughtWaits < MOST_WAIT;
    const started = clock();
    let done = engine.catchUp(PREROLL_STEP, wait);
    let worked = clock() - started;
    while (!done && !engine.waiting && worked < CATCH_UP_MS) {
      done = engine.catchUp(PREROLL_STEP, wait);
      worked = clock() - started;
    }
    if (engine.waiting) this.#caughtWaits += 1;
  }

  /** What the meters show: what is heard, and the tracks as the engine mixed them. */
  #measure(left: Float32Array, right: Float32Array): void {
    this.#levels.add(left, right);
    this.#sinceLevels += left.length;
    if (this.#sinceLevels < this.#levelEvery) return;
    this.#sinceLevels -= this.#levelEvery;
    const tracks = this.#tracks;
    const peaks = tracks.map((track) => this.#engine.takePeak(track));
    const reductions = [...this.#engine.takeReductions()];
    this.#post({ kind: "levels", tracks, peaks, ...this.#levels.take(), reductions });
  }

  #newStore(id: string): SampleStore {
    const sound = this.#sounds.get(id);
    return new SampleStore(sound && firstFrameOf(sound));
  }

  #storeOf(id: string): SampleStore {
    let store = this.#stores.get(id);
    if (!store) {
      store = this.#newStore(id);
      this.#stores.set(id, store);
    }
    return store;
  }

  #missing(sound: MixSound, from: number, count: number): void {
    const late = this.#late.get(sound.id);
    if (late && late.from + late.count >= from - BLOCK && late.from <= from) {
      late.count = Math.max(late.count, from + count - late.from);
      late.now = true;
    } else {
      if (late) this.#flush(sound.id, late);
      this.#late.set(sound.id, { from, count, now: true });
    }
  }

  /** Says how long a sound was late once it is here again. */
  #reportLate(): void {
    for (const [id, late] of this.#late) {
      if (late.now) late.now = false;
      else this.#flush(id, late);
    }
  }

  #flush(id: string, late: Late): void {
    this.#late.delete(id);
    this.#post({
      kind: "late",
      id,
      ms: Math.round((late.count / MIX_RATE) * 1000),
      seconds: late.from / MIX_RATE,
    });
  }

  #stop(): void {
    for (const [id, late] of this.#late) this.#flush(id, late);
    this.#playing = undefined;
    this.#warming = undefined;
    this.#stores.clear();
    this.#run = -1;
  }

  #setPlan(plan: MixPlan): void {
    this.#engine.setPlan(plan);
    this.#sounds = new Map(plan.sounds.map((sound) => [sound.id, sound]));
    this.#tracks = plan.tracks.map(({ id }) => id);
  }

  /** Lets go of what was played, and of sounds that are no longer in the plan. */
  #tidy(at: number, rate: number): void {
    for (const [id, store] of this.#stores) {
      const sound = this.#sounds.get(id);
      if (!sound) {
        this.#stores.delete(id);
        continue;
      }
      const fileRate = store.rate;
      if (fileRate === undefined) continue;
      const frame = (at / MIX_RATE - sound.start + sound.offset) * fileRate;
      const keep = (KEEP_BEHIND * fileRate) / MIX_RATE;
      if (rate > 0) store.keepOnly(Math.floor(frame - keep), Number.POSITIVE_INFINITY);
      else store.keepOnly(Number.NEGATIVE_INFINITY, Math.ceil(frame + keep));
    }
  }
}
