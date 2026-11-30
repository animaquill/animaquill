import type {
  AiExecutor,
  ExecutorHooks,
  ExecutorTool,
  TaskLaunch,
  WorkroomLaunch,
} from "../ai/executor.ts";

/** What a fake executor was told, in order. */
export type ExecutorCommand =
  | { readonly kind: "open"; readonly room: string; readonly launch: WorkroomLaunch }
  | {
      readonly kind: "startTask";
      readonly room: string;
      readonly task: string;
      readonly launch: TaskLaunch;
    }
  | { readonly kind: "stopTask"; readonly room: string; readonly task: string }
  | { readonly kind: "close"; readonly room: string };

/** The tools of the tests: as the defaults of a deployment, a probe besides. */
export const FAKE_TOOLS: readonly ExecutorTool[] = [
  { tool: "pi", kinds: ["chat"], memoryMb: 512 },
  { tool: "claude-code", kinds: ["chat", "terminal"], memoryMb: 1024 },
  { tool: "codex", kinds: ["chat", "terminal"], memoryMb: 1024 },
  { tool: "probe", kinds: ["probe"], memoryMb: 256, internal: true },
];

/**
 * An executor that runs nothing: it notes what it is told, and the test says what happened through
 * `hooks`, when it wants to, as a real one would later.
 */
export class FakeExecutor implements AiExecutor {
  readonly kind = "host" as const;
  readonly commands: ExecutorCommand[] = [];
  #hooks: ExecutorHooks | undefined;
  #tools: readonly ExecutorTool[];

  constructor(tools: readonly ExecutorTool[] = FAKE_TOOLS) {
    this.#tools = tools;
  }

  get hooks(): ExecutorHooks {
    if (!this.#hooks) throw new Error("no Workrooms has this executor");
    return this.#hooks;
  }

  attach(hooks: ExecutorHooks) {
    this.#hooks = hooks;
  }

  tools() {
    return this.#tools;
  }

  open(launch: WorkroomLaunch) {
    this.commands.push({ kind: "open", room: launch.room, launch });
  }

  startTask(room: string, launch: TaskLaunch) {
    this.commands.push({ kind: "startTask", room, task: launch.task, launch });
  }

  stopTask(room: string, task: string) {
    this.commands.push({ kind: "stopTask", room, task });
  }

  close(room: string) {
    this.commands.push({ kind: "close", room });
  }

  /** What it was told since the last time this was asked. */
  take(): ExecutorCommand[] {
    return this.commands.splice(0);
  }
}
