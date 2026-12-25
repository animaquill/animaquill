import type { Point, Rect, Size } from "@animaquill/core";
import type { Grip, Mark, Marquee, OverlaySnapshot } from "./editor.ts";
import { paintAiMarks } from "./ai-marks.ts";
import { paintTag, setTagFont, tagOf } from "./name-tag.ts";
import { elementOf, framedBy } from "./pick.ts";
import { visibleCircle, visibleLines } from "./visible.ts";

/** Canvas cannot read CSS variables, so the colours come over once. */
export interface OverlayTheme {
  /** Boxes and handles. */
  readonly line: string;
  readonly fill: string;
  /** Around every line, so that it shows on a bright picture as well as on a dark one. */
  readonly halo: string;
  /** The path that keys make. */
  readonly path: string;
  /** What is selected without handles: other clips, locked ones, where code objects are. */
  readonly muted: string;
  /** The name of what the pointer is on, in the colour of the lines. */
  readonly onLine: string;
  /** Where AI is, the words on that, and their font. */
  readonly ai: string;
  readonly onAi: string;
  readonly font: string;
  readonly fontScale: number;
}

export function readOverlayTheme(element: Element): OverlayTheme {
  const style = getComputedStyle(element);
  const color = (name: string) => style.getPropertyValue(`--aq-overlay-${name}`).trim();
  return {
    line: color("line"),
    fill: color("fill"),
    halo: color("halo"),
    path: color("path"),
    muted: color("muted"),
    onLine: color("on-line"),
    ai: color("ai"),
    onAi: style.getPropertyValue("--aq-on-ai").trim(),
    font: style.getPropertyValue("--aq-font").trim(),
    fontScale: Number.parseFloat(style.getPropertyValue("--aq-font-scale")) || 1,
  };
}

/** Handles are as large on any picture, in pixels of the page. */
const CORNER = 8;
const SIDE = 7;
const DOT = 5;
const KEY = 7;
const ANCHOR = 6;
const ANCHOR_ARM = 10;
const FRAME_DOT = 1.5;
/** Dots closer than this would only make a thicker line. */
const MIN_FRAME_GAP = 4;
/** How far past the edges lines still go, so that they do not stop short of them. */
const MARGIN = 16;

type Context = CanvasRenderingContext2D;

/**
 * Lines through points, as far as they show: a scene can make them reach far past the picture,
 * and only what shows is worth any time.
 */
function trace(context: Context, area: Rect, points: readonly Point[], closed: boolean): boolean {
  const lines = visibleLines(points, area, closed);
  if (lines.length === 0) return false;
  context.beginPath();
  for (const line of lines) {
    line.forEach(({ x, y }, index) => {
      if (index === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    });
  }
  return true;
}

/** A circle, as far as it shows: a scene can make it far larger than the picture. */
function circle(context: Context, area: Rect, at: Point, radius: number): boolean {
  const shown = visibleCircle(at, radius, area);
  if (shown === "whole") {
    context.beginPath();
    context.arc(at.x, at.y, radius, 0, Math.PI * 2);
    return true;
  }
  return drawArcs(context, shown);
}

function drawArcs(context: Context, arcs: readonly (readonly Point[])[]): boolean {
  if (arcs.length === 0) return false;
  context.beginPath();
  for (const arc of arcs) {
    arc.forEach(({ x, y }, index) => {
      if (index === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    });
  }
  return true;
}

const isOn = ({ x, y }: Point, area: Rect) =>
  x >= area.x && y >= area.y && x <= area.x + area.width && y <= area.y + area.height;

/** A line with a darker one under it. */
function stroke(context: Context, theme: OverlayTheme, color: string, dashed = false): void {
  context.setLineDash([]);
  context.lineWidth = 3;
  context.strokeStyle = theme.halo;
  context.stroke();
  context.setLineDash(dashed ? [4, 3] : []);
  context.lineWidth = 1;
  context.strokeStyle = color;
  context.stroke();
  context.setLineDash([]);
}

function paintMark(context: Context, theme: OverlayTheme, area: Rect, mark: Mark): void {
  switch (mark.kind) {
    case "outline":
      if (!trace(context, area, mark.corners, true)) return;
      if (mark.style === "target") stroke(context, theme, theme.line);
      else stroke(context, theme, mark.style === "stays" ? theme.muted : theme.line, true);
      return;
    case "group":
      if (trace(context, area, mark.corners, true)) stroke(context, theme, theme.line);
      return;
    case "stem":
      if (trace(context, area, [mark.from, mark.to], false)) stroke(context, theme, theme.line);
      return;
    case "path": {
      if (trace(context, area, mark.points, false)) stroke(context, theme, theme.path);
      let last: Point | undefined;
      context.fillStyle = theme.path;
      for (const point of mark.frames) {
        if (!isOn(point, area)) continue;
        if (last && Math.hypot(point.x - last.x, point.y - last.y) < MIN_FRAME_GAP) continue;
        last = point;
        context.beginPath();
        context.arc(point.x, point.y, FRAME_DOT, 0, Math.PI * 2);
        context.fill();
      }
      return;
    }
    // What is selected in a scene has one without gaps, over all others: see `paintOverlay`.
    case "bounds":
      if (trace(context, area, mark.corners, true)) stroke(context, theme, theme.muted, true);
      return;
    case "line":
      if (trace(context, area, mark.points, mark.closed)) stroke(context, theme, theme.line);
      return;
    case "ring":
      if (circle(context, area, mark.at, Math.max(mark.radius, 1))) {
        stroke(context, theme, theme.line, true);
      }
      return;
    // All at once, as their names keep out of each other's way: `paintAiMarks`.
    case "ai":
      return;
    case "safe":
      if (trace(context, area, mark.corners, true)) stroke(context, theme, theme.muted, true);
  }
}

/** A square turned with its box. */
function square(context: Context, { x, y }: Point, size: number, angle: number): void {
  context.save();
  context.translate(x, y);
  context.rotate(angle);
  context.beginPath();
  context.rect(-size / 2, -size / 2, size, size);
  context.restore();
}

function filled(context: Context, theme: OverlayTheme, fill: string, edge: string): void {
  context.lineWidth = 3;
  context.strokeStyle = theme.halo;
  context.stroke();
  context.fillStyle = fill;
  context.fill();
  context.lineWidth = 1;
  context.strokeStyle = edge;
  context.stroke();
}

function paintGrip(context: Context, theme: OverlayTheme, grip: Grip, lit: boolean): void {
  const { at, angle } = grip;
  const fill = lit ? theme.line : theme.fill;
  switch (grip.look) {
    case "corner":
    case "side":
      square(context, at, grip.look === "corner" ? CORNER : SIDE, angle);
      filled(context, theme, fill, theme.line);
      return;
    case "rotate":
    case "point":
      context.beginPath();
      context.arc(at.x, at.y, DOT, 0, Math.PI * 2);
      filled(context, theme, fill, theme.line);
      return;
    case "knob":
      context.beginPath();
      context.arc(at.x, at.y, DOT, 0, Math.PI * 2);
      filled(context, theme, lit ? theme.fill : theme.line, theme.fill);
      return;
    case "scale":
      square(context, at, CORNER, Math.PI / 4);
      filled(context, theme, fill, theme.line);
      return;
    case "key":
      square(context, at, KEY, 0);
      filled(context, theme, lit ? theme.path : theme.halo, theme.path);
      return;
    case "anchor": {
      const color = lit ? theme.line : theme.fill;
      context.beginPath();
      context.arc(at.x, at.y, ANCHOR, 0, Math.PI * 2);
      context.moveTo(at.x - ANCHOR_ARM, at.y);
      context.lineTo(at.x + ANCHOR_ARM, at.y);
      context.moveTo(at.x, at.y - ANCHOR_ARM);
      context.lineTo(at.x, at.y + ANCHOR_ARM);
      stroke(context, theme, color);
    }
  }
}

/** The frame of what a press takes hold of, with its name on it. */
function paintFramed(
  context: Context,
  theme: OverlayTheme,
  area: Rect,
  view: Size,
  { corners, name }: { readonly corners: readonly Point[]; readonly name: string },
): void {
  if (corners.length === 0 || !trace(context, area, corners, true)) return;
  stroke(context, theme, theme.line);
  context.save();
  setTagFont(context, theme);
  paintTag(context, tagOf(context, theme, view, corners, name), theme.line, theme.onLine);
  context.restore();
}

/** What shows of what is selected, and goes where something else is selected instead. */
const OF_THE_SELECTION: ReadonlySet<Mark["kind"]> = new Set([
  "outline",
  "group",
  "stem",
  "path",
  "bounds",
  "line",
  "ring",
]);

/** How much of the picture shows through the frame that people drag to select with. */
const MARQUEE_FILL = 0.14;

/** The frame that people drag over the picture, and an outline around what it takes. */
function paintMarquee(
  context: Context,
  theme: OverlayTheme,
  area: Rect,
  { frame, caught }: Marquee,
): void {
  for (const { corners } of caught) {
    if (trace(context, area, corners, true)) stroke(context, theme, theme.line, true);
  }
  context.save();
  context.globalAlpha = MARQUEE_FILL;
  context.fillStyle = theme.line;
  context.fillRect(frame.x, frame.y, frame.width, frame.height);
  context.restore();
  context.beginPath();
  context.rect(frame.x, frame.y, frame.width, frame.height);
  stroke(context, theme, theme.line);
}

/** The clips that have an outline now: selected, pointed at, or about to be selected by a frame. */
export function outlinedIn({ scene, marquee }: OverlaySnapshot): readonly string[] {
  const own = scene.marks.flatMap((mark) => (mark.kind === "outline" ? [mark.clip] : []));
  const caught = marquee?.caught.map(({ clip }) => clip) ?? [];
  return [...new Set(marquee && !marquee.adds ? caught : [...own, ...caught])];
}

/** Draws the overlay. The canvas has as many pixels as the screen shows, and sizes are in pixels of the page. */
export function paintOverlay(
  context: Context,
  theme: OverlayTheme,
  { scene, hovered, dragging, marquee }: OverlaySnapshot,
  ratio: number,
): void {
  const { canvas } = context;
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.lineJoin = "round";
  const area = {
    x: -MARGIN,
    y: -MARGIN,
    width: canvas.width / ratio + MARGIN * 2,
    height: canvas.height / ratio + MARGIN * 2,
  };
  const view = { width: canvas.width / ratio, height: canvas.height / ratio };
  paintAiMarks(context, theme, view, scene.marks);
  const active = dragging ?? hovered;
  // While people drag a frame to select with, only what it is going to select shows as selected.
  const isLeaving = marquee !== undefined && !marquee.adds;
  const element = elementOf(scene, active);
  const { focused } = scene;
  // Those two have a frame of their own.
  const isDrawnLater = (mark: Mark) =>
    mark.kind === "bounds" &&
    [element, focused].some((one) => one?.id === mark.element && one.clip === mark.clip);
  for (const mark of scene.marks) {
    if (isLeaving && OF_THE_SELECTION.has(mark.kind)) continue;
    if (!isDrawnLater(mark)) paintMark(context, theme, area, mark);
  }
  if (marquee) paintMarquee(context, theme, area, marquee);
  if (isLeaving) return;
  if (focused && trace(context, area, focused.corners, true)) stroke(context, theme, theme.line);
  const framed = framedBy(scene, active);
  if (framed) paintFramed(context, theme, area, view, framed);
  // On the frame of something, the handle that moves it is what a press takes hold of.
  const held = scene.grips.some(({ id }) => id === active) ? active : element?.move?.id;
  for (const grip of scene.grips) {
    if (isOn(grip.at, area)) paintGrip(context, theme, grip, grip.id === held);
  }
}
