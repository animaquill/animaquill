import type { Camera, CameraMove, CameraView, Ease, Target } from "aq/kit";
import { durationOf, mix, progress } from "./math.ts";
import { boxWithin } from "./layout.ts";
import { addPart, noteMeasured, unit } from "./runtime.ts";
import { oneElement } from "./targets.ts";

/** What the camera looks at: a point of the world, in pixels, and from how close. */
export interface View {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
  readonly rotate: number;
}

export interface Move {
  readonly at: number;
  readonly duration: number;
  readonly ease: Ease;
  /** Where it goes from where it is. */
  readonly to: (from: View) => View;
}

/**
 * Part of the way from one view to another. Coming closer goes by factors, or it would rush at the
 * end. And while it does, the camera heads for one point of the picture, which stays where it is:
 * going sideways at a steady speed at the same time would look like a detour.
 */
export function viewBetween(from: View, to: View, k: number): View {
  if (k === 0) return from;
  if (k === 1) return to;
  const zoom = from.zoom * (to.zoom / from.zoom) ** k;
  const closer = 1 / from.zoom - 1 / to.zoom;
  const way = Math.abs(closer) < 1e-4 ? k : (1 / from.zoom - 1 / zoom) / closer;
  return {
    x: mix(from.x, to.x, way),
    y: mix(from.y, to.y, way),
    zoom,
    rotate: mix(from.rotate, to.rotate, k),
  };
}

/** The view at a moment. A move that starts before the one before is done goes on from there. */
export function viewAt(rest: View, moves: readonly Move[], seconds: number): View {
  let view = rest;
  for (const [index, { at, duration, ease, to }] of moves.entries()) {
    if (seconds <= at) break;
    const from = index === 0 ? rest : viewAt(rest, moves.slice(0, index), at);
    view = viewBetween(from, to(from), progress(seconds, at, duration, ease));
  }
  return view;
}

const round = (value: number) => Math.round(value * 1e4) / 1e4;

export function camera(target: Target = ".k-world"): Camera {
  const world = oneElement(target, "camera") as HTMLElement | undefined;
  const moves: Move[] = [];
  let end = 0;
  const middle = () => ({ x: innerWidth / 2, y: innerHeight / 2 });
  /** Where the world is laid out, which is nowhere else than the corner in nearly every scene. */
  let corner = { x: 0, y: 0 };
  /** Everything that goes by where things are. */
  const measures: (() => void)[] = [];
  const rest = (): View => {
    const { x, y } = middle();
    return { x: x - corner.x, y: y - corner.y, zoom: 1, rotate: 0 };
  };

  if (world) {
    noteMeasured();
    const place = () => void (corner = boxWithin(world, document.documentElement));
    place();
    measures.push(place);
    world.style.transformOrigin = "0 0";
    addPart({
      measure: () => {
        for (const measure of measures) measure();
      },
      seek: (seconds) => {
        const { x, y, zoom, rotate } = viewAt(rest(), moves, seconds);
        const { x: left, y: top } = rest();
        const turn = rotate === 0 ? "" : `rotate(${round(-rotate)}deg) `;
        world.style.transform =
          `translate(${round(left)}px, ${round(top)}px) ${turn}scale(${round(zoom)}) ` +
          `translate(${round(-x)}px, ${round(-y)}px)`;
      },
    });
  }

  const go = (
    to: Move["to"],
    { at = end, duration = 1.4, ease = "inOutCubic" }: CameraMove = {},
  ) => {
    const long = durationOf(ease, duration);
    moves.push({ at, duration: long, ease, to });
    moves.sort((a, b) => a.at - b.at);
    end = Math.max(end, at + long);
    return api;
  };

  const api: Camera = {
    to: ({ x, y, zoom, rotate }: CameraView, move) => {
      const u = unit();
      const { x: left, y: top } = rest();
      return go(
        (from) => ({
          x: x === undefined ? from.x : left + x * u,
          y: y === undefined ? from.y : top + y * u,
          zoom: zoom ?? from.zoom,
          rotate: rotate ?? from.rotate,
        }),
        move,
      );
    },
    focus: (what, { padding = 0.15, maxZoom = 4, ...move } = {}) => {
      const element = oneElement(what, "camera().focus");
      if (!element || !world) return api;
      let goal = { x: 0, y: 0, zoom: 1 };
      const look = () => {
        const { x, y, width, height } = boxWithin(element, world);
        const room = Math.max(1 - padding * 2, 0.05);
        const zoom = Math.min(
          (innerWidth * room) / Math.max(width, 1),
          (innerHeight * room) / Math.max(height, 1),
          maxZoom,
        );
        goal = { x: x + width / 2, y: y + height / 2, zoom };
      };
      look();
      measures.push(look);
      return go(({ rotate }) => ({ ...goal, rotate }), move);
    },
    reset: (move) => go(() => rest(), move),
  };
  return api;
}
