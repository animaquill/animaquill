import { scoped } from "./scope.ts";
import { mergeMade, type CoverStore, type ProjectCover } from "./index.ts";

/**
 * The covers of projects, see `CoverStore`: a database of their own, like how projects are
 * organised, as a new version of the main database would lock out every page that is still open.
 * Not in the folder of a project, where the start page cannot read without asking, and not in the
 * project, where every new picture would be a change of it.
 */
const DATABASE = "animaquill-covers";
const VERSION = 1;
const COVERS = "covers";
/** How the windows of this browser tell each other which cover changed. */
const CHANNEL = "animaquill.covers";

interface CoverRecord extends ProjectCover {
  readonly key: string;
}

const resultOf = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.addEventListener("success", () => resolve(request.result));
    request.addEventListener("error", () => reject(request.error));
  });

const committed = (transaction: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    transaction.addEventListener("complete", () => resolve());
    transaction.addEventListener("abort", () => {
      reject(transaction.error ?? new DOMException("Transaction aborted", "AbortError"));
    });
  });

function open(factory: IDBFactory): Promise<IDBDatabase> {
  const request = factory.open(scoped(DATABASE), VERSION);
  request.addEventListener("upgradeneeded", () => {
    request.result.createObjectStore(COVERS, { keyPath: "key" });
  });
  return resultOf(request);
}

/** What tells the other windows, and hears them: a `BroadcastChannel` in a browser. */
export interface CoverChannel {
  post(key: string): void;
  listen(listener: (key: string) => void): () => void;
}

function broadcastChannel(): CoverChannel | undefined {
  if (typeof BroadcastChannel === "undefined") return undefined;
  const channel = new BroadcastChannel(scoped(CHANNEL));
  return {
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- not a window
    post: (key) => channel.postMessage(key),
    listen(listener) {
      const onMessage = (event: MessageEvent<unknown>) => {
        if (typeof event.data === "string") listener(event.data);
      };
      channel.addEventListener("message", onMessage);
      return () => channel.removeEventListener("message", onMessage);
    },
  };
}

/** What is kept of a cover, without what it is kept by; nothing where it is no cover. */
function coverOf(record: CoverRecord | undefined): ProjectCover | undefined {
  if (!(record?.picture instanceof Blob)) return undefined;
  const { key: _key, ...cover } = record;
  return cover;
}

/** In IndexedDB, shared by every window of this browser. */
export function browserCoverStore(
  factory: () => IDBFactory = () => indexedDB,
  channel: () => CoverChannel | undefined = broadcastChannel,
): CoverStore {
  let opening: Promise<IDBDatabase> | undefined;
  const database = () => {
    opening ??= open(factory()).then((opened) => {
      opened.addEventListener("versionchange", () => {
        opened.close();
        opening = undefined;
      });
      opened.addEventListener("close", () => {
        opening = undefined;
      });
      return opened;
    });
    opening.catch(() => {
      opening = undefined;
    });
    return opening;
  };
  const listeners = new Set<(key: string) => void>();
  let others: CoverChannel | undefined;
  let isChannelMade = false;
  const othersOf = () => {
    if (!isChannelMade) {
      isChannelMade = true;
      try {
        others = channel();
      } catch (error) {
        console.warn("The other windows cannot be told about covers", error);
      }
      others?.listen((key) => {
        for (const listener of listeners) listener(key);
      });
    }
    return others;
  };
  const changed = (key: string) => {
    for (const listener of listeners) listener(key);
    othersOf()?.post(key);
  };
  const write = async (key: string, work: (store: IDBObjectStore) => void) => {
    const transaction = (await database()).transaction([COVERS], "readwrite");
    work(transaction.objectStore(COVERS));
    await committed(transaction);
    changed(key);
  };

  return {
    async read(keys) {
      const found = new Map<string, ProjectCover>();
      if (keys.length === 0) return found;
      const store = (await database()).transaction([COVERS], "readonly").objectStore(COVERS);
      const records = await Promise.all(
        [...new Set(keys)].map((key) =>
          resultOf(store.get(key) as IDBRequest<CoverRecord | undefined>),
        ),
      );
      for (const record of records) {
        const cover = coverOf(record);
        if (record && cover) found.set(record.key, cover);
      }
      return found;
    },
    put: (key, cover) => write(key, (store) => store.put({ ...cover, key })),
    async made(key, cover) {
      let kept = cover;
      await write(key, (store) => {
        // Read and written in one go: a cover people choose meanwhile in another window waits.
        const request = store.get(key) as IDBRequest<CoverRecord | undefined>;
        request.addEventListener("success", () => {
          kept = mergeMade(coverOf(request.result), cover);
          store.put({ ...kept, key });
        });
      });
      return kept;
    },
    forget: (key) => write(key, (store) => store.delete(key)),
    listen(listener) {
      othersOf();
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** In memory, for tests and for hosts that keep nothing: one per page. */
export function memoryCoverStore(): CoverStore {
  const covers = new Map<string, ProjectCover>();
  const listeners = new Set<(key: string) => void>();
  const changed = (key: string) => {
    for (const listener of listeners) listener(key);
  };
  return {
    async read(keys) {
      const found = new Map<string, ProjectCover>();
      for (const key of keys) {
        const cover = covers.get(key);
        if (cover) found.set(key, cover);
      }
      return found;
    },
    async put(key, cover) {
      covers.set(key, cover);
      changed(key);
    },
    async made(key, cover) {
      const kept = mergeMade(covers.get(key), cover);
      covers.set(key, kept);
      changed(key);
      return kept;
    },
    async forget(key) {
      covers.delete(key);
      changed(key);
    },
    listen(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
