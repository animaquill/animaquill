import type { LeaveOptions, SwayOptions, Target } from "aq/kit";
import { letMove } from "./layout.ts";
import { progress } from "./math.ts";
import { addPart, aq, unit } from "./runtime.ts";
import { someElements } from "./targets.ts";

/**
 * What goes on top of the moves of a scene: leaving at the end, and staying in motion. An element
 * can have both, and a timeline moves it as well. So this is put on after all of them, and taken off
 * again before they get to the next frame, which find everything as they left it.
 */

interface Extra {
  x: number;
  y: number;
  rotate: number;
  scale: number;
  opacity: number;
}

type Styled = HTMLElement | SVGElement;

const PROPERTIES = ["translate", "rotate", "scale", "opacity"] as const;
type Property = (typeof PROPERTIES)[number];

/** What this frame puts on, by element. */
const extras = new Map<Styled, Extra>();
/** What was in the style of an element before. */
const changed: { readonly element: Styled; readonly property: Property; readonly was: string }[] =
  [];

function extraOf(element: Styled): Extra {
  let extra = extras.get(element);
  if (!extra) extras.set(element, (extra = { x: 0, y: 0, rotate: 0, scale: 1, opacity: 1 }));
  return extra;
}

/** The parts of a value of CSS: "calc(1px + 2px) 3px" has two. */
const partsOf = (value: string) => value.match(/(?:[^\s(]+\([^)]*\)|[^\s]+)+/g) ?? [];

function combined(element: Styled, property: Property, extra: Extra): string {
  const style = getComputedStyle(element);
  const is = style[property];
  if (property === "opacity") return String(Number(is) * extra.opacity);
  if (property === "rotate")
    return `${(is === "none" ? 0 : Number.parseFloat(is)) + extra.rotate}deg`;
  const parts = is === "none" ? [] : partsOf(is);
  if (property === "scale") {
    const [x = "1", y = x] = parts;
    return `${Number(x) * extra.scale} ${Number(y) * extra.scale}`;
  }
  const [x = "0px", y = "0px"] = parts;
  return `calc(${x} + ${extra.x}px) calc(${y} + ${extra.y}px)`;
}

const isNeeded: Readonly<Record<Property, (extra: Extra) => boolean>> = {
  translate: ({ x, y }) => x !== 0 || y !== 0,
  rotate: ({ rotate }) => rotate !== 0,
  scale: ({ scale }) => scale !== 1,
  opacity: ({ opacity }) => opacity !== 1,
};

function takeOff(): void {
  for (const { element, property, was } of changed.toReversed()) {
    if (was === "") element.style.removeProperty(property);
    else element.style.setProperty(property, was);
  }
  changed.length = 0;
}

function putOn(): void {
  const values: string[] = [];
  // First everything is read and then everything is written. By turns, the browser would work out the
  // styles of the page again for each of them.
  for (const [element, extra] of extras) {
    for (const property of PROPERTIES) {
      if (!isNeeded[property](extra)) continue;
      // What somebody set in the editor stays as they set it.
      if (element.style.getPropertyPriority(property) !== "") continue;
      changed.push({ element, property, was: element.style.getPropertyValue(property) });
      values.push(combined(element, property, extra));
    }
  }
  for (const [index, { element, property }] of changed.entries()) {
    element.style.setProperty(property, values[index] as string);
  }
  extras.clear();
}

// This is outside of every `scene()` and stays for as long as the page. It does nothing in a scene
// that uses none of it.
addPart({ begin: takeOff, finish: putOn });

const styled = (target: Target, who: string) => someElements(target, who) as Styled[];

/**
 * A clip of 5 seconds has its last frame a bit before 5. Without this what leaves would still show a
 * little on it.
 */
const LAST_FRAME = 0.04;

export function leave(target: Target, options: LeaveOptions = {}): void {
  const { before = 0.5, x = 0, y = -30, scale = 1, ease = "inCubic", stagger = 0 } = options;
  const elements = styled(target, "leave");
  if (x !== 0 || y !== 0 || scale !== 1) letMove(elements);
  const last = elements.length - 1;
  addPart({
    seek: (seconds) => {
      const { duration } = aq;
      if (seconds <= duration - before - LAST_FRAME) return;
      const each = Math.max(before - stagger * last, before / 4);
      const step = last > 0 ? Math.min(stagger, (before - each) / last) : 0;
      const u = unit();
      for (const [index, element] of elements.entries()) {
        const at = duration - LAST_FRAME - before + step * index;
        const gone = progress(seconds, at, each, ease);
        if (gone === 0) continue;
        const extra = extraOf(element);
        extra.x += x * u * gone;
        extra.y += y * u * gone;
        extra.scale *= 1 + (scale - 1) * gone;
        extra.opacity *= 1 - gone;
      }
    },
  });
}

/** Turns of a circle between two things that sway: never in step, and never the same again. */
const APART = 0.381966;

export function sway(target: Target, options: SwayOptions = {}): void {
  const { x = 0, rotate = 0, scale = 0, period = 5 } = options;
  const { y = x === 0 && rotate === 0 && scale === 0 ? 10 : 0 } = options;
  const elements = styled(target, "sway");
  letMove(elements);
  addPart({
    seek: (seconds) => {
      const u = unit();
      for (const [index, element] of elements.entries()) {
        const turn = (seconds / period + index * APART) * 2 * Math.PI;
        const extra = extraOf(element);
        extra.x += Math.sin(turn + 1.3) * x * u;
        extra.y += Math.sin(turn) * y * u;
        extra.rotate += Math.sin(turn + 0.7) * rotate;
        extra.scale *= 1 + Math.sin(turn + 2.1) * scale;
      }
    },
  });
}
