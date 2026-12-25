import {
  MIX_CHANNELS,
  MIX_SAMPLE_RATE,
  SoundFailed,
  SoundMixer,
  type MeterOptions,
  type SoundSource,
} from "@animaquill/audio";
import {
  buildAudioPlan,
  buildMixPlan,
  buildRenderPlan,
  GLIMPSE_SECONDS,
  outputIssues,
  outputSize,
  showsAt,
  timelineLength,
  transitionsNotDone,
  type Glimpse,
  type MixPlan,
  type OutputQuery,
  type ProjectState,
  type ProjectStore,
  type RenderPlan,
} from "@animaquill/core";
import type {
  ExportStore,
  FileKind,
  FolderAccess,
  GrowingFile,
  LocalFolder,
  LocalFolders,
  SavedExport,
  SettingsStore,
} from "@animaquill/host";
import {
  containerOf,
  VideoFileWriter,
  type VideoCodecName,
  type ByteSink,
  type CoverPicture,
  type EncodedFrame,
  type VideoFileOptions,
} from "@animaquill/media";
import { failureOf, StillFailed, type EncodedChunk, type FrameToEncode } from "@animaquill/render";
import { toSeconds } from "@animaquill/schema";
import type { TFunction } from "i18next";
import { workerMeter, type MeterPort } from "../look/listens.ts";
import type { OutputCheck } from "../problems/output.ts";
import { formatTimecode, frameSeconds } from "../timeline/frames.ts";
import type { TimelineEditor } from "../timeline/editor.ts";
import type { Dialogs } from "../workbench/dialogs.ts";
import { Emitter } from "../workbench/emitter.ts";
import type { Notifications } from "../workbench/notifications.ts";
import type { MadeSounds } from "../media/sounds.ts";
import { madeSoundSource, SoundNotMade, untilAborted } from "./made-sounds.ts";
import { projectKeyOf, type ProjectSession } from "../workbench/session.ts";
import {
  browserSupport,
  chooseEncoding,
  inSoftware,
  type SupportCheck,
  type VideoEncoding,
} from "./codecs.ts";
import {
  bitrateOf,
  firstChoice,
  formatOfChoice,
  planOfOutput,
  shapeOf,
  type CoverChoice,
  type ExportChoice,
  type OutputChoice,
  type PlaceId,
  type QualityChoice,
} from "./choice.ts";
import {
  ExportCompositor,
  exportCompositorOptions,
  WindowClosed,
  type ExportCompositorOptions,
  type ExportSite,
} from "./compositor.ts";
import {
  fillExportWindow,
  pictureInPictureWindows,
  thisPage,
  type ExportWindow,
  type ExportWindows,
} from "./window.ts";
import {
  browserSoundSupport,
  chooseSoundEncoding,
  SoundTrackEncoder,
  type MakeAudioEncoder,
  type PieceMixer,
  type SoundEncoding,
  type SoundSupportCheck,
} from "./sound.ts";
import { captionFileOf, captionedPlan, hasCaptions } from "./captions.ts";
import { coverPicture } from "./cover-picture.ts";
import { exportedMix, fitLoudness, measureMix, TARGET_LOUDNESS } from "./loudness.ts";
import { FRAME_TOLERANCE, framesOf } from "./frames.ts";
import { missingIn } from "./issues.ts";
import { PieceWriter, writeTracks } from "./pieces.ts";
import {
  ExportQueue,
  Pace,
  statusAfterReload,
  type ExportStatus,
  type QueueEntry,
  type SavedQueue,
  type SavedStatus,
} from "./queue.ts";
import {
  EXPORTS_FOLDER,
  rangesOf,
  type CaptionsChoice,
  type ExportRange,
  type ExportRequest,
  type ExportResult,
} from "./request.ts";
import { ExportSettings } from "./settings.ts";
import { ExportSetup, type SetupIssue } from "./setup.ts";
import { earsFor, SceneTroubles } from "./scene-troubles.ts";
import { workerMixer } from "./worker-mixer.ts";
import { soundOf } from "./checkup.ts";
import { savePicture } from "./picture-file.ts";
import { smallPlan } from "./preview-plan.ts";
import { describeFailure, failureOfAny, notDoneFailure, type ExportFailure } from "./words.ts";

/** An export that nobody went on with for this long is not going to be. */
const KEEP_UNFINISHED_MS = 30 * 24 * 60 * 60 * 1000;
/** Sound that has to catch up does so this much at a time, and says how far it is in between. */
const CATCH_UP_SECONDS = 30;
/** What an export keeps is about as large as its video. A little more, to be sure. */
const ROOM_MARGIN = 1.2;
/**
 * What an export keeps may be this many times what its bitrate says, and some. Encoders miss their
 * bitrate now and then, by far less than this: much more is something else filling the disk.
 */
const MAX_BYTES_FACTOR = 4;
const MAX_BYTES_EXTRA = 256 * 1024 * 1024;

/** Frames out of the encoder that may wait for the file. More means the disk does not keep up. */
const MAX_UNWRITTEN = 30;
/** People decide by this, so it should not jump around with every frame. */
const ESTIMATE_AFTER_FRAMES = 10;
/** Codecs the graphics card of this browser failed at, by when. */
const HARDWARE_KEY = "export.hardwareFailed";
/** A driver gets updated now and then: after this the graphics card gets another chance. */
const HARDWARE_MEMORY_MS = 30 * 24 * 60 * 60 * 1000;
/** A file that takes longer than this to be read gets said, so that a wait does not look like a hang. */
const READING_SAID_AFTER_MS = 400;

export type VideoCompositor = Pick<
  ExportCompositor,
  "startEncoding" | "encodeFrame" | "flushEncoding" | "finishEncoding" | "still" | "dispose"
>;

export interface VideoWriter {
  add(frame: EncodedFrame, decoderConfig?: VideoDecoderConfig): Promise<void>;
  addSound(frame: EncodedFrame, decoderConfig?: AudioDecoderConfig): Promise<void>;
  finish(): Promise<void>;
  cancel(): Promise<void>;
}

export interface VideoExportOptions extends ExportSite {
  readonly session: ProjectSession;
  readonly timeline: TimelineEditor;
  readonly folders: FolderAccess;
  readonly settings: SettingsStore;
  readonly exports: ExportStore;
  readonly dialogs: Dialogs;
  readonly notifications: Notifications;
  readonly t: TFunction;
  /** For tests. */
  readonly compositor?: (options: ExportCompositorOptions) => VideoCompositor;
  readonly support?: SupportCheck;
  readonly writer?: (sink: ByteSink, options: VideoFileOptions) => Promise<VideoWriter>;
  readonly soundSupport?: SoundSupportCheck;
  readonly soundEncoder?: MakeAudioEncoder;
  /** Where sounds made by code come from. */
  readonly sounds: Pick<MadeSounds, "whenMade" | "retryFailed">;
  readonly mixer?: (plan: MixPlan, source: SoundSource) => PieceMixer;
  /** How much room the browser has for what an export keeps. */
  readonly storage?: () => Promise<StorageEstimate | undefined>;
  /** Where the compositor goes, when not into a window of its own made here. */
  readonly windows?: ExportWindows;
  /**
   * Asks before an export that this editor would make otherwise than the project says. Asked when
   * people start one, also into the line; one that goes on after a reload was asked already.
   */
  readonly differences?: OutputCheck;
  /**
   * What is wrong with a part of the project that an export of it would show, the worst first: for
   * the line of the dialog that goes there.
   */
  readonly issues?: (state: ProjectState, query: OutputQuery) => readonly SetupIssue[];
  /** The folder of the open project, where it is one of this computer. */
  readonly projectFolder?: () => LocalFolder | undefined;
  /** Folders of this computer, where the browser lets people choose one for their exports. */
  readonly localFolders?: Pick<LocalFolders, "choose" | "keep" | "fromKept">;
  /** An image people choose for the cover. Resolves to undefined when they changed their minds. */
  readonly chooseImage?: () => Promise<Blob | undefined>;
  /** Measures the sound; without it, in a worker of its own. */
  readonly meter?: (options: MeterOptions) => MeterPort;
  /** Makes the picture of the cover, see `coverPicture`. For tests. */
  readonly cover?: (picture: ImageBitmap | Blob) => Promise<CoverPicture>;
  /** An export came to its end while people may be looking elsewhere. */
  readonly onDone?: (result: ExportResult) => void;
  /** People pressed the button of the dialog: a moment when a browser takes a question to them. */
  readonly onAsked?: () => void;
}

/**
 * Everything an export was asked to do, as it is kept for after a reload: the project comes back by
 * its snapshot, and the rest is settings.
 */
export interface SavedPlan {
  readonly version: 1;
  /** Of the files of the project when it started, see `snapshotOf`. */
  readonly snapshot: string;
  readonly timeline: string;
  readonly format: string;
  /** Its size, its rate and its fit. The format as it is, in what was kept before there were any. */
  readonly output?: OutputChoice;
  readonly range: ExportRange;
  readonly quality: QualityChoice;
  readonly kind: FileKind;
  readonly encoding: VideoEncoding;
  /** Nothing when there is no sound to hear, or none that can be encoded. */
  readonly sound: SoundEncoding | undefined;
  /** Its sound goes to the loudness players expect, see `loudness.ts`. */
  readonly loudness?: boolean;
  readonly cover?: CoverChoice;
  readonly coverFile?: boolean;
  readonly captions?: CaptionsChoice;
  /** The folder it is in, for people. */
  readonly folder?: string;
}

/** How far it got, as far as is on the disk. */
export interface SavedProgress {
  /** The first frame that is not. It is a key frame. */
  readonly frame: number;
  /** How many pieces of picture are kept up to there. */
  readonly videoPieces: number;
  /** How much of the disk that takes, for people deciding what to clear. */
  readonly bytes?: number;
  /** What the encoder said about decoding, which a new one has to say the same way. */
  readonly decoderConfig?: VideoDecoderConfig;
  /** How what is kept was encoded, which can be the processor after the graphics card failed. */
  readonly acceleration?: VideoEncoding["acceleration"];
  /** How many frames there are, for people, also where the project is not open. */
  readonly total?: number;
  /** By how much the sound gets louder, in decibels, once it was measured. */
  readonly gain?: number;
}

export interface SavedState {
  readonly plan: SavedPlan;
  readonly progress: SavedProgress;
  /** Where it is in the line of exports. Not there in what was kept before there was one. */
  readonly queue?: SavedQueue;
}

/** An export that stopped halfway, as people see it. */
export interface UnfinishedExport {
  readonly id: string;
  readonly project: string;
  readonly name: string;
  readonly savedAt: number;
  /** What it keeps takes this much room. */
  readonly bytes: number;
  readonly status: ExportStatus;
  readonly done: number;
  readonly total: number;
}

/** An export as it runs. */
interface Job {
  readonly id: string;
  readonly plan: SavedPlan;
  readonly progress: SavedProgress | undefined;
  /** The project as it was when the export started, or as it is now, which is the same. */
  readonly state: ProjectState;
  /** What this browser keeps that project by, see `projectKeyOf`. */
  readonly project: string;
  readonly file: GrowingFile;
  readonly place: ExportWindow;
}

/** Sound gets mixed this far ahead of the picture, so that the file gets both in turns. */
const SOUND_LEAD_SECONDS = 1;

/** How an export is doing, for the status bar. */
export interface VideoJob {
  readonly id: string;
  readonly name: string;
  readonly done: number;
  readonly total: number;
  /** Until there is enough to go by, nobody knows. */
  readonly remainingMs?: number;
  readonly stopping: boolean;
  /** In a window of its own, which goes on whatever happens to this page, or here. */
  readonly place: ExportWindow["kind"];
  /** Its window was closed. It waits for people to say it goes on. */
  readonly paused: boolean;
  /** All frames are encoded, and the file gets written. */
  readonly writing?: boolean;
  /** How much of that is done, 0 to 1. */
  readonly written?: number;
  /**
   * The sound is measured before it starts, this much of the way; more than once where the limiter
   * works, see `fitLoudness`.
   */
  readonly measuring?: { readonly done: number; readonly pass: number };
  /** The sound catches up, after a reload, this much of the way. */
  readonly catchingUp?: number;
  /** Code makes a sound that comes next, and the picture waits for it. */
  readonly makingSound?: boolean;
  /** A file of the project takes a while to be read, and the picture waits for it. */
  readonly readingMedia?: boolean;
  /** The page it is drawn in is not on the screen, where a browser may stop drawing. */
  readonly hidden?: boolean;
  /** People paused it: it goes on to the next place to go on from, and stops there. */
  readonly pausing?: boolean;
}

/** What this window has of an export in its list. */
interface Held {
  /** Lets go of the claim on it, which this window keeps for as long as it is in the list. */
  readonly release: () => void;
  /** The project as it was when people asked for it, while this page has that. */
  state?: ProjectState;
  /** What it was asked to do, until it first runs: after that it goes on from what was kept. */
  fresh?: Omit<Job, "place"> | undefined;
  /** The export that this one is to take the place of. */
  replaces?: Replacing | undefined;
  /** Where it goes, and as what, to open the file again right after a press. */
  target?: unknown;
  kind?: FileKind | undefined;
  /** The file opened again right after people pressed, for when its turn comes. */
  opened?: Promise<GrowingFile | "gone" | "denied" | "taken"> | undefined;
  /** Stops it while it gets ready to go on, before there is an export under way to stop. */
  preparing?: AbortController | undefined;
  /** People just pressed for it to go, and it goes right away: the browser may ask questions. */
  pressed?: boolean | undefined;
  /** Whether it goes in a window of its own; asked where nobody said, as after a reload. */
  ownWindow?: boolean | undefined;
  /** Where a picture of the cover goes, next to the video, while this page has the folder. */
  folder?: LocalFolder | undefined;
  /** What the picture looked like so far, for the check of it once it is done. */
  readonly glimpses: Glimpse[];
  /** What its scenes ran into so far, for the same. */
  readonly troubles: SceneTroubles;
}

/** People paused the export, and it got to a place to go on from. */
class PausedHere extends Error {
  constructor() {
    super("The export was paused");
  }
}

/** A moment of the timeline that did not make it into the video. */
class FrameFailed extends Error {
  readonly index: number;
  readonly seconds: number;
  readonly failure: ExportFailure;

  constructor(index: number, seconds: number, failure: ExportFailure) {
    super(`Frame ${index}: ${failure.reason}`);
    this.index = index;
    this.seconds = seconds;
    this.failure = failure;
  }
}

/** A new encoder after a pause does not encode the way the first one did, so the file cannot go on. */
class ResumeFailed extends Error {
  constructor() {
    super("The encoder changed when the export went on");
  }
}

/** Whether frames of two encoders can be in one track: a track only says once how to decode. */
function sameDecoding(a: VideoDecoderConfig, b: VideoDecoderConfig): boolean {
  if (a.codec !== b.codec || a.codedWidth !== b.codedWidth || a.codedHeight !== b.codedHeight) {
    return false;
  }
  const bytes = ({ description }: VideoDecoderConfig) =>
    description === undefined
      ? new Uint8Array()
      : ArrayBuffer.isView(description)
        ? new Uint8Array(description.buffer, description.byteOffset, description.byteLength)
        : new Uint8Array(description);
  const first = bytes(a);
  const second = bytes(b);
  if (first.length !== second.length) return false;
  for (let at = 0; at < first.length; at += 1) if (first[at] !== second[at]) return false;
  return true;
}

/** The compositor gave something that is not what it was asked for. */
class WrongOutput extends Error {
  constructor(what: string) {
    super(`The compositor gave what was not asked for: ${what}`);
  }
}

/** What is wrong with a chunk from the sandbox, if anything: it gets checked like any input. */
function problemWith(
  chunk: EncodedChunk,
  asked: ReadonlySet<number>,
  codec: string,
): string | undefined {
  const { data, key, timestamp, duration, decoderConfig } = chunk;
  // Its shape and its size are known by now, see `ownChunk`.
  if (data.byteLength === 0) return "data";
  if (typeof key !== "boolean") return "key";
  if (!Number.isFinite(timestamp) || !asked.has(timestamp)) return "timestamp";
  if (!Number.isFinite(duration) || duration < 0) return "duration";
  if (decoderConfig && !decoderConfig.codec.startsWith(codec)) return "codec";
  return undefined;
}

/** What the export kept was cleared while it ran, see `ExportStore.addPiece`. */
const isGone = (error: unknown): boolean =>
  error instanceof DOMException
    ? error.name === "NotFoundError"
    : error instanceof Error && isGone(error.cause);

const isQuotaError = (error: unknown): boolean =>
  error instanceof DOMException
    ? error.name === "QuotaExceededError"
    : error instanceof Error && isQuotaError(error.cause);

const browserStorage = async (): Promise<StorageEstimate | undefined> =>
  (globalThis as { navigator?: Navigator }).navigator?.storage?.estimate?.();

/** Bytes for people. */
export function sizeOf(bytes: number): string {
  const gigabytes = bytes / 1024 ** 3;
  return gigabytes >= 1 ? `${gigabytes.toFixed(1)} GB` : `${Math.ceil(bytes / 1024 ** 2)} MB`;
}

/** The disk of the file people chose is full, which is not the storage of the browser. */
class DiskFull extends Error {}

/** The file did not take what was written. */
class WriteFailed extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
  }
}

/**
 * Exports a timeline as a video file, frame by frame, each one drawn the way a still
 * is: with everything in it, or not at all. It takes the project as it is when it starts. Editing
 * goes on meanwhile and changes nothing about it, and the preview goes on working too.
 */
export class VideoExport {
  readonly #options: VideoExportOptions;
  readonly #emitter = new Emitter();
  #job: VideoJob | undefined;
  #controller: AbortController | undefined;
  /** Something asks about an export, which nothing else may do at the same time. */
  #busy = false;
  readonly #windows: ExportWindows;
  /** Takes the window it goes on in, while it waits for one. */
  #resume: ((opening: Promise<ExportWindow | undefined>) => void) | undefined;
  /** The exports of this window, in line. */
  readonly #queue = new ExportQueue();
  /** What this window holds of each export in its list. */
  readonly #held = new Map<string, Held>();
  /** Over once what the exports before this page kept is in the list. */
  readonly #restored: Promise<void>;
  /** The line goes, one export after the other, until this is over. */
  #pumping: Promise<void> | undefined;
  /** Where the exports in line go, one after the other: a window takes a press to open. */
  #place: ExportWindow | undefined;
  #placeGone = false;
  /** People asked the export that runs to pause. */
  #pauseAsked = false;
  /** Tells the export that waits for its window that people paused it. */
  #onPauseAsked: (() => void) | undefined;
  /** How fast the export that runs goes, without what it waits for. */
  #pace: Pace | undefined;
  /** The run under way, which what it waits for belongs to. */
  #runNow: object | undefined;
  /**
   * What is being written of each export, one write after the other: a change of its place in line
   * reads what is kept and writes it back, and must not undo a place to go on from written meanwhile.
   */
  readonly #writes = new Map<string, Promise<unknown>>();
  /** Exports whose records went: nothing writes them back. Ids are never used again. */
  readonly #removed = new Set<string>();

  constructor(options: VideoExportOptions) {
    this.#options = options;
    // A project that opens may have an export that stopped halfway, after a reload or a crash.
    let shown = options.session.store;
    options.session.subscribe(() => {
      const { store } = options.session;
      if (store === shown) return;
      shown = store;
      if (store) void this.#opened(store);
    });
    const watch = {
      subscribe: (listener: () => void) => {
        const stopJob = this.subscribe(listener);
        const stopQueue = this.#queue.subscribe(listener);
        return () => {
          stopJob();
          stopQueue();
        };
      },
      getSnapshot: () => {
        const job = this.#job;
        return job && { ...job, after: this.#queue.waiting() };
      },
    };
    this.#windows =
      options.windows ??
      pictureInPictureWindows((page) =>
        fillExportWindow(
          page,
          options.t,
          watch,
          () => this.cancel(),
          () => this.pause(),
        ),
      );
    this.#restored = this.#restore();
  }

  subscribe = this.#emitter.subscribe;
  getSnapshot = (): VideoJob | undefined => this.#job;

  /** The exports of this window, as people see them in the list. */
  get queue(): Pick<ExportQueue, "subscribe" | "getSnapshot" | "get" | "ahead" | "waiting"> {
    return this.#queue;
  }

  #set(job: VideoJob | undefined): void {
    this.#job = job;
    this.#emitter.emit();
  }

  /**
   * Stops an export. The one under way cleans up after itself, and says so when it is over. One
   * that is not under way goes from the list with what it kept, as with `remove`.
   */
  cancel(id?: string): void {
    if (id !== undefined && id !== this.#job?.id) {
      void this.remove(id);
      return;
    }
    if (!this.#job || !this.#controller) return;
    this.#set({ ...this.#job, stopping: true });
    this.#controller.abort(new DOMException("Export stopped", "AbortError"));
  }

  /**
   * Pauses an export. One that waits for its turn stays where it is in line, and does not go until
   * people say so. The one under way goes on to the next place to go on from and stops there, which
   * costs nothing of what it did; one whose window was closed goes back to the last one. Then the
   * next in line goes, in the same window.
   */
  pause(id?: string): void {
    const job = this.#job;
    const which = id ?? job?.id;
    if (which === undefined) return;
    const entry = this.#queue.get(which);
    if (entry?.status === "waiting") {
      this.#queue.update(which, { status: "paused", restored: undefined });
      void this.#saveStatus(which, "paused");
      return;
    }
    if (!job || job.id !== which || job.stopping || job.writing || job.pausing) return;
    this.#pauseAsked = true;
    this.#set({ ...job, pausing: true });
    this.#onPauseAsked?.();
  }

  /**
   * Puts an export that is paused, failed or stopped with the page back in line, in the place it
   * had. It goes on from where it was kept. Comes from a button: when it goes right away, the
   * browser may ask about the file and the window, which takes a press just before.
   */
  goOn(id: string): void {
    const entry = this.#queue.get(id);
    if (!entry || entry.status === "running" || entry.status === "done") return;
    this.#letBe(id);
    this.#openNow(id);
    this.#queue.update(id, {
      status: "waiting",
      restored: undefined,
      needsPress: undefined,
      failure: undefined,
    });
    void this.#saveStatus(id, "waiting");
    if (!this.#busy) void this.#pump();
  }

  /** People go on with this one after all: no new export takes its place without asking again. */
  #letBe(id: string): void {
    for (const other of this.#held.values()) {
      if (other.replaces?.saved.id === id) other.replaces = undefined;
    }
  }

  /**
   * The press people just made is used now for what takes one: being let to write its file again.
   * By its turn, when another one runs first, the press is long over.
   */
  #openNow(id: string): void {
    const held = this.#held.get(id);
    if (!held) return;
    // Right away, it goes while the press still counts, and may ask people questions.
    if (!this.#isRunning() && !this.#busy) held.pressed = true;
    if (held.fresh || held.target === undefined || !held.kind) return;
    held.opened = this.#options.folders.reopen(held.target, held.kind).catch(() => "gone" as const);
  }

  /** Same as going on: from where it was kept. What went wrong should be put right by then. */
  retry(id: string): void {
    // A sound that failed stays that way until people ask for it again, which they do with this.
    this.#options.sounds.retryFailed();
    this.goOn(id);
  }

  /** All that are paused or stopped with the page go on, each in its place in line. */
  goOnWithAll(): void {
    for (const entry of this.#queue.getSnapshot()) {
      const stopped =
        entry.status === "paused" ||
        entry.status === "interrupted" ||
        (entry.status === "waiting" && entry.restored);
      if (!stopped) continue;
      this.#letBe(entry.id);
      this.#openNow(entry.id);
      this.#queue.update(entry.id, {
        status: "waiting",
        restored: undefined,
        needsPress: undefined,
      });
      void this.#saveStatus(entry.id, "waiting");
    }
    if (!this.#busy) void this.#pump();
  }

  /**
   * Takes an export out of the list, with what it kept and its file while that is still the empty
   * one it made. The one under way is stopped. A finished one only leaves the list.
   */
  async remove(id: string): Promise<void> {
    if (id === this.#job?.id) {
      this.cancel();
      return;
    }
    const entry = this.#queue.get(id);
    if (!entry) return;
    if (entry.status === "done") {
      this.#queue.remove(id);
      return;
    }
    // One that gets ready to go on, which may wait for the browser to ask about its file, stops
    // there: it does not go on once that is answered.
    this.#held.get(id)?.preparing?.abort();
    const saved = await this.#savedOf(id);
    if (saved) {
      if (await this.#dropEntry(saved, true)) this.#sayEmptyLeft(saved);
    } else {
      // Only in this page: what it would write to goes.
      const fresh = this.#held.get(id)?.fresh;
      if (fresh) await this.#abandon(fresh.file, id);
      this.#forgetEntry(id);
    }
    this.#options.notifications.push(this.#options.t("export.queue.removed"));
  }

  /** The finished ones leave the list. */
  clearDone(): void {
    for (const { id, status } of this.#queue.getSnapshot()) {
      if (status === "done") this.#queue.remove(id);
    }
  }

  /**
   * A project goes away: this window lets go of its exports, so that what they kept goes with it.
   * One under way stops.
   */
  async letGoOfProject(project: string): Promise<void> {
    for (const entry of this.#queue.getSnapshot()) {
      if (entry.project !== project) continue;
      this.#held.get(entry.id)?.preparing?.abort();
      if (entry.id === this.#job?.id) {
        this.cancel();
        // Until it cleaned up after itself: what comes after it in line may go on meanwhile.
        await new Promise<void>((resolve) => {
          const check = () => {
            if (this.#job?.id === entry.id) return;
            stop();
            resolve();
          };
          const stop = this.subscribe(check);
          check();
        });
      }
      this.#forgetEntry(entry.id);
    }
  }

  /**
   * Goes on after its window was closed, in a new one. People have to have pressed something just
   * now, or the browser opens no window: this is for a button.
   */
  resume(): void {
    const go = this.#resume;
    if (!go) return;
    this.#resume = undefined;
    go(this.#windows.supported ? this.#windows.open() : Promise.resolve(undefined));
  }

  /**
   * Asks whether an export of this project that stopped halfway goes on. Over when people decided,
   * and when the export is, if it goes on. It only asks when nothing else is asked right now.
   */
  async offerResume(): Promise<void> {
    const { store } = this.#options.session;
    if (store) await this.#opened(store);
  }

  /** A project opened: what stopped with the page before is offered, and what waits for it goes. */
  async #opened(store: ProjectStore): Promise<void> {
    await this.#offer(store);
    if (this.#options.session.store === store) await this.#pump();
  }

  /** Whether an export, or the questions before one, is under way in this window. */
  get busy(): boolean {
    return this.#isBusy();
  }

  /** Whether exports go one after the other in this window right now. */
  #isRunning(): boolean {
    return this.#job !== undefined || this.#pumping !== undefined;
  }

  /** Whether an export, or the questions before one, is under way in this window. */
  #isBusy(): boolean {
    return this.#busy || this.#isRunning();
  }

  /**
   * What exports kept before this page goes in its list, as it was: in line, paused, failed, or
   * stopped with the page. Nothing of it goes on by itself, because going on takes people pressing a
   * button. Another window that has one keeps it.
   */
  async #restore(): Promise<void> {
    const all = await this.#options.exports.all().catch(() => []);
    for (const saved of all.toSorted((a, b) => orderOf(a) - orderOf(b))) await this.#adopt(saved);
  }

  /**
   * Takes a kept export into the list of this window, unless another window has it. This window
   * keeps the claim on it for as long as it is in the list. Resolves to whether it is in the list.
   */
  async #adopt(saved: SavedExport): Promise<boolean> {
    if (this.#held.has(saved.id)) return true;
    if ((saved.state as SavedState | undefined)?.plan?.version !== 1) return false;
    const release = await this.#options.exports.claim(saved.id);
    if (!release) return false;
    if (this.#held.has(saved.id)) {
      release();
      return true;
    }
    if (isExpired(saved)) {
      await this.#drop(saved, false);
      release();
      return false;
    }
    const { progress, queue, plan } = saved.state as SavedState;
    this.#held.set(saved.id, {
      release,
      target: saved.target,
      kind: plan.kind,
      glimpses: [],
      troubles: new SceneTroubles(plan.range),
    });
    this.#queue.put({
      id: saved.id,
      project: saved.project,
      name: nameOfTarget(saved.target),
      status: statusAfterReload(queue),
      order: orderOf(saved),
      done: progress.frame,
      total: progress.total ?? 0,
      ...(queue?.failure !== undefined && { failure: queue.failure }),
      restored: true,
    });
    return true;
  }

  /** It leaves the list, and this window lets go of it. What it kept is somebody else's business. */
  #forgetEntry(id: string): void {
    this.#held.get(id)?.release();
    this.#held.delete(id);
    this.#queue.remove(id);
  }

  /** What is kept of an export now, if anything. */
  async #savedOf(id: string): Promise<SavedExport | undefined> {
    const all = await this.#options.exports.all().catch(() => []);
    return all.find((saved) => saved.id === id);
  }

  /** Writes what is kept of an export after whatever was being written of it before. */
  #inTurn<T>(id: string, write: () => Promise<T>): Promise<T> {
    const before = this.#writes.get(id) ?? Promise.resolve();
    const now = before.catch(() => {}).then(write);
    const settled = now.catch(() => {});
    this.#writes.set(id, settled);
    void settled.then(() => {
      if (this.#writes.get(id) === settled) this.#writes.delete(id);
    });
    return now;
  }

  /** What an export kept goes, after whatever was being written of it, and is never written again. */
  async #removeKept(id: string): Promise<void> {
    this.#removed.add(id);
    await this.#inTurn(id, () => this.#options.exports.remove(id)).catch((error: unknown) =>
      console.warn("An export stays", error),
    );
  }

  /** Keeps where an export is in line, next to what it did. Losing that costs little. */
  #saveStatus(id: string, status: SavedStatus, failure?: string): Promise<void> {
    return this.#inTurn(id, async () => {
      if (this.#removed.has(id)) return;
      const saved = await this.#savedOf(id);
      if (!saved) return;
      const state = saved.state as SavedState;
      const order = this.#queue.get(id)?.order ?? orderOf(saved);
      const queue: SavedQueue = { status, order, ...(failure !== undefined && { failure }) };
      await this.#options.exports
        .save({ ...saved, savedAt: Date.now(), state: { ...state, queue } })
        .catch((error: unknown) => console.warn("Where an export is in line is not kept", error));
    });
  }

  /**
   * Asks about each export of this project that stopped with the page, and on starting a new one
   * also about each that failed. Returns whether people went on with one or gave it up, as opposed
   * to leaving it for later or there being none.
   */
  async #offer(store: ProjectStore, fromStart = false): Promise<boolean | Replacing> {
    const { exports, dialogs, t } = this.#options;
    await this.#restored;
    if (this.#isBusy()) return false;
    const id = projectKeyOf(store);
    const found = await exports.list(id).catch(() => []);
    // What other windows let go of since this page started is this one's now.
    for (const saved of found.toSorted((a, b) => orderOf(a) - orderOf(b))) {
      await this.#adopt(saved);
    }
    const asked = (saved: SavedExport) => {
      const status = this.#queue.get(saved.id)?.status;
      return status === "interrupted" || (fromStart && status === "failed");
    };
    const waiting = found.filter(asked).toSorted((a, b) => b.savedAt - a.savedAt);
    for (const saved of waiting) {
      if (isExpired(saved)) {
        await this.#dropEntry(saved, false);
        continue;
      }
      await this.#quiet();
      if (this.#options.session.store !== store || this.#isBusy()) return false;
      // It may have gone on, or gone, while another question was open.
      if (!asked(saved)) continue;
      this.#busy = true;
      try {
        const { plan, progress } = saved.state as SavedState;
        const total = this.#totalOf(store.getState(), plan);
        const answer = await dialogs.choose({
          title: t("export.resume.title"),
          message: t("export.resume.message", {
            file: nameOfTarget(saved.target),
            frame: progress.frame,
            total,
            percent: total > 0 ? Math.floor((progress.frame / total) * 100) : 0,
            interpolation: { escapeValue: false },
          }),
          choices: [
            { id: "discard", label: t("export.resume.discard") },
            // People who chose to export may want another one, which then takes its place.
            ...(fromStart ? [{ id: "new", label: t("export.resume.startNew") }] : []),
            { id: "continue", label: t("export.resume.continue"), kind: "primary" },
          ],
        });
        if (answer === "new") return { saved };
        // Going back from there leaves it for the next time.
        if (answer === undefined) return false;
        if (answer === "discard") {
          await this.#discard(saved);
          return true;
        }
        // The line it was in goes on with it, as it would have without the reload.
        for (const entry of this.#queue.getSnapshot()) {
          if (entry.project === id && entry.status === "waiting" && entry.restored) {
            this.#queue.update(entry.id, { restored: undefined });
          }
        }
        this.#queue.update(saved.id, { status: "waiting", restored: undefined });
        const held = this.#held.get(saved.id);
        if (held) held.pressed = true;
        this.#busy = false;
        await this.#pump();
        return true;
      } finally {
        this.#busy = false;
      }
    }
    return false;
  }

  /** Until no dialog is open, which this would take the place of. */
  async #quiet(): Promise<void> {
    const { dialogs } = this.#options;
    if (!dialogs.getSnapshot()) return;
    await new Promise<void>((resolve) => {
      const stop = dialogs.subscribe(() => {
        if (dialogs.getSnapshot()) return;
        stop();
        resolve();
      });
    });
  }

  #totalOf(state: ProjectState, plan: SavedPlan): number {
    const render = planOf(state, plan);
    return render ? framesOf(plan.range, render.scenes.fps).total : 0;
  }

  /** What it kept goes, and its file too when that is still empty. People said so. */
  async #discard(saved: SavedExport): Promise<void> {
    const { notifications, t } = this.#options;
    const left = await this.#dropEntry(saved, true);
    notifications.push(t("export.resume.discarded"));
    if (left) this.#sayEmptyLeft(saved);
  }

  #sayEmptyLeft(saved: SavedExport): void {
    const { notifications, t } = this.#options;
    const name = nameOfTarget(saved.target);
    notifications.push(
      t("export.resume.emptyLeft", { file: name, interpolation: { escapeValue: false } }),
    );
  }

  /** As `#drop`, and the export leaves the list of this window too. */
  async #dropEntry(saved: SavedExport, ask: boolean): Promise<boolean> {
    try {
      return await this.#drop(saved, ask);
    } finally {
      this.#forgetEntry(saved.id);
    }
  }

  /**
   * What an export kept goes, and so does the file it was to write, as long as that is still the
   * empty one it made and no other export goes there: the file only gets written at the end, and a
   * new export may have been told the same place. With `ask` the browser may ask whether the file
   * may go, which takes a press of a button just before. Resolves to whether an empty file stays.
   */
  async #drop(saved: SavedExport, ask: boolean): Promise<boolean> {
    const { folders } = this.#options;
    await this.#removeKept(saved.id);
    const others = await this.#othersThan(saved.id);
    if (!others) return true;
    return folders.dropTarget(saved.target, others, ask).catch(() => true);
  }

  /**
   * Where the other exports kept here go, or undefined when that cannot be read: then nothing may
   * be taken away, since it could be one of theirs.
   */
  async #othersThan(id: string): Promise<readonly unknown[] | undefined> {
    const all = await this.#options.exports.all().catch(() => undefined);
    if (!all) return undefined;
    const kept = all.filter((saved) => saved.id !== id).map(({ target }) => target);
    // Those in line here that did not get to keep anything yet go somewhere too.
    const fresh = [...this.#held]
      .filter(([other, held]) => other !== id && held.fresh)
      .map(([, held]) => held.fresh?.file.target);
    return [...kept, ...fresh];
  }

  /**
   * Takes back what an export of this window wrote, and its file as far as that is still empty and
   * no other export goes there. Resolves to whether everything went.
   */
  async #abandon(file: GrowingFile, id: string): Promise<boolean> {
    // Without the others, the file is as good as theirs: it stays.
    const others = (await this.#othersThan(id)) ?? [file.target];
    return file.abandon(others).then(
      () => true,
      (reason: unknown) => {
        console.warn("An unfinished export stayed behind", reason);
        return false;
      },
    );
  }

  /**
   * What exports that nobody went on with for long kept, on this device, whichever project they
   * are of. Once when the editor starts, so that it is gone whether the project is opened or not.
   */
  async cleanUp(): Promise<void> {
    const { exports, notifications, t } = this.#options;
    await this.#restored;
    const left: string[] = [];
    for (const saved of await exports.all().catch(() => [])) {
      if (!isExpired(saved)) continue;
      if (this.#held.has(saved.id)) {
        if (saved.id === this.#job?.id) continue;
        if (await this.#dropEntry(saved, false)) left.push(nameOfTarget(saved.target));
        continue;
      }
      const release = await exports.claim(saved.id);
      if (!release) continue;
      try {
        if (await this.#drop(saved, false)) left.push(nameOfTarget(saved.target));
      } finally {
        release();
      }
    }
    // Without people pressing something, the browser may not let a page take a file away.
    if (left.length > 0) {
      notifications.push(
        t("export.queue.oldEmptyLeft", {
          files: left.join("、"),
          count: left.length,
          interpolation: { escapeValue: false },
        }),
      );
    }
  }

  /**
   * Goes on with an export that ran before, from what it kept. Without `held.state` it goes on with
   * the project as it is now, which has to be the same as when it started. `pressed` says whether
   * people pressed a button just now, which the browser wants before it lets a page write a file
   * again: without it, it waits for one.
   */
  async #goOn(
    saved: SavedExport,
    held: Held,
    pressed: boolean,
    stopped: AbortSignal,
  ): Promise<void> {
    const { dialogs, folders, t, notifications } = this.#options;
    const state = saved.state as SavedState;
    let plan = state.plan;
    let progress: SavedProgress | undefined = state.progress;
    const name = nameOfTarget(saved.target);
    const plain = { interpolation: { escapeValue: false } };
    const store = this.#openKey() === saved.project ? this.#options.session.store : undefined;
    const before = held.state ?? store?.getState();
    if (!before) return;
    /** It cannot go on as it is, which no press of a button changes. */
    const fail = (reason: string) => {
      this.#queue.update(saved.id, { status: "failed", failure: reason });
      void this.#saveStatus(saved.id, "failed", reason);
      this.#tell(t("export.video.failed"), reason);
    };
    /**
     * It waits for people: the browser only lets a page write the file again right after a press,
     * and a question nobody is there to answer would hold up everything after it in line.
     */
    const waitForPress = (why: "needsPress" | "needsAnswer") => {
      this.#queue.update(saved.id, { status: "paused", needsPress: true });
      void this.#saveStatus(saved.id, "paused");
      notifications.push(t(`export.queue.${why}`, { file: name, ...plain }));
    };
    this.#busy = true;
    try {
      // The file first: the browser asks about it right after the button, which it takes for that.
      const opening = held.opened ?? folders.reopen(saved.target, plan.kind);
      held.opened = undefined;
      let file = await opening.catch(() => "gone" as const);
      if (stopped.aborted) return;
      if (typeof file === "string" && !pressed) {
        waitForPress(file === "denied" ? "needsPress" : "needsAnswer");
        return;
      }
      if (typeof file === "string") {
        const answer = await dialogs.choose({
          title: t("export.resume.goneTitle"),
          message: t(`export.resume.${file}`, {
            file: name,
            ...plain,
          }),
          choices: [
            { id: "discard", label: t("export.resume.discard") },
            { id: "choose", label: t("export.resume.chooseAgain"), kind: "primary" },
          ],
        });
        if (stopped.aborted) return;
        if (answer === "discard") {
          await this.#discard(saved);
          return;
        }
        if (answer !== "choose") return;
        const chosen = await folders.chooseFile(name, plan.kind).catch(() => undefined);
        if (stopped.aborted || !chosen) return;
        file = chosen;
      }
      // The way what is kept was encoded, which the processor may have taken over.
      const keptWay =
        progress?.acceleration === "software" ? inSoftware(plan.encoding) : plan.encoding;
      if (!(await (this.#options.support ?? browserSupport)(keptWay.config))) {
        const encoding = await this.#encodingFor(before, plan);
        if (stopped.aborted) return;
        // The file was asked for as one kind, and the other kind would not open as that.
        if (!encoding || containerOf(encoding.codec) !== containerOf(plan.encoding.codec)) {
          fail(t("export.video.cannotEncode"));
          return;
        }
        notifications.push(t("export.resume.cannotEncode"));
        plan = { ...plan, encoding };
        progress = undefined;
      }
      // What the video is drawn from, and what it is checked against, at the same moment. The project
      // as this page had it when the export started is that already.
      let now = before;
      if (!held.state && store) {
        now = store.getState();
        const snapshot = await snapshotOfFiles(store.exportFiles().files);
        if (stopped.aborted) return;
        if (snapshot !== plan.snapshot) {
          if (!pressed) {
            waitForPress("needsAnswer");
            return;
          }
          const answer = await dialogs.choose({
            title: t("export.resume.changedTitle"),
            message: t("export.resume.changed"),
            choices: [
              { id: "discard", label: t("export.resume.discard") },
              { id: "again", label: t("export.resume.again"), kind: "primary" },
            ],
          });
          if (stopped.aborted) return;
          if (answer !== "again") {
            if (answer === "discard") await this.#discard(saved);
            return;
          }
          const again = this.#planAgain(now, plan);
          if (!again) {
            fail(t("export.resume.planGone"));
            return;
          }
          plan = { ...again, snapshot };
          progress = undefined;
          // It changed again while people were asked. Then this is a new snapshot again.
          if (store.getState() !== now) return;
        }
      }
      const place = await this.#placeHere(held.ownWindow);
      if (stopped.aborted || !place) return;
      // From now on this page knows what it is of, also when the project changes or closes.
      held.state = now;
      this.#busy = false;
      await this.#run(
        { id: saved.id, plan, progress, state: now, project: saved.project, file, place },
        held,
      );
    } finally {
      this.#busy = false;
    }
  }

  /**
   * Asks whether a new export still takes the place of one that got further since people said so.
   * It does not hold up the export: the question waits for whatever is asked now.
   */
  #askReplace(old: SavedExport): void {
    const { dialogs, notifications, t } = this.#options;
    const { progress } = old.state as SavedState;
    void this.#quiet().then(async () => {
      const answer = await dialogs.choose({
        title: t("export.queue.replaceTitle"),
        message: t("export.queue.replaceChanged", {
          file: nameOfTarget(old.target),
          frame: progress.frame,
          interpolation: { escapeValue: false },
        }),
        choices: [{ id: "replace", label: t("export.queue.replace"), kind: "danger" }],
      });
      const entry = this.#queue.get(old.id);
      if (answer !== "replace" || !entry || entry.status === "running") return;
      const now = await this.#savedOf(old.id);
      if (!now) return;
      if (await this.#dropEntry(now, true)) this.#sayEmptyLeft(now);
      notifications.push(t("export.resume.replaced"));
    });
  }

  /** An encoding for the format of a plan, the way the plan wanted it, in this browser. */
  async #encodingFor(state: ProjectState, plan: SavedPlan): Promise<VideoEncoding | undefined> {
    const choice = choiceOf(state, plan);
    if (!choice) return undefined;
    const support = this.#options.support ?? browserSupport;
    return chooseEncoding(shapeOf(choice), bitrateOf(choice), support, await this.#noHardware());
  }

  /**
   * The same export of the project as it is now: the whole timeline is as long as it is now, and a
   * part of it stays where it was. Nothing when what it was of is not there any more.
   */
  #planAgain(state: ProjectState, plan: SavedPlan): SavedPlan | undefined {
    const timeline = state.timelines[plan.timeline];
    const format = state.manifest.formats.find(({ id }) => id === plan.format);
    if (!timeline || !format) return undefined;
    const length = toSeconds(timelineLength(timeline));
    const range =
      plan.range.id === "all"
        ? { ...plan.range, to: length }
        : { ...plan.range, to: Math.min(plan.range.to, length) };
    if (range.to <= range.from) return undefined;
    return { ...plan, range };
  }

  /** What exports that stopped halfway keep on this device, for people to see and clear. */
  async unfinished(): Promise<readonly UnfinishedExport[]> {
    const all = await this.#options.exports.all().catch(() => []);
    return all
      .filter((saved) => (saved.state as SavedState | undefined)?.plan?.version === 1)
      .filter((saved) => !isExpired(saved))
      .map(({ id, project, savedAt, target, state }) => {
        const { progress, queue } = state as SavedState;
        const entry = this.#queue.get(id);
        return {
          id,
          project,
          savedAt,
          name: nameOfTarget(target),
          bytes: progress.bytes ?? 0,
          status: entry?.status ?? statusAfterReload(queue),
          done: progress.frame,
          total: progress.total ?? entry?.total ?? 0,
        };
      })
      .toSorted((a, b) => b.savedAt - a.savedAt);
  }

  /**
   * Takes away what an export that stopped halfway keeps, and its file while that is still empty.
   * It comes from a button, so the browser may ask about the file. False when a window is at it.
   */
  async forget(id: string): Promise<boolean> {
    const { exports } = this.#options;
    const { notifications, t } = this.#options;
    if (this.#held.has(id)) {
      if (id === this.#job?.id) {
        notifications.push(t("export.queue.clearRunning"));
        return false;
      }
      this.#held.get(id)?.preparing?.abort();
      const saved = await this.#savedOf(id);
      if (!saved) this.#forgetEntry(id);
      else if (await this.#dropEntry(saved, true)) this.#sayEmptyLeft(saved);
      return true;
    }
    const release = await exports.claim(id);
    if (!release) {
      notifications.push(t("export.resume.elsewhere"));
      return false;
    }
    try {
      const saved = await this.#savedOf(id);
      if (!saved) return true;
      if (await this.#drop(saved, true)) this.#sayEmptyLeft(saved);
      return true;
    } finally {
      release();
    }
  }

  /**
   * Asks how, and puts the export in line. When none goes yet, it goes right away, and this is over
   * when the line is: when it and whatever came after it are done. Otherwise it is over once the
   * export is in line.
   */
  async start(): Promise<void> {
    const { session, notifications, dialogs, t } = this.#options;
    await this.#restored;
    if (this.#busy) {
      notifications.push(t("export.video.busy"));
      return;
    }
    const { store } = session;
    if (!store) return;
    let replacing: Replacing | undefined;
    if (!this.#isRunning()) {
      // One that stopped halfway comes first: it is what people likely want, and it holds the place.
      const offered = await this.#offer(store, true);
      if (offered === true) return;
      replacing = offered === false ? undefined : offered;
      if (this.#busy) return;
    }
    this.#busy = true;
    let prepared: Prepared | undefined;
    try {
      const setup = await this.#setup(store);
      if (typeof setup === "string") {
        await this.#notice(t("export.video.failed"), t(REFUSALS[setup]));
      } else {
        const request = await dialogs.export({ setup }).finally(() => setup.dispose());
        if (request) {
          this.#options.onAsked?.();
          void setup.keep(request);
          // A window only when this one goes right away: one in line goes in the window of the line.
          prepared = await this.#prepareAsked(store, request, setup.asked);
        }
      }
    } finally {
      this.#busy = false;
    }
    if (!prepared) {
      // People may have put one back in line while they were asked.
      if (!this.#isRunning() && this.#queue.next((entry) => this.#canRun(entry))) {
        await this.#pump();
      }
      return;
    }
    const { job } = prepared;
    if (await this.#enter(prepared, replacing)) {
      await this.#pump();
      return;
    }
    notifications.push(
      t("export.queue.added", {
        file: job.file.name,
        ahead: this.#queue.ahead(job.id),
        interpolation: { escapeValue: false },
      }),
    );
  }

  /** As `#prepare`, for people: what stands in the way is said, and they may go on without room. */
  async #prepareAsked(
    store: ProjectStore,
    request: ExportRequest,
    asked: ProjectState,
  ): Promise<Prepared | undefined> {
    const { t } = this.#options;
    const { timeline, choice, range } = request;
    // Without the loudness of players the sound goes out as it is, and it can clip there.
    const { differences } = this.#options;
    if (!choice.loudness && differences) {
      const query = { timeline, format: choice.format, part: "both", ...stretchOf(range) } as const;
      if (!(await differences.confirm(asked, query, "sound"))) return undefined;
    }
    const prepared = await this.#prepare(store, request, {
      asked,
      withPlace: !this.#isRunning(),
      roomFor: (bytes, free) => this.#askRoom(bytes, free),
    });
    if (typeof prepared !== "string") return prepared;
    // Without room they were asked, and said no.
    if (prepared !== "no-room") {
      await this.#notice(t("export.video.failed"), t(REFUSALS[prepared]));
    }
    return undefined;
  }

  /**
   * Starts an export that nobody is asked about, as AI does, or puts it in line. Resolves to its id
   * in `queue`, or to why it does not go.
   */
  async add(request: ExportRequest): Promise<{ readonly id: string } | ExportRefusal> {
    await this.#restored;
    const { store } = this.#options.session;
    if (!store) return "gone";
    const prepared = await this.#prepare(store, request, {
      asked: store.getState(),
      withPlace: false,
      roomFor: () => Promise.resolve(false),
    });
    if (prepared === undefined) return "no-file";
    if (typeof prepared === "string") return prepared;
    // Nobody pressed anything, so there is no window to open and nobody to ask for one.
    if (await this.#enter(prepared, undefined)) void this.#pump();
    return { id: prepared.job.id };
  }

  /** Puts an export in line. Resolves to whether nothing else goes, so that the line has to start. */
  async #enter(
    { job, release, total, place, ownWindow, folder }: Prepared,
    replacing: Replacing | undefined,
  ): Promise<boolean> {
    this.#held.set(job.id, {
      release,
      state: job.state,
      fresh: job,
      target: job.file.target,
      kind: job.plan.kind,
      ownWindow,
      folder,
      glimpses: [],
      troubles: new SceneTroubles(job.plan.range),
      ...(replacing && { replaces: replacing }),
    });
    const order = this.#queue.nextOrder();
    this.#queue.put({
      id: job.id,
      project: job.project,
      name: job.file.name,
      status: "waiting",
      order,
      done: 0,
      total,
    });
    if (place) this.#usePlace(place);
    if (!this.#isRunning()) return true;
    // It waits for its turn: what it is asked to do is kept now, so that a reload does not lose it.
    await this.#keep(
      job.id,
      job.project,
      job.file.target,
      () => ({ kind: "download", name: job.file.name }),
      {
        plan: job.plan,
        progress: { frame: 0, videoPieces: 0, bytes: 0, total },
        queue: { status: "waiting", order },
      },
    ).catch((error: unknown) => console.warn("An export in line is not kept", error));
    return false;
  }

  /** The exports in line go, one after the other, until none can go. */
  #pump(): Promise<void> {
    this.#pumping ??= this.#drain().finally(() => {
      this.#pumping = undefined;
    });
    return this.#pumping;
  }

  async #drain(): Promise<void> {
    await this.#restored;
    try {
      for (;;) {
        const next = this.#queue.next((entry) => this.#canRun(entry));
        if (!next) break;
        await this.#runEntry(next);
        // Whatever happened to it, it is not in line any more: else it would go again and again.
        if (this.#queue.get(next.id)?.status === "waiting") {
          this.#queue.update(next.id, { status: "paused" });
        }
      }
    } finally {
      this.#closePlace();
    }
  }

  /**
   * Whether it can go now: one from before a reload waits for people, and one this page does not
   * know the project of needs the project open.
   */
  #canRun(entry: QueueEntry): boolean {
    if (entry.restored) return false;
    const held = this.#held.get(entry.id);
    if (!held) return false;
    if (held.state) return true;
    return this.#openKey() === entry.project;
  }

  async #runEntry(entry: QueueEntry): Promise<void> {
    const { id } = entry;
    const held = this.#held.get(id);
    if (!held) {
      this.#queue.remove(id);
      return;
    }
    const pressed = held.pressed === true || isPressed();
    held.pressed = undefined;
    this.#queue.update(id, { status: "running", needsPress: undefined, failure: undefined });
    const preparing = new AbortController();
    held.preparing = preparing;
    try {
      const { fresh } = held;
      if (fresh) {
        held.fresh = undefined;
        const place = await this.#placeHere(held.ownWindow);
        if (preparing.signal.aborted) return;
        if (!place) {
          // People did not want it to go now. It waits for them, with what it was asked to do.
          held.fresh = fresh;
          this.#queue.update(id, { status: "paused" });
          return;
        }
        await this.#run({ ...fresh, place }, held);
        return;
      }
      const saved = await this.#savedOf(id);
      if (!saved) {
        this.#forgetEntry(id);
        return;
      }
      await this.#goOn(saved, held, pressed, preparing.signal);
    } finally {
      held.preparing = undefined;
      // It went back to where it was, as when people went back from a question about it.
      if (this.#queue.get(id)?.status === "running") {
        const back = entry.status === "waiting" ? "paused" : entry.status;
        this.#queue.update(id, { status: back });
        if (back === "paused") void this.#saveStatus(id, "paused");
      }
    }
  }

  /** Where the export whose turn it is goes: where the one before went, while that is there. */
  async #placeHere(ownWindow?: boolean): Promise<ExportWindow | undefined> {
    if (this.#place && !this.#placeGone) return this.#place;
    this.#place = undefined;
    const place = await this.#placeFor(ownWindow);
    if (place) this.#usePlace(place);
    return place;
  }

  #usePlace(place: ExportWindow): void {
    if (this.#place === place) return;
    if (this.#place && this.#place !== place) this.#place.close();
    this.#place = place;
    this.#placeGone = false;
    void place.closed.then(() => {
      if (this.#place === place) this.#placeGone = true;
    });
  }

  #closePlace(): void {
    this.#place?.close();
    this.#place = undefined;
  }

  /** What the dialog of an export of the open timeline starts from, or why there is none. */
  async #setup(store: ProjectStore): Promise<ExportSetup | ExportRefusal> {
    const { timeline, t } = this.#options;
    const { model } = timeline;
    if (!model) return "gone";
    const ranges = rangesOf(timeline);
    if (ranges.length === 0) return "empty-timeline";
    const asked = store.getState();
    const support = this.#options.support ?? browserSupport;
    const noHardware = await this.#noHardware();
    const project = projectKeyOf(store);
    const settings = new ExportSettings(this.#options.settings);
    const choice = await settings.choiceFor(project, asked.manifest.formats);
    const first = firstChoice(asked.manifest.formats);
    if (!choice || !first) return "gone";
    const encodes = (each: ExportChoice) =>
      chooseEncoding(shapeOf(each), bitrateOf(each), support, noHardware);
    // Some size too large for it is said in the dialog. Not even the project as it is: nothing is.
    if (!(await encodes(choice)) && !(await encodes({ ...first, quality: "small" }))) {
      return "cannot-encode";
    }
    const taken = await this.takenNames(store);
    const folderKept = await this.#options.folders.exportFolder?.load();
    const missing = await missingIn(asked, model.id, this.#options.projects.media(project));
    return ExportSetup.start({
      state: asked,
      timeline: model.id,
      seconds: Math.min(frameSeconds(timeline.shownFrame, model.rate), model.duration),
      rate: model.rate,
      editor: timeline,
      ranges,
      choice,
      taken,
      audible: isAudible(asked, model.id),
      captioned: hasCaptions(asked, model.id),
      cardFailed: noHardware.size > 0,
      waiting: this.#isRunning() ? this.#queue.waiting() + 1 : 0,
      windows: this.#windows.supported,
      project,
      settings,
      presets: await settings.presets(),
      encodingOf: (each, retryCard) =>
        chooseEncoding(shapeOf(each), bitrateOf(each), support, retryCard ? new Set() : noHardware),
      soundOf: (container) =>
        chooseSoundEncoding(container, this.#options.soundSupport ?? browserSoundSupport),
      compositor: (plan, use, onTrouble) => {
        const base = exportCompositorOptions(this.#options, asked, project, plan);
        return new ExportCompositor({ ...base, unseen: use, heard: earsFor(onTrouble) });
      },
      projectFolder: this.#options.projectFolder?.(),
      folder: folderKept ? this.#options.localFolders?.fromKept(folderKept) : undefined,
      places: this.places(),
      chooseFolder: () => this.#chooseFolder(),
      chooseImage: this.#options.chooseImage,
      issues: (range, format) => [
        ...missing
          .filter(({ start, end }) => start < range.to && end > range.from)
          .map(({ layer, start, failure }): SetupIssue => ({
            severity: "error",
            text: describeFailure(t, failure, asked, timeline),
            go: () => {
              timeline.goTo(Math.round(Math.max(start, range.from) * model.rate.fps));
              timeline.selectOnly(layer);
            },
          })),
        ...(this.#options.issues?.(asked, {
          timeline: model.id,
          format,
          part: "both",
          ...stretchOf(range),
        }) ?? []),
      ],
      goTo: (seconds) => timeline.goTo(Math.round(seconds * model.rate.fps)),
      t,
    });
  }

  /** What people chose last for the exports of a project, which the next one starts from. */
  choiceFor(store: ProjectStore): Promise<ExportChoice | undefined> {
    const settings = new ExportSettings(this.#options.settings);
    return settings.choiceFor(projectKeyOf(store), store.getState().manifest.formats);
  }

  /**
   * A small picture of a moment, as an export of a version of the project has it before any fit; it
   * belongs to whoever gets it. Nothing where there is none.
   */
  async picture(
    state: ProjectState,
    timeline: string,
    format: string,
    seconds: number,
    side: number,
  ): Promise<ImageBitmap | undefined> {
    const { store } = this.#options.session;
    const plan = buildRenderPlan(state, timeline, { format });
    if (!store || !plan) return undefined;
    const compositor = new ExportCompositor({
      ...exportCompositorOptions(this.#options, state, projectKeyOf(store), smallPlan(plan, side)),
      unseen: "export-asked",
    });
    try {
      return await compositor.still(seconds);
    } catch {
      return undefined;
    } finally {
      compositor.dispose();
    }
  }

  /** Names that other exports of a project have, so that a new one does not suggest the same. */
  async takenNames(store: ProjectStore): Promise<ReadonlySet<string>> {
    const project = projectKeyOf(store);
    const kept = await this.#options.exports.list(project).catch(() => []);
    const taken = new Set(kept.map(({ target }) => stemOf(nameOfTarget(target))));
    for (const entry of this.#queue.getSnapshot()) {
      if (entry.project === project) taken.add(stemOf(entry.name));
    }
    return taken;
  }

  /** The folder of the open project, where it is one. */
  folderOfProject(): LocalFolder | undefined {
    return this.#options.projectFolder?.();
  }

  /** Where an export can go here, the one that goes without a question first. */
  places(): readonly PlaceId[] {
    const { folders, projectFolder, localFolders } = this.#options;
    const inFolders = folders.fileIn !== undefined;
    return [
      ...(inFolders && projectFolder?.() ? (["project"] as const) : []),
      ...(inFolders && localFolders ? (["folder"] as const) : []),
      // Before "ask": the button exports, without another dialog of the browser after it.
      ...(folders.downloadFile || folders.savesInBrowser ? (["download"] as const) : []),
      ...(folders.savesInBrowser ? [] : (["ask"] as const)),
    ];
  }

  /** People choose a folder for their exports, which is there again the next time. */
  async #chooseFolder(): Promise<LocalFolder | undefined> {
    const { localFolders, folders } = this.#options;
    const chosen = await localFolders?.choose().catch((error: unknown) => {
      if (!(error instanceof Error && error.name === "AbortError")) console.warn(error);
      return undefined;
    });
    const kept = chosen && localFolders?.keep(chosen);
    if (kept !== undefined) await folders.exportFolder?.save(kept);
    return chosen;
  }

  /**
   * Gets ready what somebody decided on: how it is encoded, the file it goes to, and what it is of.
   * Resolves to a refusal where it cannot go, and to undefined when people changed their minds.
   */
  async #prepare(
    store: ProjectStore,
    request: ExportRequest,
    how: {
      /** The project as it was when somebody decided. */
      readonly asked: ProjectState;
      readonly withPlace: boolean;
      /** The room looks short: whether to go on. */
      readonly roomFor: (bytes: number, free: number) => Promise<boolean>;
    },
  ): Promise<Prepared | ExportRefusal | undefined> {
    const { t, exports } = this.#options;
    const { choice, range, timeline, place: where } = request;
    const { asked } = how;
    const format = formatOfChoice(asked.manifest.formats, choice);
    const base = format && buildRenderPlan(asked, timeline, { format: format.id });
    if (!base) return "gone";
    const { fps } = planOfOutput(base, choice).scenes;
    const { total } = framesOf(range, fps);
    if (total === 0) return "empty";
    if (request.retryCard) await this.#forgetHardwareFailed();
    const support = this.#options.support ?? browserSupport;
    const encoding = await chooseEncoding(
      shapeOf(choice),
      bitrateOf(choice),
      support,
      await this.#noHardware(),
    );
    if (!encoding) return "cannot-encode-size";
    const container = containerOf(encoding.codec);
    const sound = isAudible(asked, timeline)
      ? await chooseSoundEncoding(container, this.#options.soundSupport ?? browserSoundSupport)
      : undefined;
    const bytes =
      ((encoding.config.bitrate ?? 0) + (sound?.config.bitrate ?? 0)) *
      ((range.to - range.from) / 8);
    const short = await this.#shortOf(bytes, where);
    if (short && !(await how.roomFor(short.needed, short.free))) return "no-room";
    const kind: FileKind = {
      description: t(`export.video.kind.${container}`),
      mime: `video/${container}`,
      extension: container,
    };
    // This has to come right after people pressed the button: the browser may ask where it goes.
    let file: GrowingFile | undefined;
    try {
      file = await this.#fileFor(request, `${request.name}.${container}`, kind);
    } catch (error) {
      console.warn("No file to export to", error);
      return "no-file";
    }
    if (!file) return undefined;
    let place: ExportWindow | undefined;
    if (how.withPlace) {
      place = await this.#placeHere(request.ownWindow);
      if (!place) {
        await this.#abandon(file, "");
        return undefined;
      }
    }
    // What the video is drawn from and what it is known by, at one moment: people may have changed
    // the project while they chose.
    const state = store.getState();
    const snapshot = await snapshotOfFiles(store.exportFiles().files);
    const { format: _, width, height, fps: rate, fit } = choice;
    const plan: SavedPlan = {
      version: 1,
      snapshot,
      timeline,
      format: format.id,
      output: { format: format.id, width, height, fps: rate, fit },
      range,
      quality: choice.quality,
      kind,
      encoding,
      sound,
      loudness: choice.loudness,
      ...(request.cover && { cover: request.cover }),
      ...(request.cover && request.coverFile && { coverFile: true }),
      ...(request.captions && { captions: request.captions }),
      ...(file.kind === "file" &&
        request.folder && { folder: folderName(where, request.folder.name) }),
    };
    const id = `export-${crypto.randomUUID()}`;
    const release = await exports.claim(id);
    if (!release) {
      await this.#abandon(file, "");
      if (place && !this.#isRunning()) this.#closePlace();
      return "no-file";
    }
    return {
      job: { id, plan, progress: undefined, state, project: projectKeyOf(store), file },
      place,
      release,
      total,
      ownWindow: request.ownWindow,
      folder: request.folder,
    };
  }

  /** The file an export goes to, which people may be asked for. Undefined when they changed their minds. */
  async #fileFor(
    { place, folder }: Pick<ExportRequest, "place" | "folder">,
    name: string,
    kind: FileKind,
  ): Promise<GrowingFile | undefined> {
    const { folders } = this.#options;
    if (folder && folders.fileIn && (place === "project" || place === "folder")) {
      // Right after people pressed the button, the browser asks about a folder of an earlier visit.
      if ((await folder.requestAccess()) !== "granted") throw new Error("The folder is closed");
      return folders.fileIn(folder, place === "project" ? [EXPORTS_FOLDER] : [], name, kind);
    }
    if (place === "download" && folders.downloadFile) return folders.downloadFile(name, kind);
    return folders.chooseFile(name, kind);
  }

  /**
   * What an export keeps while it runs is about as large as the video itself, and twice that for a
   * download: how much it needs and how much this device has, where that looks short. The estimate
   * of a browser is only that.
   */
  async #shortOf(
    bytes: number,
    place: PlaceId,
  ): Promise<{ readonly needed: number; readonly free: number } | undefined> {
    const estimate = await (this.#options.storage ?? browserStorage)().catch(() => undefined);
    if (!estimate?.quota) return undefined;
    const free = estimate.quota - (estimate.usage ?? 0);
    // A download is put together in the storage of the browser too, next to what the export keeps.
    const copies = this.#options.folders.savesInBrowser || place === "download" ? 2 : 1;
    const needed = bytes * copies * ROOM_MARGIN;
    return free >= needed ? undefined : { needed, free };
  }

  async #askRoom(needed: number, free: number): Promise<boolean> {
    const { dialogs, t } = this.#options;
    const answer = await dialogs.choose({
      title: t("export.storage.title"),
      message: t("export.storage.short", { needed: sizeOf(needed), free: sizeOf(free) }),
      choices: [{ id: "go", label: t("export.storage.anyway") }],
    });
    return answer === "go";
  }

  async #run(job: Job, held: Held): Promise<void> {
    const { t, notifications } = this.#options;
    const exports = this.#options.exports;
    const { id, state, project, file, plan: saved } = job;
    let place = job.place;
    const timelineId = saved.timeline;
    const plan = planOf(state, saved);
    if (!plan) return;
    const { range } = saved;
    const frames = framesOf(range, plan.scenes.fps);
    const { total } = frames;
    // The file says what the project says, or the export stops where it would not.
    const heard = saved.sound ? buildAudioPlan(state, timelineId) : undefined;
    const notDone = transitionsNotDone(plan, heard);
    const controller = new AbortController();
    const { signal } = controller;
    this.#controller = controller;
    this.#pauseAsked = false;
    const resumed = job.progress;
    const order = this.#queue.get(id)?.order ?? this.#queue.nextOrder();
    this.#pace = new Pace(performance.now(), resumed?.frame ?? 0);
    /** This run of it: what an earlier one still says when it is over goes nowhere. */
    const run = {};
    this.#runNow = run;
    this.#set({
      id,
      name: file.name,
      done: resumed?.frame ?? 0,
      total,
      stopping: false,
      place: place.kind,
      paused: false,
    });
    let compositor: VideoCompositor | undefined;
    let soundTrack: SoundTrackEncoder | undefined;
    let written: Promise<void> = Promise.resolve();
    let unwritten = 0;
    let writeFailed: WriteFailed | undefined;
    // A place to go on from was encoded by the processor after the graphics card failed: it goes on
    // that way, or it would not fit what is there.
    let used =
      job.progress?.acceleration === "software" ? inSoftware(saved.encoding) : saved.encoding;
    /** The disk does not keep up, and frames would pile up in memory. */
    const behind = () => unwritten > MAX_UNWRITTEN;
    /** Files of the project being read for the compositor, which the picture waits for. */
    let reading = 0;
    let readingSaid: ReturnType<typeof setTimeout> | undefined;
    const openCompositor = (where: ExportWindow): VideoCompositor => {
      const base = exportCompositorOptions(this.#options, state, project, plan);
      const options = {
        ...base,
        document: where.document,
        heard: earsFor((layer, trouble) => {
          const { seconds } = frames.at(Math.min(index, total - 1));
          held.troubles.note(plan, layer, trouble, seconds);
        }),
        media: (hash: string) => {
          reading += 1;
          // Only a read that takes a while gets said, or the status would flicker with every file.
          readingSaid ??= setTimeout(() => {
            readingSaid = undefined;
            if (reading > 0) this.#flag(run, "readingMedia", true);
          }, READING_SAID_AFTER_MS);
          return base.media(hash).finally(() => {
            reading -= 1;
            if (reading > 0) return;
            clearTimeout(readingSaid);
            readingSaid = undefined;
            this.#flag(run, "readingMedia", false);
          });
        },
      };
      return this.#options.compositor?.(options) ?? new ExportCompositor(options);
    };
    /** A page that is not on the screen may not get drawn, and then the export waits for it. */
    const watchHidden = (where: ExportWindow) => {
      const page = where.document;
      const update = () => this.#flag(run, "hidden", page.visibilityState === "hidden");
      page.addEventListener?.("visibilitychange", update);
      update();
      return () => {
        page.removeEventListener?.("visibilitychange", update);
        this.#flag(run, "hidden", false);
      };
    };
    let unwatch = watchHidden(place);
    let index = resumed?.frame ?? 0;
    let videoChunks = index;
    let bytes = resumed?.bytes ?? 0;
    /** By how much the sound gets louder, once it was measured. */
    let gain = resumed?.gain;
    /** Measures the sound as it goes into the file. */
    let meter: MeterPort | undefined;
    let decoding = resumed?.decoderConfig;
    let soundDecoding: AudioDecoderConfig | undefined;
    let changed = false;
    /** Something came back that is not what was asked for. */
    let wrong: string | undefined;
    /** Timestamps of frames asked for, whose chunks have not come yet. */
    const asked = new Set<number>();
    /**
     * The first frames of a new encoder showed that it does not go on with what was there, so it
     * started over: once for each way of encoding, which the graphics card failing can change.
     */
    let startedOverWith: VideoEncoding["acceleration"] | undefined;
    /**
     * An encoder is on its way out. What it still gives comes before the next one has started, and
     * belongs to frames that are asked for again: counting it would put them in the file twice.
     */
    let replacing = false;
    const fps = plan.scenes.fps.num / plan.scenes.fps.den;
    /** Every so many frames the picture gets looked at, for what is wrong with it once it is done. */
    const glimpseEvery = Math.max(Math.round(GLIMPSE_SECONDS * fps), 1);
    const { glimpses } = held;
    /** The picture goes on from an earlier frame: what it looked like after that comes again. */
    const forgetGlimpses = (from: number) => {
      const { seconds } = frames.at(from);
      const kept = glimpses.filter((each) => each.seconds < seconds - FRAME_TOLERANCE);
      glimpses.splice(0, glimpses.length, ...kept);
    };
    forgetGlimpses(index);
    const video = new PieceWriter(exports, id, "video", resumed?.videoPieces ?? 0);
    const sound = new PieceWriter(exports, id, "sound");
    const keep = (work: () => Promise<void>) => {
      unwritten += 1;
      written = written
        .then(() => (writeFailed ? undefined : work()))
        .catch((error: unknown) => {
          writeFailed ??= new WriteFailed(error);
        })
        .finally(() => {
          unwritten -= 1;
        });
    };
    let target = file.target;
    /**
     * The export people chose to do again with this one. It goes once this one has a place to go
     * on from of its own: until then, what that one did is all there is.
     */
    const dropReplaced = async () => {
      const old = held.replaces;
      if (!old) return;
      held.replaces = undefined;
      const now = await this.#savedOf(old.saved.id);
      if (!now) return;
      const before = (old.saved.state as SavedState).progress;
      const after = (now.state as SavedState).progress;
      if (before.frame === after.frame && before.videoPieces === after.videoPieces) {
        if (await this.#dropEntry(now, false)) this.#sayEmptyLeft(now);
        notifications.push(t("export.resume.replaced"));
        return;
      }
      // It got further since people said this one takes its place: that was not what they saw.
      this.#askReplace(now);
    };
    /** How many of the bytes are of the picture, which can go back to the last place kept. */
    let videoBytes = 0;
    /** The last place kept, which an encoder that broke goes back to. */
    let kept = { frame: index, videoPieces: video.nextSeq, videoBytes, decoding };
    /** The same, as it is on the disk. */
    let keptProgress: SavedProgress = {
      frame: index,
      videoPieces: video.nextSeq,
      bytes,
      ...(decoding && { decoderConfig: decoding }),
      acceleration: used.acceleration,
      total,
    };
    const keepState = (queue: SavedQueue, progress = keptProgress) =>
      this.#keep(
        id,
        project,
        target,
        () => {
          target = { kind: "download", name: file.name };
          return target;
        },
        { plan: saved, progress, queue },
      );
    const checkpoint = async (frame: number) => {
      const progress: SavedProgress = {
        frame,
        videoPieces: video.nextSeq,
        bytes,
        ...(decoding && { decoderConfig: decoding }),
        acceleration: used.acceleration,
        total,
        ...(gain !== undefined && { gain }),
      };
      await keepState({ status: "running", order }, progress);
      // Only what is on the disk counts as kept: a place that did not get there is not one.
      keptProgress = progress;
      held.target = target;
      kept = { frame, videoPieces: video.nextSeq, videoBytes, decoding };
      this.#queue.update(id, { done: frame, total });
    };
    /** Where the encoder now in use started, and what it is to be done about it. */
    let encoderStart = index;
    let next: "compositor" | "encoder" | undefined = "compositor";
    let triedSoftware = used.acceleration === "software";
    try {
      // What came after the last place to go on from is not to be trusted, and the sound is
      // quick to make again, so that it never has a seam. Doing it again after a failure leaves
      // no more on the disk than doing it once.
      await exports.dropPieces(id, "video", video.nextSeq);
      await exports.dropPieces(id, "sound", 0);
      await checkpoint(index);
      // An encoder may leave out how long a frame is, which would make the last one last no time.
      const frameMicros = Math.round((1e6 * plan.scenes.fps.den) / plan.scenes.fps.num);
      const prefix = used.config.codec.slice(0, 4);
      const bitrate = (saved.encoding.config.bitrate ?? 0) + (saved.sound?.config.bitrate ?? 0);
      const maxBytes =
        ((bitrate * (range.to - range.from)) / 8) * MAX_BYTES_FACTOR + MAX_BYTES_EXTRA;
      const onChunk = (chunk: EncodedChunk) => {
        if (replacing) return;
        // What comes out of the sandbox is checked like anything that comes from outside.
        const problem = problemWith(chunk, asked, prefix);
        if (problem) {
          wrong ??= problem;
          return;
        }
        asked.delete(chunk.timestamp);
        if (chunk.decoderConfig) {
          decoding ??= chunk.decoderConfig;
          if (!sameDecoding(decoding, chunk.decoderConfig)) changed = true;
        }
        if (changed) return;
        videoChunks += 1;
        bytes += chunk.data.byteLength;
        videoBytes += chunk.data.byteLength;
        const frame: EncodedFrame = {
          data: new Uint8Array(chunk.data),
          key: chunk.key,
          timestamp: chunk.timestamp / 1e6,
          duration: (chunk.duration || frameMicros) / 1e6,
        };
        keep(() => video.add(frame));
        if (bytes > maxBytes) wrong ??= "size";
      };
      const onWrong = (what: string) => {
        if (!replacing) wrong ??= what;
      };
      /** Why the sound of the project is not there, as where on the timeline that is. */
      const soundFailed = (error: unknown): unknown => {
        if (!(error instanceof SoundFailed || error instanceof SoundNotMade)) return error;
        const failed = error.sound;
        const at = Math.max(failed.start, range.from);
        const where = Math.floor((at - range.from) * fps + FRAME_TOLERANCE);
        return new FrameFailed(where, at, failureOfAny(error));
      };
      if (saved.sound) {
        const mixPlan = buildMixPlan(state, timelineId);
        const encoding = saved.sound;
        const media = this.#options.projects.media(project);
        const source = madeSoundSource({
          state,
          timeline: timelineId,
          project,
          media,
          sounds: this.#options.sounds,
          signal,
          making: (busy) => this.#flag(run, "makingSound", busy),
        });
        const mixerOf = (of: MixPlan) =>
          this.#options.mixer?.(of, source) ??
          workerMixer(of, { fileOf: (hash) => media.get(hash), source });
        const meterOf = () =>
          (this.#options.meter ?? workerMeter)({
            rate: MIX_SAMPLE_RATE,
            channels: MIX_CHANNELS,
            seconds: range.to - range.from,
          });
        if (saved.loudness && gain === undefined) {
          let pass = 0;
          const measure = async (of: MixPlan) => {
            pass += 1;
            const measuring = mixerOf(of);
            const first = meterOf();
            const tell = (done: number) => this.#measuring(run, { done, pass });
            try {
              return await untilAborted(measureMix(measuring, first, range, signal, tell), signal);
            } finally {
              measuring.close?.();
              first.close();
            }
          };
          try {
            ({ gain } = await fitLoudness(mixPlan, measure));
          } catch (error) {
            throw soundFailed(error);
          } finally {
            this.#measuring(run, undefined);
          }
        }
        const mixer = mixerOf(gain === undefined ? mixPlan : exportedMix(mixPlan, gain));
        const hears = (meter = meterOf());
        const metered: PieceMixer = {
          mix: async (from, length) => {
            const piece = await mixer.mix(from, length);
            hears.push(
              Array.from({ length: MIX_CHANNELS }, (_, channel) =>
                piece
                  .getChannelData(Math.min(channel, piece.numberOfChannels - 1))
                  .subarray(0, length),
              ),
            );
            return piece;
          },
          close: () => mixer.close?.(),
        };
        soundTrack = new SoundTrackEncoder(
          metered,
          range,
          encoding,
          (frame, decoderConfig) => {
            soundDecoding ??= decoderConfig;
            bytes += frame.data.byteLength;
            if (bytes > maxBytes) wrong ??= "size";
            keep(() => sound.add(frame));
          },
          this.#options.soundEncoder,
        );
      }
      const hear = async (seconds: number) => {
        const track = soundTrack;
        if (!track) return;
        try {
          const goal = Math.min(seconds, range.to - range.from);
          // After a reload the sound starts over, which takes a while: people should see that.
          while (goal - track.seconds > CATCH_UP_SECONDS) {
            this.#catchingUp(run, track.seconds, goal);
            await untilAborted(track.until(track.seconds + CATCH_UP_SECONDS), signal);
          }
          await untilAborted(track.until(goal), signal);
          this.#catchingUp(run, undefined, 0);
        } catch (error) {
          throw soundFailed(error);
        }
      };
      const segment = frames.segment;
      /** The first frame of a new encoder, which has to be a key frame. */
      let restartAt: number | undefined = index;
      for (;;) {
        try {
          if (next === "compositor") {
            compositor?.dispose();
            compositor = openCompositor(place);
          }
          const current = compositor as VideoCompositor;
          if (next) {
            next = undefined;
            asked.clear();
            encoderStart = index;
            restartAt = index;
            used = await this.#startEncoder(current, used, onChunk, onWrong, signal);
            replacing = false;
          }
          for (; index < total; index += 1) {
            if (writeFailed) throw writeFailed;
            if (wrong) throw new WrongOutput(wrong);
            if (changed) throw new ResumeFailed();
            if (index % segment === 0 && index !== restartAt) {
              // Everything before this frame is on the disk, and this is where it goes on from.
              await untilAborted(current.flushEncoding(), signal);
              await untilAborted(written, signal);
              await video.flush();
              if (writeFailed) throw writeFailed;
              if (changed) throw new ResumeFailed();
              if (wrong) throw new WrongOutput(wrong);
              // A frame for each frame, and none more.
              if (videoChunks !== index) throw new WrongOutput("count");
              await checkpoint(index);
              await dropReplaced();
              // A place to go on from is where a pause costs nothing.
              if (this.#pauseAsked) throw new PausedHere();
            }
            const planned = frames.at(index);
            const frame: FrameToEncode = {
              ...planned,
              ...(index === restartAt && { keyFrame: true }),
              // The last one too, which is what people see when it is over.
              ...((index % glimpseEvery === 0 || index === total - 1) && { glimpse: true }),
            };
            const otherwise = notDone.find((span) => showsAt(span, frame.seconds));
            if (otherwise) throw new FrameFailed(index, frame.seconds, notDoneFailure(otherwise));
            await hear(frame.timestamp / 1e6 + SOUND_LEAD_SECONDS);
            asked.add(frame.timestamp);
            const seen = await untilAborted(current.encodeFrame(frame), signal).catch(
              (error: unknown) => {
                if (error instanceof StillFailed) {
                  throw new FrameFailed(index, frame.seconds, error.failure);
                }
                throw error;
              },
            );
            if (seen) glimpses.push({ seconds: frame.seconds, ...seen });
            while (behind()) await untilAborted(written, signal);
            this.#progress(index + 1, total);
          }
          await untilAborted(current.finishEncoding(), signal);
          if (changed) throw new ResumeFailed();
          if (wrong) throw new WrongOutput(wrong);
          await untilAborted(written, signal);
          if (videoChunks !== total) throw new WrongOutput("count");
          break;
        } catch (error) {
          if (signal.aborted || error instanceof PausedHere) throw error;
          replacing = true;
          const again = startedOverWith !== used.acceleration;
          if (error instanceof ResumeFailed && again && videoChunks === encoderStart) {
            // A new encoder that encodes another way: what was there cannot go on with this.
            notifications.push(t("export.resume.encoderChanged"));
            await untilAborted(written, signal);
            // Once the pieces go, what was kept before is no place to go on from any more.
            keptProgress = { frame: 0, videoPieces: 0, bytes: 0, total };
            await exports.dropPieces(id, "video", 0);
            video.rewind(0);
            changed = false;
            decoding = undefined;
            index = 0;
            videoChunks = 0;
            bytes = 0;
            videoBytes = 0;
            startedOverWith = used.acceleration;
            forgetGlimpses(0);
            await checkpoint(0);
            this.#pace.restart(performance.now(), 0);
            next = "encoder";
            continue;
          }
          const encoderBroke =
            (error instanceof FrameFailed || error instanceof StillFailed) &&
            error.failure.reason === "encoder";
          if (encoderBroke && !triedSoftware) {
            // A graphics card that said it encodes and then does not: the processor does. It may
            // have taken frames and given some back before it said so, so it all goes back to the
            // last place kept, as after a reload. This device does not get to try it again.
            console.warn("The graphics card does not encode, the processor does", error);
            triedSoftware = true;
            void this.#noteHardwareFailed(used.codec);
            used = inSoftware(used);
            await untilAborted(written, signal);
            if (writeFailed) throw writeFailed;
            await exports.dropPieces(id, "video", kept.videoPieces);
            video.rewind(kept.videoPieces);
            bytes -= videoBytes - kept.videoBytes;
            ({ videoBytes, decoding } = kept);
            index = kept.frame;
            videoChunks = kept.frame;
            forgetGlimpses(index);
            this.#pace.restart(performance.now(), index);
            next = "encoder";
            continue;
          }
          if (!(error instanceof WindowClosed)) throw error;
          // What the encoder had not given out yet went with the window. It starts over there.
          compositor?.dispose();
          await untilAborted(written, signal);
          index = videoChunks;
          forgetGlimpses(index);
          unwatch();
          place = await this.#pause(signal, index, total);
          this.#usePlace(place);
          unwatch = watchHidden(place);
          this.#pace.restart(performance.now(), index);
          next = "compositor";
        }
      }
      await hear(Infinity);
      await untilAborted(soundTrack?.finish() ?? Promise.resolve(), signal);
      await untilAborted(written, signal);
      await video.flush();
      await sound.flush();
      if (writeFailed) throw writeFailed;
      await checkpoint(total);
      await dropReplaced();
      const measured = await meter?.result(false).catch(() => undefined);
      const cover = await untilAborted(this.#coverOf(saved, compositor), signal);
      compositor?.dispose();
      const fileBytes = await this.#writeFile(file, {
        id,
        saved,
        fps,
        total,
        title: state.manifest.name,
        cover: cover?.picture,
        decoding,
        soundDecoding,
        signal,
      });
      await this.#removeKept(id);
      const size = outputSize(plan);
      const seconds = total / fps;
      const result: ExportResult = {
        file: file.name,
        path: saved.folder ? `${saved.folder}/${file.name}` : file.name,
        kind: file.kind,
        bytes: fileBytes,
        ...size,
        fps,
        seconds,
        from: range.from,
        timeline: timelineId,
        codec: used.codec,
        ...(saved.sound && { soundCodec: saved.sound.codec }),
        ...(measured?.integrated !== undefined && { loudness: measured.integrated }),
        ...(measured && Number.isFinite(measured.truePeak) && { truePeak: measured.truePeak }),
        issues: [
          ...held.troubles.issues,
          ...outputIssues({
            range,
            glimpses,
            ...(measured && { sound: soundOf(measured) }),
            target: TARGET_LOUDNESS,
          }),
        ].toSorted((a, b) => a.from - b.from),
        ...(file.read && { read: file.read }),
      };
      if (cover && saved.coverFile)
        await this.#saveCover(cover.picture, file.name, held.folder, saved);
      const captions = saved.captions?.file && captionFileOf(state, timelineId, range);
      if (captions) await this.#saveCaptions(captions, file.name, held.folder, saved);
      this.#queue.update(id, { status: "done", done: total, total, result });
      this.#held.get(id)?.release();
      this.#held.delete(id);
      this.#options.onDone?.(result);
      const done = file.kind === "download" ? "export.video.doneDownload" : "export.video.done";
      notifications.push(t(done, { file: file.name, interpolation: { escapeValue: false } }));
    } catch (error) {
      compositor?.dispose();
      soundTrack?.close();
      this.#set(undefined);
      if (signal.aborted) {
        // People said stop: nothing of it stays.
        await this.#removeKept(id);
        const cleaned = await this.#abandon(file, id);
        this.#forgetEntry(id);
        await this.#stopped(error, true, cleaned, file, { state, project }, range);
      } else if (error instanceof PausedHere) {
        // Everything up to here is on the disk, and it goes on from here when people say so.
        const stays = await keepState({ status: "paused", order }).then(
          () => true,
          (reason: unknown) => {
            console.warn("A paused export is not kept as paused", reason);
            return false;
          },
        );
        this.#queue.update(id, { status: "paused", done: keptProgress.frame, total });
        notifications.push(
          t(stays ? "export.queue.paused" : "export.queue.pausedNotKept", {
            file: file.name,
            frame: keptProgress.frame,
            total,
            interpolation: { escapeValue: false },
          }),
        );
      } else if (isGone(error)) {
        // Somebody cleared what it kept while it ran: there is nothing to go on from. What a last
        // place to go on from wrote again goes too.
        await this.#removeKept(id);
        const cleaned = await this.#abandon(file, id);
        this.#forgetEntry(id);
        await this.#stopped(error, false, cleaned, file, { state, project }, range, false);
      } else {
        // What it got to stays in the list, failed, as far as there is a place to go on from: once
        // what went wrong is put right, a retry goes on from there. Without one it starts over,
        // with the same choices and the same file.
        const reason = this.#reasonOf(error, file, { state, project }, range);
        // The one this was to take the place of stays as it is: this one is no better now.
        held.replaces = undefined;
        const failed = await keepState({ status: "failed", order, failure: reason }).then(
          () => true,
          () => false,
        );
        if (failed) {
          this.#queue.update(id, {
            status: "failed",
            failure: reason,
            done: keptProgress.frame,
            total,
          });
          this.#sayFailed(
            reason,
            keptProgress.frame > 0 ? "export.video.kept" : "export.video.retry",
          );
        } else if (keptProgress.frame > 0) {
          // Not even that can be kept, as when the storage of the browser is full. The last place
          // to go on from is on the disk as it was, and stays: here it is failed, and after a
          // reload it is one that stopped with the page, which goes on from there just the same.
          this.#queue.update(id, {
            status: "failed",
            failure: reason,
            done: keptProgress.frame,
            total,
          });
          this.#sayFailed(reason, "export.video.kept");
        } else {
          // Nothing to go on from, and nothing that says it failed: nothing stays.
          await this.#removeKept(id);
          const cleaned = await this.#abandon(file, id);
          this.#forgetEntry(id);
          await this.#stopped(error, false, cleaned, file, { state, project }, range, false);
        }
      }
    } finally {
      compositor?.dispose();
      meter?.close();
      clearTimeout(readingSaid);
      unwatch();
      this.#resume = undefined;
      this.#onPauseAsked = undefined;
      this.#pauseAsked = false;
      this.#controller = undefined;
      this.#pace = undefined;
      this.#runNow = undefined;
      this.#set(undefined);
    }
  }

  /** What the export waits for, or not any more. Waiting does not count for how long it takes. */
  #flag(run: object, name: "makingSound" | "readingMedia" | "hidden", on: boolean): void {
    if (this.#runNow !== run) return;
    this.#pace?.wait(name, on, performance.now());
    const job = this.#job;
    if (!job || (job[name] ?? false) === on) return;
    if (on) this.#set({ ...job, [name]: true });
    else {
      const { [name]: _, ...rest } = job;
      this.#set(rest);
    }
  }

  /** The sound gets measured, and nothing is encoded meanwhile, so that does not count. */
  #measuring(run: object, measuring: VideoJob["measuring"]): void {
    if (this.#runNow !== run) return;
    this.#pace?.wait("measuring", measuring !== undefined, performance.now());
    const job = this.#job;
    if (!job) return;
    const { measuring: _, ...rest } = job;
    this.#set(measuring === undefined ? rest : { ...rest, measuring });
  }

  /**
   * The picture that stands for the video, if people want one. A moment that cannot be drawn is no
   * reason to lose the video: it goes without, and that is said.
   */
  async #coverOf(
    { cover }: SavedPlan,
    compositor: VideoCompositor | undefined,
  ): Promise<{ readonly picture: CoverPicture } | undefined> {
    if (!cover) return undefined;
    const make = this.#options.cover ?? coverPicture;
    try {
      if (cover.kind === "image") return { picture: await make(cover.image) };
      const image = await compositor?.still(cover.seconds);
      return image && { picture: await make(image) };
    } catch (error) {
      console.warn("No cover", error);
      this.#options.notifications.push(this.#options.t("export.cover.failed"));
      return undefined;
    }
  }

  /** The cover as a picture of its own: next to the video, or in the downloads. */
  async #saveCover(
    { data, mimeType }: CoverPicture,
    video: string,
    folder: LocalFolder | undefined,
    plan: SavedPlan,
  ): Promise<void> {
    const extension = mimeType === "image/png" ? "png" : "jpg";
    const description = this.#options.t("export.cover.kind");
    const picture = new Blob([new Uint8Array(data)], { type: mimeType });
    const kind = { description, mime: mimeType, extension };
    await this.#saveBeside(picture, video, kind, folder, plan);
  }

  /** The captions as subtitles: next to the video, or in the downloads. */
  async #saveCaptions(
    text: string,
    video: string,
    folder: LocalFolder | undefined,
    plan: SavedPlan,
  ): Promise<void> {
    const description = this.#options.t("export.captions.kind");
    const kind = { description, mime: "application/x-subrip", extension: "srt" };
    await this.#saveBeside(new Blob([text], { type: kind.mime }), video, kind, folder, plan);
  }

  /** Something that belongs to a video, under the same name. */
  async #saveBeside(
    content: Blob,
    video: string,
    kind: FileKind,
    folder: LocalFolder | undefined,
    { folder: path }: SavedPlan,
  ): Promise<void> {
    const { folders } = this.#options;
    const within = path?.endsWith(`/${EXPORTS_FOLDER}`) ? [EXPORTS_FOLDER] : [];
    const place = { folders, folder: path === undefined ? undefined : folder, path: within };
    await savePicture(place, content, `${stemOf(video)}.${kind.extension}`, kind);
  }

  #catchingUp(run: object, done: number | undefined, total: number): void {
    if (this.#runNow !== run) return;
    this.#pace?.wait("catchingUp", done !== undefined, performance.now());
    const job = this.#job;
    if (!job) return;
    if (done === undefined) {
      if (job.catchingUp !== undefined) {
        const { catchingUp: _, ...rest } = job;
        this.#set(rest);
      }
      return;
    }
    this.#set({ ...job, catchingUp: total > 0 ? Math.min(done / total, 1) : 0 });
  }

  /**
   * Keeps where it got. A browser that cannot keep the file people chose gets a download instead,
   * after a reload, which people should know before that happens.
   */
  async #keep(
    id: string,
    project: string,
    target: unknown,
    instead: () => unknown,
    state: SavedState,
  ): Promise<void> {
    const { exports, notifications, t } = this.#options;
    await this.#inTurn(id, async () => {
      // Writing it again would bring back what people, or a window, took away.
      if (this.#removed.has(id)) {
        throw new DOMException("The export is not kept any more", "NotFoundError");
      }
      const saved = { id, project, savedAt: Date.now(), state };
      try {
        await exports.save({ ...saved, target });
      } catch (error) {
        if (!(error instanceof DOMException && error.name === "DataCloneError")) throw error;
        const download = instead();
        await exports.save({ ...saved, target: download });
        notifications.push(t("export.resume.noKeeping"));
      }
    });
  }

  /**
   * Puts what was kept into the file people chose, which is where it first gets written. Resolves to
   * how large it got.
   */
  async #writeFile(
    file: GrowingFile,
    of: {
      readonly id: string;
      readonly saved: SavedPlan;
      readonly fps: number;
      readonly total: number;
      readonly title: string;
      readonly cover: CoverPicture | undefined;
      readonly decoding: VideoDecoderConfig | undefined;
      readonly soundDecoding: AudioDecoderConfig | undefined;
      readonly signal: AbortSignal;
    },
  ): Promise<number> {
    const { id, saved, fps, total, title, cover, decoding, soundDecoding, signal } = of;
    const job = this.#job;
    if (job) this.#set({ ...job, writing: true });
    const makeWriter = this.#options.writer ?? ((sink, o) => VideoFileWriter.start(sink, o));
    const { sound, range } = saved;
    const options: VideoFileOptions = {
      codec: saved.encoding.codec,
      frameRate: fps,
      title,
      ...(cover && { cover }),
      ...(sound && { sound: sound.codec }),
      most: { frames: total, sounds: sound ? packetsOf(range.to - range.from, sound.codec) : 0 },
    };
    let bytes = 0;
    let isFull = false;
    /** Browsers say it with the same error as for their own storage, where a download waits. */
    const toDisk = async (work: () => Promise<void>) => {
      try {
        await work();
      } catch (error) {
        isFull ||= file.kind === "file" && isQuotaError(error);
        throw error;
      }
    };
    const sink: ByteSink = {
      write: async (data, position) => {
        await toDisk(() => file.write(data, position));
        bytes = Math.max(bytes, position + data.byteLength);
      },
    };
    const writer = await makeWriter(sink, options).catch((error: unknown) => {
      throw new WriteFailed(error);
    });
    let firstPicture = true;
    let firstSound = true;
    let written = 0;
    let shown = 0;
    try {
      await writeTracks(this.#options.exports, id, {
        add: (frame) => {
          const config = firstPicture ? decoding : undefined;
          firstPicture = false;
          signal.throwIfAborted();
          written += 1;
          // A long video takes a while to write: each percent of it shows.
          const percent = Math.floor((written / total) * 100);
          if (percent > shown && this.#job?.writing) {
            shown = percent;
            this.#set({ ...this.#job, written: percent / 100 });
          }
          return writer.add(frame, config);
        },
        addSound: (frame) => {
          const config = firstSound ? soundDecoding : undefined;
          firstSound = false;
          signal.throwIfAborted();
          return writer.addSound(frame, config);
        },
      });
      await writer.finish();
      await toDisk(() => file.finish());
      return bytes;
    } catch (error) {
      await writer.cancel().catch(() => {});
      if (signal.aborted) throw error;
      throw isFull ? new DiskFull() : new WriteFailed(error);
    }
  }

  /**
   * Where it goes: a window of its own where there can be one, which takes people pressing. Where
   * somebody decided about that already, nothing is asked again: without a window it goes here.
   */
  async #placeFor(ownWindow: boolean | undefined): Promise<ExportWindow | undefined> {
    const { dialogs, t } = this.#options;
    const windows = this.#windows;
    if (!windows.supported || ownWindow === false) return thisPage();
    if (windows.canOpenNow()) {
      const opened = await windows.open();
      if (opened) return opened;
    }
    if (ownWindow === true) return thisPage();
    const answer = await dialogs.choose({
      title: t("export.window.askTitle"),
      message: t("export.window.ask"),
      choices: [
        { id: "page", label: t("export.window.stay") },
        { id: "window", label: t("export.window.open"), kind: "primary" },
      ],
    });
    if (answer === undefined) return undefined;
    if (answer === "page") return thisPage();
    return (await windows.open()) ?? thisPage();
  }

  /**
   * Waits for people to say it goes on, after its window was closed. People pausing it then goes
   * back to the last place to go on from, which takes nothing that would not be done again anyway.
   */
  #pause(signal: AbortSignal, done: number, total: number): Promise<ExportWindow> {
    const { notifications, t } = this.#options;
    const job = this.#job;
    if (job) {
      const { id, name, stopping, place } = job;
      this.#set({ id, name, done, total, stopping, place, paused: true });
    }
    notifications.push(t("export.window.paused"));
    return new Promise((resolve, reject) => {
      const stop = () => reject(signal.reason);
      signal.addEventListener("abort", stop, { once: true });
      const paused = () => {
        signal.removeEventListener("abort", stop);
        this.#resume = undefined;
        reject(new PausedHere());
      };
      if (this.#pauseAsked) paused();
      this.#onPauseAsked = paused;
      this.#resume = (opening) => {
        this.#onPauseAsked = undefined;
        void opening.then((opened) => {
          signal.removeEventListener("abort", stop);
          const place = opened ?? thisPage();
          const now = this.#job;
          if (now) this.#set({ ...now, paused: false, place: place.kind });
          resolve(place);
        });
      };
    });
  }

  /** A graphics card can say it encodes and then not start. The processor is slower and there. */
  async #startEncoder(
    compositor: VideoCompositor,
    encoding: VideoEncoding,
    onChunk: (chunk: EncodedChunk) => void,
    onWrong: (what: string) => void,
    signal: AbortSignal,
  ): Promise<VideoEncoding> {
    try {
      await untilAborted(compositor.startEncoding(encoding.config, onChunk, onWrong), signal);
      return encoding;
    } catch (error) {
      // Only the encoder failing says something about the graphics card: a window that went away
      // or a compositor that stopped answering does not, and the processor would not help.
      const encoder = error instanceof StillFailed && error.failure.reason === "encoder";
      if (signal.aborted || !encoder || encoding.acceleration !== "hardware") throw error;
      console.warn("The graphics card does not encode, the processor does", error);
      void this.#noteHardwareFailed(encoding.codec);
      const software = inSoftware(encoding);
      if (!(await (this.#options.support ?? browserSupport)(software.config))) throw error;
      await untilAborted(compositor.startEncoding(software.config, onChunk, onWrong), signal);
      return software;
    }
  }

  #progress(done: number, total: number): void {
    const job = this.#job;
    if (!job) return;
    const remainingMs = this.#pace?.remainingMs(
      performance.now(),
      done,
      total,
      ESTIMATE_AFTER_FRAMES,
    );
    this.#set({
      ...job,
      done,
      total,
      ...(remainingMs !== undefined && { remainingMs }),
    });
  }

  async #stopped(
    error: unknown,
    cancelled: boolean,
    cleaned: boolean,
    file: GrowingFile,
    of: Pick<Job, "state" | "project">,
    range: ExportRange,
    kept = false,
  ): Promise<void> {
    const { t, notifications } = this.#options;
    const plain = { interpolation: { escapeValue: false } };
    const left = cleaned ? "" : t("export.video.leftBehind", { file: file.name, ...plain });
    if (cancelled) {
      if (cleaned) notifications.push(t("export.video.cancelled"));
      else this.#tell(t("export.video.cancelled"), left);
      return;
    }
    const message = this.#reasonOf(error, file, of, range);
    const after = kept ? t("export.video.kept") : left;
    this.#tell(t("export.video.failed"), `${message}${after}`);
  }

  /** Says that it failed, and what people can do: the export stays in the list. */
  #sayFailed(reason: string, after: "export.video.kept" | "export.video.retry"): void {
    const { t } = this.#options;
    this.#tell(t("export.video.failed"), `${reason}${t(after)}`);
  }

  /**
   * Shows a notice without holding up the line: the next export goes meanwhile. It waits for a
   * question that is open, such as the one for the next export, instead of taking its place.
   */
  #tell(title: string, message: string): void {
    void this.#quiet().then(() => this.#notice(title, message));
  }

  /** What went wrong, for people. A frame that failed is where the timeline goes. */
  #reasonOf(
    error: unknown,
    file: GrowingFile,
    of: Pick<Job, "state" | "project">,
    range: ExportRange,
  ): string {
    const { state } = of;
    const { t, timeline } = this.#options;
    const plain = { interpolation: { escapeValue: false } };
    if (error instanceof DiskFull) return t("export.video.diskFull", { file: file.name, ...plain });
    // Wherever the storage of the browser said so: a piece, a place to go on from, the start.
    if (isQuotaError(error)) {
      console.warn("Export stopped", error);
      return t("export.storage.full");
    }
    if (isGone(error)) {
      console.warn("Export stopped", error);
      return t("export.video.notKept");
    }
    if (error instanceof FrameFailed) {
      const at = this.#locate(error, range, of.project);
      const reason = describeFailure(t, error.failure, state, timeline);
      return t("export.video.failedAt", { frame: error.index + 1, at, reason, ...plain });
    }
    if (error instanceof ResumeFailed) return t("export.window.resumeFailed");
    if (error instanceof WrongOutput) {
      console.warn("Export stopped", error);
      return t("export.video.wrongOutput");
    }
    if (error instanceof WriteFailed) {
      console.warn("Export stopped", error.cause);
      return t("export.video.writeFailed", { file: file.name, error: error.message, ...plain });
    }
    console.warn("Export stopped", error);
    return describeFailure(t, failureOf(error), state, timeline);
  }

  /** What this browser keeps the open project by, see `projectKeyOf`. */
  #openKey(): string | undefined {
    const { store } = this.#options.session;
    return store && projectKeyOf(store);
  }

  /** Takes people to where it went wrong: the playhead goes there, and the clip gets selected. */
  #locate({ seconds, failure }: FrameFailed, range: ExportRange, project: string): string {
    const { timeline } = this.#options;
    const { model } = timeline;
    // An export of another project than the one that is open has nowhere to take people.
    if (!model || this.#openKey() !== project) return "";
    const frame = Math.floor(Math.min(seconds, range.to) * model.rate.fps + FRAME_TOLERANCE);
    timeline.goTo(frame);
    if ("layer" in failure && model.boxes.has(failure.layer)) timeline.selectOnly(failure.layer);
    return formatTimecode(frame, model.rate);
  }

  async #notice(title: string, message: string): Promise<void> {
    await this.#options.dialogs.confirm({
      title,
      message,
      confirm: this.#options.t("dialog.close"),
      noticeOnly: true,
    });
  }

  /**
   * The codecs the graphics card failed at here lately, with when, which are encoded with the
   * processor for a while: for the settings to say, see `retryHardware`.
   */
  hardwareFailed(): Promise<ReadonlyMap<VideoCodecName, number>> {
    return this.#hardwareFailures();
  }

  /** The graphics card is tried again at every codec with the next export. */
  retryHardware(): Promise<void> {
    return this.#forgetHardwareFailed();
  }

  /** When the graphics card failed at each codec, as far as that is recent. */
  async #hardwareFailures(): Promise<Map<VideoCodecName, number>> {
    const saved = await this.#options.settings.load(HARDWARE_KEY).catch(() => undefined);
    const failed = (saved as { version?: unknown; failed?: unknown } | undefined)?.failed;
    const found = new Map<VideoCodecName, number>();
    if (typeof failed !== "object" || failed === null) return found;
    const now = Date.now();
    for (const [codec, at] of Object.entries(failed)) {
      if (!VIDEO_CODECS.has(codec) || typeof at !== "number") continue;
      if (now - at < HARDWARE_MEMORY_MS) found.set(codec as VideoCodecName, at);
    }
    return found;
  }

  /** Codecs to encode with the processor, because the graphics card failed at them here. */
  async #noHardware(): Promise<ReadonlySet<VideoCodecName>> {
    return new Set((await this.#hardwareFailures()).keys());
  }

  async #forgetHardwareFailed(): Promise<void> {
    await this.#options.settings.save(HARDWARE_KEY, { version: 1, failed: {} }).catch(() => {});
  }

  async #noteHardwareFailed(codec: VideoCodecName): Promise<void> {
    const failed = await this.#hardwareFailures();
    failed.set(codec, Date.now());
    await this.#options.settings
      .save(HARDWARE_KEY, { version: 1, failed: Object.fromEntries(failed) })
      .catch(() => {});
  }
}

const VIDEO_CODECS: ReadonlySet<string> = new Set<VideoCodecName>(["avc", "vp9", "av1"]);

/** An export that stopped, which people chose to do again with a new one. */
interface Replacing {
  readonly saved: SavedExport;
}

/** Why an export does not go, before it started. */
export type ExportRefusal =
  /** The timeline or the format is not there any more. */
  | "gone"
  | "empty-timeline"
  /** The range has no frame. */
  | "empty"
  /** This browser encodes no video at all, or none of this size. */
  | "cannot-encode"
  | "cannot-encode-size"
  /** The storage of the browser has no room for what it keeps while it runs. */
  | "no-room"
  | "no-file";

/** What people are told of a refusal. */
const REFUSALS = {
  gone: "export.resume.planGone",
  "empty-timeline": "export.emptyTimeline",
  empty: "export.video.empty",
  "cannot-encode": "export.video.cannotEncode",
  "cannot-encode-size": "export.video.cannotEncodeFormat",
  "no-room": "export.storage.full",
  "no-file": "export.video.noFile",
} as const satisfies Record<ExportRefusal, string>;

/** The output of a plan: what was chosen, or the format as it is in what was kept before. */
function choiceOf(state: ProjectState, plan: SavedPlan): ExportChoice | undefined {
  const format = state.manifest.formats.find(({ id }) => id === plan.format);
  if (!format) return undefined;
  const { quality, loudness = false, output } = plan;
  const { width, height, fps } = format;
  return { fit: "crop", width, height, fps, ...output, format: format.id, quality, loudness };
}

/** The plan an export is drawn from, wherever it is worked out: at the start, or going on. */
function planOf(state: ProjectState, saved: SavedPlan): RenderPlan | undefined {
  const plan = captionedPlan(state, saved.timeline, saved.format, saved.captions);
  return plan && saved.output ? planOfOutput(plan, saved.output) : plan;
}

const isAudible = (state: ProjectState, timeline: string): boolean =>
  !new SoundMixer(buildMixPlan(state, timeline), { fileOf: async () => undefined }).silent;

const stretchOf = ({ from, to }: ExportRange) => ({ from, to });

/** The name of a file without its ending. */
const stemOf = (name: string): string => name.replace(/\.[^.]*$/u, "");

const folderName = (place: PlaceId, folder: string): string =>
  place === "project" ? `${folder}/${EXPORTS_FOLDER}` : folder;

/** What people chose for an export, before it is in line. */
interface Prepared {
  readonly job: Omit<Job, "place">;
  /** Where it goes, when it goes right away. */
  readonly place: ExportWindow | undefined;
  /** The claim on it, which this window keeps while it is in the list. */
  readonly release: () => void;
  readonly total: number;
  readonly ownWindow: boolean;
  readonly folder: LocalFolder | undefined;
}

/** The most pieces the sound of so many seconds comes in: 1024 samples each, or 20 ms. */
const packetsOf = (seconds: number, codec: SoundEncoding["codec"]): number =>
  Math.ceil((seconds * MIX_SAMPLE_RATE) / (codec === "aac" ? 1024 : 960)) + 16;

/** Its place in line. What was kept before there was a line goes by when it was kept. */
const orderOf = ({ savedAt, state }: SavedExport): number =>
  (state as SavedState | undefined)?.queue?.order ?? savedAt;

/** Whether people pressed something just now, which the browser wants before some questions. */
const isPressed = (): boolean =>
  (globalThis as { navigator?: Navigator }).navigator?.userActivation?.isActive === true;

const isExpired = ({ savedAt }: SavedExport) => Date.now() - savedAt > KEEP_UNFINISHED_MS;

/** What a target was called when it was made, for people. */
function nameOfTarget(target: unknown): string {
  const known = target as { readonly name?: string; readonly handle?: { readonly name?: string } };
  return known.handle?.name ?? known.name ?? "";
}

/**
 * What a project is, as text, in a few bytes: two of them that read the same are the same. An
 * export that goes on after a reload only does that with the project it started with.
 */
export const snapshotOf = (store: ProjectStore): Promise<string> =>
  snapshotOfFiles(store.exportFiles().files);

export async function snapshotOfFiles(files: ReadonlyMap<string, string>): Promise<string> {
  const text = [...files]
    .toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([path, content]) => `${path}\u0000${content}`)
    .join("\u0000");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
