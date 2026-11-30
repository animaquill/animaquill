import type { AiRelay } from "./relay.ts";
import type { CloudConnection } from "./sync-protocol.ts";
import type { AiEntry, AiSyncKey, ServiceSecret } from "./ai-sync-rules.ts";
import type { ModelCatalog } from "./model-catalog.ts";

export {
  KEYS_DATABASE,
  MAX_CHATS_PER_PROJECT,
  memoryChatImages,
  memoryChats,
  memoryKeys,
} from "./ai.ts";
export {
  AI_SYNC_BATCH,
  AI_SYNC_BYTES,
  AI_SYNC_FORMAT,
  AI_SYNC_KEYS,
  AI_SYNC_MODELS_FORMAT,
  AI_SYNC_SECRETS_FORMAT,
  checkAiEntry,
  isLaterEntry,
  jsonBytes,
  mergeSecret,
  readSecretTimes,
  readServiceSecret,
  SECRET_FIELDS,
  urlHasSecret,
  type AiEntry,
  type AiSyncKey,
  type SecretField,
  type SecretTimes,
  type TimedSecret,
  type SecretHeaders,
  type ServiceSecret,
} from "./ai-sync-rules.ts";
export {
  RELAY_PASS_PREFIX,
  RELAY_REFUSALS,
  relayPassHeaders,
  relayRefusalIn,
  type AiRelay,
  type RelayRefusal,
} from "./relay.ts";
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
export { MemoryCloudLinks } from "./cloud.ts";
export type {
  BrowserPersonEventsOptions,
  EventSourceLike,
  PersonEventsAccess,
} from "./person-events.ts";
export {
  groupNameKey,
  cleanGroupName,
  groupNameOf,
  MAX_GROUP_NAME,
  ORGANIZER_BATCH,
  memoryOrganizer,
  mergeMarks,
  platformOrganizer,
  type PlatformOrganizerOptions,
} from "./organizer.ts";
export {
  SYNC_CLOSE,
  SYNC_KINDS,
  SYNC_LIMITS,
  SYNC_MESSAGE_BYTES,
  SYNC_PROTOCOL,
  Reassembler,
  encodeSyncMessage,
  framesOf,
  newSyncId,
  packChecked,
  readSyncClientMessage,
  readSyncServerMessage,
  unpackChecked,
  type SyncBatch,
  type SyncClientMessage,
  type SyncKind,
  type SyncRejection,
  type SyncServerMessage,
} from "./sync-protocol.ts";
export { chromeRefuses, isRefusedByChrome } from "./chrome-names.ts";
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
  OFFLINE_SCOPE,
  RELAY_PORTS_KEY,
  RELAY_TRUST_KEY,
  LOCAL_BINDING_KEY,
  OFFLINE_HINT_KEY,
  UNSCOPED_DATABASES,
  onlineScope,
  resetStorageScope,
  scoped,
  setStorageScope,
  storageScope,
} from "./scope.ts";
import type { PersonEventsAccess } from "./person-events.ts";
import type { AgentPost } from "./agents.ts";
export type {
  AgentPost,
  AgentRoom,
  AgentRoomEvents,
  AgentRosterEntry,
  PostedMail,
} from "./agents.ts";

/** What the editor needs from the place it runs in: a browser, the desktop app or the platform. */
export interface Host {
  readonly settings: SettingsStore;
  readonly projects: ProjectLibrary;
  readonly address: ProjectAddress;
  readonly windowMemory: WindowMemory;
  /** Where reports go. Without it people get the report as a file and pass it on themselves. */
  readonly diagnostics?: DiagnosticsSink;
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
  /** What the editor worked out and can work out again, kept to save time. Optional: see `WorkCache`. */
  readonly caches?: WorkCache;
  /** Which windows have which projects open. Without it every window is on its own. */
  readonly presence?: ProjectPresence;
  /**
   * Where the conversations and AI tools of a project in the windows of this browser see each
   * other and leave each other messages, see `AgentPost`. Offline only: online, the platform's
   * (`CloudAccess.agentPost`).
   */
  readonly agentPost?: AgentPost;
  /**
   * What is secret of the AI services people set up (their keys, addresses and headers), on this
   * device only: not in projects, and never in a report. Without it they last as long as the page,
   * as in the online mode, where the backend has them (`CloudAccess.aiSync`) and the page keeps
   * them in its memory only (docs/design/online-offline.md of AnimaQuill Cloud, 2.1).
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
   * The relay of AI services of the platform the editor is hosted on, for services that do not let a
   * page read their answers: see `AiRelay`. Without it, as on this computer, services can only be
   * reached straight.
   */
  readonly aiRelay?: AiRelay;
  /**
   * The account people have where the editor is hosted, such as a platform that keeps projects on
   * GitHub. Without it, as on the development page and in the desktop app, there is nothing to sign
   * in to. Either way everything on this computer works the same, signed in or not.
   */
  readonly account?: AccountAccess;
  /**
   * The platform that projects can be connected to, where the editor is hosted on one: changes go
   * there as they happen, and come from there. Only with `account`, which is how people get to it.
   * Without it projects stay on this computer, which is everything they need.
   */
  readonly cloud?: CloudAccess;
  /**
   * Whether the browser keeps what the editor stores in it until people clear it themselves, and
   * asks for that, see `StoragePersistence`. Without it nothing is known about it.
   */
  readonly persistence?: StoragePersistence;
  /**
   * Which projects of the platform windows of this browser began to make and that have no
   * repository yet, see `MakingNotes`. Without it nothing is noted, and a page that goes away
   * halfway leaves such a project for people to take away.
   */
  readonly making?: MakingNotes;
  /**
   * Which of the two modes the editor is in (docs/design/online-offline.md of AnimaQuill Cloud, 1).
   * "online": signed in to a backend, which keeps the projects, with `account` and `cloud`; folders
   * are only for saving a copy into and for importing from. "offline": no backend at all, and no
   * `account` or `cloud`: projects are folders on this computer, or stay in this browser where it
   * cannot write folders (no `localFolders`). What the two keep in the browser never meets, see
   * `setStorageScope`.
   */
  readonly mode: "online" | "offline";
  /**
   * Online: whose this page is, for all its life, see `AccountSnapshot.id`: what the browser keeps
   * is in the scope of this account, and what goes to the backend is of it.
   */
  readonly accountId?: string;
  /**
   * Online: takes away everything this browser keeps of the account ("清掉这台电脑上的数据"), as
   * the page loads again, before anything opens it. The editor makes sure first that nothing is
   * only here, and that no other window of the account is open.
   */
  readonly clearHere?: () => void;
  /**
   * Online: clearing what this browser keeps of the account, as asked, did not finish, as another
   * window still had some of it open, see `clearIfAsked`: people are told to close it.
   */
  readonly clearBlocked?: boolean;
  /**
   * What an editor of before the modes (0.3.117 and before) left in this browser, and that stayed
   * as it may have changes no backend has, see `LeftOver`. Missing where the host cannot tell.
   */
  readonly leftOver?: LeftOver;
  /**
   * Offline: what takes people to the online mode, which signs in. Missing where the site has no
   * backend, as the editor put on a site as plain files: then there is only the offline mode.
   */
  readonly goOnline?: () => void;
  /**
   * Online: how many projects the offline mode of this site has in this browser, kept here or in
   * folders it opened, for the start page to say where they are. Missing where there is no offline
   * mode; 0 where it cannot tell.
   */
  readonly offlineProjects?: () => Promise<number>;
  /** Online: what takes people to the offline mode of this site, staying signed in. */
  readonly goOffline?: () => void;
  /**
   * Online: opens a folder in the offline mode, in a window of its own, as "在离线模式里打开" after
   * a copy of a project went into it. Missing where there is no offline mode to open it in.
   */
  readonly openOffline?: (folder: LocalFolder) => Promise<void>;
  /**
   * Offline: a folder that a window of the online mode handed over to open, see `openOffline`:
   * once, as it is taken. Undefined where none was.
   */
  readonly handedOver?: () => Promise<LocalFolder | undefined>;
  /**
   * Online: the folder each project was last saved to, to save it there again, see "保存到文件夹"
   * (docs/design/online-offline.md of AnimaQuill Cloud, 1.2). Missing where folders cannot be kept.
   */
  readonly savedFolders?: SavedFolders;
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
  /**
   * The server on this computer the online mode is of (`npx animaquill`), for "设置 › 服务器":
   * only there, and only for the person of this computer.
   */
  readonly localServer?: LocalServerAccess;
  /**
   * The files of assets this browser sends somewhere for projects, and how far each got, see
   * `UploadStore`. Without it nothing is sent.
   */
  readonly uploads?: UploadStore;
  /**
   * The files of assets this browser downloads for projects, piece by piece, see `DownloadStore`.
   * Without it nothing is downloaded.
   */
  readonly downloads?: DownloadStore;
}

/** A piece of the file of an object that this browser downloaded, see `DownloadStore`. */
export interface DownloadedPiece {
  /** Where in the file it begins. */
  readonly start: number;
  readonly bytes: Blob;
}

/**
 * The files of assets that this browser downloads (docs/design/asset-storage.md of AnimaQuill
 * Cloud, 4.7.3): the pieces that got here so far, by the oid of the object, kept until the file is
 * all there, checked and put where it goes, so that a download goes on from where it got after a
 * reload, or in another window; and which projects people paused it for. Which window downloads
 * the files of a project goes by a lock of its own (`downloader`).
 */
export interface DownloadStore {
  /** The pieces of an object kept so far, in the order of where they begin. */
  pieces(oid: string): Promise<readonly DownloadedPiece[]>;
  /** Keeps a piece. Rejects with QuotaExceededError where the browser has no room for it. */
  putPiece(oid: string, start: number, bytes: Blob): Promise<void>;
  /** What is kept of an object goes, as it turned out to be wrong. */
  dropPieces(oid: string): Promise<void>;
  /**
   * That this window uses the pieces of an object, as long as it downloads it: another window, of
   * another project with the same file, then leaves them, see `dropUnused`. Lets go when called.
   */
  hold(oid: string): () => void;
  /**
   * What is kept of an object goes, once it is where it goes, unless a window holds it: resolves to
   * whether it went.
   */
  dropUnused(oid: string): Promise<boolean>;
  /** The objects pieces are kept of, and when a piece of each came last, in ms since 1970. */
  objects(): Promise<readonly { readonly oid: string; readonly at: number }[]>;
  /** Whether people paused the downloads of a project. */
  paused(key: string): Promise<boolean>;
  setPaused(key: string, paused: boolean): Promise<void>;
  /** Which window downloads the files of a project: one at a time. */
  downloader(key: string): FolderWriter;
  /** How the windows of this browser tell each other about the downloads of a project. */
  line(key: string): CloudLine | undefined;
  /** Hears that what is kept for a project changed (paused or not), in any window. */
  listen(listener: (key: string) => void): () => void;
}

/**
 * Where a file of an asset goes: into the large file storage of the repository of a project of the
 * platform (Git LFS of GitHub). The cloud space and storages of people's own come later
 * (docs/design/asset-storage.md of AnimaQuill Cloud, 5 and 6).
 */
export type UploadTarget = "lfs";

/**
 * How a file of an asset on its way goes, as this browser keeps it: waiting for its turn or being
 * sent ("waiting"), stopped by people ("paused"), stopped for something people have to do
 * ("failed", `UploadRecord.problem` says what), or there ("done"); or given up by people while
 * the platform could not be told yet ("cancelling"), which it is once it can be.
 */
export type UploadRecordState = "waiting" | "paused" | "failed" | "done" | "cancelling";

/**
 * A file of an asset that this browser sends somewhere, for a project it has: the file as the asset
 * had it when it was asked for (`hash`, `size`), and how far it got. What the asset says where its
 * file is changes only once the file is there, see `asset.setStorage`.
 */
export interface UploadRecord {
  /** What this browser keeps the project by, see `ProjectEntry.key`. */
  readonly key: string;
  readonly asset: string;
  readonly target: UploadTarget;
  readonly hash: string;
  readonly size: number;
  /** What people know the asset by, for lists outside the project, as on the start page. */
  readonly name: string;
  /** The project on the platform, by its id there, see `CloudLink.project`. */
  readonly project: string;
  readonly state: UploadRecordState;
  /** What the platform knows the upload by, once it began. */
  readonly upload?: string;
  /** Bytes the platform said it has, the last time it said. */
  readonly received?: number;
  /** For "failed": why, as a word of the editor's, see `UploadProblem` of the editor. */
  readonly problem?: string;
  /** When it was asked for, and when it got there: milliseconds since 1970. */
  readonly at: number;
  readonly doneAt?: number;
  /** Another file of an asset whose file was there before, which goes where that one went. */
  readonly replaced?: true;
}

/**
 * The files of assets this browser sends somewhere, by project and asset: one each, kept in this
 * browser for all its windows, so that what was on its way goes on once the project is open again.
 * Only one window of a browser sends the files of a project (`uploader`); the others hear how it
 * goes, and tell it what people want, over `line`.
 */
export interface UploadStore {
  /** Of one project, or of all of them. */
  list(key?: string): Promise<readonly UploadRecord[]>;
  /**
   * Changes what is kept of the files of these assets of a project, each in one go with reading it,
   * so that no window writes over what another one changed meanwhile: `change` gets the record
   * as it is (undefined for none) and says what it becomes, null for none, undefined for as it is.
   * Resolves to what each is then.
   */
  update(
    key: string,
    assets: readonly string[],
    change: (record: UploadRecord | undefined, asset: string) => UploadRecord | null | undefined,
  ): Promise<readonly (UploadRecord | undefined)[]>;
  /** All of a project, which this browser does not have any more. */
  forget(key: string): Promise<void>;
  /** Which window sends the files of a project: one at a time. */
  uploader(key: string): FolderWriter;
  /** How the windows of this browser tell each other about the uploads of a project. */
  line(key: string): CloudLine | undefined;
  /** Hears that the uploads of a project changed, in any window of this browser. */
  listen(listener: (key: string) => void): () => void;
}

/**
 * A small picture of a frame of a project, for its card on the start page, see the design of the
 * start page (docs/design/start-and-cloud.md of AnimaQuill Cloud), 6.4. Never part of the project:
 * making one changes nothing of it.
 */
export interface ProjectCover {
  /** A WebP or a JPEG of a few dozen kilobytes at most, see `COVER_BYTES`. */
  readonly picture: Blob;
  /** When it was made, or for one of the platform when the platform got it, in ms since 1970. */
  readonly at: number;
  /** What it is known by, as the platform says it too: see `coverEtag`. */
  readonly etag: string;
  /** How long the main timeline was then, in milliseconds. */
  readonly durationMs?: number;
  /** What the project was when the editor made it, as the editor tells versions apart. */
  readonly made?: string;
  /** The etag of the last cover of this project that the platform took from this browser. */
  readonly sent?: string;
  /** When the platform took it, or for one fetched from there when that was, in ms since 1970. */
  readonly sentAt?: number;
  /** How long the main timeline was, as the platform last heard it from this browser. */
  readonly sentDurationMs?: number;
  /**
   * People chose the picture themselves: one the editor makes does not take its place, here or on
   * the platform, until people go back to those, see `auto`.
   */
  readonly chosen?: true;
  /** The last picture the editor made while people had one of their own, to go back to. */
  readonly auto?: { readonly picture: Blob; readonly at: number; readonly etag: string };
}

/**
 * What is kept of a project once the editor made `made` of it, where `before` was kept: `made`, but
 * the picture of `before` where it is the same, as that is what was sent; or where people chose
 * `before`, that with `made` as what to go back to, and how long the timeline is now.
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
  const { chosen: _chosen, auto: _auto, sent: _sent, sentAt: _sentAt, ...plain } = made;
  return {
    ...plain,
    ...(before?.etag === made.etag && { picture: before.picture }),
    ...(before?.sent !== undefined && { sent: before.sent }),
    ...(before?.sentAt !== undefined && { sentAt: before.sentAt }),
    ...(before?.sentDurationMs !== undefined && { sentDurationMs: before.sentDurationMs }),
  };
}

/** The bytes a cover may have at most, as the platform takes them. */
export const COVER_BYTES = 64 * 1024;

/**
 * Where this browser keeps covers: by the number it keeps a project by (a folder, see
 * `FolderRecord.id`, or a project of the browser), or by `cloud:` and the id of a project of the
 * platform for one it got from there. Shared by every window. Rejects where it cannot be read or
 * written: cards then show a colour and a letter.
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
  /**
   * Notes that the platform took the cover `etag` now, where that is still the one kept, and with
   * it how long the main timeline is, `durationMs`, where that was said.
   */
  sent(key: string, etag: string, durationMs?: number): Promise<void>;
  forget(key: string): Promise<void>;
  /** Hears which cover any window changed, also this one. Returns how to stop listening. */
  listen(listener: (key: string) => void): () => void;
}

/**
 * What a cover is known by: the start of the SHA-256 of its bytes, base64url, as the platform says
 * it in its list. The same picture is the same etag anywhere: it is not sent or fetched twice.
 */
export async function coverEtag(picture: Blob): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", await picture.arrayBuffer()));
  let binary = "";
  for (const byte of digest) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "").slice(0, 22);
}

/** What sending a cover to the platform came to, see `CoverAccess.put`. */
export type CoverPut =
  /**
   * What the project has now: the picture sent, or one people chose, which one the editor made
   * does not take the place of (`chosen`).
   */
  | { readonly kind: "kept"; readonly etag: string; readonly at: number; readonly chosen?: true }
  /** It took one of this project a short while ago: again after `retryAfterMs`. */
  | { readonly kind: "busy"; readonly retryAfterMs: number }
  /** The platform has no such project of whoever is signed in. */
  | { readonly kind: "missing" }
  /** It does not take this picture: too large, or not a picture it takes. */
  | { readonly kind: "refused" };

/** The covers of projects on the platform, see `CloudAccess.cover`. */
export interface CoverAccess {
  /**
   * Gives the platform the cover of a project, in place of the one it had, and how long its main
   * timeline is. Rejects where the platform could not say, with a `CloudSignedOut` when nobody is
   * signed in.
   */
  put(
    project: string,
    picture: Blob,
    durationMs: number | undefined,
    options?: { readonly chosen?: boolean },
  ): Promise<CoverPut>;
  /**
   * Takes the cover of a project away, as people go back to the one the editor makes: "removed",
   * also where it had none; "missing" where the platform has no such project of whoever is signed
   * in; "busy" where people changed it too often lately. Rejects where the platform could not say.
   */
  remove(project: string): Promise<"removed" | "missing" | "busy">;
  /**
   * Says how long the main timeline of a project is now, without a picture, as for one whose cover
   * people chose: "kept"; "missing" where the platform has no such project of whoever is signed in,
   * or it has no cover; "busy" where it heard of the project a short while ago, again after
   * `retryAfterMs`. Rejects where the platform could not say.
   */
  duration(
    project: string,
    durationMs: number,
  ): Promise<"kept" | "missing" | { readonly busy: number }>;
  /**
   * The cover of a project, or undefined where it has none, or the platform has no such project of
   * whoever is signed in. Rejects where the platform could not say.
   */
  get(project: string): Promise<Blob | undefined>;
}

/**
 * How people organise a project on the start page, see the design of the start page
 * (docs/design/start-and-cloud.md of AnimaQuill Cloud), 6.6. Offline it is kept in this browser, by
 * the number this browser keeps a project by (a folder, see `FolderRecord.id`, or a project of the
 * browser); online the backend has it, by `cloud:` and the id of the project there
 * (docs/design/online-offline.md of AnimaQuill Cloud, 2.1).
 */
export interface ProjectMarks {
  /** When it was last opened: here offline, on any computer online. */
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

/**
 * What came of keeping a group, see `ProjectOrganizer.putGroup`. "refused": the backend keeps no
 * more groups, or no group of that name.
 */
export type PutGroupOutcome = "kept" | "older" | "refused" | { readonly taken: string };

/** Everything that is kept about how projects are organised. */
export interface OrganizerContent {
  /** By what each project is kept by, see `ProjectMarks`. */
  readonly marks: ReadonlyMap<string, ProjectMarks>;
  /** Including those taken away, see `ProjectGroup.deleted`. */
  readonly groups: readonly ProjectGroup[];
}

/**
 * Where the start page keeps how people organise their projects: in this browser offline, shared
 * by every window of it; on the backend online. Rejects where it cannot be read or written: the
 * start page then lists projects as they are, without stars or groups, or says that nothing
 * changed (`OrganizerOffline` where the backend cannot be reached).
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
  /**
   * What any window changed, also this one, and online what may have changed elsewhere, as the
   * window comes to the front. Returns how to stop listening.
   */
  listen(listener: () => void): () => void;
}

/** What is in what an editor of before the modes left that may be nowhere else, see `LeftOver`. */
export interface LeftOverContents {
  /** Projects of a platform with changes it may not have, see `unscopedUnsent`. */
  readonly changes: number;
  /** Projects of the browser that never went to a platform. */
  readonly projects: number;
  /** Keys of AI services kept in the browser, of this device or of accounts. */
  readonly keys: number;
  /** Conversations with AI kept in the browser. */
  readonly chats: number;
}

/**
 * What an editor of before the modes left in this browser: its databases, which the editor takes
 * away as it starts unless they may have changes no backend has, or a page of before still has
 * them open (docs/design/online-offline.md of AnimaQuill Cloud, O1). This editor cannot read them,
 * nor send what is in them: people see them, and can take them away themselves.
 */
export interface LeftOver {
  /** The names of those databases that are there. Nothing where there are none. */
  databases(): Promise<readonly string[]>;
  /** About how many bytes they take. */
  bytes(): Promise<number>;
  /**
   * What goes with them that is nowhere else, see `LeftOverContents`. Rejects where one of them
   * cannot be read: anything may be in it then.
   */
  contents(): Promise<LeftOverContents>;
  /** Takes them away. Resolves to the names of those still there, as a page of before holds them. */
  drop(): Promise<readonly string[]>;
}

/** The backend of the online mode cannot be reached: nothing of how projects are organised changed. */
export class OrganizerOffline extends Error {
  override readonly name = "OrganizerOffline";
  constructor() {
    super("How projects are organised changes only while the backend can be reached");
  }
}

/**
 * The projects of the platform that windows of this browser began to make, by their id there,
 * until each has its repository: what a window that went away halfway left behind, which another
 * window takes away, see `tidyCreated` in the editor. Shared by every window of the browser; a
 * window that is making one holds it, and only what nobody holds is left behind.
 */
export interface MakingNotes {
  /** What is noted. Never rejects: nothing where it cannot be read. */
  list(): readonly string[];
  note(project: string): void;
  forget(project: string): void;
  /**
   * Holds `project` for this window until the returned function runs, or the page goes away.
   * Resolves once it is held; to a function that does nothing where nothing can be held.
   */
  hold(project: string): Promise<() => void>;
  /** Whether a window holds `project` now. True where that cannot be told: it may. */
  isHeld(project: string): Promise<boolean>;
}

/** For tests, and where nothing else keeps them: notes and holds in memory, shared by who has it. */
export function memoryMakingNotes(): MakingNotes {
  const noted = new Set<string>();
  const held = new Set<string>();
  return {
    list: () => [...noted],
    note: (project) => void noted.add(project),
    forget: (project) => void noted.delete(project),
    hold: async (project) => {
      held.add(project);
      return () => void held.delete(project);
    },
    isHeld: async (project) => held.has(project),
  };
}

/**
 * Whether the browser may clear what the editor stores in it by itself, as when the disk is nearly
 * full: a project of the platform that is only in this browser, and changes that did not get to the
 * platform yet, would go with it.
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

/**
 * A project on the platform, as people find it in a list: what the platform keeps about it for
 * good, apart from its working copy. Times are milliseconds since 1970. Only the first three are
 * always there: a platform can say less, and what it does not say is not known.
 */
export interface CloudProjectSummary {
  /** Its id on the platform. */
  readonly id: string;
  readonly name: string;
  /** What it says about itself, cut short (`DESCRIPTION_MOST`), where it says something. */
  readonly description?: string;
  /** When it last changed. */
  readonly updatedAt: number;
  readonly createdAt?: number;
  /** When a window that edits it last connected, on any computer, where the platform noted it. */
  readonly openedAt?: number;
  /**
   * When the platform lets go of its working copy unless somebody opens it before (sync/sweep.ts,
   * `releaseAtOf`): what is not in the repository by then is only on the devices that made it.
   * Milliseconds since 1970; missing while letting copies go has not begun, or the copy is not here.
   */
  readonly releaseAt?: number;
  /**
   * Whether the platform has its working copy: "live" where it does, which is what a platform that
   * says nothing means; "released" where only its repository has the project now; "restoring"
   * while it comes back from there. An editor can only open a "live" one, and takes a word it does
   * not know as one it cannot open yet.
   */
  readonly copy?: "live" | "released" | "restoring" | (string & {});
  /**
   * When the platform let go of its working copy, while that is not here: one it is making from the
   * repository for the first time, as one restored from there, says none.
   */
  readonly releasedAt?: number;
  /**
   * Why making the working copy again from the repository failed the last time, where it did and
   * the platform does not have it yet: see `CloudCopyProblem`.
   */
  readonly copyProblem?: CloudCopyProblem;
  /** Bytes: of its documents and code as the platform keeps them, and of its assets when last archived. */
  readonly size?: {
    readonly documents: number;
    /** `elsewhere`: how many of them can be downloaded from where they are kept. */
    readonly assets?: {
      readonly count: number;
      readonly bytes: number;
      readonly elsewhere: number;
    };
  };
  /** The repository it is saved to, as the platform last knew it. Missing: none, or not said. */
  readonly repository?: {
    /** Its number on the Git platform, which stays as it is renamed. */
    readonly id: number;
    readonly owner: string;
    readonly name: string;
    readonly fullName: string;
    readonly private: boolean;
    /** Where people see it: empty for a repository of the server's own. */
    readonly url: string;
    /** "local": a repository of the server's own. Missing: on GitHub. */
    readonly place?: "local";
    /** See `RepositoryStatus.repository.movedFrom`: `local:<number>`. */
    readonly movedFrom?: string;
    /** It is being moved to GitHub, see `RepositoryMoves`. */
    readonly moving?: true;
    readonly state: "ready" | "paused";
    /** Why archiving paused, see `RepositoryPause`. */
    readonly reason?: string;
    /** When the platform last looked at the repository. */
    readonly checkedAt?: number;
    /** The repository cannot be used, and the project cannot be edited: see `RepositoryUnusable`. */
    readonly unusable?: RepositoryUnusable;
  };
  /**
   * How far archiving got. `behind`: the platform has changes that are not archived yet.
   * `failingSince`: see `RepositoryStatus.failingSince`.
   */
  readonly archive?: {
    readonly at?: number;
    readonly seq: number;
    readonly behind: boolean;
    readonly failingSince?: number;
  };
  /**
   * What people have to do something about: it has no repository yet ("noRepository"), archiving
   * into its repository paused ("repository"), its repository cannot be used, and so neither can
   * the project ("unusable", see `repository.unusable`), changes of the repository clash with the
   * project's ("conflicts"), or files of the repository could not be taken in ("blocked").
   */
  readonly attention?:
    "noRepository" | "repository" | "unusable" | "conflicts" | "blocked" | (string & {});
  /**
   * Its cover, where an editor sent one: what it is known by, see `coverEtag`, and when the
   * platform got it. `CoverAccess.get` gives the picture.
   */
  readonly cover?: { readonly etag: string; readonly at: number; readonly chosen?: true };
  /** How long its main timeline was when the cover was made, in milliseconds. */
  readonly durationMs?: number;
}

/**
 * Why the platform could not make the working copy of a project from its repository the last time
 * it tried: what the repository has does not read as the format says ("unreadable", `files` the
 * documents), has no project at its top ("notProject"), is larger than a project of the platform may
 * be ("tooLarge"), is of a newer format ("tooNew"), is another project ("identity"); the person keeps
 * as much as they may ("quota"); the repository cannot be used ("unusable", `reason` as the pause
 * says it); or GitHub or the platform failed ("unavailable"), which is tried again. `retryAt`: from
 * when it is tried again as it is asked for. Times are milliseconds since 1970.
 */
export interface CloudCopyProblem {
  readonly code:
    | "unreadable"
    | "notProject"
    | "tooLarge"
    | "tooNew"
    | "identity"
    | "quota"
    | "unusable"
    | "unavailable"
    | (string & {});
  readonly at: number;
  readonly files?: readonly string[];
  readonly reason?: string;
  readonly retryAt?: number;
}

/**
 * What asking for the working copy of a project that only its repository has came to, see
 * `CloudAccess.wake`: it is there ("live"), or on its way back ("restoring"); or it stays as it is,
 * for want of a repository ("noRepository"), as that cannot be used ("unusable"), as making it failed
 * a moment ago ("busy", with why and when it is tried again), or as the branch was asked for where
 * that is no answer ("notAllowed"); or the platform has no such project of whoever is signed in
 * ("missing").
 */
export type CloudWake =
  | { readonly copy: "live" | "restoring" }
  | {
      readonly copy: "released";
      readonly refused: "noRepository" | "unusable" | "busy" | "notAllowed";
      readonly copyProblem?: CloudCopyProblem;
      /** Seconds, for "busy". */
      readonly retryAfter?: number;
    }
  | { readonly copy: "missing" };

/**
 * What came of renaming a project of the platform without opening it, see `CloudAccess.rename`:
 * renamed (also where it was called so already); not renamed, as it is locked or its repository
 * cannot be used, or the name is none; on its way back from its repository first ("waking": ask
 * again once `wake` says it is "live"), or it cannot be made from there, as `CloudWake` says; or not
 * there, or not the person's.
 */
export type CloudRename =
  | { readonly kind: "renamed"; readonly name: string; readonly batch?: string }
  | { readonly kind: "refused"; readonly why: "locked" | "unusable" | "invalid" | "quota" }
  | { readonly kind: "waking" }
  | Extract<CloudWake, { readonly copy: "released" }>
  | { readonly kind: "missing" };

/**
 * Why the working copy of a project is not let go of now, see `CloudAccess.release`, as the
 * platform says it (`ReleaseBlock` of the server's sync/releasable.ts): it has no repository
 * ("noRepository"), or none with an archive of it ("neverArchived"); changes are not in the
 * repository yet and go there by themselves ("pending"); an archive, a merge or a task goes on with
 * it ("busy"); a window has it open ("connected"); files of its assets are still on their way into
 * the large file storage ("uploading", `count`); the repository cannot be used ("unusable",
 * `reason` the pause); conflicts with GitHub wait for people ("conflicts", `count`); archiving
 * paused ("paused", `reason`, `detail`) or fails ("failing", `failures`, `detail`); or the
 * repository, looked at just now, could not give it back ("repository", `reason`: gone,
 * unauthorized, transferred, missing, rewritten, unreachable). A code the editor does not know is one of a
 * newer platform.
 */
export interface ReleaseBlock {
  readonly code:
    | "noRepository"
    | "neverArchived"
    | "pending"
    | "busy"
    | "connected"
    | "uploading"
    | "unusable"
    | "conflicts"
    | "paused"
    | "failing"
    | "repository"
    | (string & {});
  readonly reason?: string;
  readonly count?: number;
  readonly failures?: number;
  readonly detail?: string;
}

/**
 * What letting go of a working copy came to, see `CloudAccess.release`: done; not, and why; there
 * is no copy to let go of (let go of already, or being made again); not there, or not the
 * person's; or the person may see it and not manage it, as a member.
 */
export type CloudRelease =
  | { readonly kind: "released" }
  | { readonly kind: "refused"; readonly why: ReleaseBlock }
  | { readonly kind: "notLive" | "missing" | "forbidden" };

/**
 * Where projects sync to: a platform, as the host reaches it. The editor runs the protocol over the
 * connections, see `SyncClientMessage`, and keeps its records here.
 */
export interface CloudAccess {
  /** The platform, as an address such as https://platform.example: what a `CloudLink` names. */
  readonly platform: string;
  /** A new connection for syncing a project. */
  connect(): CloudConnection;
  /**
   * The projects on the platform of whoever is signed in, most recently changed first. Rejects when
   * the platform cannot say, also where it does not answer for a while or answers something that
   * is no list, with a `CloudSignedOut` when nobody is signed in. Each project is there once, by
   * an id the sync protocol takes: whether the platform still has a project is read from this.
   */
  list(): Promise<readonly CloudProjectSummary[]>;
  /** Which projects of this browser are connected, and how far they got. */
  readonly links: CloudLinks;
  /**
   * Which window of this browser syncs a project, by the key the browser keeps it by, see
   * `CloudLink.key`: one at a time, as only one window writes a folder.
   */
  syncer(key: string): FolderWriter;
  /** How the windows of this browser tell each other about the sync of a project. */
  line(key: string): CloudLine | undefined;
  /**
   * Takes away a project of the platform, with all the platform has of it; the repository it is
   * saved to stays as it is. Nothing on this computer changes. Without `options` only one that is
   * not saved to a repository goes: one that connecting made and people gave up on, or one from
   * before projects of the platform always had a repository; and one whose repository cannot be
   * used (`RepositoryUnusable`), as nothing of it can be archived any more. One that is saved to a
   * repository goes with `archived`, where the repository has everything up to that update of
   * the platform, the head, and archiving goes as it should; or with `discard`, where people let go
   * of whatever the repository does not have, see `CloudRemoveOptions`.
   *
   * Resolves to "removed"; to "missing" when the platform has no such project of whoever is signed
   * in: one that is gone, or one of somebody else, which the platform does not tell apart; to
   * "hasRepository" for one that is saved to a repository and was asked for without `options`; or
   * to why it stays, see `CloudRemoveRefusal`. Rejects when the platform could not say, also where
   * it does not answer for a while, with a `CloudSignedOut` when nobody is signed in: the project
   * may still be there then. Missing where the platform takes no projects away.
   */
  remove?(project: string, options?: CloudRemoveOptions): Promise<CloudRemoval>;
  /**
   * Asks for the working copy of a project that only its repository has now (`copy` "released" in
   * the list) to be made again from there, see `CloudWake`: the list says once it is "live". With
   * `fromBranch`, from the branch as it is rather than the last archive, where that failed for what
   * the repository had and people put it right on GitHub: such a copy has nothing in common with
   * the one before. Rejects where the platform could not say, with a `CloudSignedOut` when nobody is
   * signed in. Missing where the platform makes no copies again.
   */
  wake?(project: string, options?: { readonly fromBranch?: boolean }): Promise<CloudWake>;
  /**
   * Renames a project of the platform on the platform, without opening it, see `CloudRename`: its
   * windows anywhere hear it at once, and the list says it. Rejects where the platform could not
   * say, with a `CloudSignedOut` when nobody is signed in. Missing where the platform does not.
   */
  rename?(project: string, name: string): Promise<CloudRename>;
  /**
   * Lets go of the working copy of a project of the person's on the platform, to have room there
   * (`storage.platform`): it stays in the list, and is made again from its repository as it is
   * opened, slower by a few seconds. Only where the repository has all of it and gives it back right
   * now, see `CloudRelease`. Rejects where the platform could not say, with a `CloudSignedOut` when
   * nobody is signed in. Missing where the platform does not.
   */
  release?(project: string): Promise<CloudRelease>;
  /**
   * What changed of the person's list, as the platform says it at once, see `PersonEventsAccess`.
   * Without it, the list is read again now and then only.
   */
  readonly events?: PersonEventsAccess;
  /**
   * Where the conversations and AI tools of a project of the platform, in the person's windows on
   * any computer, see each other and leave each other messages, see `AgentPost`. Without it, the
   * window sees only its own, and those kept.
   */
  readonly agentPost?: AgentPost;
  /**
   * Saving projects of the platform to a Git repository of the person, where the platform does that:
   * it archives what it has of a project into the repository by itself. Without it, there is none.
   */
  readonly repository?: RepositoryAccess;
  /**
   * Sending the files of assets into the large file storage (Git LFS) of the repository a project is
   * saved to, through the platform: it takes a file in pieces, checks it, and passes it on. Without
   * it, there is none.
   */
  readonly lfs?: LfsAccess;
  /**
   * What people have in the large file storage of their repositories through the platform, and how
   * they go about it, see `LfsAccountAccess`. Without it, nothing is known of it.
   */
  readonly lfsAccount?: LfsAccountAccess;
  /** The covers of its projects, for the start page on any computer. Without it, there are none. */
  readonly cover?: CoverAccess;
  /**
   * How the person organises their projects of the platform, and their groups, for the start page
   * on any computer, see `OrganizerAccess`. Without it, only this browser keeps that.
   */
  readonly organizer?: OrganizerAccess;
  /**
   * The AI settings and keys of the person, which go with the account while they let them, see
   * `AiSyncAccess`. Without it, they stay in this browser.
   */
  readonly aiSync?: AiSyncAccess;
  /**
   * The conversations with AI about projects of the platform, which go with the account, see
   * `ChatSyncAccess`. Without it, they stay in this browser.
   */
  readonly chats?: ChatSyncAccess;
  /**
   * The open catalog of models (models.dev) as the platform has it, for a browser that cannot read
   * it itself: rejects where the platform cannot say. Asks nothing of anyone. See `ModelCatalog`.
   */
  readonly modelCatalog?: () => Promise<ModelCatalog>;
}

/** How the server on this computer stands, as its settings show it, see `LocalServerAccess`. */
export interface LocalServerState {
  readonly version: string;
  /** The data folder of the server. */
  readonly dataDir: string;
  /** Its own PostgreSQL and its major version, or one people gave it. */
  readonly database: { readonly kind: "own"; readonly major: number } | { readonly kind: "given" };
  /** The master key, which seals the keys of AI services; missing where there is none. */
  readonly masterKey?: {
    readonly path: string;
    /** Which key it is, as a short digest: never the key. */
    readonly fingerprint: string;
    /** People said they saved a copy of this key. */
    readonly saved: boolean;
    /** It was made again as the server started (the one before was gone): what it sealed is lost. */
    readonly madeAgain: boolean;
  };
  /** Folders of versions of PostgreSQL before, which an upgrade left. */
  readonly old: readonly {
    readonly name: string;
    readonly major: number;
    readonly bytes: number;
  }[];
  /** The upgrade to a new PostgreSQL did not go as the server started: it runs on the one before. */
  readonly upgradeFailed?: { readonly from: number; readonly to: number; readonly reason: string };
  /** Saving projects to GitHub, with a GitHub App of people's own: see `LocalGitHubState`. */
  readonly github?: LocalGitHubState;
  /** Who may, where the server is for a team (`--listen`): see `WorkspaceState`. */
  readonly workspace?: WorkspaceState;
}

/**
 * The list of who may on a server of one team (`npx animaquill --listen`): everyone on it sees and
 * changes every project, signed in through GitHub.
 */
export interface WorkspaceState {
  readonly people: readonly WorkspacePerson[];
  /**
   * The person of the computer it runs on, who is of it whatever the list says, with the name of
   * the account of GitHub they connected (null where none): missing where there is none yet.
   */
  readonly machine?: { readonly login: string | null };
  /** Whether the person who asks changes the list: whoever runs the server. */
  readonly manage: boolean;
  /** The server answers over plain HTTP, as whoever runs it allowed on purpose. */
  readonly http: boolean;
  /**
   * The compositor or scenes are on the editor's site, as browsers count sites (by registrable
   * domain, such as `example.com`): what projects run there may write cookies the editor is sent.
   */
  readonly sameSite?: { readonly site: string; readonly origins: readonly string[] };
  /** Where GitHub comes back to after signing in, which the App needs: for whoever runs it. */
  readonly callback?: string;
}

export interface WorkspacePerson {
  /** What the entry is known by, to take it off. */
  readonly key: string;
  /** The name on GitHub. */
  readonly login: string;
  /** Given as the server was started: only that changes it. */
  readonly fixed: boolean;
  /** Whoever runs the server. */
  readonly deployer: boolean;
  /** Someone of this name signed in: the entry is that account's, also as it is renamed. */
  readonly seen: boolean;
}

/** What someone on the list sees of a team's server who does not run it: the list alone. */
export interface MemberServerState {
  readonly member: true;
  readonly version: string;
  readonly workspace: WorkspaceState;
}

/**
 * How saving to GitHub stands on the server on this computer: the App people made for it, whether
 * the server runs with it, where it is installed, and the account of GitHub connected.
 */
export interface LocalGitHubState {
  readonly app?: {
    readonly slug: string;
    readonly owner: { readonly login: string; readonly type: string };
    /** Its settings on GitHub. */
    readonly settingsUrl: string;
  };
  /** "starting": the server starts again with the App just made; "failed": it did not (`problem`). */
  readonly running: "off" | "starting" | "on" | "failed";
  readonly problem?: string;
  readonly installations: readonly {
    readonly account: string;
    readonly type: string;
    readonly suspended: boolean;
  }[];
  /** Where people install the App, and manage where it is installed. */
  readonly installUrl?: string;
  readonly connected?: { readonly login: string };
  /** GitHub did not know the App when last asked: it was deleted there. */
  readonly missing?: boolean;
  /**
   * This computer's clock is off GitHub's by about `minutes`, more than the App's signature
   * allows: `known` where the server could make up for it and GitHub knew the App all the same.
   */
  readonly clock?: { readonly minutes: number; readonly known: boolean };
  /** The server has a file of an App it cannot read (`problem`): to be put away for another. */
  readonly unreadable?: boolean;
  /**
   * The server runs on another port than when the App was made: the callback URL (and setup URL)
   * the App has on GitHub, and the one it has to have now.
   */
  readonly moved?: { readonly registered: string; readonly current: string };
}

/**
 * How a step of setting up GitHub ended, as the address the page came back to says it: the App
 * made, installed, the account connected, or how it did not go.
 */
export type LocalGitHubOutcome =
  | "created"
  | "installed"
  | "connected"
  | "cancelled"
  | "failed"
  | "expired"
  | "busy"
  | "unavailable"
  | "disabled"
  | "taken";

/** The server on this computer, for its settings. Rejects where it cannot be reached. */
export interface LocalServerAccess {
  read(): Promise<LocalServerState | MemberServerState>;
  /**
   * Puts someone on the list of a team's server, by their name on GitHub, once GitHub said it has
   * that person: "added"; "unchecked", added as it is, as GitHub could not be asked; "there"
   * where they are; and not added, "missing" for a name GitHub does not have, "notPerson" for an
   * account that is not a person's (an organization), "invalid" for a name that cannot be one.
   * Rejects where it cannot be reached.
   */
  addPerson(
    login: string,
  ): Promise<"added" | "unchecked" | "there" | "missing" | "notPerson" | "invalid">;
  /** Takes someone off the list (`WorkspacePerson.key`): their sessions end at once. */
  removePerson(key: string): Promise<void>;
  /**
   * Leaves for GitHub to make the App, on the person's account or on `organization`'s: the page
   * comes back with how it went (`takeGitHubOutcome`).
   */
  makeGitHubApp(organization?: string): Promise<void>;
  /** Leaves for GitHub to install the App, and comes back. */
  installGitHubApp(): void;
  /** Leaves for GitHub to connect the person's account, and comes back. */
  connectGitHub(): Promise<void>;
  /** Asks GitHub where the App is installed now. */
  checkInstallations(): Promise<void>;
  /** Asks GitHub again whether it knows the App (`LocalGitHubState.missing`). */
  checkGitHubApp(): Promise<void>;
  /** People gave the App on GitHub the address of now (`LocalGitHubState.moved`). */
  gitHubAddressChanged(): Promise<void>;
  /** The account of GitHub off the person again; projects saved to GitHub go on being saved. */
  disconnectGitHub(): Promise<void>;
  /**
   * Puts the App away, kept in a folder of the data folder (resolves to its name), and the server
   * starts again without it, to make another. The account of GitHub goes with it.
   */
  replaceGitHubApp(): Promise<string>;
  /** How the step of GitHub that brought this page here ended, once: taken out of the address. */
  takeGitHubOutcome(): LocalGitHubOutcome | undefined;
  /** The master key as its file has it, to save a copy. */
  masterKey(): Promise<string>;
  /** People saved a copy of the key of this digest. */
  keySaved(fingerprint: string): Promise<void>;
  /** Takes away a folder of `old`. */
  removeOld(name: string): Promise<void>;
}

/**
 * Everything of the AI settings an account keeps, see ai-sync-rules.ts: by this computer's clock,
 * as the host has the platform's times agree with it.
 */
export interface AccountAiSettings {
  /** Whose they are, see `AccountSnapshot.id`. */
  readonly account: string;
  /** Moves on with every change, for asking whether anything changed (`AiSyncAccess.read`). */
  readonly revision: number;
  /** The format they are in, see `AI_SYNC_FORMAT`: a newer one is not written over. */
  readonly format: number;
  readonly entries: Readonly<Record<string, AiEntry>>;
  /** What is secret of each service, by the id of the service. */
  readonly keys: Readonly<Record<string, AiSyncKey>>;
  /**
   * The services whose secret the platform keeps but cannot open any more (its master key changed):
   * not in `keys`, and to be given again. Missing where there are none.
   */
  readonly unreadable?: readonly string[];
}

/** What changed of the AI settings on this device, see `AiSyncAccess.change`. */
export interface AccountAiChanges {
  /** Whose they are: nothing is kept where the session is of somebody else. */
  readonly account: string;
  readonly entries: readonly ({ readonly name: string } & AiEntry)[];
  readonly keys: readonly ({ readonly service: string } & AiSyncKey)[];
  /**
   * The format the entries are in (`AI_SYNC_FORMAT`): 1 unless said. A platform keeps the highest
   * it was given, and editors of a lower one leave the settings alone from then on.
   */
  readonly format?: number;
}

/**
 * The AI settings and keys of the person on a platform (docs/design/chat-and-models.md of
 * AnimaQuill Cloud, 5): entries merged one by one, the later wins, see ai-sync-rules.ts. Rejects
 * with a `CloudSignedOut` when nobody is signed in, a `CloudOtherAccount` where the session is of
 * another account, an `AiSyncNewer` where a newer editor wrote them, and an `AiSyncTooLarge` where
 * they would be larger than `AI_SYNC_BYTES`: nothing of the changes is kept then. Whether they go
 * at all is up to each device (docs/design/settings-and-properties.md of AnimaQuill Cloud, 9.2):
 * the platform keeps what it has, whatever a device does.
 */
export interface AiSyncAccess {
  /** Everything, or only `{revision}` where it is still `since`. */
  read(since?: number): Promise<
    | AccountAiSettings
    | {
        readonly revision: number;
        readonly unchanged: true;
        readonly account: string;
      }
  >;
  /** Keeps changes, and says everything as it is then, and which entries it did not take. */
  change(changes: AccountAiChanges): Promise<{
    readonly state: AccountAiSettings;
    /** Entries (`key:<service>` of keys) not taken, as not made as they should be. */
    readonly refused: readonly string[];
    /** Entries not taken, as the settings would be larger than `AI_SYNC_BYTES` with them. */
    readonly tooLarge: readonly string[];
  }>;
}

/** A newer editor wrote the AI settings of the account: this one leaves them alone. */
export class AiSyncNewer extends Error {
  override readonly name = "AiSyncNewer";
}

/** The AI settings would be larger than a platform keeps. */
export class AiSyncTooLarge extends Error {
  override readonly name = "AiSyncTooLarge";
}

/** A conversation of a project of the platform as the account keeps it. */
export interface AccountChatSummary {
  readonly revision: number;
  readonly summary: Omit<SavedChatSummary, "project">;
}

/**
 * The conversations of the person about projects of the platform, each private to them (docs/design
 * /chat-and-models.md of AnimaQuill Cloud, 5.4): a conversation is written whole, over the revision
 * it was read at (`base`, null for a new one); where another device wrote it since, that rejects
 * with a `ChatNewer`, and the editor takes theirs. Rejects with a `CloudSignedOut` when nobody is
 * signed in; `save` resolves to undefined where the platform does not keep it (not a project of the
 * person's, or too large): it stays on this device.
 */
export interface ChatSyncAccess {
  list(project: string): Promise<{ readonly chats: readonly AccountChatSummary[] }>;
  load(
    project: string,
    id: string,
  ): Promise<{ readonly revision: number; readonly chat: SavedChat } | undefined>;
  /**
   * Rejects with a `ChatImagesMissing` where the conversation names pictures the platform does not
   * have (and that do not say they stayed here, `ChatImageRef.held`): `putImage` them, then again.
   */
  save(project: string, chat: SavedChat, base: number | null): Promise<number | undefined>;
  remove(project: string, id: string): Promise<void>;
  /**
   * Puts a picture of a conversation on the platform, once for the person however many
   * conversations have it: `stored` once it is there (also where it was already), `full` where the
   * person's room for pictures has none for it, `unavailable` where the platform keeps no pictures
   * now. Rejects where the platform could not be asked, or the picture did not arrive as it is.
   * Missing where the platform keeps no pictures at all.
   */
  putImage?(ref: ChatImageRef, blob: Blob): Promise<"stored" | "full" | "unavailable">;
  /** A picture of the person's conversations the platform has; undefined where it has not. */
  getImage?(ref: ChatImageRef): Promise<Blob | undefined>;
  /** How much of their room the person's pictures take, and which conversations have them. */
  imageUsage?(): Promise<ChatImageUsage>;
}

/** The pictures of a person's conversations on a platform, see `ChatSyncAccess.imageUsage`. */
export interface ChatImageUsage {
  /** Bytes taken, and at most: null for no limit, as on a server of its own. */
  readonly used: number;
  readonly limit: number | null;
  /** Each conversation that has pictures there, by its project of the platform, largest first. */
  readonly chats: readonly {
    readonly project: string;
    readonly projectName: string;
    readonly chat: string;
    readonly title: string;
    readonly images: number;
    readonly bytes: number;
  }[];
}

/** The platform does not have pictures the conversation names: `images`, by their hash in hex. */
export class ChatImagesMissing extends Error {
  override readonly name = "ChatImagesMissing";
  readonly images: readonly string[];
  constructor(images: readonly string[]) {
    super("The platform does not have pictures of the conversation");
    this.images = images;
  }
}

/** Another device wrote the conversation since it was read here: `revision` is theirs. */
/**
 * The platform takes no conversation from an editor this old (`OLDEST_EDITOR` of the platform): one
 * that could lose what a newer editor wrote in it. A reload of the page brings the newer editor.
 */
export class ChatOutdated extends Error {
  override readonly name = "ChatOutdated";
  constructor() {
    super("This editor is too old to write conversations to the account");
  }
}

/**
 * Another device wrote a conversation since this page read it: the conversation is theirs now.
 * Where what this page had said something else, `copy` is the conversation it went into, with the
 * name it got: what this page writes of it from now on goes there, see `AccountChats`.
 */
export class ChatNewer extends Error {
  override readonly name = "ChatNewer";
  readonly revision: number;
  readonly copy: { readonly id: string; readonly title: string } | undefined;
  constructor(revision: number, copy?: { readonly id: string; readonly title: string }) {
    super("Another device wrote the conversation");
    this.revision = revision;
    this.copy = copy;
  }
}

/**
 * A group of projects as an account keeps it, see `OrganizerAccess`: by an id the editor made, with
 * when it last changed (made, renamed, taken away), in milliseconds since 1970 by this computer's
 * clock. One taken away stays, as such, for a long while.
 */
export interface AccountGroup {
  readonly id: string;
  readonly name: string;
  readonly at: number;
  readonly deleted?: true;
}

/**
 * How an account organises a project of the platform: whether it is starred, and which group it is
 * in (null: none), each with when it last changed, by this computer's clock. What is missing was
 * never said. A group that is taken away leads nowhere: the project is in none then.
 */
export interface AccountMarks {
  readonly project: string;
  readonly star?: { readonly starred: boolean; readonly at: number };
  readonly group?: { readonly id: string | null; readonly at: number };
  /** When the person last opened it, on any computer. */
  readonly opened?: number;
}

/** A change of `AccountMarks`: opening it is said by when, which the latest of wins. */
export interface AccountMarksChange extends Omit<AccountMarks, "opened"> {
  readonly opened?: { readonly at: number };
}

/** Everything an account keeps of how its projects are organised. */
export interface AccountOrganized {
  /**
   * Whose it is, see `AccountSnapshot.id`: whoever the platform's session is of, which another
   * window may have changed since this one asked who is signed in.
   */
  readonly account: string;
  readonly groups: readonly AccountGroup[];
  readonly marks: readonly AccountMarks[];
}

/**
 * What came of a group given to an account, see `OrganizerAccess.change`. "kept": it is as given.
 * "older": the account has a change of it that is as late or later. "missing": taking away one that
 * it does not have. "tooMany": it has as many groups as anyone may. `taken`: another of its groups,
 * this one, has that name, whatever the case or width of its letters.
 */
export type AccountGroupOutcome =
  | "kept"
  | "older"
  | "missing"
  | "tooMany"
  /** Its name is none a group can have, see `groupNameOf`: nothing is kept of it. */
  | "invalid"
  | { readonly taken: string };

/**
 * What came of marks given to an account, field by field: "kept", or "older" where it has a change
 * as late or later; "noGroup" where it has no such group, not even one taken away. `missing`: no
 * such project of the account, as one that is gone.
 */
export interface AccountMarksOutcome {
  readonly project: string;
  readonly missing?: true;
  readonly star?: "kept" | "older";
  readonly group?: "kept" | "older" | "noGroup";
  readonly opened?: "kept" | "older";
}

/** Changes given to an account in one go: the groups first, then the marks. */
export interface AccountChanges {
  /**
   * Whose they are, see `AccountSnapshot.id`: the platform takes none of them where its session is
   * of somebody else, see `CloudOtherAccount`.
   */
  readonly account: string;
  readonly groups?: readonly AccountGroup[];
  readonly marks?: readonly AccountMarksChange[];
}

/** What came of `AccountChanges`, one for each in the same order, and everything as it is then. */
export interface AccountChangesAnswer {
  readonly groups: readonly AccountGroupOutcome[];
  readonly marks: readonly AccountMarksOutcome[];
  readonly state: AccountOrganized;
}

/**
 * How the person who is signed in organises their projects of the platform, kept by the platform:
 * each change is kept where it is later than what it has of the same field (the star, the group of a
 * project; a group as a whole), see the design of the start page, 6.6. The online mode reads it
 * and writes each change here at once (docs/design/online-offline.md of AnimaQuill Cloud, 2.1). Times are of this computer's
 * clock both ways: the host has them agree with the platform's. Rejects where the platform could not
 * say, with a `CloudSignedOut` when nobody is signed in, and with a `CloudOtherAccount` where
 * changes are of another account than the one its session is of.
 */
export interface OrganizerAccess {
  read(): Promise<AccountOrganized>;
  /** At most `ORGANIZER_BATCH` groups and as many marks in one go. */
  change(changes: AccountChanges): Promise<AccountChangesAnswer>;
}

/** What a project of the platform that is saved to a repository may go with, see `CloudAccess.remove`. */
export interface CloudRemoveOptions {
  /**
   * The update of the platform that the editor saw archived: the project goes only where that is
   * its head, the repository has it, and archiving goes as it should.
   */
  readonly archived?: number;
  /** People let go of whatever the repository does not have: it goes as it is. */
  readonly discard?: boolean;
}

/**
 * Why a project of the platform stayed, see `CloudAccess.remove`. "notArchived": the repository
 * does not have everything up to `head`, the update the platform has now, or archiving does not go
 * as it should: `state` and `reason` as `RepositoryStatus` says them, `archiving` where an archive
 * people asked for is not done yet, `failures` where the last ones failed. Archive, wait, and ask
 * again. "uploading": files of the project are still on their way into the large file storage of
 * the repository, `uploads` of them.
 */
export type CloudRemoveRefusal =
  | {
      readonly kind: "notArchived";
      readonly head: number;
      readonly archivedSeq: number;
      readonly state: "ready" | "paused" | (string & {});
      readonly reason?: RepositoryPause | (string & {});
      readonly archiving: boolean;
      readonly failures?: number;
    }
  | { readonly kind: "uploading"; readonly uploads: number };

/** What asking the platform to take a project away came to, see `CloudAccess.remove`. */
export type CloudRemoval = "removed" | "missing" | "hasRepository" | CloudRemoveRefusal;

/** Nobody is signed in to the platform. */
export class CloudSignedOut extends Error {
  override readonly name = "CloudSignedOut";
}

/**
 * Somebody else is signed in to the platform than a window took to be, as after signing out and in
 * again in another window: what the window has is not of this account.
 */
export class CloudOtherAccount extends Error {
  override readonly name = "CloudOtherAccount";
}

/** A repository people can choose to save a project to, as the platform lists them. */
export interface RepositoryChoice {
  /** Its number on the Git platform, which stays as it is renamed. */
  readonly id: number;
  readonly owner: string;
  readonly name: string;
  readonly fullName: string;
  readonly private: boolean;
  /** Whether the person may write to it. */
  readonly pushable: boolean;
  /** As far as the Git platform tells: an empty one can look not empty, never the other way. */
  readonly empty: boolean;
  readonly archived: boolean;
  /** Another project of the platform is saved there. */
  readonly linked: boolean;
  /** Which one, where it is a project of whoever is signed in. */
  readonly linkedProject?: { readonly id: string; readonly name: string };
}

export interface RepositoryList {
  readonly repositories: readonly RepositoryChoice[];
  readonly page: number;
  /** There is another page. */
  readonly more: boolean;
  /** Where people choose which repositories the platform may touch. */
  readonly manageUrl: string;
}

/**
 * A new private repository, or one people have: a public one only with `confirmPublic`. With
 * `switch` it takes the place of the repository the project is saved to now, also while archiving
 * into that one goes as it should: what was archived there stays there.
 */
export type RepositoryLink =
  | { readonly create: { readonly name: string }; readonly switch?: boolean }
  | {
      readonly existing: { readonly id: number };
      readonly confirmPublic?: boolean;
      readonly switch?: boolean;
    };

/**
 * Whether a repository could take a project, asked before anything is made, see
 * `RepositoryAccess.check`. Not `ok`: the name of a new one is taken ("nameTaken") or not one
 * GitHub takes ("invalidName"); one people have holds a project already ("hasProject", with what of
 * it is there), is the repository of another project of the platform ("linkedElsewhere", with which
 * one where it is the person's), cannot be written ("notPushable"), is public, which people have
 * to say yes to ("public"), or is not there ("notFound"); or the GitHub App is not on the account
 * ("notInstalled"). A platform can say a reason this editor does not know.
 */
export type RepositoryCheck =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly reason:
        | "nameTaken"
        | "invalidName"
        | "hasProject"
        | "linkedElsewhere"
        | "notPushable"
        | "public"
        | "notFound"
        | "notInstalled"
        | (string & {});
      readonly files?: readonly string[];
      readonly project?: { readonly id: string; readonly name: string };
    };

/** Why archiving stopped until people do something about it. */
export type RepositoryPause =
  /** Files of the project were changed in the repository, see `RepositoryStatus.diverged`. */
  | "diverged"
  /** The repository is gone, or the platform may not touch it any more. */
  | "gone"
  | "uninstalled"
  | "suspended"
  /** The repository is archived, and so read-only. */
  | "archived"
  /** The platform may not move the branch, as a protected branch: `detail` says what it said. */
  | "protected"
  /** The repository is on another account now than the one it was linked on. */
  | "transferred"
  /** animaquill.json is not what the format says. */
  | "manifest"
  /** What would be saved does not read as a project. */
  | "invalid"
  /**
   * Merging changes on GitHub (docs/design/start-and-cloud.md of AnimaQuill Cloud, 10): conflicts
   * wait for people, see `RepositoryStatus.conflicts`.
   */
  | "conflicts"
  /** Files on GitHub that the merge could not take in wait, see `RepositoryStatus.blocked`. */
  | "blocked"
  /** ...as the project is locked: merged again once it is not. */
  | "locked"
  /** The history of the branch on GitHub was rewritten: nothing is merged until people choose. */
  | "rewritten"
  /** More changed on GitHub than one merge takes. */
  | "too-large"
  /**
   * After a rewritten history: what it took away cannot be told apart from the project, see
   * `RepositoryStatus.diverged`: those files were taken away on GitHub, and would be written back.
   */
  | "unmerged"
  /**
   * A repository of the server's own does not read as Git any more: archiving starts over into a
   * new one, see `RepositoryAccess.restart`.
   */
  | "broken";

/**
 * The repository of a project cannot be used: deleted, taken out of what the platform may touch,
 * moved to another account, or the platform's access to the account taken away or suspended
 * (`reason`, as the pause of archiving says it), since the platform first found it so (`since`).
 * The project cannot be edited meanwhile, and the platform takes it away at `deleteAt` unless the
 * repository can be used again before; without `deleteAt`, it takes none away. Times are
 * milliseconds since 1970.
 */
export interface RepositoryUnusable {
  readonly reason: RepositoryPause | (string & {});
  readonly since: number;
  readonly deleteAt?: number;
  /** For "gone", where the platform can tell, as `RepositoryStatus.gone`. */
  readonly gone?: "deleted" | "unauthorized";
}

/** The repository of a project, and how archiving into it goes. Times are milliseconds since 1970. */
/** Where a repository is kept: on GitHub, or a Git repository of the server's own. */
export type RepositoryPlace = "github" | "local";

/**
 * Where people see a repository on GitHub: only for one that is there, and only where the platform
 * says. A repository of the server's own has no page.
 */
/**
 * What a repository is called where a project says where the files of its assets are (the `repo`
 * of a place in Git LFS, `Here`): its number on GitHub; `local:<number>` for one of the server's
 * own, which no number on GitHub can be. The server says it the same way.
 */
export const repoHereOf = (repository: {
  readonly place?: RepositoryPlace | undefined;
  readonly id: number;
}): string => (repository.place === "local" ? `local:${repository.id}` : String(repository.id));

/**
 * Where a project's repository is, as places of assets go (`Here` of the core library): its name
 * (`repoHereOf`), and the name of the repository of the server's own it was moved from, where it
 * was (`movedFrom`): the same objects went along, so what was put there counts as here, also as it
 * is still written so by pages that heard nothing of the move.
 */
export const hereOfRepository = (repository: {
  readonly place?: RepositoryPlace | undefined;
  readonly id: number;
  readonly movedFrom?: { readonly repo: string } | string | undefined;
}): { readonly repo: string; readonly alsoRepos?: readonly string[] } => {
  const repo = repoHereOf(repository);
  const moved =
    typeof repository.movedFrom === "string" ? repository.movedFrom : repository.movedFrom?.repo;
  return repository.place !== "local" && moved !== undefined && moved !== repo
    ? { repo, alsoRepos: [moved] }
    : { repo };
};

export const gitHubUrlOf = (
  repository: RepositoryStatus["repository"] | undefined,
): string | undefined =>
  repository?.place === "github" && repository.url ? repository.url : undefined;

export interface RepositoryStatus {
  readonly repository?: {
    /** "github" from a server that does not say. */
    readonly place: RepositoryPlace;
    readonly id: number;
    readonly owner: string;
    readonly name: string;
    readonly fullName: string;
    readonly private: boolean;
    readonly branch: string;
    /** Where people see it, where they can: on GitHub. */
    readonly url?: string;
    /** For a repository of the server's own: its folder on the server, for `git clone`. */
    readonly clone?: string;
    readonly createdHere: boolean;
    readonly linkedAt: number;
    /**
     * For one on GitHub that a repository of the server's own was moved to (`RepositoryMoves`):
     * what that one was called where places of assets say it (`local:<number>`), which counts as
     * this one, see `hereOfRepository`.
     */
    readonly movedFrom?: { readonly repo: string };
  };
  /**
   * The repository is being moved to GitHub, see `RepositoryMoves`: how far, and why it waits or
   * stopped. Missing where it is not.
   */
  readonly move?: {
    readonly phase: MovePhase;
    readonly percent?: number;
    readonly reason?: string;
  };
  /** "none": no repository; "ready": archiving goes as it should; "paused": see `reason`. */
  readonly state: "none" | "ready" | "paused";
  readonly reason?: RepositoryPause | (string & {});
  /**
   * For "gone", where the platform can tell the two apart: the repository was deleted, or the
   * platform may not touch it any more, as after people took it out of what the GitHub App may
   * reach. Missing where it cannot tell.
   */
  readonly gone?: "deleted" | "unauthorized";
  /** The repository cannot be used, and the project cannot be edited: see `RepositoryUnusable`. */
  readonly unusable?: RepositoryUnusable;
  /** Why archives fail now, where people know a word for it: the server's disk is full. */
  readonly failure?: "diskFull" | "reposUnreachable";
  /** A short word about the pause, or about the last failure, from the platform. */
  readonly detail?: string;
  /** An archive is waiting or running. */
  readonly archiving: boolean;
  readonly lastArchive?: {
    readonly sha: string;
    readonly seq: number;
    readonly at: number;
    /** "first", "auto" or "manual". */
    readonly kind: string;
    readonly changed: number;
    readonly removed: number;
    readonly url: string;
  };
  /** Documents the last archive could not write: the repository has an older version of them. */
  readonly kept?: readonly string[];
  /** Since when changes wait to be archived, and when they are due. */
  readonly dirtySince?: number;
  /**
   * When the platform lets go of its working copy unless somebody opens it before (sync/sweep.ts,
   * `releaseAtOf`): what is not in the repository by then is only on the devices that made it.
   * Milliseconds since 1970; missing while letting copies go has not begun, or the copy is not here.
   */
  readonly releaseAt?: number;
  readonly nextAt?: number;
  /** After failing: when it is tried again, and how many failed in a row. */
  readonly retryAt?: number;
  readonly failures?: number;
  /**
   * Since when archives fail for what only GitHub or the platform can put right, as GitHub being
   * away or limiting: the platform tries again by itself, and an editor tells people once it fails
   * for long. Missing while archives get through, or pause for people.
   */
  readonly failingSince?: number;
  /**
   * For "diverged": which files changed, on which commit: what `archiveNow` with `replace` goes on
   * top of. `deleted`: those of them the commit does not have any more, as against changed or new.
   */
  readonly diverged?: {
    readonly sha: string;
    readonly files: readonly string[];
    readonly deleted: readonly string[];
    /** Those of `files` that are pointers of the platform's large files, not files of the project. */
    readonly pointers?: readonly string[];
    /** For "rewritten" and "unmerged": the last commit both histories have. */
    readonly base?: string;
  };
  /** The last merge of changes on GitHub into the project: when, which commit, how many files. */
  readonly merge?: {
    readonly at: number;
    readonly sha: string;
    readonly files: number;
    readonly url: string;
  };
  /** Conflicts with changes on GitHub that wait for people, see `RepositoryAccess.conflicts`. */
  readonly conflicts?: number;
  /** Files on GitHub that the merge did not take in: which, why, and what was wrong. */
  readonly blocked?: readonly RepositoryBlocked[];
  /**
   * Which side a merge keeps first where both changed the same place (the project's properties,
   * 存放和同步): the editor's, or GitHub's. The other goes into the list of conflicts either way.
   */
  readonly prefer?: "editor" | "github";
  /** The update of the project the platform has, and the one the repository has. */
  readonly head: number;
  readonly archivedSeq: number;
  /**
   * Whether the platform has the working copy, as `CloudProjectSummary.copy`; which one it is, see
   * `CloudLink.generation`; and why making it again failed the last time, see `CloudCopyProblem`.
   * A platform from before says none of these.
   */
  readonly copy?: "live" | "released" | "restoring" | (string & {});
  readonly generation?: number;
  readonly copyProblem?: CloudCopyProblem;
  /**
   * Where the copy before this one was when the platform let go of it, once this one was made from
   * the repository: which one it was, and the update of it that the archive this one began as has
   * all up to. `commonBase`: whether this one began as that archive, which is then what a window of
   * the copy before has in common with it; false where it began as something else (the branch as
   * it is, or an archive that was not there any more), and there is nothing in common.
   */
  readonly rebuiltFrom?: {
    readonly generation: number;
    readonly archivedSeq: number;
    readonly commonBase: boolean;
  };
}

/**
 * Saving the projects of a platform to Git repositories (on AnimaQuill Cloud, GitHub): the platform
 * archives what it has of a project, when people stop for a while and now and then while they go on,
 * see `RepositoryStatus`. Projects are named by their id on the platform, `CloudLink.project`. What
 * the platform refuses rejects with `RepositoryRefused`; nobody signed in with `CloudSignedOut`.
 */
export interface RepositoryAccess {
  /** A page of the repositories people can choose, from 1. */
  list(page?: number): Promise<RepositoryList>;
  /**
   * Whether a repository could take a project, without making or linking anything: for telling
   * people before they go on. What it finds is the answer, see `RepositoryCheck`; it rejects only
   * where the platform could not look, as the other calls do.
   */
  check(choice: RepositoryLink): Promise<RepositoryCheck>;
  /** Saves a project to a repository from now on: the first archive follows at once. */
  link(project: string, choice: RepositoryLink): Promise<RepositoryStatus>;
  status(project: string): Promise<RepositoryStatus>;
  /**
   * Archives now. Also goes on after a pause; for "diverged" only with `replace`, the commit people
   * saw the changed files on, which the archive then writes over (never forced: it goes on top).
   */
  archiveNow(
    project: string,
    options?: {
      readonly replace?: string;
      /**
       * With `replace`: files of `diverged.files` the platform takes out of the project before the
       * archive, as GitHub took them away (a rewritten history), so that they are not written back.
       */
      readonly drop?: readonly string[];
    },
  ): Promise<RepositoryStatus>;
  /**
   * The conflicts of a project with changes on GitHub, those that wait first. Missing where the
   * platform merges nothing.
   */
  conflicts?(project: string): Promise<readonly RepositoryConflict[]>;
  /** One conflict whole, for one whose values were too large for the list (`large`). */
  conflict?(project: string, id: string): Promise<RepositoryConflict>;
  /**
   * People chose for conflicts: "ours" keeps what the project has, "theirs" says the editor took
   * GitHub's side already, as the update `seq`, which the platform has to have first ("behind").
   */
  resolve?(
    project: string,
    choice: {
      readonly ids: readonly string[];
      readonly keep: "ours" | "theirs";
      readonly seq?: number;
    },
  ): Promise<RepositoryStatus>;
  /** "用这里的内容覆盖" a file on GitHub that the merge did not take in ("notBlocked" otherwise). */
  useEditor?(project: string, path: string): Promise<RepositoryStatus>;
  /** "把 GitHub 上现在的版本并进来" after a rewritten history, `sha` the commit people saw. */
  mergeNow?(project: string, sha: string): Promise<RepositoryStatus>;
  /** Which side merges keep first, see `RepositoryStatus.prefer`: only people change it. */
  prefer?(project: string, prefer: "editor" | "github"): Promise<RepositoryStatus>;
  /**
   * A batch the platform wrote into a project itself, such as a merge of changes on GitHub (its id
   * is `SyncBatch.batch`), and whether it can be taken back as a whole now, see
   * `PlatformBatchState`. Refuses "notFound" for one that is not there.
   */
  batch?(project: string, batch: string): Promise<PlatformBatchState>;
  /**
   * Takes such a batch back as a whole ("撤销这次"), on the platform, which keeps what it takes
   * whatever window or device asks: `batch` is the batch itself, or the one that took it back last
   * to do it again (`PlatformBatchState.next`). What anybody changed since stays, and is said. The
   * next archive writes what the project has then. Refuses "notUndoable" with `why`.
   */
  undoBatch?(project: string, batch: string): Promise<PlatformBatchTaken>;
  /**
   * "Check again": the platform asks GitHub now whether the repository of a project can be used,
   * see `RepositoryStatus.unusable`; where it can, the project can be edited again. Resolves to the
   * status as it is then. Refuses "busy" more than once a minute, "unavailable" where GitHub could
   * not be asked, "notLinked" for a project without a repository.
   */
  recheck(project: string): Promise<RepositoryStatus>;
  /**
   * "从这个仓库恢复成在线项目": a repository of the person's that has a project at its top, which
   * linking turns away ("hasProject"), becomes a new project of theirs on the platform, saved to it,
   * made from the last commit of its branch. Resolves once it is there ("live"), or once it is on
   * its way and takes longer ("restoring"): the list says when it is there, or that it could not
   * be. Refuses as linking one does (notInstalled, notFound, notPushable, public, linkedElsewhere),
   * and noProject, unreadable (with `files`), tooLarge, tooNew, quota, unavailable. Missing where
   * the platform does not do that.
   */
  restore?(choice: {
    readonly existing: { readonly id: number };
    readonly confirmPublic?: boolean;
  }): Promise<RepositoryRestored>;
  /**
   * The repositories of the server's own that no project is saved to (its project deleted, or a
   * database from before), made for this person: what "从本机仓库恢复…" lists. Missing where the
   * platform has none.
   */
  localRepositories?(): Promise<readonly LocalRepository[]>;
  /** Restores one of `localRepositories` as `restore` does one on GitHub. */
  restoreLocal?(dir: string): Promise<RepositoryRestored>;
  /**
   * For a repository of the server's own that is gone or broken: what is there is put aside, never
   * taken away, and archiving starts over into a new one with the project as it is ("notBroken" for
   * any other, "busy" while an archive runs).
   */
  restart?(project: string): Promise<RepositoryStatus>;
  /**
   * Moving a project's repository of the server's own to GitHub, its history and its large files
   * with it, see `RepositoryMoves`. Missing where the platform does not do that.
   */
  readonly move?: RepositoryMoves;
}

/**
 * How a move of a repository of the server's own to GitHub goes (`MoveStatus.phase`): "none",
 * never asked for; "planned", counted, nothing chosen yet; then "pushing" the history, "uploading"
 * the large files, "catchingUp" with what came meanwhile, "switching" the project over, which ends
 * "done". "waiting" tries again by itself (`MoveStatus.retryAt`), "paused" and "stopped" wait for
 * people, "cancelled" ended it before the project was switched. A newer platform may say others.
 */
export type MovePhase =
  | "none"
  | "planning"
  | "planned"
  | "pushing"
  | "uploading"
  | "catchingUp"
  | "switching"
  | "waiting"
  | "paused"
  | "stopped"
  | "cancelled"
  | "done"
  | (string & {});

/** The phases of a move that is on its way: past counting, neither done nor cancelled. */
export const MOVING_PHASES: ReadonlySet<string> = new Set([
  "pushing",
  "uploading",
  "catchingUp",
  "switching",
  "waiting",
  "paused",
  "stopped",
]);

/** A large file of a move, by its oid, with a path of the history that has it where known. */
export interface MoveFile {
  readonly oid: string;
  readonly size: number;
  readonly path?: string;
}

/**
 * What keeps a project from moving at all, as counting found it or the platform says: archiving
 * paused ("archivePaused", `paths` its reason), a merge or conflicts wait ("merging"), the history
 * has a file larger than GitHub takes ("largeFile"), files under `.github/workflows/`, which the
 * App may not write ("workflows"), or a large file the project uses now larger than GitHub's large
 * file storage takes ("lfsTooLarge"). `paths`: which, some of them.
 */
export interface MoveBlocker {
  readonly code:
    "archivePaused" | "merging" | "largeFile" | "workflows" | "lfsTooLarge" | (string & {});
  readonly paths?: readonly string[];
}

/** What moving a project takes, as last counted, see `RepositoryMoves.plan`. */
export interface MovePlan {
  /** The commit of the branch it was counted at; missing for a repository without an archive. */
  readonly head?: string;
  readonly commits: number;
  /** The objects of Git, compressed, as they go. */
  readonly gitBytes: number;
  readonly lfs: {
    /** Large files that go, and their bytes: those GitHub has already do not count. */
    readonly count: number;
    readonly bytes: number;
    /** Files pointers name that the repository here does not have, which stay missing. */
    readonly missing: number;
    /** Larger than GitHub takes: only in the history (they stay behind), or used now. */
    readonly tooLargeHistory: readonly MoveFile[];
    readonly tooLargeInUse: readonly MoveFile[];
  };
  readonly blockers: readonly MoveBlocker[];
  /** The branch moved since it was counted. */
  readonly stale: boolean;
}

/** How a move goes, see `RepositoryMoves.status`. */
export interface MoveStatus {
  readonly phase: MovePhase;
  /** Why it waits or stopped, a code, see the editor's words of it. */
  readonly reason?: string;
  /** What the platform said besides, for people who run it: GitHub's own words of a refusal. */
  readonly detail?: string;
  readonly plan?: MovePlan;
  readonly progress?: {
    /** The history is all there. */
    readonly pushed: boolean;
    readonly gitBytes: number;
    readonly lfs: {
      readonly count: number;
      readonly bytes: number;
      readonly done: number;
      readonly doneBytes: number;
      /** Not in the repository here, or not itself there: not moved. */
      readonly missing: number;
      readonly bad: number;
    };
  };
  /** About how far, from 0 to 100. */
  readonly percent?: number;
  /**
   * The repository on GitHub it goes to, once chosen: made for it (`createdHere`), or one people
   * had, which a move never takes away.
   */
  readonly target?: {
    readonly fullName: string;
    readonly url: string;
    readonly createdHere?: boolean;
  };
  /** For "waiting": when it tries again, milliseconds since 1970. */
  readonly retryAt?: number;
  /** For a stop over large files the project uses ("tooLarge"): which, as far as the server says. */
  readonly files?: readonly MoveFile[];
  /** For "done": the repository here as it was, which stays until people take it away. */
  readonly copy?: { readonly bytes: number };
}

/** A repository on GitHub a project moves to: a new private one, or one of theirs without a commit. */
export type MoveChoice =
  | { readonly create: { readonly name: string } }
  | { readonly existing: { readonly id: number }; readonly confirmPublic?: boolean };

/**
 * Moving the repository of the server's own a project is saved to, to GitHub, as it is: every
 * archive (the same commits), and the large files. The platform does it in the background; the
 * project is edited and archived here meanwhile, and saved to GitHub once all of it is there.
 * Refusals as `RepositoryAccess` has them, and: "notLocal" (not saved to a repository here),
 * "localBroken", "blocked" (`RepositoryRefused.blockers`), "notAcknowledged" (large files whose cost
 * people did not say they know), "notEmpty" (one of theirs that has commits), "moving" (on its way
 * already), "notMoving", "switched" (cancelled too late: it is on GitHub).
 */
export interface RepositoryMoves {
  status(project: string): Promise<MoveStatus>;
  /** Counts what moving takes, as it is now (a few seconds, more for a long history). */
  plan(project: string): Promise<MoveStatus>;
  start(
    project: string,
    choice: MoveChoice,
    options?: { readonly acknowledged?: boolean },
  ): Promise<MoveStatus>;
  pause(project: string): Promise<MoveStatus>;
  resume(project: string): Promise<MoveStatus>;
  /** Only until the project is switched over: it stays here, and what went to GitHub stays there. */
  cancel(project: string): Promise<MoveStatus>;
  /**
   * Once moved, the repository here as it was (`MoveStatus.copy`), as found just now: how large,
   * what keeps it from being taken away, and what of it GitHub does not have. Refused with
   * "notMoved", "removed", "linkChanged". Missing on a platform of before.
   */
  copy?(project: string): Promise<MovedCopyCheck>;
  /**
   * Takes it away, once the platform found again that GitHub has all of it: "copyKept" where it
   * does not (`RepositoryRefused.copy`), "busy" while an archive runs.
   */
  removeCopy?(
    project: string,
    confirm: string,
  ): Promise<{ readonly bytes: number; readonly removedAt: number }>;
  /** The projects of repositories here, to move many at once, see `MovesOverview`. */
  overview?(): Promise<MovesOverview>;
}

/**
 * What keeps the copy of before a move from being taken away (`MovedCopyCheck.problems`):
 * "pushedHere" (pushed into since: those commits are only there), "notOnGitHub" (GitHub's branch
 * does not have the commit the project was switched at), "objectsMissing" (large files that went
 * are not on GitHub), "inUseMissing" (large files the project uses only the copy has),
 * "unreadable" (the project could not be read to tell), "githubUnusable" (`reason`, the pause),
 * "copyUnreadable" (the copy itself does not read, `reason` what the disk said), "changedNow"
 * (pushed into as it was being taken away: back where it was). A newer platform may say others.
 */
export interface MovedCopyProblem {
  readonly code:
    | "copyUnreadable"
    | "changedNow"
    | "pushedHere"
    | "notOnGitHub"
    | "objectsMissing"
    | "inUseMissing"
    | "unreadable"
    | "githubUnusable"
    | (string & {});
  readonly files?: readonly MoveFile[];
  readonly reason?: string;
}

/**
 * A large file GitHub does not have of a copy of before a move: GitHub did not take it
 * ("tooLarge"), any other only the copy has ("notMoved"), went bad in the copy ("bad"), or the
 * copy never had it either ("missing").
 */
export interface MovedCopyFile extends MoveFile {
  readonly state: "tooLarge" | "notMoved" | "bad" | "missing" | (string & {});
}

/** The copy of before a move, see `RepositoryMoves.copy`. */
export interface MovedCopyCheck {
  /** Its folder on the server, and its whole path there. */
  readonly dir: string;
  readonly path: string;
  readonly bytes: number;
  /** When it was found so, milliseconds since 1970. */
  readonly checkedAt: number;
  /** Empty where it can go. */
  readonly problems: readonly MovedCopyProblem[];
  /** The largest first, some of them; all of them counted. */
  readonly files: readonly MovedCopyFile[];
  readonly filesCount: number;
  readonly filesBytes: number;
  /** Branches and tags besides its own that GitHub does not have, which go with it too. */
  readonly refs: readonly { readonly name: string; readonly sha: string }[];
  /** What the list of what goes with it comes to, which taking it away names. */
  readonly confirm: string;
  /** Where the project is now. */
  readonly target: { readonly fullName: string; readonly url: string };
}

/**
 * The projects saved to repositories of the server's own that the person may move, and how moves
 * go, see `RepositoryMoves.overview`: those that could go (`here`, the most recently changed first,
 * with what keeps one back that is known without counting it: archiving paused, a merge waiting),
 * those on their way or stopped (`moves`), and the copies of before a move still on the disk.
 */
export interface MovesOverview {
  readonly here: readonly {
    readonly id: string;
    readonly name: string;
    readonly archives: number;
    readonly lfs: { readonly count: number; readonly bytes: number };
    readonly blockers: readonly MoveBlocker[];
  }[];
  readonly moves: readonly {
    readonly id: string;
    readonly name: string;
    readonly phase: MovePhase;
    readonly percent?: number;
    readonly reason?: string;
    /** owner/name on GitHub. */
    readonly target?: string;
    /** Waits its turn (one moves at a time): how many go before it. */
    readonly queued?: number;
  }[];
  readonly copies: { readonly count: number; readonly bytes: number };
}

/** A repository of the server's own that no project is saved to, see `localRepositories`. */
export interface LocalRepository {
  /** Its folder on the server, which restoring names it by. */
  readonly dir: string;
  /** The project it has, as its animaquill.json says. */
  readonly name: string;
  readonly project: string;
  /** When it was last archived into, milliseconds since 1970, and how large it is. */
  readonly archivedAt?: number;
  readonly bytes?: number;
  /**
   * A copy of before its project was moved to GitHub (the project was deleted since): where it
   * went. Listed last.
   */
  readonly movedTo?: { readonly fullName: string; readonly url: string };
}

/**
 * Which way a batch of the platform's goes from where it is now, see `PlatformBatchState.next`:
 * the batch to take back for it, and whether that takes the batch back or does it again.
 */
export interface PlatformBatchNext {
  readonly batch: string;
  readonly direction: "undo" | "redo";
}

/** A batch the platform wrote into a project itself, see `RepositoryAccess.batch`. */
export interface PlatformBatchState {
  readonly id: string;
  /** "repo" (a merge of changes on GitHub), "drop", "undo", "redo", or others to come. */
  readonly kind: string;
  readonly label: string;
  readonly files: number;
  readonly at: number;
  /** The batch it is about is taken back now. */
  readonly undone: boolean;
  /** For "undo" and "redo": the batch it takes back or does again. */
  readonly undoes?: string;
  readonly next?: PlatformBatchNext;
  /**
   * Why `next` would not go now: "drop" (files people chose to take out, never brought back),
   * "changed" or "inUse" (all of it was changed since, or is in use), "count" or "age" (older than
   * the platform keeps it for), "rebuilt" (the project was made again from the repository since),
   * "format", "locked", "unusable", and others for what is done with ("undone", "notLatest").
   */
  readonly why?: string;
}

/** What came of taking a batch back, or doing it again, see `RepositoryAccess.undoBatch`. */
export interface PlatformBatchTaken {
  /** The batch that took it back, which is one of its own, and the update it is. */
  readonly batch: string;
  readonly seq: number | undefined;
  readonly direction: "undo" | "redo";
  /** Places that went back, and that stayed as they were changed since: the first of each. */
  readonly back: readonly (readonly string[])[];
  readonly kept: readonly (readonly string[])[];
  readonly backCount: number;
  readonly keptCount: number;
  readonly obstacle?: "changed" | "inUse";
  readonly next: PlatformBatchNext;
}

/** A file on GitHub that a merge did not take in, see `RepositoryStatus.blocked`. */
export interface RepositoryBlocked {
  readonly path: string;
  /** "unreadable": not text, too large, a link; "invalid": not as the format says; "locked". */
  readonly reason: string;
  /** What was wrong, in the platform's words. */
  readonly detail?: string;
}

/**
 * A place both the project and GitHub changed, see `MergeConflict` of @animaquill/core: what it is
 * about (`kind`, `label`), the two values (`ours`, what the project has; `theirs`, what went), whose
 * side went (`lost`: "batch", GitHub's; "change", the editor's), the commit of GitHub's, and what
 * people chose (`state`: "open", "ours", "theirs", or "stale" once that place changed again).
 */
export interface RepositoryConflict {
  readonly id: string;
  readonly file: string;
  readonly path: readonly string[];
  readonly label: string;
  readonly kind: string;
  readonly lines?: { readonly from: number; readonly to: number };
  readonly around?: { readonly before?: string; readonly after?: string };
  readonly ours?: unknown;
  readonly theirs?: unknown;
  /** Its values are too large for the list: `RepositoryAccess.conflict` has them. */
  readonly large?: boolean;
  readonly lost: string;
  readonly oursBy?: string;
  readonly oursAt?: number;
  readonly theirsSha?: string;
  readonly theirsUrl?: string;
  readonly theirsAt?: number;
  readonly state: string;
  readonly at: number;
  readonly resolvedAt?: number;
}

/** A project made from a repository, see `RepositoryAccess.restore`. */
export interface RepositoryRestored {
  readonly project: { readonly id: string; readonly name: string };
  readonly copy: "live" | "restoring";
}

/** What the platform says when it refuses something about repositories. */
export type RepositoryRefusal =
  | "notInstalled"
  | "nameTaken"
  | "hasProject"
  | "linkedElsewhere"
  | "notPushable"
  | "public"
  | "notFound"
  | "invalidName"
  | "alreadyLinked"
  | "notLinked"
  | "diverged"
  | "busy"
  | "invalid"
  | "unavailable"
  /** For a restore: no project at the top of the repository. */
  | "noProject"
  /** ...documents that do not read as the format says, see `RepositoryRefused.files`. */
  | "unreadable"
  /** ...larger than a project of the platform may be. */
  | "tooLarge"
  /** ...of a newer format than the platform knows. */
  | "tooNew"
  /** ...the person keeps as many projects, or bytes, as they may. */
  | "quota"
  /** The platform does not have the update a choice for conflicts goes with yet. */
  | "behind"
  /** The file does not wait any more, see `RepositoryAccess.useEditor`. */
  | "notBlocked"
  /** Starting archiving over: the repository of the server's own is not gone or broken. */
  | "notBroken"
  /** The history on GitHub is not rewritten (any more), see `RepositoryAccess.mergeNow`. */
  | "notRewritten"
  | "noCommonBase"
  | "notUndoable"
  /** Moving to GitHub, see `RepositoryMoves`. */
  | "notLocal"
  | "localBroken"
  | "blocked"
  | "notAcknowledged"
  | "notEmpty"
  | "moving"
  | "notMoving"
  | "switched"
  /** The copy of before a move, see `RepositoryMoves.copy`: no move done, or taken away already. */
  | "notMoved"
  | "removed"
  /** ...saved to another repository since the move. */
  | "linkChanged"
  /** ...something of it is not on GitHub: `RepositoryRefused.copy` says what. */
  | "copyKept"
  /** ...what goes with it is not what people saw: `RepositoryRefused.copy` says what it is now. */
  | "copyChanged";

/**
 * The platform did not do what was asked: always one of the codes of `RepositoryRefusal`, also where
 * no answer came ("unavailable") or the answer was not one of them.
 */
export class RepositoryRefused extends Error {
  override readonly name = "RepositoryRefused";
  readonly code: RepositoryRefusal;
  /** For "hasProject": what of a project is there; for "unreadable", what does not read. */
  readonly files: readonly string[] | undefined;
  /** For "linkedElsewhere": the project the repository is of, where it is the person's own. */
  readonly project: { readonly id: string; readonly name: string } | undefined;
  /** For "diverged": what changed, see `RepositoryStatus.diverged`. */
  readonly diverged: RepositoryStatus["diverged"];
  /** For "busy": seconds to wait. */
  readonly retryAfter: number | undefined;
  /** For "notUndoable": why, see `PlatformBatchState.why`. */
  readonly why: string | undefined;
  /** For "quota": what is full, the number of projects ("count") or the bytes ("storage"). */
  readonly detail: "count" | "storage" | undefined;
  /** For "blocked" (a move): what keeps the project from moving. */
  readonly blockers: readonly MoveBlocker[] | undefined;
  /** For "copyKept": what keeps the copy of before a move, and what only it has. */
  readonly copy:
    | Pick<MovedCopyCheck, "problems" | "files" | "filesCount" | "filesBytes" | "refs" | "confirm">
    | undefined;
  constructor(
    code: RepositoryRefusal,
    more: {
      readonly files?: readonly string[];
      readonly project?: { readonly id: string; readonly name: string };
      readonly diverged?: RepositoryStatus["diverged"];
      readonly retryAfter?: number;
      readonly why?: string;
      readonly detail?: "count" | "storage";
      readonly blockers?: readonly MoveBlocker[];
      readonly copy?: Pick<
        MovedCopyCheck,
        "problems" | "files" | "filesCount" | "filesBytes" | "refs" | "confirm"
      >;
    } = {},
  ) {
    super(`The platform refused: ${code}`);
    this.code = code;
    this.files = more.files;
    this.project = more.project;
    this.diverged = more.diverged;
    this.retryAfter = more.retryAfter;
    this.why = more.why;
    this.detail = more.detail;
    this.blockers = more.blockers;
    this.copy = more.copy;
  }
}

/** How sending a file into the large file storage of a repository goes, see `LfsAccess`. */
export type LfsUploadState =
  /** The storage has the file already: nothing to send. */
  | "present"
  /**
   * The platform takes pieces of the file, the next one at `received`. Once `received` is `size`,
   * all of it is there and the platform reads it through for its hash, which no piece waits for:
   * `state` says how that went.
   */
  | "receiving"
  /** The platform has all of it, checked against its hash, and passes it on soon. */
  | "received"
  /** The platform passes it on now. */
  | "pushing"
  /** The storage has the file. */
  | "done"
  /** It did not get there, see `LfsUpload.error`. Sending it again starts anew. */
  | "failed"
  /**
   * Nothing came for a day, not all of it came within three days of its start, or the platform
   * could not pass it on for a day. Sending it again starts anew.
   */
  | "expired";

/** Why a file did not get into the storage. */
export type LfsFailure =
  /**
   * What came is not the file of its hash, as when it changed while it was sent; or the storage has
   * a file of this hash that is not as large as the file was said to be, which `begin` finds out at
   * once. Either way, the file is to be looked at again: its hash and its size.
   */
  | "changed"
  /** The large file storage of the account has no room left. */
  | "githubQuota"
  /** The file is larger than the storage takes. */
  | "tooLarge"
  /** The repository is not there to the platform any more, or the platform may not touch it. */
  | "gone"
  /** Given up, see `LfsAccess.cancel`. */
  | "cancelled"
  /** What the platform had of it is gone. */
  | "lost"
  /** The storage said no to it, for a reason that `detail` says. */
  | "refused"
  | (string & {});

/** A file on its way into the large file storage of a repository, as the platform has it. */
export interface LfsUpload {
  /** What the platform knows it by. Undefined for "present": there is nothing to send. */
  readonly id?: string;
  readonly state: LfsUploadState;
  /**
   * The repository the file goes into, by its id on GitHub: what the place of the asset is bound to
   * once it is there, see `Here`.
   */
  readonly repo: string;
  /** The SHA-256 of the file in lower-case hexadecimal, as Git LFS names it, and its size. */
  readonly oid: string;
  readonly size: number;
  /** Bytes the platform has, from the start of the file: where the next piece goes. */
  readonly received: number;
  /** The most bytes one piece may have. */
  readonly chunk: number;
  /** The fewest bytes one piece may have, but for the last one of the file, which is what is left. */
  readonly minChunk: number;
  /** For "failed", and "expired" after trying: why. */
  readonly error?: LfsFailure;
  /** A few words of the storage about it, for people, where it said any. */
  readonly detail?: string;
}

/**
 * Sending files into the large file storage of the repository a project of the platform is saved
 * to, through the platform (on AnimaQuill Cloud, Git LFS of GitHub). A file goes in pieces, one
 * after the other, and goes on from where it got after the network, the page or the computer went
 * away: the platform says how far it got. Once it has all of the file it checks it against its
 * hash, and passes it on by itself; the file is in the storage once the upload is "done" (or the
 * storage had it already, "present"). Projects are named by their id on the platform,
 * `CloudLink.project`. What the platform refuses rejects with `LfsRefused`; nobody signed in with
 * `CloudSignedOut`.
 *
 * How large a piece is, is for whoever sends to choose, between `minChunk` and `chunk` of the
 * upload, by how fast the line is: a piece counts only once all of it arrived, and the platform
 * gives one about a minute at most, and turns away one that does not keep coming fast enough
 * ("slow"). So pieces that take a few seconds each: the largest on a fast line, smaller ones on a
 * slow one, and smaller still after "slow", or after a piece that got no answer. After the last
 * piece the upload stays "receiving", with all of it received, while the platform reads it
 * through: `state` is asked until it says something else.
 */
export interface LfsAccess {
  /**
   * Starts sending a file: its oid (see `lfsOidOf` of the format) and size. Resolves to "present"
   * where the storage has it; to the upload that is on its way already where there is one, from any
   * computer, which goes on from where it got; to a new one; or to one that failed before it began
   * ("changed"), where the storage has a file of this hash in another size.
   */
  begin(project: string, file: { readonly oid: string; readonly size: number }): Promise<LfsUpload>;
  /**
   * Sends a piece of the file, at most `chunk` bytes from `offset`, which is where the upload got
   * (`received`): a piece the platform has already is fine too. Resolves to the upload as it is
   * after it, also where it failed. Rejects with "offset", and what the platform has (`received`),
   * where the piece goes somewhere else.
   */
  send(
    upload: string,
    offset: number,
    piece: Blob,
    options?: { readonly signal?: AbortSignal },
  ): Promise<LfsUpload>;
  /** The upload as it is now. */
  state(upload: string): Promise<LfsUpload>;
  /** Gives the upload up: what the platform has of the file goes. */
  cancel(upload: string): Promise<void>;
  /**
   * Says of each object whether it can be downloaded from the repository of a project, in their
   * order, 100 at most at a time (`LFS_LOOKUP_MOST`). Where there is no such thing, nothing can be
   * downloaded through this platform.
   */
  lookup?(
    project: string,
    objects: readonly { readonly oid: string; readonly size: number }[],
    options?: { readonly signal?: AbortSignal },
  ): Promise<readonly LfsObjectState[]>;
  /**
   * A piece of an object of the repository of a project, from `start` to `end` (the last byte it
   * has): what the platform gives, which can end before `end` when it gives less at a time.
   * `onBytes` hears how many came so far. Rejects with `LfsRefused`: "missing", "changed", and as
   * for the rest.
   */
  piece?(
    project: string,
    object: { readonly oid: string; readonly size: number },
    start: number,
    end: number,
    options?: { readonly signal?: AbortSignal; readonly onBytes?: (bytes: number) => void },
  ): Promise<DownloadedPiece>;
}

/** Objects one `LfsAccess.lookup` asks about at most. */
export const LFS_LOOKUP_MOST = 100;

/**
 * What the platform says of an object it was asked about, see `LfsAccess.lookup`: there ("ready"),
 * on its way into the storage from another computer ("uploading"), not there ("missing"), there in
 * another size ("changed"), or not known now ("unavailable").
 */
export type LfsObjectState =
  | { readonly state: "ready" | "missing" | "changed" | "unavailable" }
  | { readonly state: "uploading"; readonly received: number; readonly size: number };

/** A repository and what the platform put into its large file storage, see `LfsAccount`. */
export interface LfsRepositoryUse {
  /** Its number on GitHub, and its names as last seen; of one of the server's own, its folder's. */
  readonly repo: number;
  readonly fullName: string;
  /** Where people see it: empty for one of the server's own. */
  readonly url: string;
  /** "local": a repository of the server's own, its objects on the server's disk. Missing: GitHub. */
  readonly place?: "local";
  /** The project of the platform that is saved to it. */
  readonly project: { readonly id: string; readonly name: string };
  readonly files: number;
  readonly bytes: number;
}

/**
 * What a person has in the large file storage (Git LFS) of the repositories of their projects, as
 * far as the platform knows (the account keeps the room and the traffic, which only GitHub says),
 * and whether they said they know what it means, for all their computers. Where the new assets of
 * a project go is the project's own, see `defaultStorage` of the format.
 */
export interface LfsAccount {
  /** Whose it is, see `AccountSnapshot.id`. */
  readonly account: string;
  /**
   * When they said they know what putting files there means (it cannot be taken out file by file,
   * and it is their account's room), the first time; missing while they never did.
   */
  readonly acknowledgedAt?: number;
  /** By repository, the largest first. */
  readonly repositories: readonly LfsRepositoryUse[];
  /**
   * The large file storage of the server's own repositories, where it keeps projects there (an
   * open-source server without GitHub): all of it together, the largest file it takes, and how
   * much more it takes now, by the limit it is set up for or the room of its disk.
   */
  readonly local?: LocalLfsUse;
}

/** See `LfsAccount.local`. Bytes. */
export interface LocalLfsUse {
  readonly usedBytes: number;
  readonly fileBytes: number;
  readonly maxBytes?: number;
  readonly leftBytes?: number;
  readonly leftBy?: "max" | "disk";
}

/**
 * See `LfsAccount`. Rejects with a `CloudSignedOut` when nobody is signed in, a `CloudOtherAccount`
 * where the session is of another account than `account`, and otherwise where the platform cannot
 * say.
 */
export interface LfsAccountAccess {
  read(): Promise<LfsAccount>;
  change(account: string, changes: { readonly acknowledged?: true }): Promise<LfsAccount>;
}

/** What the platform says when it refuses something about sending files to the storage. */
export type LfsRefusal =
  /** The file is larger than the platform or the storage takes, or a piece larger than `chunk`. */
  | "tooLarge"
  /** Not now: try again after `retryAfter`. */
  | "busy"
  /** The project is not saved to a repository. */
  | "notLinked"
  /** The repository is not there to the platform any more, or the platform may not touch it. */
  | "gone"
  /** The large file storage of the account has no room left. */
  | "githubQuota"
  /**
   * The person never said they know what putting files there means (it cannot be taken out file by
   * file, and it is their account's room): the platform takes no file before.
   */
  | "notAcknowledged"
  /** A piece that does not go where the upload got: see `received`. */
  | "offset"
  /** A piece that came too slowly, or took longer than the platform waits: send smaller ones. */
  | "slow"
  /**
   * Not for this page or this person, as the platform or what is in front of it says (403): asking
   * again changes nothing.
   */
  | "forbidden"
  /**
   * An answer that says it went well, but is no upload: a platform of another version, or something
   * in between that answers in its place. Asking again changes nothing either.
   */
  | "malformed"
  | "notFound"
  | "invalid"
  /** A download: the storage does not have the object. */
  | "missing"
  /** A download: the storage has the object in another size than asked for. */
  | "changed"
  /** No answer, or one that says nothing of the above: the platform is not there now. Later. */
  | "unavailable";

/**
 * The platform did not do what was asked: always one of the codes of `LfsRefusal`, also where no
 * answer came ("unavailable") or the answer was not one of them. Only "busy", "slow", "offset" and
 * "unavailable" are worth another try as it is; the others stay as they are until something else
 * changes.
 */
export class LfsRefused extends Error {
  override readonly name = "LfsRefused";
  readonly code: LfsRefusal;
  /** For "offset": the bytes the platform has, where the next piece goes. */
  readonly received: number | undefined;
  /** For "busy": seconds to wait. */
  readonly retryAfter: number | undefined;
  /** A few words of the storage, for people, where it said any. */
  readonly detail: string | undefined;
  constructor(
    code: LfsRefusal,
    more: {
      readonly received?: number;
      readonly retryAfter?: number;
      readonly detail?: string;
    } = {},
  ) {
    super(`The platform refused: ${code}`);
    this.code = code;
    this.received = more.received;
    this.retryAfter = more.retryAfter;
    this.detail = more.detail;
  }
}

export type { CloudClose, CloudConnection } from "./sync-protocol.ts";

/** What windows of this browser say to each other, as structured clones. */
export interface CloudLine {
  post(message: unknown): void;
  listen(listener: (message: unknown) => void): () => void;
  close(): void;
}

/** The repository of a project of the platform, as a link remembers it, see `CloudLink.repository`. */
export interface CloudLinkRepository {
  /** Its number on the Git platform, which stays as it is renamed. */
  readonly id: number;
  readonly fullName: string;
  /** "local": a repository of the server's own. Missing: on GitHub. */
  readonly place?: "local";
  /** One of the server's own it was moved from, see `RepositoryStatus.repository.movedFrom`. */
  readonly movedFrom?: string;
}

/** How a link moves forward, and what it remembers from now on, see `CloudLinks.update`. */
export interface CloudLinkChange {
  readonly seq?: number;
  readonly digest?: string;
  readonly pushed?: number;
  readonly syncedAt?: number;
  /** The project is on the platform now: it is not `creating` any more. */
  readonly made?: true;
  /** See `CloudLink.generation`: only for a link that does not say which one yet. */
  readonly generation?: number;
  readonly pending?: number;
  /** See `CloudLink.resync`: never back, and null once the platform took it. */
  readonly resync?: number | null;
  readonly name?: string;
  /** Null: the platform said the project has none. */
  readonly repository?: CloudLinkRepository | null;
  readonly owner?: string;
  /**
   * Begins to put the log on another working copy of the platform, see `CloudLink.renewing`: only
   * on a link of the working copy `renewing.from`, with nothing else on its way. Null: it did not
   * get there, and the link stays on its own copy.
   */
  readonly renewing?: CloudRenewal | null;
  /**
   * The log is on the working copy that `renewing` said now: the link goes on from there, with
   * `pushed` the mark of the log up to which the platform has it, and keeps where the log of the
   * copy before is until what came of it is on the platform, see `CloudLink.kept`. Only on a link
   * that has `renewing`; it can go back, which nothing else can.
   */
  readonly renewed?: { readonly pushed: number; readonly until: number; readonly at?: number };
  /** Null: the log of the copy before is taken away, see `CloudLink.kept`. */
  readonly kept?: null;
}

/**
 * Putting the log of a project of this browser on another working copy of the platform, once that
 * made the project again from its repository: what a window that comes back puts its changes onto,
 * see `CloudLink.renewing`. `id` tells one try from another.
 */
export interface CloudRenewal {
  readonly id: string;
  /** The working copy the log is of, which it goes from. */
  readonly from: number;
  /** ...and the one it goes to, at its update `seq`, whose digest is `digest`. */
  readonly generation: number;
  readonly seq: number;
  readonly digest: string;
  /** What the log as it was is kept as, see `ProjectLibrary.renew`. */
  readonly backup: string;
}

/** That a project of this browser is connected to a project of the platform. */
export interface CloudLink {
  /** What this browser keeps the project by: its id, or the number of its folder, see `FolderRecord.id`. */
  readonly key: string;
  /** The platform, see `CloudAccess.platform`. */
  readonly platform: string;
  /** The id of the project on the platform. */
  readonly project: string;
  /** Every update of the platform up to this number is in the log of the project here. */
  readonly seq: number;
  /**
   * What the platform said stands for its updates up to `seq`, see "welcome" of the protocol: where
   * the platform has another one for that number, it came back from a backup.
   */
  readonly digest?: string;
  /** Every change in the log up to this mark is on the platform, see `LogEntry.mark`. */
  readonly pushed: number;
  /** Milliseconds since 1970. */
  readonly linkedAt: number;
  /** When the project was last in step with the platform, in milliseconds since 1970. */
  readonly syncedAt?: number;
  /**
   * The project is not on the platform yet, as far as this browser knows: the first connection makes
   * it there, with what the project is then, see `SyncClientMessage` "hello".
   */
  readonly creating?: true;
  /**
   * Which working copy of the platform the log here is of, see "hello" of the protocol: the
   * platform can make a project again from its repository, and that is another document, which
   * this log cannot go on with. A link from before these were told apart does not say: the first.
   */
  readonly generation?: number;
  /**
   * People said to go on from the project as it is here, where the platform did not take a change
   * of it: the log up to this mark goes there in one piece, in place of the changes that made it,
   * see `CloudSession.resyncFromHere` in the editor. It is there until the platform took that:
   * `pushed` only moves over those changes then. While it is there, nothing says that the
   * platform has what the log has after `pushed`.
   */
  readonly resync?: number;
  /**
   * What follows is only remembered for showing the project in a list while the platform cannot be
   * asked, or nobody is signed in: none of it decides anything, and a link from before does not
   * have it. What the project was called when it was last seen.
   */
  readonly name?: string;
  /**
   * The repository it is saved to, as the platform last said: null where it said there is none,
   * and missing where it never said.
   */
  readonly repository?: CloudLinkRepository | null;
  /** Whose project it is on the platform, see `AccountSnapshot.id`. */
  readonly owner?: string;
  /**
   * How many changes of this browser the platform did not have, when the window that syncs last
   * counted: a hint, for marking the project in a list. Whoever takes the project out of this
   * browser has to read its log, see `CloudProjects.removeFromBrowser` in the editor.
   */
  readonly pending?: number;
  /**
   * The log is being put on another working copy of the platform, see `CloudRenewal`: it may be,
   * or may not be yet, where a page went away meanwhile. The library says which: it keeps the log as
   * it was by `backup` once it is. Nothing syncs a link with this until that is settled.
   */
  readonly renewing?: CloudRenewal;
  /**
   * The log of the working copy before, as it was when the log went on this one (at `at`,
   * milliseconds since 1970): kept in the library by `backup` until the platform has the log up to
   * `until` (`pushed`), which has what came of it, and for a while after that, see `dropKept` in
   * the editor.
   */
  readonly kept?: {
    readonly backup: string;
    readonly generation: number;
    readonly until: number;
    readonly at?: number;
  };
}

export interface CloudLinks {
  get(key: string): Promise<CloudLink | undefined>;
  /** Every link this browser keeps, in no order: for a list of projects, see `CloudLink.name`. */
  list(): Promise<readonly CloudLink[]>;
  /** Keeps a link, in place of the one with the same key. */
  put(link: CloudLink): Promise<void>;
  /**
   * Moves a link to `project` forward, never back, as two windows can both have been the one that
   * syncs: `seq` with its `digest`, `pushed`, `syncedAt`, `resync` until it is taken away with
   * null, and `made` once the project is on the platform, see `creating`. `generation` only where
   * the link does not say one. What a link remembers for lists (`pending`, `name`, `repository`,
   * `owner`) is replaced by what is given.
   * Resolves to false, and changes nothing, when there is no such link: one that another window
   * took away, or made for another project, stays as it is.
   */
  update(key: string, project: string, change: CloudLinkChange): Promise<boolean>;
  /**
   * Puts a link to `project` back to where the platform is after it came back from a backup: `seq`
   * and `digest` as they are now, and `pushed` back to the start, so that everything goes again.
   * Resolves to false when there is no such link.
   */
  reset(
    key: string,
    project: string,
    to: { readonly seq: number; readonly digest: string; readonly pushed: number },
  ): Promise<boolean>;
  remove(key: string): Promise<void>;
  /**
   * The links to a project of a platform. A browser keeps one copy of a project at most, so one link
   * counts; others are of copies that went, until they are tidied away.
   */
  withProject(platform: string, project: string): Promise<readonly CloudLink[]>;
  /** What this browser is called on the platform: a number of its own, the same every time. */
  device(): Promise<string>;
}
/** How the last sign-in ended, when this page is where it came back to. */
export type SignInOutcome =
  | "signedIn"
  /** People said no where they were asked. */
  | "cancelled"
  | "failed"
  /** It took too long, or was done already. */
  | "expired"
  /** Too many tries for now. */
  | "busy"
  /** Signing in cannot work here right now. */
  | "unavailable"
  /** The account cannot sign in: whoever runs the platform disabled it. */
  | "disabled";

export type AccountSnapshot =
  /** Not known yet, or the host could not find out. */
  | { readonly status: "unknown" }
  | {
      readonly status: "signedOut";
      /**
       * Someone came back from GitHub whom the host does not let in (yet), as a server of one team
       * that they are not on the list of: who they are there, and who lets people in (`ask`, where
       * the host says). They get in by trying again (`AccountAccess.tryAgain`) once they are on it.
       */
      readonly waiting?: AccountWaiting;
      /**
       * The session of this browser ended as its person was taken off the list of who may (a
       * server of one team): who lets people in (`ask`, the login on GitHub, where the host
       * says). Until they sign in again.
       */
      readonly offList?: { readonly ask?: string };
    }
  | {
      readonly status: "signedIn";
      /**
       * What the host knows the person by, which stays as they rename the account: projects of a
       * platform say whose they are by it, see `CloudLink.owner`. Missing where the host does not
       * say.
       */
      readonly id?: string;
      /** What people know the account by, such as the login on GitHub. */
      readonly name: string;
      /** An https address of the account's picture. */
      readonly picture?: string;
      /** Whether the GitHub App is installed on the account, which saving projects to GitHub needs. */
      readonly appInstalled: boolean;
      /**
       * Where the projects of this platform are saved: to GitHub (people choose a repository), to
       * repositories of the server's own (each project has one from the start), or nowhere.
       * Missing: GitHub, as from a platform that does not say.
       */
      readonly repositories?: "github" | "local" | "none";
      /**
       * The server keeps repositories of its own besides, where `repositories` is "github": the
       * projects saved there before stay there, and are restored from there. Missing: it does not.
       */
      readonly localRepositories?: true;
      /**
       * Next to `localRepositories`: the server has GitHub as well, also where `repositories` says
       * "local" (someone without an account of GitHub, whose new projects go here). Missing: it
       * has no GitHub, or keeps no repositories of its own.
       */
      readonly githubConfigured?: true;
    };

/** How trying again to be let in went, see `AccountAccess.tryAgain`. */
export type TryAgainOutcome = "signedIn" | "notYet" | "expired" | "failed" | TryLater;

/** Asked too often: again once `retryAfterMs` is over, where the host says how long. */
export interface TryLater {
  readonly kind: "busy";
  readonly retryAfterMs?: number;
}

/** Who waits to be let in, see `AccountSnapshot`. */
export interface AccountWaiting {
  /** Their name on GitHub, as they would give it to be let in. */
  readonly name: string;
  /** An https address of the account's picture. */
  readonly picture?: string;
  /** The name on GitHub of whoever lets people in, where the host says. */
  readonly ask?: string;
}

/**
 * Signing in and out, where the host has accounts. The host knows how; the editor only shows where
 * things are and asks for them. Signing in and installing the App leave the page and come back to
 * it, to the same project: the editor keeps everything first, see `Workbench.leavePage`.
 */
export interface AccountAccess {
  subscribe(listener: () => void): () => void;
  getSnapshot(): AccountSnapshot;
  /**
   * Asks again, such as when people come back to the window: not where it asked a moment ago,
   * unless `now`, as where the host just turned down the session. Never rejects.
   */
  refresh(now?: boolean): Promise<void>;
  /** How the sign-in that brought this page here ended, once, and then undefined. */
  takeOutcome(): SignInOutcome | undefined;
  /**
   * Where signing in starts, where not from this page: "terminal" for the backend of `npx
   * animaquill`, which signs in only the address that its terminal opens (`npx animaquill open`
   * gives a new one). The entry page then says so, in place of a way to sign in.
   */
  readonly signInFrom?: "terminal";
  /**
   * Leaves the page to sign in, and comes back to this page as it is now, or to `returnTo`: a path
   * of this site, such as the online start page from the offline mode. `chooseAccount`: GitHub
   * asks which of its accounts, for signing in as another one than it would take by itself.
   */
  signIn(returnTo?: string, options?: { readonly chooseAccount?: boolean }): void;
  /** Leaves the page to install the GitHub App on the account, and comes back. */
  installApp(): void;
  /**
   * Whoever waits to be let in (`AccountSnapshot.waiting`) tries again: "signedIn", and the page
   * goes where they set out for; "notYet" where they still may not; "expired" where what GitHub
   * gave is too old, or was tried too often, and they sign in again; "busy" where the host asks to
   * wait a while first, as it was asked too often (`TryLater`); "failed" where something went
   * wrong there. Rejects where the host could not be reached. Missing where nobody waits on this
   * host's pages.
   */
  tryAgain?(): Promise<TryAgainOutcome>;
  /** Whoever waits gives up, and the page is as for anybody who is not signed in. */
  stopWaiting?(): Promise<void>;
  /** Rejects when the host could not be reached: people are then still signed in. */
  signOut(): Promise<void>;
  /**
   * The cloud space of whoever is signed in: what they may keep there and what they keep. Rejects
   * where the host could not say, with a `CloudSignedOut` when nobody is signed in. Missing where
   * the host has no cloud space.
   */
  space?(): Promise<AccountSpace>;
}

/** The cloud space of an account, see `AccountAccess.space`. Sizes are in bytes. */
export interface AccountSpace {
  /** Whether it takes files now: "readonly" keeps what is there and takes no more, "off" has none. */
  readonly mode: "on" | "readonly" | "off";
  /** What the account may keep; 0 where it was given no room, null where there is no limit. */
  readonly limit: number | null;
  /** What it keeps, with what is on its way. */
  readonly used: number;
  /** What the account keeps on the platform itself, see `PlatformSpace`; missing where not said. */
  readonly platform?: PlatformSpace;
}

/**
 * What a person keeps on the platform itself (docs/design/online-offline.md of AnimaQuill Cloud,
 * 3.6): the working copies of their projects and their covers, against what they may keep
 * (`limit`, bytes) and how many projects (`count`), null where there is no limit; and each of their
 * own projects, the largest first. Only a new project, an import and a restore are kept from going
 * beyond: editing never is.
 */
export interface PlatformSpace {
  readonly limit: number | null;
  readonly used: number;
  readonly count: { readonly limit: number | null; readonly used: number };
  readonly projects: readonly PlatformProjectUse[];
}

/** A project of the person's on the platform, as `PlatformSpace` lists it. */
export interface PlatformProjectUse {
  readonly id: string;
  readonly name: string;
  /** Its working copy and its cover; 0 and the cover for one let go of. */
  readonly bytes: number;
  /** Whether the platform has its working copy, as `CloudProjectSummary.copy` says it. */
  readonly state: "live" | "released" | "restoring" | (string & {});
  /** "local": saved to a repository of the server's own, which it comes back from. Missing: GitHub. */
  readonly place?: "local";
  /**
   * For a "live" one: whether its copy can be let go of now (`CloudAccess.release`), as far as the
   * platform could tell, or why not.
   */
  readonly releasable?: true;
  readonly why?: ReleaseBlock;
}

/**
 * Which windows of this browser have which projects open.
 */
export interface ProjectPresence {
  /** This window has a project open, by what the browser keeps it by, until this returns. */
  enter(project: string): () => void;
  /**
   * How many other windows have the project open now, as far as the browser can tell. Rejects
   * where it cannot tell at all, which is not the same as none: one may have it open then.
   */
  others(project: string): Promise<number>;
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
  /**
   * It waits in this browser for the backend of the account: only how the list stands as it is
   * read, never kept.
   */
  readonly unsent?: true;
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
  /**
   * For a conversation of a project of the platform kept in this browser: the revision the account
   * has of it, as last written or read here, see `ChatSyncAccess`. Missing where the account never
   * had it from here.
   */
  readonly synced?: number;
  /**
   * The `updatedAt` of the version the account has (`synced`): one changed here since, later than
   * it, has what the account does not, and is not let go of.
   */
  readonly syncedAt?: number;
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
  /**
   * In a conversation of a project of the platform: the picture stayed on the device that has it,
   * and why (`ChatImageHeld`). Missing where it went, or where it is of this device only anyway.
   */
  readonly held?: ChatImageHeld;
}

/**
 * Why a picture of a conversation of the platform stayed on its device: `full`, the person's room
 * for pictures has none for it; `many`, the conversation has as many there as it may; `unavailable`,
 * the platform kept no pictures when it went.
 */
export type ChatImageHeld = "full" | "many" | "unavailable";

/**
 * The pictures of conversations on this device, each once however many conversations and drafts
 * have it: what goes with a message, such as a frame of the project. A picture of the platform comes
 * here as well, once it was read (a step of its own).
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

/** Receives what people chose to send: how the editor runs, or what went wrong in it. */
export interface DiagnosticsSink {
  /** Resolves to something people can quote. Rejects when it did not arrive. */
  send(report: unknown): Promise<string>;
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

/**
 * The folder each project of the online mode was last saved to, as a copy, by the project's id on
 * the backend: kept in this browser, in the scope of the account.
 */
export interface SavedFolders {
  get(project: string): Promise<LocalFolder | undefined>;
  put(project: string, folder: LocalFolder): Promise<void>;
  forget(project: string): Promise<void>;
  /**
   * Where people last put a new project of the offline mode, in a folder of its own inside: the
   * place the next one starts out in. Undefined where people never chose one.
   */
  lastPlace?(): Promise<LocalFolder | undefined>;
  keepPlace?(folder: LocalFolder): Promise<void>;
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
   * the file right after. Resolves once the copy is kept. Rejects when there is no room. A made
   * file counts as used now.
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
  /**
   * Starts the log of a project anew with `entries`, in one step, keeping what it had as `backup`,
   * which only `restoreBackup` and `dropBackup` reach: for a project whose platform made it again as
   * another document, see `CloudLink.renewing`. The project is another one from then on, as one that
   * came in with the same id: what windows have of it before cannot write to it any more, nor hear
   * from it. Rejects, and changes nothing, where there is no such project, or a backup of that name.
   * With `expectedLast`, the mark of the last entry the log is to have (0: none), in the same step:
   * where something else got into it since it was read, it resolves to false and changes nothing,
   * as what that is would go into the backup and not into the new log. Missing where a host cannot.
   */
  renew?(
    id: string,
    entries: readonly { readonly update: Uint8Array; readonly source?: ChangeSource }[],
    backup: string,
    options?: { readonly expectedLast?: number },
  ): Promise<boolean>;
  /** The names of what `renew` kept of a project, which are there still. */
  backups?(id: string): Promise<readonly string[]>;
  /** What a log that `renew` kept has, in its order. Rejects where there is no such backup. */
  backupUpdates?(id: string, backup: string): Promise<readonly Uint8Array[]>;
  /**
   * Puts the log back as `renew` kept it, in place of what it has now, in one step: a project that
   * did not get to go on from there. Rejects where there is no such backup.
   */
  restoreBackup?(id: string, backup: string): Promise<void>;
  /** Takes away what `renew` kept, once it is of no use any more. */
  dropBackup?(id: string, backup: string): Promise<void>;
}

/** A file that a host keeps, as far as the room it takes goes. */
export interface KeptFile {
  readonly name: string;
  /** Bytes. */
  readonly size: number;
}

/**
 * Who made a change in the log of a project, for whoever sends it on, such as to a platform. The
 * host keeps it as it is.
 */
export interface ChangeSource {
  /**
   * "user", "folder", "ai" and "other" as the editor tells them apart; "cloud" for what came from
   * the platform, and "merged" for what the log put together when it got shorter, see `compact`.
   */
  readonly kind: string;
  /** Which window made it. */
  readonly window?: string;
  /** When, in milliseconds since 1970. */
  readonly at?: number;
  /**
   * For "cloud": its number on the platform. For a change of a window: the last update of the
   * platform that the window had when it made it.
   */
  readonly seq?: number;
}

/** An update in the log of a project, where it is in there, and who made it. */
export interface LogEntry {
  readonly update: Uint8Array;
  /** Undefined for what was written without saying, as by an older editor. */
  readonly source: ChangeSource | undefined;
  /** Where it is: what comes later has a larger mark. */
  readonly mark: number;
}

/**
 * One open project, as a list of binary updates that only the editor understands. Every change is
 * appended right away, so that a crash loses nothing. The order of updates does not matter.
 */
export interface ProjectLog {
  load(): Promise<readonly Uint8Array[]>;
  /**
   * What is in the log after a mark, oldest first, with who made it. Hosts that keep no marks do not
   * have this: then nothing can tell what of a log is on a platform, and syncing compares instead.
   */
  entries?(after?: number): Promise<readonly LogEntry[]>;
  /**
   * Rejects when the project is gone, for example because another window removed it. That stays so
   * when another project comes in with the same id: it is not the one this log belongs to.
   */
  append(update: Uint8Array, name: string, source?: ChangeSource): Promise<void>;
  /**
   * Notes what the project says about itself, for the start page: see `ProjectSummary.description`.
   * The editor does as it opens the project and as the description changes. Hosts that list no
   * projects need not have it.
   */
  describe?(description: string | undefined): Promise<void>;
  /**
   * Replaces all updates with what `merge` makes of them, in one step. Updates that another window
   * writes at the same moment are part of it or stay, so nothing gets lost. `merge` has to be
   * synchronous, because the step cannot wait. With `through`, only the updates up to that mark go
   * into it, see `LogEntry.mark`, and the rest stay as they are: what is not on a platform yet. What
   * it makes is a "merged" change, see `ChangeSource`.
   */
  compact(
    merge: (updates: readonly Uint8Array[]) => Uint8Array,
    options?: { readonly through?: number },
  ): Promise<void>;
  /** Updates from other windows on the same project. Returns how to stop listening. */
  listen(listener: (update: Uint8Array) => void): () => void;
  /**
   * Whether this is still the log of the project: false once the project went, or its log started
   * anew (`ProjectLibrary.renew`), and what this one has is of before. Missing where a host never
   * starts a log anew.
   */
  isCurrent?(): Promise<boolean>;
  close(): void;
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
   * a folder people saved a copy to (`SavedFolders`), or one handed over to the offline mode.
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
