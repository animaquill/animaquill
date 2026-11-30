import type { Tx } from "../database.ts";

/**
 * Whether a person may start a task of cloud AI now, besides what the server checks itself (that
 * they are not disabled, may change the project, and are under their limits): whether cloud AI is
 * on for them, and whether they have time of it left, which is a deployment's to say. Asked in the
 * transaction that queues the task, with the person held, so that what it says holds for it.
 *
 * A refusal is a word the API answers with (`{error: <word>}`), such as "off", "access" or "quota".
 */
export interface AiPolicy {
  mayStart(tx: Tx, userId: string): Promise<{ readonly refused: string } | undefined>;
}

/**
 * Everyone who may use the server may: who may use cloud AI at all is the executor's to say, as
 * one on this machine is only for those its deployment names.
 */
export const EVERYONE_MAY: AiPolicy = { mayStart: async () => undefined };
