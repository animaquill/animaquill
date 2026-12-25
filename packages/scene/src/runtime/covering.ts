import {
  type Area,
  hasBackground,
  hasText,
  isSeen,
  overlap,
  type PaintedElement,
} from "./layers.ts";
import { fadesByItself, isSet } from "./page-style.ts";

/**
 * Whether the background of a canvas would go over words or a picture that people can see. A browser
 * has it that way if the page says so. But someone who made a scene saw the title in the picture,
 * and a title that is gone is worse than a color that is.
 */

/** Text for screen readers is as small as this. */
const TINY = 2;

/** So much of a line is free above and below the letters, and lines can be closer than that. */
const FREE = 0.2;

const isLarge = ({ left, top, right, bottom }: Area) =>
  right - left >= TINY && bottom - top >= TINY;

export const common = (one: Area, other: Area): Area => ({
  left: Math.max(one.left, other.left),
  top: Math.max(one.top, other.top),
  right: Math.min(one.right, other.right),
  bottom: Math.min(one.bottom, other.bottom),
});

const isWithin = (inner: Area, outer: Area) =>
  inner.left >= outer.left - 0.5 &&
  inner.top >= outer.top - 0.5 &&
  inner.right <= outer.right + 0.5 &&
  inner.bottom <= outer.bottom + 0.5;

export function hasCover(canvas: Element): boolean {
  const style = getComputedStyle(canvas);
  return hasBackground(style) && !style.backgroundClip.includes("text");
}

/** Where the words of an element are, line by line, and not where it could have some. */
function linesOf({ element, pseudo }: PaintedElement, area: Area): readonly Area[] {
  if (pseudo || !hasText(element)) return [area];
  return [...element.childNodes].flatMap((node) => {
    if (node.nodeType !== Node.TEXT_NODE) return [];
    const words = document.createRange();
    words.selectNodeContents(node);
    return [...words.getClientRects()];
  });
}

/** What the elements around something leave of it. */
function leftOf(element: Element, isPut: boolean, areas: readonly Area[]): readonly Area[] {
  let left = areas;
  let at: Element | null = element;
  let position = isPut ? "absolute" : "static";
  while (at && at !== document.body) {
    const style = getComputedStyle(at);
    // What is put somewhere is not cut off by those that it does not go by.
    const isAround =
      position !== "absolute" || style.position !== "static" || isSet(style.transform);
    if (position === "fixed" || style.display === "contents" || style.display === "inline") {
      // Neither of them cuts off anything.
    } else if (isAround && isSet(style.overflow, "visible")) {
      const box = at.getBoundingClientRect();
      left = left.map((area) => common(area, box));
    }
    if (isAround && position !== "fixed" && style.display !== "contents") position = style.position;
    at = at.parentElement;
  }
  return left;
}

/** An element and all that it is in, as far as another one is not in there as well. */
function apartFrom(element: Element, other: Element): readonly Element[] {
  const those: Element[] = [];
  for (let at: Element | null = element; at && !at.contains(other); at = at.parentElement) {
    those.push(at);
  }
  return those;
}

const opacityOf = (those: readonly Element[]) =>
  those.reduce((opacity, element) => opacity * Number(getComputedStyle(element).opacity), 1);

/** Whether something can show more or less of an element at another time. */
function canFade(element: Element): boolean {
  const style = getComputedStyle(element);
  const own = (element as Partial<HTMLElement>).style?.opacity ?? "";
  return (
    own !== "" ||
    (/[1-9]/.test(style.transitionDuration) && /opacity|all/.test(style.transitionProperty)) ||
    fadesByItself(element)
  );
}

const sizeOf = (element: Element | undefined) =>
  element instanceof HTMLElement ? `${element.offsetWidth} ${element.offsetHeight}` : undefined;

/**
 * Whether it matters that a canvas goes over this. A title counts before it fades in and after it
 * faded out: the background of the canvas would come and go with it. One in another part of the
 * scene that takes turns with the one of the canvas does not, once either of them is on its way.
 */
function matters(canvas: Element, { element, pseudo }: PaintedElement): boolean {
  const [its, own] = [apartFrom(element, canvas), apartFrom(canvas, element)];
  const opacity = opacityOf(its) * Number(pseudo?.opacity ?? 1);
  const others = opacityOf(own);
  if (others === 0) return false;
  if (opacity === 1 && others === 1) return true;
  const [around, isFading] = [own.slice(1), its.some(canFade)];
  const isInTurn = opacityOf(around) < 1 || around.some(canFade);
  if (opacity === 0) return isFading && !isInTurn;
  return !((isFading || opacity < 1) && isInTurn && sizeOf(its.at(-1)) === sizeOf(own.at(-1)));
}

/** Whether the background of a canvas, that has this area, would hide this from people. */
export function wouldHide(
  canvas: Element,
  area: Area,
  one: PaintedElement,
  areaOfOne: Area,
  /** Whether something in between is over this part of it anyway. */
  isHidden: (part: Area) => boolean,
): boolean {
  const { element, pseudo, tells } = one;
  const isPicture = tells === "picture";
  if (isPicture && element.contains(canvas)) return false;
  const areas = isPicture ? [areaOfOne] : linesOf(one, areaOfOne);
  const isPut = pseudo !== undefined && pseudo.position !== "static";
  const parts = leftOf(element, isPut, areas).flatMap((part) => {
    if (!isLarge(part)) return [];
    if (isPicture) return isWithin(part, area) ? [part] : [];
    const free = (part.bottom - part.top) * FREE;
    const { left, right } = part;
    const letters = { left, right, top: part.top + free, bottom: part.bottom - free };
    return overlap(letters, area) ? [common(letters, area)] : [];
  });
  return (
    parts.length > 0 &&
    isSeen(one, false) &&
    matters(canvas, one) &&
    parts.some((part) => !isHidden(part))
  );
}
