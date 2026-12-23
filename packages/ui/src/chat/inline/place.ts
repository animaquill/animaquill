/**
 * Where something goes beside what it is about, in pixels of the window: on a side of it where all
 * of it fits, never over it as long as there is room on any side. Pure.
 */

export interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

export type Side = "below" | "above" | "right" | "left";

/** What an anchor is: a box, and the point in it people pointed at, which a wide one goes by. */
export interface Anchor extends Box {
  readonly at?: number;
  /** Where the box has nothing in it from left to right, as a row of a list after its words. */
  readonly free?: {
    readonly left: number;
    readonly right: number;
    /** What goes there goes at its start, not at its end. */
    readonly atStart?: boolean;
  };
  /** It is scrolled out of sight, and this is the edge it went past. */
  readonly away?: boolean;
}

const GAP = 6;
const EDGE = 8;

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(value, high));

/**
 * The first side of `sides` with room for all of it; where none has, the one with the most room,
 * kept in the window. Along the other axis it starts where the anchor starts, or around the point
 * people pointed at where the anchor is wide.
 */
export function placeBeside(
  anchor: Anchor,
  size: Size,
  window: Size,
  sides: readonly Side[] = ["below", "above", "right", "left"],
): { readonly left: number; readonly top: number; readonly side: Side } {
  const room: Record<Side, number> = {
    below: window.height - EDGE - (anchor.top + anchor.height + GAP),
    above: anchor.top - GAP - EDGE,
    right: window.width - EDGE - (anchor.left + anchor.width + GAP),
    left: anchor.left - GAP - EDGE,
  };
  const needs = (side: Side) => (side === "below" || side === "above" ? size.height : size.width);
  const side =
    sides.find((each) => room[each] >= needs(each)) ??
    sides.toSorted((a, b) => room[b] - needs(b) - (room[a] - needs(a)))[0] ??
    "below";
  const maxLeft = Math.max(EDGE, window.width - EDGE - size.width);
  const maxTop = Math.max(EDGE, window.height - EDGE - size.height);
  if (side === "below" || side === "above") {
    // From the start of what it is about; further along where people pointed far from there.
    const wanted =
      anchor.at === undefined
        ? anchor.left
        : clamp(anchor.at - size.width / 2, anchor.left, anchor.left + anchor.width);
    return {
      side,
      left: Math.round(clamp(wanted, EDGE, maxLeft)),
      top: Math.round(
        clamp(
          side === "below" ? anchor.top + anchor.height + GAP : anchor.top - GAP - size.height,
          EDGE,
          maxTop,
        ),
      ),
    };
  }
  return {
    side,
    left: Math.round(
      clamp(
        side === "right" ? anchor.left + anchor.width + GAP : anchor.left - GAP - size.width,
        EDGE,
        maxLeft,
      ),
    ),
    top: Math.round(clamp(anchor.top, EDGE, maxTop)),
  };
}

/**
 * Something low in the empty part of what it is about, at its end or its start: a line in a row of a list, where
 * it hides none of the rows around. Nothing where there is no such part, or no room in it.
 */
export function placeInside(
  { top, height, free }: Anchor,
  size: Size,
): { readonly left: number; readonly top: number } | undefined {
  if (!free || size.height > height + GAP * 2 || size.width > free.right - free.left - GAP * 2)
    return undefined;
  return {
    left: Math.round(free.atStart ? free.left + GAP : free.right - GAP - size.width),
    top: Math.round(top + (height - size.height) / 2),
  };
}

/** The part of a box inside another, or nothing where they do not meet. */
export function insideOf(box: Box, of: Box): Box | undefined {
  const left = Math.max(box.left, of.left);
  const top = Math.max(box.top, of.top);
  const right = Math.min(box.left + box.width, of.left + of.width);
  const bottom = Math.min(box.top + box.height, of.top + of.height);
  return right < left || bottom < top
    ? undefined
    : { left, top, width: right - left, height: bottom - top };
}

/** One box around several. */
export function around(boxes: readonly Box[]): Box | undefined {
  const [first] = boxes;
  if (!first) return undefined;
  let { left, top } = first;
  let right = left + first.width;
  let bottom = top + first.height;
  for (const box of boxes) {
    left = Math.min(left, box.left);
    top = Math.min(top, box.top);
    right = Math.max(right, box.left + box.width);
    bottom = Math.max(bottom, box.top + box.height);
  }
  return { left, top, width: right - left, height: bottom - top };
}
