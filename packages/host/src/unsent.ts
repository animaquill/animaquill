import { scoped } from "./scope.ts";

/**
 * Words people wrote and did not send yet, for the time after their window is gone: people close it
 * to look something up, such as the key of an AI service, and come back for them. By the project
 * they are for, or `START` for the start page. What it holds is up to the editor. Both work at once,
 * as a page that is closing waits for nothing; losing them fails nothing, so neither rejects.
 */
export interface UnsentWords {
  read(place: string): string | undefined;
  /** Undefined takes them away. */
  write(place: string, words: string | undefined): void;
}

/** The start page, among the places of `UnsentWords`. */
export const UNSENT_START = "start";

/**
 * The files people put next to their words on the start page, for a reload or another visit: what
 * the words of it name them by is `unsentFileKey`.
 */
export interface UnsentFiles {
  /** Those of `keys` that are kept. */
  read(keys: readonly string[]): Promise<readonly File[]>;
  add(files: readonly File[]): Promise<void>;
  remove(keys: readonly string[]): Promise<void>;
}

/** The same file chosen twice is the same: a page gets no path. */
export const unsentFileKey = (file: Pick<File, "name" | "size" | "lastModified">): string =>
  `${file.size} ${file.lastModified} ${file.name}`;

const PREFIX = "animaquill.unsent.";
const DATABASE = "animaquill-unsent";
const VERSION = 1;
const FILES = "files";
/** Files whose words are gone, as the window that had both was closed for good, go after this. */
const FILE_DAYS = 14;

/** In local storage, which every window of this browser has. */
export function browserUnsentWords(storage: () => Storage = () => localStorage): UnsentWords {
  const keyOf = (place: string) => scoped(PREFIX + place);
  return {
    read(place) {
      try {
        return storage().getItem(keyOf(place)) ?? undefined;
      } catch (error) {
        console.warn("What was not sent is out of reach", error);
        return undefined;
      }
    },
    write(place, words) {
      try {
        if (words === undefined) storage().removeItem(keyOf(place));
        else storage().setItem(keyOf(place), words);
      } catch (error) {
        console.warn("What was not sent could not be kept", error);
      }
    },
  };
}

interface FileRecord {
  readonly key: string;
  readonly file: File;
  readonly at: number;
}

const resultOf = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.addEventListener("success", () => resolve(request.result));
    request.addEventListener("error", () => reject(request.error));
  });

/** In IndexedDB, in a database of their own: a new version of the main one would lock out pages. */
export function browserUnsentFiles(factory: () => IDBFactory = () => indexedDB): UnsentFiles {
  /** Opened for each use, of which there are few, so that it is in nobody's way in between. */
  const within = async <T>(
    mode: IDBTransactionMode,
    work: (store: IDBObjectStore) => Promise<T>,
  ): Promise<T> => {
    const request = factory().open(scoped(DATABASE), VERSION);
    request.addEventListener("upgradeneeded", () => {
      request.result.createObjectStore(FILES, { keyPath: "key" });
    });
    const database = await resultOf(request);
    try {
      const transaction = database.transaction([FILES], mode);
      const over = new Promise<void>((resolve, reject) => {
        transaction.addEventListener("complete", () => resolve());
        transaction.addEventListener("abort", () =>
          reject(transaction.error ?? new DOMException("Transaction aborted", "AbortError")),
        );
      });
      const [result] = await Promise.all([work(transaction.objectStore(FILES)), over]);
      return result;
    } finally {
      database.close();
    }
  };
  return {
    async read(keys) {
      if (keys.length === 0) return [];
      return within("readonly", async (store) => {
        const records = await Promise.all(
          keys.map((key) => resultOf(store.get(key) as IDBRequest<FileRecord | undefined>)),
        );
        return records.flatMap((record) => (record?.file instanceof File ? [record.file] : []));
      });
    },
    async add(files) {
      if (files.length === 0) return;
      const now = Date.now();
      await within("readwrite", async (store) => {
        for (const file of files) {
          store.put({ key: unsentFileKey(file), file, at: now } satisfies FileRecord);
        }
        const cursor = store.openCursor();
        cursor.addEventListener("success", () => {
          const at = cursor.result;
          if (!at) return;
          if ((at.value as FileRecord).at < now - FILE_DAYS * 86_400_000) at.delete();
          at.continue();
        });
      });
    },
    async remove(keys) {
      if (keys.length === 0) return;
      await within("readwrite", async (store) => {
        for (const key of keys) store.delete(key);
      });
    },
  };
}

/** For tests. */
export function memoryUnsentWords(): UnsentWords {
  const kept = new Map<string, string>();
  return {
    read: (place) => kept.get(place),
    write(place, words) {
      if (words === undefined) kept.delete(place);
      else kept.set(place, words);
    },
  };
}

/** For tests. */
export function memoryUnsentFiles(): UnsentFiles {
  const kept = new Map<string, File>();
  return {
    read: async (keys) => keys.flatMap((key) => kept.get(key) ?? []),
    add: async (files) => {
      for (const file of files) kept.set(unsentFileKey(file), file);
    },
    remove: async (keys) => {
      for (const key of keys) kept.delete(key);
    },
  };
}
