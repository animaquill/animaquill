import { scoped } from "./scope.ts";

const STORE = "values";
const KEY = "value";

const resultOf = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.addEventListener("success", () => resolve(request.result));
    request.addEventListener("error", () => reject(request.error));
  });

/**
 * One value in a database of its own, for what settings cannot hold, such as a handle of a folder.
 * Losing it does no harm, so neither way fails.
 */
export function keptValue(
  factory: () => IDBFactory,
  name: string,
): { load(): Promise<unknown>; save(value: unknown): Promise<void> } {
  const inStore = async <T>(
    mode: IDBTransactionMode,
    work: (store: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T | undefined> => {
    const opening = factory().open(scoped(name), 1);
    opening.addEventListener("upgradeneeded", () => opening.result.createObjectStore(STORE));
    const database = await resultOf(opening);
    try {
      return await resultOf(work(database.transaction(STORE, mode).objectStore(STORE)));
    } finally {
      database.close();
    }
  };
  return {
    load: () => inStore<unknown>("readonly", (store) => store.get(KEY)).catch(() => undefined),
    async save(value) {
      await inStore("readwrite", (store) => store.put(value, KEY)).catch((error: unknown) => {
        console.warn("Not kept", name, error);
      });
    },
  };
}
