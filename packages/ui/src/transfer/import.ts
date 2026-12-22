import {
  FolderRefused,
  ProjectStore,
  isFolderProblem,
  readFolder,
  type FolderProblemCode,
  type FolderRefusal,
  type LostPart,
  type ReadOnlyFolder,
} from "@animaquill/core";
import type { FolderFile, MediaStore, ProjectLibrary, SourceFolder } from "@animaquill/host";
import { hashFile, isSameHash } from "@animaquill/media";
import { newId, type Asset, type Problem, type Project } from "@animaquill/schema";
import type { TFunction } from "i18next";
import { isPointerTo } from "../folder/assets.ts";
import type { TransferStep } from "./export.ts";

/** What a project still points at when something it needs stayed out. */
const POINTS_AT_NOTHING = new Set([
  "asset-missing",
  "library-missing",
  "scene-missing",
  "sound-missing",
  "string-missing",
  "timeline-missing",
]);

export type RefusalReason = FolderRefusal;

/** The folder cannot become a project. Nothing has been written at this point. */
export class ImportRefused extends Error {
  readonly reason: RefusalReason;
  readonly problems: readonly Problem[];

  constructor(reason: RefusalReason, problems: readonly Problem[] = []) {
    super(`Refused: ${reason}`);
    this.reason = reason;
    this.problems = problems;
  }
}

/** A document that cannot be used, so the project can only come in without it. */
export interface LostDocument {
  readonly file: string;
  /** What that costs, in words that mean something to people. */
  readonly consequence: string;
  /** What is wrong with it. */
  readonly problems: readonly Problem[];
}

/** What was found in a folder, before any of it moved. */
export interface ProjectFolder {
  readonly project: Project;
  /** The text of scene, sound and shared code files. */
  readonly sources: Readonly<Record<string, string>>;
  readonly files: ReadonlyMap<string, FolderFile>;
  /** Files the project has no place for. */
  readonly skipped: readonly string[];
  /** Without people saying so, a project does not come in with any of this missing. */
  readonly lost: readonly LostDocument[];
  readonly warnings: readonly Problem[];
}

export interface ReadOptions {
  readonly signal?: AbortSignal;
  readonly onStep?: (step: TransferStep) => void;
}

/** A folder people chose, the way folders are read. It keeps what it listed, for later. */
function readable(source: SourceFolder) {
  const files = new Map<string, FolderFile>();
  const folder: ReadOnlyFolder = {
    async *list() {
      for await (const file of source.files()) {
        files.set(file.path, file);
        yield file.path;
      }
    },
    file(path) {
      const file = files.get(path);
      return file ? file.read() : Promise.reject(new Error(`Not listed: ${path}`));
    },
  };
  return { folder, files };
}

/** What the editor says about what reading a folder found, see `FolderProblemCode`. */
const PROBLEMS = {
  "not-text": "transfer.notText",
  "timeline-not-in-folder": "transfer.noTimeline",
  "entry-missing": "transfer.entryMissing",
} as const satisfies Record<FolderProblemCode, string>;

/** A problem in words of the editor. What the format says comes with words of its own. */
const said = (problem: Problem, t: TFunction): Problem =>
  isFolderProblem(problem) ? { ...problem, message: t(PROBLEMS[problem.code]) } : problem;

/** What people lose with a document. */
function consequenceOf(file: string, part: LostPart, t: TFunction): string {
  switch (part.kind) {
    case "timeline": {
      const key = part.listed ? "transfer.lost.timeline" : "transfer.lost.otherTimeline";
      return t(key, { id: part.id });
    }
    case "override":
      return t("transfer.lost.override", { id: part.timeline, version: part.version });
    case "scene":
      return t("transfer.lost.scene", { id: part.id });
    case "sound":
      return t("transfer.lost.sound", { id: part.id });
    case "locale":
      return t("transfer.lost.locale", { id: part.id });
    case "assets":
      return t("transfer.lost.assets");
    case "notes":
      return t("transfer.lost.notes");
    case "libraries":
      return t("transfer.lost.libraries");
    case "lock":
      return t("transfer.lost.lock");
    case "other":
      return file;
  }
}

/**
 * Finds out what a folder holds and whether it can become a project, without writing anything. What
 * makes the whole folder useless is refused here. A document that is broken only costs that
 * document, as when opening a project, but unlike there people get to hear about it first: a new
 * project with a part missing looks like what they had, and they may well trust it and throw the
 * folder away. That is why `lost` is not a detail, and has to be agreed to.
 */
export async function readProjectFolder(
  source: SourceFolder,
  t: TFunction,
  { signal, onStep }: ReadOptions = {},
): Promise<ProjectFolder> {
  const { folder, files } = readable(source);
  const reading = await readFolder(folder, {
    ...(signal ? { signal } : {}),
    onFile: (file) => onStep?.({ file, done: 0, total: 0 }),
    emptyTimeline: (id) => t("transfer.emptyTimeline", { id }),
  }).catch((error: unknown) => {
    if (!(error instanceof FolderRefused)) throw error;
    throw new ImportRefused(
      error.reason,
      error.problems.map((problem) => said(problem, t)),
    );
  });
  const { root, project, sources, skipped, lost, warnings } = reading;
  return {
    project,
    sources,
    files: new Map(
      reading.files.flatMap((path) => {
        const file = files.get(`${root}${path}`);
        return file ? [[path, file] as const] : [];
      }),
    ),
    skipped,
    lost: lost.map(({ file, part, problems }) => ({
      file,
      consequence: consequenceOf(file, part, t),
      problems: problems.map((problem) => said(problem, t)),
    })),
    warnings: warnings.map((problem) => said(problem, t)),
  };
}

/** The places where a project points at what stayed out, or was never there. */
export const pointingAtNothing = (warnings: readonly Problem[]): readonly Problem[] =>
  warnings.filter(({ code }) => POINTS_AT_NOTHING.has(code));

/** What people have to know about a project that came in. */
export interface ImportReport {
  /** What this browser keeps the project by, see `BringInOptions.key`. */
  readonly id: string;
  readonly name: string;
  /** There was a project with this id, which stayed as it is, so this one has an id of its own. */
  readonly copied: boolean;
  /** Assets whose file is not in the folder. */
  readonly missing: readonly string[];
  /** Assets whose file is not the one the project knows, and stayed out. */
  readonly damaged: readonly string[];
  /** Files the project has no place for. */
  readonly skipped: readonly string[];
  /** What is missing because people agreed to go on without it. */
  readonly lost: readonly string[];
  readonly warnings: readonly Problem[];
  /** It holds scenes or sounds, whose code runs as soon as the project is open. */
  readonly runsCode: boolean;
}

export interface BringInOptions extends ReadOptions {
  /** The name for a project that has to be a copy. */
  readonly copyName: (name: string) => string;
  /**
   * What this browser keeps the project by, for a project that stays in its folder: then it keeps its
   * own id and name, as copies of a folder have the same one, see `SessionSnapshot.key`. Without
   * this the project is kept by its id, or as a copy where that is taken.
   */
  readonly key?: string;
}

/** The assets of a project whose files were taken in, see `takeAssets`. */
interface TakenAssets {
  /** The assets, which say the hash and size of the file that was read. */
  readonly assets: Readonly<Record<string, Asset>>;
  readonly missing: readonly string[];
  readonly damaged: readonly string[];
}

/**
 * Reads the files of the assets of a project found in a folder, checks them, and keeps each in
 * `media` right away: one whose content is not what the project says stays out, as damaged.
 */
async function takeAssets(
  { project, files }: ProjectFolder,
  media: MediaStore,
  { signal, onStep }: ReadOptions,
): Promise<TakenAssets> {
  const assets = { ...project.assets?.assets };
  const found = [];
  for (const [assetId, asset] of Object.entries(assets)) {
    const file = await files.get(asset.path)?.read();
    if (file) found.push({ id: assetId, asset, file });
  }
  const total = found.reduce((sum, { file }) => sum + file.size, 0);
  let done = 0;
  const stored = new Set<string>();
  const damaged = new Map<string, string>();
  for (const { id: assetId, asset, file } of found) {
    const before = done;
    const label = asset.name ?? asset.path;
    const step = (bytes: number) => onStep?.({ file: label, done: before + bytes, total });
    step(0);
    // A folder cloned without Git LFS has the pointer to the file in its place: the file is
    // missing.
    const { hash: known, size } = asset;
    if (known !== undefined && (await isPointerTo(file, { hash: known, size }))) {
      done += file.size;
      continue;
    }
    const hash = await hashFile(file, { ...(signal && { signal }), onProgress: step });
    if (asset.hash !== undefined && !isSameHash(asset.hash, hash)) {
      damaged.set(assetId, label);
    } else {
      // A project finds a file by the hash it has written down, however a tool wrote that.
      const stamp = asset.hash ?? hash;
      if (!stored.has(stamp)) await keepFile(media, stamp, file, signal);
      stored.add(stamp);
      assets[assetId] = { ...asset, hash: stamp, size: file.size };
    }
    done += file.size;
    step(0);
    signal?.throwIfAborted();
  }
  // Another asset can have brought in the same content from a place of its own.
  const missing = Object.entries(assets)
    .filter(([id, { hash }]) => !damaged.has(id) && (hash === undefined || !stored.has(hash)))
    .map(([, asset]) => asset.name ?? asset.path);
  return { assets, missing, damaged: [...damaged.values()] };
}

/** Keeps one file by its hash, and reads it back: what was kept has to be the file. */
async function keepFile(
  media: MediaStore,
  hash: string,
  file: File,
  signal: AbortSignal | undefined,
): Promise<void> {
  await media.put(hash, file);
  const kept = await media.get(hash);
  const keptHash = kept && (await hashFile(kept, signal ? { signal } : {}));
  if (keptHash === undefined || !isSameHash(keptHash, hash)) {
    throw new Error(`What this browser kept of ${file.name} is not the file`);
  }
  signal?.throwIfAborted();
}

/**
 * Makes a new project of a folder. It only ever appears as a whole: until the last step nobody sees
 * it, and however this ends, projects that were there before stay as they are.
 */
export async function bringIn(
  folder: ProjectFolder,
  projects: ProjectLibrary,
  { copyName, key, signal, onStep }: BringInOptions,
): Promise<ImportReport> {
  const { project, sources, skipped, lost, warnings } = folder;
  let { id, name } = project.manifest;
  let incoming = await projects.receive({ id: key ?? id, name, ...(key && { folder: true }) });
  const copied = incoming === undefined && key === undefined;
  if (!incoming && key === undefined) {
    id = newId("project");
    name = copyName(name);
    incoming = await projects.receive({ id, name });
  }
  if (!incoming) throw new Error(`The new id ${key ?? id} is taken`);

  try {
    // A project that stays in its folder reads its files from there: nothing comes into the browser.
    const taken =
      key === undefined
        ? await takeAssets(folder, incoming.media, {
            ...(signal && { signal }),
            ...(onStep && { onStep }),
          })
        : undefined;
    const store = ProjectStore.create(
      {
        ...project,
        ...(project.assets && taken && { assets: { assets: taken.assets } }),
        manifest: { ...project.manifest, id, name },
      },
      sources,
    );
    const state = store.encodeState();
    store.destroy();
    await incoming.finish(state);
    return {
      id: key ?? id,
      name,
      copied,
      missing: taken?.missing ?? [],
      damaged: taken?.damaged ?? [],
      skipped,
      lost: lost.map(({ consequence }) => consequence),
      warnings,
      runsCode: project.scenes.size + project.sounds.size > 0,
    };
  } catch (error) {
    await incoming.abandon().catch((failure: unknown) => {
      // The host cleans up the next time, and the project does not exist either way.
      console.warn("A project that did not make it stays behind for now", failure);
    });
    throw error;
  }
}
