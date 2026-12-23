import { builtInTransition, curveFor, isEvenSpeed } from "@animaquill/schema";
import type { SpeedCurve, TransitionMedia, TransitionUse } from "@animaquill/schema";

/** As much of a transition as its speed goes by. */
interface Spoken {
  readonly type?: string | undefined;
  readonly curve?: SpeedCurve | undefined;
}

/**
 * How a transition goes that a command puts somewhere: the way it says. One that says nothing goes
 * on the way the same one there did, and a new one goes the way it does by itself, so that it comes
 * out the same for a click, a script and AI. An even speed is said by an even curve, and kept as none, as
 * the format has it.
 */
export function atItsSpeed<T extends Spoken>(
  wanted: T,
  media: TransitionMedia,
  use: TransitionUse,
  current?: Spoken,
): T {
  const { curve, ...rest } = wanted;
  const goes =
    curve ??
    (current && current.type === wanted.type
      ? current.curve
      : curveFor(builtInTransition(media, wanted.type)?.curve, use));
  return (goes && !isEvenSpeed(goes) ? { ...rest, curve: goes } : rest) as T;
}
