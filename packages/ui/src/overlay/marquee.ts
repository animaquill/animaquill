import type { Point, Rect } from "@animaquill/core";
import { LEAST_COVER, frameAround, type Cover } from "./cover.ts";
import { goesAround, isAllOver } from "./pick.ts";
import { SQUARE, type Rounding } from "./round-frame.ts";
import type { Body, OverlayScene, SceneElement } from "./scene-of.ts";

/**
 * Selecting on the picture by dragging a frame over it: which clips it touches. That goes by what a
 * click goes by, so that what can be clicked on somewhere is what a frame over that place takes.
 */

/** The frame from where the pointer went down to where it is. */
export const frameBetween = (from: Point, to: Point): Rect => ({
  x: Math.min(from.x, to.x),
  y: Math.min(from.y, to.y),
  width: Math.abs(to.x - from.x),
  height: Math.abs(to.y - from.y),
});

const cornersOfRect = ({ x, y, width, height }: Rect): readonly Point[] => [
  { x, y },
  { x: x + width, y },
  { x: x + width, y: y + height },
  { x, y: y + height },
];

/** From where to where a shape goes in a direction. */
function reachAlong(shape: readonly Point[], dx: number, dy: number): readonly [number, number] {
  let [from, to] = [Infinity, -Infinity];
  for (const { x, y } of shape) {
    const at = x * dx + y * dy;
    from = Math.min(from, at);
    to = Math.max(to, at);
  }
  return [from, to];
}

/**
 * Whether a shape has anything within a frame, or only just at its edge. The shape can be turned, and
 * goes in nowhere: then there is a line between the two along one of their sides, or none at all.
 */
export function touches(shape: readonly Point[], frame: Rect): boolean {
  if (shape.length === 0) return false;
  const corners = cornersOfRect(frame);
  const isApart = (dx: number, dy: number) => {
    const [from, to] = reachAlong(shape, dx, dy);
    const [start, end] = reachAlong(corners, dx, dy);
    return to < start || from > end;
  };
  if (isApart(1, 0) || isApart(0, 1)) return false;
  return shape.every((point, index) => {
    const next = shape[(index + 1) % shape.length] as Point;
    return !isApart(next.y - point.y, point.x - next.x);
  });
}

/** Into how many straight parts a rounded corner goes, which is as good as round on a screen. */
const ARC_PARTS = 6;

/** The outline of a frame with rounded corners, see `isInRoundFrame`. */
export function outlineOf(
  corners: readonly Point[],
  [across, down]: Rounding = SQUARE,
): readonly Point[] {
  const [a, b, , d] = corners;
  if (!a || !b || !d || !(across > 0 && down > 0)) return corners;
  const at = (u: number, v: number): Point => ({
    x: a.x + (b.x - a.x) * u + (d.x - a.x) * v,
    y: a.y + (b.y - a.y) * u + (d.y - a.y) * v,
  });
  // The middles of the four roundings, from the top left one on around.
  return [
    [across, down],
    [1 - across, down],
    [1 - across, 1 - down],
    [across, 1 - down],
  ].flatMap(([u = 0, v = 0], corner) =>
    Array.from({ length: ARC_PARTS + 1 }, (_, part) => {
      const angle = Math.PI + (corner + part / ARC_PARTS) * (Math.PI / 2);
      return at(u + Math.cos(angle) * across, v + Math.sin(angle) * down);
    }),
  );
}

/** Whether a picture has something within a frame. `corners` is where the picture is. */
function coversIn(
  { columns, rows, cells, around }: Cover,
  corners: readonly Point[],
  frame: Rect,
): boolean {
  const all = around && frameAround(around, corners);
  if (!all || !touches(all, frame)) return false;
  for (const [index, cell] of cells.entries()) {
    if (cell < LEAST_COVER) continue;
    const place = {
      x: (index % columns) / columns,
      y: Math.floor(index / columns) / rows,
      width: 1 / columns,
      height: 1 / rows,
    };
    const there = frameAround(place, corners);
    if (there && touches(there, frame)) return true;
  }
  return false;
}

/** What a frame over the picture touches. */
export interface Caught {
  /** The clips, front first. */
  readonly bodies: readonly Body[];
  /**
   * Whether nobody knows yet of one of the scenes there what it has there: its picture is not known,
   * or it can still say where something of it is.
   */
  readonly isUnsure: boolean;
}

/** Whether a clip has something in a frame. Undefined where only its scene could tell, see `Caught`. */
function isCaught(body: Body, elements: readonly SceneElement[], frame: Rect): boolean | undefined {
  const { clip, corners, lines, isScene, isSilent, cover } = body;
  if (!touches(corners, frame)) return false;
  if (lines) return lines.some((line) => touches(line, frame));
  if (!isScene) return !isAllOver(body);
  if (cover && isAllOver(body)) return false;
  // What goes around all of the clip says nothing about this place, as with a click.
  const isIn = (element: SceneElement) =>
    element.clip === clip &&
    !goesAround(element.corners, corners) &&
    touches(outlineOf(element.corners, element.round), frame);
  if (elements.some(isIn) || (cover && coversIn(cover, corners, frame))) return true;
  return cover && !isSilent ? false : undefined;
}

/**
 * The clips that a frame over the picture touches where they have something to see. Not one that is
 * all over the picture, as a background, a grain or a vignette is: every frame would take it along,
 * and a click selects it. Nor one that nobody sees where its frame is.
 * One that has not said yet what it shows is in `isUnsure`, and counts `anyway` once nobody waits for
 * it any more, as with a click: one that fills the picture as a background, any other as all there.
 */
export function caughtIn(
  { bodies, elements, ahead }: Pick<OverlayScene, "bodies" | "elements" | "ahead">,
  frame: Rect,
  anyway = false,
): Caught {
  const known = [...elements, ...ahead];
  let isUnsure = false;
  const caught = bodies.filter((body) => {
    if (body.isUnseen) return false;
    const is = isCaught(body, known, frame);
    if (is !== undefined) return is;
    isUnsure = true;
    return anyway && !body.cover && !isAllOver(body);
  });
  return { bodies: caught, isUnsure };
}
