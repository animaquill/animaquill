import { describeError, type Logger } from "../database.ts";
import type { Jobs } from "../jobs.ts";
import type { Workrooms } from "./workrooms.ts";

/** The queue of pg-boss of the sweep of cloud AI, see `Workrooms.sweep`. */
export const AI_SWEEP_QUEUE = "ai-sweep";

/**
 * Runs the sweep of cloud AI every minute, in this process, which has the executor: one run a
 * minute, however many APIs. What happens between two runs (a task that ends, a workroom that
 * closes) is taken care of as it happens; the sweep is for time going by. What fails waits for the
 * next run.
 */
export const scheduleAiSweep = async (boss: Jobs, workrooms: Workrooms, log: Logger) => {
  const queue = { retryLimit: 0, expireInSeconds: 5 * 60, deleteAfterSeconds: 3600 };
  await boss.createQueue(AI_SWEEP_QUEUE, { policy: "stately", ...queue });
  await boss.updateQueue(AI_SWEEP_QUEUE, queue);
  await boss.schedule(AI_SWEEP_QUEUE, "* * * * *");
  await boss.work(AI_SWEEP_QUEUE, async () => {
    try {
      const done = await workrooms.sweep();
      if (done.closed + done.failed + done.calls + done.forgotten > 0)
        log.info({ ...done }, "cloud AI looked after");
    } catch (error) {
      log.warn({ err: describeError(error) }, "cloud AI was not looked after");
    }
  });
};
