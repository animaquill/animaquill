import type { Point, Size } from "@animaquill/core";
import type { OverlayTheme } from "./paint.ts";
import { boundsOf } from "./pick.ts";
import { visibleLines } from "./visible.ts";

/** The name on a frame over the picture: of what a press takes hold of, and of the AI that is there. */
export interface NameTag {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const PADDING = 6;
const MOST = 160;
/** Corners about as high as each other, as those of a box that is not turned are. */
const LEVEL = 0.5;

type Context = CanvasRenderingContext2D;

function shortened(context: Context, text: string, room: number): string {
  if (context.measureText(text).width <= room) return text;
  const letters = [...text];
  while (letters.length > 1 && context.measureText(`${letters.join("")}…`).width > room) {
    letters.pop();
  }
  return `${letters.join("")}…`;
}

/**
 * Where a frame has its name: at the highest place of it that shows, the left one of those. The box
 * around a turned one has corners that are far from it, with the name on something else.
 */
function topOf(corners: readonly Point[], { width, height }: Size): Point {
  const lines = visibleLines(corners, { x: 0, y: 0, width, height }, true);
  const points = lines.length > 0 ? lines.flat() : corners;
  const top = Math.min(...points.map(({ y }) => y));
  const highest = points.filter(({ y }) => y - top <= LEVEL);
  return { x: Math.min(...highest.map(({ x }) => x)), y: top };
}

/** Sets the letters of names. Everything here counts on them. */
export function setTagFont(context: Context, { font, fontScale }: OverlayTheme): void {
  context.font = `600 ${11 * fontScale}px ${font}`;
  context.textBaseline = "middle";
}

/**
 * The name of a frame, on top of it, or inside where there is no room above: `aside` more to the
 * right there, past what is at its corner.
 */
export function tagOf(
  context: Context,
  { fontScale }: OverlayTheme,
  view: Size,
  corners: readonly Point[],
  name: string,
  aside = 0,
): NameTag {
  const text = shortened(context, name, MOST);
  const width = Math.ceil(context.measureText(text).width) + PADDING * 2;
  const height = Math.round(11 * fontScale + 6);
  const top = topOf(corners, view);
  const around = boundsOf(corners);
  // It does not stick out at the right of a frame that has room for it.
  const inside = Math.max(around.x + around.width + 1 - width, around.x - 1);
  const isAbove = top.y - height >= 0;
  const left = Math.min(top.x - 1, inside) + (isAbove ? 0 : aside);
  const x = Math.max(Math.min(left, view.width - width), 0);
  const y = isAbove ? top.y - height + 1 : Math.max(top.y, 0);
  return { text, x, y, width, height };
}

export function paintTag(
  context: Context,
  { text, x, y, width, height }: NameTag,
  color: string,
  onColor: string,
): void {
  context.fillStyle = color;
  context.beginPath();
  context.roundRect(x, y, width, height, 3);
  context.fill();
  context.fillStyle = onColor;
  context.fillText(text, x + PADDING, y + height / 2 + 0.5);
}
