import { scoped } from "./scope.ts";
import type {
  OrganizerContent,
  ProjectGroup,
  ProjectMarks,
  ProjectMarksChange,
  ProjectOrganizer,
  PutGroupOutcome,
} from "./index.ts";

/** How long the name of a group of projects can be, in characters, see `ProjectGroup`. */
export const MAX_GROUP_NAME = 60;

/** What two names of groups are the same by: whatever the case and width of their letters. */
export const groupNameKey = (name: string): string =>
  name.trim().normalize("NFKC").toLocaleLowerCase("zh-CN");

/**
 * What no name of a group has: control and format characters, as a tab pasted from a table, or a
 * space of no width that makes two names look the same; and the separators of lines and paragraphs.
 */
const NOT_IN_NAMES = /[\p{Cc}\p{Cf}\u2028\u2029]/gu;

/** What a name becomes as it is kept: what no name has becomes a space, and it is trimmed. */
export const cleanGroupName = (name: string): string => name.replace(NOT_IN_NAMES, " ").trim();

/**
 * How people organise their projects on the start page, see `ProjectOrganizer`: a database of its
 * own, like what is being tried, as a new version of the main database would lock out every page
 * that is still open, for something that is not even a project.
 */
const DATABASE = "animaquill-organizer";
const VERSION = 1;
const MARKS = "marks";
const GROUPS = "groups";
/** How the windows of this browser tell each other that something changed. */
const CHANNEL = "animaquill.organizer";

interface MarksRecord extends ProjectMarks {
  readonly project: string;
}

/**
 * The fields of `change` over those of `before`: what is missing stays as it was. Only the star
 * and the group move `at` on.
 */
export function mergeMarks(
  before: ProjectMarks | undefined,
  change: ProjectMarksChange,
): ProjectMarks {
  const openedAt = change.openedAt ?? before?.openedAt;
  const starredAt = change.starredAt !== undefined ? change.starredAt : before?.starredAt;
  const group = change.group !== undefined ? change.group : before?.group;
  const organizing = change.starredAt !== undefined || change.group !== undefined;
  return {
    ...(openedAt !== undefined && { openedAt }),
    ...(starredAt !== undefined && { starredAt }),
    ...(group !== undefined && { group }),
    at: organizing || before === undefined ? change.at : before.at,
  };
}

/** Whether `group` may take the place of `before`, among `all`, see `ProjectOrganizer.putGroup`. */
function decideGroup(
  before: ProjectGroup | undefined,
  group: ProjectGroup,
  all: readonly ProjectGroup[],
): PutGroupOutcome {
  if (before && before.at > group.at) return "older";
  // One taken away stays so.
  if (before?.deleted && !group.deleted) return "older";
  if (group.deleted) return "kept";
  const key = groupNameKey(group.name);
  const other = all.find(
    (each) => each.id !== group.id && !each.deleted && groupNameKey(each.name) === key,
  );
  return other ? { taken: other.id } : "kept";
}

/** What is kept of a project, without what it is kept by. */
function marksOf({ project: _project, ...marks }: MarksRecord): ProjectMarks {
  return marks;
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
    database.createObjectStore(MARKS, { keyPath: "project" });
    database.createObjectStore(GROUPS, { keyPath: "id" });
  });
  return resultOf(request);
}

/** What tells the other windows, and hears them: a `BroadcastChannel` in a browser. */
export interface OrganizerChannel {
  post(): void;
  listen(listener: () => void): () => void;
}

function broadcastChannel(): OrganizerChannel | undefined {
  if (typeof BroadcastChannel === "undefined") return undefined;
  const channel = new BroadcastChannel(scoped(CHANNEL));
  return {
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- not a window
    post: () => channel.postMessage("changed"),
    listen(listener) {
      const onMessage = () => listener();
      channel.addEventListener("message", onMessage);
      return () => channel.removeEventListener("message", onMessage);
    },
  };
}

/** Listeners of this window, told of what other windows say too, through `channel`. */
function windowListeners(channel: () => OrganizerChannel | undefined) {
  const listeners = new Set<() => void>();
  let others: OrganizerChannel | undefined;
  let isChannelMade = false;
  const tell = () => {
    for (const listener of listeners) listener();
  };
  const othersOf = () => {
    if (!isChannelMade) {
      isChannelMade = true;
      try {
        others = channel();
      } catch (error) {
        console.warn("The other windows cannot be told about the start page", error);
      }
      others?.listen(tell);
    }
    return others;
  };
  return {
    tell,
    /** This window changed something: every window hears of it. */
    changed: () => {
      tell();
      othersOf()?.post();
    },
    listen(listener: () => void) {
      othersOf();
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** In IndexedDB, shared by every window of this browser. */
export function browserOrganizer(
  factory: () => IDBFactory = () => indexedDB,
  channel: () => OrganizerChannel | undefined = broadcastChannel,
): ProjectOrganizer {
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
  const windows = windowListeners(channel);
  const write = async (stores: string[], work: (transaction: IDBTransaction) => void) => {
    const transaction = (await database()).transaction(stores, "readwrite");
    work(transaction);
    await committed(transaction);
    windows.changed();
  };

  return {
    async read() {
      const transaction = (await database()).transaction([MARKS, GROUPS], "readonly");
      const [marks, groups] = await Promise.all([
        resultOf(transaction.objectStore(MARKS).getAll() as IDBRequest<MarksRecord[]>),
        resultOf(transaction.objectStore(GROUPS).getAll() as IDBRequest<ProjectGroup[]>),
      ]);
      return { marks: new Map(marks.map((kept) => [kept.project, marksOf(kept)])), groups };
    },
    mark: (project, change) =>
      write([MARKS], (transaction) => {
        const store = transaction.objectStore(MARKS);
        // Read and written in one go: what another window changes meanwhile waits for it.
        const request = store.get(project) as IDBRequest<MarksRecord | undefined>;
        request.addEventListener("success", () => {
          store.put({ project, ...mergeMarks(request.result, change) });
        });
      }),
    async putGroup(group) {
      let outcome: PutGroupOutcome = "kept";
      await write([GROUPS], (transaction) => {
        // All of them, read and written in one go: another window that keeps one meanwhile waits.
        const store = transaction.objectStore(GROUPS);
        const request = store.getAll() as IDBRequest<ProjectGroup[]>;
        request.addEventListener("success", () => {
          const all = request.result;
          outcome = decideGroup(
            all.find((each) => each.id === group.id),
            group,
            all,
          );
          if (outcome === "kept") store.put(group);
        });
      });
      return outcome;
    },
    forget: (project) =>
      write([MARKS], (transaction) => transaction.objectStore(MARKS).delete(project)),
    listen: windows.listen,
  };
}

/** In memory, for tests and for hosts that keep nothing: one per page. */
export function memoryOrganizer(): ProjectOrganizer {
  const marks = new Map<string, ProjectMarks>();
  const groups = new Map<string, ProjectGroup>();
  const listeners = new Set<() => void>();
  const changed = () => {
    for (const listener of listeners) listener();
  };
  return {
    read: async (): Promise<OrganizerContent> => ({
      marks: new Map(marks),
      groups: [...groups.values()],
    }),
    async mark(project, change) {
      marks.set(project, mergeMarks(marks.get(project), change));
      changed();
    },
    async putGroup(group) {
      const outcome = decideGroup(groups.get(group.id), group, [...groups.values()]);
      if (outcome === "kept") {
        groups.set(group.id, group);
        changed();
      }
      return outcome;
    },
    async forget(project) {
      marks.delete(project);
      changed();
    },
    listen(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
