import { addPart } from "./runtime.ts";

/**
 * Where things are laid out, whatever moves them right now. What the kit and the editor do to an
 * element is in its style, so without that everything is where the page put it. A transform in a
 * stylesheet is part of the layout, and stays.
 */

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const MOVES = ["transform", "translate", "rotate", "scale"] as const;

type Styled = HTMLElement | SVGElement;

/** Runs something while nothing between these elements and the page is moved. */
export function atRest<T>(elements: readonly Element[], read: () => T): T {
  const moved = new Map<Styled, string>();
  const seen = new Set<Element>();
  for (const element of elements) {
    for (let up: Element | null = element; up && !seen.has(up); up = up.parentElement) {
      seen.add(up);
      const { style } = up as Styled;
      if (MOVES.some((name) => style.getPropertyValue(name) !== "")) {
        moved.set(up as Styled, style.cssText);
      }
    }
  }
  for (const element of moved.keys()) {
    // A shape is often only where it is because of this, see `prepareShape`.
    const kept = element instanceof SVGElement && element.ownerSVGElement ? "translate" : "";
    for (const name of MOVES) if (name !== kept) element.style.removeProperty(name);
  }
  try {
    return read();
  } finally {
    for (const [element, text] of moved) element.style.cssText = text;
  }
}

/**
 * How far what is in an element goes past its bottom, in pixels. Letters are higher than a line
 * that is set tight, and the browser counts those few pixels at the end of the last line as too
 * much. Nobody sees them, so here a line is as high as it says it is.
 */
export function overflowOf(holder: Element): number {
  const over = holder.scrollHeight - holder.clientHeight;
  if (over <= 1) return 0;
  const { bottom } = holder.getBoundingClientRect();
  let lowest = bottom;
  // What is in a drawing takes no room on the page.
  const walker = document.createTreeWalker(
    holder,
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
    ({ parentNode }) =>
      parentNode instanceof SVGElement ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  );
  const range = document.createRange();
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node instanceof Element) {
      // The box of words in the middle of a line is as high as their letters, too.
      if (getComputedStyle(node).display === "inline") continue;
      lowest = Math.max(lowest, node.getBoundingClientRect().bottom);
    } else if (node.parentElement) {
      const line = Number.parseFloat(getComputedStyle(node.parentElement).lineHeight);
      range.selectNodeContents(node);
      for (const { height, bottom: end } of range.getClientRects()) {
        lowest = Math.max(lowest, end - Math.max(0, (height - (line || height)) / 2));
      }
    }
  }
  return Math.min(over, lowest - bottom);
}

export const boxOf = ({ x, y, width, height }: Box, { x: left, y: top }: Box): Box => ({
  x: x - left,
  y: y - top,
  width,
  height,
});

/** The box of an element, from the corner of another one it is in. */
export const boxWithin = (element: Element, holder: Element): Box =>
  atRest([element, holder], () =>
    boxOf(element.getBoundingClientRect(), holder.getBoundingClientRect()),
  );

/** What two elements are both in and what moves with them: the world, or the page. */
export const holderOf = (element: Element): HTMLElement =>
  element.closest<HTMLElement>(".k-world") ??
  element.closest<HTMLElement>(".k-stage") ??
  document.body;

/**
 * Words in the middle of a line, such as a `<span>`, stay where they are whatever their transform
 * says. As a box in that line they do move.
 */
export function letMove(elements: readonly Element[]): void {
  const inline = elements.filter(
    (element) => element instanceof HTMLElement && getComputedStyle(element).display === "inline",
  );
  for (const element of inline) (element as HTMLElement).style.display = "inline-block";
}

/** Elements that the kit has moved, whose transform is no longer what the page says. */
const moved = new WeakSet<Element>();

/**
 * What moves an element is a transform, which would take the place of the one it has already, such
 * as the `translate(-50%, -50%)` that has it in the middle. So that one goes in front of it.
 */
export function keepTransform(elements: readonly HTMLElement[]): void {
  const added = elements.filter((element) => !moved.has(element));
  if (added.length === 0) return;
  const own = added.flatMap((element) => {
    moved.add(element);
    // As it is written: a share of an element stays one when its size changes.
    const said = element.computedStyleMap().get("transform")?.toString() ?? "none";
    return said === "none" ? [] : [{ element, said, was: "" }];
  });
  for (const { element } of own) element.style.removeProperty("transform");
  let isOn = false;
  addPart({
    ...(own.length > 0 && {
      begin: () => {
        if (isOn) for (const { element, was } of own) element.style.transform = was;
        isOn = false;
      },
      finish: () => {
        isOn = true;
        for (const one of own) {
          const { style } = one.element;
          one.was = style.transform;
          if (one.was !== "") style.transform = `${one.said} ${one.was}`;
        }
      },
    }),
    dispose: () => {
      for (const element of added) moved.delete(element);
    },
  });
}
