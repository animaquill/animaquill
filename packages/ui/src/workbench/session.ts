import { ProjectStore, mergeUpdates, startingFiles } from "@animaquill/core";
import {
  shortDescription,
  type ProjectAddress,
  type ProjectLibrary,
  type ProjectLog,
  type ProjectSummary,
  type UpdateAuthor,
} from "@animaquill/host";
import { CURRENT_FORMAT_VERSION, createProject, type NewProject } from "@animaquill/schema";
import { Emitter } from "./emitter.ts";

/**
 * A log this long is merged when the project opens. Not while people work: on a big project merging
 * takes the page away for a third of a second, and a long log costs next to nothing.
 */
const COMPACT_AFTER = 200;
/** How long to wait before trying again when saving failed and nothing else happens. */
const RETRY_AFTER_MS = 5000;

/** Nothing is known of what the log has noted yet. */
const UNKNOWN: unique symbol = Symbol("unknown");

export type SaveState = "saved" | "saving" | "failed";

/** What sessions opened their stores as, see `SessionSnapshot.key`. */
const keys = new WeakMap<ProjectStore, string>();

/**
 * What this browser keeps the project of a store by, see `SessionSnapshot.key`: everything that is
 * kept of a project in this browser goes by it, never by the id of the project. It stays with the
 * store, also while another project opens. A store that no session opened is kept by its id.
 */
export const projectKeyOf = (store: ProjectStore): string =>
  keys.get(store) ?? store.getState().manifest.id;

export interface SessionSnapshot {
  readonly store?: ProjectStore;
  /**
   * What this browser keeps the open project by: its log, and everything else this browser has of
   * it, such as what is being tried. For a project in a folder the number of the folder, see
   * `FolderRecord.id`, as copies of a folder have the same project id; for a project in the browser
   * its id.
   */
  readonly key?: string;
  readonly save: SaveState;
}

export interface SessionOptions {
  /** For tests: how long a log gets before it is made shorter when the project opens. */
  readonly compactAfter?: number;
  /** Hears of a project before it opens, by its key. Nothing of it shows until this resolves. */
  readonly beforeOpen?: (key: string) => Promise<void>;
  /** The files a new project starts with, see `startingFiles`, as people set it up. */
  readonly startingFiles?: () => Readonly<Record<string, string>>;
  /** What this window calls who made a change, for the other windows, see `UpdateAuthor`. */
  readonly authorOf?: (origin: string) => Pick<UpdateAuthor, "name" | "kind"> | undefined;
}

/** A change that is not in the log yet, and who made it. */
interface Unsaved {
  readonly update: Uint8Array;
  readonly by: UpdateAuthor;
}

export interface SessionMessages {
  createFailed(): void;
  notFound(): void;
  openFailed(): void;
  tooNew(): void;
  damaged(): void;
  saveFailed(): void;
  saveRecovered(): void;
}

/**
 * The project that is open, and keeping it safe. Every change goes to the host at once. A change
 * that cannot be saved stays here and is tried again, so nothing is lost as long as the page is
 * open, and people are told.
 */
export class ProjectSession {
  readonly #projects: ProjectLibrary;
  readonly #address: ProjectAddress;
  readonly #messages: SessionMessages;
  readonly #emitter = new Emitter();
  readonly #options: SessionOptions;
  #snapshot: SessionSnapshot = { save: "saved" };
  #log: ProjectLog | undefined;
  /** What the log was last told the project says about itself, see `#describe`. */
  #described: string | undefined | typeof UNKNOWN = UNKNOWN;
  #stop: (() => void)[] = [];
  /** Writing happens one step at a time, in order. */
  #queue: Promise<void> = Promise.resolve();
  /** Changes that are not in the log yet, oldest first, with who made each. */
  #unsaved: Unsaved[] = [];
  #retry: ReturnType<typeof setTimeout> | undefined;
  #catchingUp = false;
  #readAgain = false;

  constructor(
    projects: ProjectLibrary,
    address: ProjectAddress,
    messages: SessionMessages,
    options: SessionOptions = {},
  ) {
    this.#projects = projects;
    this.#address = address;
    this.#messages = messages;
    this.#options = options;
  }

  subscribe = this.#emitter.subscribe;
  getSnapshot = (): SessionSnapshot => this.#snapshot;

  get store(): ProjectStore | undefined {
    return this.#snapshot.store;
  }

  /** See `SessionSnapshot.key`. */
  get key(): string | undefined {
    return this.#snapshot.key;
  }

  /** Whether closing the page now would lose something. */
  get hasUnsavedChanges(): boolean {
    return this.#snapshot.save !== "saved";
  }

  /** Saves whatever is still waiting. Resolves to whether everything is saved now. */
  async trySave(): Promise<boolean> {
    this.#enqueue(() => this.#flush());
    await this.#idle();
    return !this.hasUnsavedChanges;
  }

  /**
   * Takes in everything the log has that the project does not have yet, such as what another window
   * wrote just before it let go of the project folder, and has not arrived here. Resolves once it is
   * in: whoever writes the folder next has to have it, or would take it for a change from outside.
   * Rejects when the log cannot be read, and then that cannot be known.
   */
  readLog(): Promise<void> {
    const log = this.#log;
    const { store } = this.#snapshot;
    if (!log || !store) return Promise.reject(new Error("No project is open"));
    return new Promise<void>((resolve, reject) => {
      this.#enqueue(async () => {
        try {
          store.catchUp(await log.load());
          resolve();
        } catch (error) {
          reject(error);
        }
      });
    });
  }

  list(): Promise<readonly ProjectSummary[]> {
    return this.#projects.list();
  }

  /** Opens the project this window shows, if any. */
  async restore(): Promise<void> {
    const id = this.#address.read();
    if (id !== undefined) await this.open(id);
  }

  /**
   * Resolves to whether the project was created and opened. `format`: its first format, see
   * `newFormat`; the usual one without it.
   */
  async create(name: string, format?: NewProject["format"]): Promise<boolean> {
    const store = ProjectStore.create(
      createProject({ name, ...(format && { format }) }),
      (this.#options.startingFiles ?? startingFiles)(),
    );
    const { id } = store.getState().manifest;
    const state = store.encodeState();
    store.destroy();
    try {
      await this.#projects.create({ id, name }, state);
    } catch (error) {
      console.warn("Project could not be created", error);
      this.#messages.createFailed();
      return false;
    }
    return this.open(id);
  }

  /** Resolves to whether the project is open. */
  async open(id: string): Promise<boolean> {
    await this.close();
    await this.#options.beforeOpen?.(id);
    let log: ProjectLog | undefined;
    try {
      log = await this.#projects.open(id);
      if (await this.#adopt(id, log)) return true;
    } catch (error) {
      console.warn("Project could not be read", error);
      this.#messages.openFailed();
    }
    log?.close();
    return false;
  }

  /** Waits for what is being written, then lets go. Anything that could not be saved is lost. */
  async close(): Promise<void> {
    const { store } = this.#snapshot;
    if (!store) return;
    await this.#idle();
    clearTimeout(this.#retry);
    for (const stop of this.#stop) stop();
    this.#stop = [];
    store.destroy();
    this.#log?.close();
    this.#log = undefined;
    this.#unsaved = [];
    this.#address.write(undefined);
    this.#snapshot = { save: "saved" };
    this.#emitter.emit();
  }

  async remove(id: string): Promise<void> {
    await this.#projects.remove(id);
  }

  async #adopt(id: string, log: ProjectLog): Promise<boolean> {
    // Listening starts before reading: one change that slips through in between would hold back
    // every later change of that window, which only make sense on top of it.
    const early: Uint8Array[] = [];
    const stopEarly = log.listen((update) => early.push(update));
    const updates = await log.load();
    if (updates.length === 0) {
      // Other failures keep the address, so that a reload tries again. This one never will work.
      this.#address.write(undefined);
      this.#messages.notFound();
      return false;
    }
    const { store, damaged } = ProjectStore.fromUpdates(updates);
    if (!store) throw new Error(`Nothing usable is saved for project ${id}`);
    if (store.getState().manifest.formatVersion > CURRENT_FORMAT_VERSION) {
      store.destroy();
      this.#messages.tooNew();
      return false;
    }
    stopEarly();
    store.applyUpdates(early);
    if (damaged > 0) this.#messages.damaged();

    this.#log = log;
    this.#described = UNKNOWN;
    keys.set(store, id);
    this.#stop = [
      store.onLocalUpdate((update, origin) => {
        const takesBack = store.change?.takesBack;
        this.#save(update, { origin, ...(takesBack && { takesBack }) });
      }),
      log.listen((update, by) => this.#receive(store, log, update, by)),
    ];
    this.#address.write(id);
    this.#snapshot = { store, key: id, save: "saved" };
    this.#emitter.emit();
    this.#catchUp(store, log);
    void this.#describe(store, log);
    if (updates.length >= (this.#options.compactAfter ?? COMPACT_AFTER)) {
      this.#enqueue(() => log.compact((all) => store.mergeWith(all)));
    }
    return true;
  }

  #enqueue(work: () => Promise<void>): void {
    this.#queue = this.#queue.then(work).catch((error: unknown) => {
      console.warn("Project log could not be updated", error);
    });
  }

  /** Work can add more work, so one look at the queue is not enough. */
  async #idle(): Promise<void> {
    let seen;
    do {
      seen = this.#queue;
      await seen;
    } while (seen !== this.#queue);
  }

  #setSave(save: SaveState): void {
    if (save === this.#snapshot.save) return;
    this.#snapshot = { ...this.#snapshot, save };
    this.#emitter.emit();
  }

  #save(update: Uint8Array, by: UpdateAuthor): void {
    this.#unsaved.push({ update, by });
    if (this.#snapshot.save !== "failed") this.#setSave("saving");
    this.#enqueue(() => this.#flush());
  }

  /**
   * How many of the changes that wait, from the oldest, go as one entry of the log: those of one
   * author, so that the other windows can say who made what.
   */
  #together(): number {
    const [first] = this.#unsaved;
    const other = this.#unsaved.findIndex(
      ({ by }) => by.origin !== first?.by.origin || by.takesBack !== first?.by.takesBack,
    );
    return other < 0 ? this.#unsaved.length : other;
  }

  /** Writes what waits, what one author made in a row as one entry of the log. */
  async #flush(): Promise<void> {
    const log = this.#log;
    const { store } = this.#snapshot;
    if (!log || !store || this.#unsaved.length === 0) return;
    while (this.#unsaved.length > 0) {
      const count = this.#together();
      const waiting = this.#unsaved.slice(0, count).map((each) => each.update);
      const update = count === 1 ? (waiting[0] as Uint8Array) : mergeUpdates(waiting);
      const { by } = this.#unsaved[0] as Unsaved;
      try {
        await log.append(update, store.getState().manifest.name, {
          ...by,
          ...this.#options.authorOf?.(by.origin),
        });
      } catch (error) {
        console.warn("Change could not be saved", error);
        // What came meanwhile stays behind it, in order.
        this.#unsaved = [{ update, by }, ...this.#unsaved.slice(count)];
        if (this.#snapshot.save !== "failed") this.#messages.saveFailed();
        this.#setSave("failed");
        clearTimeout(this.#retry);
        this.#retry = setTimeout(() => void this.trySave(), RETRY_AFTER_MS);
        return;
      }
      this.#unsaved = this.#unsaved.slice(count);
    }
    void this.#describe(store, log);
    clearTimeout(this.#retry);
    const recovered = this.#snapshot.save === "failed";
    this.#setSave(this.#unsaved.length === 0 ? "saved" : "saving");
    if (recovered) this.#messages.saveRecovered();
  }

  /**
   * Notes what the project says about itself in its log, for the start page, as it opens and
   * whenever that changed. What fails is tried again with the next change.
   */
  async #describe(store: ProjectStore, log: ProjectLog): Promise<void> {
    if (!log.describe) return;
    const description = shortDescription(store.getState().manifest.description);
    if (description === this.#described) return;
    this.#described = description;
    try {
      await log.describe(description);
    } catch (error) {
      if (this.#log === log) this.#described = UNKNOWN;
      console.warn("The description of the project could not be noted", error);
    }
  }

  #receive(store: ProjectStore, log: ProjectLog, update: Uint8Array, by?: UpdateAuthor): void {
    store.applyUpdates([update], by);
    this.#catchUp(store, log);
  }

  /**
   * Should a change from another window have gone missing, the log still has it. Until the log was
   * read the project takes no changes. What arrives in the meantime can need something that was
   * written after reading, so reading goes on until nothing else came in.
   */
  #catchUp(store: ProjectStore, log: ProjectLog): void {
    if (!store.isMissingUpdates) return;
    this.#readAgain = true;
    if (this.#catchingUp) return;
    this.#catchingUp = true;
    this.#enqueue(async () => {
      try {
        for (;;) {
          this.#readAgain = false;
          const updates = await log.load();
          if (!this.#readAgain) {
            store.catchUp(updates);
            break;
          }
          store.applyUpdates(updates);
        }
      } finally {
        this.#catchingUp = false;
      }
    });
  }
}
