import type { ConnectOptions, PathOptions, Target } from "aq/kit";
import { complain } from "./complain.ts";
import { atRest, boxOf, holderOf } from "./layout.ts";
import { linkBetween } from "./links.ts";
import { progress } from "./math.ts";
import { aligned, pathBetween, type Points } from "./morph.ts";
import { addPart, noteMeasured, unit } from "./runtime.ts";
import { oneElement, someElements } from "./targets.ts";

const SVG = "http://www.w3.org/2000/svg";
const DEFAULTS = { at: 0, duration: 1.2, ease: "inOutCubic" } as const;

const isLine = (element: Element | undefined): element is SVGGeometryElement =>
  element instanceof SVGGeometryElement;

const notALine = (who: string, element: Element) =>
  complain(
    `${who}: <${element.localName}> is not a line; it takes path, line, circle, rect, polyline`,
  );

const round = (value: number) => Math.round(value * 1000) / 1000;

/** From where on an arrow head at the end shows. */
const ARRIVED = 0.97;

export function drawPath(
  target: Target,
  options: PathOptions & { readonly stagger?: number } = {},
): void {
  const { at, duration, ease, stagger = 0 } = { ...DEFAULTS, ...options };
  const lines = someElements(target, "drawPath").filter((element) => {
    if (!isLine(element)) notALine("drawPath", element);
    return isLine(element);
  }) as SVGGeometryElement[];
  for (const line of lines) line.setAttribute("pathLength", "1");
  addPart({
    seek: (seconds) => {
      for (const [index, { style }] of lines.entries()) {
        const drawn = progress(seconds, at + index * stagger, duration, ease);
        // With round ends even a dash of no length shows, so at the start it is beyond the end.
        style.strokeDasharray = drawn === 1 ? "" : "1 2";
        style.strokeDashoffset = drawn === 1 ? "" : drawn === 0 ? "-1.5" : String(round(1 - drawn));
        style.markerEnd = drawn < ARRIVED ? "none" : "";
      }
    },
  });
}

/** Where the path is for something that follows it, with nothing else moving either of them. */
function placeOn(element: Element, path: SVGGeometryElement) {
  return atRest([element, path], () => {
    const toScreen = path.getScreenCTM() ?? new DOMMatrix();
    const { parentElement } = element;
    if (element instanceof SVGGraphicsElement && element.ownerSVGElement) {
      const { x, y, width, height } = element.getBBox();
      const around = x <= 0 && y <= 0 && x + width >= 0 && y + height >= 0;
      const parent = (parentElement as unknown as SVGGraphicsElement).getScreenCTM();
      return {
        matrix: (parent ?? new DOMMatrix()).inverse().multiply(toScreen),
        x: around ? 0 : x + width / 2,
        y: around ? 0 : y + height / 2,
        origin: around ? "0px 0px" : "center",
      };
    }
    const { x, y, width, height } = element.getBoundingClientRect();
    return { matrix: toScreen, x: x + width / 2, y: y + height / 2, origin: "" };
  });
}

/** How far to each side of a point the direction of a path is taken from, as a share of it. */
const NEAR = 0.002;

export function followPath(
  target: Target,
  along: Target,
  options: PathOptions & { readonly rotate?: boolean } = {},
): void {
  const { at, duration, ease, rotate = false } = { ...DEFAULTS, ...options };
  const elements = someElements(target, "followPath") as (HTMLElement | SVGElement)[];
  const path = oneElement(along, "followPath");
  if (!path || elements.length === 0) return;
  if (!isLine(path)) {
    notALine("followPath", path);
    return;
  }
  noteMeasured();
  const long = path.getTotalLength();
  let places = elements.map((element) => placeOn(element, path));
  for (const [index, { style }] of elements.entries()) {
    const { origin } = places[index] as (typeof places)[number];
    if (origin === "") continue;
    style.transformBox = origin === "center" ? "fill-box" : "view-box";
    style.transformOrigin = origin;
  }
  addPart({
    measure: () => void (places = elements.map((element) => placeOn(element, path))),
    seek: (seconds) => {
      const way = progress(seconds, at, duration, ease);
      const point = (share: number, matrix: DOMMatrix) =>
        path.getPointAtLength(long * Math.min(Math.max(share, 0), 1)).matrixTransform(matrix);
      for (const [index, { style }] of elements.entries()) {
        const { matrix, x, y } = places[index] as (typeof places)[number];
        const here = point(way, matrix);
        style.translate = `${round(here.x - x)}px ${round(here.y - y)}px`;
        if (!rotate) continue;
        const [back, ahead] = [point(way - NEAR, matrix), point(way + NEAR, matrix)];
        const turn = (Math.atan2(ahead.y - back.y, ahead.x - back.x) * 180) / Math.PI;
        style.rotate = `${round(turn)}deg`;
      }
    },
  });
}

/** Enough points for a curve to look like one. */
const POINTS = 160;

function pointsOf(path: SVGGeometryElement, closed: boolean): Points {
  const long = path.getTotalLength();
  const steps = closed ? POINTS : POINTS - 1;
  return Array.from({ length: POINTS }, (_, index) => {
    const { x, y } = path.getPointAtLength((long * index) / steps);
    return [x, y] as const;
  });
}

const PATH_TEXT = /^\s*M\s*[-+.\d]/i;

export function morphPath(target: Target, to: Target, options: PathOptions = {}): void {
  const { at, duration, ease } = { ...DEFAULTS, ...options };
  const path = oneElement(target, "morphPath");
  if (!path) return;
  if (!(path instanceof SVGPathElement)) {
    complain(`morphPath: <${path.localName}> is not a <path>`);
    return;
  }
  let goal: Element | undefined;
  if (typeof to === "string" && PATH_TEXT.test(to)) {
    goal = document.createElementNS(SVG, "path");
    goal.setAttribute("d", to);
  } else goal = oneElement(to, "morphPath");
  if (!goal) return;
  if (!isLine(goal)) {
    notALine("morphPath", goal);
    return;
  }
  const start = path.getAttribute("d") ?? "";
  const closed = /z\s*$/i.test(start);
  const from = pointsOf(path, closed);
  const until = aligned(from, pointsOf(goal, closed), closed);
  const end = goal.getAttribute("d") ?? pathBetween(until, until, 1, closed);
  let shown = start;
  addPart({
    seek: (seconds) => {
      const way = progress(seconds, at, duration, ease);
      const d = way === 0 ? start : way === 1 ? end : pathBetween(from, until, way, closed);
      if (d !== shown) path.setAttribute("d", d);
      shown = d;
    },
    dispose: () => path.setAttribute("d", start),
  });
}

/** How long and how wide an arrow head is, in u. */
const HEAD = { long: 26, wide: 26 } as const;
/** A line that is shorter than this looks like a head and nothing else, in u. */
const LEAST = 52;

export function connect(a: Target, b: Target, options: ConnectOptions = {}): SVGSVGElement {
  const {
    at,
    duration,
    ease,
    line = "curve",
    arrow = true,
    gap = 14,
  } = { ...DEFAULTS, ...options };
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("class", "k-link");
  const [from, to] = [oneElement(a, "connect"), oneElement(b, "connect")];
  if (!from || !to) return svg;
  noteMeasured();
  const holder = holderOf(from);
  const path = document.createElementNS(SVG, "path");
  const head = document.createElementNS(SVG, "path");
  svg.append(path);
  if (arrow) svg.append(head);
  holder.prepend(svg);
  const lay = () => {
    const u = unit();
    const [start, end] = atRest([from, to], () => {
      const corner = svg.getBoundingClientRect();
      return [
        boxOf(from.getBoundingClientRect(), corner),
        boxOf(to.getBoundingClientRect(), corner),
      ];
    });
    path.setAttribute("d", linkBetween(start as DOMRect, end as DOMRect, line, gap * u, LEAST * u));
    const all = path.getTotalLength();
    // Between two boxes that are close to each other the head leaves room for some of the line.
    const size = Math.min(1, all / (LEAST * u));
    const [long, wide] = [HEAD.long * u * size, (HEAD.wide * u * size) / 2];
    head.setAttribute(
      "d",
      `M0 0L${round(-long)} ${round(-wide)}L${round(-long * 0.72)} 0L${round(-long)} ${round(wide)}Z`,
    );
    return { all, body: long * 0.72 };
  };
  let laid = lay();
  addPart({
    measure: () => void (laid = lay()),
    seek: (seconds) => {
      const way = progress(seconds, at, duration, ease);
      svg.style.visibility = way === 0 ? "hidden" : "";
      const { all, body } = laid;
      const tip = all * way;
      // The line ends inside of the head, or its blunt end would show at the tip.
      const drawn = Math.max(arrow ? tip - body : tip, 0);
      path.style.strokeDasharray = `${round(drawn)} ${round(all * 2)}`;
      if (!arrow) return;
      const point = path.getPointAtLength(tip);
      const back = path.getPointAtLength(Math.max(tip - body, 0));
      const ahead = tip - body > 0 ? point : path.getPointAtLength(Math.min(body, all));
      const turn = (Math.atan2(ahead.y - back.y, ahead.x - back.x) * 180) / Math.PI;
      const size = Math.min(tip / body, 1);
      head.setAttribute(
        "transform",
        `translate(${round(point.x)} ${round(point.y)}) rotate(${round(turn)}) scale(${round(size)})`,
      );
    },
  });
  return svg;
}
