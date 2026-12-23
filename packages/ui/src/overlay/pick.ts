import { isInside, type Point } from "@animaquill/core";
import type { OverlayScene, Grip, SceneElement } from "./scene-of.ts";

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
 * The anchor starts in the middle of the picture, which is where people take hold of it to move it.
 * So it lets the pointer through, unless `anchors` says that people work with it.
 */
export function pickAt(
  scene: OverlayScene,
  pointer: Point,
  { touch, anchors }: { readonly touch: boolean; readonly anchors: boolean },
): Hit | undefined {
  let best: Grip | undefined;
  let nearest = touch ? TOUCH_REACH : REACH;
  for (const grip of scene.grips) {
    if (grip.role === "anchor" && !anchors) continue;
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

/**
 * The element of the scene with handles that is under the pointer, whose hit is `what`: the one its
 * handle is of, else the front one the pointer is in, as far as nothing else is over the clip there.
 */
export function elementAt(
  { elements, target }: OverlayScene,
  pointer: Point,
  what: string | undefined,
): SceneElement | undefined {
  const held = elements.find(({ grips }) => what !== undefined && grips.includes(what));
  if (held || !target || what !== `body ${target.clip}`) return held;
  return elements.findLast(({ corners }) => corners.length > 0 && isInside(corners, pointer));
}

/** The box around points. */
export function boundsOf(corners: readonly Point[]) {
  const xs = corners.map(({ x }) => x);
  const ys = corners.map(({ y }) => y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}
