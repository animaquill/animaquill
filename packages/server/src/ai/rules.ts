/**
 * What workrooms and tasks of cloud AI are, and the numbers that go with them: nothing here touches
 * the database.
 *
 * A workroom is one person's one project: a page of the editor that works for AI tools, and the AI
 * tools beside it, which an executor (executor.ts) starts and stops. Several tasks of the same
 * person on the same project run in the one workroom at the same time, each an AI tool of its own,
 * each with its own session, batches and origin; their calls go into the page one after the other.
 *
 * A workroom is `queued` while the person has as many open as they may (`ai.workspaces`),
 * `opening` while its executor starts it, `open`, `closing` once its executor was told to close it,
 * and ends `closed` (as asked, or idle, or for another of the same project after a day) or `failed`.
 *
 * A task is `queued` while its workroom is not open yet, or has not the memory free for it, or is
 * about to be opened again, `starting` while its executor starts it, `running` in a turn, `idle`
 * between turns (waiting for the person), `ending` once its executor was told to stop it, and
 * `ended`.
 */

export const WORKROOM_STATES = [
  "queued",
  "opening",
  "open",
  "closing",
  "closed",
  "failed",
] as const;
export type WorkroomState = (typeof WORKROOM_STATES)[number];
/** Those that are done with: their page and tools are gone, or never were. */
export const SHUT_STATES = ["closed", "failed"] as const;
/** Those that count towards `ai.workspaces`: they have, or are about to have, a page and tools. */
export const OPEN_STATES = ["opening", "open", "closing"] as const;

export const isShut = (state: string): boolean =>
  (SHUT_STATES as readonly string[]).includes(state);

export const TASK_KINDS = ["chat", "terminal", "probe"] as const;
export type TaskKind = (typeof TASK_KINDS)[number];

/** What runs a task: its AI tool, or the probe of the tests and self-tests. */
export const TASK_TOOLS = ["pi", "claude-code", "codex", "probe"] as const;
export type TaskTool = (typeof TASK_TOOLS)[number];

export const TASK_STATES = ["queued", "starting", "running", "idle", "ending", "ended"] as const;
export type TaskState = (typeof TASK_STATES)[number];
/**
 * Tasks that keep their workroom open, and take their share of its memory: those that started and
 * have not been told to stop. One that waits for the person between turns (`idle`) counts, as its
 * tool waits too.
 */
export const ACTIVE_TASK_STATES = ["starting", "running", "idle"] as const;
/** Tasks that have their tool, or are about to: all but those that wait and those that ended. */
export const STARTED_TASK_STATES = [...ACTIVE_TASK_STATES, "ending"] as const;

/** Why a workroom waits, or why it closed: kept as it is said, for the person and the admins. */
export type WorkroomReason =
  /** Another workroom of theirs is open, and they may have no more at once. */
  | {
      readonly kind: "other-workroom";
      readonly workroom: string;
      readonly project: string;
    }
  /** The server has as many workrooms open as it may, whoever's (limits of the whole server). */
  | { readonly kind: "full" }
  /** Its executor waits for room on a server. */
  | { readonly kind: "server-busy" }
  /** Its last task ended this long ago (`idleMs`). */
  | { readonly kind: "idle" }
  /** It was open a day (`maxAgeMs`): it closes, and another opens for the tasks that wait. */
  | { readonly kind: "age" }
  /** The person, or an admin, said so. */
  | { readonly kind: "user" }
  /** Its project, or its person, is gone, or the person was disabled. */
  | { readonly kind: "gone" }
  | { readonly kind: "disabled" }
  /** It did not open in time, or did not close in time. */
  | { readonly kind: "start-timeout" }
  | { readonly kind: "stop-timeout" }
  /** What its executor said. */
  | { readonly kind: "executor"; readonly detail: string };

/** Why a task waits, or why it ended. */
export type TaskReason =
  /** Its workroom is not open yet. */
  | { readonly kind: "workroom" }
  /** The tasks that run in its workroom take the memory it would need. */
  | { readonly kind: "memory" }
  /** Its workroom was open a day: it waits for the next one, which opens as the others end. */
  | { readonly kind: "reopen" }
  /** The person said so. */
  | { readonly kind: "user" }
  /** Its workroom closed, or failed, with it in it. */
  | { readonly kind: "workroom-closed"; readonly why: WorkroomReason | null }
  | { readonly kind: "start-timeout" }
  | { readonly kind: "stop-timeout" }
  /** What its executor said as it ended: done, or what went wrong. */
  | { readonly kind: "executor"; readonly detail: string };

/** How the times and sizes of workrooms go: `WORKROOM_DEFAULTS` unless a deployment says. */
export interface WorkroomSettings {
  /**
   * The memory of a workroom, its page and its tools together, at most what the person may
   * (`ai.memory`).
   */
  readonly memoryMb: number;
  /** What of it is the page's: the rest is for the tools of its tasks. */
  readonly pageMemoryMb: number;
  /** A workroom whose last task ended this long ago closes. */
  readonly idleMs: number;
  /** A workroom open this long takes no new task: it closes as its tasks end, and opens again. */
  readonly maxAgeMs: number;
  /** A workroom, or a task, that was told to start and is not there after this long failed. */
  readonly startTimeoutMs: number;
  /** One that was told to stop and is still there after this long is let go of all the same. */
  readonly stopTimeoutMs: number;
  /** Tasks one person may have waiting at once: a queue is not a place to keep things. */
  readonly mostQueued: number;
  /** What calls of a task did is kept this long after it ended, to answer one sent again. */
  readonly callsKeptMs: number;
  /** Workrooms that closed are kept this long, with their tasks, for the person and the admins. */
  readonly shutKeptMs: number;
}

const MINUTE = 60_000;

export const WORKROOM_DEFAULTS: WorkroomSettings = {
  memoryMb: 4096,
  pageMemoryMb: 2048,
  idleMs: 10 * MINUTE,
  maxAgeMs: 24 * 60 * MINUTE,
  startTimeoutMs: 3 * MINUTE,
  stopTimeoutMs: 10 * MINUTE,
  mostQueued: 10,
  callsKeptMs: 24 * 60 * MINUTE,
  shutKeptMs: 30 * 24 * 60 * MINUTE,
};

/**
 * The time of a workroom counts as many times as its memory, page and tools together, is 2 GB: the
 * default of 4 GB counts twice. Never less than once. Two tasks in one workroom at the same time do
 * not count twice: it is the workroom's time.
 */
export const USAGE_BASE_MB = 2048;
export const usageFactor = (memoryMb: number): number => Math.max(1, memoryMb / USAGE_BASE_MB);

/** The time a workroom was open, up to now or until it closed, and what it counts as. */
export interface WorkroomTime {
  readonly seconds: number;
  readonly factor: number;
  /** `seconds` times `factor`, whole seconds. */
  readonly chargedSeconds: number;
}

export const workroomTime = (
  room: {
    readonly memoryMb: number;
    readonly openedAt: Date | null;
    readonly closedAt: Date | null;
  },
  now: Date,
): WorkroomTime => {
  const factor = usageFactor(room.memoryMb);
  if (!room.openedAt) return { seconds: 0, factor, chargedSeconds: 0 };
  const end = room.closedAt ?? now;
  const seconds = Math.max(0, Math.floor((end.getTime() - room.openedAt.getTime()) / 1000));
  return { seconds, factor, chargedSeconds: Math.floor(seconds * factor) };
};
