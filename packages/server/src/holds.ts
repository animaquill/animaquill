import type { Executor } from "./database.ts";

/**
 * What else may still change a project besides people's windows: a workroom of cloud AI that is
 * not done with (ai/workrooms.ts, `WORKROOM_HOLDS`), and whatever a deployment has of its own. While one does, the working copy
 * of the project is not let go of (`SyncHub.release`). Asked in the transaction that holds the
 * project's row, so that what it says holds until that ends.
 */
export interface ProjectHolds {
  busy(tx: Executor, projectId: string): Promise<boolean>;
}

/** Nothing else changes projects. */
export const NO_HOLDS: ProjectHolds = { busy: async () => false };

/** Holds where any of them does. */
export const anyHolds = (...holds: readonly ProjectHolds[]): ProjectHolds => ({
  async busy(tx, projectId) {
    for (const each of holds) if (await each.busy(tx, projectId)) return true;
    return false;
  },
});
