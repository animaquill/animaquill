import { isInside, type Point } from "@animaquill/core";
import type { OverlayScene, Grip } from "./scene-of.ts";

/** How far from a handle the pointer can be and still grab it, in pixels. A finger needs more. */
export const REACH = 7;
const TOUCH_REACH = 16;

/** What is under the pointer. */
export interface Hit {
  /** A grip, or `body <clip>`, see `OverlaySnapshot`. */
  readonly what: string;
  readonly cursor: string;
  /** The grip, if it is one. */
  readonly grip?: Grip;
  /** The clip, if it is one: pressing it selects it unless it is the one with handles. */
  readonly body?: { readonly clip: string; readonly isTarget: boolean };
}

/**
 * What is under the pointer: a handle first, then the clip with handles, then any clip, front first.
 */
export function pickAt(
  scene: OverlayScene,
  pointer: Point,
  { touch }: { readonly touch: boolean },
): Hit | undefined {
  let best: Grip | undefined;
  let nearest = touch ? TOUCH_REACH : REACH;
  for (const grip of scene.grips) {
    const distance = Math.hypot(grip.at.x - pointer.x, grip.at.y - pointer.y);
    // What is drawn later is on top, and wins at the same distance.
    if (distance <= nearest) {
      best = grip;
      nearest = distance;
    }
  }
  if (best) return { what: best.id, cursor: best.cursor, grip: best };
  const { target } = scene;
  if (target && isInside(target.corners, pointer)) {
    return {
      what: `body ${target.clip}`,
      cursor: "move",
      body: { clip: target.clip, isTarget: true },
    };
  }
  const body = scene.bodies.find(({ corners }) => isInside(corners, pointer));
  if (!body) return undefined;
  return {
    what: `body ${body.clip}`,
    cursor: "default",
    body: { clip: body.clip, isTarget: false },
  };
}
