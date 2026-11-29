import {
  CloudSignedOut,
  MOVING_PHASES,
  RepositoryRefused,
  type MoveBlocker,
  type MoveChoice,
  type MoveStatus,
  type RepositoryLink,
  type RepositoryMoves,
  type RepositoryStatus,
} from "@animaquill/host";
import { Emitter } from "../workbench/emitter.ts";
import type { RepositoryPicker } from "./repository-picker.ts";
import {
  pageRepositoryEnvironment,
  type RepositoryEnvironment,
  type RepositoryTrouble,
} from "./repository-watch.ts";

/**
 * Moving a project's repository of the server's own to GitHub, as the editor shows it: the dialog
 * that counts what it takes and starts it (`MoveFlow`), and how it goes after that (`MoveWatch`),
 * which the status bar, the panel and the properties say. The server does the moving, in the
 * background, whatever the windows do; these only ask it and pass on what people want. No DOM.
 */

/** Whether a move is on its way: past counting, neither done nor cancelled. */
export const isMoving = (status: Pick<MoveStatus, "phase"> | undefined): boolean =>
  status !== undefined && MOVING_PHASES.has(status.phase);

/** The phases in which the move goes on by itself, as against waiting for something. */
const RUNNING: ReadonlySet<string> = new Set(["pushing", "uploading", "catchingUp", "switching"]);

/** What of a move went, and of how much, in bytes: the history and the large files together. */
export const moveBytes = (
  status: Pick<MoveStatus, "plan" | "progress">,
): { readonly done: number; readonly total: number } | undefined => {
  const { plan, progress } = status;
  if (!progress) return undefined;
  const git = plan?.gitBytes ?? 0;
  const gitDone = progress.pushed ? git : Math.min(git, progress.gitBytes);
  return { done: gitDone + progress.lfs.doneBytes, total: git + progress.lfs.bytes };
};

export interface MoveTiming {
  /** How often the server is asked while people look at the move: the panel or the dialog. */
  readonly closeMs: number;
  /** ...and otherwise, while it goes and the window is in front. */
  readonly everyMs: number;
  /** ...and while it waits for people, paused or stopped. */
  readonly heldMs: number;
  /** How long it has to go before it says how long it still takes. */
  readonly rateAfterMs: number;
  /** How far back what went counts for that. */
  readonly rateWindowMs: number;
}

export const MOVE_TIMING: MoveTiming = {
  closeMs: 3000,
  everyMs: 15_000,
  heldMs: 60_000,
  rateAfterMs: 30_000,
  rateWindowMs: 5 * 60_000,
};

export interface MoveWatchSnapshot {
  /** What the server said last. Undefined until it said anything. */
  readonly status: MoveStatus | undefined;
  /** Why the last question got no answer. */
  readonly trouble: RepositoryTrouble | undefined;
  /** What people asked for and the server has not answered yet. */
  readonly asking: "pause" | "resume" | "cancel" | undefined;
  /**
   * About how long it still takes, in milliseconds: once it went for `rateAfterMs`, and only while
   * it goes by itself.
   */
  readonly leftMs: number | undefined;
}

const EMPTY: MoveWatchSnapshot = {
  status: undefined,
  trouble: undefined,
  asking: undefined,
  leftMs: undefined,
};

export const troubleOf = (error: unknown): RepositoryTrouble => {
  if (error instanceof CloudSignedOut) return "signedOut";
  if (error instanceof RepositoryRefused) return error.code;
  return "unavailable";
};

/** How something people asked of a move went. */
export type MoveAskOutcome =
  { readonly kind: "done" } | { readonly kind: "refused"; readonly code: RepositoryTrouble };

export interface MoveWatchOptions {
  readonly moves: RepositoryMoves;
  /** The project, by its id on the platform. */
  readonly project: string;
  readonly timing?: Partial<MoveTiming>;
  readonly environment?: RepositoryEnvironment;
  /** The move was seen to end with the project on GitHub, here, once. */
  readonly onDone?: (status: MoveStatus) => void;
}

/**
 * How the move of a project goes, kept up with: asked every few seconds while people look at it
 * (`look`), every 15 seconds while it goes and the window is in front (every minute while it waits
 * for people, paused or stopped), and not at all once it is
 * over, until something says it moves again (`heard`, as the status of archiving does once a
 * minute). A window in the back asks again as it comes to the front. How long it still takes is
 * worked out from what went over the last minutes, once it went for half a minute.
 */
export class MoveWatch {
  readonly project: string;
  readonly #moves: RepositoryMoves;
  readonly #timing: MoveTiming;
  readonly #env: RepositoryEnvironment;
  readonly #onDone: ((status: MoveStatus) => void) | undefined;
  readonly #emitter = new Emitter();
  #snapshot: MoveWatchSnapshot = EMPTY;
  #timer: unknown;
  #asking: Promise<void> | undefined;
  #lookers = 0;
  #closed = false;
  #quietUntil = 0;
  #stopVisible: (() => void) | undefined;
  /** What went when, while it goes by itself, for how long it still takes. */
  #samples: { readonly at: number; readonly done: number }[] = [];
  /** It was seen on its way: once it is done, that is news. */
  #sawMoving = false;
  /** Bytes a millisecond, as smoothed, see `#leftMs`. */
  #rate: number | undefined;

  constructor(options: MoveWatchOptions) {
    this.project = options.project;
    this.#moves = options.moves;
    this.#timing = { ...MOVE_TIMING, ...options.timing };
    this.#env = options.environment ?? pageRepositoryEnvironment();
    this.#onDone = options.onDone;
    this.#stopVisible = this.#env.onVisible(() => {
      if (isMoving(this.#snapshot.status) || this.#lookers > 0) void this.refresh();
    });
  }

  subscribe = this.#emitter.subscribe;
  getSnapshot = (): MoveWatchSnapshot => this.#snapshot;

  get status(): MoveStatus | undefined {
    return this.#snapshot.status;
  }

  #set(change: Partial<MoveWatchSnapshot>): void {
    if (this.#closed) return;
    this.#snapshot = { ...this.#snapshot, ...change };
    this.#emitter.emit();
  }

  /** People look at the move, as in the panel: it is asked often until they stop (the result). */
  look(): () => void {
    this.#lookers += 1;
    void this.refresh();
    let stopped = false;
    return () => {
      if (stopped) return;
      stopped = true;
      this.#lookers -= 1;
      this.#schedule();
    };
  }

  /**
   * What something else says of the move, as the status of archiving does (`RepositoryStatus.move`):
   * one that goes and is not followed yet is asked about at once.
   */
  heard(summary: RepositoryStatus["move"] | undefined): void {
    if (this.#closed || summary === undefined || !MOVING_PHASES.has(summary.phase)) return;
    if (!isMoving(this.#snapshot.status) && this.#asking === undefined) void this.refresh();
  }

  /** Asks the server now, unless a question is on its way already. */
  refresh(): Promise<void> {
    if (this.#closed) return Promise.resolve();
    this.#asking ??= this.#ask().finally(() => {
      this.#asking = undefined;
      this.#schedule();
    });
    return this.#asking;
  }

  async #ask(): Promise<void> {
    if (this.#env.now() < this.#quietUntil) return;
    try {
      const status = await this.#moves.status(this.project);
      this.take(status);
    } catch (error) {
      if (this.#closed) return;
      if (error instanceof RepositoryRefused && error.code === "busy")
        this.#quietUntil = this.#env.now() + (error.retryAfter ?? 30) * 1000;
      this.#set({ trouble: troubleOf(error) });
    }
  }

  /** What the server said, in answer to this or to something else. */
  take(status: MoveStatus): void {
    if (this.#closed) return;
    const before = this.#snapshot.status;
    const now = this.#env.now();
    const bytes = moveBytes(status);
    if (RUNNING.has(status.phase) && bytes) {
      const last = this.#samples.at(-1);
      // Another move than before, as after it was cancelled and started again: from the start.
      if (last && bytes.done < last.done) this.#samples = [];
      this.#samples.push({ at: now, done: bytes.done });
      this.#samples = this.#samples.filter(
        (sample, index, all) =>
          index === all.length - 1 || now - sample.at <= this.#timing.rateWindowMs,
      );
    } else this.#samples = [];
    this.#set({ status, trouble: undefined, leftMs: this.#leftMs(status, now) });
    if (isMoving(status)) this.#sawMoving = true;
    if (status.phase === "done" && this.#sawMoving && before?.phase !== "done") {
      this.#sawMoving = false;
      this.#onDone?.(status);
    }
    this.#schedule();
  }

  #leftMs(status: MoveStatus, now: number): number | undefined {
    const first = this.#samples[0];
    const bytes = moveBytes(status);
    if (!first || !bytes || now - first.at < this.#timing.rateAfterMs) {
      this.#rate = undefined;
      return undefined;
    }
    const went = bytes.done - first.done;
    if (went <= 0) return undefined;
    // Smoothed, so that one quick or slow file does not make the guess jump.
    const rate = went / (now - first.at);
    this.#rate = this.#rate === undefined ? rate : this.#rate * 0.7 + rate * 0.3;
    return Math.max(0, (bytes.total - bytes.done) / this.#rate);
  }

  #schedule(): void {
    this.#env.clearTimeout(this.#timer);
    this.#timer = undefined;
    if (this.#closed || this.#asking !== undefined) return;
    if (!isMoving(this.#snapshot.status) && this.#snapshot.trouble === undefined) return;
    if (this.#snapshot.trouble === "signedOut") return;
    if (!this.#env.isVisible()) return;
    // One that waits for people (paused, stopped) changes only as they do something: seldom.
    const phase = this.#snapshot.status?.phase ?? "";
    const wait = Math.max(
      this.#lookers > 0
        ? this.#timing.closeMs
        : RUNNING.has(phase) || phase === "waiting"
          ? this.#timing.everyMs
          : this.#timing.heldMs,
      this.#quietUntil - this.#env.now(),
    );
    this.#timer = this.#env.setTimeout(() => {
      this.#timer = undefined;
      if (this.#env.isVisible()) void this.refresh();
    }, wait);
  }

  async #run(
    what: "pause" | "resume" | "cancel",
    call: () => Promise<MoveStatus>,
  ): Promise<MoveAskOutcome> {
    if (this.#closed) return { kind: "refused", code: "unavailable" };
    this.#set({ asking: what });
    try {
      const status = await call();
      this.#set({ asking: undefined });
      this.take(status);
      return { kind: "done" };
    } catch (error) {
      this.#set({ asking: undefined });
      void this.refresh();
      return { kind: "refused", code: troubleOf(error) };
    }
  }

  pause(): Promise<MoveAskOutcome> {
    return this.#run("pause", () => this.#moves.pause(this.project));
  }

  /** Goes on, after a pause or once people put right why it stopped. */
  resume(): Promise<MoveAskOutcome> {
    return this.#run("resume", () => this.#moves.resume(this.project));
  }

  /** Only until the project is switched over ("switched" after that). */
  cancel(): Promise<MoveAskOutcome> {
    return this.#run("cancel", () => this.#moves.cancel(this.project));
  }

  close(): void {
    this.#closed = true;
    this.#stopVisible?.();
    this.#stopVisible = undefined;
    this.#env.clearTimeout(this.#timer);
    this.#timer = undefined;
  }
}

// ---- the dialog

/**
 * Where the dialog is: counting what moving takes ("counting", which takes a few seconds, more
 * for a long history), showing it for people to go on ("ready"), counting failed ("failed",
 * `failure`), starting it ("starting"), and started ("started", the dialog closes).
 */
export type MoveFlowStage = "counting" | "ready" | "failed" | "starting" | "started";

export interface MoveFlowSnapshot {
  readonly stage: MoveFlowStage;
  /** What the server counted: `plan` is what moving takes. */
  readonly status: MoveStatus | undefined;
  /**
   * What keeps the project from moving now, the most likely to help first: what archiving or a
   * merge waits for (as the project is), what is on its way already, what counting found, what
   * the server said as people tried.
   */
  readonly blockers: readonly MoveBlocker[];
  /** Why counting or starting failed, where that is not about the repository chosen. */
  readonly failure: RepositoryTrouble | undefined;
  /** People said they know what the large files cost them on GitHub (the box). */
  readonly knows: boolean;
  /**
   * They have to say so first: there are large files, and the account never did, as uploads ask
   * it too (`/api/me/lfs`).
   */
  readonly asksKnows: boolean;
}

export interface MoveFlowOptions {
  readonly moves: RepositoryMoves;
  /** The project, by its id on the platform. */
  readonly project: string;
  /** Where people choose the repository on GitHub, as everywhere one is chosen. */
  readonly picker: RepositoryPicker;
  /** Whether the account said it knows what large files cost on GitHub already. */
  readonly acknowledged: () => boolean;
  /** How archiving goes, where the dialog knows: what keeps a move back shows before it is tried. */
  readonly archive?: RepositoryStatus | undefined;
  /**
   * In place of a move that stopped (another repository, "换一个仓库再搬"): that one is cancelled as
   * this one starts, and what went into its repository stays there.
   */
  readonly replacing?: boolean;
}

/** What a move of `choice` sends, from a choice of `RepositoryPicker`: never in place of another. */
const moveChoiceOf = (choice: RepositoryLink): MoveChoice =>
  "create" in choice
    ? { create: { name: choice.create.name } }
    : {
        existing: { id: choice.existing.id },
        ...(choice.confirmPublic === true && { confirmPublic: true }),
      };

/** What the server turns a move away for that is not about the repository chosen. */
const OF_THE_MOVE: ReadonlySet<string> = new Set([
  "blocked",
  "notAcknowledged",
  "moving",
  "notLocal",
  "localBroken",
]);

/** What the status of archiving says keeps the project from moving now, see `MoveBlocker`. */
export const archiveBlockers = (archive: RepositoryStatus | undefined): MoveBlocker[] => {
  if (!archive) return [];
  if (archive.state === "paused") {
    const merge =
      archive.reason === "conflicts" ||
      archive.reason === "blocked" ||
      archive.reason === "rewritten" ||
      archive.reason === "unmerged";
    return merge
      ? [{ code: "merging" }]
      : [{ code: "archivePaused", ...(archive.reason && { paths: [archive.reason] }) }];
  }
  return (archive.conflicts ?? 0) > 0 ? [{ code: "merging" }] : [];
};

const sameBlockers = (a: readonly MoveBlocker[], b: readonly MoveBlocker[]) =>
  a.length === b.length && a.every((each, index) => each.code === b[index]?.code);

/**
 * The dialog "搬到 GitHub": it counts what moving takes as it opens (the history, its size, the
 * large files that go), says what keeps the project from moving where something does, asks people
 * to say they know what the large files cost on GitHub where the account never did, and starts the
 * move into the repository people chose (`RepositoryPicker`: a new private one, or one of theirs
 * without any commit). What the server turns away shows where it is about: the repository in the
 * list, the name at the name, what keeps the project back above the buttons.
 */
export class MoveFlow {
  readonly picker: RepositoryPicker;
  readonly #options: MoveFlowOptions;
  readonly #emitter = new Emitter();
  #snapshot: MoveFlowSnapshot;
  #closed = false;
  #turn = 0;
  readonly #stopPicker: () => void;

  constructor(options: MoveFlowOptions) {
    this.#options = options;
    this.picker = options.picker;
    this.#snapshot = {
      stage: "counting",
      status: undefined,
      blockers: archiveBlockers(options.archive),
      failure: undefined,
      knows: false,
      asksKnows: false,
    };
    // What people choose decides whether they can go on.
    this.#stopPicker = options.picker.subscribe(() => this.#emitter.emit());
  }

  subscribe = this.#emitter.subscribe;
  getSnapshot = (): MoveFlowSnapshot => this.#snapshot;

  #set(change: Partial<MoveFlowSnapshot>): void {
    if (this.#closed) return;
    this.#snapshot = { ...this.#snapshot, ...change };
    this.#emitter.emit();
  }

  /** What counting found, with what else is known to keep the project back. */
  #blockersOf(status: MoveStatus): MoveBlocker[] {
    const blockers = [...archiveBlockers(this.#options.archive)];
    if (isMoving(status) && this.#options.replacing !== true) blockers.push({ code: "moving" });
    for (const each of status.plan?.blockers ?? [])
      if (!blockers.some((known) => known.code === each.code)) blockers.push(each);
    return blockers;
  }

  /** Counts what moving takes, as the dialog opens, and again where people ask. */
  async count(): Promise<void> {
    const turn = ++this.#turn;
    this.#set({ stage: "counting", failure: undefined });
    try {
      const status = await this.#options.moves.plan(this.#options.project);
      if (turn !== this.#turn) return;
      const lfs = status.plan?.lfs.count ?? 0;
      this.#set({
        stage: "ready",
        status,
        blockers: this.#blockersOf(status),
        asksKnows: lfs > 0 && !this.#options.acknowledged(),
      });
    } catch (error) {
      if (turn !== this.#turn) return;
      this.#set({ stage: "failed", failure: troubleOf(error) });
    }
  }

  setKnows(knows: boolean): void {
    this.#set({ knows });
  }

  /** Whether people can start it as it is now. */
  get canStart(): boolean {
    const { stage, blockers, asksKnows, knows, status } = this.#snapshot;
    return (
      stage === "ready" &&
      status?.plan !== undefined &&
      blockers.length === 0 &&
      (!asksKnows || knows) &&
      this.picker.canSubmit
    );
  }

  /**
   * Starts the move. Resolves to how it goes once the server took it; what it refused shows where
   * it is about, and the dialog stays.
   */
  async start(): Promise<MoveStatus | undefined> {
    if (!this.canStart) return undefined;
    const { knows, asksKnows } = this.#snapshot;
    this.#set({ stage: "starting", failure: undefined });
    let refusal: RepositoryRefused | undefined;
    const { moves, replacing } = this.#options;
    const started = await this.picker.submitWith(
      async (project, choice) => {
        // The one that stopped goes first; one that is gone by now is no reason not to go on.
        if (replacing === true)
          await moves.cancel(project).catch((error: unknown) => {
            if (!(error instanceof RepositoryRefused && error.code === "notMoving")) throw error;
          });
        return moves.start(project, moveChoiceOf(choice), {
          ...(asksKnows && knows && { acknowledged: true }),
        });
      },
      // What is about the repository or its name the picker says; what is about the move, this.
      (error) => {
        if (!(error instanceof RepositoryRefused) || !OF_THE_MOVE.has(error.code)) return false;
        refusal = error;
        return true;
      },
    );
    if (started) {
      this.#set({ stage: "started", status: started });
      return started;
    }
    const code = refusal?.code;
    if (refusal?.code === "blocked") {
      const blockers = refusal.blockers ?? [];
      this.#set({
        stage: "ready",
        blockers: sameBlockers(blockers, this.#snapshot.blockers)
          ? this.#snapshot.blockers
          : blockers,
      });
    } else if (refusal?.code === "notAcknowledged") {
      this.#set({ stage: "ready", asksKnows: true, knows: false });
    } else if (refusal?.code === "moving") {
      this.#set({ stage: "ready", blockers: [...this.#snapshot.blockers, { code: "moving" }] });
    } else if (code !== undefined) {
      // Of the repository here: above the buttons.
      this.#set({ stage: "ready", failure: code });
    } else this.#set({ stage: "ready" });
    return undefined;
  }

  close(): void {
    this.#closed = true;
    this.#turn += 1;
    this.#stopPicker();
    this.picker.close();
  }
}

// ---- connecting GitHub first

/** Where the page keeps, while it is away on GitHub to connect, which project people were moving. */
const AFTER_CONNECT = "animaquill.moveAfterConnect";
/** ...for at most this long: one that came back much later did something else meanwhile. */
const AFTER_CONNECT_MS = 30 * 60_000;

/**
 * Keeps which project people move to GitHub while the page goes to connect their account there
 * (undefined forgets it): in this tab only, and only for a while. Nothing fails with it.
 */
export function rememberMoveAfterConnect(
  move: { readonly project: string; readonly name: string } | undefined,
): void {
  try {
    if (move === undefined) sessionStorage.removeItem(AFTER_CONNECT);
    else sessionStorage.setItem(AFTER_CONNECT, JSON.stringify({ ...move, at: Date.now() }));
  } catch {
    // No storage of the session: people open the dialog again themselves.
  }
}

/** Which project people were moving as they went to connect GitHub, once, see above. */
export function takeMoveAfterConnect():
  { readonly project: string; readonly name: string } | undefined {
  try {
    const kept = sessionStorage.getItem(AFTER_CONNECT);
    if (kept === null) return undefined;
    sessionStorage.removeItem(AFTER_CONNECT);
    const said = JSON.parse(kept) as { project?: unknown; name?: unknown; at?: unknown };
    if (typeof said.project !== "string" || typeof said.at !== "number") return undefined;
    if (Date.now() - said.at > AFTER_CONNECT_MS) return undefined;
    return { project: said.project, name: typeof said.name === "string" ? said.name : "" };
  } catch {
    return undefined;
  }
}
