import type { ReadinessStretch } from "../preview/readiness.ts";
import { RULER_HEIGHT, type TimelineEditor } from "./editor.ts";
import { hasMoved, type Pointer } from "./gestures.ts";

/** How far up from the bottom of the ruler a stretch can be pointed at: more than its line. */
export const READINESS_REACH = 6;
/** Short stretches stay something to point at. */
const MIN_WIDTH = 4;

/** Tells stretches apart, also as one grows. */
export const keyOf = ({ kind, from }: ReadinessStretch): string => `${kind} ${from}`;

/** Where a stretch is on the ruler, in pixels, or undefined while it is out of sight. */
export function placeOf(
  editor: Pick<TimelineEditor, "xAt" | "width">,
  { from, to }: ReadinessStretch,
): { readonly left: number; readonly width: number } | undefined {
  const left = Math.max(editor.xAt(from), 0);
  const right = Math.min(editor.xAt(to), editor.width);
  return right > left ? { left, width: Math.max(right - left, MIN_WIDTH) } : undefined;
}

/**
 * The stretch under the pointer. The line lies over the ruler, which keeps the press: what can be
 * taken there, as a marker, an end of what is marked or that of the timeline, comes first.
 */
export function stretchAt(
  editor: Pick<TimelineEditor, "xAt" | "width" | "hitAt">,
  stretches: readonly ReadinessStretch[],
  pointer: Pointer,
): ReadinessStretch | undefined {
  const { x, y } = pointer;
  if (stretches.length === 0 || y < RULER_HEIGHT - READINESS_REACH || y >= RULER_HEIGHT) {
    return undefined;
  }
  const hit = editor.hitAt(pointer);
  const isFree = hit.kind === "ruler" || (hit.kind === "marks" && hit.part === "both");
  if (!isFree) return undefined;
  return stretches.find((stretch) => {
    const place = placeOf(editor, stretch);
    return place !== undefined && x >= place.left && x < place.left + place.width;
  });
}

export interface StretchEvents {
  /** The pointer came to a stretch, at this place in the window, or left the last one. */
  over(stretch: ReadinessStretch | undefined, x: number): void;
  /** Some press began, wherever that was. */
  press(): void;
  /** A press on a stretch ended where it was. */
  click(stretch: ReadinessStretch, x: number): void;
}

/** Follows the pointer over the stage without taking anything from it. Returns what stops that. */
export function followStretches(
  stage: HTMLElement,
  find: (event: PointerEvent) => ReadinessStretch | undefined,
  events: StretchEvents,
): () => void {
  let under: string | undefined;
  let press: { readonly id: number; readonly key: string; readonly at: Pointer } | undefined;
  const placeIn = ({ clientX: x, clientY: y }: PointerEvent): Pointer => ({
    x,
    y,
    shift: false,
    alt: false,
    mod: false,
  });
  const go = (stretch: ReadinessStretch | undefined, x: number) => {
    const key = stretch && keyOf(stretch);
    if (key === under) return;
    under = key;
    events.over(stretch, x);
  };
  const stop = new AbortController();
  const on = (type: `pointer${string}`, run: (event: PointerEvent) => void) =>
    stage.addEventListener(type, (event) => run(event as PointerEvent), { signal: stop.signal });
  on("pointermove", (event) => {
    if (press && hasMoved(press.at, placeIn(event))) press = undefined;
    // A drag is about what it holds, and a finger points at nothing without touching it.
    if (event.pointerType === "touch") return;
    go(event.buttons === 0 ? find(event) : undefined, event.clientX);
  });
  on("pointerdown", (event) => {
    events.press();
    const stretch = event.button === 0 && event.isPrimary ? find(event) : undefined;
    press = stretch && { id: event.pointerId, key: keyOf(stretch), at: placeIn(event) };
  });
  on("pointerup", (event) => {
    const pressed = press?.id === event.pointerId ? press : undefined;
    press = undefined;
    if (!pressed || hasMoved(pressed.at, placeIn(event))) return;
    const stretch = find(event);
    if (stretch && keyOf(stretch) === pressed.key) events.click(stretch, event.clientX);
  });
  on("pointercancel", () => {
    press = undefined;
  });
  on("pointerleave", () => go(undefined, 0));
  return () => stop.abort();
}
