import {
  USER,
  isFileBatch,
  type LatestChange,
  type LatestUndoResult,
  type Origin,
  type ProjectStore,
  type UndoResult,
} from "@animaquill/core";

/** What undo or redo is about next. */
export type NextStep =
  { readonly kind: "trial" } | { readonly kind: "own" | "ai"; readonly change: LatestChange };

/** What an AI task took back or did again, for people to hear of, see `LatestSteps`. */
export interface AiStep {
  readonly direction: "undo" | "redo";
  readonly change: LatestChange;
  readonly result: LatestUndoResult;
}

export interface LatestStepsOptions {
  readonly session: {
    subscribe(listener: () => void): () => void;
    getSnapshot(): { readonly store?: ProjectStore | undefined };
  };
  /** What people try out and did not save, which goes back in the order they worked in. */
  readonly trials: {
    readonly undoesFirst: boolean;
    readonly redoesFirst: boolean;
    readonly canUndo: boolean;
    readonly canRedo: boolean;
    undo(): void;
    redo(): void;
  };
  /** Takes back the last change of an AI task with all windows in turn, see `UndoKeeper`. */
  readonly takeBack: (
    origins: readonly Origin[],
    direction: "undo" | "redo",
  ) => Promise<LatestUndoResult | undefined>;
  /** People hear what came of a step of their own, where there is something to say. */
  readonly toldOwn: (result: UndoResult) => void;
  /** And that AI's work went back or came again, which they may not have had in mind. */
  readonly toldAi: (step: AiStep) => void;
}

/**
 * Undo and redo as people press them: the last change goes back first, whether they made it or AI
 * did in this window, in the chat or from a tool on this computer. What came from the folder is not
 * among them, nor what another window did, which undoes its own.
 */
export class LatestSteps {
  readonly #options: LatestStepsOptions;
  #store: ProjectStore | undefined;
  #unsubscribe: (() => void) | undefined;
  /** The AI tasks that changed the project in this window since it was opened. */
  readonly #tasks = new Set<Origin>();
  /** What undo took back, the last at the end, as far as redo has to know. */
  #ahead: NextStep["kind"][] = [];
  /** A step of AI on its way, which the next press waits for. */
  #busy: Promise<unknown> | undefined;

  constructor(options: LatestStepsOptions) {
    this.#options = options;
    const follow = () => {
      const { store } = options.session.getSnapshot();
      if (store === this.#store) return;
      this.#unsubscribe?.();
      this.#store = store;
      this.#tasks.clear();
      this.#ahead = [];
      this.#unsubscribe = store?.subscribe(() => {
        const { change } = store;
        if (!change || change.takesBack || change.origin === USER) return;
        if (!isFileBatch(change.origin)) this.#tasks.add(change.origin);
      });
    };
    options.session.subscribe(follow);
    follow();
  }

  get #origins(): readonly Origin[] {
    return [USER, ...this.#tasks];
  }

  /** What a press would do now. Undefined where there is nothing. */
  next(direction: "undo" | "redo"): NextStep | undefined {
    const { trials } = this.#options;
    const change =
      direction === "undo"
        ? this.#store?.latestToUndo(this.#origins)
        : this.#store?.latestToRedo(this.#origins);
    const step = change && ({ kind: change.origin === USER ? "own" : "ai", change } as const);
    const isTrial =
      direction === "undo"
        ? trials.undoesFirst
        : // Going forward is the exact opposite of going back.
          trials.redoesFirst && !(step?.kind === "ai" && this.#ahead.at(-1) === "ai");
    if (isTrial) return { kind: "trial" };
    if (step) return step;
    const canTry = direction === "undo" ? trials.canUndo : trials.canRedo;
    return canTry ? { kind: "trial" } : undefined;
  }

  /**
   * Takes the last step back, or does it again. One of the person's own goes at once; one of AI
   * takes a moment, and what is pressed meanwhile comes after it.
   */
  go(direction: "undo" | "redo"): Promise<void> | undefined {
    if (this.#busy) return this.#wait(this.#busy.then(() => this.#step(direction)));
    const work = this.#step(direction);
    return work && this.#wait(work);
  }

  /** Resolves once what was pressed is done. For tests. */
  async settled(): Promise<void> {
    while (this.#busy) await this.#busy;
  }

  #wait(work: Promise<unknown>): Promise<void> {
    const done = work.then(
      () => {},
      (error: unknown) => console.warn("A step could not be taken back", error),
    );
    this.#busy = done;
    void done.then(() => {
      if (this.#busy === done) this.#busy = undefined;
    });
    return done;
  }

  #step(direction: "undo" | "redo"): Promise<void> | undefined {
    const store = this.#store;
    const next = this.next(direction);
    if (!store || !next) return undefined;
    if (next.kind === "trial") {
      this.#passed(direction, "trial");
      this.#options.trials[direction]();
      return undefined;
    }
    if (next.kind === "own") {
      this.#passed(direction, "own");
      const origins = this.#origins;
      this.#options.toldOwn(
        direction === "undo" ? store.undoLatest(origins) : store.redoLatest(origins),
      );
      return undefined;
    }
    const { change } = next;
    return this.#options.takeBack(this.#origins, direction).then((result) => {
      if (!result) return;
      const { origin = change.origin } = result;
      // What another window did meanwhile can have made another one the last.
      if (origin === USER) {
        this.#passed(direction, "own");
        this.#options.toldOwn(result);
        return;
      }
      if (result.ok) this.#passed(direction, "ai");
      const isSame = origin === change.origin;
      this.#options.toldAi({
        direction,
        change: isSame ? change : { ...change, origin, changes: [] },
        result,
      });
    });
  }

  #passed(direction: "undo" | "redo", kind: NextStep["kind"]): void {
    if (direction === "undo") {
      this.#ahead.push(kind);
      return;
    }
    const at = this.#ahead.lastIndexOf(kind);
    if (at >= 0) this.#ahead.splice(at, 1);
  }

  destroy(): void {
    this.#unsubscribe?.();
  }
}
