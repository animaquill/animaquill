import { sceneSourceOf, type ProjectState } from "@animaquill/core";
import { sceneKey } from "@animaquill/render";

/** A record of each window that runs scenes nobody knows to be fine yet, see `OpeningRecord`. */
const RECORD = "animaquill.opening.";
/** The lock a window holds for as long as it is there: a crash lets go of it as well. */
const LOCK = "animaquill.opening.";
/** The scenes of each project that wait for people or for other code, over reloads. */
const HELD = "animaquill.held-scenes.";
/** For how long the compositor has to go on answering before a scene that runs counts as fine. */
export const FINE_AFTER_MS = 10_000;
/** What nobody opened again for this long is of a project that is gone. */
const FORGET_AFTER_MS = 90 * 24 * 60 * 60 * 1000;
/** More than people have on the picture at once, and storage does not grow without end. */
const MAX_HELD = 200;

/** The scenes of a project, by id, that `held` has as they are now, see `sceneKey`. */
export function heldScenes(state: ProjectState, held: readonly string[]): readonly string[] {
  return held.flatMap((key) => {
    const scene = key.slice(0, key.lastIndexOf("@"));
    const now = sceneSourceOf(state, scene);
    return now && sceneKey(scene, now.revision) === key ? [scene] : [];
  });
}

/** What of `Storage` this needs. */
export type RecordStorage = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

export interface OpeningRecordOptions {
  readonly storage: RecordStorage;
  /** Without locks nobody can tell a window that crashed from one that is open: nothing is kept. */
  readonly locks: Pick<LockManager, "request" | "query"> | undefined;
  readonly window: string;
  readonly now?: () => number;
  /** The browser put this page away to save memory, without a word: no sign of a crash. */
  readonly discarded?: boolean;
}

interface Kept {
  readonly project: string;
  readonly scenes: readonly string[];
  readonly at: number;
}

const stringsOf = (value: unknown): readonly string[] =>
  Array.isArray(value) ? value.filter((each) => typeof each === "string") : [];

/**
 * Finds out which scenes took the page down with them, so that the next opening of the project does
 * not run them again. Before scenes run, the window writes down which; once the compositor went on
 * answering for a while, or the page goes away as pages do, it takes that back. A record whose
 * window is gone, which its lock says, is of a window that never got to do either. Another tab that
 * is open holds its lock, so what it runs right now says nothing.
 */
export class OpeningRecord {
  readonly #options: OpeningRecordOptions;
  readonly #now: () => number;
  /** Resolves to whether this window holds its lock. */
  #lock: Promise<boolean> | undefined;
  #locked = false;
  #project: string | undefined;
  /** Since when each scene runs that nobody knows to be fine yet. */
  readonly #running = new Map<string, number>();
  /** Scenes that ran here for long enough. */
  readonly #fine = new Set<string>();

  constructor(options: OpeningRecordOptions) {
    this.#options = options;
    this.#now = options.now ?? Date.now;
  }

  /**
   * A project is about to open here. Resolves to the scenes in it that must not run by themselves:
   * those that ran when a window with the project went down, now or in an opening before.
   */
  async open(project: string): Promise<readonly string[]> {
    this.gone();
    this.#project = project;
    if (!(await this.#hold())) return [];
    const dead = await this.#dead(project);
    const held = new Set(this.#heldOf(project));
    if (!this.#options.discarded) {
      for (const { scenes } of dead.values()) for (const scene of scenes) held.add(scene);
    }
    const all = [...held].slice(-MAX_HELD);
    this.#keepHeld(project, all);
    // Only once they are held: should this page go down right here, the next one still knows.
    for (const key of dead.keys()) this.#remove(key);
    return all;
  }

  /** Scenes are about to run. It is written before anybody tells the compositor. */
  starting(scenes: Iterable<string>): void {
    if (!this.#locked) return;
    let changed = false;
    for (const scene of scenes) {
      if (this.#fine.has(scene) || this.#running.has(scene)) continue;
      this.#running.set(scene, this.#now());
      changed = true;
    }
    if (changed) this.#write();
  }

  /** The compositor answers, so this page is well, and so is what has been running for a while. */
  answered(): void {
    if (this.#running.size === 0) return;
    const now = this.#now();
    let changed = false;
    for (const [scene, since] of this.#running) {
      if (now - since < FINE_AFTER_MS) continue;
      this.#running.delete(scene);
      this.#fine.add(scene);
      changed = true;
    }
    if (changed) this.#write();
  }

  /** Nothing runs here any more: the page or the compositor goes away as it should. */
  gone(): void {
    if (this.#running.size === 0) return;
    this.#running.clear();
    this.#write();
  }

  /** People run these again. Should that go wrong, the record of this window has them. */
  release(scenes: readonly string[]): void {
    if (this.#project === undefined || !this.#locked) return;
    const left = this.#heldOf(this.#project).filter((scene) => !scenes.includes(scene));
    this.#keepHeld(this.#project, left);
  }

  /** These took the compositor down, and wait again. */
  hold(scenes: readonly string[]): void {
    if (this.#project === undefined || !this.#locked) return;
    this.#keepHeld(this.#project, [...new Set([...this.#heldOf(this.#project), ...scenes])]);
  }

  #hold(): Promise<boolean> {
    const { locks, window } = this.#options;
    if (!locks) return Promise.resolve(false);
    this.#lock ??= new Promise((resolve) => {
      // Held until this page is gone, however it goes.
      locks
        .request(LOCK + window, () => {
          this.#locked = true;
          resolve(true);
          return new Promise(() => {});
        })
        .catch(() => resolve(false));
    });
    return this.#lock;
  }

  /** The records of a project whose windows are gone, by where they are kept. */
  async #dead(project: string): Promise<ReadonlyMap<string, Kept>> {
    // Read before the locks: a window that writes one has its lock by then.
    const records = new Map<string, Kept>();
    for (const key of this.#keys(RECORD)) {
      const kept = this.#read(key);
      if (kept?.project === project) records.set(key, kept);
      else if (!kept || this.#now() - kept.at > FORGET_AFTER_MS) this.#remove(key);
    }
    if (records.size === 0) return records;
    const query = await this.#options.locks?.query().catch(() => undefined);
    // Not knowing is no reason to hold anything back, nor to forget it.
    if (!query) return new Map();
    for (const { name } of query.held ?? []) {
      if (name?.startsWith(LOCK)) records.delete(RECORD + name.slice(LOCK.length));
    }
    return records;
  }

  #heldOf(project: string): readonly string[] {
    return this.#read(HELD + project)?.scenes ?? [];
  }

  #keepHeld(project: string, scenes: readonly string[]): void {
    const key = HELD + project;
    if (scenes.length === 0) this.#remove(key);
    else this.#put(key, { project, scenes, at: this.#now() });
  }

  #write(): void {
    const key = RECORD + this.#options.window;
    if (this.#project === undefined || this.#running.size === 0) this.#remove(key);
    else {
      const scenes = [...this.#running.keys()];
      this.#put(key, { project: this.#project, scenes, at: this.#now() });
    }
  }

  // Storage can be full or turned off, and then a project opens as it always did.

  #keys(prefix: string): readonly string[] {
    const { storage } = this.#options;
    try {
      const all = Array.from({ length: storage.length }, (_, index) => storage.key(index));
      return all.filter((key) => key !== null).filter((key) => key.startsWith(prefix));
    } catch {
      return [];
    }
  }

  #read(key: string): Kept | undefined {
    try {
      const value = JSON.parse(
        this.#options.storage.getItem(key) ?? "null",
      ) as Partial<Kept> | null;
      if (typeof value?.project !== "string") return undefined;
      const at = typeof value.at === "number" ? value.at : 0;
      return { project: value.project, scenes: stringsOf(value.scenes), at };
    } catch {
      return undefined;
    }
  }

  #put(key: string, kept: Kept): void {
    try {
      this.#options.storage.setItem(key, JSON.stringify(kept));
    } catch {
      // See above.
    }
  }

  #remove(key: string): void {
    try {
      this.#options.storage.removeItem(key);
    } catch {
      // See above.
    }
  }
}

/** The record of this page, where the browser has what it takes. */
export function pageOpeningRecord(): OpeningRecord | undefined {
  if (typeof document === "undefined" || typeof localStorage === "undefined") return undefined;
  const record = new OpeningRecord({
    storage: localStorage,
    locks: (navigator as Partial<Navigator>).locks,
    window: crypto.getRandomValues(new Uint32Array(4)).join("-"),
    discarded: (document as { wasDiscarded?: boolean }).wasDiscarded === true,
  });
  addEventListener("pagehide", () => record.gone());
  return record;
}
