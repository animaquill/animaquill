import {
  LONGEST_LOOP_SECONDS,
  TakePeaks,
  TakeTape,
  decodeTake,
  encodeTake,
  firstFrame,
  loopDelay,
  peakOf,
  takeFile,
  takeFrames,
  type TakeBlock,
} from "@animaquill/audio";
import type { ClipState, CommandCall, ProjectStore } from "@animaquill/core";
import type { SavedTake, TakeStore } from "@animaquill/host";
import { formatTime, newId, parseTime, toSeconds } from "@animaquill/schema";
import { frameSeconds, frameTime } from "../timeline/frames.ts";
import type { TimelineEditor } from "../timeline/editor.ts";
import type { Row } from "../timeline/model.ts";
import { Emitter } from "../workbench/emitter.ts";
import type { NotificationOptions } from "../workbench/notifications.ts";
import { LevelWatch, SILENT_READING, type LevelReading } from "./level.ts";
import {
  microphoneProblem,
  type Microphone,
  type MicrophoneDevice,
  type MicrophoneProblem,
  type OpenMicrophone,
} from "./microphone.ts";
import { newVoiceName, rowFor, wantedRow } from "./place.ts";
import { MOST_ADJUST, type VoicePreferences } from "./settings.ts";

const COUNT_FROM = 3;
/** How often what was recorded goes to the disk: this much a power cut can take. */
const PIECE_SECONDS = 0.5;
/** How much is kept from before it starts: sound can come in earlier than the picture shows. */
const BEFORE_SECONDS = 1;
/** How long to wait for the end of what was said, which comes in after people stop. */
const TAIL_MS = 1500;
/** Shorter than this nobody said anything: people started and stopped by mistake. */
const SHORTEST_SECONDS = 0.3;
/** From this length on, what people threw away can be had back. */
const WORTH_KEEPING_SECONDS = 5;
const CHIRPS = 5;
const CHIRPS_APART_SECONDS = 0.31;

export type VoicePhase = "idle" | "countdown" | "recording" | "saving";

export interface VoiceSnapshot {
  /** The bar shows. */
  readonly open: boolean;
  readonly mic: "off" | "asking" | "ready" | MicrophoneProblem;
  /** The microphone that is open, as the browser names it to this site. */
  readonly device: string;
  readonly devices: readonly MicrophoneDevice[];
  readonly phase: VoicePhase;
  /** Seconds left before it starts, while it counts down. */
  readonly count: number;
  /** The track people chose for voices, or a new one; nothing while they leave it to the editor. */
  readonly chosen: string | "new" | undefined;
  /** What was recorded last is still as it went on the timeline, so that it can be done over. */
  readonly canRetake: boolean;
  /** Finding out how late sound comes in, and how that went last time. */
  readonly delay: "unknown" | "measuring" | "measured" | "unheard";
}

/** What is being recorded, as the timeline shows it: from where to where, and on which row. */
export interface LiveTake {
  /** Timeline seconds. */
  readonly from: number;
  readonly to: number;
  /** Nothing is a new track. */
  readonly row: Row | undefined;
  readonly peaks: Uint8Array;
}

/** What is said to people, in their words. */
export interface VoiceMessages {
  /** What a track for voices is called. */
  trackName(): string;
  fileName(startedAt: number): string;
  notify(message: string, options?: NotificationOptions): number;
  dismiss(id: number): void;
  found(seconds: number): string;
  dropped(seconds: number): string;
  notPlaced(seconds: number): string;
  /** There are more of them, of which the latest is as long as this. */
  several(count: number, seconds: number): string;
  readonly noRoom: string;
  readonly unplugged: string;
  readonly putBack: string;
  readonly putBackLatest: string;
  readonly throwAway: string;
  readonly throwAwayAll: string;
}

export interface VoiceParts {
  readonly session: {
    readonly store: ProjectStore | undefined;
    subscribe(listener: () => void): () => void;
    trySave(): Promise<boolean>;
  };
  readonly timeline: TimelineEditor;
  readonly media: {
    keepTake(
      file: File,
      peaks: Uint8Array,
    ): Promise<{ readonly id: string; readonly add: CommandCall } | undefined>;
  };
  /** Missing where this place cannot keep voices, which is where nothing can be recorded. */
  readonly takes: TakeStore | undefined;
  readonly preferences: VoicePreferences;
  readonly messages: VoiceMessages;
  readonly projectKeyOf: (store: ProjectStore) => string;
  readonly devices: () => Promise<readonly MicrophoneDevice[]>;
}

/** What is kept with a take, to put it where it belongs later, see `SavedTake`. */
interface TakeState {
  readonly timeline: string;
  /** The moment it starts at, as projects have it. */
  readonly from: string;
  /** Samples per second. */
  readonly rate: number;
  readonly track?: string;
  /** The asset it became: with that in the project, nothing is left to do. */
  readonly asset?: string;
}

/** A voice that is on the disk and not on the timeline, for people to say what becomes of it. */
interface Waiting {
  readonly saved: SavedTake;
  readonly seconds: number;
  readonly why: "found" | "dropped" | "notPlaced";
  /** Once all that will get on the disk is there. */
  readonly ready?: Promise<unknown>;
  /** Lets other windows have it. */
  readonly release: () => void;
}

/** Where a voice went on the timeline. */
interface Placed {
  readonly clip: string;
  /** What the clip was like then. */
  readonly as: ClipState | undefined;
  readonly to: number;
}

function stateOf({ state }: SavedTake): TakeState | undefined {
  const { timeline, from, rate } = (state ?? {}) as Partial<TakeState>;
  return typeof timeline === "string" && typeof from === "string" && typeof rate === "number"
    ? (state as TakeState)
    : undefined;
}

/** A voice that is being recorded, from its first sample to its place on the timeline. */
class Take {
  readonly id = newId("take");
  readonly startedAt = Date.now();
  readonly store: ProjectStore;
  readonly project: string;
  readonly tape: TakeTape;
  readonly peaks: TakePeaks;
  /** The frame of the timeline it starts at. */
  readonly from: number;
  readonly state: TakeState;
  /** The track it goes on, where nothing is in the way. Nothing is a new one. */
  track: string | undefined;
  /** When playing began, on its clock; not known until the first picture. */
  since: number | undefined;
  /** Nothing more comes of it: people threw it away. */
  isDropped = false;
  #letGo: (() => void) | undefined;
  /** What did not get on the disk any more. */
  readonly unwritten: Blob[] = [];
  writing: Promise<void>;
  isFull = false;
  #pending: Float32Array[] = [];
  #pendingFrames = 0;
  #seq = 0;
  readonly #takes: TakeStore;
  readonly #onFull: () => void;

  constructor(
    takes: TakeStore,
    store: ProjectStore,
    project: string,
    from: number,
    state: TakeState,
    onFull: () => void,
  ) {
    this.#takes = takes;
    this.store = store;
    this.project = project;
    this.from = from;
    this.state = state;
    this.track = state.track;
    this.tape = new TakeTape(Math.round(BEFORE_SECONDS * state.rate));
    this.peaks = new TakePeaks(state.rate);
    this.#onFull = onFull;
    // Its own before anybody can find it, so that no other window takes it for one left behind.
    this.writing = takes.claim(this.id).then(async (release) => {
      this.#letGo = release;
      await this.save();
    });
    this.writing = this.writing.catch((error: unknown) => this.#failed(error));
  }

  get seconds(): number {
    return this.tape.frames / this.state.rate;
  }

  /** Lets other windows have it. */
  readonly release = (): void => this.#letGo?.();

  /** What is kept of it, as it is now. */
  saved(): SavedTake {
    const { id, project, startedAt, track } = this;
    const { track: _track, ...rest } = this.state;
    const state: TakeState = { ...rest, ...(track !== undefined && { track }) };
    return { id, project, startedAt, state };
  }

  save(): Promise<void> {
    return this.#takes.save(this.saved());
  }

  #failed(error: unknown): void {
    if (this.isDropped || this.isFull) return;
    console.warn("A recorded voice could not be written", error);
    this.isFull = true;
    this.#onFull();
  }

  add(pieces: readonly Float32Array[]): void {
    for (const piece of pieces) {
      this.peaks.add(piece);
      this.#pending.push(piece);
      this.#pendingFrames += piece.length;
    }
    if (this.#pendingFrames >= PIECE_SECONDS * this.state.rate) this.flush();
  }

  /** Sends what came in to the disk. */
  flush(): void {
    if (this.#pendingFrames === 0) return;
    const samples = new Float32Array(this.#pendingFrames);
    let at = 0;
    for (const piece of this.#pending) {
      samples.set(piece, at);
      at += piece.length;
    }
    this.#pending = [];
    this.#pendingFrames = 0;
    const data = new Blob([encodeTake(samples)]);
    const seq = this.#seq;
    this.#seq += 1;
    this.writing = this.writing.then(async () => {
      if (this.isDropped) return;
      // Nothing goes after what is missing: a hole would move all that follows.
      if (this.isFull) {
        this.unwritten.push(data);
        return;
      }
      try {
        await this.#takes.addPiece(this.id, seq, data);
      } catch (error) {
        this.unwritten.push(data);
        this.#failed(error);
      }
    });
  }
}

/**
 * Records people's voice while the timeline plays, and puts it on the timeline: from where the
 * playhead was, as long as they spoke, over the picture they saw then. It is on the disk while they
 * speak, and what a page left behind is offered the next time its project opens.
 *
 * It starts and stops with the timeline: whatever stops playing stops recording.
 */
export class VoiceRecorder {
  readonly #parts: VoiceParts;
  readonly #emitter = new Emitter();
  readonly #live = new Emitter();
  #snapshot: VoiceSnapshot = {
    open: false,
    mic: "off",
    device: "",
    devices: [],
    phase: "idle",
    count: 0,
    chosen: undefined,
    canRetake: false,
    delay: "unknown",
  };
  #open: OpenMicrophone | undefined;
  #microphone: Microphone | undefined;
  /** Counts what was asked for: only the last answer counts. */
  #asked = 0;
  #watch = new LevelWatch();
  #reading: LevelReading = SILENT_READING;
  #counting: ReturnType<typeof setTimeout> | undefined;
  #take: Take | undefined;
  /** What came in just now: a voice can start a moment before people see the timeline play. */
  #recent: TakeBlock[] = [];
  /** Where the last one went, for doing it over, and for going back with the undo. */
  #last: (Placed & { readonly from: number }) | undefined;
  #tailDone: (() => void) | undefined;
  #loop: TakeBlock[] | undefined;
  #store: ProjectStore | undefined;
  /** What did not get on the disk any more, by take: with that it is whole as long as we are here. */
  readonly #unwritten = new Map<string, readonly Blob[]>();
  /** What people have not said yet what to do with, the latest at the end. */
  #waiting: Waiting[] = [];
  /** The one notice about all of that. */
  #notice: number | undefined;

  constructor(parts: VoiceParts) {
    this.#parts = parts;
    this.#store = parts.session.store;
    parts.session.subscribe(() => this.#followSession());
    parts.timeline.subscribe(() => {
      if (this.#snapshot.phase === "recording" && !parts.timeline.getSnapshot().playing)
        void this.#finish();
      this.#followLast();
    });
    parts.timeline.setPlayKey(() => {
      if (this.#snapshot.phase !== "countdown") return this.#snapshot.phase === "saving";
      this.#stopCounting();
      return true;
    });
  }

  subscribe = this.#emitter.subscribe;
  getSnapshot = (): VoiceSnapshot => this.#snapshot;
  /** What changes many times a second: the level, and what is being recorded. */
  subscribeLive = this.#live.subscribe;
  getReading = (): LevelReading => this.#reading;

  /** Whether voices can be recorded here at all. */
  get isAvailable(): boolean {
    return this.#parts.takes !== undefined;
  }

  /** What came in so far goes to the disk, for a page that may be going away. */
  flush(): void {
    this.#take?.flush();
  }

  /** Something would be lost, or stop, if people left now. */
  get isBusy(): boolean {
    return this.#snapshot.phase === "recording" || this.#snapshot.phase === "saving";
  }

  /** Whether the other sounds are off, so that the microphone does not hear them. */
  get mutesOthers(): boolean {
    return (
      this.#snapshot.phase === "recording" && !this.#parts.preferences.getSnapshot().hearOthers
    );
  }

  /** What opens microphones, on the clock that the timeline plays by. It changes with the project. */
  attach(open: OpenMicrophone): () => void {
    this.#open = open;
    if (this.#snapshot.open) void this.#listen();
    return () => {
      if (this.#open !== open) return;
      this.#open = undefined;
      this.#hangUp();
      this.#set({ mic: "off" });
    };
  }

  /** What is being recorded right now, for the timeline to show. */
  live(): LiveTake | undefined {
    const take = this.#take;
    const { model } = this.#parts.timeline;
    if (!take || !model || this.#snapshot.phase === "countdown") return undefined;
    const from = frameSeconds(take.from, model.rate);
    const to = from + take.seconds;
    const row = rowFor(this.#rowOf(take.track), from, to);
    return { from, to, row, peaks: take.peaks.peaks };
  }

  /** The row voices go on next, or nothing for a new track. */
  target(): Row | undefined {
    const { timeline, messages } = this.#parts;
    const { model } = timeline;
    if (!model) return undefined;
    const { track, selection } = timeline.getSnapshot();
    const selected = [...selection].flatMap((clip) => model.rowOfClip.get(clip)?.id ?? []);
    if (track !== undefined) selected.unshift(track);
    return wantedRow(model, {
      chosen: this.#snapshot.chosen,
      selected,
      name: messages.trackName(),
    });
  }

  /**
   * The row a voice from the playhead on really gets, which is nothing for a new track where a clip
   * is in the way, or the one of what is being recorded.
   */
  landing(): Row | undefined {
    const live = this.live();
    if (live) return live.row;
    const { model, frame } = this.#parts.timeline;
    if (!model) return undefined;
    const from = frameSeconds(frame, model.rate);
    return rowFor(this.target(), from, from);
  }

  #rowOf(track: string | undefined): Row | undefined {
    return this.#parts.timeline.model?.rows.find(
      (row) => row.id === track && !row.gone && !row.track.locked,
    );
  }

  /** Voices go on this track from now on, also the one that is being recorded. */
  choose(track: string | "new"): void {
    if (this.#take) this.#take.track = track === "new" ? undefined : track;
    this.#set({ chosen: track });
    this.#live.emit();
  }

  /** Shows the bar, and listens to the microphone. */
  open(): void {
    if (!this.isAvailable || this.#snapshot.open) return;
    this.#set({ open: true });
    void this.#listen();
  }

  /** Puts the bar away, and lets go of the microphone. What is being recorded is done first. */
  close(): void {
    if (!this.#snapshot.open) return;
    this.#stopCounting();
    const { phase } = this.#snapshot;
    this.#set({ open: false });
    if (phase === "recording") this.stop();
    else if (phase !== "saving") this.#hangUp();
  }

  /** The button and the key: opens the bar, starts, and stops. */
  toggle(): void {
    const { open, phase, mic } = this.#snapshot;
    if (!open) this.open();
    else if (phase === "recording") this.stop();
    else if (phase === "countdown") this.#stopCounting();
    else if (phase === "idle" && mic === "ready") this.start();
    else if (phase === "idle") this.#getReady();
  }

  /** Opens the bar, or tries the microphone again. */
  #getReady(): void {
    const { open, mic } = this.#snapshot;
    if (!open) this.open();
    else if (mic !== "ready" && mic !== "asking") void this.#listen();
  }

  /** Whether `start` does something. */
  get #canStart(): boolean {
    const { mic, phase, delay } = this.#snapshot;
    return (
      mic === "ready" &&
      phase === "idle" &&
      delay !== "measuring" &&
      this.#parts.timeline.model !== undefined
    );
  }

  /** Records from the playhead on, after the countdown if people have it on. */
  start(): void {
    const { timeline, preferences } = this.#parts;
    if (!this.#canStart) return;
    timeline.pause();
    if (!preferences.getSnapshot().countdown) {
      this.#begin();
      return;
    }
    const count = (left: number) => {
      if (left === 0) {
        this.#begin();
        return;
      }
      this.#set({ phase: "countdown", count: left });
      this.#counting = setTimeout(() => count(left - 1), 1000);
    };
    count(COUNT_FROM);
  }

  /** Done: what was said goes on the timeline. */
  stop(): void {
    // The rest follows from the timeline having stopped.
    if (this.#snapshot.phase === "recording") this.#parts.timeline.pause();
  }

  #stopCounting(): void {
    clearTimeout(this.#counting);
    if (this.#snapshot.phase === "countdown") this.#set({ phase: "idle", count: 0 });
  }

  /**
   * Once more from the same place: what is being recorded, or was recorded last, goes off the
   * timeline. The file of the last one stays with the assets. Where nothing can be recorded right
   * now the last one stays, and people see on the bar why.
   */
  retake(): void {
    const { timeline } = this.#parts;
    if (this.#snapshot.phase === "recording") {
      this.#drop();
    } else {
      const last = this.#last;
      if (this.#snapshot.phase !== "idle" || !last || !this.#snapshot.canRetake) return;
      if (!this.#canStart) {
        this.#getReady();
        return;
      }
      if (!timeline.removeTake(last.clip)) return;
      this.#forgetLast();
      timeline.seek(last.from);
    }
    this.start();
  }

  /** What undoing means here first: calling off what is about to be, or being recorded. */
  undo(): boolean {
    const { phase } = this.#snapshot;
    if (phase === "idle") return false;
    if (phase === "countdown") this.#stopCounting();
    else if (phase === "recording") this.#drop();
    return true;
  }

  /** Whether undoing does something here, see `undo`. */
  get undoesFirst(): boolean {
    return this.#snapshot.phase !== "idle";
  }

  /** After something was undone: with the last voice gone, the playhead is back where it began. */
  undone(): void {
    const { timeline } = this.#parts;
    const last = this.#last;
    if (!last || timeline.model?.boxes.has(last.clip)) return;
    // The end of the timeline may have come back before it, too.
    if (timeline.frame <= last.to && timeline.frame > last.from) timeline.seek(last.from);
    this.#forgetLast();
  }

  /** People changed the last one, or moved it: it is theirs now, and nothing to do over. */
  #followLast(): void {
    const last = this.#last;
    if (!last) return;
    const clip = this.#parts.timeline.model?.state.clips[last.clip];
    const canRetake =
      clip !== undefined && (clip === last.as || JSON.stringify(clip) === JSON.stringify(last.as));
    if (canRetake !== this.#snapshot.canRetake) this.#set({ canRetake });
  }

  #forgetLast(): void {
    this.#last = undefined;
    this.#set({ canRetake: false });
  }

  /** Uses another microphone, or another way of cleaning up what it gives. */
  async reopen(): Promise<void> {
    if (this.#snapshot.open && this.#snapshot.phase === "idle") await this.#listen();
  }

  /** The microphones changed: people plugged one in, or pulled it out. */
  async devicesChanged(): Promise<void> {
    if (!this.#snapshot.open) return;
    const before = this.#snapshot.devices.length;
    await this.#listDevices();
    const { mic, devices } = this.#snapshot;
    if ((mic === "none" || mic === "gone") && devices.length > 0 && devices.length >= before)
      await this.reopen();
  }

  async #listDevices(): Promise<void> {
    try {
      this.#set({ devices: await this.#parts.devices() });
    } catch (error) {
      console.warn("The microphones could not be listed", error);
    }
  }

  async #listen(): Promise<void> {
    const open = this.#open;
    if (!open) return;
    this.#hangUp();
    const asked = (this.#asked += 1);
    this.#set({ mic: "asking" });
    this.#watch = new LevelWatch();
    try {
      const { device, noiseSuppression, echoCancellation, autoGainControl } =
        this.#parts.preferences.getSnapshot();
      const microphone = await open(
        {
          device,
          noiseSuppression,
          // It takes out what the speakers play, which is all there is to hear while measuring.
          echoCancellation: echoCancellation && this.#snapshot.delay !== "measuring",
          autoGainControl,
        },
        {
          block: (block) => this.#heard(block),
          ended: () => this.#unplugged(),
        },
      );
      if (asked !== this.#asked || !this.#snapshot.open) {
        microphone.close();
        return;
      }
      this.#microphone = microphone;
      this.#set({ mic: "ready", device: microphone.device });
    } catch (error) {
      if (asked !== this.#asked) return;
      console.warn("No microphone", error);
      this.#set({ mic: microphoneProblem(error) });
    }
    await this.#listDevices();
  }

  #hangUp(): void {
    this.#asked += 1;
    this.#microphone?.close();
    this.#microphone = undefined;
    this.#recent = [];
    this.#reading = SILENT_READING;
    if (this.#snapshot.mic === "ready" || this.#snapshot.mic === "asking")
      this.#set({ mic: "off" });
    this.#live.emit();
  }

  #unplugged(): void {
    const { phase } = this.#snapshot;
    this.#stopCounting();
    this.#hangUp();
    this.#set({ mic: "gone" });
    if (phase === "recording") {
      this.#parts.messages.notify(this.#parts.messages.unplugged);
      this.stop();
    }
    this.#tailDone?.();
  }

  #heard(block: TakeBlock): void {
    const microphone = this.#microphone;
    if (!microphone) return;
    this.#reading = this.#watch.note(peakOf(block.samples), block.samples.length / microphone.rate);
    this.#loop?.push(block);
    this.#recent.push(block);
    const old = block.frame - BEFORE_SECONDS * microphone.rate;
    while (this.#recent[0] && this.#recent[0].frame < old) this.#recent.shift();
    const take = this.#take;
    if (take && !take.isDropped) {
      if (take.since === undefined) this.#follow(take, microphone);
      take.add(take.tape.push(block));
      if (take.tape.isDone) this.#tailDone?.();
    }
    this.#live.emit();
  }

  /** Finds out where it starts, once the timeline really plays. */
  #follow(take: Take, microphone: Microphone): void {
    const { playbackStart } = this.#parts.timeline;
    if (!playbackStart || this.#snapshot.phase !== "recording") return;
    take.since = playbackStart.since;
    const { adjust } = this.#parts.preferences.getSnapshot();
    const clock = { ...microphone.now(), rate: microphone.rate };
    const frame = firstFrame(clock, take.since, microphone.latency + adjust / 1000);
    take.add(take.tape.start(frame));
  }

  #begin(): void {
    const { session, takes, timeline, projectKeyOf } = this.#parts;
    const { store } = session;
    const { model } = timeline;
    const microphone = this.#microphone;
    this.#set({ phase: "idle", count: 0 });
    if (!store || !takes || !model || !microphone) return;
    const from = timeline.frame;
    const target = this.target();
    const track = target?.id;
    const state: TakeState = {
      timeline: model.id,
      from: formatTime(frameTime(from, model.rate)),
      rate: microphone.rate,
      ...(track !== undefined && { track }),
    };
    // It goes by the timeline from here on: nothing to record where that does not play.
    timeline.beginTake(rowFor(target, frameSeconds(from, model.rate), Number.POSITIVE_INFINITY));
    if (!timeline.isRecording) return;
    this.#last = undefined;
    const take = new Take(takes, store, projectKeyOf(store), from, state, () => {
      // One that was thrown away has nothing to stop.
      if (this.#take !== take) return;
      this.#parts.messages.notify(this.#parts.messages.noRoom);
      this.stop();
    });
    for (const block of this.#recent) take.tape.push(block);
    this.#take = take;
    this.#unwritten.set(take.id, take.unwritten);
    this.#set({ phase: "recording", canRetake: false });
  }

  /**
   * Throws away what is being recorded, and goes back to where it began. That can be a slip of the
   * finger, so a long one stays on the disk until people say that they do not want it.
   */
  #drop(): void {
    const take = this.#take;
    if (!take) return;
    const { timeline } = this.#parts;
    const { seconds, release } = take;
    take.flush();
    this.#take = undefined;
    this.#set({ phase: "idle" });
    timeline.endTake();
    timeline.seek(take.from);
    this.#live.emit();
    if (seconds < WORTH_KEEPING_SECONDS) {
      take.isDropped = true;
      this.#discard(take.id, release, take.writing);
      return;
    }
    // With the track people chose while it went.
    const ready = take.writing
      .then(() => take.save())
      .catch((error: unknown) => console.warn("A recorded voice could not be kept", error));
    this.#wait([{ saved: take.saved(), seconds, why: "dropped", ready, release }]);
  }

  #discard(id: string, release: () => void, after: Promise<unknown> = Promise.resolve()): void {
    this.#unwritten.delete(id);
    after
      .then(() => this.#parts.takes?.remove(id))
      .catch((error: unknown) => console.warn("A recorded voice could not be removed", error))
      .finally(release);
  }

  /** The timeline stopped: the rest of what was said comes in, and then it goes on the timeline. */
  async #finish(): Promise<void> {
    const take = this.#take;
    if (!take || this.#snapshot.phase !== "recording") return;
    const { timeline, session } = this.#parts;
    this.#set({ phase: "saving" });
    const { model } = timeline;
    const microphone = this.#microphone;
    if (take.store === session.store && model && microphone && take.since !== undefined) {
      // By the clock and not by the picture, which can be behind.
      const seconds = (microphone.now().clock - take.since) / 1000;
      const frames = Math.floor(seconds * model.rate.fps);
      take.tape.endAfter(Math.ceil((frames / model.rate.fps) * take.state.rate));
      if (!take.tape.isDone) await this.#tail();
    }
    take.flush();
    await take.writing;
    this.#take = undefined;
    // Another project is open now: it waits for its own.
    if (take.store !== session.store) {
      take.release();
      this.#set({ phase: "idle" });
      return;
    }
    if (take.seconds < SHORTEST_SECONDS) {
      take.isDropped = true;
      this.#discard(take.id, take.release);
      timeline.endTake();
      timeline.seek(take.from);
    } else {
      await this.#place(take);
    }
    this.#set({ phase: "idle" });
    this.#live.emit();
    if (!this.#snapshot.open) this.#hangUp();
  }

  #tail(): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.#tailDone = undefined;
        resolve();
      };
      const timer = setTimeout(done, TAIL_MS);
      this.#tailDone = done;
    });
  }

  async #place(take: Take): Promise<void> {
    const { timeline } = this.#parts;
    const saved = take.saved();
    let put: Placed | undefined;
    try {
      put = await this.#putOn(saved, await this.#piecesOf(take.id), take.peaks.peaks.slice());
    } catch (error) {
      console.warn("A recorded voice could not go on the timeline", error);
    }
    if (this.#parts.session.store !== take.store) {
      take.release();
      return;
    }
    timeline.endTake();
    if (put) {
      timeline.seek(put.to);
      this.#last = { ...put, from: take.from };
      this.#set({ canRetake: true });
      // People and AI may have been at it already.
      this.#followLast();
      // Saving goes on by itself: the next sentence does not wait for it.
      void this.#settle(take.id, take.release);
    } else {
      const { seconds, release } = take;
      this.#wait([{ saved, seconds, why: "notPlaced", release }]);
    }
  }

  /** All of a take, also what did not get on the disk any more. */
  async #piecesOf(id: string): Promise<readonly Blob[]> {
    const pieces = (await this.#parts.takes?.pieces(id)) ?? [];
    return [...pieces, ...(this.#unwritten.get(id) ?? [])];
  }

  /** Makes a file out of a take, and an asset and a clip out of that, as one step to undo. */
  async #putOn(
    saved: SavedTake,
    pieces: readonly Blob[],
    peaks: Uint8Array,
  ): Promise<Placed | undefined> {
    const { timeline, media, messages, takes, session } = this.#parts;
    const state = stateOf(saved);
    const { store } = session;
    if (!state || !store) return undefined;
    const file = takeFile(pieces, state.rate, messages.fileName(saved.startedAt));
    const kept = await media.keepTake(file, peaks);
    // With the timeline as it is now: people and AI go on changing it meanwhile.
    const { model } = timeline;
    if (!kept || !model || session.store !== store) return undefined;
    const from = parseTime(state.from);
    const frames = Math.floor((takeFrames(pieces) / state.rate) * model.rate.fps + 1e-6);
    if (frames < 1) return undefined;
    const duration = frameTime(frames, model.rate);
    const start = toSeconds(from);
    const row = rowFor(this.#rowOf(state.track), start, start + toSeconds(duration));
    // Before it is in the project: whoever finds it from now on can tell whether it got there.
    await takes?.save({ ...saved, state: { ...state, asset: kept.id } }).catch(() => {});
    const put = timeline.putTake({
      asset: kept.id,
      add: [kept.add],
      from,
      duration,
      track: row?.id,
      name: file.name.replace(/\.wav$/, ""),
      trackName: newVoiceName(model, messages.trackName()),
    });
    if (!put) return undefined;
    // The next one goes next to it, not on yet another new track.
    if (this.#snapshot.chosen === "new") this.#set({ chosen: put.track });
    const as = timeline.model?.state.clips[put.clip];
    return { clip: put.clip, as, to: Math.round(start * model.rate.fps) + frames };
  }

  /** Lets go of a take once its project has it for sure. */
  async #settle(id: string, release: () => void): Promise<void> {
    if (await this.#parts.session.trySave()) this.#discard(id, release);
    else release();
  }

  #followSession(): void {
    const { store } = this.#parts.session;
    if (store === this.#store) return;
    this.#store = store;
    this.#stopCounting();
    this.#last = undefined;
    // Asked again when their project opens the next time, here or in another window.
    for (const { ready, release } of this.#waiting) void Promise.resolve(ready).then(release);
    this.#waiting = [];
    this.#tellWaiting();
    this.#set({
      chosen: undefined,
      canRetake: false,
      delay: "unknown",
      ...(!store && { open: false }),
    });
    if (!store) this.#hangUp();
    else void this.#findLeft(store);
  }

  /** What a page that went away left behind of this project. */
  async #findLeft(store: ProjectStore): Promise<void> {
    const { takes, projectKeyOf, session } = this.#parts;
    if (!takes) return;
    const found: Waiting[] = [];
    try {
      const all = await takes.list(projectKeyOf(store));
      for (const saved of all.toSorted((a, b) => a.startedAt - b.startedAt)) {
        const release = await takes.claim(saved.id);
        // Another window is recording it.
        if (!release) continue;
        const state = stateOf(saved);
        const seconds = state ? takeFrames(await this.#piecesOf(saved.id)) / state.rate : 0;
        const isIn = state?.asset !== undefined && store.getState().assets?.[state.asset];
        if (!state || isIn || seconds < SHORTEST_SECONDS) this.#discard(saved.id, release);
        else found.push({ saved, seconds, why: "found", release });
        if (session.store !== store) break;
      }
    } catch (error) {
      console.warn("Recorded voices could not be looked for", error);
    }
    if (session.store === store) this.#wait(found);
    else for (const { release } of found) release();
  }

  /** Asks people what to do with voices that are not on the timeline. */
  #wait(takes: readonly Waiting[]): void {
    if (takes.length === 0) return;
    this.#waiting.push(...takes);
    this.#waiting.sort((a, b) => a.saved.startedAt - b.saved.startedAt);
    this.#tellWaiting();
  }

  /** One notice for all of them: who does a sentence over ten times does not get ten. */
  #tellWaiting(): void {
    const { messages } = this.#parts;
    if (this.#notice !== undefined) messages.dismiss(this.#notice);
    this.#notice = undefined;
    const latest = this.#waiting.at(-1);
    if (!latest) return;
    const { length } = this.#waiting;
    const { seconds, why } = latest;
    const message = length === 1 ? messages[why](seconds) : messages.several(length, seconds);
    this.#notice = messages.notify(message, {
      stays: true,
      actions: [
        {
          label: length === 1 ? messages.putBack : messages.putBackLatest,
          run: () => {
            this.#waiting = this.#waiting.filter((each) => each !== latest);
            void this.#putBack(latest).then(() => this.#tellWaiting());
          },
        },
        {
          label: length === 1 ? messages.throwAway : messages.throwAwayAll,
          run: () => {
            const unwanted = this.#waiting;
            this.#waiting = [];
            for (const { saved, release, ready } of unwanted)
              this.#discard(saved.id, release, ready);
          },
        },
      ],
    });
  }

  /** Puts one that waits on the timeline after all. */
  async #putBack(waiting: Waiting): Promise<void> {
    const { timeline, session } = this.#parts;
    const { store } = session;
    const { saved, release } = waiting;
    const state = stateOf(saved);
    if (!state) return;
    let put: Placed | undefined;
    try {
      await waiting.ready;
      const pieces = await this.#piecesOf(saved.id);
      put = await this.#putOn(saved, pieces, await peaksOf(pieces, state.rate));
    } catch (error) {
      console.warn("A recorded voice could not be put back", error);
    }
    if (put) {
      const { model } = timeline;
      // From the start, to hear what came back.
      if (model) timeline.goTo(Math.round(toSeconds(parseTime(state.from)) * model.rate.fps));
      // Asking about the next one does not wait for it.
      void this.#settle(saved.id, release);
    } else if (session.store === store) this.#wait([{ ...waiting, why: "notPlaced" }]);
    else release();
  }

  /**
   * Plays a few short sounds and listens for them, to find out how much later than the browser
   * says sound comes back in. That is what voices go earlier by from then on.
   */
  async measureDelay(): Promise<void> {
    const { preferences, timeline } = this.#parts;
    if (this.#snapshot.mic !== "ready" || this.#snapshot.phase !== "idle") return;
    timeline.pause();
    this.#set({ delay: "measuring" });
    const { echoCancellation } = preferences.getSnapshot();
    let adjust: number | undefined;
    try {
      if (echoCancellation) await this.#listen();
      const microphone = this.#microphone;
      if (microphone) {
        this.#loop = [];
        const played = microphone.playChirps(CHIRPS, CHIRPS_APART_SECONDS);
        const seconds = CHIRPS * CHIRPS_APART_SECONDS + LONGEST_LOOP_SECONDS + 0.4;
        await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
        const first = played[0] as number;
        const tape = new TakeTape(Number.POSITIVE_INFINITY);
        tape.start(first);
        const recorded = new Float32Array(Math.round(seconds * microphone.rate));
        for (const block of this.#loop)
          for (const piece of tape.push(block)) {
            const at = tape.frames - piece.length;
            if (at < recorded.length) recorded.set(piece.subarray(0, recorded.length - at), at);
          }
        const delay = loopDelay(
          recorded,
          played.map((frame) => frame - first),
          microphone.rate,
        );
        if (delay !== undefined) {
          const known = microphone.outputLatency + microphone.latency;
          const more = Math.round((delay / microphone.rate - known) * 1000);
          adjust = Math.min(Math.max(more, -MOST_ADJUST), MOST_ADJUST);
        }
      }
    } finally {
      this.#loop = undefined;
    }
    if (adjust !== undefined) preferences.change({ adjust });
    this.#set({ delay: adjust === undefined ? "unheard" : "measured" });
    if (echoCancellation) await this.reopen();
  }

  #set(changes: Partial<VoiceSnapshot>): void {
    this.#snapshot = { ...this.#snapshot, ...changes };
    this.#emitter.emit();
  }
}

/** The waveform of a take that is on the disk. */
async function peaksOf(pieces: readonly Blob[], rate: number): Promise<Uint8Array> {
  const peaks = new TakePeaks(rate);
  for (const piece of pieces) {
    const bytes = new Uint8Array(await piece.arrayBuffer());
    peaks.add(decodeTake(bytes));
  }
  return peaks.peaks.slice();
}
