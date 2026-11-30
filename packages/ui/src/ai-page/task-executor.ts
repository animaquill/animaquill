import { aiTask } from "@animaquill/core";
import type { AiPageTask, ToAiPage } from "@animaquill/tools/ai-page";
import type { BridgeResult } from "@animaquill/tools";
import type { BridgeExecutor, BridgeExecutorOptions } from "../local-ai/bridge/executor.ts";

/**
 * The calls of the tasks of a workroom of cloud AI, on its page (ai-page/session.ts): each task is
 * a session of its own of the same executor as the AI tools on people's computers (`BridgeExecutor`),
 * with what it read and changed of its own (`CallerState`), and its changes as one batch a turn,
 * `ai:<task>-<turn>`, which people take back as a whole. A call runs only on the document its task
 * writes now, and only for a task the backend says runs in the workroom.
 */

const failed = (text: string): BridgeResult => ({ text, isError: true });

export class TaskCalls {
  readonly #executor: BridgeExecutor;
  /** The tasks that run, as the backend said last. */
  #tasks = new Map<string, AiPageTask>();

  /** `executor` makes the executor, given how its sessions' batches go. */
  constructor(executor: (options: Pick<BridgeExecutorOptions, "originOf">) => BridgeExecutor) {
    this.#executor = executor({
      originOf: (task) => aiTask(`${task}-${this.#tasks.get(task)?.turn ?? 0}`),
    });
  }

  /** The tasks that run now. */
  tasks(tasks: readonly AiPageTask[]): void {
    this.#tasks = new Map(tasks.map((task) => [task.task, task]));
  }

  get running(): readonly AiPageTask[] {
    return [...this.#tasks.values()];
  }

  /** Runs a call of a task, or says why not. */
  run(call: Extract<ToAiPage, { t: "call" }>): Promise<BridgeResult> {
    const task = this.#tasks.get(call.task);
    if (!task)
      return Promise.resolve(
        failed(
          "error task-ended: the editor on the server has no such task running, so nothing was done.",
        ),
      );
    return this.#executor.run({
      call: call.call,
      session: call.task,
      answer: call.answer,
      tool: call.tool,
      args: call.args,
      // Its task's document: the page runs it on no other.
      project: { mode: "online", key: task.project },
      ...(call.again && { again: true }),
    });
  }

  cancel(call: string): void {
    this.#executor.cancel(call);
  }
}
