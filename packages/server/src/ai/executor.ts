import type { TaskKind, TaskReason, TaskTool, WorkroomReason } from "./rules.ts";

/**
 * What starts and stops the page and the AI tools of workrooms: the one way a deployment runs cloud
 * AI. The server keeps what is what (`ai_workrooms`, `ai_tasks`, see workrooms.ts); an executor is
 * told what to do and says what happened, through `ExecutorHooks`, and keeps nothing of its own
 * that the server goes by (what it keeps is where things run).
 *
 * Every command may come again, as the sweep sends again what should have happened and did not:
 * an executor does each once, by the id of the workroom or task, and says again what it did. None
 * waits for what it starts: it says through the hooks, later.
 *
 * A deployment without one has no cloud AI: `/api/ai/tasks` says `unavailable`.
 */
export interface AiExecutor {
  /** Where it runs things, as `ai_workrooms.executor` notes: on this machine, or in containers. */
  readonly kind: "host" | "gvisor";
  /** Where it says what happened: `Workrooms` gives its hooks once, as it is made. */
  attach(hooks: ExecutorHooks): void;
  /** The tools it can run, and the memory each takes of a workroom's (`memoryMb`). */
  tools(): readonly ExecutorTool[];
  /** Opens a workroom: `hooks.opened` once it is there, `hooks.failed` where it cannot be. */
  open(room: WorkroomLaunch): void;
  /** Starts a task in an open workroom: `hooks.taskStarted`, later `hooks.taskEnded`. */
  startTask(room: string, task: TaskLaunch): void;
  /** Stops a task: `hooks.taskEnded` once it is. Also for one it does not know: say so, ended. */
  stopTask(room: string, task: string): void;
  /** Closes a workroom with whatever runs in it: `hooks.closed` once it is gone. */
  close(room: string): void;
}

export interface ExecutorTool {
  readonly tool: TaskTool;
  /** The kinds of task it runs as. */
  readonly kinds: readonly TaskKind[];
  /**
   * What it takes of the memory of its workroom's tools, as it is counted: tasks run beside each
   * other while theirs together fit, and wait otherwise.
   */
  readonly memoryMb: number;
  /** Only for admins and tests, as the probe: people cannot start it. */
  readonly internal?: boolean;
}

export interface WorkroomLaunch {
  readonly room: string;
  readonly userId: string;
  readonly projectId: string;
  /** Its memory, page and tools together, and the parts of it. */
  readonly memoryMb: number;
  readonly pageMemoryMb: number;
  readonly toolsMemoryMb: number;
  /**
   * The token its page works with (`aqw_`, see secrets.ts and auth/grants.ts), which the executor
   * hands the page and nothing else: never in an address, a command line, the environment of a
   * process or a log. Told again, it is a new one, and the one before no longer works: the executor
   * hands its page the newest.
   */
  readonly grant: string;
}

export interface TaskLaunch {
  readonly task: string;
  readonly tool: TaskTool;
  readonly kind: TaskKind;
  readonly memoryMb: number;
  /**
   * The token its AI tool calls the tools with (`aqt_`, through `animaquill mcp --task`, see
   * ai/relay.ts), which the executor hands the tool as a file only it can read: never in an
   * address, a command line, the environment of a process or a log. Told again, it is a new one, as
   * the grant.
   */
  readonly token: string;
}

/** What an executor says, which `Workrooms` takes in. Each may come more than once. */
export interface ExecutorHooks {
  /** The workroom is there: its tasks that wait start. */
  opened(room: string): Promise<void>;
  /** It waits for room on a server: said to the person, and its time to open starts again. */
  waiting(room: string): Promise<void>;
  /** It could not be opened, or broke down: it and its tasks are over. */
  failed(room: string, reason: WorkroomReason): Promise<void>;
  /** It is gone, as it was told. */
  closed(room: string): Promise<void>;
  taskStarted(task: string): Promise<void>;
  /** The task ended, by itself or as it was told. */
  taskEnded(task: string, reason: TaskReason): Promise<void>;
  /** A turn of the task began (it runs) or ended (it waits for the person). */
  turn(task: string, phase: "began" | "ended"): Promise<void>;
}
