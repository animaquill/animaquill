import { scoped } from "./scope.ts";

/**
 * A voice that was recorded, or is being recorded, in this browser: kept from its first second on,
 * until it is in the project. A page that goes away in the middle leaves what was recorded so far.
 */
export interface SavedTake {
  readonly id: string;
  /** What this browser keeps the project by that it was recorded for. */
  readonly project: string;
  /** Milliseconds since 1970. */
  readonly startedAt: number;
  /** What the editor needs to put it where it belongs. It has to survive a structured clone. */
  readonly state: unknown;
}

/** Where voices wait until they are in their project. */
export interface TakeStore {
  list(project: string): Promise<readonly SavedTake[]>;
  /** Keeps a take, in place of what was kept of it. */
  save(take: SavedTake): Promise<void>;
  /**
   * Adds a piece of its sound, and resolves once that would survive a power cut. Rejects when there
   * is no room, and when the take is not kept any more.
   */
  addPiece(id: string, seq: number, data: Blob): Promise<void>;
  /** All pieces in order. They stay on the disk until something reads them. */
  pieces(id: string): Promise<readonly Blob[]>;
  remove(id: string): Promise<void>;
  /** Forgets all takes of a project that is gone. */
  forget(project: string): Promise<void>;
  /**
   * Makes a take this window's, so that no other window takes it for one that was left behind.
   * Resolves to how to let go of it, or to undefined while another window has it. A page that
   * goes away lets go of all it has.
   */
  claim(id: string): Promise<(() => void) | undefined>;
}

/**
 * A database of its own, like that of exports: a new version of the main one would lock out every
 * page that is still open.
 */
const DATABASE = "animaquill-takes";
const VERSION = 1;
const TAKES = "takes";
const PIECES = "pieces";
const BY_PROJECT = "project";

interface PieceRecord {
  readonly id: string;
  readonly seq: number;
  readonly data: Blob;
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
    const database = request.result;
    database.createObjectStore(TAKES, { keyPath: "id" }).createIndex(BY_PROJECT, BY_PROJECT);
    database.createObjectStore(PIECES, { keyPath: ["id", "seq"] });
  });
  return resultOf(request);
}

const piecesOf = (id: string) => IDBKeyRange.bound([id], [id, []]);

export function browserTakes(
  factory: () => IDBFactory,
  locks: () => Pick<LockManager, "request"> | undefined,
): TakeStore {
  let opening: Promise<IDBDatabase> | undefined;
  const database = () => {
    opening ??= open(factory()).then((opened) => {
      opened.addEventListener("versionchange", () => {
        opened.close();
        opening = undefined;
      });
      opened.addEventListener("close", () => (opening = undefined));
      return opened;
    });
    opening.catch(() => (opening = undefined));
    return opening;
  };
  const write = async (work: (transaction: IDBTransaction) => void) => {
    // "strict": on the disk when it says so, not only on its way there.
    const transaction = (await database()).transaction([TAKES, PIECES], "readwrite", {
      durability: "strict",
    });
    work(transaction);
    await committed(transaction);
  };
  const remove = (id: string) =>
    write((transaction) => {
      transaction.objectStore(TAKES).delete(id);
      transaction.objectStore(PIECES).delete(piecesOf(id));
    });
  const list = async (project: string) => {
    const store = (await database()).transaction(TAKES).objectStore(TAKES);
    return (await resultOf(store.index(BY_PROJECT).getAll(project))) as SavedTake[];
  };
  /** Without locks, which only very old browsers lack, every window may take every take. */
  const held = new Set<string>();

  return {
    list,
    save: (take) => write((transaction) => transaction.objectStore(TAKES).put(take)),
    // A piece of a take that was given up while the piece was on its way would stay forever.
    async addPiece(id, seq, data) {
      let missing = false;
      try {
        await write((transaction) => {
          const found = transaction.objectStore(TAKES).getKey(id);
          found.addEventListener("success", () => {
            if (found.result === undefined) {
              missing = true;
              transaction.abort();
              return;
            }
            const record: PieceRecord = { id, seq, data };
            transaction.objectStore(PIECES).put(record);
          });
        });
      } catch (error) {
        if (missing) throw new DOMException("The take is not kept any more", "NotFoundError");
        throw error;
      }
    },
    async pieces(id) {
      const store = (await database()).transaction(PIECES).objectStore(PIECES);
      const found = (await resultOf(store.getAll(piecesOf(id)))) as PieceRecord[];
      return found.map(({ data }) => data);
    },
    remove,
    async forget(project) {
      for (const { id } of await list(project)) await remove(id);
    },
    claim(id) {
      const manager = locks();
      if (!manager) {
        if (held.has(id)) return Promise.resolve(undefined);
        held.add(id);
        return Promise.resolve(() => void held.delete(id));
      }
      return new Promise((resolve, reject) => {
        manager
          .request(scoped(`animaquill.take.${id}`), { ifAvailable: true }, (lock) => {
            if (!lock) {
              resolve(undefined);
              return undefined;
            }
            return new Promise<void>((release) => resolve(() => release()));
          })
          .catch(reject);
      });
    },
  };
}
