import { describeError, type Db, type Logger } from "../../database.ts";
import type { Jobs } from "../../jobs.ts";
import { movesToGoOn, type RepoMover } from "./mover.ts";

/**
 * The queue of moves of repositories here to GitHub (mover.ts): the API queues one as people start
 * it or go on with it, the worker runs them one at a time (each takes the line to GitHub as long as
 * it goes), queues one that waits again for when it is due, and every ten minutes, and as it
 * starts, queues every move that goes on, or is not tidied up yet: a move whose job got lost, or
 * whose worker was killed, goes on all the same. A project waits in the queue at most once
 * (`singletonKey`, policy "stately").
 */

export const MOVE_QUEUE = "repo-move";
export const MOVE_SWEEP_QUEUE = "repo-move-sweep";

export interface MoveJob {
  readonly project: string;
}

export const setUpMoveQueues = async (boss: Jobs): Promise<void> => {
  const moves = {
    // A move keeps its own count of tries, and its own waits.
    retryLimit: 0,
    // Gigabytes of large files at a slow line, and some: a worker that stops says so sooner, by
    // its heartbeat, and the sweep queues the move again.
    expireInSeconds: 12 * 3600,
    heartbeatSeconds: 30,
    deleteAfterSeconds: 24 * 3600,
  };
  const sweeps = {
    retryLimit: 0,
    expireInSeconds: 600,
    heartbeatSeconds: 30,
    deleteAfterSeconds: 3600,
  };
  await boss.createQueue(MOVE_QUEUE, { policy: "stately", ...moves });
  await boss.createQueue(MOVE_SWEEP_QUEUE, { policy: "stately", ...sweeps });
  await boss.updateQueue(MOVE_QUEUE, moves);
  await boss.updateQueue(MOVE_SWEEP_QUEUE, sweeps);
};

/** Queues the move of a project, from `at` on, unless one waits already. */
export const enqueueMove = async (boss: Jobs, project: string, at?: Date): Promise<void> => {
  await boss.send(
    MOVE_QUEUE,
    { project },
    { singletonKey: project, ...(at !== undefined && { startAfter: at }) },
  );
};

/** Queues every move that goes on, see above. Resolves to how many. */
export const requeueMoves = async (db: Db, boss: Jobs): Promise<number> => {
  const due = await movesToGoOn(db);
  for (const move of due) await enqueueMove(boss, move.projectId, move.at ?? undefined);
  return due.length;
};

/** The worker's part: moving, one at a time, and the sweep. */
export const startMoving = async (
  boss: Jobs,
  options: { readonly db: Db; readonly mover: RepoMover; readonly log: Logger },
): Promise<void> => {
  const { db, mover, log } = options;
  await setUpMoveQueues(boss);
  await boss.work<MoveJob>(MOVE_QUEUE, { localConcurrency: 1, batchSize: 1 }, async ([job]) => {
    if (!job) return;
    const outcome = await mover.run(job.data.project);
    if (outcome.kind === "waiting")
      await enqueueMove(boss, job.data.project, outcome.at).catch((error: unknown) => {
        log.warn({ err: describeError(error), project: job.data.project }, "no move queued");
      });
    return { kind: outcome.kind };
  });
  await boss.schedule(MOVE_SWEEP_QUEUE, "*/10 * * * *");
  await boss.work(MOVE_SWEEP_QUEUE, async () => {
    await requeueMoves(db, boss);
  });
  const queued = await requeueMoves(db, boss);
  if (queued > 0) log.info({ moves: queued }, "moves to GitHub go on");
};
