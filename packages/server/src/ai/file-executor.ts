import { chmod, mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describeError, type Logger } from "../database.ts";
import type {
  AiExecutor,
  ExecutorHooks,
  ExecutorTool,
  TaskLaunch,
  WorkroomLaunch,
} from "./executor.ts";

/**
 * An executor that runs nothing, for the browser tests: it hands the grant of a workroom and the
 * token of each task over as files only this user can read, where the test plays the keeper (it
 * opens the AI page and gives it the grant) and the AI tool (`animaquill mcp --task` with the
 * task's folder), and says at once that what it was told is done. The files lie where the executor
 * on this machine will keep them (`<folder>/<workroom>/grant`, `<folder>/<workroom>/tasks/<task>/
 * token`): folders 700, files 600, gone with their workroom or task.
 *
 * Only where a deployment says so for its tests (`AQ_TEST_AI=1` of `npx animaquill`): it offers the
 * probe to everyone, and its files are as good as the grant to whoever reads them.
 */

/** The probe, for everyone: the tool of the tests. */
export const PROBE_TOOLS: readonly ExecutorTool[] = [
  { tool: "probe", kinds: ["probe"], memoryMb: 256 },
];

export class FileExecutor implements AiExecutor {
  readonly kind = "host" as const;
  readonly #folder: string;
  readonly #log: Logger;
  #hooks: ExecutorHooks | undefined;
  /** The workroom of each task it started, to find its folder. */
  readonly #rooms = new Map<string, string>();

  constructor(folder: string, log: Logger) {
    this.#folder = folder;
    this.#log = log;
  }

  attach(hooks: ExecutorHooks) {
    this.#hooks = hooks;
  }

  tools() {
    return PROBE_TOOLS;
  }

  #roomFolder(room: string) {
    return join(this.#folder, room);
  }

  /** Writes a secret into a file only this user reads, in a folder only this user enters. */
  async #keep(folder: string, name: string, secret: string) {
    await mkdir(folder, { recursive: true, mode: 0o700 });
    await chmod(folder, 0o700);
    const file = join(folder, name);
    await rm(file, { force: true });
    await writeFile(file, secret, { mode: 0o600, flag: "wx" });
  }

  #then(what: string, work: () => Promise<void>) {
    void work().catch((error: unknown) =>
      this.#log.warn({ err: describeError(error) }, `the executor of the tests could not ${what}`),
    );
  }

  open(launch: WorkroomLaunch) {
    this.#then("open a workroom", async () => {
      await mkdir(this.#folder, { recursive: true, mode: 0o700 });
      await this.#keep(this.#roomFolder(launch.room), "grant", launch.grant);
      await this.#hooks?.opened(launch.room);
    });
  }

  startTask(room: string, launch: TaskLaunch) {
    this.#rooms.set(launch.task, room);
    this.#then("start a task", async () => {
      await mkdir(join(this.#roomFolder(room), "tasks"), { recursive: true, mode: 0o700 });
      await this.#keep(join(this.#roomFolder(room), "tasks", launch.task), "token", launch.token);
      await this.#hooks?.taskStarted(launch.task);
    });
  }

  stopTask(room: string, task: string) {
    this.#rooms.delete(task);
    this.#then("stop a task", async () => {
      await rm(join(this.#roomFolder(room), "tasks", task), { recursive: true, force: true });
      await this.#hooks?.taskEnded(task, { kind: "executor", detail: "stopped" });
    });
  }

  close(room: string) {
    this.#then("close a workroom", async () => {
      await rm(this.#roomFolder(room), { recursive: true, force: true });
      await this.#hooks?.closed(room);
    });
  }
}
