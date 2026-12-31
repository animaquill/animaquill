import type { AgentPost } from "./agents.ts";
import type { ServiceSecret } from "./service-secrets.ts";
import type { UnsentFiles, UnsentWords } from "./unsent.ts";
import type { TakeStore } from "./takes.ts";

export {
  KEYS_DATABASE,
  MAX_CHATS_PER_PROJECT,
  memoryChatImages,
  memoryChats,
  memoryKeys,
} from "./ai.ts";
export { urlHasSecret, type SecretHeaders, type ServiceSecret } from "./service-secrets.ts";
export {
  MODEL_CATALOG_MAX_AGE_MS,
  MODELS_DEV_URL,
  flattenModelsDev,
  readModelCatalog,
  recommendFromCatalog,
  type CatalogCost,
  type CatalogEntry,
  type CatalogMatch,
  type CatalogPreset,
  type CatalogPrice,
  type CatalogRecommendation,
  type ModelCatalog,
} from "./model-catalog.ts";
export {
  cleanGroupName,
  groupNameKey,
  MAX_GROUP_NAME,
  memoryOrganizer,
  mergeMarks,
} from "./organizer.ts";
export { chromeRefuses, isRefusedByChrome } from "./chrome-names.ts";
export {
  memoryUnsentFiles,
  memoryUnsentWords,
  UNSENT_START,
  unsentFileKey,
  type UnsentFiles,
  type UnsentWords,
} from "./unsent.ts";
export { NotAZip, zipSource } from "./unzip.ts";
export {
  MemoryUndoPlace,
  UNDO_DATABASE,
  UNDO_DAYS,
  UNDO_KEPT,
  browserUndo,
  memoryUndo,
  undoDropped,
} from "./undo.ts";
export {
  MAX_NAME_LENGTH,
  MAX_PATH_LENGTH,
  isSafeName,
  isSafePath,
  folderNameFor,
  newNameFor,
  sameNameKey,
} from "./paths.ts";
export {
  AI_RELAY_META,
  aiRelayOf,
  relayAddressOf,
  relayFetch,
  relayRefusalBody,
  relayRefusalIn,
  RELAY_REFUSED_STATUS,
  type AiRelay,
  type RelayRefusal,
} from "./ai-relay.ts";
export { RELAY_PORTS_KEY, RELAY_TRUST_KEY, STORAGE_SCOPE, scoped } from "./scope.ts";
export type {
  AgentPost,
  AgentRoom,
  AgentRoomEvents,
  AgentRosterEntry,
  PostedMail,
} from "./agents.ts";
export type { SavedTake, TakeStore } from "./takes.ts";

/** What the editor needs from the place it runs in: a browser, or a test. */
export interface Host {
  readonly settings: SettingsStore;
  readonly projects: ProjectLibrary;
  readonly address: ProjectAddress;
  readonly windowMemory: WindowMemory;
  /** What people wrote and did not send, see `UnsentWords`. Without it, it goes with the window. */
  readonly unsent?: UnsentWords;
  /** The files that go with what is written on the start page, see `UnsentFiles`. */
  readonly unsentFiles?: UnsentFiles;
  /** The way to folders outside of the host, which is how projects get in and out. */
  readonly folders: FolderAccess;
  /**
   * Folders on this computer that the editor reads and writes as people work, such as the folder of
   * a project. Missing where the browser does not let a page write to folders.
   */
  readonly localFolders?: LocalFolders;
  /** Where what people are trying out waits until they save it or give up on it. */
  readonly trials: TrialStore;
  /** Where code that people typed and did not save waits, so that a crash does not take it. */
  readonly drafts: DraftStore;
  /**
   * What it takes to take back AI tasks and batches of files after a reload, on this device only,
   * see `UndoStore`. Without it that lasts as long as the page.
   */
  readonly undo?: UndoStore;
  /** Where an export keeps what it has done, so that a reload or a crash costs only a little. */
  readonly exports: ExportStore;
  /** Where voices wait until they are in their project. Without it nothing can be recorded. */
  readonly takes?: TakeStore;
  /** What the editor worked out and can work out again, kept to save time. Optional: see `WorkCache`. */
  readonly caches?: WorkCache;
  /** Which windows have which projects open. Without it every window is on its own. */
  readonly presence?: ProjectPresence;
  /**
   * Where the conversations and AI tools of a project in the windows of this browser see each
   * other and leave each other messages, see `AgentPost`. Without it each window is on its own.
   */
  readonly agentPost?: AgentPost;
  /**
   * What is secret of the AI services people set up (their keys, addresses and headers), on this
   * device only: not in projects, and never in a report. Without it they last as long as the page.
   */
  readonly keys?: KeyStore;
  /** Conversations with AI in the browser, by project. Without it they last as long as the page. */
  readonly chats?: ChatStore;
  /**
   * The pictures of those conversations, by what they are: a conversation keeps only which picture
   * (`ChatImageRef`). Without it they last as long as the page.
   */
  readonly chatImages?: ChatImageStore;
  /**
   * Whether the browser keeps what the editor stores in it until people clear it themselves, and
   * asks for that, see `StoragePersistence`. Without it nothing is known about it.
   */
  readonly persistence?: StoragePersistence;
  /**
   * Where people last put a new project, in a folder of its own inside: the place the next one
   * starts out in. Missing where folders cannot be kept.
   */
  readonly newProjectPlace?: NewProjectPlace;
  /**
   * How people organise their projects on the start page, in this browser: which they starred, which
   * group each is in, and when each was last opened here, see `ProjectOrganizer`.
   */
  readonly organizer: ProjectOrganizer;
  /**
   * The covers of projects for the cards of the start page, in this browser, see `CoverStore`.
   * Without it cards show a colour and a letter.
   */
  readonly covers?: CoverStore;
}

/**
 * A small picture of a frame of a project, for its card on the start page. Never part of the
 * project: making one changes nothing of it.
 */
export interface ProjectCover {
  /** A WebP or a JPEG of a few dozen kilobytes at most, see `COVER_BYTES`. */
  readonly picture: Blob;
  /** When it was made, in ms since 1970. */
  readonly at: number;
  /** What it is known by, see `coverEtag`. */
  readonly etag: string;
  /** How long the main timeline was then, in milliseconds. */
  readonly durationMs?: number;
  /** What the project was when the editor made it, as the editor tells versions apart. */
  readonly made?: string;
  /**
   * People chose the picture themselves: one the editor makes does not take its place, until
   * people go back to those, see `auto`.
   */
  readonly chosen?: true;
  /** The last picture the editor made while people had one of their own, to go back to. */
  readonly auto?: { readonly picture: Blob; readonly at: number; readonly etag: string };
}

/**
 * What is kept of a project once the editor made `made` of it, where `before` was kept: `made`, but
 * the picture of `before` where it is the same; or where people chose `before`, that with `made` as
 * what to go back to, and how long the timeline is now.
 */
export function mergeMade(before: ProjectCover | undefined, made: ProjectCover): ProjectCover {
  if (before?.chosen) {
    const { durationMs, made: version } = made;
    return {
      ...before,
      auto: { picture: made.picture, at: made.at, etag: made.etag },
      ...(durationMs !== undefined && { durationMs }),
      ...(version !== undefined && { made: version }),
    };
  }
  const { chosen: _chosen, auto: _auto, ...plain } = made;
  return { ...plain, ...(before?.etag === made.etag && { picture: before.picture }) };
}

/** The bytes a cover may have at most. */
export const COVER_BYTES = 64 * 1024;

/**
 * Where this browser keeps covers: by the number it keeps a project by (a folder, see
 * `FolderRecord.id`, or a project of the browser). Shared by every window. Rejects where it cannot
 * be read or written: cards then show a colour and a letter.
 */
export interface CoverStore {
  /** What is kept of each of `keys` that has a cover. */
  read(keys: readonly string[]): Promise<ReadonlyMap<string, ProjectCover>>;
  /** Keeps a cover in place of the one there was. */
  put(key: string, cover: ProjectCover): Promise<void>;
  /**
   * Keeps a cover the editor made, in one step with what other windows do, see `mergeMade`: in
   * place of the one there was, unless people chose that, which stays with this one as its `auto`.
   * Resolves to what is kept now.
   */
  made(key: string, cover: ProjectCover): Promise<ProjectCover>;
  forget(key: string): Promise<void>;
  /** Hears which cover any window changed, also this one. Returns how to stop listening. */
  listen(listener: (key: string) => void): () => void;
}

/**
 * What a cover is known by: the start of the SHA-256 of its bytes, base64url. The same picture is
 * the same etag.
 */
export async function coverEtag(picture: Blob): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", await picture.arrayBuffer()));
  let binary = "";
  for (const byte of digest) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "").slice(0, 22);
}

/**
 * How people organise a project on the start page: kept in this browser, by the number it keeps a
 * project by (a folder, see `FolderRecord.id`, or a project of the browser).
 */
export interface ProjectMarks {
  /** When it was last opened here. */
  readonly openedAt?: number;
  /** When people starred it; null where they took the star away again. */
  readonly starredAt?: number | null;
  /** The id of its group, see `ProjectGroup`; null where people took it out of its group. */
  readonly group?: string | null;
  /** When the star or the group was last changed, in milliseconds since 1970. */
  readonly at: number;
}

/** What changes of the marks of a project, at `at`: what is missing stays as it is. */
export type ProjectMarksChange = Partial<Pick<ProjectMarks, "openedAt" | "starredAt" | "group">> & {
  readonly at: number;
};

/**
 * A group of projects on the start page: one level, a project in one at most. Not called a folder,
 * which is one on the computer.
 */
export interface ProjectGroup {
  /** Made at random when the group is, and never changes. */
  readonly id: string;
  readonly name: string;
  /** When it was last changed, in milliseconds since 1970. */
  readonly at: number;
  /** Taken away. It stays, so that what says it is in it is in none. */
  readonly deleted?: true;
}

/** What came of keeping a group, see `ProjectOrganizer.putGroup`. */
export type PutGroupOutcome = "kept" | "older" | { readonly taken: string };

/** Everything that is kept about how projects are organised. */
export interface OrganizerContent {
  /** By what each project is kept by, see `ProjectMarks`. */
  readonly marks: ReadonlyMap<string, ProjectMarks>;
  /** Including those taken away, see `ProjectGroup.deleted`. */
  readonly groups: readonly ProjectGroup[];
}

/**
 * Where the start page keeps how people organise their projects: in this browser, shared by every
 * window of it. Rejects where it cannot be read or written: the start page then lists projects as
 * they are, without stars or groups, or says that nothing changed.
 */
export interface ProjectOrganizer {
  read(): Promise<OrganizerContent>;
  /** Changes what is given of the marks of a project, see `ProjectMarksChange`. */
  mark(project: string, change: ProjectMarksChange): Promise<void>;
  /**
   * Keeps a group, in place of the one with the same id, in one step with what another window does:
   * "older" where that one was changed later than `group.at` already, as taken away in another
   * window, and nothing changes; `taken` where another group that is there has this name, whatever
   * the case or width of its letters, and nothing changes either.
   */
  putGroup(group: ProjectGroup): Promise<PutGroupOutcome>;
  /** Forgets the marks of a project, as one that is gone. */
  forget(project: string): Promise<void>;
  /** What any window changed, also this one. Returns how to stop listening. */
  listen(listener: () => void): () => void;
}

/**
 * Whether the browser may clear what the editor stores in it by itself, as when the disk is nearly
 * full: projects that are only in this browser, conversations and keys of AI services would go with
 * it.
 */
export interface StoragePersistence {
  /** Whether the browser said it keeps what the editor stores until people clear it. Never rejects. */
  persisted(): Promise<boolean>;
  /**
   * Asks the browser to keep it so, once for this browser: after that it says what it said then.
   * Resolves to whether it does now. Never rejects.
   */
  persist(): Promise<boolean>;
  /**
   * Whether the browser was asked before, by any page of this site: people heard about what it
   * said then, and are not told again.
   */
  wasAsked(): boolean;
  /**
   * Asks the browser again, as people ask for it in the settings, even where it was asked before:
   * some browsers say yes later, as once the site is installed or bookmarked. Resolves to whether
   * it keeps it now. Never rejects. Missing where asking again is no different from `persist`.
   */
  askAgain?(): Promise<boolean>;
  /**
   * The browser clears what a page stores once people did not visit it for days, as Safari does
   * after seven, unless it keeps it for good or the page is installed as an app.
   */
  readonly clearsWhenIdle: boolean;
}

/** Which windows of this browser have which projects open. */
export interface ProjectPresence {
  /** This window has a project open, by what the browser keeps it by, until this returns. */
  enter(project: string): () => void;
  /**
   * How many other windows have the project open now, as far as the browser can tell. Rejects
   * where it cannot tell at all, which is not the same as none: one may have it open then.
   */
  others(project: string): Promise<number>;
  /** Tells the other windows that a project is a folder now, see `onMoved`. */
  moved(project: string): void;
  /** What another window says about a project that moved into a folder. Returns how to stop. */
  onMoved(listener: (project: string) => void): () => void;
}

/** An export that stopped before it was finished, and can go on from where it got. */
export interface SavedExport {
  readonly id: string;
  readonly project: string;
  /** Milliseconds since 1970. */
  readonly savedAt: number;
  /** Where the finished file goes, as `GrowingFile.target` had it. */
  readonly target: unknown;
  /** What the editor needs to go on. The host keeps it as it is. */
  readonly state: unknown;
}

/** Encoded media of an export, a piece at a time, as the editor wrote it. */
export interface ExportPiece {
  /** From 0, in the order they were written. */
  readonly seq: number;
  readonly data: Blob;
  /** What is in it, which only the editor reads. */
  readonly index: unknown;
}

/**
 * What an export has done. It is kept on this device only, and goes away when the export is
 * finished or given up. The pieces are on the disk as soon as `addPiece` resolves, so that whatever
 * happens to the page then, they are there for the next one.
 */
export interface ExportStore {
  list(project: string): Promise<readonly SavedExport[]>;
  /** Of all projects, for people to see what takes room. */
  all(): Promise<readonly SavedExport[]>;
  save(saved: SavedExport): Promise<void>;
  /**
   * Rejects with a "NotFoundError" when the export is not there, or not any more: its pieces would
   * stay forever.
   */
  addPiece(id: string, track: string, piece: ExportPiece): Promise<void>;
  /** The pieces of a track in order, a few at a time, so that they never all are in memory. */
  pieces(id: string, track: string): AsyncIterable<ExportPiece>;
  /** Takes away the pieces of a track from this one on. */
  dropPieces(id: string, track: string, from: number): Promise<void>;
  /** The export and all its pieces. */
  remove(id: string): Promise<void>;
  /**
   * Makes sure that no other window works on an export at the same time. Resolves to how to let go,
   * or to undefined when another window has it. A window that goes away lets go by itself.
   */
  claim(id: string): Promise<(() => void) | undefined>;
}

/**
 * What the editor worked out and can work out again, such as what the code of a scene registered,
 * kept on this device so that the next time does not have to wait for it. Losing any of it does no
 * harm, so nothing here fails: what cannot be read is not there, and what cannot be kept is not
 * kept. The host decides how much it keeps, and what goes first. Values must survive JSON.
 */
export interface WorkCache {
  /** Resolves to undefined when nothing is kept under this key. */
  read(key: string): Promise<unknown>;
  write(key: string, value: unknown): Promise<void>;
}

/**
 * What is secret of the AI services people set up, by the service: the key, the address and the
 * headers (`ServiceSecret`). They stay apart from everything else, so that nothing that reads
 * settings, projects or reports can come across them.
 */
export interface KeyStore {
  /** Where they are, to tell people: the name of the database in the browser. */
  readonly where: string | undefined;
  read(service: string): Promise<ServiceSecret | undefined>;
  /** The services that have anything secret kept, a key or not. */
  list(): Promise<readonly string[]>;
  write(service: string, secret: ServiceSecret): Promise<void>;
  /**
   * Changes what is secret of a service from what is kept now, at once, so that another window
   * changing another part of it meanwhile keeps its change: `change` gets what is kept (undefined
   * where nothing is) and says what is to be kept instead; nothing, or nothing in it, takes it
   * away. Resolves to what is kept then. Where what is kept cannot be read, nothing is written.
   */
  update(
    service: string,
    change: (before: ServiceSecret | undefined) => ServiceSecret | undefined,
  ): Promise<ServiceSecret | undefined>;
  remove(service: string): Promise<void>;
  clear(): Promise<void>;
}

export interface SavedChatSummary {
  readonly id: string;
  readonly project: string;
  /** What it is about, for people to find it again. */
  readonly title: string;
  /** Milliseconds since 1970. */
  readonly updatedAt: number;
  /** Who named it: people (`user`), whose name stays, or the editor and the model (`auto`). */
  readonly titleBy?: "auto" | "user";
  /** How many objects of the project AI changed in it. */
  readonly changes?: number;
  /** AI asked people something in its last turn, which waits for their answer. */
  readonly asking?: true;
  /** The conversation it was copied from, up to which turn (from 1). */
  readonly forkedFrom?: { readonly title: string; readonly turn: number };
  /** What people call the model it had as it was kept last ("GPT-6.1 Sol"). Older ones do not say. */
  readonly modelName?: string;
}

/** A conversation as it was kept. What was said is the editor's to read, see `readEntry`. */
export interface SavedChat extends SavedChatSummary {
  readonly entries: readonly unknown[];
  /** What the tools keep of the conversation, such as what AI read: the editor's to read back. */
  readonly caller?: unknown;
  /** The model it uses, by the id of the service and the name of the model; else the default. */
  readonly model?: { readonly service: string; readonly model: string };
  /** How hard its model reasons, as people chose for it (`ReasoningLevel`); else as set up. */
  readonly reasoning?: string;
  /**
   * Models whose model pack people chose again while in this conversation, by name: its next answer
   * with such a model takes the pack chosen for it then, rather than the one it began with.
   */
  readonly repick?: readonly string[];
  /**
   * People asked for a plan first ("先出方案"): what its next message goes with. Each message keeps
   * whether it did, so that this is only the switch as it is now.
   */
  readonly planFirst?: true;
  /**
   * What people sent in a tab that was handing the conversation to another one, for that one to
   * send (the editor's to read back). Only while it goes from one tab to another.
   */
  readonly queued?: readonly unknown[];
}

/** Conversations with AI by project. Only so many of a project are kept, the oldest go first. */
export interface ChatStore {
  /** Newest first, without what was said. */
  list(project: string): Promise<readonly SavedChatSummary[]>;
  load(project: string, id: string): Promise<SavedChat | undefined>;
  save(chat: SavedChat): Promise<void>;
  remove(project: string, id: string): Promise<void>;
  /** All of a project, for a project that is gone. */
  forget(project: string): Promise<void>;
  /**
   * How many conversations there are of each project that has any, and about how many bytes they
   * take, for people to see what takes room. Missing where the host cannot tell.
   */
  usage?(): Promise<readonly ChatUsage[]>;
}

/** Which picture, as a conversation keeps it: by the SHA-256 of its bytes. */
export interface ChatImageRef {
  /** `sha256:` and the hash of its bytes, in hex. */
  readonly image: string;
  readonly type: string;
  readonly width: number;
  readonly height: number;
  readonly bytes: number;
}

/**
 * The pictures of conversations on this device, each once however many conversations and drafts
 * have it: what goes with a message, such as a frame of the project.
 */
export interface ChatImageStore {
  /** Keeps a picture, and says which it is. The same bytes are the same picture. */
  save(
    blob: Blob,
    size: { readonly width: number; readonly height: number },
  ): Promise<ChatImageRef>;
  /** A picture kept here; nothing where it is not. */
  read(image: string): Promise<Blob | undefined>;
  /** Every picture kept here, and how many bytes it takes. */
  keys(): Promise<readonly { readonly image: string; readonly bytes: number }[]>;
  /** Takes pictures away, such as those no conversation and no draft has any more. */
  delete(images: readonly string[]): Promise<void>;
}

/** The conversations of a project, as `ChatStore.usage` counts them. */
export interface ChatUsage {
  readonly project: string;
  readonly count: number;
  readonly bytes: number;
}

/**
 * Which project this window shows. It belongs to the window, unlike settings, which all windows
 * share: nothing that happens in another window may change it, and it survives a reload.
 */
export interface ProjectAddress {
  read(): string | undefined;
  write(id: string | undefined): void;
  /**
   * The address of a window that shows this project, for a link that opens it in a new tab. Missing
   * where a window cannot be asked for a project that way.
   */
  linkTo?(id: string): string;
}

/** Where people last put a new project, see `Host.newProjectPlace`. */
export interface NewProjectPlace {
  /** Undefined where people never chose one. */
  get(): Promise<LocalFolder | undefined>;
  put(folder: LocalFolder): Promise<void>;
}

/**
 * What this window is doing, apart from which project it shows, such as its workspace. Like the
 * address it belongs to the window and survives a reload, but it stays out of links. Losing it does
 * no harm, so neither method fails: without it the window behaves like a new one.
 */
export interface WindowMemory {
  read(key: string): string | undefined;
  write(key: string, value: string): void;
}

/**
 * Preferences of the person using the editor, such as the layout, shared by all windows. What one
 * window is doing right now does not belong here. Values must survive JSON.
 * Both `load` and `save` reject when the store cannot do its job, and the caller decides what to
 * tell people.
 */
export interface SettingsStore {
  /** Resolves to undefined when nothing has been saved under this key. */
  load(key: string): Promise<unknown>;
  save(key: string, value: unknown): Promise<void>;
  /**
   * What other windows save under this key, so that saving here does not bring back an old value.
   * Returns how to stop listening.
   */
  listen(key: string, listener: (value: unknown) => void): () => void;
  /**
   * Forgets what is saved under this key, as if nothing ever was: other windows are not told.
   * Missing where the store cannot.
   */
  remove?(key: string): Promise<void>;
}

/**
 * What is being tried out on projects, kept on this device only. It is not part of a project: it is
 * there so that a reload or a crash costs nothing, and the host keeps whatever it gets as it is.
 */
/** Something a window keeps on a project for itself until it is done with it. */
export interface WindowPlaces {
  /**
   * Gets a window a place of its own on a project, since two windows try out different things. A
   * window that was reloaded or crashed finds the place it had. Other places that no window has any
   * more go to the next window that needs one, the most recent one first. Rejects when the host
   * cannot keep anything.
   */
  open(project: string): Promise<WindowPlace>;
  /**
   * Whether a place on a project holds something, whichever window left it there, and whether or
   * not a window has it now: it goes with the project when the host lets go of the project, which
   * is what people are told before that. Missing where the host cannot tell.
   */
  holds?(project: string): Promise<boolean>;
}

export interface WindowPlace {
  /** Resolves to undefined when nothing is kept here. */
  load(): Promise<unknown>;
  /** Replaces what is kept. Undefined leaves nothing. Rejects when it could not be kept. */
  save(kept: unknown): Promise<void>;
  /** Lets go of the place. What is kept stays, for the next window. */
  close(): void;
}

/**
 * One undo log of a project, by its origin: an AI task or a batch of files. The host keeps what it
 * gets as it is.
 */
export interface SavedUndo {
  readonly project: string;
  readonly origin: string;
  /** What the editor keeps to take it back, see `UndoRecord` of the core. */
  readonly record: unknown;
  /** What the editor shows of it in lists. */
  readonly about: unknown;
  /** Which window saved it last, see `UndoStore.window`. */
  readonly window: string;
  /** When it was saved last, in milliseconds since 1970. */
  readonly savedAt: number;
  /** When it was saved first: what is kept goes by this. */
  readonly madeAt: number;
}

/** A log as it is kept, see `UndoStore.save`: the store says which window and when. */
export type UndoToSave = Omit<SavedUndo, "window" | "savedAt" | "madeAt"> & {
  readonly madeAt?: number;
};

/** Why the log of an origin is no longer kept: there were newer ones, or it got too old. */
export type UndoGone = "count" | "age";

/** How much the undo logs of all projects take on this device. */
export interface UndoUsage {
  readonly projects: number;
  readonly bytes: number;
}

/**
 * Undo logs of AI tasks and batches of files, on this device, which every window of a project
 * shares. Each project keeps the newest 50, for 30 days (`UNDO_KEPT`, `UNDO_DAYS`).
 */
export interface UndoStore {
  /** Different for every window, see `SavedUndo.window`. */
  readonly window: string;
  /** Every log of a project, the one saved first first. */
  list(project: string): Promise<readonly SavedUndo[]>;
  get(project: string, origin: string): Promise<SavedUndo | undefined>;
  /**
   * Keeps a log in place of the one before, written before anything is read, and resolves to the
   * origins whose logs went for it. `madeAt` is when the changes began, which the caller knows;
   * without it, now.
   */
  save(saved: UndoToSave): Promise<{ readonly dropped: readonly string[] }>;
  /**
   * Keeps several logs of a project and takes others away (`removed`), as `save` and `remove` do,
   * in one write that nothing waits for: a page that goes right after has all of them or none.
   */
  saveAll(
    project: string,
    saved: readonly UndoToSave[],
    removed?: readonly string[],
  ): Promise<{ readonly dropped: readonly string[] }>;
  remove(project: string, origin: string): Promise<void>;
  /** The origins of a project whose logs went, and why. */
  gone(project: string): Promise<ReadonlyMap<string, UndoGone>>;
  usage(): Promise<UndoUsage>;
  /** Takes away the logs of every project. */
  clear(): Promise<void>;
  /** Takes away the logs of a project that is gone. */
  forget(project: string): Promise<void>;
  /** Hears what other windows save or take away. Returns how to stop. */
  listen(listener: (project: string, origin: string) => void): () => void;
  /**
   * Runs `run` while no other window does the same for this project, as a Web Lock. One lock for the
   * whole project: taking back several origins at once and one at a time cannot pass each other.
   */
  exclusive<T>(project: string, run: () => Promise<T> | T): Promise<T>;
}

export type TrialStore = WindowPlaces;
export type TrialPlace = WindowPlace;
export type DraftStore = WindowPlaces;

/**
 * How much of what a project says about itself (`description` of its animaquill.json) a list of
 * projects keeps: the start page shows it on the card of the project, cut short there again.
 */
export const DESCRIPTION_MOST = 300;

/** A description as lists keep it: at most `DESCRIPTION_MOST` characters, nothing for nothing. */
export function shortDescription(text: string | undefined): string | undefined {
  const trimmed = text?.trim() ?? "";
  if (trimmed === "") return undefined;
  const chars = [...trimmed];
  return chars.length > DESCRIPTION_MOST ? chars.slice(0, DESCRIPTION_MOST).join("") : trimmed;
}

export interface ProjectSummary {
  readonly id: string;
  readonly name: string;
  /** What it says about itself, see `shortDescription`, as its log last noted, see `describe`. */
  readonly description?: string;
  /** Milliseconds since 1970. */
  readonly updatedAt: number;
  /**
   * The log of a project that is a folder on this computer, kept by the number of the folder, see
   * `FolderRecord`: the project is the folder, and this is no project of the browser.
   */
  readonly folder?: true;
}

/**
 * Whether a file of the media store is one the editor made itself and can make again, such as a
 * sound from code and its waveform. Only those can ever be removed one by one. What people brought
 * in is named by its SHA-256, and that never looks like this.
 */
export const isMadeFile = (name: string): boolean => /^(?:peaks-\d+:)?sound-\d+:/.test(name);

/** A file the editor made, as far as cleaning up goes. */
export interface MadeFile {
  readonly name: string;
  /** Bytes. */
  readonly size: number;
  /** Milliseconds since 1970. 0 when nobody knows. */
  readonly usedAt: number;
}

/** The files of a project. They are kept by their content, so a file only exists once. */
export interface MediaStore {
  /**
   * Keeps a copy of the bytes, never a reference to where they came from: people may delete or move
   * the file right after. Resolves once the copy is kept. Rejects when there is no room, and when
   * the project is not there, or went meanwhile: then nothing is kept. A made file counts as used
   * now.
   */
  put(hash: string, file: Blob): Promise<void>;
  /** Resolves to undefined when this host does not have the file, or cannot read it any more. */
  get(hash: string): Promise<Blob | undefined>;
  /** The made files of the project, see `isMadeFile`. Nothing else shows up here. */
  listMade(): Promise<readonly MadeFile[]>;
  /** A made file was used just now. Nothing happens for any other file. */
  touchMade(name: string): Promise<void>;
  /** Removes a made file. Rejects for any other, so that this can never take what people brought in. */
  removeMade(name: string): Promise<void>;
}

/**
 * A project on its way in, which takes a while because of its files. Nobody sees it until it is
 * finished. Whatever stops it, also a closing page, leaves nothing that stays behind for good.
 */
export interface IncomingProject {
  readonly media: MediaStore;
  /** Makes the project appear, all at once. */
  finish(state: Uint8Array): Promise<void>;
  /** Takes back what came in so far. */
  abandon(): Promise<void>;
}

/** The projects this host keeps. */
export interface ProjectLibrary {
  /** Most recently changed first. */
  list(): Promise<readonly ProjectSummary[]>;
  /** Rejects when the id is taken: a new project never replaces another one. */
  create(
    project: { readonly id: string; readonly name: string; readonly folder?: boolean },
    state: Uint8Array,
  ): Promise<void>;
  /**
   * Starts bringing in a project. Resolves to undefined when the id is taken, by a project or by
   * another one on its way in, so that two of them can never end up in one place.
   */
  receive(project: {
    readonly id: string;
    readonly name: string;
    readonly folder?: boolean;
  }): Promise<IncomingProject | undefined>;
  open(id: string): Promise<ProjectLog>;
  media(id: string): MediaStore;
  /**
   * Takes a project away with all that is kept of it. The log of a project that is a folder, see
   * `ProjectSummary.folder`, only goes with `folder`, as the folder goes off the list: a page that
   * still takes it for a project of the browser must not take away what the folder relies on.
   */
  remove(id: string, options?: { readonly folder?: boolean }): Promise<void>;
  /**
   * Makes a project of this host one that is a folder on this computer, see `ProjectSummary.folder`,
   * once all of it is in that folder. Everything kept by its id goes on as it was: its log, what
   * windows keep of it, what its exports did, and the files people brought in, which are copies
   * now, see `copies`. Rejects when there is no such project. A folder already is fine.
   */
  toFolder(id: string): Promise<void>;
  /**
   * The files people brought into a project, as this host keeps them, by name: of a project that
   * is a folder now, copies of what is in the folder. Never what the editor made, see `isMadeFile`.
   */
  copies(id: string): Promise<readonly KeptFile[]>;
  /**
   * Takes away copies of files people brought into a project that is a folder now, see `toFolder`,
   * once people say so. Rejects for a project of this host, whose files those are, and for one that
   * is not there. What the editor made stays.
   */
  dropCopies(id: string, names: readonly string[]): Promise<void>;
}

/** A file that a host keeps, as far as the room it takes goes. */
export interface KeptFile {
  readonly name: string;
  /** Bytes. */
  readonly size: number;
}

/**
 * One open project, as a list of binary updates that only the editor understands. Every change is
 * appended right away, so that a crash loses nothing. The order of updates does not matter.
 */
export interface ProjectLog {
  load(): Promise<readonly Uint8Array[]>;
  /**
   * Rejects when the project is gone, for example because another window removed it. That stays so
   * when another project comes in with the same id: it is not the one this log belongs to. `by` is
   * who made all of the update: it goes to the other windows with it, and is not kept.
   */
  append(update: Uint8Array, name: string, by?: UpdateAuthor): Promise<void>;
  /**
   * Notes what the project says about itself, for the start page: see `ProjectSummary.description`.
   * The editor does as it opens the project and as the description changes. Hosts that list no
   * projects need not have it.
   */
  describe?(description: string | undefined): Promise<void>;
  /**
   * Replaces all updates with what `merge` makes of them, in one step. Updates that another window
   * writes at the same moment are part of it or stay, so nothing gets lost. `merge` has to be
   * synchronous, because the step cannot wait.
   */
  compact(merge: (updates: readonly Uint8Array[]) => Uint8Array): Promise<void>;
  /** Updates from other windows on the same project. Returns how to stop listening. */
  listen(listener: (update: Uint8Array, by?: UpdateAuthor) => void): () => void;
  close(): void;
}

/**
 * Who made an update, for the other windows to say: what made it (as the store of the project names
 * it), what this window calls that, and whether it took something back. Hosts only pass it on.
 */
export interface UpdateAuthor {
  readonly origin: string;
  readonly name?: string;
  readonly kind?: "chat" | "tool";
  readonly takesBack?: "undo" | "redo";
}

/** A file in a folder outside of the host. */
export interface FolderFile {
  /** From the top of the folder, with forward slashes. */
  readonly path: string;
  /** Rejects when the file cannot be read, for example because it went away. */
  read(): Promise<File>;
}

/** A folder people chose to bring in. */
export interface SourceFolder {
  /** To tell people which one this is about. */
  readonly name: string;
  /** Every file in it, apart from what belongs to tools, such as .git. */
  files(): AsyncIterable<FolderFile>;
}

export interface WriteOptions {
  readonly signal?: AbortSignal;
  /** How much of this file got written so far, in bytes. */
  readonly onProgress?: (bytes: number) => void;
}

/**
 * A new place to put a project. There is no way to get it there in one step, so what is in it after
 * a failure is whatever got written up to then.
 */
export interface TargetFolder {
  /** To tell people where it went. */
  readonly name: string;
  /** An archive is one file that people have to unpack to get the folder. */
  readonly kind: "folder" | "archive";
  /**
   * Resolves to true when the whole file is in place, and to false when a file cannot have this
   * path here, which is no reason to give up on the others. The content is read piece by piece, so
   * its size does not matter. Rejects when writing failed, and with the reason of the signal when
   * asked to stop.
   */
  write(path: string, content: Blob, options?: WriteOptions): Promise<boolean>;
  remove(path: string): Promise<void>;
  /** Everything is in place. */
  finish(): Promise<void>;
  /** Takes back what was written. Rejects when something had to stay. */
  abandon(): Promise<void>;
}

/** What kind of file a new one is, for the dialog that asks where it goes. */
export interface FileKind {
  /** For people, such as "MP4 video". */
  readonly description: string;
  readonly mime: string;
  /** Without the dot. */
  readonly extension: string;
}

/**
 * A new file that gets written piece by piece, anywhere in it, so that it never has to be in memory
 * as a whole. Nothing of it counts until `finish`: a file that stops halfway is not a file.
 */
export interface GrowingFile {
  /** To tell people where it went. */
  readonly name: string;
  /** A place people chose, or their downloads, where it only arrives once it is finished. */
  readonly kind: "file" | "download";
  /**
   * How to get to it again from another page, see `FolderAccess.reopen`. A browser that cannot keep
   * a file people chose has a download here instead.
   */
  readonly target: unknown;
  write(data: Uint8Array<ArrayBuffer>, position: number): Promise<void>;
  finish(): Promise<void>;
  /** What is in it once it is finished, to play it. Missing for what went to the downloads. */
  read?(): Promise<Blob>;
  /**
   * Takes back what was written. The file only goes while it is still empty and none of `others`,
   * targets of other exports, is the same file. Rejects when something had to stay, such as an
   * empty file.
   */
  abandon(others?: readonly unknown[]): Promise<void>;
}

/** How people get to folders. Both ask them, so both need to run right after they did something. */
export interface FolderAccess {
  /**
   * The browser asks whether a folder may be uploaded, with cancel as the default, although nothing
   * leaves the computer. People should know that before they see it.
   */
  readonly asksToUpload?: boolean;
  /** Resolves to undefined when they changed their minds. */
  chooseSource(): Promise<SourceFolder | undefined>;
  /**
   * Asks where a new folder with about this name should go. It never is a folder that exists: what
   * is there stays as it is. Resolves to undefined when they changed their minds.
   */
  chooseTarget(name: string): Promise<TargetFolder | undefined>;
  /** Gives people a finished file, the way downloads go here. The name can be anything. */
  saveFile(file: Blob, name: string): void;
  /**
   * Asks where a new file with about this name should go, for one that is too large to hold. It has
   * to run right after people did something. Resolves to undefined when they changed their minds.
   */
  chooseFile(name: string, kind: FileKind): Promise<GrowingFile | undefined>;
  /**
   * A new file in a folder the editor may write already, such as `exports` in the folder of a
   * project, without asking. `path` are folders inside it, which are made. A name that is taken
   * gets a number, so nothing there is ever replaced. Missing where there are no folders to write.
   */
  fileIn?(
    folder: LocalFolder,
    path: readonly string[],
    name: string,
    kind: FileKind,
  ): Promise<GrowingFile>;
  /** A new file that goes to the downloads once it is finished, without asking. */
  downloadFile?(name: string, kind: FileKind): Promise<GrowingFile>;
  /**
   * The folder people chose for exports, as `LocalFolders.keep` gives it, for the next time.
   * Resolves to undefined where there is none, or it cannot be read.
   */
  readonly exportFolder?: { load(): Promise<unknown>; save(kept: unknown): Promise<void> };
  /**
   * A file from `chooseFile` again, after a reload, to write it from the start. The browser may ask
   * whether that is all right, which has to run right after people did something. "gone" when it
   * is not there any more, "denied" when it may not be written, "taken" when something else is in
   * it now, which stays as it is.
   */
  reopen(target: unknown, kind: FileKind): Promise<GrowingFile | "gone" | "denied" | "taken">;
  /**
   * Takes away the file of a target that is given up, as far as it is still empty and none of
   * `others` is the same file. With `ask` the browser may ask whether that is all right, which has
   * to run right after people did something. Resolves to whether an empty file stays behind.
   */
  dropTarget(target: unknown, others: readonly unknown[], ask: boolean): Promise<boolean>;
  /**
   * Files from `chooseFile` are put together in the storage of the browser first and then become
   * downloads, so that what an export keeps there takes twice the room.
   */
  readonly savesInBrowser: boolean;
}

/** What a dialog for choosing a folder is for, see `LocalFolders.choose`. */
export interface ChooseFolderOptions {
  /**
   * "place": where a new project goes, in a folder of its own inside, which the dialog remembers
   * apart from the folders of projects that people open.
   */
  readonly purpose?: "place";
  /** Where the dialog starts. */
  readonly startIn?: LocalFolder | undefined;
}

/**
 * Folders on this computer that the editor reads and writes as people work, such as the folder of a
 * project. Choosing and dropping get a folder, and the records remember the folders for next time.
 */
export interface LocalFolders {
  /**
   * Asks people for a folder that the editor may read and write. It has to run right after they did
   * something. Resolves to undefined when they changed their minds, and also when the browser did not
   * let them have that folder, such as their documents themselves: the browser says why itself.
   */
  choose(options?: ChooseFolderOptions): Promise<LocalFolder | undefined>;
  /**
   * Folders and files that people dropped. It has to run in the `drop` event before anything there
   * waits, because the browser takes away what was dropped right after. They can be read. To write a
   * folder that was dropped, ask first, see `LocalFolder.requestAccess`, which is best done right
   * away: dropping counts as people doing something, but not for long.
   */
  dropped(transfer: Dropped): Promise<readonly LocalEntry[]>;
  /**
   * Asks people for files, as `showOpenFilePicker` does, starting in `near`, such as the folder of
   * the open project. It has to run right after they did something. Like what was dropped, they can
   * be read, and a folder tells whether they are in it, see `LocalFolder.pathOf`. Resolves to none
   * when people changed their minds, and to undefined where the browser cannot ask this way.
   */
  chooseFiles(near?: LocalFolder): Promise<readonly LocalEntry[] | undefined>;
  /** The folders that were opened in this browser, in a database of their own. */
  readonly records: FolderRecords;
  /** What the editor last wrote or read in each file of those folders, in the same database. */
  readonly bases: FolderBases;
  /**
   * Which window of this browser writes the folder with this number, see `FolderRecord.id`: one at
   * a time, so that no two of them write a file, or take in what changed in it, at once.
   */
  writer(folder: string): FolderWriter;
  /**
   * What a folder is, to keep in a database of this browser and have it again with `fromKept`, as
   * the place of new projects, see `NewProjectPlace`.
   */
  keep(folder: LocalFolder): unknown;
  /** The folder that `keep` gave this for, or undefined for anything else. */
  fromKept(kept: unknown): LocalFolder | undefined;
}

/**
 * What the editor keeps about a file of a folder that it reads and writes, see `FolderBases`. Values
 * are stored as they are, and only the editor knows what they mean.
 */
export interface FolderFileRecord {
  /** From the top of the folder, with forward slashes. */
  readonly path: string;
  /**
   * What the file held when the editor last wrote or read it: what changed outside is the difference
   * from this. Not there when the file was not.
   */
  readonly base?: string | undefined;
  /** How the file was then, so that it gets replaced only while it still is. */
  readonly stat?: FileStat | undefined;
  /** Something the editor keeps to tell whether it has to write the file again. */
  readonly synced?: string | undefined;
  /**
   * What the editor is about to do to the file, while it does it. A crash leaves this behind, and
   * the file tells then whether it got there.
   */
  readonly intent?: string | undefined;
  /**
   * What the file held before the editor last replaced it or took it away, until the folder was
   * looked at again: a crash can take back the replacement, and the file is that one then.
   */
  readonly replaced?: string | undefined;
}

/** A change to what is kept about the files of a folder, which happens as a whole or not at all. */
export interface FolderBasesChange {
  /** In place of what is kept for the same paths. */
  readonly put?: readonly FolderFileRecord[];
  /** Paths to keep nothing for any more. */
  readonly remove?: readonly string[];
  /** Everything else that was kept for the folder goes. */
  readonly replace?: boolean;
}

/**
 * What the editor last wrote or read in the files of the folders it works on, by the number this
 * browser knows a folder by. It is what tells a change from outside apart from the editor's own, so
 * it is on the disk before anything resolves. Only one window keeps it for a folder at a time:
 * whoever takes over claims it, and what a window that lost its turn keeps after that is refused,
 * since it would put back what the folder had before.
 */
/** The hash of a file of a folder, as it was found to be, for as long as the file is that way. */
export interface FolderHash {
  /** From the top of the folder, with forward slashes. */
  readonly path: string;
  readonly size: number;
  readonly lastModified: number;
  /** As a project writes it down, see `hashFile`. */
  readonly hash: string;
  /**
   * A hash of pieces at the start, the middle and the end, quick to find out again: another file
   * of the same size and time shows by that, as one that a program put back keeping the time.
   */
  readonly samples?: string;
  /**
   * When reading the file for its hash began. A file that changed less than a moment before may
   * change again without its time changing, as Git knows, so its hash holds only once looked again.
   */
  readonly hashedAt?: number;
}

export interface FolderBases {
  /** Has this window keep what is kept for the folder from now on. Resolves to its turn. */
  claim(folder: string): Promise<number>;
  /** The last turn that a window claimed for the folder, 0 when none did. */
  turnOf(folder: string): Promise<number>;
  /** What the hash of a file of the folder was found to be, see `keepHash`. */
  hashOf(folder: string, path: string): Promise<FolderHash | undefined>;
  /**
   * Notes the hash of a file of the folder, which holds for as long as the file has that size and
   * time: reading all of a large file again is what this saves. Any window may note it down.
   */
  keepHash(folder: string, hash: FolderHash): Promise<void>;
  /** What is kept for each file of the folder. */
  load(folder: string): Promise<readonly FolderFileRecord[]>;
  /**
   * Keeps a change, once it is on the disk. Resolves to false, and keeps nothing, when another
   * window claimed the folder after `turn`.
   */
  save(folder: string, turn: number, change: FolderBasesChange): Promise<boolean>;
  /** Keeps nothing more for the folder, such as one that was taken off the list. */
  forget(folder: string): Promise<void>;
}

/**
 * Which window of this browser writes a folder. It goes to one window at a time, and to the next
 * one, in turn, once that one lets go or goes away.
 */
export interface FolderWriter {
  /**
   * Waits until no other window writes the folder, and then has this one write it. Rejects with the
   * reason of the signal when asked to stop waiting. `steal` takes over right away from the one
   * that writes now, which only makes sense when that one does not answer: a browser can put a
   * window to sleep with its turn.
   */
  claim(options?: {
    readonly signal?: AbortSignal | undefined;
    readonly steal?: boolean;
    /** Called when another window writes the folder now, so that this one has to wait. */
    readonly onWaiting?: () => void;
  }): Promise<WriterClaim>;
  /** Whether the window that writes the folder answers within this long. True when none does. */
  answers(timeoutMs: number): Promise<boolean>;
}

/** That this window writes a folder, for as long as it lasts. */
export interface WriterClaim {
  /**
   * Settles once this window does not write the folder any more: another one took over, or this
   * one let go. Nothing may be written after that.
   */
  readonly lost: Promise<void>;
  release(): void;
}

/**
 * What people dropped: the `DataTransfer` of the `drop` event, or what a page asked of it in the
 * event and kept for later, as the editor does with what is dropped before it is ready. A browser lets go of
 * what was dropped once the event is over, but not of what was asked for in it.
 */
export interface Dropped {
  readonly items: ArrayLike<DroppedItem>;
}

/** One thing that was dropped, as a `DataTransferItem` has it. */
export interface DroppedItem {
  readonly kind: string;
  /** Where the browser gives what was dropped as a file or a folder on this computer. */
  getAsFileSystemHandle?(): Promise<unknown>;
}

/** Something on this computer that people dropped. */
export type LocalEntry =
  | { readonly kind: "folder"; readonly folder: LocalFolder }
  | { readonly kind: "file"; readonly file: LocalFile };

/** A file on this computer that people dropped. */
export interface LocalFile {
  readonly name: string;
  /** What is in it now. Rejects with a `FolderError` when it cannot be read. */
  read(): Promise<File>;
}

/** What a file can hold. Text is written as UTF-8. */
export type FileContent = Blob | Uint8Array<ArrayBuffer> | string;

/** Enough of a file on a disk to tell that it changed. A `File` is one. */
export interface FileStat {
  /** Bytes. */
  readonly size: number;
  /** Milliseconds since 1970, as the system has it. */
  readonly lastModified: number;
}

/** How a folder is, as far as the editor goes. */
export type FolderStatus =
  /** It can be read and written. */
  | "ready"
  /**
   * The browser has to ask people first, see `LocalFolder.requestAccess`: after the browser was
   * closed, for example, or for a folder that was dropped, which comes only to be read.
   */
  | "ask"
  /** The browser does not let the editor at it at all, for example because of a policy. */
  | "blocked"
  /**
   * It is not where it was: moved, renamed or removed. A folder only knows its place, so whatever
   * comes to that place later is what it then has.
   */
  | "gone";

/** What people said when the browser asked them whether the editor may write a folder. */
export type AccessAnswer =
  | "granted"
  /** They said no, or closed the question. The two cannot be told apart. */
  | "refused"
  /** The browser only asks right after people did something: ask again from a button. */
  | "needs-activation";

/** Why something could not be done in a folder on this computer, see `FolderError`. */
export type FolderFailure =
  /** The path leads out of the folder, or the browser does not allow a name in it. */
  | "refused"
  /** No file is at the path. */
  | "missing"
  /** The folder itself is not where it was any more: moved, renamed or removed. */
  | "gone"
  /** The browser does not let the editor at the folder, until people allow it again. */
  | "denied"
  /** Something is in the way: a file at a new path, or a file where a folder has to be. */
  | "exists"
  /** Another writer in this browser has the file, maybe in another window. */
  | "busy"
  /** The disk is full, or the browser does not let the site have more room. */
  | "full"
  /**
   * The folder is there and the file could not be made in it: most likely the whole path is too
   * long for the system. Windows allows 260 characters, wherever the folder is.
   */
  | "too-long"
  /** The file is not what it was said to be, or changed while it was read or just after writing. */
  | "changed"
  /** The file is no UTF-8 text. */
  | "not-text"
  /** Anything else, such as another program that holds on to the file. */
  | "failed";

/** Something could not be done in a folder on this computer. `reason` says why. */
export class FolderError extends Error {
  override readonly name = "FolderError";
  readonly reason: FolderFailure;
  /** From the top of the folder, "" for the folder itself. */
  readonly path: string;
  /**
   * Where a copy of the file is that this left behind, as a move that wrote the new file and could
   * not take away the old one: then both are there.
   */
  readonly copy: string | undefined;

  constructor(
    reason: FolderFailure,
    path: string,
    options?: { readonly cause?: unknown; readonly copy?: string },
  ) {
    const both = options?.copy === undefined ? "" : `, and a copy is at ${options.copy}`;
    super(`${reason}: ${path === "" ? "the folder" : path}${both}`, options);
    this.reason = reason;
    this.path = path;
    this.copy = options?.copy;
  }
}

export interface LocalWriteOptions {
  /** Stops the write. The file stays as it was, and this rejects with the reason of the signal. */
  readonly signal?: AbortSignal;
  /** How much of this file got written so far, in bytes. */
  readonly onProgress?: (bytes: number) => void;
  /**
   * Writes only when the file is still the way it was seen, so that a change from somewhere else
   * does not get lost, and rejects with "changed" otherwise. "absent" when there should be no file,
   * or an empty one: that is what a crash leaves of a file that was being made.
   */
  readonly expected?: FileStat | "absent";
}

export interface RemoveOptions {
  /**
   * Takes the file away only when it is still the way it was seen, and rejects with "changed"
   * otherwise: whatever another program just wrote stays.
   */
  readonly expected?: FileStat;
}

/**
 * A new file of a folder on this computer that gets written piece by piece, anywhere in it, see
 * `LocalFolder.grow`. Nothing of it counts until `finish`: a file that stops halfway is not a file.
 * What fails rejects with a `FolderError`.
 */
export interface LocalGrowingFile {
  /** Puts bytes at a place in the file, also where something was before, or past its end. */
  write(data: Uint8Array<ArrayBuffer>, position: number): Promise<void>;
  /** Puts all of it at its path at once. Resolves to the file as it was written. */
  finish(): Promise<File>;
  /** Takes back what was written, and the empty file that `grow` made. Fine after `finish` too. */
  abandon(): Promise<void>;
}

export interface WriteAllOptions {
  /** Stops writing. Files that were written stay written. */
  readonly signal?: AbortSignal;
  /** How many files are written at the same time. */
  readonly concurrency?: number;
  /** How many of the files are written so far, out of how many. */
  readonly onProgress?: (written: number, total: number) => void;
  /** Each file as soon as it is in place. */
  readonly onWritten?: (path: string, file: File) => void;
}

/**
 * A folder on this computer that people chose or dropped. Paths are from its top, with forward
 * slashes. What fails rejects with a `FolderError`, which says why.
 *
 * Use one of these for one folder: it knows what it wrote itself, and nothing else does. Other
 * programs can change the folder at any time, also a file just as the editor writes it, which
 * nothing in a browser can stop. That is why a write can say what it expects to replace.
 */
export interface LocalFolder {
  /** Its name. Where it is on the disk is more than a page gets to know. */
  readonly name: string;
  /** Whether the editor can read and write it now. */
  status(): Promise<FolderStatus>;
  /**
   * Asks people to let the editor read and write the folder, unless it may already. The browser
   * only asks right after people did something, such as a click, or dropping the folder.
   */
  requestAccess(): Promise<AccessAnswer>;
  /** Whether this is the same folder as another one, at the same place. One that moved is not. */
  isSame(other: LocalFolder): Promise<boolean>;
  /**
   * A folder right inside this one, as a folder of its own, which the editor may write as far as it
   * may write this one. With `create` it is made when it is not there. Rejects with "missing" when
   * it is not there, and when making it, with "exists" where a file has its name.
   */
  inside(name: string, options?: { readonly create?: boolean }): Promise<LocalFolder>;
  /**
   * Where something that was dropped is in this folder, "" for the folder itself, or undefined when
   * it is somewhere else.
   */
  pathOf(entry: LocalEntry): Promise<string | undefined>;
  /**
   * Every file in it, apart from what belongs to tools, such as .git. Chrome does not show names it
   * does not allow, see `chromeRefuses`: those files stay as they are, but this leaves them out.
   * With `includes` only what matters, as for a watch, which is much quicker in a large folder.
   */
  list(options?: { readonly includes?: WatchOptions["includes"] }): AsyncIterable<string>;
  /**
   * A file as it is now. Once it changes, also because the editor wrote it, reading this one fails
   * with a "NotReadableError": get it again then.
   */
  file(path: string): Promise<File>;
  /** What is in a file now. */
  read(path: string): Promise<Uint8Array<ArrayBuffer>>;
  /** The text in a file now. Rejects with "not-text" when it is no UTF-8. */
  readText(path: string): Promise<string>;
  /**
   * Replaces a file, or makes it, and the folders on the way. The browser writes next to it first
   * and puts that in place once all of it is there, so that nobody ever sees half a file, and the
   * file stays as it was when anything stops this. A file is written by one writer at a time in
   * this browser, the others get "busy". Resolves to the file as it was written.
   */
  write(path: string, content: FileContent, options?: LocalWriteOptions): Promise<File>;
  /**
   * Starts a new file that gets written piece by piece, anywhere in it, such as a video that an
   * encoder makes: it never has to be in memory, whatever its size. As with `write`, the browser
   * writes next to it and puts that in place on `finish`, so nobody ever sees half of it. Until then
   * the path has an empty file, which is also what a crash leaves. Rejects with "changed" where a
   * file that is not empty is at the path, and with "busy" where another writer has it. From start
   * to end a watch takes it for a write of this folder.
   */
  grow(path: string): Promise<LocalGrowingFile>;
  /**
   * Writes many files, some at the same time, because each one costs about a tenth of a second on
   * Windows, however small it is. Rejects with the first failure, once the files on their way are
   * done. The order of the files is up to whoever writes: write what others refer to first.
   */
  writeAll(
    files: Iterable<{ readonly path: string; readonly content: FileContent }>,
    options?: WriteAllOptions,
  ): Promise<void>;
  /**
   * Takes away a file, and the folders on the way that this leaves empty, apart from this one. A
   * file that is not there is fine. Folders are not taken away with what is in them, and a folder
   * that was empty before stays: people may have made it.
   */
  remove(path: string, options?: RemoveOptions): Promise<void>;
  /**
   * Moves or renames a file. Rejects with "exists" when another file is at the new path, which the
   * browser would replace without a word, also one that differs only in case on a system where
   * that is another file. Where the browser cannot move a file, this writes it at the new path and
   * then takes away the old one. When the old one changed in the meantime, or cannot be taken away,
   * the copy stays only as long as it is needed: the error says when both are there, see
   * `FolderError.copy`. Folders cannot be moved.
   */
  move(from: string, to: string, options?: RemoveOptions): Promise<void>;
  /**
   * Takes away the temporary files that writing these files left behind. A write that stops because
   * the browser went away leaves one next to the file on Linux and maybe a Mac, as
   * "<name>.crswap" or "<name>.<number>.crswap", and the browser does not clean them up. One that a
   * write in this browser is using stays. Only call this when no other window writes the folder.
   * Resolves to the paths of what was taken away.
   */
  removeLeftovers(paths: Iterable<string>): Promise<readonly string[]>;
  /**
   * Takes away a folder in this one while nothing is in it, also nothing that the browser does not
   * show: a folder with anything in it stays as it is, and so does a file of that name. Resolves to
   * whether it is gone, also when it was not there.
   */
  removeFolder(path: string): Promise<boolean>;
  /** Tells what changes in the folder, see `FolderWatch`. */
  watch(options: WatchOptions): FolderWatch;
}

export interface WatchOptions {
  /**
   * Whether a file matters, or what is in a folder. Only what matters gets looked at: projects can be
   * in large folders, such as a repository.
   */
  readonly includes: (path: string, kind: "file" | "folder") => boolean;
  /** Files to look at besides what is in folders that matter, such as the assets of a project. */
  readonly files?: () => Iterable<string>;
  /**
   * Tells also about a file that only got a new time: a `File` of it from before cannot be read any
   * more, so whatever holds on to one has to get it again, see `LocalFolder.file`. Otherwise a file
   * that has what it had is no change.
   */
  readonly newTimes?: boolean;
  /**
   * What changed since the last time, once nothing changed for a moment: other programs often change
   * several files at once. What this folder wrote itself does not show up. The next changes wait
   * until what this returns is done.
   */
  readonly onChange: (changes: readonly FolderChange[], batch: FolderBatch) => void | Promise<void>;
  /**
   * The folder cannot be looked at. "gone" ends the watch: start another one once the folder is
   * back. After "denied" the watch looks again when the window comes to the front again.
   */
  readonly onProblem?: (error: FolderError) => void;
}

/** How a batch of changes came to be told. */
export interface FolderBatch {
  /**
   * The folder kept changing, for half a minute, as during a long checkout: more is likely to come,
   * and whoever takes this in may want to wait for the next batch, which comes once it is quiet.
   */
  readonly stillChanging: boolean;
}

/** A file that changed. */
export interface FolderChange {
  readonly path: string;
  /** What is there now, or undefined when the file is gone. */
  readonly file: File | undefined;
}

/**
 * Tells what changes in a folder, made by whatever program. The browser tells about changes where it
 * can, but not always all of them: on Linux it misses some, and other browsers tell nothing. So the
 * folder gets looked at again when the window comes to the front, and whenever what the browser
 * says does not add up. What changed is told by what files are like now, not by what was said.
 */
export interface FolderWatch {
  /**
   * Resolves once the watch knows how the folder is. What changes from then on gets told, so read
   * what the folder holds after this, not before. Rejects when the folder cannot be looked at, and
   * the watch is over then.
   */
  readonly ready: Promise<void>;
  /** Looks at everything that matters again, and tells what changed. */
  rescan(): Promise<void>;
  /** Tells what changed so far right away, without waiting for a quiet moment. */
  flush(): Promise<void>;
  stop(): void;
}

/** A folder that was opened in this browser. */
export interface FolderRecord {
  /**
   * The number this browser knows the folder by, and what keeps what belongs to it. Not the id of the
   * project: copies of a folder have the same one.
   */
  readonly id: string;
  readonly folder: LocalFolder;
  /** The id of the project in it, the last time it was looked at. */
  readonly project: string;
  /** What the project is called, for people to recognise it. */
  readonly name: string;
  /** Milliseconds since 1970. */
  readonly openedAt: number;
  /**
   * The file that says that a move into this folder is not done, see `INCOMPLETE_FILE` of core, as
   * the move wrote it, while it may still be there: it goes once the folder opens.
   */
  readonly unfinished?: FileStat;
}

/** The folders that were opened in this browser. */
export interface FolderRecords {
  /** The most recently opened first. */
  list(): Promise<readonly FolderRecord[]>;
  get(id: string): Promise<FolderRecord | undefined>;
  /** Keeps a record, in place of the one with the same id. */
  put(record: FolderRecord): Promise<void>;
  /** Takes a folder off the list. Nothing happens to the folder. */
  remove(id: string): Promise<void>;
  /** The record of this very folder, for one that was chosen or dropped once more. */
  find(folder: LocalFolder): Promise<FolderRecord | undefined>;
  /** The records of folders with this project in them, one of which might have moved. */
  withProject(project: string): Promise<readonly FolderRecord[]>;
}
