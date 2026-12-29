import type { ScenePhase, SceneProblem } from "@animaquill/scene";
import { Strikes, WATCHDOG_RULES } from "@animaquill/scene";
import { hungKey, isHung, sceneKey, type SceneStatus, type SceneVersion } from "@animaquill/render";
import { Emitter } from "../workbench/emitter.ts";
import type { OpeningRecord } from "./opening-record.ts";
import { CompositorProcess } from "./process.ts";

/** So many times within this long the graphics card may go away before the preview stays off. */
const LOSSES = { most: 5, withinMs: 60_000 };

/** How long opening scenes one by one waits for the first picture of one before the next. */
const ONE_AT_MOST_MS = 20_000;

/**
 * How long the scenes of a new compositor may take to show, from its hello on, before the rest of
 * the editor stops waiting for them, see `PreviewStatus.isComingUp`. One that waits for a file can
 * go on opening for ever.
 */
export const COMING_UP_AT_MOST_MS = 20_000;

/** How the preview is doing as a whole. */
export type CompositorState =
  /** It answers, as far as anybody knows. */
  | "running"
  /** It stopped answering, and it gets started again by itself. */
  | "restarting"
  /** It keeps hanging, so it stays off until somebody says otherwise. */
  | "stopped"
  /** The graphics card goes away time and again. It stays off until somebody says otherwise. */
  | "graphics-stopped"
  /**
   * It never came up. Another one on the same site would not either for a while: a process that
   * hung can stay for minutes after its frame is gone, see `OriginPool`. A new page gets a new one.
   */
  | "unreachable";

export interface Trying {
  readonly scene: string;
  /** Counted from 1. */
  readonly index: number;
  readonly count: number;
}

export interface PreviewSnapshot {
  readonly compositor: CompositorState;
  /** Goes up when the compositor has to start again. A new frame is what gets rid of a hung one. */
  readonly generation: number;
  /** False after somebody asked for a preview without scenes, to get out of one that takes it down. */
  readonly runScenes: boolean;
  /**
   * Scenes that do not run in this state of their code, see `SceneSetup.skip`: the page went down
   * with them when the project was open last. Every compositor gets it, also those nobody sees.
   */
  readonly skip: readonly string[];
  /** Which scene opens now, while they open one by one, see `openOneByOne`. */
  readonly trying: Trying | undefined;
  /** How scenes are doing, by clip, as far as there is anything to say. */
  readonly scenes: ReadonlyMap<string, SceneStatus>;
}

export interface PreviewMessages {
  /**
   * Something was wrong with what a scene did, in this state of it. `first` says that nobody heard
   * of this state having problems yet, which is all that is worth interrupting people for.
   */
  problem(clip: string, revision: string, problem: SceneProblem, first: boolean): void;
  /** How a scene that stopped for good is doing now, or undefined when it no longer is. */
  stopped(clip: string, status: SceneStatus | undefined): void;
  /** The state of the project the scenes are in now, by clip. Older problems are over. */
  revisions(revisions: ReadonlyMap<string, string>): void;
  /** The preview hung and starts again by itself. */
  restarted(): void;
  /** How a scene is doing, whatever it is. */
  scene?(clip: string, status: SceneStatus): void;
  /** What a scene went without is there now: fonts by family, libraries by id. */
  arrived?(revision: string, names: readonly string[]): void;
  /** A scene ran its code as it is at this revision: it got ready, said something, or failed. */
  ran?(scene: string, revision: string): void;
}

/**
 * How far a new compositor is: its page loads, it is there and has yet to say which scenes it opens,
 * or it opens them. Nothing once that is over, and where there is none.
 */
type Coming = "loading" | "there" | "opening";

/** Nobody needs to hear about scenes that are fine. */
const isWorthSaying = ({ state }: SceneStatus) => state !== "ready" && state !== "closed";

/**
 * What people should know about the preview. Panels come and go, and this stays: hangs in a row only
 * mean something when something remembers them.
 */
export class PreviewStatus {
  /** What the compositor of the preview shares with all others of the page. */
  readonly process = new CompositorProcess();
  readonly #emitter = new Emitter();
  readonly #messages: PreviewMessages;
  readonly #record: OpeningRecord | undefined;
  /** The state of each clip people heard of problems in. A new start of a scene starts it over. */
  readonly #told = new Map<string, string>();
  /** Where scenes must not run any more, which only ends with this page. */
  readonly #retired = new Set<string>();
  /**
   * Scenes that hung or did harm in this page, by `hungKey`, see `isHung`: what makes pictures by
   * itself runs none of them again.
   */
  readonly #hung = new Map<string, SceneStatus>();
  /** What people run once more, see `retryHung`. */
  readonly #retried = new Set<string>();
  /** The clips with the scene that opens now, see `openOneByOne`. */
  #opening: readonly string[] = [];
  #strikes = new Strikes(WATCHDOG_RULES.strikes, WATCHDOG_RULES.forgiveAfterMs);
  /** When the graphics card went away of late. Counted on their own: no scene is to blame. */
  #losses: readonly number[] = [];
  #coming: Coming | undefined;
  #comingLimit: ReturnType<typeof setTimeout> | undefined;
  #snapshot: PreviewSnapshot = {
    compositor: "running",
    generation: 0,
    runScenes: true,
    skip: [],
    trying: undefined,
    scenes: new Map(),
  };

  constructor(messages: PreviewMessages, record?: OpeningRecord) {
    this.#messages = messages;
    this.#record = record;
  }

  subscribe = this.#emitter.subscribe;
  getSnapshot = (): PreviewSnapshot => this.#snapshot;

  #set(changes: Partial<PreviewSnapshot>): void {
    this.#snapshot = { ...this.#snapshot, ...changes };
    if (this.#coming === "opening" && !this.#isOpening) this.#comeTo(undefined);
    this.#emitter.emit();
  }

  /**
   * Whether the preview is still on its way to its first picture. Until then, whatever has time
   * gives way: small pictures run the same scenes a second time, and take the network and the
   * processor away from it. That goes for a new compositor only. Scenes that people move to later
   * open next to everything else, as they always did.
   */
  get isComingUp(): boolean {
    return this.#coming !== undefined;
  }

  /** Whether a scene has no picture yet, and one is on its way. */
  get #isOpening(): boolean {
    const { scenes } = this.#snapshot;
    return [...scenes.values()].some(({ state }) => state === "opening" || state === "retrying");
  }

  #comeTo(coming: Coming | undefined): void {
    clearTimeout(this.#comingLimit);
    this.#coming = coming;
  }

  /** Who waits for the preview hears that it is there, or not going to be. */
  #stopComing = (): void => {
    if (!this.#coming) return;
    this.#comeTo(undefined);
    this.#emitter.emit();
  };

  /** A page for another compositor is there. How long that has to load is up to its watch. */
  noteComing(): void {
    this.#comeTo("loading");
  }

  /** The compositor says hello, also again, when its page loaded for a second time. */
  noteHello(): void {
    this.#comeTo("there");
    this.#comingLimit = setTimeout(this.#stopComing, COMING_UP_AT_MOST_MS);
  }

  /** It has its first plan, and said of each scene that it opens for it. */
  noteAnswered(): void {
    if (this.#coming !== "there") return;
    this.#coming = "opening";
    if (!this.#isOpening) this.#stopComing();
  }

  /**
   * A project is about to open: finds out which of its scenes took the page down the last time.
   * Has to be over before anything of the project shows, or they would run again.
   */
  async opening(project: string, { runScenes }: { readonly runScenes: boolean }): Promise<void> {
    const skip = (await this.#record?.open(project)) ?? [];
    this.#set({ runScenes, skip, trying: undefined });
  }

  /** The compositor is about to run these, see `OpeningRecord.starting`. */
  noteStarting(scenes: Iterable<string>): void {
    this.#record?.starting(scenes);
  }

  /** The compositor of the preview goes, and what ran in it. */
  noteGone(): void {
    this.#record?.gone();
    this.#stopComing();
  }

  /** Runs scenes of `skip` again, all at once. */
  openAll(): void {
    const { skip } = this.#snapshot;
    this.#record?.release(skip);
    this.#set({ skip: [], trying: undefined });
  }

  /**
   * Runs scenes of `skip` again, each once the one before shows something or is not going to. One
   * that hangs stops by itself, as any scene does. One that takes the compositor along waits again.
   * `show` takes the playhead to a scene, as only those near it run, and returns the clip with it.
   */
  async openOneByOne(
    scenes: readonly string[],
    show: (scene: string) => string | undefined,
  ): Promise<void> {
    if (this.#snapshot.trying) return;
    for (const [at, scene] of scenes.entries()) {
      // One that took the compositor along: the next one runs in the new one, which says how
      // scenes are before it answers for the first time.
      // oxlint-disable-next-line no-await-in-loop -- one after the other is what this is for
      await this.#until(() => this.#snapshot.compositor !== "restarting");
      if (this.#snapshot.compositor !== "running") break;
      // Somebody opened it meanwhile, or another project.
      if (!this.#snapshot.skip.includes(scene)) return;
      const trying = { scene, index: at + 1, count: scenes.length };
      const shown = show(scene);
      const waiting = shown === undefined ? [] : [shown];
      const opening = new Map(this.#snapshot.scenes);
      for (const clip of waiting) opening.set(clip, { state: "opening" });
      this.#record?.release([scene]);
      const skip = this.#snapshot.skip.filter((each) => each !== scene);
      this.#opening = waiting;
      this.#set({ skip, trying, scenes: opening });
      // oxlint-disable-next-line no-await-in-loop -- one after the other is what this is for
      await this.#until(() => this.#snapshot.trying !== trying || this.#areOver(waiting));
      if (this.#snapshot.trying !== trying && this.#snapshot.trying !== undefined) return;
    }
    this.#set({ trying: undefined });
  }

  /** Whether none of the clips is on its way to a picture any more. */
  #areOver(clips: readonly string[]): boolean {
    return clips.every((clip) => {
      const state = this.#snapshot.scenes.get(clip)?.state;
      return state !== "opening" && state !== "retrying" && state !== "off";
    });
  }

  #until(isSo: () => boolean): Promise<void> {
    return new Promise((resolve) => {
      if (isSo()) {
        resolve();
        return;
      }
      const done = () => {
        clearTimeout(timer);
        stop();
        resolve();
      };
      const timer = setTimeout(done, ONE_AT_MOST_MS);
      const stop = this.#emitter.subscribe(() => {
        if (isSo()) done();
      });
    });
  }

  /** It answers. That alone proves little, see `Strikes`. */
  worked(): void {
    this.#record?.answered();
    this.#strikes.worked(performance.now());
    if (this.#snapshot.compositor !== "running") this.#set({ compositor: "running" });
  }

  /** It stopped answering. A new one gets all scenes to start over, so it knows nothing of them. */
  hung(phase: ScenePhase = "running"): void {
    this.#noteHung(phase);
    // Those that nobody sees gave way by now, for what they do to be done again. Now everything else
    // in there goes too, before the page gets a new one.
    if (phase !== "hello") this.process.hangs();
  }

  #noteHung(phase: ScenePhase): void {
    const { generation, trying, skip } = this.#snapshot;
    if (trying && phase !== "hello") {
      // Known to be the one, so the others need not suffer for it.
      this.#record?.hold([trying.scene]);
      this.#set({
        compositor: "restarting",
        generation: generation + 1,
        skip: [...skip, trying.scene],
        trying: undefined,
        scenes: new Map(),
      });
      this.#messages.restarted();
    } else if (phase === "hello") {
      this.#set({ compositor: "unreachable", trying: undefined, scenes: new Map() });
    } else if (this.#strikes.hung(performance.now())) {
      this.#set({ compositor: "restarting", generation: generation + 1, scenes: new Map() });
      this.#messages.restarted();
    } else this.#set({ compositor: "stopped", scenes: new Map() });
  }

  /**
   * The graphics card went away with all the compositor had. Another one takes its place at once,
   * and people see the picture blink: it is not a hang, nothing is told, and no scene is held back
   * for it. A scene that just opens, see `openOneByOne`, goes on to do so in the new one.
   */
  lostGraphics(): void {
    const { generation } = this.#snapshot;
    const now = performance.now();
    // By the clock and not by its answers: behind another tab nobody asks it for hours.
    this.#losses = [...this.#losses.filter((at) => now - at < LOSSES.withinMs), now];
    if (this.#losses.length < LOSSES.most) {
      this.#set({ generation: generation + 1, scenes: this.#stillOpening });
    } else this.#set({ compositor: "graphics-stopped", scenes: new Map() });
  }

  /** Somebody asked for it, which starts the count over. */
  restart({ runScenes = this.#snapshot.runScenes } = {}): void {
    this.#strikes = new Strikes(WATCHDOG_RULES.strikes, WATCHDOG_RULES.forgiveAfterMs);
    this.#losses = [];
    const { generation } = this.#snapshot;
    this.#set({ compositor: "running", generation: generation + 1, runScenes, scenes: new Map() });
  }

  noteScene(clip: string, status: SceneStatus): void {
    if (status.state === "opening") this.#told.delete(clip);
    this.#messages.scene?.(clip, status);
    this.#messages.stopped(clip, status.state === "stopped" ? status : undefined);
    const scenes = new Map(this.#snapshot.scenes);
    if (isWorthSaying(status)) scenes.set(clip, status);
    else if (!scenes.delete(clip)) return;
    this.#set({ scenes });
  }

  /**
   * The compositor started again and knows nothing of what it said before. The scene that people
   * just had opened is still on its way: they can be quicker than the first compositor is there.
   */
  forgetScenes(): void {
    if (this.#snapshot.scenes.size === 0) return;
    this.#set({ scenes: this.#stillOpening });
  }

  /** What there is to say of scenes when a compositor starts over. */
  get #stillOpening(): ReadonlyMap<string, SceneStatus> {
    const opening = this.#snapshot.trying ? this.#opening : [];
    return new Map(opening.map((clip) => [clip, { state: "opening" }] as const));
  }

  /** What a new compositor has to stay away from, because it cannot know. */
  get retiredOrigins(): readonly string[] {
    return [...this.#retired];
  }

  noteRetired(origin: string): void {
    this.#retired.add(origin);
  }

  /** What compositors that nobody asked for start with, see `SceneSetup.hung`. */
  get hungScenes(): ReadonlyMap<string, SceneStatus> {
    return new Map(this.#hung);
  }

  /**
   * How it went with a scene that ran somewhere in this page. One that stopped by itself, and not
   * next to one that hung, is remembered, and forgotten when people ran it once more and it is fine.
   */
  noteOutcome(scene: SceneVersion, status: SceneStatus): void {
    const key = hungKey(scene);
    if (isHung(status)) {
      this.#hung.set(key, status);
      this.#retried.delete(key);
    } else if (status.state === "ready" && this.#retried.delete(key) && this.#hung.delete(key)) {
      this.#emitter.emit();
    }
  }

  /**
   * People run it once more, wherever that is. Until it is fine there nothing else runs it by itself:
   * they may be gone before it hangs again, and then nobody hears of that.
   */
  retryHung(scene: SceneVersion): void {
    this.#retried.add(hungKey(scene));
  }

  /** Why a scene runs nowhere for now, if so: none do, or it took the page down before. */
  heldBack({ scene, revision }: SceneVersion): "off" | "held" | undefined {
    const { runScenes, skip } = this.#snapshot;
    if (!runScenes) return "off";
    return skip.includes(sceneKey(scene, revision)) ? "held" : undefined;
  }

  /**
   * Whether a scene runs where nobody asked for it, such as under a pointer that rests on its card.
   * One that hung or did harm before does not.
   */
  runsByItself(scene: SceneVersion): boolean {
    return !this.heldBack(scene) && !this.#hung.has(hungKey(scene));
  }

  noteProblem(clip: string, revision: string, problem: SceneProblem): void {
    // The same code fails the same way in every clip that shows it: said once for all of them.
    const first = ![...this.#told.values()].includes(revision);
    this.#told.set(clip, revision);
    this.#messages.problem(clip, revision, problem, first);
  }

  /** Something a scene went without is there, see `PreviewMessages.arrived`. */
  noteArrived(revision: string, names: readonly string[]): void {
    this.#messages.arrived?.(revision, names);
  }

  /** What code of a scene ran, see `PreviewMessages.ran`. */
  noteRan(scene: string, revision: string): void {
    this.#messages.ran?.(scene, revision);
  }

  /** A new plan. Nothing else says that a scene changed: it takes over without opening again. */
  noteRevisions(revisions: ReadonlyMap<string, string>): void {
    this.#messages.revisions(revisions);
  }
}
