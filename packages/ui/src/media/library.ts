import { computePeaks, readSound } from "@animaquill/audio";
import {
  isCubeName,
  madeSoundOf,
  parseCube,
  type ClipState,
  type ProjectStore,
  type CommandFailure,
  type CommandCall,
  type ResourceUse,
} from "@animaquill/core";
import { FolderError, type ProjectLibrary } from "@animaquill/host";
import {
  formatHash,
  isSameHash,
  probeMedia,
  type MediaFacts,
  codecsIn,
  undecodableIn,
  whyUnreadable,
  hashFile,
} from "@animaquill/media";
import { pictureFormatIn, readSvg } from "@animaquill/media/pictures";
import { StillFailed } from "@animaquill/render";
import {
  fromSeconds,
  formatTime,
  newId,
  parseTime,
  toSeconds,
  type Asset,
} from "@animaquill/schema";
import { Emitter } from "../workbench/emitter.ts";
import type { CompositorProcess } from "../preview/process.ts";
import { NoHiddenCompositor } from "./hidden-compositor.ts";
import { encodeStrip, stripCount, StripMaker } from "./strips.ts";
import { projectKeyOf, type ProjectSession } from "../workbench/session.ts";
import type { FolderAssets } from "../folder/assets.ts";
import {
  freeName,
  type CopyFailure,
  type FailedFile,
  type FileProblem,
  type ImportReport,
  soundUsesOf,
} from "./import-report.ts";
import { chooseFiles } from "./choose-files.ts";
import { fontInfoOf, isFont, type FontInfo } from "../text/read-font.ts";

/**
 * Peaks are worked out from a file. A new way of doing that gets a new key, and old ones stay
 * unused.
 */
const peaksKey = (hash: string) => `peaks-1:${hash}`;

const stripKey = (hash: string) => `strip-1:${hash}`;

/** Frames of a video, or of an image that moves, side by side, evenly spread over its length. */
export interface FilmStrip {
  readonly image: ImageBitmap;
  readonly count: number;
  /** Seconds. */
  readonly duration: number;
}

/** Hashing reads a whole file into memory, and browsers stop somewhere around here. */
const MAX_FILE_BYTES = 2 * 1024 ** 3;

const FONT_FILES = ".ttf,.otf,.woff,.woff2,.ttc";

/** What the file picker offers for assets. */
export const MEDIA_FILES = `video/*,audio/*,image/*,.cube,${FONT_FILES}`;

const SMALL_BYTES = 64 * 1024 ** 2;

export interface MediaMessages {
  /** Files people brought in at once are done, one way or the other. */
  imported(report: ImportReport): void;
  /** A file could not take the place of the file of an asset. */
  failed(file: FailedFile): void;
  /**
   * A large file is about to be copied into the project folder, where it takes as much room again,
   * see `ASK_BEFORE_COPYING_BYTES`. Resolves to whether people want that.
   */
  confirmCopy(name: string, bytes: number): Promise<boolean>;
  /** The file that took the place of the file of an asset is another kind of file. */
  otherKind(name: string): void;
  /**
   * The file that is about to take the place of the one of a video has no sound, while its sound
   * plays in places of the timeline: those would go silent. `canKeep` where the file of before is
   * still there to play it from. Resolves to what people want, undefined to leave it all.
   */
  losesSound(
    asset: string,
    uses: readonly ResourceUse[],
    canKeep: boolean,
  ): Promise<SoundChoice | undefined>;
}

/** `keep`: those places go on playing the file of before. `lose`: they go silent. */
export type SoundChoice = "keep" | "lose";

/** Files to bring in at once. */
export interface FilesToImport {
  /** In the project folder already, by their paths there: they are used where they are. */
  readonly inside?: readonly string[];
  readonly files?: readonly File[];
  /** What could not even be read, for the report. */
  readonly failed?: readonly FailedFile[];
}

/** Files on their way in, for people to see, and to stop. */
export interface ImportProgress {
  readonly done: number;
  readonly total: number;
  /** The file that is on its way now. */
  readonly name: string;
  /** Stops at this file: what came in before stays. */
  readonly stop: () => void;
}

/** The report of a batch of files while they come in. */
type Findings = {
  -readonly [Key in keyof ImportReport]: ImportReport[Key][number][];
};

interface Batch {
  readonly stopper: AbortController;
  readonly found: Findings;
  readonly total: number;
  done: number;
  name: string;
}

const emptyFindings = (failed: readonly FailedFile[] = []): Findings => ({
  added: [],
  known: [],
  restored: [],
  sameName: [],
  silent: [],
  failed: [...failed],
});

const failureOf = (error: unknown): CopyFailure => {
  if (!(error instanceof FolderError)) return "other";
  if (error.reason === "too-long" || error.reason === "full") return error.reason;
  return error.reason === "denied" || error.reason === "gone" ? "folder" : "other";
};

/**
 * From this size on, people are asked before a file gets copied into a project folder: it takes as
 * much room again, which putting it into the folder first would not.
 */
export const ASK_BEFORE_COPYING_BYTES = 1024 ** 3;

/** What goes into the project folder right now, for people to see, and to stop. */
export interface Copying {
  readonly name: string;
  /** Reading it to tell whether the project has it already, or copying it. */
  readonly stage: "checking" | "copying";
  /** Whole percent. */
  readonly percent: number;
  readonly stop: () => void;
}

/** Whether the file of an asset is at its path, and is still that file. */
async function hasItsFile(folder: FolderAssets, path: string, hash: string): Promise<boolean> {
  const found = await folder.fileAt(path);
  return found.kind === "there" && isSameHash(found.hash, hash);
}

const refused = (failure: CommandFailure): FileProblem => ({ reason: "refused", failure });
const notCopied = (error: unknown): FileProblem => ({
  reason: "not-copied",
  why: failureOf(error),
});

async function hashOf(file: Blob): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return formatHash(new Uint8Array(digest));
}

const extensionOf = (name: string) => /\.([A-Za-z0-9]{1,8})$/.exec(name)?.[1]?.toLowerCase();

/** What a file is, as far as the project cares: media, a font, or a table of colors for the effect `lut`. */
type FileFacts =
  MediaFacts | { readonly kind: "other" } | { readonly kind: "font"; readonly font: FontInfo };

/** What an asset says about its file. */
const describedBy = (facts: FileFacts): Pick<Asset, "info" | "font"> =>
  facts.kind === "other"
    ? {}
    : facts.kind === "font"
      ? { font: facts.font }
      : { info: infoOf(facts) };

/** No `.cube` file is larger than this: the largest there is has a few million numbers. */
const MAX_CUBE_BYTES = 128 * 1024 ** 2;

function infoOf(facts: MediaFacts): Asset["info"] {
  const { duration, width, height, fps, sampleRate, hasAudio } = facts;
  return {
    ...(duration ? { duration: formatTime(fromSeconds(duration)) } : {}),
    ...(width ? { width } : {}),
    ...(height ? { height } : {}),
    ...(fps ? { fps: String(Number(fps.toFixed(3))) } : {}),
    ...(sampleRate ? { sampleRate } : {}),
    ...(hasAudio === undefined ? {} : { hasAudio }),
  };
}

/** The files of the open project: bringing them in, and getting at them later. */
export class MediaLibrary {
  readonly #session: ProjectSession;
  readonly #projects: ProjectLibrary;
  readonly #messages: MediaMessages;
  readonly #emitter = new Emitter();
  /** By asset, for the file it had: another hash or path is another file. */
  readonly #urls = new Map<
    string,
    { readonly key: string; readonly url: Promise<string | undefined> }
  >();
  /** By file. Undefined means it is on its way or there is nothing to show. */
  readonly #peaks = new Map<string, Uint8Array | undefined>();
  /** One at a time, because decoding takes the whole file. */
  #peaksQueue: Promise<void> = Promise.resolve();
  readonly #strips = new Map<string, FilmStrip | undefined>();
  #stripsQueue: Promise<void> = Promise.resolve();
  readonly #stripMaker: StripMaker;
  readonly #restoredListeners = new Set<(hash: string) => void>();
  #store: ProjectStore | undefined;
  readonly #batches = new Set<Batch>();
  #progress: ImportProgress | undefined;
  readonly #folder: () => FolderAssets | undefined;
  readonly #mayImport: (files: readonly File[]) => Promise<boolean>;
  #copying: Copying | undefined;
  #restored = 0;

  constructor(
    session: ProjectSession,
    projects: ProjectLibrary,
    messages: MediaMessages,
    compositorUrl: string,
    /** The files of the open project where it is a folder: they go there, see `FolderAssets`. */
    folder: () => FolderAssets | undefined = () => undefined,
    /**
     * Asked before files come in, for a project that is only in this browser and files that are
     * much for it: resolves to whether they come in, wherever the project is by then.
     */
    mayImport: (files: readonly File[]) => Promise<boolean> = () => Promise.resolve(true),
    /** What the compositor that reads videos for their frames shares with the preview. */
    process?: CompositorProcess,
  ) {
    this.#mayImport = mayImport;
    this.#stripMaker = new StripMaker(compositorUrl, process);
    this.#session = session;
    this.#projects = projects;
    this.#messages = messages;
    this.#folder = folder;
    session.subscribe(() => this.#followSession());
  }

  subscribe = this.#emitter.subscribe;
  /** The files on their way in. */
  getProgress = (): ImportProgress | undefined => this.#progress;
  /** What goes into the project folder right now, see `Copying`. */
  getCopying = (): Copying | undefined => this.#copying;
  /** Changes when a file came back, for what has to look again. */
  getRestored = (): number => this.#restored;

  /** Calls back with the hash of a file that was missing and is here now. */
  onRestored(listener: (hash: string) => void): () => void {
    this.#restoredListeners.add(listener);
    return () => this.#restoredListeners.delete(listener);
  }

  /**
   * Whether this is still the open project. What takes a while asks before it keeps anything and
   * before it says anything: people may have closed the project, and removed it. Only a file that
   * the project lacks is kept all the same, see `#restore`.
   */
  #isOpen(store: ProjectStore): boolean {
    return this.#session.store === store;
  }

  #followSession(): void {
    if (this.#session.store === this.#store) return;
    this.#store = this.#session.store;
    // What was on its way into the folder of the project before does not go on.
    this.#copying?.stop();
    for (const { stopper } of this.#batches) stopper.abort();
    for (const id of this.#urls.keys()) this.#dropUrl(id);
    this.#peaks.clear();
    for (const strip of this.#strips.values()) strip?.image.close();
    this.#strips.clear();
  }

  /** The frames of a video or an image that moves. They show up later when they have to be made first. */
  stripOf(assetId: string): FilmStrip | undefined {
    const store = this.#store;
    const asset = store?.getState().assets?.[assetId];
    const moving = asset?.kind === "image" && asset.info?.duration !== undefined;
    if (!store || !(asset?.kind === "video" || moving) || asset?.hash === undefined)
      return undefined;
    const { hash } = asset;
    if (!this.#strips.has(hash)) {
      this.#strips.set(hash, undefined);
      const known = asset.info?.duration;
      const duration = known === undefined ? 0 : toSeconds(parseTime(known));
      this.#stripsQueue = this.#stripsQueue.then(() => this.#loadStrip(store, hash, duration));
    }
    return this.#strips.get(hash);
  }

  stripOfClip(clip: ClipState): FilmStrip | undefined {
    const { media } = clip.source as { media?: { asset?: string } };
    return media?.asset === undefined ? undefined : this.stripOf(media.asset);
  }

  async #loadStrip(store: ProjectStore, hash: string, duration: number): Promise<void> {
    // Its turn came after people left the project: nobody waits for it.
    if (!this.#isOpen(store)) return;
    try {
      const image = await this.#readStrip(store, hash, stripCount(duration));
      if (!image) return;
      if (store !== this.#store) {
        image.close();
        return;
      }
      this.#strips.set(hash, { image, count: stripCount(duration), duration });
      this.#emitter.emit();
    } catch (error) {
      // Pictures on clips are a help. The preview says so when a video cannot be read.
      console.warn("No frames for this video", error);
      // Nothing is wrong with the video, and the next time it shows there may be a compositor, or
      // the graphics card may be back for longer.
      const nothingWrong = error instanceof NoHiddenCompositor || error instanceof StillFailed;
      if (nothingWrong && store === this.#store) this.#strips.delete(hash);
    }
  }

  async #readStrip(
    store: ProjectStore,
    hash: string,
    count: number,
  ): Promise<ImageBitmap | undefined> {
    const media = this.#media(store);
    const saved = await media.get(stripKey(hash));
    if (saved) return createImageBitmap(saved);
    const file = await media.get(hash);
    if (!file || !this.#isOpen(store)) return undefined;
    const image = await this.#stripMaker.make(file, count);
    if (!image || !this.#isOpen(store)) return image;
    const strip = await encodeStrip(image);
    if (this.#isOpen(store)) await media.put(stripKey(hash), strip);
    return image;
  }

  /** Which file a clip with sound plays. Code may still be making it. */
  #soundFileOf(store: ProjectStore, clip: ClipState): string | undefined {
    const state = store.getState();
    if (clip.source.kind === "sound") return madeSoundOf(state, clip)?.file;
    const { media } = clip.source as { media?: { asset?: string } };
    return media?.asset === undefined ? undefined : state.assets?.[media.asset]?.hash;
  }

  /** The waveform of the file of an asset, as `peaksOf` has it for a clip. */
  peaksOfAsset(assetId: string): Uint8Array | undefined {
    return this.peaksOf({ source: { kind: "audio", media: { asset: assetId } } } as ClipState);
  }

  /** The waveform of a clip. It shows up later when it has to be worked out first. */
  peaksOf(clip: ClipState): Uint8Array | undefined {
    const store = this.#store;
    const hash = store && this.#soundFileOf(store, clip);
    if (!store || hash === undefined) return undefined;
    if (!this.#peaks.has(hash)) {
      this.#peaks.set(hash, undefined);
      this.#peaksQueue = this.#peaksQueue.then(() => this.#loadPeaks(store, hash));
    }
    return this.#peaks.get(hash);
  }

  async #loadPeaks(store: ProjectStore, hash: string): Promise<void> {
    if (!this.#isOpen(store)) return;
    try {
      const peaks = await this.#readPeaks(store, hash);
      if (store !== this.#store || !peaks) return;
      this.#peaks.set(hash, peaks);
      this.#emitter.emit();
    } catch (error) {
      // A waveform is a help. Playing says so when the sound itself cannot be read.
      console.warn("No waveform", error);
    }
  }

  async #readPeaks(store: ProjectStore, hash: string): Promise<Uint8Array | undefined> {
    const media = this.#media(store);
    const saved = await media.get(peaksKey(hash));
    if (saved) return new Uint8Array(await saved.arrayBuffer());
    const file = await media.get(hash);
    if (!file || !this.#isOpen(store)) return undefined;
    const peaks = await computePeaks(readSound(file, 0, Number.POSITIVE_INFINITY));
    if (!this.#isOpen(store)) return undefined;
    await media.put(peaksKey(hash), new Blob([peaks as Uint8Array<ArrayBuffer>]));
    return peaks;
  }

  /** Code finished making a sound, so whatever looked for that file has to look again. */
  soundArrived(file: string): void {
    this.#peaks.delete(file);
    this.#emitter.emit();
  }

  /** What a video or a sound is encoded as, by name: read from its file, as projects do not say. */
  async codecsOf(assetId: string): Promise<readonly string[]> {
    const store = this.#store;
    const asset = store?.getState().assets?.[assetId];
    if (!store || asset?.hash === undefined) return [];
    if (asset.kind !== "video" && asset.kind !== "audio") return [];
    const file = await this.#media(store)
      .get(asset.hash)
      .catch(() => undefined);
    return file ? codecsIn(file) : [];
  }

  /** Lets people choose a table of colors, see `lut`. Resolves to the asset it became. */
  async pickColorTable(): Promise<string | undefined> {
    const file = await this.chooseFile("other", ".cube");
    return file && (await this.importFiles([file]))[0];
  }

  /** Lets people choose fonts, and resolves to the assets they are then. */
  async pickFonts(): Promise<readonly string[]> {
    return this.importFiles(await chooseFiles(FONT_FILES, true));
  }

  /** Lets people choose one file, of a kind of media. Resolves to nothing when they do not. */
  async chooseFile(kind: Asset["kind"], accept = ""): Promise<File | undefined> {
    const isMedia = kind === "video" || kind === "audio" || kind === "image";
    const [file] = await chooseFiles(isMedia ? `${kind}/*` : accept);
    return file;
  }

  /**
   * Whether this browser has the file of an asset, for a project that is kept in the browser: one
   * can come in without its files. Those of a project folder are up to `ProjectFolders`. A file
   * that is kept somewhere else too is kept here as well, so where it is says nothing about this.
   */
  async hasFile(assetId: string): Promise<boolean> {
    const store = this.#store;
    const asset = store?.getState().assets?.[assetId];
    if (!store || !asset) return false;
    if (asset.hash === undefined) return false;
    return (await this.#media(store).get(asset.hash)) !== undefined;
  }

  /**
   * Another file for an asset, which its clips show from then on: one that people chose to replace
   * it with, or the file of a missing asset found again. It has to be the same kind of media, so that
   * the clips can still show it. In a project folder, a file that is in it already is used where it
   * is, by its path, and any other gets copied in. Resolves to whether the asset has it now.
   */
  async replaceFile(
    assetId: string,
    source: { readonly file: File } | { readonly path: string },
  ): Promise<boolean> {
    const store = this.#store;
    const asset = store?.getState().assets?.[assetId];
    if (!store || !asset) return false;
    const folder = this.#folder();
    let file: File;
    let place: { readonly path: string; readonly hash: string } | undefined;
    if ("path" in source) {
      const found = folder && (await folder.fileAt(source.path));
      if (!this.#isOpen(store)) return false;
      if (found?.kind !== "there") {
        this.#messages.failed({ name: source.path, problem: { reason: "not-read" } });
        return false;
      }
      file = found.file;
      place = { path: source.path, hash: found.hash };
    } else {
      file = source.file;
    }
    const facts = await this.#factsOf(file, file.name);
    if (!this.#isOpen(store)) return false;
    if ("reason" in facts) {
      this.#messages.failed({ name: file.name, problem: facts });
      return false;
    }
    // Clips of a video cannot play a sound file in its place.
    if (facts.kind !== asset.kind) {
      this.#messages.otherKind(file.name);
      return false;
    }
    const described = describedBy(facts);
    const sound = await this.#askAboutSound(store, assetId, facts, true);
    if (!sound) return false;
    try {
      if (folder) place ??= await this.#copyIn(store, folder, file);
      else {
        place = await this.#keep(store, assetId, asset, file);
        // The project became a folder meanwhile, which has to have the file.
        const now = this.#folder();
        if (place && now) place = await this.#copyIn(store, now, file);
      }
    } catch (error) {
      console.warn("A file could not be taken for an asset", error);
      if (this.#isOpen(store)) {
        this.#messages.failed({ name: file.name, problem: { reason: "not-kept" } });
      }
      return false;
    }
    if (!place || !this.#isOpen(store)) return false;
    const result = store.executeBatch([
      ...(sound === "keep" ? this.#keepSound(store, assetId, folder !== undefined) : []),
      {
        type: "asset.update",
        params: {
          asset: assetId,
          changes: { path: place.path, hash: place.hash, size: file.size, ...described },
        },
      },
    ]);
    if (!result.ok) {
      this.#messages.failed({ name: file.name, problem: refused(result.error) });
      return false;
    }
    this.filesChanged([asset.path, place.path]);
    return true;
  }

  /**
   * What becomes of the places that play the sound of an asset once it has a file with these facts:
   * people say so where that one has none. Undefined to leave the asset as it is.
   */
  async #askAboutSound(
    store: ProjectStore,
    assetId: string,
    facts: FileFacts,
    isApart: boolean,
  ): Promise<SoundChoice | undefined> {
    if (facts.kind !== "video" || facts.hasAudio !== false) return "lose";
    const uses = soundUsesOf(store.getState(), assetId);
    if (uses.length === 0) return "lose";
    const asset = store.getState().assets?.[assetId];
    const folder = this.#folder();
    const isThere =
      isApart &&
      asset?.hash !== undefined &&
      (folder ? await hasItsFile(folder, asset.path, asset.hash) : await this.hasFile(assetId));
    if (!this.#isOpen(store)) return undefined;
    // What only a version plays is not a clip of its own to give another file.
    const canKeep = isThere && uses.every(({ version }) => version === undefined);
    const choice = await this.#messages.losesSound(assetId, uses, canKeep);
    return this.#isOpen(store) ? choice : undefined;
  }

  /** The file of before becomes an asset of its own, for what plays its sound. */
  #keepSound(store: ProjectStore, assetId: string, isFolder: boolean): readonly CommandCall[] {
    const state = store.getState();
    const asset = state.assets?.[assetId];
    if (!asset) return [];
    const id = newId("asset");
    const extension = extensionOf(asset.path);
    // In the browser the new file can take the path of this one, and the content goes by its hash.
    const path = isFolder ? asset.path : `assets/${id}${extension ? `.${extension}` : ""}`;
    return [
      { type: "asset.add", params: { id, asset: { ...asset, path } } },
      ...soundUsesOf(state, assetId).flatMap(({ timeline, clip = "" }): CommandCall[] => {
        const source = state.timelines[timeline]?.clips[clip]?.source;
        if (source?.kind !== "audio") return [];
        const changes = {
          source: { ...source, media: { ...(source.media as { asset: string }), asset: id } },
        };
        return [{ type: "clip.update", params: { timeline, clip, changes } }];
      }),
    ];
  }

  /** Keeps a file in this browser for an asset, at a path with the extension of the file. */
  async #keep(
    store: ProjectStore,
    assetId: string,
    asset: Asset,
    file: File,
  ): Promise<{ readonly path: string; readonly hash: string } | undefined> {
    if (file.size > MAX_FILE_BYTES) {
      this.#messages.failed({ name: file.name, problem: { reason: "too-large" } });
      return undefined;
    }
    const hash = await hashOf(file);
    if (!this.#isOpen(store)) return undefined;
    await this.#media(store).put(hash, file);
    const extension = extensionOf(file.name);
    const path =
      extensionOf(asset.path) === extension
        ? asset.path
        : `assets/${assetId}${extension ? `.${extension}` : ""}`;
    return { path, hash };
  }

  /** Copies a file into the project folder as `#bringIntoFolder` does, asking first for a large one. */
  async #copyIn(
    store: ProjectStore,
    folder: FolderAssets,
    file: File,
  ): Promise<{ readonly path: string; readonly hash: string } | undefined> {
    if (
      file.size >= ASK_BEFORE_COPYING_BYTES &&
      !(await this.#messages.confirmCopy(file.name, file.size))
    ) {
      return undefined;
    }
    if (!this.#isOpen(store)) return undefined;
    const stopper = new AbortController();
    const show = (bytes: number) => {
      const percent = file.size > 0 ? Math.floor((bytes / file.size) * 100) : 100;
      if (this.#copying?.percent === percent) return;
      this.#copying = { name: file.name, stage: "copying", percent, stop: () => stopper.abort() };
      this.#emitter.emit();
    };
    try {
      show(0);
      const copied = await folder.copyIn(file, { signal: stopper.signal, onProgress: show });
      if (!this.#isOpen(store)) {
        await folder.remove(copied.path, copied.written);
        return undefined;
      }
      return { path: copied.path, hash: copied.hash };
    } catch (error) {
      if (stopper.signal.aborted) return undefined;
      this.#messages.failed({ name: file.name, problem: notCopied(error) });
      return undefined;
    } finally {
      this.#copying = undefined;
      this.#emitter.emit();
    }
  }

  /** Files from somewhere else, see `importBatch`. */
  importFiles(files: readonly File[]): Promise<readonly string[]> {
    return this.importBatch({ files });
  }

  /**
   * Brings files in, one at a time, because each one is read into memory. A file that fails does
   * not stop the others: what became of all of them is one report, see `MediaMessages.imported`.
   * Resolves to the assets they are now, also those the project had.
   */
  async importBatch({
    inside = [],
    files = [],
    failed,
  }: FilesToImport): Promise<readonly string[]> {
    const { store } = this.#session;
    if (!store) return [];
    if (files.length > 0 && !(await this.#mayImport(files))) return [];
    const batch: Batch = {
      stopper: new AbortController(),
      found: emptyFindings(failed),
      total: inside.length + files.length,
      done: 0,
      name: "",
    };
    const ids: string[] = [];
    this.#batches.add(batch);
    try {
      const all = [
        ...inside.map((path) => ({
          name: path.slice(path.lastIndexOf("/") + 1),
          bringIn: () => this.#importPath(store, path, batch),
        })),
        ...files.map((file) => ({
          name: file.name,
          bringIn: () => this.#importFile(store, file, batch),
        })),
      ];
      for (const { name, bringIn } of all) {
        // Another project opened meanwhile, or people stopped it: what is left does not come in.
        if (batch.stopper.signal.aborted || !this.#isOpen(store)) break;
        batch.name = name;
        this.#showProgress();
        const id = await bringIn();
        if (id !== undefined && this.#isOpen(store)) ids.push(id);
        batch.done += 1;
      }
    } finally {
      this.#batches.delete(batch);
      this.#showProgress();
    }
    if (this.#isOpen(store)) this.#messages.imported(batch.found);
    return ids;
  }

  /**
   * Keeps a voice that was recorded here with the files of the project, whatever its size, and
   * resolves to its asset and the call that adds it, which is up to whoever puts it on the
   * timeline: undoing takes back both at once. Resolves to nothing when it could not be kept,
   * which people were told.
   */
  async keepTake(
    file: File,
    peaks: Uint8Array,
  ): Promise<{ readonly id: string; readonly add: CommandCall } | undefined> {
    const store = this.#session.store;
    if (!store) return undefined;
    const folder = this.#folder();
    const id = newId("asset");
    let place: { readonly path: string; readonly hash: string };
    try {
      if (folder) {
        const { path, hash, written } = await folder.copyIn(file);
        if (!this.#isOpen(store)) {
          await folder.remove(path, written);
          return undefined;
        }
        place = { path, hash };
      } else {
        // The browser is faster, and needs all of it in memory: minutes are fine, hours are not.
        const hash = await (file.size <= SMALL_BYTES ? hashOf(file) : hashFile(file));
        if (!this.#isOpen(store)) return undefined;
        await this.#media(store).put(hash, file);
        place = { path: `assets/${id}.wav`, hash };
      }
    } catch (error) {
      console.warn("A recorded voice could not be kept", error);
      if (!this.#isOpen(store)) return undefined;
      const problem: FileProblem = folder ? notCopied(error) : { reason: "not-kept" };
      this.#messages.failed({ name: file.name, problem });
      return undefined;
    }
    if (!this.#isOpen(store)) return undefined;
    // It showed while people spoke, so it does not have to be worked out again.
    this.#peaks.set(place.hash, peaks);
    const saving = this.#media(store).put(
      peaksKey(place.hash),
      new Blob([peaks as Uint8Array<ArrayBuffer>]),
    );
    saving.catch((error: unknown) => console.warn("A waveform could not be saved", error));
    const facts = await probeMedia(file);
    const asset = {
      name: file.name,
      kind: "audio",
      ...place,
      size: file.size,
      ...(facts && { info: infoOf(facts) }),
    };
    return { id, add: { type: "asset.add", params: { id, asset } } };
  }

  #showProgress(): void {
    const batches = [...this.#batches].filter(({ total }) => total > 0);
    const current = batches.find(({ name }) => name !== "");
    this.#progress = current && {
      done: batches.reduce((sum, { done }) => sum + done, 0),
      total: batches.reduce((sum, { total }) => sum + total, 0),
      name: current.name,
      stop: () => {
        for (const { stopper } of batches) stopper.abort();
      },
    };
    this.#emitter.emit();
  }

  /**
   * What is in a file, or why it cannot be used here: also one that opens, but that this browser
   * has no decoder for, which would only show as nothing on the timeline.
   */
  async #factsOf(file: File, name: string): Promise<FileFacts | FileProblem> {
    if (isCubeName(name)) {
      const isTable = file.size <= MAX_CUBE_BYTES && parseCube(await file.text()) !== undefined;
      return isTable ? { kind: "other" } : { reason: "broken" };
    }
    if (await isFont(file)) {
      const font = await fontInfoOf(file, name);
      return "reason" in font ? font : { kind: "font", font };
    }
    const facts = await probeMedia(file);
    if (!facts) return whyUnreadable(file, name);
    if (facts.kind === "image") return facts;
    const lacks = await undecodableIn(file);
    const codec = lacks[facts.kind];
    return codec === undefined ? facts : { reason: "codec", track: facts.kind, codec };
  }

  /** The sound of a video that has none here is worth a word, though the picture came in. */
  async #noteSilent(file: File, facts: FileFacts, id: string, name: string, { found }: Batch) {
    if (facts.kind !== "video" || !facts.hasAudio) return;
    const { audio } = await undecodableIn(file);
    if (audio !== undefined) found.silent.push({ id, name, codec: audio });
  }

  /**
   * Files that are in the project folder already, by their path there: they are used where they
   * are, nothing gets copied.
   */
  importPaths(paths: readonly string[]): Promise<readonly string[]> {
    return this.#folder() ? this.importBatch({ inside: paths }) : Promise.resolve([]);
  }

  async #importPath(store: ProjectStore, path: string, batch: Batch): Promise<string | undefined> {
    const { failed } = batch.found;
    const file = await this.#folder()?.fileAt(path);
    if (file?.kind !== "there") {
      failed.push({ name: path, problem: { reason: "not-read" } });
      return undefined;
    }
    const facts = await this.#factsOf(file.file, file.file.name);
    if ("reason" in facts) {
      failed.push({ name: file.file.name, problem: facts });
      return undefined;
    }
    if (!this.#isOpen(store)) return undefined;
    return this.#add(store, file.file, path, file.hash, facts, batch);
  }

  async #importFile(store: ProjectStore, file: File, batch: Batch): Promise<string | undefined> {
    const folder = this.#folder();
    const { found } = batch;
    if (!folder && file.size > MAX_FILE_BYTES) {
      found.failed.push({ name: file.name, problem: { reason: "too-large" } });
      return undefined;
    }
    const facts = await this.#factsOf(file, file.name);
    if ("reason" in facts) {
      found.failed.push({ name: file.name, problem: facts });
      return undefined;
    }
    if (folder) return this.#bringIntoFolder(store, folder, file, facts, batch);
    const hash = await hashOf(file);
    const assets = Object.entries(store.getState().assets ?? {});
    const known = assets.filter(
      ([, asset]) => asset.hash !== undefined && isSameHash(asset.hash, hash),
    );
    try {
      const [first] = known;
      if (first) {
        const [id, asset] = first;
        const back = await this.#restore(store, known, file);
        const name = asset.name ?? file.name;
        if (back) found.restored.push({ id, name });
        else found.known.push({ id, name, file: file.name });
        return id;
      }
      // A new file cannot get into a project that is closed, and would only take up room.
      if (!this.#isOpen(store)) return undefined;
      await this.#media(store).put(hash, file);
    } catch (error) {
      console.warn("A file could not be saved", error);
      found.failed.push({ name: file.name, problem: { reason: "not-kept" } });
      return undefined;
    }
    if (!this.#isOpen(store)) return undefined;
    // The project became a folder meanwhile, which has to have the file.
    const now = this.#folder();
    if (now) return this.#bringIntoFolder(store, now, file, facts, batch);
    const id = newId("asset");
    const extension = extensionOf(file.name);
    const path = `assets/${id}${extension ? `.${extension}` : ""}`;
    return this.#register(store, id, file, path, hash, facts, batch);
  }

  /**
   * A project can know a file that is not here, for example after an import without it. Bringing in
   * that very file is how it gets back, and whatever looked for it has to look again. People may
   * have left the project by then: it knows the file already, and has it when they come back. One
   * that was removed takes no files, see `MediaStore.put`.
   */
  async #restore(
    store: ProjectStore,
    assets: readonly (readonly [string, Asset])[],
    file: File,
  ): Promise<boolean> {
    const media = this.#media(store);
    let back = false;
    for (const [id, { hash }] of assets) {
      if (hash === undefined || (await media.get(hash))) continue;
      await media.put(hash, file);
      back = true;
      this.#dropUrl(id);
      this.#peaks.delete(hash);
      this.#strips.delete(hash);
      this.#restored += 1;
      for (const listener of this.#restoredListeners) listener(hash);
      this.#emitter.emit();
    }
    return back;
  }

  #media(store: ProjectStore) {
    return this.#projects.media(projectKeyOf(store));
  }

  /**
   * A file from outside into the assets folder of the project, whatever its size: it is written as
   * it is read, and its hash comes with that. It is in the project once all of it is there. A file
   * the project has already is not copied again, and people are asked before a large one is.
   */
  async #bringIntoFolder(
    store: ProjectStore,
    folder: FolderAssets,
    file: File,
    facts: FileFacts,
    batch: Batch,
  ): Promise<string | undefined> {
    const { stopper, found } = batch;
    const { signal } = stopper;
    const show = (stage: Copying["stage"], bytes: number) => {
      const percent = file.size > 0 ? Math.floor((bytes / file.size) * 100) : 100;
      const now = this.#copying;
      if (now?.stage === stage && now.percent === percent && now.name === file.name) return;
      this.#copying = { name: file.name, stage, percent, stop: () => stopper.abort() };
      this.#emitter.emit();
    };
    try {
      // Only a file of a size the project has can be one that it has.
      const sameSize = Object.entries(store.getState().assets ?? {}).filter(
        ([, asset]) => asset.size === file.size && asset.hash !== undefined,
      );
      if (sameSize.length > 0) {
        show("checking", 0);
        const hash = await folder.hashOutside(file, {
          signal,
          onProgress: (bytes) => show("checking", bytes),
        });
        const known = sameSize.find(([, asset]) => isSameHash(asset.hash as string, hash));
        // Only where that very file is still at its path: one put in its place is not it.
        if (known && (await hasItsFile(folder, known[1].path, hash))) {
          found.known.push({
            id: known[0],
            name: known[1].name ?? file.name,
            file: file.name,
          });
          return known[0];
        }
      }
      this.#copying = undefined;
      this.#emitter.emit();
      // People may have stopped it, or left the project, while the file was looked into.
      signal.throwIfAborted();
      if (
        file.size >= ASK_BEFORE_COPYING_BYTES &&
        !(await this.#messages.confirmCopy(file.name, file.size))
      ) {
        return undefined;
      }
      show("copying", 0);
      const copied = await folder.copyIn(file, {
        signal,
        onProgress: (bytes) => show("copying", bytes),
      });
      // The project closed meanwhile: the copy came for nothing.
      if (!this.#isOpen(store)) {
        await folder.remove(copied.path, copied.written);
        return undefined;
      }
      const known = Object.entries(store.getState().assets ?? {}).find(
        ([, asset]) => asset.hash !== undefined && isSameHash(asset.hash, copied.hash),
      );
      if (!known) return await this.#add(store, file, copied.path, copied.hash, facts, batch);
      // The project has it: the copy goes, unless the file it has is not there any more, or another
      // file took its place, which stays as it is: then the asset gets the copy.
      const [id, asset] = known;
      if (await hasItsFile(folder, asset.path, copied.hash)) {
        await folder.remove(copied.path, copied.written);
        found.known.push({ id, name: asset.name ?? file.name, file: file.name });
        return id;
      }
      const result = store.execute({
        type: "asset.update",
        params: { asset: id, changes: { path: copied.path } },
      });
      if (result.ok) found.restored.push({ id, name: asset.name ?? file.name });
      else found.failed.push({ name: file.name, problem: refused(result.error) });
      this.filesChanged([copied.path, asset.path]);
      return id;
    } catch (error) {
      if (signal.aborted) return undefined;
      console.warn("A file could not be copied into the project folder", error);
      found.failed.push({ name: file.name, problem: notCopied(error) });
      return undefined;
    } finally {
      this.#copying = undefined;
      this.#emitter.emit();
    }
  }

  /** Adds a file of the project folder as an asset, once it is all there. */
  async #add(
    store: ProjectStore,
    file: File,
    path: string,
    hash: string,
    facts: FileFacts,
    batch: Batch,
  ): Promise<string | undefined> {
    const known = Object.entries(store.getState().assets ?? {}).find(
      ([, asset]) => asset.path === path,
    );
    if (known) {
      batch.found.known.push({
        id: known[0],
        name: known[1].name ?? file.name,
        file: file.name,
      });
      return known[0];
    }
    return this.#register(store, newId("asset"), file, path, hash, facts, batch);
  }

  /** Makes a file that is where it belongs an asset, under a name that no other has. */
  async #register(
    store: ProjectStore,
    id: string,
    file: File,
    path: string,
    hash: string,
    facts: FileFacts,
    batch: Batch,
  ): Promise<string | undefined> {
    const { found } = batch;
    const assets = Object.entries(store.getState().assets ?? {});
    // A font goes by what it is called, as everywhere else that has fonts to choose.
    const called = facts.kind === "font" ? facts.font.family : file.name;
    const other = assets.find(([, asset]) => asset.name === called)?.[0];
    const name = freeName(called, new Set(assets.flatMap(([, asset]) => asset.name ?? [])));
    const asset = {
      name,
      kind: facts.kind,
      path,
      hash,
      size: file.size,
      ...describedBy(facts),
    };
    const result = store.execute({ type: "asset.add", params: { id, asset } });
    if (!result.ok) {
      found.failed.push({ name: file.name, problem: refused(result.error) });
      return undefined;
    }
    if (other === undefined) found.added.push({ id, name });
    else found.sameName.push({ id, name, other });
    await this.#noteSilent(file, facts, id, name, batch);
    return id;
  }

  /**
   * The file of an asset in the project folder is another one now, as when people replaced it
   * outside: the project takes it as it is, and what was made of the old one is made again.
   */
  async useNewFile(assetId: string): Promise<boolean> {
    const store = this.#store;
    const folder = this.#folder();
    const asset = store?.getState().assets?.[assetId];
    if (!store || !folder || !asset) return false;
    const name = asset.name ?? asset.path;
    const found = await folder.fileAt(asset.path);
    if (!this.#isOpen(store)) return false;
    if (found.kind !== "there") {
      this.#messages.failed({ name: asset.path, problem: { reason: "not-read" } });
      return false;
    }
    const facts = await this.#factsOf(found.file, found.file.name);
    if (!this.#isOpen(store)) return false;
    if ("reason" in facts) {
      this.#messages.failed({ name, problem: facts });
      return false;
    }
    // Clips of a video cannot play a sound file in its place.
    if (facts.kind !== asset.kind) {
      this.#messages.otherKind(name);
      return false;
    }
    // The file of before is gone from the folder already.
    if (!(await this.#askAboutSound(store, assetId, facts, false))) return false;
    const result = store.execute({
      type: "asset.update",
      params: {
        asset: assetId,
        changes: {
          hash: found.hash,
          size: found.file.size,
          ...describedBy(facts),
        },
      },
    });
    if (!result.ok) {
      this.#messages.failed({ name, problem: refused(result.error) });
      return false;
    }
    this.filesChanged([asset.path]);
    return true;
  }

  /** The file of an asset is at another path of the project folder now: the asset goes there. */
  async usePlace(assetId: string, path: string): Promise<boolean> {
    const store = this.#store;
    const folder = this.#folder();
    const asset = store?.getState().assets?.[assetId];
    if (!store || !folder || !asset?.hash) return false;
    const found = await folder.fileAt(path);
    if (!this.#isOpen(store)) return false;
    if (found.kind !== "there" || !isSameHash(found.hash, asset.hash)) {
      this.#messages.failed({ name: path, problem: { reason: "not-read" } });
      return false;
    }
    const result = store.execute({
      type: "asset.update",
      params: { asset: assetId, changes: { path } },
    });
    if (!result.ok) {
      this.#messages.failed({ name: path, problem: refused(result.error) });
      return false;
    }
    this.filesChanged([path]);
    return true;
  }

  /**
   * Files of assets changed on the disk, by path, as a project folder tells: whatever has them has
   * to get them again, see `onRestored`, and what could not be made of them before gets another go.
   */
  filesChanged(paths: readonly string[]): void {
    const store = this.#store;
    if (!store) return;
    const changed = new Set(paths);
    const hashes = new Set<string>();
    for (const [id, asset] of Object.entries(store.getState().assets ?? {})) {
      if (!changed.has(asset.path)) continue;
      this.#dropUrl(id);
      const { hash } = asset;
      if (hash === undefined) continue;
      hashes.add(hash);
      // What was made of the file stays: it is the same content, by its hash.
      if (this.#peaks.has(hash) && this.#peaks.get(hash) === undefined) this.#peaks.delete(hash);
      if (this.#strips.has(hash) && this.#strips.get(hash) === undefined) this.#strips.delete(hash);
    }
    if (hashes.size === 0) return;
    this.#restored += 1;
    for (const hash of hashes) for (const listener of this.#restoredListeners) listener(hash);
    this.#emitter.emit();
  }

  #dropUrl(assetId: string): void {
    const cached = this.#urls.get(assetId);
    if (!cached) return;
    this.#urls.delete(assetId);
    void cached.url.then((value) => value && URL.revokeObjectURL(value));
  }

  /** Something an image element can show, or undefined when the file is not in this browser. */
  urlOf(assetId: string): Promise<string | undefined> {
    const asset = this.#session.store?.getState().assets?.[assetId];
    const key = `${asset?.hash ?? ""}\n${asset?.path ?? ""}`;
    const cached = this.#urls.get(assetId);
    if (cached?.key === key) return cached.url;
    this.#dropUrl(assetId);
    const url = this.#load(assetId);
    this.#urls.set(assetId, { key, url });
    return url;
  }

  /** A file of the open project by its hash. */
  async fileOf(hash: string): Promise<Blob | undefined> {
    const store = this.#session.store;
    return store && this.#media(store).get(hash);
  }

  async #load(assetId: string): Promise<string | undefined> {
    const store = this.#session.store;
    const hash = store?.getState().assets?.[assetId]?.hash;
    if (!store || !hash) return undefined;
    const file = await this.#media(store).get(hash);
    if (!file) return undefined;
    // As it is in the preview: standing still, and without what it cannot load.
    if ((await pictureFormatIn(file)) === "svg") {
      const drawing = readSvg(new Uint8Array(await file.arrayBuffer()));
      if (drawing)
        return URL.createObjectURL(new Blob([drawing.markup], { type: "image/svg+xml" }));
    }
    return URL.createObjectURL(file);
  }
}
