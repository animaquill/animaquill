import { isInside, type Point } from "@animaquill/core";
import { isCovered, isNear } from "./cover.ts";
import { isInRoundFrame } from "./round-frame.ts";
import type { Body, OverlayScene, Grip, SceneElement } from "./scene-of.ts";

/**
 * How far from a handle, or from a thin line, the pointer can be and still be on it, in pixels. A
 * finger needs more.
 */
export const REACH = 7;
const TOUCH_REACH = 16;
const reachOf = (touch: boolean) => (touch ? TOUCH_REACH : REACH);

/** At most this many scenes are asked at once what is in them, the ones in front first. */
const MOST_ASKED = 8;

/** What is under the pointer. */
export interface Hit {
  /** A grip, `element <clip> <id>` or `body <clip>`, see `OverlaySnapshot`. */
  readonly what: string;
  readonly cursor: string;
  /** The grip, if it is one, or the one that moves the element. */
  readonly grip?: Grip;
  /** The clip, also where the pointer is on an element of its scene. */
  readonly body?: {
    readonly clip: string;
    /**
     * Whether it is selected and can be dragged from here, alone or with others: see `readyAt`. A
     * press on any other clip selects it.
     */
    readonly isReady: boolean;
  };
}

/** With its clip: two scenes can have something by the same id. */
const whatOf = ({ clip, id }: SceneElement): string => `element ${clip} ${id}`;
const whatOfBody = ({ clip }: Pick<Body, "clip">): string => `body ${clip}`;

/** The element that `what` is about, by one of its handles or its frame, see `Hit`. */
export function elementOf(
  { elements, ahead }: OverlayScene,
  what: string | undefined,
): SceneElement | undefined {
  if (what === undefined) return undefined;
  return [...elements, ...ahead].find(
    (element) => element.grips.includes(what) || whatOf(element) === what,
  );
}

/** What has a frame with its name on it while the pointer is on `what`: what a press takes hold of. */
export function framedBy(
  scene: OverlayScene,
  what: string | undefined,
): { readonly name: string; readonly corners: readonly Point[] } | undefined {
  const element = elementOf(scene, what);
  if (element) return element;
  const body = scene.bodies.find((one) => one.name !== undefined && whatOfBody(one) === what);
  // One that may turn out to be clear there waits for that, or its frame would come and go.
  if (body?.name === undefined || (body.isScene && !body.cover)) return undefined;
  return { name: body.name, corners: body.frame ?? body.corners };
}

const middleOf = (corners: readonly Point[]): Point => ({
  x: corners.reduce((sum, { x }) => sum + x, 0) / corners.length,
  y: corners.reduce((sum, { y }) => sum + y, 0) / corners.length,
});

/** Whether a frame goes around all of another one, as that of a background does, up to a pixel. */
export function goesAround(frame: readonly Point[], inner: readonly Point[]): boolean {
  const middle = middleOf(inner);
  return inner.every(({ x, y }) => {
    const [dx, dy] = [middle.x - x, middle.y - y];
    const length = Math.hypot(dx, dy) || 1;
    return isInside(frame, { x: x + (dx / length) * 2, y: y + (dy / length) * 2 });
  });
}

/** Twice the area of a frame, which can be turned. */
function sizeOf([a, b, , d]: readonly Point[]): number {
  if (!a || !b || !d) return 0;
  return Math.abs((b.x - a.x) * (d.y - a.y) - (b.y - a.y) * (d.x - a.x));
}

/**
 * The one of these elements that the pointer is on: of those whose shape it is on the one in front,
 * which is the later one, as a scene lists them from the back to the front (`aq.object` has `zIndex`
 * for that); where it is only in the corners that they round off, the one in front there. But what
 * is all within the frame of that one, as what somebody holds, is what people mean when they point
 * at it: nothing else of it could be pointed at. Not where the scene says that it is further back:
 * then it is hidden behind that one, and nobody sees it there.
 */
function pointedAt(elements: readonly SceneElement[], pointer: Point): SceneElement | undefined {
  const within = elements.filter(({ corners }) => isInside(corners, pointer));
  const on = within.filter(({ corners, round }) => isInRoundFrame(corners, round, pointer));
  const front = on.at(-1) ?? within.at(-1);
  if (!front) return undefined;
  let found = front;
  let smallest = sizeOf(front.corners);
  for (const element of on) {
    if (element.zIndex < front.zIndex) continue;
    const size = sizeOf(element.corners);
    // Only a smaller one: of two of a size the one in front stays.
    if (size >= sizeOf(front.corners) || size > smallest) continue;
    if (!goesAround(front.corners, element.corners)) continue;
    found = element;
    smallest = size;
  }
  return found;
}

/**
 * What a press takes hold of in the scene of a clip: something that has a handle to move it. One
 * that goes around all of the clip leaves the press to the clip, and keeps its handle.
 */
function graspedIn(
  { clip, corners }: Body,
  elements: readonly SceneElement[],
  pointer: Point,
): SceneElement | undefined {
  const movable = elements.filter(
    (element) => element.clip === clip && element.move && !goesAround(element.corners, corners),
  );
  return pointedAt(movable, pointer);
}

/** What a press on a clip takes hold of: something in its scene, or else all of it. */
function bodyHit(
  body: Body,
  isReady: boolean,
  elements: readonly SceneElement[],
  pointer: Point,
): Hit {
  const element = graspedIn(body, elements, pointer);
  if (!element?.move) return wholeHit(body, isReady);
  const on = { clip: body.clip, isReady };
  return { what: whatOf(element), cursor: "move", grip: element.move, body: on };
}

/** All of a clip, whatever of its scene is there. */
export function wholeHit(body: Pick<Body, "clip" | "name">, isReady: boolean): Hit {
  const isFramed = isReady || body.name !== undefined;
  const on = { clip: body.clip, isReady };
  return { what: whatOfBody(body), cursor: isFramed ? "move" : "default", body: on };
}

/**
 * Whether a clip has something where the pointer is: this is what each press, click and menu goes
 * by, so that what is behind it can be reached where it is clear. Of a scene that is something it
 * said the place of, or what its picture shows there, of a text its lines, and of anything else all
 * of its frame. Undefined for a scene whose picture is not known yet, which may have something
 * anywhere.
 */
function hasSomethingAt(
  body: Body,
  { elements, ahead }: OverlayScene,
  pointer: Point,
  touch: boolean,
): boolean | undefined {
  const { clip, corners, lines, isScene, cover } = body;
  if (!isInside(corners, pointer)) return false;
  const reach = reachOf(touch);
  if (lines) return lines.some((line) => isNear(line, pointer, reach));
  if (!isScene) return true;
  // What goes around all of the clip, as all that is in it does, says nothing about this place.
  const isOn = (element: SceneElement) =>
    element.clip === clip &&
    isInRoundFrame(element.corners, element.round, pointer) &&
    !goesAround(element.corners, corners);
  return (
    elements.some(isOn) || ahead.some(isOn) || (cover && isCovered(cover, corners, pointer, reach))
  );
}

/**
 * Whether a clip has something over most of the picture, as a background, a grain or a vignette does.
 * A scene that fills the picture with a few words on it does not: it does as far as nobody knows yet.
 */
export const isAllOver = ({ fills, lines, cover }: Body): boolean =>
  fills && !lines && (cover?.isMost ?? true);

/**
 * Whether a drag from here draws a frame to select with, rather than moving something: where there is
 * nothing, and on a clip that does not light up under the pointer, as a background that nobody
 * selected. What a press takes hold of has a frame that people see before they press.
 */
export function startsMarquee({ bodies }: OverlayScene, hit: Hit | undefined): boolean {
  if (!hit) return true;
  const { grip, body } = hit;
  if (grip || !body || body.isReady) return false;
  return bodies.find(({ clip }) => clip === body.clip)?.name === undefined;
}

/** Whether it is what other things are in front of, rather than one of them. */
const isBackground = (body: Body): boolean => isAllOver({ ...body, fills: body.isLarge });

/**
 * Whether people work in the picture with this clip, rather than in a frame that they see: it covers
 * the picture, or most of it with something only here and there, as a title does that was moved a
 * bit. `undefined` while nobody knows what it shows.
 */
const isOpen = ({ fills, isLarge, isScene, cover }: Body): boolean | undefined =>
  fills || (isLarge && isScene === true && cover && !cover.isMost);

/**
 * What is selected and can be dragged from here, front first: the clip with handles, or of several
 * that go together those whose frames the pointer is in.
 */
const readyAt = ({ bodies, target }: OverlayScene, pointer: Point): readonly Body[] =>
  (target ? [target] : bodies.filter(({ isGrouped }) => isGrouped)).filter(({ corners }) =>
    isInside(corners, pointer),
  );

const isAmong = (bodies: readonly Body[], { clip }: Pick<Body, "clip">): boolean =>
  bodies.some((body) => body.clip === clip);

/**
 * The clip that people see where the pointer is, which is within the frames of these selected ones,
 * see `readyAt`: the first from the front that has something there. What is all over the picture in
 * front of one of them stays out of it, or nothing behind it could be worked on. What is behind
 * them counts where they are clear there, see `isOpen`.
 */
function seenAt(
  scene: OverlayScene,
  ready: readonly Body[],
  pointer: Point,
  touch: boolean,
): Body | undefined {
  let behind = ready.length;
  for (const body of scene.bodies) {
    if (isAmong(ready, body)) {
      behind -= 1;
      if (!isOpen(body)) return body;
    } else if (behind > 0 && isAllOver(body)) continue;
    if (hasSomethingAt(body, scene, pointer, touch) !== false) return body;
  }
  return undefined;
}

/**
 * What is under the pointer: a handle first, then what is selected, then the first clip from the
 * front that has something there, and of a clip what there is of its scene. Where people work in
 * the picture with what is selected (`isOpen`), what they see there goes first, in front of it or
 * behind where it is clear, but for a place where there is only a background to see. Several that
 * are selected go together, whatever of their scenes is there.
 * The anchor starts in the middle of the picture, which is where people take hold of it to move it.
 * So it lets the pointer through, unless `anchors` says that people work with it.
 */
export function pickAt(
  scene: OverlayScene,
  pointer: Point,
  { touch, anchors }: { readonly touch: boolean; readonly anchors: boolean },
): Hit | undefined {
  let best: Grip | undefined;
  let nearest = reachOf(touch);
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
  const { target, elements, ahead, bodies } = scene;
  const ready = readyAt(scene, pointer);
  const [front] = ready;
  if (front) {
    // The same as a click goes to, so that what lights up is what either of them takes hold of.
    const seen = seenAt(scene, ready, pointer, touch);
    const isOwn = seen !== undefined && isAmong(ready, seen);
    // Its frame is there to be seen, and a drag from anywhere in it moves it.
    const framed = ready.find((body) => !isOpen(body));
    if (seen && !isOwn && !framed) {
      const hit = bodyHit(seen, false, ahead, pointer);
      if (hit.grip || !isBackground(seen)) return hit;
    }
    if (target) return bodyHit(target, true, elements, pointer);
    return wholeHit(isOwn ? seen : (framed ?? front), true);
  }
  const body = bodies.find((one) => hasSomethingAt(one, scene, pointer, touch) !== false);
  return body && bodyHit(body, false, ahead, pointer);
}

/**
 * Whether it may turn out that the pointer is not on this after all, or not on nothing, but on
 * something else there, as nobody knows yet all that a scene has there which would go first: its
 * picture is not known, or shows nothing there, or only a background, where the scene can still say
 * that something of it is.
 */
export function isUnsure(
  scene: OverlayScene,
  pointer: Point,
  hit: Hit | undefined,
  touch: boolean,
): boolean {
  const body = hit?.body;
  const ready = readyAt(scene, pointer);
  // A handle is on top of everything, and so is all within the frame of what is selected.
  if (hit && (!body || ready.some((one) => isOpen(one) === false))) return false;
  let behind = ready.length;
  for (const one of scene.bodies) {
    if (isAmong(ready, one)) behind -= 1;
    const has = hasSomethingAt(one, scene, pointer, touch);
    if (has === undefined) return true;
    if (behind > 0 && isAllOver(one)) continue;
    // A background leaves the press to what is selected, but not what is in it.
    if (has) return one.isSilent === true && one.clip !== body?.clip;
    if (one.isSilent && isInside(one.corners, pointer)) return true;
  }
  return false;
}

/**
 * What a press on this clip takes hold of there in its scene, by what that has said since: only that,
 * and never a handle, which was not there to be seen when the press began.
 */
export function pickInside(
  { target, elements }: OverlayScene,
  clip: string,
  pointer: Point,
): Hit | undefined {
  if (target?.clip !== clip) return undefined;
  const hit = bodyHit(target, true, elements, pointer);
  return hit.grip && hit;
}

/**
 * What people see where the pointer is instead of this selected clip, which a click selects: a drag
 * still moves what is selected where that has a frame that people see, or where there is only a
 * background to see.
 */
export function insteadOf(
  scene: OverlayScene,
  clip: string,
  pointer: Point,
  touch: boolean,
): string | undefined {
  const ready = readyAt(scene, pointer);
  if (!isAmong(ready, { clip })) return undefined;
  const seen = seenAt(scene, ready, pointer, touch)?.clip;
  return seen === clip ? undefined : seen;
}

/**
 * The clips whose scenes have to say what is in them and where they have something, to tell what a
 * press goes to there: all that it may go through, down to what is never clear within its frame.
 * They are asked together, whatever is known of the ones in front, or that would go back and forth.
 */
export function clipsToAsk(scene: OverlayScene, pointer: Point): readonly string[] {
  // See `seenAt`.
  const ready = readyAt(scene, pointer);
  let behind = ready.length;
  const clips: string[] = [];
  for (const body of scene.bodies) {
    const { clip, corners, fills, isLarge, lines, isScene } = body;
    if (clips.length === MOST_ASKED) break;
    if (!isInside(corners, pointer)) continue;
    const isOwn = isAmong(ready, body);
    // The one with handles is asked anyway.
    if (isScene && clip !== scene.target?.clip) clips.push(clip);
    if (isOwn) {
      behind -= 1;
      if (!(isScene ? isLarge : fills && lines)) break;
    } else if (!isScene && !lines && !(behind > 0 && fills)) break;
  }
  return clips;
}

/**
 * The clip a click selects where the pointer is on `what`, see `Hit`. A handle is of the clip it is
 * on, and one of the frame around several clips of none of them: `isOnGroup`.
 */
export function clickedClip(
  scene: OverlayScene,
  pointer: Point,
  what: string | undefined,
  touch = false,
): string | undefined {
  if (what === undefined) return undefined;
  if (scene.grips.some(({ id }) => id === what)) return scene.target?.clip;
  const clip = elementOf(scene, what)?.clip ?? what.slice("body ".length);
  return insteadOf(scene, clip, pointer, touch) ?? clip;
}

/** Whether `what` is a handle of the frame around several clips, which is about all of them. */
export const isOnGroup = ({ grips }: OverlayScene, what: string | undefined): boolean =>
  grips.some(({ id, clip }) => id === what && clip === undefined);

/**
 * The element of a scene that is under the pointer, whose hit is `what`: the one its handle is of,
 * else the one it is on, as far as nothing else is over the clip there.
 */
export function elementAt(
  scene: OverlayScene,
  pointer: Point,
  what: string | undefined,
  touch = false,
): SceneElement | undefined {
  const { elements, grips, target } = scene;
  const held = elementOf(scene, what);
  if (grips.some(({ id }) => id === what)) return held;
  if (clickedClip(scene, pointer, what, touch) !== (held?.clip ?? target?.clip)) return undefined;
  return held ?? pointedAt(elements, pointer);
}

/** The box around points. */
export function boundsOf(corners: readonly Point[]) {
  const xs = corners.map(({ x }) => x);
  const ys = corners.map(({ y }) => y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}
