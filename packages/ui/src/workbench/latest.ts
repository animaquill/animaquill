import {
  USER,
  isFileBatch,
  type LatestChange,
  type LatestUndoResult,
  type Origin,
  type Path,
  type ProjectStore,
  type UndoResult,
} from "@animaquill/core";
import { Emitter } from "./emitter.ts";

/** What undo or redo is about next. */
export type NextStep =
  | { readonly kind: "trial" }
  | { readonly kind: "own" | "ai"; readonly change: LatestChange }
  /** What people took back of AI's work from a card or a list, a step of their own. */
  | { readonly kind: "back"; readonly change: BackChange };

/** What people took back of an AI task on purpose. */
export interface BackChange {
  readonly origin: Origin;
  /** Stands for it in the history, as `LatestChange.step` does. */
  readonly step: number;
  /** Where it took something back. */
  readonly paths: readonly Path[];
}

/** One of those, as far as the way back needs it. */
interface Act extends BackChange {
  /** How many entries of the undo log it is: they come again one by one. */
  readonly entries: number;
  /** The step of the task it was taken out of, where it goes back to in the order. */
  readonly place: number;
}

/** A change to take next, and the origins it is the last of. */
interface Last {
  readonly change: LatestChange;
  readonly origins: readonly Origin[];
}

/** What went back with undo, the last at the end, as far as redo has to know. */
type Ahead =
  | { readonly kind: "trial" | "own" | "ai" }
  | { readonly kind: "back"; readonly origin: Origin; readonly entries: number };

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
  /** Does again what was taken back of an AI task last, see `UndoKeeper.takeBack`. */
  readonly again: (origin: Origin) => Promise<UndoResult | undefined>;
  /** What people had taken back of a task came again, or went once more: what shows it follows. */
  readonly followed: (origin: Origin) => void;
  /** People hear what came of a step of their own, where there is something to say. */
  readonly toldOwn: (result: UndoResult) => void;
  /** And that AI's work went back or came again, which they may not have had in mind. */
  readonly toldAi: (step: AiStep) => void;
}

/** What several steps came to that go as one. */
function together(results: readonly LatestUndoResult[]): LatestUndoResult | undefined {
  const [first] = results;
  if (!first?.ok || results.length === 1) return first;
  const went = results.flatMap((result) => (result.ok ? [result] : []));
  const obstacle = results
    .map((result) => (result.ok ? result.obstacle : result.error.obstacle))
    .find((each) => each !== undefined);
  return {
    ...first,
    revision: went.at(-1)?.revision ?? first.revision,
    patches: went.flatMap(({ patches }) => patches),
    kept: results.flatMap((result) => (result.ok ? result.kept : (result.error.conflicts ?? []))),
    ...(obstacle && { obstacle }),
  };
}

/**
 * Undo and redo as people press them: the last change goes back first, whether they made it or AI
 * did in this window, in the chat or from a tool on this computer. What came from the folder is not
 * among them, nor what another window did, which undoes its own.
 *
 * What people take back of AI's work on purpose, from its card or a list (`acting`), is a step of
 * their own: undo brings it again, to where it was in the order, so that the next press takes what
 * it was a part of as a whole, or what came between.
 */
export class LatestSteps {
  readonly #options: LatestStepsOptions;
  readonly #emitter = new Emitter();
  /** Counts up whenever a step that takes a moment is over. */
  #tick = 0;
  #store: ProjectStore | undefined;
  #unsubscribe: (() => void) | undefined;
  /** The AI tasks that changed the project in this window since it was opened, either way. */
  readonly #tasks = new Set<Origin>();
  #ahead: Ahead[] = [];
  /** What people took back on purpose and can bring again with undo, the last at the end. */
  #acts: Act[] = [];
  /** Steps that came again, and the one each belongs next to in the order. */
  readonly #places = new Map<number, number>();
  /** How many entries go with one that undo took back with others, by its step. */
  readonly #joined = new Map<number, number>();
  /**
   * The last step of each task as this window left it. Another window can take back or bring again
   * parts of it too, and then what was taken back here is not the last of it any more.
   */
  readonly #tops = new Map<Origin, number | undefined>();
  /** The task that this works on now, and the steps that made. */
  #mine: Origin | undefined;
  #made: number[] = [];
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
      this.#acts = [];
      this.#places.clear();
      this.#joined.clear();
      this.#tops.clear();
      this.#unsubscribe = store?.subscribe(() => this.#follow(store));
    };
    options.session.subscribe(follow);
    follow();
  }

  /** Says when a step that takes a moment is over: what comes next is only known then. */
  subscribe = this.#emitter.subscribe;
  getSnapshot = (): number => this.#tick;

  #follow({ change }: ProjectStore): void {
    if (!change || isFileBatch(change.origin)) return;
    const { origin, takesBack, step } = change;
    if (origin === USER) {
      // People went on from here: nothing is ahead of them any more.
      if (!takesBack) this.#ahead = [];
      return;
    }
    // Also what only went back or came again here, as of a task from before a reload.
    this.#tasks.add(origin);
    if (takesBack && this.#mine === origin) {
      this.#made.push(step);
      return;
    }
    if (this.#mine === origin) this.#made = [];
    this.#forgetActs(origin);
  }

  /** The log of a task went on without this: what is on top of it is something else now. */
  #forgetActs(origin: Origin): void {
    this.#acts = this.#acts.filter((act) => act.origin !== origin);
    this.#ahead = this.#ahead.filter((each) => each.kind !== "back" || each.origin !== origin);
  }

  get #origins(): readonly Origin[] {
    return [USER, ...this.#tasks];
  }

  #topOf(origin: Origin): number | undefined {
    return this.#store?.latestToUndo([origin])?.step;
  }

  readonly #placeOf = (step: number): number => this.#places.get(step) ?? step;

  /** Whether the log of a task is as this window left it. */
  readonly #isAsLeft = (origin: Origin): boolean =>
    this.#tops.has(origin) && this.#tops.get(origin) === this.#topOf(origin);

  /** The change to take back next, and of whose it is the last: what came again is not where it was. */
  #lastDone(): Last | undefined {
    let origins = this.#origins;
    let last: Last | undefined;
    for (;;) {
      const change = this.#store?.latestToUndo(origins);
      if (!change) return last;
      if (!last || this.#placeOf(change.step) > this.#placeOf(last.change.step)) {
        last = { change, origins };
      }
      if (!this.#places.has(change.step)) return last;
      origins = origins.filter((origin) => origin !== change.origin);
    }
  }

  /** The change to do again next. What people took back on purpose is not: undo brings that. */
  #lastUndone(): Last | undefined {
    let origins = this.#origins;
    for (;;) {
      const change = this.#store?.latestToRedo(origins);
      if (!change) return undefined;
      const { origin, step } = change;
      if (!this.#acts.some((act) => act.origin === origin && act.step === step)) {
        return { change, origins };
      }
      origins = origins.filter((each) => each !== origin);
    }
  }

  #next(
    direction: "undo" | "redo",
  ):
    | Exclude<NextStep, { kind: "own" | "ai" }>
    | (Last & { readonly kind: "own" | "ai" })
    | undefined {
    const { trials } = this.#options;
    const last = direction === "undo" ? this.#lastDone() : this.#lastUndone();
    const step = last && ({ kind: last.change.origin === USER ? "own" : "ai", ...last } as const);
    if (direction === "undo") {
      if (trials.undoesFirst) return { kind: "trial" };
      const act = this.#acts.findLast(({ origin }) => this.#isAsLeft(origin));
      if (act && !(last && this.#placeOf(last.change.step) > act.step)) {
        return { kind: "back", change: act };
      }
      return step ?? (trials.canUndo ? { kind: "trial" } : undefined);
    }
    // Going forward is the exact opposite of going back.
    const before = this.#ahead.at(-1);
    const again = this.#ahead.findLast((each) => each.kind === "back");
    const isBack =
      again !== undefined &&
      !trials.undoesFirst &&
      (again === before || (!step && !trials.canRedo)) &&
      this.#isAsLeft(again.origin);
    if (isBack) {
      const top = this.#store?.latestToUndo([again.origin]);
      if (top) {
        const paths = top.changes.map(({ patch }) => patch.path);
        return { kind: "back", change: { origin: top.origin, step: top.step, paths } };
      }
    }
    if (trials.redoesFirst && !(step?.kind === "ai" && before?.kind === "ai")) {
      return { kind: "trial" };
    }
    return step ?? (trials.canRedo ? { kind: "trial" } : undefined);
  }

  /** Whether a press does something. While a step is on its way, it waits for that. */
  can(direction: "undo" | "redo"): boolean {
    return this.#busy !== undefined || this.#next(direction) !== undefined;
  }

  /** What a press would do now. Undefined where there is nothing. */
  next(direction: "undo" | "redo"): NextStep | undefined {
    const next = this.#next(direction);
    return next?.kind === "own" || next?.kind === "ai"
      ? { kind: next.kind, change: next.change }
      : next;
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

  /**
   * Takes back some of an AI task, or does it again, because people asked for just that: `run` does
   * it, once what was pressed before is done.
   */
  async acting<Result extends UndoResult>(
    origin: Origin,
    direction: "undo" | "redo",
    run: () => Promise<Result | undefined>,
  ): Promise<Result | undefined> {
    while (this.#busy) await this.#busy;
    const work = this.#act(origin, direction, run);
    void this.#wait(work);
    return work;
  }

  async #act<Result extends UndoResult>(
    origin: Origin,
    direction: "undo" | "redo",
    run: () => Promise<Result | undefined>,
  ): Promise<Result | undefined> {
    const top = this.#topOf(origin);
    const { result, made } = await this.#working(origin, run);
    const step = made.at(-1);
    if (step === undefined) return result;
    if (direction === "redo") this.#forgetActs(origin);
    else {
      this.#ahead = this.#ahead.filter(({ kind }) => kind !== "back");
      this.#acts.push({
        origin,
        step,
        entries: made.length,
        place: top === undefined ? step : this.#placeOf(top),
        paths: result?.ok ? result.patches.map(({ path }) => path) : [],
      });
    }
    return result;
  }

  /** Runs what changes the log of a task, and says which steps that made. */
  async #working<Result>(
    origin: Origin,
    run: () => Promise<Result>,
  ): Promise<{ readonly result: Result; readonly made: readonly number[] }> {
    this.#mine = origin;
    this.#made = [];
    try {
      const result = await run();
      return { result, made: this.#made };
    } finally {
      this.#mine = undefined;
      this.#made = [];
      this.#tops.set(origin, this.#topOf(origin));
    }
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
      if (this.#busy !== done) return;
      this.#busy = undefined;
      this.#tick += 1;
      this.#emitter.emit();
    });
    return done;
  }

  #step(direction: "undo" | "redo"): Promise<void> | undefined {
    const store = this.#store;
    const next = this.#next(direction);
    if (!store || !next) return undefined;
    if (next.kind === "trial") {
      this.#passed(direction, "trial");
      this.#options.trials[direction]();
      return undefined;
    }
    if (next.kind === "back") {
      return direction === "undo" ? this.#bring(next.change) : this.#takeAgain(next.change);
    }
    const { origins } = next;
    if (next.kind === "own") {
      this.#passed(direction, "own");
      this.#options.toldOwn(
        direction === "undo" ? store.undoLatest(origins) : store.redoLatest(origins),
      );
      return undefined;
    }
    return this.#stepOfAi(direction, next.change, origins);
  }

  async #stepOfAi(
    direction: "undo" | "redo",
    change: LatestChange,
    origins: readonly Origin[],
  ): Promise<void> {
    const place = this.#placeOf(change.step);
    const parts = direction === "redo" ? (this.#joined.get(change.step) ?? 1) : undefined;
    const { result: went, made } = await this.#working(change.origin, async () => {
      const results: LatestUndoResult[] = [];
      const changes = [...change.changes];
      let wanted = origins;
      for (;;) {
        const result = await this.#options.takeBack(wanted, direction);
        if (!result) break;
        results.push(result);
        // What another window did meanwhile can have made another one the last.
        if (!result.ok || (result.origin ?? change.origin) !== change.origin) break;
        // What came again after it went on its own goes with what it was a part of.
        const more =
          parts === undefined
            ? this.#places.has(change.step)
              ? this.#store?.latestToUndo([change.origin])
              : undefined
            : results.length < parts
              ? this.#store?.latestToRedo([change.origin])
              : undefined;
        if (!more || (parts === undefined && this.#placeOf(more.step) !== place)) break;
        changes.push(...more.changes);
        wanted = [change.origin];
      }
      return { results, changes };
    });
    const result = together(went.results);
    if (!result) return;
    const { origin = change.origin } = result;
    if (origin === USER) {
      this.#passed(direction, "own");
      this.#options.toldOwn(result);
      return;
    }
    this.#acts = this.#acts.filter((act) => act.origin !== origin);
    if (result.ok) this.#passed(direction, "ai");
    const [first, ...others] = made;
    if (direction === "undo") {
      const last = others.at(-1);
      if (last !== undefined) this.#joined.set(last, made.length);
    } else if (first !== undefined) for (const step of others) this.#places.set(step, first);
    const isSame = origin === change.origin;
    this.#options.toldAi({
      direction,
      change: isSame ? { ...change, changes: went.changes } : { ...change, origin, changes: [] },
      result,
    });
  }

  /** Brings again what people took back on purpose, to where it was in the order. */
  async #bring({ origin }: BackChange): Promise<void> {
    const act = this.#acts.findLast((each) => each.origin === origin);
    if (!act) return;
    const { result: results, made } = await this.#working(origin, async () => {
      const all: UndoResult[] = [];
      while (all.length < act.entries) {
        const result = await this.#options.again(origin);
        if (!result) break;
        all.push(result);
        if (!result.ok) break;
      }
      return all;
    });
    const result = together(results);
    if (!result) return;
    this.#acts = this.#acts.filter((each) => each !== act);
    for (const step of made) this.#places.set(step, act.place);
    if (made.length > 0) this.#ahead.push({ kind: "back", origin, entries: made.length });
    this.#options.followed(origin);
    this.#options.toldOwn(result);
  }

  /** And takes that back once more. */
  async #takeAgain({ origin, step, paths }: BackChange): Promise<void> {
    const at = this.#ahead.findLastIndex((each) => each.kind === "back" && each.origin === origin);
    const back = this.#ahead[at];
    if (back?.kind !== "back") return;
    this.#ahead.splice(at, 1);
    const place = this.#placeOf(step);
    const { result: results, made } = await this.#working(origin, async () => {
      const all: LatestUndoResult[] = [];
      while (all.length < back.entries) {
        const result = await this.#options.takeBack([origin], "undo");
        if (!result) break;
        all.push(result);
        if (!result.ok) break;
      }
      return all;
    });
    const result = together(results);
    if (!result) return;
    const last = made.at(-1);
    if (last !== undefined) {
      this.#acts.push({ origin, step: last, entries: made.length, place, paths });
    }
    this.#options.followed(origin);
    this.#options.toldOwn(result);
  }

  #passed(direction: "undo" | "redo", kind: "trial" | "own" | "ai"): void {
    if (direction === "undo") {
      this.#ahead.push({ kind });
      return;
    }
    const at = this.#ahead.findLastIndex((each) => each.kind === kind);
    if (at >= 0) this.#ahead.splice(at, 1);
  }

  destroy(): void {
    this.#unsubscribe?.();
  }
}
