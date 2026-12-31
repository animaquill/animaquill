import { scoped } from "./scope.ts";
import { browserChatImages, browserChats, browserKeys } from "./ai.ts";
import { browserUndo } from "./undo.ts";
import { createWorkCache } from "./caches.ts";
import { createExportStore } from "./exports.ts";
import { browserTakes } from "./takes.ts";
import { browserFolders } from "./folders.ts";
import { dropTarget } from "./growing.ts";
import { isMadeFile } from "./index.ts";
import { createRecordStore } from "./folder-records.ts";
import { browserLocalFolders } from "./local-folders.ts";
import { browserCoverStore } from "./covers.ts";
import { blobsKnown } from "./known-blobs.ts";
import { browserOrganizer } from "./organizer.ts";
import { browserPresence } from "./presence.ts";
import { browserAgents } from "./agents-browser.ts";
import { browserUnsentFiles, browserUnsentWords } from "./unsent.ts";
import type {
  CoverStore,
  Host,
  IncomingProject,
  LocalFolders,
  MediaStore,
  NewProjectPlace,
  ProjectAddress,
  ProjectLibrary,
  ProjectLog,
  ProjectSummary,
  MadeFile,
  SettingsStore,
  StoragePersistence,
  UpdateAuthor,
  WindowPlace,
  WindowPlaces,
  WindowMemory,
} from "./index.ts";

const PREFIX = "animaquill.";
const DATABASE = "animaquill";
const DATABASE_VERSION = 1;
const PROJECTS = "projects";
const UPDATES = "updates";
const MEDIA = "media";
const BY_PROJECT = "project";
/** Where the address said which project, before it was in the path. */
const OLD_PROJECT_PARAM = "project";
/**
 * What is being tried gets a database of its own, and so does code that is not saved. They come and
 * go, and a new version of the main database would lock out every page that is still open, for
 * something that is not even a project. For the same reason each has one of its own.
 */
const PLACE_DATABASE_VERSION = 1;

/** What a window keeps for itself, by what it calls it, and what its database is called. */
interface PlaceKind {
  /** Also the name of its store, with an "s", and part of the names of its locks and memory. */
  readonly name: string;
  readonly database: string;
}

const TRIALS: PlaceKind = { name: "trial", database: "animaquill-trials" };
const DRAFTS: PlaceKind = { name: "draft", database: "animaquill-drafts" };
/** Without locks all windows share one place, which is the best that can be done. */
const ONLY_PLACE = "only";
/** A page that goes away holds on to its locks for a moment. */
const LEAVING_WAIT_MS = 300;
/**
 * A window that gets reloaded is waiting for itself, so it can wait longer. It is the same wait for
 * a window that got duplicated with its memory, which gets a place of its own after that.
 */
const OWN_PLACE_WAIT_MS = 3000;
const LOCK_POLL_MS = 100;

interface MediaRecord {
  readonly project: string;
  readonly hash: string;
  readonly file: Blob;
  /** Only made files have this, see `isMadeFile`. */
  readonly usedAt?: number;
}

interface UpdateRecord {
  readonly seq?: number;
  readonly project: string;
  readonly update: Uint8Array;
  /**
   * Which project it was written for (`ownerKey`), where nothing checked as it was written that the
   * one with its id is still that: see `ProjectLog.append`. Reads take it only while it is, see
   * `belongs`. Records written where that was checked have none.
   */
  readonly of?: string;
}

interface PlaceRecord {
  readonly project: string;
  readonly place: string;
  /** Which project with this id it belongs to: see ProjectRecord. */
  readonly instance: string | undefined;
  /** Milliseconds since 1970. */
  readonly savedAt: number;
  /** What is kept. The name is from when there were only trials, and records have it. */
  readonly trial: unknown;
}

interface ProjectRecord extends ProjectSummary {
  /** A project that is still on its way in holds on to its id, and stays out of the list. */
  readonly incoming?: true;
  /**
   * Different for every project, also for two that have the same id one after the other, so that a
   * window of the first one does not take the second one for its own. Projects saved before this
   * was added have none, and go on working: nothing else can be without one.
   */
  readonly instance?: string;
}

const newInstance = () => crypto.getRandomValues(new Uint32Array(4)).join("-");

/** Which project an update was written for, see `UpdateRecord.of`. */
const ownerKey = (instance: string | undefined) => `${instance ?? ""}\n`;

/**
 * Whether an update is of the project that has its id now: checked as it was written, or written
 * for this one. One a window wrote for a project that went meanwhile is not: nothing reads it, and
 * what notices it takes it away.
 */
const belongs = (update: UpdateRecord, record: ProjectRecord | undefined) =>
  update.of === undefined ||
  (record !== undefined && !record.incoming && update.of === ownerKey(record.instance));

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

function openDatabase(factory: IDBFactory): Promise<IDBDatabase> {
  const request = factory.open(scoped(DATABASE), DATABASE_VERSION);
  request.addEventListener("upgradeneeded", () => {
    const database = request.result;
    database.createObjectStore(PROJECTS, { keyPath: "id" });
    const updates = database.createObjectStore(UPDATES, { keyPath: "seq", autoIncrement: true });
    updates.createIndex(BY_PROJECT, BY_PROJECT);
    const media = database.createObjectStore(MEDIA, { keyPath: [BY_PROJECT, "hash"] });
    media.createIndex(BY_PROJECT, BY_PROJECT);
  });
  return resultOf(request);
}

function openPlaceDatabase(factory: IDBFactory, { name, database }: PlaceKind) {
  const request = factory.open(scoped(database), PLACE_DATABASE_VERSION);
  request.addEventListener("upgradeneeded", () => {
    const places = request.result.createObjectStore(`${name}s`, {
      keyPath: [BY_PROJECT, "place"],
    });
    places.createIndex(BY_PROJECT, BY_PROJECT);
  });
  return resultOf(request);
}

/**
 * The connection to the database, opened on first use. It reconnects after losing the connection,
 * and a failed attempt is not remembered, so that a passing problem stays a passing problem.
 */
function connector(open: () => Promise<IDBDatabase>): () => Promise<IDBDatabase> {
  let opening: Promise<IDBDatabase> | undefined;
  const forget = () => {
    opening = undefined;
  };
  const connect = async () => {
    const database = await open();
    // Another tab runs a newer version and cannot upgrade the data while this one holds on to it.
    database.addEventListener("versionchange", () => {
      database.close();
      forget();
    });
    database.addEventListener("close", forget);
    return database;
  };
  return () => {
    opening ??= connect().catch((error: unknown) => {
      forget();
      throw error;
    });
    return opening;
  };
}

/** An update as it goes to the other windows, with who made it. */
interface Authored {
  readonly update: Uint8Array;
  readonly by: UpdateAuthor;
}

/** Lets other windows of this browser see the changes of a project as they happen. */
function channelFor(id: string): BroadcastChannel | undefined {
  return typeof BroadcastChannel === "undefined"
    ? undefined
    : new BroadcastChannel(scoped(`${PREFIX}project.${id}`));
}

/** Whether a project is the one with this instance, and not one that came after it with its id. */
const isInstance = (record: ProjectRecord | undefined, instance: string | undefined) =>
  record !== undefined && !record.incoming && record.instance === instance;

function openLog(
  database: () => Promise<IDBDatabase>,
  id: string,
  instance: string | undefined,
): ProjectLog {
  // Windows on another project with this id have nothing to say to this one.
  const channel = channelFor(instance === undefined ? id : `${id}.${instance}`);
  const isOurs = (record: ProjectRecord | undefined) => isInstance(record, instance);
  const ours = ownerKey(instance);

  return {
    async load() {
      const transaction = (await database()).transaction([UPDATES, PROJECTS]);
      const project = await resultOf<ProjectRecord | undefined>(
        transaction.objectStore(PROJECTS).get(id),
      );
      const index = transaction.objectStore(UPDATES).index(BY_PROJECT);
      const records = await resultOf<UpdateRecord[]>(index.getAll(id));
      return records.filter((record) => belongs(record, project)).map((record) => record.update);
    },
    async append(update, name, by) {
      // The change goes on its own, committed in the same turn as it opens: a page that goes right
      // after (a reload, the tab closes) keeps it only if nothing of the write waits for the page
      // any more. Whether the project is still this one is not asked first, which would take a
      // read: the record says which project it is for (`of`), and reads take it only while that is the
      // one with the id (`belongs`), so that a project that took over the id never has it. "strict" waits for the disk, so that a power cut cannot take back what
      // looks saved. Slow writes do no harm: changes that arrive in the meantime go along with the
      // next one.
      const writing = (await database()).transaction(UPDATES, "readwrite", {
        durability: "strict",
      });
      const added = writing
        .objectStore(UPDATES)
        .add({ project: id, update, of: ours } satisfies UpdateRecord);
      writing.commit?.();
      await committed(writing);
      const seq = added.result as number;
      // Then the project: its name and when it changed for the list, or, where it is not this one
      // any more, the change goes again, as nothing would ever read it.
      const transaction = (await database()).transaction([UPDATES, PROJECTS], "readwrite");
      const projects = transaction.objectStore(PROJECTS);
      const read = projects.get(id);
      let isGone = false;
      read.addEventListener("success", () => {
        const record = read.result as ProjectRecord | undefined;
        if (record && isOurs(record)) {
          projects.put({ ...record, name, updatedAt: Date.now() } satisfies ProjectRecord);
          return;
        }
        isGone = true;
        const updates = transaction.objectStore(UPDATES);
        const again = updates.get(seq);
        again.addEventListener("success", () => {
          const kept = again.result as UpdateRecord | undefined;
          if (kept?.project === id && kept.of === ours) updates.delete(seq);
        });
      });
      await committed(transaction);
      if (isGone) throw new Error(`Project ${id} is gone, or not the one this window has`);
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- not a window
      channel?.postMessage(by ? { update, by } : update);
    },
    async describe(description) {
      const transaction = (await database()).transaction(PROJECTS, "readwrite");
      const projects = transaction.objectStore(PROJECTS);
      const read = projects.get(id);
      read.addEventListener("success", () => {
        const record = read.result as ProjectRecord | undefined;
        if (!isOurs(record) || record?.description === description) return;
        const { description: _, ...rest } = record as ProjectRecord;
        projects.put(description === undefined ? rest : { ...rest, description });
      });
      await committed(transaction);
    },
    async compact(merge) {
      const transaction = (await database()).transaction([UPDATES, PROJECTS], "readwrite");
      const updates = transaction.objectStore(UPDATES);
      const owner = transaction.objectStore(PROJECTS).get(id);
      const read = updates.index(BY_PROJECT).getAll(id);
      read.addEventListener("success", () => {
        const project = owner.result as ProjectRecord | undefined;
        if (!isOurs(project)) return;
        const all = read.result as UpdateRecord[];
        // What a window wrote for another project with this id is of nobody: it goes.
        for (const record of all)
          if (!belongs(record, project)) updates.delete(record.seq as number);
        const records = all.filter((record) => belongs(record, project));
        if (records.length < 2) return;
        const merged = merge(records.map((record) => record.update));
        for (const record of records) updates.delete(record.seq as number);
        updates.add({ project: id, update: merged } satisfies UpdateRecord);
      });
      await committed(transaction);
    },
    listen(listener) {
      const onMessage = ({ data }: MessageEvent<Uint8Array | Authored>) =>
        data instanceof Uint8Array ? listener(data) : listener(data.update, data.by);
      channel?.addEventListener("message", onMessage);
      return () => channel?.removeEventListener("message", onMessage);
    },
    close() {
      channel?.close();
    },
  };
}

function refuseUnmade(name: string): void {
  if (!isMadeFile(name)) throw new Error(`Only files the editor made can go this way: ${name}`);
}

/** Whether there is a project with this id: also one on its way in, and one that is a folder. */
async function hasProject(database: () => Promise<IDBDatabase>, id: string): Promise<boolean> {
  const transaction = (await database()).transaction(PROJECTS);
  return (await resultOf(transaction.objectStore(PROJECTS).getKey(id))) !== undefined;
}

/** How much of a file a copy reads at a time, see `ownCopy`. */
const COPY_PART_BYTES = 16 * 1024 * 1024;

/**
 * The bytes of a file, in a blob of their own. Where its database is in memory, as in a private
 * window, IndexedDB keeps a file people chose as a reference to the file on their disk: once that
 * goes, moves or changes, what was kept cannot be read any more, and the project has lost it. A
 * copy is the browser's own, whatever happens to the file. It is read part by part, so that a large
 * video never is in memory here as a whole: the browser keeps the parts, on its disk where it can.
 */
async function ownCopy(file: Blob): Promise<Blob> {
  const parts: Blob[] = [];
  for (let at = 0; at < file.size; at += COPY_PART_BYTES) {
    parts.push(new Blob([await file.slice(at, at + COPY_PART_BYTES).arrayBuffer()]));
  }
  return new Blob(parts, { type: file.type });
}

/**
 * Whether what a record holds can still be read. It has to be known by now, see `blobsKnown`. A file
 * kept as a reference before `ownCopy`, as in a private window, cannot be read once the file on the
 * disk went or changed: that is a file the project does not have, which people can bring in again,
 * not one that fails wherever it is used.
 */
async function canRead(file: Blob): Promise<boolean> {
  try {
    await file.slice(0, 1).arrayBuffer();
    return true;
  } catch {
    return false;
  }
}

function openMedia(
  database: () => Promise<IDBDatabase>,
  known: () => Promise<void>,
  project: string,
): MediaStore {
  /**
   * Whether the project went while a file of it was being written, which takes that file away
   * again: removing the project took what it had by then, and nobody would ever see this one. Any
   * project with the id keeps it, also one that came in since: files go by their content.
   *
   * Looking takes a transaction of its own, on the projects alone. One with the files would wait
   * for every large file on its way in, and in one with the write, saving any project and the start
   * page would wait for this one.
   */
  const isLeftBehind = async (hash: string): Promise<boolean> => {
    if (await hasProject(database, project)) return false;
    const transaction = (await database()).transaction([PROJECTS, MEDIA], "readwrite");
    // Once more, as this deletes: it may have come back.
    const read = transaction.objectStore(PROJECTS).getKey(project);
    let isGone = false;
    read.addEventListener("success", () => {
      isGone = read.result === undefined;
      if (isGone) transaction.objectStore(MEDIA).delete([project, hash]);
    });
    await committed(transaction);
    return isGone;
  };

  return {
    async put(hash, file) {
      // Before the copy, which takes a while for a large file.
      if (!(await hasProject(database, project))) {
        throw new Error(`Project ${project} is gone, and keeps no files`);
      }
      const copy = await ownCopy(file);
      const transaction = (await database()).transaction(MEDIA, "readwrite");
      const used = isMadeFile(hash) ? { usedAt: Date.now() } : {};
      transaction
        .objectStore(MEDIA)
        .put({ project, hash, file: copy, ...used } satisfies MediaRecord);
      await committed(transaction);
      // What is kept now is what comes back, as large as the file was.
      const read = (await database()).transaction(MEDIA).objectStore(MEDIA).get([project, hash]);
      const kept = (await resultOf<MediaRecord | undefined>(read))?.file;
      await known();
      const isAsItWas = kept?.size === file.size && (await canRead(kept));
      // The file is there and was read back, so failing to look says nothing against it. What is
      // of nobody goes with the next page, see `sweepFiles`.
      const isGone = await isLeftBehind(hash).catch((error: unknown) => {
        console.warn("Whether a file still has its project could not be told", error);
        return false;
      });
      if (isGone) throw new Error(`Project ${project} is gone, and keeps no files`);
      if (!isAsItWas) {
        throw new Error(`The file ${hash} was not kept as it is`);
      }
    },
    async listMade() {
      const transaction = (await database()).transaction(MEDIA);
      const index = transaction.objectStore(MEDIA).index(BY_PROJECT);
      // Records hold their files by reference, so reading them reads none of the files.
      const records = await resultOf<MediaRecord[]>(index.getAll(project));
      return records.flatMap(({ hash, file, usedAt = 0 }): MadeFile[] =>
        isMadeFile(hash) ? [{ name: hash, size: file.size, usedAt }] : [],
      );
    },
    async touchMade(name) {
      if (!isMadeFile(name)) return;
      const transaction = (await database()).transaction(MEDIA, "readwrite");
      const media = transaction.objectStore(MEDIA);
      const record = await resultOf<MediaRecord | undefined>(media.get([project, name]));
      if (record) media.put({ ...record, usedAt: Date.now() } satisfies MediaRecord);
      await committed(transaction);
    },
    async removeMade(name) {
      refuseUnmade(name);
      const transaction = (await database()).transaction(MEDIA, "readwrite");
      transaction.objectStore(MEDIA).delete([project, name]);
      await committed(transaction);
    },
    async get(hash) {
      const transaction = (await database()).transaction(MEDIA);
      const request = transaction.objectStore(MEDIA).get([project, hash]);
      const record = await resultOf<MediaRecord | undefined>(request);
      if (!record) return undefined;
      await known();
      if (await canRead(record.file)) return record.file;
      console.warn("A file kept in this browser cannot be read any more", hash);
      return undefined;
    },
  };
}

/** Removes what a store has of a project, as part of a transaction. */
function removeAllOf(store: IDBObjectStore, id: string): void {
  const keys = store.index(BY_PROJECT).getAllKeys(id);
  keys.addEventListener("success", () => {
    for (const key of keys.result) store.delete(key);
  });
}

/** Removes all there is of a project, as part of a transaction on all stores. */
function removeFrom(transaction: IDBTransaction, id: string): void {
  transaction.objectStore(PROJECTS).delete(id);
  for (const name of [UPDATES, MEDIA]) removeAllOf(transaction.objectStore(name), id);
}

/** The projects that files are kept for. Only keys are read, none of the files. */
async function ownersOf(database: () => Promise<IDBDatabase>): Promise<string[]> {
  const transaction = (await database()).transaction(MEDIA);
  const index = transaction.objectStore(MEDIA).index(BY_PROJECT);
  const read = index.openKeyCursor(null, "nextunique");
  const owners: string[] = [];
  return new Promise((resolve, reject) => {
    read.addEventListener("success", () => {
      const cursor = read.result;
      if (!cursor) {
        resolve(owners);
        return;
      }
      owners.push(cursor.key as string);
      cursor.continue();
    });
    read.addEventListener("error", () => reject(read.error));
  });
}

/**
 * Holds a lock until the returned function runs. The browser lets go by itself when a page goes
 * away, which is how a project left behind by a page that went away can be told apart from one
 * that is still coming in. Resolves to undefined when somebody else holds the lock.
 */
const hold = (locks: LockManager, name: string) =>
  new Promise<(() => void) | undefined>((resolve, reject) => {
    locks
      .request(name, { ifAvailable: true }, (lock) => {
        if (!lock) {
          resolve(undefined);
          return undefined;
        }
        return new Promise<void>((release) => resolve(release));
      })
      .catch(reject);
  });

function createLibrary(
  database: () => Promise<IDBDatabase>,
  known: () => Promise<void>,
  lockManager: () => LockManager | undefined,
  forgetPlaces: (project: string) => Promise<unknown>,
  folderIds: () => Promise<ReadonlySet<string>>,
): ProjectLibrary {
  const incomingLock = (id: string) => scoped(`${PREFIX}incoming.${id}`);
  const allStores = [UPDATES, PROJECTS, MEDIA];

  /** Checks once more inside the transaction, because this deletes: it may have finished by now. */
  const removeIfIncoming = async (id: string) => {
    const transaction = (await database()).transaction(allStores, "readwrite");
    const read = transaction.objectStore(PROJECTS).get(id);
    read.addEventListener("success", () => {
      if ((read.result as ProjectRecord | undefined)?.incoming) removeFrom(transaction, id);
    });
    await committed(transaction);
  };

  /** What a page that went away had brought in so far. It would take up space for good. */
  const sweepIncoming = async (locks: LockManager) => {
    const transaction = (await database()).transaction(PROJECTS);
    const records = await resultOf<ProjectRecord[]>(transaction.objectStore(PROJECTS).getAll());
    for (const { id, incoming } of records) {
      if (!incoming) continue;
      // While this holds the lock, nobody can start bringing in a project with this id.
      const release = await hold(locks, incomingLock(id));
      if (!release) continue;
      try {
        await removeIfIncoming(id);
      } finally {
        release();
      }
    }
  };

  let sweeping: Promise<void> = Promise.resolve();
  /**
   * One after the other: while one holds the lock of what is left of a project, another would take
   * that for one coming in, and so would bringing in that very project.
   */
  const sweep = (locks: LockManager): Promise<void> => {
    sweeping = sweeping.catch(() => {}).then(() => sweepIncoming(locks));
    return sweeping;
  };

  /** Takes away files without a project, which only a page that went at the wrong moment leaves. */
  const sweepFiles = async () => {
    // The files first: a project that comes in meanwhile is among the projects then.
    const owners = await ownersOf(database);
    if (owners.length === 0) return;
    const transaction = (await database()).transaction(PROJECTS);
    const ids = await resultOf(transaction.objectStore(PROJECTS).getAllKeys());
    const projects = new Set<IDBValidKey>(ids);
    const alone = owners.filter((id) => !projects.has(id));
    if (alone.length === 0) return;
    // A folder that lost its log here gets another one when it opens. Where the folders cannot be
    // read, nothing says which files are theirs, and all stay.
    const folders = await folderIds();
    for (const id of alone) {
      if (folders.has(id)) continue;
      const removing = (await database()).transaction([PROJECTS, MEDIA], "readwrite");
      // Once more, as this deletes: it may have come back.
      const read = removing.objectStore(PROJECTS).getKey(id);
      read.addEventListener("success", () => {
        if (read.result === undefined) removeAllOf(removing.objectStore(MEDIA), id);
      });
      await committed(removing);
    }
  };

  let isTidied = false;
  /**
   * Once per page, as it first asks for projects. Nothing waits for it, and it is no reason for
   * anything to fail: the next page has another go.
   */
  const tidy = async () => {
    if (isTidied) return;
    isTidied = true;
    try {
      // Without locks nothing tells a project that was left behind from one that is coming in.
      const locks = lockManager();
      if (locks) await sweep(locks);
    } catch (error) {
      console.warn("Could not clean up after a project that did not arrive", error);
    }
    try {
      await sweepFiles();
    } catch (error) {
      console.warn("Could not clean up files of projects that are gone", error);
    }
  };

  /** Resolves to whether the id was free. */
  const claim = async (id: string, name: string, instance: string, folder: boolean) => {
    const transaction = (await database()).transaction(PROJECTS, "readwrite");
    const projects = transaction.objectStore(PROJECTS);
    const read = projects.get(id);
    let free = false;
    read.addEventListener("success", () => {
      free = read.result === undefined;
      const record: ProjectRecord = {
        id,
        name,
        updatedAt: Date.now(),
        incoming: true,
        instance,
        ...(folder && { folder: true }),
      };
      if (free) projects.add(record);
    });
    await committed(transaction);
    return free;
  };

  const library: ProjectLibrary = {
    async list() {
      void tidy();
      const transaction = (await database()).transaction(PROJECTS);
      const projects = await resultOf<ProjectRecord[]>(transaction.objectStore(PROJECTS).getAll());
      return projects
        .filter((project) => !project.incoming)
        .toSorted((a, b) => b.updatedAt - a.updatedAt);
    },
    async receive({ id, name, folder = false }) {
      const locks = lockManager();
      // Tidying up is no reason for this to fail. It gets another chance the next time.
      await (locks && sweep(locks))?.catch((error: unknown) => {
        console.warn("Could not clean up after a project that did not arrive", error);
      });
      // The lock comes first, so that a record of this project always has somebody holding it.
      const release = locks ? await hold(locks, incomingLock(id)) : () => {};
      if (!release) return undefined;
      const instance = newInstance();
      try {
        if (!(await claim(id, name, instance, folder))) {
          release();
          return undefined;
        }
      } catch (error) {
        release();
        throw error;
      }
      const incoming: IncomingProject = {
        media: library.media(id),
        async finish(state) {
          const transaction = (await database()).transaction([UPDATES, PROJECTS], "readwrite", {
            durability: "strict",
          });
          const record: ProjectRecord = {
            id,
            name,
            updatedAt: Date.now(),
            instance,
            ...(folder && { folder: true }),
          };
          transaction.objectStore(PROJECTS).put(record);
          transaction
            .objectStore(UPDATES)
            .add({ project: id, update: state } satisfies UpdateRecord);
          await committed(transaction);
          release();
        },
        async abandon() {
          try {
            await removeIfIncoming(id);
          } finally {
            release();
          }
        },
      };
      return incoming;
    },
    async create({ id, name, folder = false }, state) {
      const transaction = (await database()).transaction([UPDATES, PROJECTS], "readwrite");
      const record: ProjectRecord = {
        id,
        name,
        updatedAt: Date.now(),
        instance: newInstance(),
        ...(folder && { folder: true }),
      };
      transaction.objectStore(PROJECTS).add(record);
      transaction.objectStore(UPDATES).add({ project: id, update: state } satisfies UpdateRecord);
      await committed(transaction);
    },
    async open(id) {
      void tidy();
      // Without this the browser may clear the data when it runs short of space. The answer can
      // change as the site gets used, so it is worth asking every time.
      void navigator.storage?.persist?.()?.catch(() => {});
      const transaction = (await database()).transaction(PROJECTS);
      const request = transaction.objectStore(PROJECTS).get(id);
      const record = await resultOf<ProjectRecord | undefined>(request);
      return openLog(database, id, record?.instance);
    },
    media: (id) => openMedia(database, known, id),
    async remove(id, { folder = false } = {}) {
      const transaction = (await database()).transaction(allStores, "readwrite");
      const read = transaction.objectStore(PROJECTS).get(id);
      let isFolder = false;
      read.addEventListener("success", () => {
        // A folder relies on its log: it only goes with the folder, off the list of folders.
        isFolder = (read.result as ProjectRecord | undefined)?.folder === true && !folder;
        if (isFolder) transaction.abort();
        else removeFrom(transaction, id);
      });
      await committed(transaction).catch((error: unknown) => {
        if (isFolder) throw new Error(`Project ${id} is a folder: it goes with its folder`);
        throw error;
      });
      // The project is gone either way, and what stays behind gets swept up later.
      await forgetPlaces(id).catch((error: unknown) => {
        console.warn("What windows kept of a project that is gone stays for now", error);
      });
    },
    async toFolder(id) {
      // "strict", as for its log: from here on the browser keeps it by its folder.
      const transaction = (await database()).transaction(PROJECTS, "readwrite", {
        durability: "strict",
      });
      const projects = transaction.objectStore(PROJECTS);
      const read = projects.get(id);
      let isThere = false;
      read.addEventListener("success", () => {
        const record = read.result as ProjectRecord | undefined;
        if (!record || record.incoming) return;
        isThere = true;
        // Its instance stays, which is what windows of it and what they keep go by.
        if (!record.folder) projects.put({ ...record, folder: true } satisfies ProjectRecord);
      });
      await committed(transaction);
      if (!isThere) throw new Error(`No project ${id} to keep by its folder`);
    },
    async copies(id) {
      const transaction = (await database()).transaction(MEDIA);
      const index = transaction.objectStore(MEDIA).index(BY_PROJECT);
      // Records hold their files by reference, so reading them reads none of the files.
      const records = await resultOf<MediaRecord[]>(index.getAll(id));
      return records.flatMap(({ hash, file }) =>
        isMadeFile(hash) ? [] : [{ name: hash, size: file.size }],
      );
    },
    async dropCopies(id, names) {
      const transaction = (await database()).transaction([PROJECTS, MEDIA], "readwrite");
      const read = transaction.objectStore(PROJECTS).get(id);
      let isFolder = false;
      read.addEventListener("success", () => {
        const record = read.result as ProjectRecord | undefined;
        isFolder = record?.folder === true && !record.incoming;
        // The files of a project of the browser are the only ones it has.
        if (!isFolder) return;
        const media = transaction.objectStore(MEDIA);
        for (const name of names) if (!isMadeFile(name)) media.delete([id, name]);
      });
      await committed(transaction);
      if (!isFolder) throw new Error(`Project ${id} is no folder: its files are its own`);
    },
  };
  return library;
}

/**
 * Covers of projects that are there: one the editor makes as people leave a project can be done
 * after they removed it, and would bring back what went with it. The cover stays where that cannot
 * be told.
 */
function coversOfProjects(covers: CoverStore, database: () => Promise<IDBDatabase>): CoverStore {
  return {
    ...covers,
    async made(key, cover) {
      const kept = await covers.made(key, cover);
      try {
        if (!(await hasProject(database, key))) await covers.forget(key);
      } catch (error) {
        console.warn("Whether a cover still has its project could not be told", error);
      }
      return kept;
    },
  };
}

/** A place for each window on each project, for one kind of thing that windows keep. */
function createPlaces(
  kind: PlaceKind,
  projects: () => Promise<IDBDatabase>,
  factory: () => IDBFactory,
  lockManager: () => LockManager | undefined,
  memory: WindowMemory,
) {
  const database = connector(() => openPlaceDatabase(factory(), kind));
  const storeName = `${kind.name}s`;
  const placeLock = (project: string, place: string) =>
    scoped(`${PREFIX}${kind.name}.${project}.${place}`);
  const memoryKey = (project: string) => `${kind.name}.${project}`;
  let isSwept = false;

  const projectOf = async (project: string) => {
    const transaction = (await projects()).transaction(PROJECTS);
    return resultOf<ProjectRecord | undefined>(transaction.objectStore(PROJECTS).get(project));
  };

  /** Places with something in them on this project, the most recent first. */
  const keptPlaces = async (project: string, instance: string | undefined) => {
    const transaction = (await database()).transaction(storeName);
    const index = transaction.objectStore(storeName).index(BY_PROJECT);
    const records = await resultOf<PlaceRecord[]>(index.getAll(project));
    return records
      .filter((record) => record.instance === instance)
      .toSorted((a, b) => b.savedAt - a.savedAt)
      .map(({ place }) => place);
  };

  /** Takes away what belongs to a project that is gone, for all of it or for one. */
  const remove = async (isGone: (record: PlaceRecord) => boolean) => {
    const transaction = (await database()).transaction(storeName, "readwrite");
    const kept = transaction.objectStore(storeName);
    const read = kept.getAll();
    read.addEventListener("success", () => {
      for (const record of read.result as PlaceRecord[]) {
        if (isGone(record)) kept.delete([record.project, record.place]);
      }
    });
    await committed(transaction);
  };

  /**
   * What removing a project could not reach, because it is two databases and that can fail halfway.
   * Once per page is enough, and it is no reason for anything else to fail.
   */
  const sweep = async () => {
    if (isSwept) return;
    isSwept = true;
    const transaction = (await projects()).transaction(PROJECTS);
    const all = await resultOf<ProjectRecord[]>(transaction.objectStore(PROJECTS).getAll());
    const instances = new Map(all.map(({ id, instance }) => [id, instance]));
    await remove(
      ({ project, instance }) => !instances.has(project) || instances.get(project) !== instance,
    );
  };

  /** The first of these places that no window holds. */
  const firstFree = async (locks: LockManager, project: string, places: readonly string[]) => {
    for (const place of places) {
      const release = await hold(locks, placeLock(project, place));
      if (release) return { place, release };
    }
    return undefined;
  };

  /** Keeps asking for a while. Resolves to undefined when somebody else keeps holding on to it. */
  const waitFor = async (locks: LockManager, name: string, wait: number) => {
    const until = Date.now() + wait;
    for (;;) {
      const release = await hold(locks, name);
      if (release || Date.now() >= until) return release;
      await new Promise((resolve) => setTimeout(resolve, LOCK_POLL_MS));
    }
  };

  const placeOf = (
    project: string,
    place: string,
    instance: string | undefined,
    release: () => void,
  ): WindowPlace => {
    memory.write(memoryKey(project), place);
    return {
      async load() {
        const transaction = (await database()).transaction(storeName);
        const request = transaction.objectStore(storeName).get([project, place]);
        const record = await resultOf<PlaceRecord | undefined>(request);
        return record?.instance === instance ? record?.trial : undefined;
      },
      async save(trial) {
        // This starts right here, with nothing to wait for: the page may be on its way out. Asking
        // whether the project is still there first would cost that, and sweeping takes care of it.
        // "strict" for the same reason as a project: what people tried should survive a power cut.
        const transaction = (await database()).transaction(storeName, "readwrite", {
          durability: "strict",
        });
        const kept = transaction.objectStore(storeName);
        if (trial === undefined) kept.delete([project, place]);
        else {
          const record: PlaceRecord = { project, place, instance, savedAt: Date.now(), trial };
          kept.put(record);
        }
        // Committed right away, not once the page hears back: one that goes takes it back otherwise.
        transaction.commit?.();
        await committed(transaction);
      },
      close: release,
    };
  };

  const store: WindowPlaces = {
    async open(project) {
      void sweep().catch((error: unknown) => {
        console.warn("Could not clean up after projects that are gone", error);
      });
      const instance = (await projectOf(project))?.instance;
      const locks = lockManager();
      if (!locks) return placeOf(project, ONLY_PLACE, instance, () => {});
      // Its own place first: a window that comes back has to find what it left, and nothing else.
      const own = memory.read(memoryKey(project));
      if (own !== undefined) {
        const release = await waitFor(locks, placeLock(project, own), OWN_PLACE_WAIT_MS);
        if (release) return placeOf(project, own, instance, release);
      }
      const places = await keptPlaces(project, instance);
      const others = places.filter((place) => place !== own);
      let free = await firstFree(locks, project, others);
      if (!free && own === undefined && others.length > 0) {
        await new Promise((resolve) => setTimeout(resolve, LEAVING_WAIT_MS));
        free = await firstFree(locks, project, others);
      }
      if (free) return placeOf(project, free.place, instance, free.release);
      const place = newInstance();
      const release = await hold(locks, placeLock(project, place));
      return placeOf(project, place, instance, release ?? (() => {}));
    },
    async holds(project) {
      // Of the project that is there now: what one that went before it left is swept away.
      const instance = (await projectOf(project))?.instance;
      return (await keptPlaces(project, instance)).length > 0;
    },
  };
  return {
    store,
    forget: (project: string) => remove((record) => record.project === project),
  };
}

/** Where the project is in the address of the page: `/p/<project>`, and `/` is the start page. */
const PROJECT_PATH = "/p/";
/**
 * What the addresses of before 1.0 began with: `/offline`, `/offline/p/<project>` and
 * `/offline/<project>`. People have them as bookmarks: they open what they always did, and become
 * what they are now.
 */
const OLD_PATH = "/offline";

/** The project an address shows, by its path: undefined on the start page. */
export function projectOfPath(pathname: string): string | undefined {
  const isOld = pathname === OLD_PATH || pathname.startsWith(`${OLD_PATH}/`);
  const path = isOld ? pathname.slice(OLD_PATH.length) : pathname;
  const isProject = path.startsWith(PROJECT_PATH);
  if (!isProject && !isOld) return undefined;
  const id = path.slice(isProject ? PROJECT_PATH.length : 1);
  if (id === "" || id.includes("/")) return undefined;
  try {
    return decodeURIComponent(id);
  } catch {
    return undefined;
  }
}

/** The path of a project, or of the start page. */
export const pathOf = (project: string | undefined): string =>
  project === undefined ? "/" : `${PROJECT_PATH}${encodeURIComponent(project)}`;

/** Writes an address of before 1.0 (`OLD_PATH`) as it is now; what else it says stays. */
export function renewAddress(): void {
  const { pathname } = location;
  if (pathname !== OLD_PATH && !pathname.startsWith(`${OLD_PATH}/`)) return;
  const url = new URL(location.href);
  url.pathname = pathOf(projectOfPath(pathname));
  history.replaceState(history.state, "", url);
}

/**
 * The address bar has exactly the right lifetime for which project this window shows: one per
 * window, kept through a reload. What else the address says stays.
 */
function browserAddress(): ProjectAddress {
  if (typeof location !== "undefined") renewAddress();
  const at = (project: string | undefined) => {
    const url = new URL(location.href);
    url.hash = "";
    url.pathname = pathOf(project);
    // From before the project was in the path.
    url.searchParams.delete(OLD_PROJECT_PARAM);
    return url;
  };
  return {
    read: () => projectOfPath(location.pathname),
    write(id) {
      const url = at(id);
      // What else the address says stays, the part after # too.
      url.hash = location.hash;
      if (url.href !== location.href) history.replaceState(history.state, "", url);
    },
    linkTo: (id) => at(id).href,
  };
}

/**
 * Settings of the device, whose names have no scope: how the editor looks, which web/public/boot.js
 * puts on the page before the editor is there; the layouts and how panels are placed in them; the
 * keys; whether a mouse or a trackpad scrolls; which groups of the properties tab are folded up.
 */
export const DEVICE_SETTINGS: ReadonlySet<string> = new Set([
  "appearance",
  "layout",
  "keybindings",
  "input",
  "properties",
]);

/** Session storage has the lifetime of a tab, and a duplicated tab starts with a copy of it. */
function createWindowMemory(storage: () => Storage): WindowMemory {
  return {
    read(key) {
      try {
        return storage().getItem(scoped(`${PREFIX}window.${key}`)) ?? undefined;
      } catch (error) {
        console.warn("Window memory is out of reach", error);
        return undefined;
      }
    },
    write(key, value) {
      try {
        storage().setItem(scoped(`${PREFIX}window.${key}`), value);
      } catch (error) {
        console.warn("Window memory is out of reach", error);
      }
    },
  };
}

export { memoryCoverStore } from "./covers.ts";

/**
 * For tests: the browser cannot write folders, as Firefox and Safari, and projects stay in it, as a
 * test cannot answer the browser's dialog for a folder.
 */
export const PROJECTS_HERE_KEY = "animaquill.projectsInBrowser";

/**
 * Whether a browser is Safari, by its name: no interface says that it clears what a site stores
 * after seven days without a visit, which is what this is for.
 */
export const isSafariAgent = (agent: string): boolean =>
  /Safari\//.test(agent) &&
  !/Chrome\/|Chromium\/|CriOS\/|FxiOS\/|EdgiOS\/|Edg\/|Android/.test(agent);

/**
 * Whether the browser keeps what the editor stores, as `navigator.storage` says, see
 * `StoragePersistence`. Safari is the one that clears it after seven days without a visit: no
 * interface says so, so its name does, and an installed app is not cleared.
 */
export function browserPersistence(
  local: () => Storage = () => localStorage,
): StoragePersistence | undefined {
  if (typeof navigator === "undefined") return undefined;
  const storage = navigator.storage as StorageManager | undefined;
  const agent = navigator.userAgent;
  const isSafari = isSafariAgent(agent);
  const isInstalled =
    (navigator as { standalone?: boolean }).standalone === true ||
    (typeof matchMedia === "function" && matchMedia("(display-mode: standalone)").matches);
  const asked = () => {
    try {
      return local().getItem(PERSIST_ASKED_KEY) === "yes";
    } catch {
      return false;
    }
  };
  return {
    // A browser without the interface keeps nothing for good: Safari before 15.2.
    persisted: async () =>
      typeof storage?.persisted === "function" ? storage.persisted().catch(() => false) : false,
    persist: async () => {
      if (typeof storage?.persist !== "function") return false;
      if (asked())
        return typeof storage.persisted === "function"
          ? storage.persisted().catch(() => false)
          : false;
      try {
        local().setItem(PERSIST_ASKED_KEY, "yes");
      } catch {
        // Asked again next time, then.
      }
      return storage.persist().catch(() => false);
    },
    wasAsked: asked,
    askAgain: async () => {
      if (typeof storage?.persist !== "function") return false;
      try {
        local().setItem(PERSIST_ASKED_KEY, "yes");
      } catch {
        // It was asked all the same.
      }
      return storage.persist().catch(() => false);
    },
    clearsWhenIdle: isSafari && !isInstalled,
  };
}

/** Where this browser remembers that it was asked to keep what the site stores, see `persist`. */
const PERSIST_ASKED_KEY = "animaquill.persistAsked";

function keepsProjectsHere(storage: () => Storage): boolean {
  try {
    return storage().getItem(PROJECTS_HERE_KEY) === "yes";
  } catch {
    return false;
  }
}

/**
 * The host of the editor in a browser: projects in folders on this computer, or in the browser
 * where it cannot write folders, and everything else the editor keeps in the browser.
 */
export function createHost(
  storage: () => Storage = () => localStorage,
  database: () => IDBFactory = () => indexedDB,
  windowStorage: () => Storage = () => sessionStorage,
  locks: () => LockManager | undefined = () => navigator.locks,
): Host {
  const keyOf = (key: string) => (DEVICE_SETTINGS.has(key) ? PREFIX + key : scoped(PREFIX + key));
  const settings: SettingsStore = {
    async load(key) {
      const text = storage().getItem(keyOf(key));
      return text === null ? undefined : JSON.parse(text);
    },
    async save(key, value) {
      storage().setItem(keyOf(key), JSON.stringify(value));
    },
    async remove(key) {
      storage().removeItem(keyOf(key));
    },
    listen(key, listener) {
      // The browser tells every window but the one that wrote.
      const onStorage = (event: StorageEvent) => {
        if (event.key !== keyOf(key) || event.newValue === null) return;
        try {
          listener(JSON.parse(event.newValue));
        } catch (error) {
          console.warn(`Setting ${key} from another window is unreadable`, error);
        }
      };
      addEventListener("storage", onStorage);
      return () => removeEventListener("storage", onStorage);
    },
  };
  const windowMemory = createWindowMemory(windowStorage);
  const projects = connector(() => openDatabase(database()));
  const trials = createPlaces(TRIALS, projects, database, locks, windowMemory);
  const drafts = createPlaces(DRAFTS, projects, database, locks, windowMemory);
  const exports = createExportStore(database, locks);
  const takes = browserTakes(database, locks);
  const chats = browserChats(database);
  const covers = coversOfProjects(browserCoverStore(database), projects);
  const undo = browserUndo(database, locks);
  const unsent = browserUnsentWords(storage);
  // What an export kept of a project that is gone would only take room on the disk.
  const forget = async (project: string) => {
    unsent.write(project, undefined);
    await Promise.all([
      trials.forget(project),
      drafts.forget(project),
      chats.forget(project).catch(() => {}),
      covers.forget(project).catch(() => {}),
      undo.forget(project).catch(() => {}),
      takes.forget(project).catch(() => {}),
    ]);
    for (const saved of await exports.list(project).catch(() => [])) {
      // One that a window is at is that window's to finish or give up.
      const release = await exports.claim(saved.id);
      if (!release) continue;
      await exports.remove(saved.id).catch(() => {});
      release();
      // Its file too, while that is still the empty one it made. Nothing asks about it now, and
      // without knowing where the other exports go it stays.
      const all = await exports.all().catch(() => undefined);
      if (!all) continue;
      await dropTarget(
        saved.target,
        all.map(({ target }) => target),
        false,
      ).catch(() => {});
    }
  };
  // Read right where they are kept: `localFolders` is not there in every browser, and the records
  // of folders can be all the same.
  const folderRecords = createRecordStore(database);
  const folderIds = async () => new Set((await folderRecords.list()).map(({ id }) => id));
  const persistence = browserPersistence(storage);
  const localFolders = keepsProjectsHere(storage)
    ? undefined
    : browserLocalFolders(database, locks);
  return {
    settings,
    projects: createLibrary(projects, () => blobsKnown(database), locks, forget, folderIds),
    address: browserAddress(),
    windowMemory,
    unsent,
    unsentFiles: browserUnsentFiles(database),
    folders: browserFolders(),
    ...(localFolders && {
      localFolders,
      newProjectPlace: browserNewProjectPlace(localFolders, database),
    }),
    ...(persistence && { persistence }),
    trials: trials.store,
    drafts: drafts.store,
    exports,
    takes,
    caches: createWorkCache(database),
    presence: browserPresence(locks),
    agentPost: browserAgents({ database, locks, storage }),
    keys: browserKeys(database),
    chats,
    chatImages: browserChatImages(database),
    organizer: browserOrganizer(database),
    covers,
    undo,
  };
}

/** Where people last put a new project, see `NewProjectPlace`. */
const PLACE_DATABASE = "animaquill-saved-folders";
const PLACE_STORE = "folders";
const PLACE_KEY = ["place", "newProject"];

export function browserNewProjectPlace(
  folders: Pick<LocalFolders, "keep" | "fromKept">,
  factory: () => IDBFactory = () => indexedDB,
): NewProjectPlace {
  const database = connector(() => {
    const request = factory().open(scoped(PLACE_DATABASE), 1);
    request.addEventListener("upgradeneeded", () => {
      request.result.createObjectStore(PLACE_STORE);
    });
    return resultOf(request);
  });
  return {
    async get() {
      const read = (await database()).transaction(PLACE_STORE).objectStore(PLACE_STORE);
      return folders.fromKept(await resultOf<unknown>(read.get(PLACE_KEY)));
    },
    async put(folder) {
      const transaction = (await database()).transaction(PLACE_STORE, "readwrite");
      transaction.objectStore(PLACE_STORE).put(folders.keep(folder), PLACE_KEY);
      await committed(transaction);
    },
  };
}
