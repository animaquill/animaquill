import { cuts } from "./canvas-box.ts";
import {
  type Area,
  hasBackground,
  hasText,
  isClipped,
  isFilled,
  isFiltered,
  isSeen,
  isSolid,
  isTurned,
  overlap,
  type PaintedElement,
} from "./layers.ts";
import { fadesByItself, isSet } from "./page-style.ts";

/**
 * Whether the background of a canvas would go over words or a picture that people can see. A browser
 * has it that way if the page says so. But someone who made a scene saw the title in the picture,
 * and a title that is gone is worse than a color that is.
 *
 * A page can have thousands of words. So each of them is only looked at once for a picture, however
 * many canvases there are, and is not compared with all other elements.
 */

/** Text for screen readers is as small as this. */
const TINY = 2;

/** So much of a line is free above and below the letters, and lines can be closer than that. */
const FREE = 0.2;

/** How high a line is for its size. What is higher than that has more than one. */
const LINE = 1.5;

/** How wide the number of something in a list can be. */
const MARKER = 2.5;

/** What is smaller than this part of the page is not looked at for what it has behind it. */
const SMALL = 0.01;

const FAR = 1e5;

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

const wholePage = (): Area => ({ left: 0, top: 0, right: innerWidth, bottom: innerHeight });

export function hasCover(canvas: Element): boolean {
  const style = getComputedStyle(canvas);
  return hasBackground(style) && !style.backgroundClip.includes("text");
}

/** Where the number of something in a list is. The browser does not say. */
function markerOf(element: Element, { left, top, right }: Area): Area {
  const { direction, fontSize, listStylePosition } = getComputedStyle(element);
  const size = Number.parseFloat(fontSize);
  const width = size * MARKER;
  const isInside = listStylePosition === "inside";
  const from = direction === "rtl" ? right - (isInside ? width : 0) : left - (isInside ? 0 : width);
  return { left: from, top, right: from + width, bottom: top + size * LINE };
}

/** Where the words of an element are, line by line, and not where it could have some. */
function linesOf(one: PaintedElement, area: Area): readonly Area[] {
  const { element, pseudo, labelled, marked } = one;
  if (pseudo) return [area];
  const lines: Area[] = marked ? [markerOf(element, area)] : [];
  for (const node of element.childNodes) {
    if (node.nodeType !== Node.TEXT_NODE) continue;
    const words = document.createRange();
    words.selectNodeContents(node);
    lines.push(...words.getClientRects());
  }
  // Nothing says where in there the words of a field are, or those of a `::before`.
  return labelled || (!marked && !hasText(element)) ? [...lines, area] : lines;
}

/** The words of a drawing, which is a picture otherwise. */
const wordsIn = (drawing: Element): readonly Area[] =>
  [...drawing.querySelectorAll("text")]
    .filter((text) => text.checkVisibility({ visibilityProperty: true }))
    .map((text) => text.getBoundingClientRect());

/** What an element that cuts off what is in it leaves of that. */
function openingOf(element: Element, { overflow, contain }: CSSStyleDeclaration): Area {
  const { left, top, right, bottom } = element.getBoundingClientRect();
  const [across, down = across] = overflow.split(" ");
  // With `clip` for one direction the other one is open.
  if (across === down || /paint|strict|content/.test(contain)) return { left, top, right, bottom };
  if (across === "visible") return { left: -FAR, top, right: FAR, bottom };
  if (down === "visible") return { left, top: -FAR, right, bottom: FAR };
  return { left, top, right, bottom };
}

/** What the elements around something do to it. */
interface Around {
  /** What they leave of it. */
  readonly area: Area;
  /** One of them has it turned. */
  readonly turned: boolean;
}

/**
 * What an element and all that it is in do to something in there with this `position`. What is put
 * somewhere is not cut off by those that it does not go by.
 */
function lookAround(known: Map<Element, Map<string, Around>>) {
  const around = (at: Element | null, position: string): Around => {
    if (!at || at === document.body) return { area: wholePage(), turned: false };
    const before = known.get(at)?.get(position);
    if (before) return before;
    const style = getComputedStyle(at);
    const goesBy = position !== "absolute" || style.position !== "static" || isSet(style.transform);
    const isFixed = position === "fixed";
    const isPassed = !goesBy || isFixed || style.display === "contents";
    const { area, turned } = around(at.parentElement, isPassed ? position : style.position);
    const its = {
      area: goesBy && !isFixed && cuts(at, style) ? common(area, openingOf(at, style)) : area,
      turned: turned || isTurned(style, at),
    };
    known.set(at, (known.get(at) ?? new Map<string, Around>()).set(position, its));
    return its;
  };
  return around;
}

/** Without what is free around the letters of a line, whichever way that goes. */
function lettersOf(part: Area, { fontSize, writingMode }: CSSStyleDeclaration): Area {
  const { left, top, right, bottom } = part;
  const isFlat = writingMode.startsWith("horizontal");
  const line = Number.parseFloat(fontSize) * LINE;
  const free = Math.min(isFlat ? bottom - top : right - left, line) * FREE;
  return isFlat
    ? { left, right, top: top + free, bottom: bottom - free }
    : { left: left + free, right: right - free, top, bottom };
}

/** What there is to see in an element: its words by where they are, or all of it as a picture. */
interface Sight {
  readonly words: readonly Area[];
  readonly picture: Area | undefined;
}

function sightOf(
  one: PaintedElement,
  area: Area,
  aroundOf: (element: Element, position: string) => Around,
): Sight {
  const { element, pseudo, tells } = one;
  const isPut = pseudo !== undefined && pseudo.position !== "static";
  const around = aroundOf(element, isPut ? "absolute" : "static");
  const partsOf = (areas: readonly Area[]) =>
    areas.map((part) => common(part, around.area)).filter(isLarge);
  if (tells === "picture" || element.localName === "canvas") {
    const words = element.localName === "svg" ? partsOf(wordsIn(element)) : [];
    return { words, picture: partsOf([area])[0] };
  }
  const parts = partsOf(linesOf(one, area));
  if (around.turned) return { words: parts, picture: undefined };
  const style = pseudo ?? getComputedStyle(element);
  return { words: parts.map((part) => lettersOf(part, style)), picture: undefined };
}

/** Something that leaves nothing to see of what is behind it. */
interface Screen {
  readonly painted: PaintedElement;
  /** Where it does. One with round corners has two of these, that go over each other. */
  readonly areas: readonly Area[];
  /** Those of itself and of what it is in that something behind them can show through. */
  readonly open: readonly Element[];
}

const sizeOfArea = ({ left, top, right, bottom }: Area) => (right - left) * (bottom - top);

/** Whether something behind an element shows, or one that is in there is not where it seems to be. */
const isOpen = (element: Element, style: CSSStyleDeclaration) =>
  Number(style.opacity) < 0.99 ||
  isSet(style.mixBlendMode, "normal") ||
  isSet(style.maskImage) ||
  isFiltered(style) ||
  isClipped(style) ||
  isTurned(style, element);

/** Where an element is solid for sure: not at its corners, and not where it has no background. */
function solidPartsOf(element: Element, style: CSSStyleDeclaration): readonly Area[] {
  const { left, top, right, bottom } = element.getBoundingClientRect();
  const { backgroundClip, borderRadius, borderWidth, padding } = style;
  if (backgroundClip !== "border-box" && /[1-9]/.test(`${borderWidth} ${padding}`)) return [];
  const size = Math.max(right - left, bottom - top);
  const corner = Math.max(
    ...borderRadius
      .split(/[\s/]+/)
      .map((part) => Number.parseFloat(part) * (part.endsWith("%") ? size / 100 : 1)),
  );
  if (corner === 0) return [{ left, top, right, bottom }];
  return [
    { left: left + corner, top, right: right - corner, bottom },
    { left, top: top + corner, right, bottom: bottom - corner },
  ];
}

/** What is around all that is in an element, for whether that hides anything. */
interface Frame {
  readonly area: Area;
  readonly open: readonly Element[];
}

function screensIn(
  elements: readonly PaintedElement[],
  areaIn: (painted: PaintedElement) => Area,
): readonly Screen[] {
  const small = sizeOfArea(wholePage()) * SMALL;
  const known = new Map<Element, Frame>();
  /** What all that is in an element has from that, and from what that is in. */
  const within = (at: Element | null): Frame => {
    if (!at || at === document.body) return { area: wholePage(), open: [] };
    const before = known.get(at);
    if (before) return before;
    const { area, open } = within(at.parentElement);
    const style = getComputedStyle(at);
    const its = {
      area: cuts(at, style) ? common(area, openingOf(at, style)) : area,
      open: isOpen(at, style) ? [at, ...open] : open,
    };
    known.set(at, its);
    return its;
  };
  const screens: Screen[] = [];
  for (const painted of elements) {
    const { element, parent, pseudo, shows } = painted;
    // A page can have a thousand cells with a color, and to ask each for its style takes a while.
    if (!shows || pseudo || sizeOfArea(areaIn(painted)) < small) continue;
    // The background of what has text in it has a place of its own, below that text.
    if (parent?.element === element && screens.at(-1)?.painted === parent) screens.pop();
    const style = getComputedStyle(element);
    if (!isSolid(style) && !isFilled(element, style)) continue;
    if (!element.checkVisibility({ visibilityProperty: true })) continue;
    const { area, open } = within(element.parentElement);
    screens.push({
      painted,
      areas: solidPartsOf(element, style)
        .map((part) => common(part, area))
        .filter(isLarge),
      open: isOpen(element, style) ? [element, ...open] : open,
    });
  }
  return screens;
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

/** A canvas, and what else there is to know about it for this. */
interface Covering {
  readonly canvas: Element;
  /** What shows of it. */
  readonly area: Area;
  /** What is painted after it. */
  readonly over: ReadonlySet<PaintedElement>;
  /** Says of an element how many are painted before it. */
  readonly rankOf: (painted: PaintedElement) => number;
}

/** For one picture: this knows nothing of what changes on the page. */
export function lookBehind(
  elements: readonly PaintedElement[],
  /** Where all of something is, with the text that goes out over its edges. */
  areaIn: (painted: PaintedElement) => Area,
) {
  const sights = new Map<PaintedElement, Sight>();
  const seen = new Map<PaintedElement, boolean>();
  const aroundOf = lookAround(new Map());
  let screens: readonly Screen[] | undefined;
  /** Whether something in between has all of this behind it already. */
  const isHidden = (one: PaintedElement, part: Area, { canvas, over, rankOf }: Covering) =>
    (screens ??= screensIn(elements, areaIn)).some(
      ({ painted, areas, open }) =>
        areas.some((area) => isWithin(part, area)) &&
        rankOf(painted) > rankOf(one) &&
        !over.has(painted) &&
        !painted.element.contains(one.element) &&
        open.every((element) => element.contains(canvas)),
    );
  /** Whether the background of a canvas would hide this from people. */
  return (one: PaintedElement, covering: Covering): boolean => {
    const { canvas, area } = covering;
    const { element, marked } = one;
    // To find out where the words are takes longer than this, and a slide can be over all of them.
    if (!marked && isHidden(one, common(areaIn(one), wholePage()), covering)) return false;
    const sight = sights.get(one) ?? sightOf(one, areaIn(one), aroundOf);
    sights.set(one, sight);
    const parts = sight.words
      .filter((part) => overlap(part, area))
      .map((part) => common(part, area));
    const { picture } = sight;
    if (picture && isWithin(picture, area) && !element.contains(canvas)) parts.push(picture);
    if (parts.every((part) => isHidden(one, part, covering))) return false;
    const isShown = seen.get(one) ?? isSeen(one, false);
    seen.set(one, isShown);
    return isShown && matters(canvas, one);
  };
}
