import {
  showsAt,
  type PlannedTransition,
  type RenderJoin,
  type RenderLayer,
} from "@animaquill/core";
import { builtInTransition } from "@animaquill/schema";
import type { Gesture } from "./gestures.ts";

/** Several selected clips on the picture, which go together wherever people take hold of them. */

/**
 * Whether a transition takes all of a clip somewhere else on the picture, as one that pushes it out
 * does. Of those that move, these are the ones that also go from one clip to the next: the others
 * only have it come from a short way off.
 */
function carries({ how }: PlannedTransition): boolean {
  const spec = builtInTransition("picture", how.type);
  return spec?.group === "motion" && spec.uses.includes("join");
}

/**
 * Whether a clip is somewhere else on the picture at this moment than its own place says, as a
 * transition carries it: people do not see it where its frame is.
 */
export function isCarried(
  { id, enter, exit }: Pick<RenderLayer, "id" | "enter" | "exit">,
  joins: readonly RenderJoin[],
  seconds: number,
): boolean {
  const own = joins.filter(({ from, to }) => from === id || to === id);
  return [enter, exit, ...own].some(
    (transition) => transition !== undefined && showsAt(transition, seconds) && carries(transition),
  );
}

/**
 * One drag of several clips. It goes by the one that people took hold of, and stops when that goes
 * away. Any other that goes away stays out of it from then on, and the rest goes on.
 */
export function together(held: Gesture, others: readonly Gesture[]): Gesture {
  return {
    edits(pointer) {
      const own = held.edits(pointer);
      return own && [...own, ...others.flatMap((other) => other.edits(pointer) ?? [])];
    },
  };
}
