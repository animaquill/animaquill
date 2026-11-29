import { eq } from "drizzle-orm";
import type { Executor } from "../../database.ts";
import { MOVING_PHASES, repoMoves } from "../../schema.ts";

/**
 * Whether a project's repository is being moved to GitHub (archive/move/): what else would change
 * its repository or its working copy (another repository, starting archiving over, letting go of
 * the copy) waits until the move is done or cancelled.
 */
export const isMoving = async (db: Executor, projectId: string): Promise<boolean> => {
  const [row] = await db
    .select({ phase: repoMoves.phase })
    .from(repoMoves)
    .where(eq(repoMoves.projectId, projectId));
  return row !== undefined && MOVING_PHASES.includes(row.phase);
};
