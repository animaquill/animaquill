import type { Point, Size } from "@animaquill/core";
import type { Mark } from "./extension.ts";
import type { OverlayTheme } from "./paint.ts";

/** How far outside of what AI is at its mark goes: past the handles, which people still grab. */
const AWAY = 6;
/** How long the corners are around what it changed last, at most. */
const CORNER = 16;
const TAG_PADDING = 6;
const TAG_MOST = 160;
/** From the edge of the picture. */
const EDGE = 2;

type Context = CanvasRenderingContext2D;
type AiMarkOnPicture = Extract<Mark, { readonly kind: "ai" }>;

/**
 * The corners of a box moved away from it on all sides, and inside of the view where that is past
 * its edge: what fills the picture still shows that it is marked.
 */
export function around(corners: readonly Point[], by: number, view: Size): readonly Point[] {
  const count = corners.length;
  const at = (index: number) => corners[(index + count) % count] as Point;
  const towards = (from: Point, to: Point) => {
    const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
    return { x: ((to.x - from.x) / length) * by, y: ((to.y - from.y) / length) * by };
  };
  const within = (value: number, most: number) => Math.min(Math.max(value, EDGE), most - EDGE);
  return corners.map((corner, index) => {
    const before = towards(at(index - 1), corner);
    const after = towards(at(index + 1), corner);
    return {
      x: within(corner.x + before.x + after.x, view.width),
      y: within(corner.y + before.y + after.y, view.height),
    };
  });
}

function outline(context: Context, corners: readonly Point[]): void {
  context.beginPath();
  corners.forEach(({ x, y }, index) => {
    if (index === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  });
  context.closePath();
}

/** Only the corners of a box, each a short way along both of its sides. */
function brackets(context: Context, corners: readonly Point[]): void {
  context.beginPath();
  corners.forEach((corner, index) => {
    const reach = (to: Point): Point => {
      const length = Math.hypot(to.x - corner.x, to.y - corner.y) || 1;
      const share = Math.min(CORNER, length / 3) / length;
      return { x: corner.x + (to.x - corner.x) * share, y: corner.y + (to.y - corner.y) * share };
    };
    const count = corners.length;
    const from = reach(corners[(index + count - 1) % count] as Point);
    const to = reach(corners[(index + 1) % count] as Point);
    context.moveTo(from.x, from.y);
    context.lineTo(corner.x, corner.y);
    context.lineTo(to.x, to.y);
  });
}

function stroke(context: Context, theme: OverlayTheme, width: number): void {
  // A darker one under it, so that it shows on a bright picture too.
  const dashes = context.getLineDash();
  context.setLineDash([]);
  context.lineWidth = width + 2;
  context.strokeStyle = theme.halo;
  context.stroke();
  context.setLineDash(dashes);
  context.lineWidth = width;
  context.strokeStyle = theme.ai;
  context.stroke();
  context.setLineDash([]);
}

function shortened(context: Context, text: string, room: number): string {
  if (context.measureText(text).width <= room) return text;
  const letters = [...text];
  while (letters.length > 1 && context.measureText(`${letters.join("")}…`).width > room) {
    letters.pop();
  }
  return `${letters.join("")}…`;
}

interface Tag {
  readonly text: string;
  readonly x: number;
  y: number;
  readonly width: number;
  readonly height: number;
}

const meet = (a: Tag, b: Tag) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/**
 * Where AI is on the picture: thin dashes around what it looks at, a frame around what it changes,
 * and only the corners around what it changed last, with its name on the last two. The names keep
 * out of each other's way, and the same name in the same place is there once.
 */
export function paintAiMarks(
  context: Context,
  theme: OverlayTheme,
  view: Size,
  marks: readonly Mark[],
): void {
  const all = marks.filter((mark): mark is AiMarkOnPicture => mark.kind === "ai");
  if (all.length === 0) return;
  context.save();
  const size = 11 * theme.fontScale;
  context.font = `600 ${size}px ${theme.font}`;
  context.textBaseline = "middle";
  const height = Math.round(size + 6);
  const tags: Tag[] = [];
  for (const { corners, mark } of all) {
    const box = around(corners, AWAY, view);
    if (mark.doing === "looking") {
      outline(context, box);
      context.setLineDash([4, 4]);
      stroke(context, theme, 1);
      continue;
    }
    if (mark.doing === "changing") outline(context, box);
    else brackets(context, box);
    stroke(context, theme, 2);
    const left = Math.min(...box.map(({ x }) => x));
    const top = Math.min(...box.map(({ y }) => y));
    const text = shortened(context, mark.label, TAG_MOST);
    const width = Math.ceil(context.measureText(text).width) + TAG_PADDING * 2;
    // On the frame; inside of it, past the handle of the corner, where there is no room above.
    const isAbove = top - height >= 0;
    const tag: Tag = {
      text,
      x: Math.min(Math.max(left - 1 + (isAbove ? 0 : CORNER + 4), 0), view.width - width),
      y: isAbove ? top - height + 1 : top,
      width,
      height,
    };
    const other = tags.find((each) => meet(each, tag));
    if (other?.text === tag.text) continue;
    for (let tries = 0; tries < tags.length && tags.some((each) => meet(each, tag)); tries++) {
      tag.y += height + 2;
    }
    tags.push(tag);
  }
  for (const { text, x, y, width } of tags) {
    context.fillStyle = theme.ai;
    context.beginPath();
    context.roundRect(x, y, width, height, 3);
    context.fill();
    context.fillStyle = theme.onAi;
    context.fillText(text, x + TAG_PADDING, y + height / 2 + 0.5);
  }
  context.restore();
}
