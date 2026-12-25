import {
  showsAt,
  solveHandle,
  transformPoint,
  turnBetween,
  type ClipPropertyEdit,
  type GrabHandle,
  type HandlePoint,
  type Matrix,
  type PlannedTransition,
  type Point,
  type RenderJoin,
  type RenderLayer,
  type Size,
} from "@animaquill/core";
import { builtInTransition } from "@animaquill/schema";
import type { Bound, Gesture, OverlayPointer } from "./gestures.ts";
import { tidy } from "./numbers.ts";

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

/** The corners of a frame that is as high and wide as it says, from the top left one on around. */
export function uprightAround(points: readonly Point[]): readonly Point[] {
  const xs = points.map(({ x }) => x);
  const ys = points.map(({ y }) => y);
  const [left, right] = [Math.min(...xs), Math.max(...xs)];
  const [top, bottom] = [Math.min(...ys), Math.max(...ys)];
  return [
    { x: left, y: top },
    { x: right, y: top },
    { x: right, y: bottom },
    { x: left, y: bottom },
  ];
}

/** The middle of a frame. */
export const middleOfFrame = ([a, , c]: readonly Point[]): Point =>
  a && c ? { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 } : { x: 0, y: 0 };

/** The nearest place that people can see and reach. */
export function inSight({ x, y }: Point, { width, height }: Size, margin: number): Point {
  const within = (value: number, size: number) =>
    Math.min(Math.max(value, margin), Math.max(size - margin, margin));
  return { x: within(x, width), y: within(y, height) };
}

/**
 * Where the handles of the corners go. One that is out of sight can be left there while another one
 * can be grabbed. With all of them out of sight, as around what is larger than the picture, they stop
 * at the edge: there would be no other way to make them all smaller.
 */
export function handlesInSight(
  corners: readonly Point[],
  { width, height }: Size,
  margin: number,
): readonly Point[] {
  const seen = corners.map((corner) => inSight(corner, { width, height }, margin));
  const isSeen = corners.some(({ x, y }, index) => x === seen[index]?.x && y === seen[index]?.y);
  return isSeen ? corners : seen;
}

/** One of several clips that turn and scale together, with how its place gets written. */
export interface Member {
  /** Where its anchor was when the drag started, in the world: that is what its position says. */
  readonly at: Point;
  readonly x: Bound;
  readonly y: Bound;
  /** Its scale or its rotation, whichever the drag changes. */
  readonly own: Bound;
}

/** What a handle of the frame around several clips does to all of them. */
export type GroupHandle =
  /** Where the handle that is held is, on the overlay. */
  { readonly kind: "scale"; readonly at: Point } | { readonly kind: "rotate" };

/** However small they get, the smallest one stops here, and so do the others with it. */
export const SMALLEST_SCALE = 0.001;

/** How far the clips can shrink in one drag, so that the smallest one still has a size. */
function leastFactor(members: readonly Member[]): number {
  const sizes = members.map(({ own }) => Math.abs(own.start)).filter((size) => size > 0);
  // One that is smaller already keeps them all from getting any smaller, and not from growing.
  return sizes.length === 0 ? 0 : Math.min(SMALLEST_SCALE / Math.min(...sizes), 1);
}

/**
 * Turns or scales several clips around the middle of the frame around them. A clip goes to its place
 * turned and scaled around its anchor, so it is enough to take the anchor around that middle and to
 * turn or scale the clip as much: they all stay as they were to each other, wherever their anchors
 * are. Only what changes is written, as a value that stays would get keys where it has some. One that
 * goes away on the way stays out of it, and the drag stops when none is left.
 */
export function groupGesture(
  handle: GroupHandle,
  /** The corners of the frame around them on the overlay, and how to get from there to the world. */
  frame: readonly Point[],
  toWorld: Matrix,
  members: readonly Member[],
  pressed: OverlayPointer,
): Gesture {
  const pointOf = ({ x, y }: Point): HandlePoint => [x, y];
  // The world is only moved, turned and scaled on the overlay, so turns and factors are the same.
  const middle = middleOfFrame(frame);
  const center = transformPoint(toWorld, middle);
  const solved: GrabHandle =
    handle.kind === "scale"
      ? {
          kind: "scale",
          id: "group",
          at: pointOf(handle.at),
          center: pointOf(middle),
          bind: "by",
        }
      : { kind: "rotate", id: "group", at: pointOf(middle), radius: 1, bind: "by" };
  const least = leastFactor(members);
  const from = pointOf(pressed);
  let last = from;
  let turned = 0;
  let shown = frame;
  return {
    get frame() {
      return shown;
    },
    edits(pointer) {
      const to = pointOf(pointer);
      if (solved.kind === "rotate") {
        turned += turnBetween(solved.at, last, to);
        last = to;
      }
      const none = handle.kind === "scale" ? 1 : 0;
      const drag = { from, to, turned, shift: pointer.shift };
      const by = solveHandle(solved, drag, () => none).get("by") ?? none;
      const factor = handle.kind === "scale" ? Math.max(by, least) : 1;
      const angle = handle.kind === "rotate" ? (by * Math.PI) / 180 : 0;
      const [cos, sin] = [Math.cos(angle) * factor, Math.sin(angle) * factor];
      const around = (at: Point, { x, y }: Point): Point => {
        const [dx, dy] = [at.x - x, at.y - y];
        return { x: x + dx * cos - dy * sin, y: y + dx * sin + dy * cos };
      };
      const edits: ClipPropertyEdit[] = [];
      let left = 0;
      for (const { at, x, y, own } of members) {
        const now = { x: x.now(), y: y.now(), own: own.now() };
        if (!now.x || !now.y || !now.own) continue;
        left += 1;
        const place = around(at, center);
        for (const [bound, live, moved] of [
          [x, now.x, place.x - at.x],
          [y, now.y, place.y - at.y],
        ] as const) {
          const value = tidy(bound.start + moved, bound.spec);
          if (value !== tidy(bound.start, bound.spec)) edits.push(live.write(value));
        }
        const value = handle.kind === "scale" ? own.start * factor : own.start + by;
        edits.push(now.own.write(tidy(value, own.spec)));
      }
      if (left === 0) return undefined;
      shown = frame.map((corner) => around(corner, middle));
      return edits;
    },
  };
}
