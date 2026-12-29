import type { ProjectState } from "@animaquill/core";
import type { SceneStatus } from "@animaquill/render";
import { Emitter } from "../workbench/emitter.ts";
import { auditionPlan, lastMomentOf, type AuditionPlan, type AuditionTarget } from "./plan.ts";
import type { ScreenLink } from "./screen-link.ts";

/** What of the editor a player plays with: the sound, and the clock that comes with it. */
export interface AuditionSound {
  /** The clock of the sound, in the milliseconds of `performance.now`. */
  now(): number;
  /** Resolves once what code has to make first is made, or cannot be: then it stays quiet. */
  ready(plan: AuditionPlan, signal: AbortSignal): Promise<boolean>;
  play(plan: AuditionPlan, seconds: number, now: number): void;
  stop(): void;
}

export interface PlayerSnapshot {
  readonly playing: boolean;
  /** Code still makes the sound. */
  readonly waiting: boolean;
  /** Code did not make the sound. */
  readonly failed: boolean;
  /** The scene does not run, or not any more, and nothing moves: how it is doing. */
  readonly stopped?: SceneStatus | undefined;
}

const STILL: PlayerSnapshot = { playing: false, waiting: false, failed: false };

/** How a scene is that has no picture and is not going to get one by itself. */
const NOT_RUNNING: ReadonlySet<SceneStatus["state"]> = new Set([
  "stopped",
  "off",
  "too-new",
  "unsupported",
]);

/** What plays something on its own. Where it is in it has listeners of its own: it moves a lot. */
export interface AuditionPlayer {
  readonly target: AuditionTarget;
  readonly plan: AuditionPlan;
  readonly subscribe: (listener: () => void) => () => void;
  readonly getSnapshot: () => PlayerSnapshot;
  readonly subscribeTime: (listener: () => void) => () => void;
  readonly seconds: number;
  /**
   * `aside` is for what moves by itself as the pointer passes, not because people play it: whatever
   * else plays goes on. Only something without sound can.
   */
  play(aside?: boolean): void;
  pause(): void;
  toggle(): void;
  seek(seconds: number): void;
  /** Gives it a picture to show it on. Resolves to taking it away again. */
  attach(link: ScreenLink): () => void;
  /** How the scene is doing that it shows, as its picture says. */
  noteScene(status: SceneStatus): void;
  dispose(): void;
}

interface PlayerOptions {
  readonly target: AuditionTarget;
  readonly plan: AuditionPlan;
  readonly sound: AuditionSound;
  readonly loop: boolean;
  /** It is about to play for people: whatever else plays stops. */
  readonly starting: (player: AuditionPlayer) => void;
  readonly stopped: (player: AuditionPlayer) => void;
  readonly frames?: Pick<typeof globalThis, "requestAnimationFrame" | "cancelAnimationFrame">;
}

/** Closer to the end than this, playing starts over from the beginning. */
const AT_THE_END = 0.05;

class Player implements AuditionPlayer {
  readonly target: AuditionTarget;
  readonly plan: AuditionPlan;
  readonly #options: PlayerOptions;
  readonly #emitter = new Emitter();
  readonly #time = new Emitter();
  readonly #links = new Set<ScreenLink>();
  #snapshot = STILL;
  #seconds = 0;
  /** Where it was when the clock showed `at`, while it plays. */
  #since: { readonly seconds: number; readonly at: number } | undefined;
  #frame: number | undefined;
  #starting: AbortController | undefined;
  /** People play it, and what shows it is only about to come, as on a card. */
  #isAsked = false;

  constructor(options: PlayerOptions) {
    this.#options = options;
    this.target = options.target;
    this.plan = options.plan;
  }

  subscribe = this.#emitter.subscribe;
  getSnapshot = (): PlayerSnapshot => this.#snapshot;
  subscribeTime = this.#time.subscribe;

  get seconds(): number {
    return this.#seconds;
  }

  /** At the very end the last picture stays. */
  get #shown(): number {
    return Math.min(this.#seconds, lastMomentOf(this.plan));
  }

  attach(link: ScreenLink): () => void {
    this.#links.add(link);
    if (this.#isAsked) link.retry();
    this.#isAsked = false;
    link.show(this.#shown, this.#snapshot.playing, true);
    return () => this.#links.delete(link);
  }

  noteScene(status: SceneStatus): void {
    if (NOT_RUNNING.has(status.state)) {
      this.pause();
      this.#set({ ...STILL, stopped: status });
    } else if (this.#snapshot.stopped) this.#set({ ...this.#snapshot, stopped: undefined });
  }

  play(aside = false): void {
    if (this.#snapshot.playing || this.#starting) return;
    if (!aside) {
      this.#isAsked = this.#links.size === 0;
      // Where that is no use, it goes on saying why.
      if ([...this.#links].map((link) => link.retry()).includes(false)) return;
    }
    if (!aside || this.plan.hasSound) this.#options.starting(this);
    if (this.#seconds >= this.plan.seconds - AT_THE_END) this.#seconds = 0;
    const starting = new AbortController();
    this.#starting = starting;
    this.#set({ playing: false, waiting: true, failed: false });
    this.#options.sound.ready(this.plan, starting.signal).then(
      (made) => {
        if (starting.signal.aborted) return;
        this.#starting = undefined;
        if (made) this.#start();
        else this.#set({ ...STILL, failed: true });
      },
      () => {
        // Stopped before it was ready.
      },
    );
  }

  #start(): void {
    const { sound } = this.#options;
    const at = sound.now();
    this.#since = { seconds: this.#seconds, at };
    if (this.plan.hasSound) sound.play(this.plan, this.#seconds, at);
    this.#set({ playing: true, waiting: false, failed: false });
    this.#show(true);
    this.#next();
  }

  #next(): void {
    const { requestAnimationFrame: ask } = this.#options.frames ?? globalThis;
    this.#frame = ask(() => this.#tick());
  }

  #tick(): void {
    const since = this.#since;
    if (!since) return;
    const seconds = since.seconds + (this.#options.sound.now() - since.at) / 1000;
    if (seconds < this.plan.seconds) {
      // The clock of the sound can start a moment late.
      this.#seconds = Math.max(seconds, since.seconds);
      this.#show(false);
    } else if (this.#options.loop) {
      this.#seconds = 0;
      this.#start();
      return;
    } else {
      this.#seconds = this.plan.seconds;
      this.pause();
      return;
    }
    this.#next();
  }

  pause(): void {
    this.#starting?.abort();
    this.#starting = undefined;
    const was = this.#snapshot;
    if (!was.playing && !was.waiting) return;
    this.#isAsked = false;
    if (this.#frame !== undefined)
      (this.#options.frames ?? globalThis).cancelAnimationFrame(this.#frame);
    this.#frame = undefined;
    this.#since = undefined;
    // The sound is one for all players: without any of its own, it is that of another.
    if (was.playing && this.plan.hasSound) this.#options.sound.stop();
    this.#set(STILL);
    this.#show(true);
    this.#options.stopped(this);
  }

  toggle(): void {
    if (this.#snapshot.playing || this.#snapshot.waiting) this.pause();
    else this.play();
  }

  seek(seconds: number): void {
    const { playing } = this.#snapshot;
    this.#seconds = Math.min(Math.max(seconds, 0), this.plan.seconds);
    if (playing) {
      if (this.#frame !== undefined)
        (this.#options.frames ?? globalThis).cancelAnimationFrame(this.#frame);
      this.#start();
      return;
    }
    this.#show(true);
  }

  dispose(): void {
    this.pause();
    this.#links.clear();
  }

  #show(jump: boolean): void {
    for (const link of this.#links) link.show(this.#shown, this.#snapshot.playing, jump);
    this.#time.emit();
  }

  #set(snapshot: PlayerSnapshot): void {
    this.#snapshot = snapshot;
    this.#emitter.emit();
  }
}

export interface AuditionOptions {
  readonly state: () => ProjectState | undefined;
  readonly sound: AuditionSound;
  /** The timeline stops: only one thing plays at a time. */
  readonly quiet: () => void;
}

/**
 * Playing things of the project on their own, in the assets tab and in their details, without the
 * timeline and its playhead hearing of it. Only one of all of them plays at any time, apart from
 * what moves aside, see `AuditionPlayer.play`.
 */
export class Audition {
  readonly #options: AuditionOptions;
  #current: AuditionPlayer | undefined;

  constructor(options: AuditionOptions) {
    this.#options = options;
  }

  /** What plays now, if anything does. */
  get current(): AuditionPlayer | undefined {
    return this.#current;
  }

  /**
   * Nothing for what cannot play, such as a font. It is up to whoever asks to dispose of it. `state`
   * is for something that the project does not have yet: the project as it would be with it.
   */
  open(
    target: AuditionTarget,
    { loop = false, ...of }: { readonly loop?: boolean; readonly state?: ProjectState } = {},
  ): AuditionPlayer | undefined {
    const state = of.state ?? this.#options.state();
    const plan = state && auditionPlan(state, target);
    if (!plan) return undefined;
    return new Player({
      target,
      plan,
      loop,
      sound: this.#options.sound,
      starting: (player) => {
        if (this.#current !== player) this.#current?.pause();
        this.#options.quiet();
        this.#current = player;
      },
      stopped: (player) => {
        if (this.#current === player) this.#current = undefined;
      },
    });
  }

  /** Whatever plays stops, as when the timeline starts. */
  stop(): void {
    this.#current?.pause();
  }
}
