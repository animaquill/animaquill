/**
 * Opening a project, one step after the other: what it changes in, and from where, is in an order
 * that one place says, not in the order that the parts happen to start in.
 *
 * 1. `log`: the project is open from its log here (`ProjectSession.open`), and what this browser
 *    kept with it is taken up: the undo logs of AI tasks and batches of files (`UndoKeeper`). A
 *    project folder is waited for, until it is there.
 * 2. `folder`: the folder is compared with the project (`FolderSession.start`), and what changed in
 *    it while the editor was away comes in.
 * 3. `live`: it goes on as changes come.
 *
 * Nothing here touches the page.
 */
import type { ProjectStore } from "@animaquill/core";
import { Emitter } from "./emitter.ts";

export type OpeningStep = "log" | "folder" | "live";

export interface OpeningSnapshot {
  /** The project being opened, or open, by its key; undefined while none is. */
  readonly key: string | undefined;
  readonly step: OpeningStep | undefined;
}

export interface OpeningTiming {
  /** How long the folder is waited for, at most. */
  readonly folderMs: number;
  /** How long the undo logs are waited for, at most. */
  readonly undoMs: number;
}

export const OPENING_TIMING: OpeningTiming = { folderMs: 10_000, undoMs: 5000 };

export interface OpeningOptions {
  readonly session: {
    subscribe(listener: () => void): () => void;
    getSnapshot(): { readonly store?: ProjectStore | undefined; readonly key?: string | undefined };
  };
  /** Resolves once what this browser kept of the undo logs of `store` is taken up, see `UndoKeeper`. */
  readonly undoLoaded: (store: ProjectStore) => Promise<void>;
  /**
   * Whether the project of this key opens as a folder: then it waits for the folder to be there,
   * so that what changed in it comes in before the project is live.
   */
  readonly isFolder: (key: string) => boolean;
  readonly timing?: Partial<OpeningTiming> | undefined;
}

/** One opening of one project, which another one takes over from. */
interface Run {
  readonly store: ProjectStore;
  readonly key: string;
  step: OpeningStep;
  readonly over: AbortController;
  /** The folder is there, and starts with this, see `folder`; `done` hears what came of it. */
  folder:
    | { readonly start: () => Promise<void>; readonly done: (started: Promise<void>) => void }
    | undefined;
  readonly folderCame: Promise<void>;
  readonly folderComes: () => void;
}

const NOTHING: OpeningSnapshot = { key: undefined, step: undefined };

export class ProjectOpening {
  readonly #options: OpeningOptions;
  readonly #timing: OpeningTiming;
  readonly #emitter = new Emitter();
  #run: Run | undefined;
  /** Stores whose opening is over, or was given up on as another project opened. */
  readonly #done = new WeakSet<ProjectStore>();
  #snapshot: OpeningSnapshot = NOTHING;

  constructor(options: OpeningOptions) {
    this.#options = options;
    this.#timing = { ...OPENING_TIMING, ...options.timing };
    options.session.subscribe(() => this.#follow());
    this.#follow();
  }

  subscribe = this.#emitter.subscribe;
  getSnapshot = (): OpeningSnapshot => this.#snapshot;

  /** Whether `store` is open and live, see `OpeningStep`. */
  isLive(store: ProjectStore): boolean {
    const run = this.#run;
    return run?.store === store && run.step === "live";
  }

  /**
   * The step of the folder of `store`, which `start` does, in its turn; at once for a project that
   * is open already, as one that moved into a folder. Resolves once `start` did, or once the
   * project is not opening any more, which then does not start.
   */
  folder(store: ProjectStore, start: () => Promise<void>): Promise<void> {
    const run = this.#run;
    // Given up on, see `giveUp`: nothing of it starts.
    if (run?.store === store && run.over.signal.aborted) return Promise.resolve();
    if (run?.store !== store || run.folder || run.step !== "log") {
      // Gone before the folder came: nothing of it starts.
      if (this.#done.has(store) && this.#isGone(store)) return Promise.resolve();
      return start();
    }
    return new Promise<void>((resolve, reject) => {
      run.folder = { start, done: (started) => started.then(resolve, reject) };
      run.over.signal.addEventListener("abort", () => resolve(), { once: true });
      run.folderComes();
    });
  }

  /**
   * The open project is being left: whatever of its opening did not happen yet does not, also as
   * its parts close one by one before the project does. Its folder does not start.
   */
  giveUp(): void {
    const run = this.#run;
    if (!run || run.step === "live") return;
    run.over.abort();
    this.#done.add(run.store);
  }

  /** Whether `store` is not the open project any more. */
  #isGone(store: ProjectStore): boolean {
    return this.#options.session.getSnapshot().store !== store;
  }

  #follow(): void {
    const { store, key } = this.#options.session.getSnapshot();
    const before = this.#run;
    if (before && before.store === store && before.key === key) return;
    if (before) {
      before.over.abort();
      this.#done.add(before.store);
    }
    this.#run = undefined;
    if (!store || key === undefined) {
      this.#set(NOTHING);
      return;
    }
    let folderComes = () => {};
    const folderCame = new Promise<void>((resolve) => {
      folderComes = resolve;
    });
    const run: Run = {
      store,
      key,
      step: "log",
      over: new AbortController(),
      folder: undefined,
      folderCame,
      folderComes,
    };
    this.#run = run;
    this.#show(run);
    void this.#go(run);
  }

  #isOver(run: Run): boolean {
    return run.over.signal.aborted || this.#run !== run;
  }

  async #go(run: Run): Promise<void> {
    await this.#within(this.#options.undoLoaded(run.store), this.#timing.undoMs, run);
    if (this.#isOver(run)) return;
    // A folder is waited for, but not for ever: should it come after all, it starts as it comes,
    // see `folder`.
    if (this.#options.isFolder(run.key) && !run.folder) {
      const came = await this.#within(run.folderCame, this.#timing.folderMs, run);
      if (this.#isOver(run)) return;
      if (!came) console.warn("The folder of the project did not come: it opens without");
    }
    if (run.folder) {
      run.step = "folder";
      this.#show(run);
      await this.#startFolder(run.folder);
      if (this.#isOver(run)) return;
    }
    run.step = "live";
    this.#done.add(run.store);
    this.#show(run);
  }

  /** Starts the folder, and tells whoever attached it what came of that. */
  async #startFolder(folder: NonNullable<Run["folder"]>): Promise<void> {
    let started: Promise<void>;
    try {
      started = folder.start();
    } catch (error) {
      started = Promise.reject(error);
    }
    folder.done(started);
    // Where it failed, the project goes on all the same: whoever attached the folder hears why.
    await started.catch(() => {});
  }

  /**
   * Waits for `work`, whatever comes of it, but not longer than `ms`, nor once the opening is over.
   * Resolves to whether the work was over first.
   */
  async #within(work: Promise<unknown>, ms: number, run: Run): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const done = await Promise.race([
      work.then(
        () => true,
        () => true,
      ),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), ms);
      }),
      new Promise<boolean>((resolve) => {
        if (run.over.signal.aborted) resolve(false);
        else run.over.signal.addEventListener("abort", () => resolve(false), { once: true });
      }),
    ]);
    clearTimeout(timer);
    return done;
  }

  #show(run: Run): void {
    if (this.#run === run) this.#set({ key: run.key, step: run.step });
  }

  #set(snapshot: OpeningSnapshot): void {
    if (this.#snapshot.key === snapshot.key && this.#snapshot.step === snapshot.step) return;
    this.#snapshot = snapshot;
    this.#emitter.emit();
  }
}
