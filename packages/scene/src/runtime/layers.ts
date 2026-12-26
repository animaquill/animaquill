import { hasCover, lookBehind } from "./covering.ts";
import { isSet, mayBlend, readPageStyle } from "./page-style.ts";

/**
 * Which canvases of a page go below its HTML. A picture has every canvas as a layer of its own,
 * under all of the HTML or over all of it, see `startCapture`. So this works out where the browser
 * would paint each of them: one with nothing of the page below it is right at the bottom, one with
 * nothing above it is right at the top, and only what is in between two pieces of HTML cannot be.
 *
 * It goes by how the page is made and not by what shows on a frame. Something that fades in, or
 * moves away, would have a canvas change its place in the middle of a scene.
 */

/** What an element is for where it gets painted. */
export interface Painted {
  readonly parent: Painted | undefined;
  /** `z-index`, or undefined for `auto`. Only what is positioned, or in a flex box, goes by it. */
  readonly z: number | undefined;
  /** Out of the flow for painting: positioned, or something that makes a stacking context. */
  readonly raised: boolean;
  /** What is in it stays in it: a stacking context. */
  readonly closed: boolean;
  /** Something to see of its own: text, a picture, a background, a border. */
  readonly shows: boolean;
  /** Text and pictures get painted over all backgrounds that are in the flow with them. */
  readonly inline: boolean;
  /** It keeps its place in the flow, and all that is in it gets painted right there: an `<svg>`. */
  readonly whole?: boolean;
  /** The same, but what is raised in there passes by it: something in a grid, an `inline-block`. */
  readonly item?: boolean;
  /** It has no box, only what is in it does. */
  readonly bare?: boolean;
  /** It can get a `z-index`, and a position for that, without anything else on the page moving. */
  readonly movable?: boolean;
  /** Something in it is blended with what is below it, and would not be if it were closed. */
  readonly blends?: boolean;
  /** It is raised and closed on this frame, and where the canvases go should not depend on that. */
  readonly fades?: boolean;
}

/** Below what is in the flow, in the flow, and over it: `z-index` of 0 is over it already. */
const IN_FLOW = -0.5;

/**
 * What gets another place for a while: those that are `lifted` get `isolation: isolate`, which makes
 * them raised and closed. Those that go `up` get a `z-index` of 1 as well.
 */
export interface Moves<T> {
  readonly lifted: ReadonlySet<T>;
  readonly up: ReadonlySet<T>;
}

/** Besides these moves, that what `fades` gets painted as it is on this frame. */
interface Now extends Moves<Painted> {
  readonly isNow?: boolean;
}

const STILL: Moves<never> = { lifted: new Set(), up: new Set() };

/** Where something gets painted among all others, to compare part by part. */
type Place = readonly number[];

/**
 * The order of painting of CSS 2.1, appendix E, without floats. `order` is that of the page. The
 * letters of a title all have their places in the same one, which is only looked for once.
 */
function placesOf(
  elements: readonly Painted[],
  order: ReadonlyMap<Painted, number>,
  { lifted, up, isNow = false }: Now = STILL,
): readonly Place[] {
  const isMoved = (at: Painted) => lifted.has(at) || (isNow && at.fades === true);
  const isRaised = (at: Painted) => at.raised || isMoved(at);
  const NOWHERE: Place = [];
  /** By whether what this is for is raised itself. It has its place in the nearest stacking context
   * then, and passes by all that is raised without being one. */
  const known = [new Map<Painted, Place>(), new Map<Painted, Place>()] as const;
  /** The places of all that something is in and that has one, and its own. */
  const placeFrom = (at: Painted | undefined, isUp: boolean): Place => {
    if (!at) return NOWHERE;
    const before = known[Number(isUp)]?.get(at);
    if (before) return before;
    const raised = isRaised(at);
    const passes = isUp && !at.closed && !isMoved(at) && !up.has(at);
    const isPiece = at.whole || (at.item && !isUp);
    let place: Place;
    if (raised ? passes : !isPiece) {
      place = placeFrom(at.parent, isUp);
    } else {
      const its = order.get(at) as number;
      const own = raised ? [up.has(at) ? 1 : (at.z ?? 0), its] : [IN_FLOW, 1, its];
      place = [...placeFrom(at.parent, raised), ...own];
    }
    known[Number(isUp)]?.set(at, place);
    return place;
  };
  return elements.map((element) => {
    // Its own background comes before all that is in it, also before what is below the flow there.
    if (isRaised(element) || element.whole || element.item) {
      return [...placeFrom(element, false), Number.NEGATIVE_INFINITY];
    }
    const place = placeFrom(element.parent, false);
    return [...place, IN_FLOW, element.inline ? 1 : 0, order.get(element) as number];
  });
}

function compare(a: Place, b: Place): number {
  for (let at = 0; at < Math.min(a.length, b.length); at += 1) {
    const [one, other] = [a[at] as number, b[at] as number];
    if (one !== other) return one - other;
  }
  return a.length - b.length;
}

/**
 * Says of each of these elements how many are painted before it. That takes one look at each and one
 * sort, however often it is asked then: a title can have hundreds of letters.
 */
function ranksIn<T extends Painted>(elements: readonly T[], moves?: Now): (element: T) => number {
  const order = new Map<Painted, number>(elements.map((element, index) => [element, index]));
  const places = placesOf(elements, order, moves);
  const sorted = [...elements.keys()].toSorted((a, b) =>
    compare(places[a] as Place, places[b] as Place),
  );
  const ranks = new Int32Array(elements.length);
  for (const [rank, index] of sorted.entries()) ranks[index] = rank;
  return (element) => ranks[order.get(element) as number] as number;
}

export interface PlacedCanvas<T extends Painted> {
  readonly canvas: T;
  /** Below all of the page, and else over all of it. */
  readonly back: boolean;
  /** What the page has over it, and the picture below it. */
  readonly covers: readonly T[];
  /** What is painted after it, also when that is all of the page. */
  readonly later: readonly T[];
  /** What the page has below one that it says goes below all of it: the picture has that over it. */
  readonly under: readonly T[];
}

/**
 * Where each canvas goes, those that are painted first coming first. The elements come in the order
 * of the page. The page can say `back` itself, and is then right.
 */
export function placeCanvases<T extends Painted>(
  canvases: ReadonlyMap<T, { readonly back: boolean }>,
  elements: readonly T[],
): readonly PlacedCanvas<T>[] {
  const rankOf = ranksIn(elements);
  const shown = elements.filter((element) => element.shows && !canvases.has(element));
  return [...canvases.keys()]
    .toSorted((a, b) => rankOf(a) - rankOf(b))
    .map((canvas) => {
      const its = rankOf(canvas);
      const back =
        canvases.get(canvas)?.back === true || shown.every((element) => rankOf(element) > its);
      const later = shown.filter((element) => rankOf(element) > its);
      const covers = back ? [] : later;
      const under = back ? shown.filter((element) => rankOf(element) < its) : [];
      return { canvas, back, covers, later, under };
    });
}

/**
 * As few as possible, so that all others are still in this order by their ranks. Of any two that
 * changed places, at least one is among them. Most of the time that is only a canvas, or a title.
 */
function leftOut(inOrder: Int32Array, ranks: Int32Array): readonly number[] {
  /** The last one of the longest row that has this many before it, and what is before each. */
  const ends: number[] = [];
  const previous = new Map<number, number | undefined>();
  for (const at of inOrder) {
    let [low, high] = [0, ends.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((ranks[ends[middle] as number] as number) < (ranks[at] as number)) low = middle + 1;
      else high = middle;
    }
    previous.set(at, ends[low - 1]);
    ends[low] = at;
  }
  const row = new Set<number>();
  for (let at = ends.at(-1); at !== undefined; at = previous.get(at)) row.add(at);
  return [...inOrder].filter((at) => !row.has(at));
}

/** More rounds than this never helped. */
const MAX_ROUNDS = 6;

/** How many pairs of elements may be compared at once, and in all that is still to be tried. */
export interface Effort {
  readonly once: number;
  left: number;
}

/**
 * Canvases that have their boxes without their pixels in the page are stacking contexts there, see
 * `Cover`, and may go over what they were below. This finds what of the page has to move as well for
 * all of it to look as before, or undefined if that is not possible.
 *
 * Each canvas comes with what has to stay over it. With `meet`, two of them have a place in common.
 * When hundreds each have to move, every one changes places with every other one: that many pairs
 * are not compared, but count as not possible.
 */
export function movesFor<T extends Painted>(
  covers: ReadonlyMap<T, readonly T[]>,
  elements: readonly T[],
  meet: (one: T, other: T) => boolean,
  effort: Effort,
): Moves<T> | undefined {
  const isRaised = (one: Painted) => one.raised || one.fades === true;
  const flat = [...covers.keys()].filter((canvas) => !isRaised(canvas));
  if (flat.length === 0) return STILL;
  const rankOf = ranksIn(elements, { ...STILL, isNow: true });
  const alone = ranksIn(elements, { lifted: new Set(flat), up: new Set(), isNow: true });
  const around = new Set<Painted>();
  for (const canvas of covers.keys()) {
    for (let at = canvas.parent; at && !around.has(at); at = at.parent) around.add(at);
  }
  /** In something raised, it has its place with that. */
  const isPartOfRaised = (element: Painted) => {
    for (let at: Painted | undefined = element; at && !around.has(at); at = at.parent) {
      if (isRaised(at)) return true;
    }
    return false;
  };
  /** What is in the flow and would be below a canvas. */
  const low = new Set<T>();
  for (const canvas of flat) {
    for (const element of covers.get(canvas) ?? []) {
      const isLow = rankOf(element) > rankOf(canvas) && alone(element) < alone(canvas);
      if (isLow && !isPartOfRaised(element)) low.add(element);
    }
  }
  /** The next one further out that could be lifted instead, with all that is in it. */
  const outOf = ({ parent }: T) =>
    parent && !isRaised(parent) && !parent.whole && !around.has(parent) ? (parent as T) : undefined;
  /** What to lift: as few elements as possible, or as little of the page. */
  const rootsOf = (few: boolean) => {
    const roots = new Set<T>();
    for (const element of low) {
      let root: T | undefined = element;
      while (root && !roots.has(root)) {
        const further = outOf(root);
        if (!root.bare && !(few && further)) break;
        root = further;
      }
      if (!root || root.blends) return undefined;
      roots.add(root);
    }
    return roots;
  };

  const seen = elements.filter((element) => element.shows || covers.has(element));
  const before = Int32Array.from(seen, rankOf);
  const inOrder = Int32Array.from(seen.keys()).toSorted(
    (a, b) => (before[a] as number) - (before[b] as number),
  );
  /**
   * Each that was over something that it has a place in common with, and is not with these moves. Or
   * undefined if too many of them changed places.
   */
  const lostWith = ({ lifted, up }: Moves<T>): ReadonlySet<T> | undefined => {
    const after = Int32Array.from(seen, ranksIn(elements, { lifted, up, isNow: true }));
    const moved = new Set<Painted>();
    // What something is in comes before it.
    for (const element of elements) {
      const { parent } = element;
      const isIn = parent !== undefined && moved.has(parent);
      if (isIn || lifted.has(element) || up.has(element)) moved.add(element);
    }
    /** Two that changed places, the one that was over the other first. */
    const changed: (readonly [T, T])[] = [];
    const most = Math.min(effort.once, effort.left);
    for (const at of leftOut(inOrder, after)) {
      const one = seen[at] as T;
      const [first, then] = [before[at] as number, after[at] as number];
      for (let index = 0; index < seen.length; index += 1) {
        const wasOver = first > (before[index] as number);
        if (wasOver === then > (after[index] as number)) continue;
        const other = seen[index] as T;
        if (!moved.has(one) && !moved.has(other)) continue;
        if (changed.length === most) return undefined;
        changed.push(wasOver ? [one, other] : [other, one]);
      }
    }
    effort.left -= changed.length;
    return new Set(changed.filter(([over, under]) => meet(over, under)).map(([over]) => over));
  };

  for (const few of low.size > 0 ? [true, false] : [false]) {
    const roots = rootsOf(few);
    if (!roots) continue;
    const lifted = new Set([...flat, ...roots]);
    /** The furthest out that has a place among the canvases. */
    const outerOf = (element: T) => {
      let outer: Painted | undefined;
      for (let at: Painted | undefined = element; at && !around.has(at); at = at.parent) {
        if (isRaised(at) || lifted.has(at as T)) outer = at;
      }
      return outer as T | undefined;
    };
    const up = new Set<T>();
    for (let round = 0; round < MAX_ROUNDS; round += 1) {
      const those = lostWith({ lifted, up });
      if (!those) break;
      const lost = [...those].map(outerOf);
      if (lost.length === 0) return { lifted: roots, up };
      const isPossible = lost.every(
        (one) => one?.movable && !up.has(one) && !one.z && (one.closed || one.fades || !one.blends),
      );
      if (!isPossible) break;
      for (const one of lost) up.add(one as T);
    }
  }
  return undefined;
}

/** `<canvas data-aq-layer="back">` */
const LAYER_ATTRIBUTE = "data-aq-layer";

const saysBack = (canvas: Element) => canvas.getAttribute(LAYER_ATTRIBUTE) === "back";

/** A page with more elements than this is not looked through on every frame. */
const MAX_ELEMENTS = 2000;

/** Elements that are something to see without a word of text in them. */
const PICTURES =
  "img,svg,video,picture,iframe,object,embed,input,textarea,select,button,progress,meter,hr,math";

/** What never gets painted. */
const UNPAINTED = "script,style,template,link,meta,title,noscript,source,track";

export /** A `::before` or an `::after`, by what it belongs to. */
interface Pseudo {
  readonly element: Element;
  readonly side: "::before" | "::after";
}

/** What of a page gets another place, see `movesFor`. Of its pseudo-elements only those that go up. */
export interface PageMoves extends Moves<Element> {
  readonly pseudos: readonly Pseudo[];
}

export interface PaintedElement extends Painted {
  readonly parent: PaintedElement | undefined;
  readonly element: Element;
  /** It is only a pseudo-element of it, that looks like this. */
  readonly pseudo?: CSSStyleDeclaration;
  readonly side?: Pseudo["side"];
  /** There are words in it, or it is a picture. Only backgrounds may be covered without a word. */
  readonly tells?: "words" | "picture" | undefined;
  /** A `::before` or an `::after` in its flow has something to read. */
  readonly labelled?: boolean;
  /** It is in a list, and has its number or its dot. */
  readonly marked?: boolean;
  /** It has the opposite color of what is behind it, or something that it is in has. */
  readonly inverts?: boolean;
  /** What is in it shows through on this frame: it has an `opacity`. */
  readonly faint?: boolean;
  /** It `fades`, and not only for a moment. */
  readonly lasts?: boolean;
  readonly display?: string;
  /** Something can have its place from it. */
  readonly positioned?: boolean;
  /** It is right in a flex box or a grid. */
  readonly held?: boolean;
  blends?: boolean;
  movable?: boolean;
  /** A canvas in the flow as a block: its box is painted with those of other blocks. */
  readonly block?: boolean;
  /** One with nothing but a color behind it: the browser paints that along with the pixels. */
  readonly plain?: boolean;
}

/** Things of an `<svg>` to see, each as a whole. */
const SHAPES = "path,rect,circle,ellipse,line,polyline,polygon,text,image,use";

/** What of an `<svg>` is only there for other things in it. */
const UNDRAWN =
  "defs,symbol,clipPath,mask,marker,pattern,linearGradient,radialGradient,filter,desc,metadata";

/** Whether something is a part of an `<svg>`, and not one itself or HTML that is in one. */
export const isDrawn = (element: Element) =>
  element instanceof SVGElement &&
  element.parentElement instanceof SVGElement &&
  element.parentElement.localName !== "foreignObject";

const CLEAR = /^transparent$|^rgba\(.*, 0\)$|\/ 0\)$/;

/** Something with keyframes can be at zero, and then it is there and does nothing. */
export const isFiltered = ({ filter }: CSSStyleDeclaration) =>
  isSet(filter) && filter !== "blur(0px)";

/** As above: an inset of nothing, or one that goes out over the edges, takes nothing away. */
export const isClipped = ({ clipPath }: CSSStyleDeclaration) =>
  isSet(clipPath) && !/^inset\((?:(?:0|-[\d.]+)(?:px|%) ?)+\)$/.test(clipPath);

/** Whether something has any containment, whatever it has that from. */
export const isContained = ({ contain, contentVisibility, containerType }: CSSStyleDeclaration) =>
  isSet(contain) || isSet(contentVisibility, "visible") || containerType.includes("size");

export const hasBackground = (style: CSSStyleDeclaration) =>
  !CLEAR.test(style.backgroundColor) || isSet(style.backgroundImage);

function hasBox(style: CSSStyleDeclaration): boolean {
  return (
    hasBackground(style) ||
    isSet(style.boxShadow) ||
    [style.borderTopWidth, style.borderRightWidth, style.borderBottomWidth, style.borderLeftWidth]
      // A border without a style has no width.
      .some((width) => Number.parseFloat(width) > 0)
  );
}

export const hasText = (element: Node) =>
  [...element.childNodes].some(
    (node) => node.nodeType === Node.TEXT_NODE && (node.nodeValue ?? "").trim() !== "",
  );

/** What an element has as its `::before` and `::after`. */
const pseudosOf = (element: Element) =>
  ["::before", "::after"].map((pseudo) => {
    const style = getComputedStyle(element, pseudo);
    return style.content === "none" || style.content === "normal" ? undefined : style;
  });

/** Whether it is somewhere else than in the flow of its element. */
const isPut = ({ position }: CSSStyleDeclaration) => /absolute|fixed/.test(position);

/** Each `<svg>` that has one of these canvases in it. */
function drawingsAround(canvases: readonly Element[]): ReadonlySet<Element> {
  const drawings = new Set<Element>();
  for (const canvas of canvases) {
    let at = canvas.closest("svg");
    while (at && !drawings.has(at)) {
      drawings.add(at);
      at = at.parentElement?.closest("svg") ?? null;
    }
  }
  return drawings;
}

/** A part of an `<svg>`: they get painted one after the other, whatever their style says. */
function drawnPart(element: Element, style: CSSStyleDeclaration, isOpen: boolean) {
  const holds = element.localName === "foreignObject";
  const hasPaint = element.matches("image,use") || isSet(style.fill) || isSet(style.stroke);
  return {
    z: undefined,
    raised: false,
    closed: false,
    whole: holds,
    shows: holds
      ? hasText(element) || hasBox(style)
      : (element.localName === "svg" && !isOpen) || (element.matches(SHAPES) && hasPaint),
    inline: true,
    tells:
      element.localName === "text"
        ? "words"
        : element.matches("image,use") || (element.localName === "svg" && !isOpen)
          ? "picture"
          : undefined,
  } as const;
}

/** What a pseudo-element has to read, and not only to look at. */
const saysSomething = ({ content }: CSSStyleDeclaration) =>
  /"[^"]*[^"\s][^"]*"|counter/.test(content);

/** Whether something gets the opposite color of what is behind it. */
const isInverting = ({ mixBlendMode }: CSSStyleDeclaration) =>
  /difference|exclusion/.test(mixBlendMode);

/** A pseudo-element that has a place of its own: a shade over all of a card, a label in a corner. */
function putPseudo(
  element: Element,
  side: Pseudo["side"],
  style: CSSStyleDeclaration | undefined,
  parent: PaintedElement | undefined,
  closes: boolean,
): PaintedElement | undefined {
  if (!style || !isPut(style)) return undefined;
  const z = style.zIndex === "auto" ? undefined : Number(style.zIndex);
  const closed = z !== undefined || closes || style.position === "fixed";
  const shows = style.content !== '""' || hasBox(style);
  const tells = saysSomething(style) ? "words" : undefined;
  const inverts = isInverting(style) || parent?.inverts === true;
  const its = { element, side, pseudo: style, parent, tells, inverts } as const;
  return { ...its, z, raised: true, closed, shows, inline: true, movable: true };
}

/** Where a pseudo-element is, which the browser does not tell: all it could be in when unsure. */
function areaOfPseudo(element: Element, style: CSSStyleDeclaration): DOMRect {
  if (style.position === "fixed") return new DOMRect(0, 0, innerWidth, innerHeight);
  let holder: Element | null = element;
  const holds = (at: Element) => {
    const its = getComputedStyle(at);
    return its.position !== "static" || isSet(its.transform);
  };
  while (holder && !holds(holder)) holder = holder.parentElement;
  if (!(holder instanceof HTMLElement)) return new DOMRect(0, 0, innerWidth, innerHeight);
  const around = holder.getBoundingClientRect();
  const px = (...names: string[]) =>
    names.reduce((sum, name) => sum + Number.parseFloat(style.getPropertyValue(name)), 0);
  const isWhole = style.boxSizing === "border-box";
  const width = isWhole
    ? px("width")
    : px("width", "padding-left", "padding-right", "border-left-width", "border-right-width");
  const height = isWhole
    ? px("height")
    : px("height", "padding-top", "padding-bottom", "border-top-width", "border-bottom-width");
  const left = px("left", "margin-left") + holder.clientLeft - holder.scrollLeft;
  const top = px("top", "margin-top") + holder.clientTop - holder.scrollTop;
  const [x, y] = [around.width / holder.offsetWidth, around.height / holder.offsetHeight];
  const area = [around.left + left * x, around.top + top * y, width * x, height * y] as const;
  const isMoved = [style.transform, style.translate, style.scale, style.rotate].some((value) =>
    isSet(value),
  );
  return isMoved || !area.every(Number.isFinite) ? around : new DOMRect(...area);
}

export type Area = Pick<DOMRect, "left" | "top" | "right" | "bottom">;

/** Where the words of something without a box are. */
function areaOfWords(element: Element): Area {
  const words = document.createRange();
  words.selectNodeContents(element);
  return words.getBoundingClientRect();
}

/** The same with the text in an element that goes out over its edges, to the right and below. */
function withText({ element, display }: PaintedElement, area: Area): Area {
  if (!(element instanceof HTMLElement) || display === "inline") return area;
  const { clientWidth, clientHeight, scrollWidth, scrollHeight } = element;
  const isOut = scrollWidth > clientWidth || scrollHeight > clientHeight;
  if (!isOut || getComputedStyle(element).overflow !== "visible") return area;
  const { offsetWidth, offsetHeight } = element;
  const { left, top } = area;
  const across = offsetWidth > 0 ? (area.right - left) / offsetWidth : 1;
  const down = offsetHeight > 0 ? (area.bottom - top) / offsetHeight : 1;
  const right = Math.max(area.right, left + scrollWidth * across);
  return { left, top, right, bottom: Math.max(area.bottom, top + scrollHeight * down) };
}

const hasMoreThanColor = (style: CSSStyleDeclaration) =>
  isSet(style.backgroundImage) ||
  isSet(style.boxShadow) ||
  isSet(style.outlineStyle) ||
  /[1-9]/.test(`${style.padding} ${style.borderWidth} ${style.borderRadius}`);

/** Whether something in this gets painted in one go, in the place of a text. */
export const isIn = (holder: Element) => /flex|grid/.test(getComputedStyle(holder).display);

/** Whether a word is right in a custom element that has all it shows for itself. */
const hasWordsWithin = ({ shadowRoot }: Element) =>
  shadowRoot !== null &&
  [shadowRoot, ...shadowRoot.querySelectorAll(":not(style,script)")].some(hasText);

/** Fields to write in: what they have to read is a word. */
const FIELDS = "input,textarea,select,button";

function tellsOf(element: Element, text: boolean): PaintedElement["tells"] {
  if (text || hasWordsWithin(element) || element.matches(FIELDS)) return "words";
  return element.matches(`${PICTURES}:not(hr)`) ? "picture" : undefined;
}

/** All of the page, or undefined when that is too much to look at. */
function paintedIn(
  body: HTMLElement,
  canvases: readonly Element[],
  animations: readonly Animation[],
): readonly PaintedElement[] | undefined {
  /** Those to look into. Any other is a picture, and nothing goes between its parts. */
  const open = drawingsAround(canvases);
  const styles = readPageStyle(animations);
  const all: PaintedElement[] = [];
  const isPainted = (element: Element, within: Element | null) => {
    if (element.matches(UNPAINTED)) return false;
    if (within && !open.has(within)) return false;
    if (!isDrawn(element) || element.localName === "text") return true;
    return element.closest(`text,${UNDRAWN}`) === null;
  };
  const pseudosFor = (element: Element) =>
    styles.hasPseudos(element) ? pseudosOf(element) : ([undefined, undefined] as const);
  const put = (
    element: Element,
    name: Pseudo["side"],
    style: CSSStyleDeclaration | undefined,
    painted?: PaintedElement,
  ) => {
    if (!style || !isPut(style)) return;
    const closes = styles.closes(element, style, name) === "stays";
    const one = putPseudo(element, name, style, painted, closes);
    if (one) all.push(one);
  };
  /** Says whether it got to the end. */
  const lookInto = (
    container: Element,
    parent: PaintedElement | undefined,
    /** The drawing or the picture that this is a part of. */
    within: Element | null,
    /** Whether what is in there is right in a flex box or a grid. */
    held: boolean,
  ): boolean => {
    for (let at = container.firstElementChild; at; at = at.nextElementSibling) {
      if (!isPainted(at, within)) continue;
      if (all.length >= MAX_ELEMENTS) return false;
      if (!look(at, parent, within, held)) return false;
    }
    return true;
  };
  const look = (
    element: Element,
    parent: PaintedElement | undefined,
    within: Element | null,
    held: boolean,
  ): boolean => {
    const style = getComputedStyle(element);
    const isOpen = open.has(element);
    const inside = /^(?:svg|canvas|picture|math|object)$/.test(element.localName)
      ? element
      : within;
    if (isDrawn(element)) {
      const part: PaintedElement = { element, parent, ...drawnPart(element, style, isOpen) };
      all.push(part);
      return lookInto(element, part, inside, false);
    }
    const { display } = style;
    // Without a box there is nothing that could be put anywhere else.
    const bare = display === "contents";
    const position = !bare && styles.has(element, "position") ? style.position : "static";
    const positioned = position !== "static";
    const canOrder = (positioned || held) && !bare && styles.has(element, "z-index");
    const zIndex = canOrder ? style.zIndex : "auto";
    const z = zIndex === "auto" ? undefined : Number(zIndex);
    const ordered = z !== undefined;
    const closes = bare ? undefined : styles.closes(element, style);
    const context = closes === "stays";
    const isCanvas = element.localName === "canvas";
    const text = hasText(element);
    const content = !isOpen && (text || element.matches(PICTURES) || element.shadowRoot !== null);
    const isItem = !isCanvas && (display.startsWith("inline-") || held);
    const pseudos = pseudosFor(element);
    const flowing = pseudos.filter((pseudo) => pseudo && !isPut(pseudo));
    const raised = positioned || ordered || context;
    const faint = !bare && styles.has(element, "opacity") && Number(style.opacity) < 1;
    const labelled = flowing.some((pseudo) => pseudo && saysSomething(pseudo));
    const marked = display.includes("list-item") && isSet(style.listStyleType);
    const says = text || labelled || marked;
    const painted: PaintedElement = {
      element,
      parent,
      z,
      raised,
      closed: ordered || context || (isOpen && raised) || /fixed|sticky/.test(position),
      // The page never has any of a canvas to see, also of one that is hidden and not drawn at all.
      shows: !isCanvas && (content || flowing.length > 0 || hasBox(style)),
      inline: content || isCanvas,
      whole: isOpen,
      item: isItem,
      bare,
      fades: closes === "lasts" || closes === "passes",
      faint,
      lasts: closes === "lasts",
      block: isCanvas && !display.startsWith("inline") && style.float === "none" && !held,
      plain: isCanvas && !hasMoreThanColor(style),
      movable: true,
      tells: isOpen && !text ? undefined : tellsOf(element, says),
      labelled,
      marked,
      inverts: (closes !== undefined && isInverting(style)) || parent?.inverts === true,
      display,
      positioned,
      held,
    };
    // What is `static` needs a position for a `z-index`, and this would then have its place from that.
    const isPutIn = pseudos.some((pseudo) => pseudo && isPut(pseudo));
    const inner = isPutIn ? painted : /absolute|fixed/.test(position) ? parent : undefined;
    for (let at = inner; at && !at.positioned; at = at.parent) if (!at.held) at.movable = false;
    if (closes && isSet(style.mixBlendMode, "normal")) {
      for (let at = parent; at; at = at.parent) at.blends = true;
    }
    all.push(painted);
    // The background of what has text in it is painted before a canvas in the flow, the text after.
    if (content && !raised && !isItem && display !== "inline" && hasBox(style)) {
      const flat = { z: undefined, raised: false, closed: false, shows: true, inline: false };
      all.push({ element, parent: painted, ...flat, bare: true });
    }
    const [first, last] = pseudos;
    put(element, "::before", first, painted);
    if (!lookInto(element, painted, inside, bare ? held : /flex|grid/.test(display))) return false;
    // It comes after all that is in there.
    put(element, "::after", last, painted);
    return true;
  };
  const [first, last] = pseudosFor(body);
  put(body, "::before", first);
  if (!lookInto(body, undefined, null, isIn(body))) return undefined;
  put(body, "::after", last);
  return all;
}

/** What says in the problems of the scene which canvas it is. */
export const nameOf = (canvas: Element) => (canvas.id === "" ? "" : `#${canvas.id}`);

/** Whether something is turned, or the other way around: more than put elsewhere and made larger. */
export function isTurned(
  { transform, rotate, scale }: CSSStyleDeclaration,
  element?: Element,
): boolean {
  // Animations in an `<svg>` turn something without a word of that in its style.
  if (element instanceof SVGForeignObjectElement) {
    const { b = 0, c = 0, a = 1, d = 1 } = element.getScreenCTM() ?? {};
    if (Math.abs(b) > 1e-6 || Math.abs(c) > 1e-6 || a < 0 || d < 0) return true;
  }
  if (isSet(rotate) && Number.parseFloat(rotate) !== 0) return true;
  if (isSet(scale) && scale.split(" ").some((part) => Number(part) < 0)) return true;
  if (!isSet(transform)) return false;
  const { a, b, c, d, is2D } = new DOMMatrixReadOnly(transform);
  return !is2D || Math.abs(b) > 1e-6 || Math.abs(c) > 1e-6 || a < 0 || d < 0;
}

/**
 * Whether CSS does something to a canvas or to what is around it that a picture of it has nothing of.
 * If all of that is a blur, its background is still about where it should be.
 */
function lossOf(canvas: Element, body: Element): "blur" | "shape" | undefined {
  let loss: "blur" | undefined;
  for (let at: Element | null = canvas; at; at = at === body ? null : at.parentElement) {
    const style = getComputedStyle(at);
    const { mixBlendMode, maskImage } = style;
    // How the body is blended goes for its canvases as well, see `startCapture`.
    const blended = at !== body && isSet(mixBlendMode, "normal");
    if (isClipped(style) || blended || isSet(maskImage) || isTurned(style, at)) return "shape";
    if (!isFiltered(style)) continue;
    if (!/^blur\([^()]*\)$/.test(style.filter)) return "shape";
    loss = "blur";
  }
  return loss;
}

/** What shows of a canvas. Things around it may cut off some of it. */
type AreaOf = (canvas: Element) => Area;

export const overlap = (one: Area, other: Area) =>
  one.left < other.right &&
  other.left < one.right &&
  one.top < other.bottom &&
  other.top < one.bottom;

/** Less than half a step of a color. Code often stops this close to zero, and not right at it. */
export const NOTHING = 1 / 510;

/** Whether anything of it is to see on this frame, or would be without what fades it. */
export function isSeen(one: PaintedElement, faded = true): boolean {
  const { element, pseudo, display, parent } = one;
  if (pseudo && ((faded && Number(pseudo.opacity) < NOTHING) || pseudo.visibility !== "visible")) {
    return false;
  }
  if (display === "contents") {
    // Without a box it never counts as seen, and a word in it is.
    const { visibility } = getComputedStyle(element);
    return visibility === "visible" && (!parent || isSeen(parent, faded));
  }
  if (!element.checkVisibility({ visibilityProperty: true })) return false;
  if (!faded) return true;
  let opacity = 1;
  let isInBare = false;
  for (let at: PaintedElement | undefined = one; at; at = at.parent) {
    if (at.faint) opacity *= Number(getComputedStyle(at.element).opacity);
    if (at.display === "contents") isInBare = true;
  }
  if (opacity < NOTHING) return false;
  // Without a box it fades nothing that is in it, and the browser would say that it does.
  return isInBare || element.checkVisibility({ opacityProperty: true });
}

/** Sizes that have a gradient go over all of an element. */
const FULL_SIZE = /^(?:auto|cover|100%|100% 100%)$/;

/** Whether nothing shows through the background of an element. Of a picture, nobody knows. */
export function isSolid(style: CSSStyleDeclaration): boolean {
  const { backgroundColor, backgroundImage, backgroundClip, backgroundSize } = style;
  if (backgroundClip.includes("text")) return false;
  const seeThrough = /^transparent|rgba\(|\/|url\(/;
  if (backgroundColor !== "" && !seeThrough.test(backgroundColor)) return true;
  return (
    /^(?:repeating-)?(?:linear|radial|conic)-gradient\(/.test(backgroundImage) &&
    !seeThrough.test(backgroundImage) &&
    FULL_SIZE.test(backgroundSize)
  );
}

/** The same for a `<rect>` in an `<svg>`: that has a fill for it. */
export const isFilled = (element: Element, { fill, fillOpacity, rx, ry }: CSSStyleDeclaration) =>
  element.localName === "rect" &&
  fill.startsWith("rgb(") &&
  Number(fillOpacity) === 1 &&
  !/[1-9]/.test(`${rx} ${ry}`);

/**
 * Whether an element leaves nothing to see of this area below it. What fades it together with
 * everything `upTo` there does not count.
 */
function hides(
  element: Element,
  { left, top, right, bottom }: Area,
  upTo: (at: Element) => boolean,
) {
  const style = getComputedStyle(element);
  if (!isSolid(style) && !isFilled(element, style)) return false;
  if (!element.checkVisibility({ visibilityProperty: true })) return false;
  for (let at: Element | null = element; at && !upTo(at); at = at.parentElement) {
    if (Number(getComputedStyle(at).opacity) < 0.99) return false;
  }
  const over = element.getBoundingClientRect();
  // Half a pixel is what rounding makes of a full screen.
  return (
    over.left <= Math.max(left, 0) + 0.5 &&
    over.top <= Math.max(top, 0) + 0.5 &&
    over.right >= Math.min(right, innerWidth) - 0.5 &&
    over.bottom >= Math.min(bottom, innerHeight) - 0.5
  );
}

/**
 * A page whose only canvas says where it goes needs a look only for what to tell people, and not
 * for the picture. So not every picture pays for one.
 */
const LOOK_EVERY = 30;
let pictures = 0;

export interface CanvasLayers {
  /** Under all of the page but its background, in the order of painting. */
  readonly back: readonly HTMLCanvasElement[];
  readonly front: readonly HTMLCanvasElement[];
  /**
   * Those of them that have their boxes in the page, as something of it goes over them, and what has
   * to move there for that, see `movesFor`.
   */
  readonly covered: ReadonlyMap<Element, PageMoves>;
  /**
   * Those that have only their pixels: their boxes would cover what belongs over them, or it takes
   * too long to tell. A title without what is below it is better than none.
   */
  readonly bare: ReadonlySet<Element>;
}

/** A canvas with a box, and what of the page is over that on this frame. */
interface CanvasBox {
  readonly canvas: PaintedElement;
  readonly over: readonly PaintedElement[];
  /**
   * Only the browser can draw it, as a part of the page: it fades with something that is behind it,
   * or has a style like `clip-path` that a picture of it has nothing of.
   */
  readonly isPart: boolean;
  /** Its background would go over words or a picture, see `wouldHide`. */
  readonly hides: boolean;
}

/** So many elements a picture goes through, over and over, for the boxes that can be in the page. */
const MAX_LOOKED_AT = 24_000;

/** So many pairs of elements it compares at once, and more for each canvas: those take longer. */
const MAX_COMPARED = 20_000;
const COMPARED_EACH = 1_000;

/** And so many times that in all: one canvas that cannot be there is not to cost others theirs. */
const COMPARED_AGAIN = 4;

/**
 * Which canvases have their boxes in the page: those that something of it goes over, and those that
 * only look right as a part of it. A box in the page is below all that is not, so what such a canvas
 * is over has its own box there as well.
 */
function boxesIn(
  boxes: readonly CanvasBox[],
  elements: readonly PaintedElement[],
  meet: (one: PaintedElement, other: PaintedElement) => boolean,
): CanvasLayers["covered"] {
  const groups: CanvasBox[][] = [];
  // From the top down: one that is below something in a group belongs to it.
  for (const box of boxes.toReversed()) {
    const near = groups.filter((group) => group.some(({ canvas }) => meet(canvas, box.canvas)));
    if (near.length === 0 && box.over.length === 0 && !box.isPart) continue;
    for (const group of near) groups.splice(groups.indexOf(group), 1);
    groups.push([...near.flat(), box].toSorted((a, b) => boxes.indexOf(b) - boxes.indexOf(a)));
  }
  if (groups.length === 0) return new Map();
  const once = MAX_COMPARED + COMPARED_EACH * boxes.length;
  const effort = { once, left: COMPARED_AGAIN * once };
  const movesOf = (those: readonly CanvasBox[]) =>
    movesFor(new Map(those.map(({ canvas, over }) => [canvas, over])), elements, meet, effort);
  const inPage: CanvasBox[] = [];
  let moves: ReturnType<typeof movesOf>;
  let lookedAt = 0;
  /** All of these parts at once, or else as many of them as possible. */
  const add = (parts: readonly (readonly CanvasBox[])[]) => {
    const [first] = parts;
    if (!first || lookedAt > MAX_LOOKED_AT) return;
    lookedAt += elements.length;
    const found = movesOf([...inPage, ...parts.flat()]);
    if (found) {
      inPage.push(...parts.flat());
      moves = found;
      return;
    }
    // One that cannot be there is found by halves, and not with a try for each: a page can have a
    // hundred cards. Of one group, those that are further down come first.
    const smaller = parts.length > 1 ? parts : first.toReversed().map((box) => [box]);
    if (smaller.length === 1) return;
    const half = Math.ceil(smaller.length / 2);
    add(smaller.slice(0, half));
    add(smaller.slice(half));
  };
  add(groups);
  const elementsOf = (those: ReadonlySet<PaintedElement> = new Set()) =>
    new Set([...those].filter(({ side }) => !side).map(({ element }) => element));
  const pseudos = [...(moves?.up ?? [])].flatMap(({ element, side }) =>
    side ? [{ element, side }] : [],
  );
  const all = { lifted: elementsOf(moves?.lifted), up: elementsOf(moves?.up), pseudos };
  return new Map(inPage.map(({ canvas }) => [canvas.element, all]));
}

/** Those of these canvases that go over the page, for who only wants to know that. */
export function canvasesInFront(
  body: HTMLElement,
  canvases: readonly HTMLCanvasElement[],
): readonly HTMLCanvasElement[] {
  const others = canvases.filter((canvas) => !saysBack(canvas));
  const elements =
    others.length > 0 ? paintedIn(body, others, document.getAnimations()) : undefined;
  if (!elements) return others;
  const wanted = new Set<Element>(others);
  const found = elements.filter(({ element }) => wanted.has(element));
  return placeCanvases(new Map(found.map((painted) => [painted, { back: false }])), elements)
    .filter(({ back }) => !back)
    .map(({ canvas }) => canvas.element as HTMLCanvasElement);
}

/** Reads from the page which canvases go below it, and says what a picture cannot show. */
export function layersIn(
  body: HTMLElement,
  canvases: readonly HTMLCanvasElement[],
  report: (
    code: "canvas-background" | "canvas-hidden" | "canvas-layer" | "canvas-style",
    canvas: string,
  ) => void,
  areaOf: AreaOf = (canvas) => canvas.getBoundingClientRect(),
  /** What shows of one with all that it has around its pixels. */
  reachOf: AreaOf = areaOf,
  /** Whether there is more to see of one than its pixels. */
  hasBoxOf: (canvas: Element) => boolean = () => true,
  /** All that go on, or have left something, see `AnimationClock.current`. */
  animations: () => readonly Animation[] = () => [],
): CanvasLayers {
  const losses = new Map<Element, "blur" | "shape">();
  for (const canvas of canvases) {
    const loss = lossOf(canvas, body);
    if (!loss) continue;
    losses.set(canvas, loss);
    report("canvas-style", nameOf(canvas));
  }
  const own = canvases.filter(saysBack);
  const others = canvases.filter((canvas) => !saysBack(canvas));
  const matters =
    others.length > 0 ||
    own.length > 1 ||
    own.some((canvas) => hasBoxOf(canvas) && hasCover(canvas) && mayBlend());
  const animated = matters || pictures % LOOK_EVERY === 0 ? animations() : undefined;
  const elements = animated && paintedIn(body, canvases, animated);
  pictures += 1;
  if (!animated || !elements) {
    const shaped = own.filter((canvas) => losses.get(canvas) === "shape");
    return {
      back: own,
      front: others,
      covered: new Map(),
      bare: new Set([...others, ...shaped]),
    };
  }
  const wanted = new Set<Element>(canvases);
  const found = elements.filter(({ element }) => wanted.has(element));
  const areas = new Map<PaintedElement, Area>();
  const areaIn = (painted: PaintedElement) => {
    const { element, pseudo, display } = painted;
    const known = areas.get(painted);
    if (known) return known;
    const inPage = () => {
      if (pseudo) return areaOfPseudo(element, pseudo);
      return display === "contents" ? areaOfWords(element) : element.getBoundingClientRect();
    };
    const area = wanted.has(element) ? reachOf(element) : inPage();
    areas.set(painted, area);
    return area;
  };
  const widest = new Map<PaintedElement, Area>();
  /** With the text that goes out over the edges of something. */
  const allOf = (painted: PaintedElement) => {
    const { element, inline, whole, pseudo, bare } = painted;
    if (!inline || whole || pseudo || bare || wanted.has(element)) return areaIn(painted);
    const area = widest.get(painted) ?? withText(painted, areaIn(painted));
    widest.set(painted, area);
    return area;
  };
  /** Text never goes out to the left, or over the top. */
  const isPast = (its: Area, area: Area) => its.left >= area.right || its.top >= area.bottom;
  /** Whether two of them have a place in common. Asking for text that goes out takes longer. */
  const touch = (one: PaintedElement, other: PaintedElement) => {
    const [its, theirs] = [areaIn(one), areaIn(other)];
    if (overlap(its, theirs)) return true;
    return overlap(
      isPast(its, theirs) ? its : allOf(one),
      isPast(theirs, its) ? theirs : allOf(other),
    );
  };
  const isNear = (one: PaintedElement, area: Area) =>
    overlap(areaIn(one), area) || (!isPast(areaIn(one), area) && overlap(allOf(one), area));
  const seen = new Map<PaintedElement, boolean>();
  const shows = (painted: PaintedElement) => {
    const known = seen.get(painted) ?? isSeen(painted);
    seen.set(painted, known);
    return known;
  };
  const meet = (one: PaintedElement, other: PaintedElement) =>
    one.element !== other.element && touch(one, other) && shows(one) && shows(other);
  /** Whether something it is in fades, and has something else to see behind this. */
  const fadesWith = (canvas: PaintedElement, later: readonly PaintedElement[]) => {
    const fading = new Set<Painted>();
    let outermost: PaintedElement | undefined;
    for (let at = canvas.parent; at; at = at.parent) if (at.faint) outermost = at;
    if (!outermost) return false;
    const covers = new Set(later);
    fading.add(outermost);
    // What something is in comes before it.
    return elements.some((one) => {
      if (one.parent && fading.has(one.parent)) fading.add(one);
      return fading.has(one) && one.shows && !covers.has(one) && meet(one, canvas);
    });
  };
  const placed = placeCanvases(
    new Map(found.map((painted) => [painted, { back: saysBack(painted.element) }])),
    elements,
  ).map((one) => {
    // Its box only has that style in the page, and over that nothing is different for the pixels.
    const wants = one.back && losses.has(one.canvas.element) && !saysBack(one.canvas.element);
    const isFree = wants && ![...one.later, ...found].some((other) => meet(other, one.canvas));
    return isFree ? { ...one, back: false, covers: one.later } : one;
  });
  const telling = elements.filter(({ element, tells }) => tells && element.localName !== "canvas");
  /** Whether words over it take the opposite of its color. They only find what is on the page. */
  const isInverted = (canvas: Element) =>
    hasCover(canvas) &&
    telling.some((one) => one.inverts && isNear(one, areaOf(canvas)) && isSeen(one, false));
  const boxed: PaintedElement[] = [];
  /** Those below the page whose boxes nobody can draw as they should be. */
  const shapeless: Element[] = [];
  for (const { canvas, back, covers, under } of placed) {
    if (back && losses.get(canvas.element) === "shape") shapeless.push(canvas.element);
    if (back && hasBoxOf(canvas.element) && isInverted(canvas.element)) {
      shapeless.push(canvas.element);
      report("canvas-style", nameOf(canvas.element));
    }
    if (under.some(({ element }) => hides(element, areaOf(canvas.element), (at) => at === body))) {
      report("canvas-hidden", nameOf(canvas.element));
    }
    // Not its shadow: only its pixels go over all of the page.
    const area = areaOf(canvas.element);
    if (covers.some((one) => isNear(one, area) && shows(one))) {
      report("canvas-layer", nameOf(canvas.element));
    }
    if (!back && hasBoxOf(canvas.element)) boxed.push(canvas);
  }
  const wouldHide = lookBehind(elements, allOf, animated);
  /** Whether the background of a canvas would go over words or a picture. */
  const hidesAny = (
    { element }: PaintedElement,
    later: readonly PaintedElement[],
    rankOf: (painted: PaintedElement) => number,
  ) => {
    if (!hasCover(element)) return false;
    const area = areaOf(element);
    const over = new Set(later);
    const index = placed.findIndex(({ canvas }) => canvas.element === element);
    // The number of something in a list is not where that is.
    const isAbout = (one: PaintedElement) => one.marked || isNear(one, area);
    return [...telling, ...placed.slice(0, index).map(({ canvas }) => canvas)].some(
      (one) =>
        !over.has(one) && isAbout(one) && wouldHide(one, { canvas: element, area, over, rankOf }),
    );
  };
  /** Which boxes go into the page, and which would have to and cannot. */
  const settle = (isBlock: (canvas: PaintedElement) => boolean) => {
    // The box of a block goes below the backgrounds of blocks after it, and its pixels over them.
    const its = new Map(
      boxed
        .filter(isBlock)
        .map((one): [PaintedElement, PaintedElement] => [one, { ...one, inline: false }]),
    );
    // Sorting all of the page takes a while, and most of the time it is sorted that way already.
    const isSame = its.size === 0;
    const inBoxes = isSame ? elements : elements.map((one) => its.get(one) ?? one);
    let ranks: ReturnType<typeof ranksIn<PaintedElement>> | undefined;
    /** As the browser paints them on this frame, but for what an animation does for a moment. */
    const rankOf = (one: PaintedElement) => {
      const lifted = () => new Set(inBoxes.filter(({ lasts }) => lasts));
      ranks ??= ranksIn(inBoxes, { lifted: lifted(), up: new Set() });
      return ranks(its.get(one) ?? one);
    };
    /** What of this is over a canvas on this frame as well. */
    const stillOver = (canvas: PaintedElement, later: readonly PaintedElement[]) => {
      let at: PaintedElement | undefined = canvas;
      while (at && !at.lasts) at = at.parent;
      return at ? later.filter((one) => rankOf(one) > rankOf(canvas)) : later;
    };
    const those = new Map(boxed.map((one) => [its.get(one) ?? one, { back: false }]));
    const places = isSame ? placed : placeCanvases(those, inBoxes);
    const boxes = places
      .filter(({ canvas }) => those.has(canvas))
      .map(({ canvas, later }) => ({
        canvas,
        over: later.filter((one) => meet(one, canvas)),
        isPart: losses.has(canvas.element) || fadesWith(canvas, later),
        hides: hidesAny(canvas, stillOver(canvas, later), rankOf),
      }));
    const covered = boxesIn(
      boxes.filter((one) => !one.hides),
      inBoxes,
      meet,
    );
    const isBelow = ({ canvas }: CanvasBox, at: number) =>
      boxes.some(
        (one, index) => index > at && covered.has(one.canvas.element) && meet(one.canvas, canvas),
      );
    const covering = boxes.filter((one) => one.hides);
    const left = boxes.filter(
      ({ canvas, hides: hidden }) => !hidden && !covered.has(canvas.element),
    );
    const hiding = left.filter((one) => one.over.length > 0 || isBelow(one, boxes.indexOf(one)));
    const lost = left.filter((one) => one.isPart || hiding.includes(one));
    return { covered, hiding, covering, bare: [...covering, ...lost] };
  };
  const isBlock = (one: PaintedElement) => one.block === true && !one.raised;
  let settled = settle((one) => isBlock(one) && !one.plain);
  if (settled.bare.some(({ canvas }) => canvas.block && canvas.plain)) {
    // A strip over the color is not how the browser has it, but better than no color at all.
    const other = settle(isBlock);
    if (other.bare.length < settled.bare.length) settled = other;
  }
  const { covered, hiding, covering } = settled;
  const bare = new Set([...shapeless, ...settled.bare.map(({ canvas }) => canvas.element)]);
  for (const { canvas } of hiding) report("canvas-layer", nameOf(canvas.element));
  for (const { canvas } of covering) report("canvas-background", nameOf(canvas.element));
  const those = (side: boolean) =>
    placed
      .filter(({ back }) => back === side)
      .map(({ canvas }) => canvas.element as HTMLCanvasElement);
  return { back: those(true), front: those(false), covered, bare };
}
