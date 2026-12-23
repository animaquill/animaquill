/** What a tool answers that the user holds back: a plan first, no, or the task stopped. */

/** What a change answers that the user saw and did not allow. */
export const DECLINED =
  "error declined: the user was shown this change and did not allow it. Nothing was written, and no later change of this answer runs.";
/**
 * What a change answers that the user did not allow, saying what to do instead: their words as a
 * JSON string, so that no line or quote of theirs reads as more of the result.
 */
export const declinedWith = (said: string) => `${DECLINED}\nThe user said: ${JSON.stringify(said)}`;
/** What a change answers that waited for the user while the task stopped. */
export const STOPPED =
  "error stopped: the task stopped while this change waited for the user. Nothing was written.";
/** What a call answers that waited for an export while the task stopped: the export goes on. */
export const STOPPED_WAITING = (what: string, id: string) =>
  `error stopped: the task was stopped while it waited. The ${what} ${id} goes on by itself, and the user can stop it in the editor; {"action":"status","export":${JSON.stringify(id)}} gives what came of it.`;

/**
 * What every tool that changes the project answers while people asked for a plan first, whatever
 * its parameters: nothing was written, and it is no failure (nothing after it is held back).
 */
export const PLAN_FIRST =
  'error plan-first: the user asked for a plan first, so nothing in this turn changes the project. Nothing was written. Reading and looking work as always; the plan goes to the user with aq_propose kind "plan".';
