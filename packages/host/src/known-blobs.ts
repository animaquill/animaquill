import { scoped } from "./scope.ts";

/**
 * Waits until the browser knows every blob that IndexedDB gave this page so far. Whoever reads a
 * blob from a database waits for this before cutting a piece out of it (`slice`) or making another
 * blob of it, and before giving it to anybody who may.
 *
 * Chrome hands out such a blob while it is still being registered in the process of the browser. A
 * piece of it that gets there first names a blob nobody has heard of, which Chrome takes for an
 * attack: it ends the whole page ("Bad blob references in BlobRegistry::Register"). It takes several
 * at once, or a busy computer, to come that close.
 *
 * Reading the blob first, or waiting a little, only makes it rarer: its content comes straight from
 * the disk, and says nothing about the other. Writing a blob takes the same queue as registering
 * those that were read, so once one was written, all that were read before it are known. It is a
 * single byte, over the one of last time, and those who wait at the same time share it.
 */
export function blobsKnown(factory: () => IDBFactory): Promise<void> {
  let from: IDBFactory;
  try {
    from = factory();
  } catch {
    return pause();
  }
  let turns = queues.get(from);
  if (!turns) queues.set(from, (turns = new Turns(from)));
  return turns.next();
}

/** A database of its own: a new version of another would lock out pages that are still open. */
const DATABASE = "animaquill-known-blobs";
const VERSION = 1;
const STORE = "blobs";
const KEY = "last";
/** Where nothing can be written, as on a full disk: far longer than it takes, though no promise. */
const PAUSE_MS = 50;

const pause = () => new Promise<void>((resolve) => setTimeout(resolve, PAUSE_MS));

const queues = new WeakMap<IDBFactory, Turns>();

class Turns {
  readonly #factory: IDBFactory;
  #opening: Promise<IDBDatabase> | undefined;
  #running: Promise<void> = Promise.resolve();
  /** The write that has not begun: it is late enough for everybody who comes before it does. */
  #waiting: Promise<void> | undefined;

  constructor(factory: IDBFactory) {
    this.#factory = factory;
  }

  next(): Promise<void> {
    this.#waiting ??= this.#after(this.#running);
    return this.#waiting;
  }

  async #after(running: Promise<void>): Promise<void> {
    await running;
    // Also the first time there is one to wait for: whoever comes while it opens can still join.
    const database = await this.#database().catch(() => undefined);
    this.#waiting = undefined;
    this.#running = (database ? this.#write(database) : Promise.reject(new Error("closed"))).catch(
      () => {
        this.#opening = undefined;
        database?.close();
        return pause();
      },
    );
    await this.#running;
  }

  #write(database: IDBDatabase): Promise<void> {
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE, "readwrite");
      transaction.addEventListener("complete", () => resolve());
      transaction.addEventListener("abort", () => reject(transaction.error));
      // Not an empty one, which has nothing to write.
      transaction.objectStore(STORE).put(new Blob(["."]), KEY);
      // Else that waits until this page had the answer, for which one that is busy takes a while.
      transaction.commit();
    });
  }

  #database(): Promise<IDBDatabase> {
    this.#opening ??= new Promise((resolve, reject) => {
      const request = this.#factory.open(scoped(DATABASE), VERSION);
      request.addEventListener("upgradeneeded", () => request.result.createObjectStore(STORE));
      request.addEventListener("error", () => reject(request.error));
      request.addEventListener("success", () => {
        const database = request.result;
        database.addEventListener("versionchange", () => {
          database.close();
          this.#opening = undefined;
        });
        database.addEventListener("close", () => (this.#opening = undefined));
        resolve(database);
      });
    });
    this.#opening.catch(() => (this.#opening = undefined));
    return this.#opening;
  }
}
