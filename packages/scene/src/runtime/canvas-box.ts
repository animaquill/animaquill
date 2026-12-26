import { hasBackground, isContained, isDrawn, isTurned } from "./layers.ts";
import { isSet } from "./page-style.ts";

/**
 * What CSS makes of a canvas besides its pixels: its background, border, padding and corners, how
 * the pixels go into its box, and what is cut off by the elements around it. A picture has every
 * canvas drawn by itself, see `startCapture`, so all of this has to be done again there.
 *
 * All numbers are those of the page, and not of the picture.
 */

export interface Rect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

interface Point {
  readonly x: number;
  readonly y: number;
}

/** Of the corners of a box, from the top left on around it. */
type Radii = readonly [Point, Point, Point, Point];

export interface Clip extends Rect {
  /** Undefined for one with square corners. */
  readonly radii: Radii | undefined;
}

/** Where a canvas is, and how much larger or smaller than its layout has it. */
export interface Place {
  readonly left: number;
  readonly top: number;
  /** The size it has in the layout, with its border. */
  readonly width: number;
  readonly height: number;
  readonly scaleX: number;
  readonly scaleY: number;
  /** A transform puts it there. A browser puts everything else on whole pixels. */
  readonly moved: boolean;
}

export interface CanvasBox {
  readonly place: Place;
  /** There is something to see of the box itself. */
  readonly shows: boolean;
  /** Its pixels are over something of the box, so the two can only fade as one. */
  readonly layered: boolean;
  /** What the elements around it leave of it, from the inside out. */
  readonly around: readonly Clip[];
  /** Where all of its pixels go. */
  readonly pixels: Rect;
  /** Each of them stays a square with edges, however large it gets. */
  readonly sharp: boolean;
  /** What shows of the pixels. */
  readonly content: Clip | undefined;
  /** What can be seen of it at all. */
  readonly area: Rect;
  /** The same with its shadow and its outline. */
  readonly reach: Rect;
  /** Its outline goes over its pixels. */
  readonly outlined: boolean;
  /** There is something that a picture has otherwise. */
  readonly loses: boolean;
}

const px = (length: string) => Number.parseFloat(length) || 0;

/**
 * A computed length: pixels and percent, and what `calc()`, `min()`, `max()` and `clamp()` make of
 * them. Undefined for any other.
 */
export function lengthOf(value: string, whole: number): number | undefined {
  const PART = /\s*(?:([\d.]+(?:e[-+]?\d+)?)(px|%)?|([a-z]*)\(|([-+*/),]))/y;
  type Part = { size?: number; isLength?: boolean; call?: string; sign?: string };
  const parts: Part[] = [];
  const text = value.trim();
  while (PART.lastIndex < text.length) {
    const found = PART.exec(text);
    if (!found) return undefined;
    const [, digits, unit, call, sign] = found;
    if (digits !== undefined) {
      const size = unit === "%" ? (Number(digits) / 100) * whole : Number(digits);
      parts.push({ size, isLength: unit !== undefined });
    } else parts.push(call === undefined ? { sign: sign as string } : { call });
  }
  let at = 0;
  const takes = (...signs: readonly string[]) => {
    const sign = parts[at]?.sign;
    if (sign === undefined || !signs.includes(sign)) return undefined;
    at += 1;
    return sign;
  };
  /** What is not a number here is not known, and neither is anything made of that. */
  const one = (): number => {
    const sign = takes("-", "+");
    if (sign) return sign === "-" ? -one() : one();
    const part = parts[at];
    at += 1;
    if (part?.size !== undefined) return part.size;
    if (part?.call === undefined) return Number.NaN;
    const args = [sum()];
    while (takes(",")) args.push(sum());
    if (!takes(")")) return Number.NaN;
    const [first, second, third] = args as [number, number, number];
    if (part.call === "min") return Math.min(...args);
    if (part.call === "max") return Math.max(...args);
    if (part.call === "clamp" && args.length === 3) {
      return Math.max(first, Math.min(second, third));
    }
    return /^(?:calc)?$/.test(part.call) && args.length === 1 ? first : Number.NaN;
  };
  const product = (): number => {
    let result = one();
    for (let sign = takes("*", "/"); sign; sign = takes("*", "/")) {
      result = sign === "*" ? result * one() : result / one();
    }
    return result;
  };
  function sum(): number {
    let result = product();
    for (let sign = takes("-", "+"); sign; sign = takes("-", "+")) {
      result += sign === "+" ? product() : -product();
    }
    return result;
  }
  const length = sum();
  const isLength = parts.some((part) => part.isLength);
  return at === parts.length && isLength && Number.isFinite(length) ? length : undefined;
}

/** The parts of a value between these, but not those within brackets. */
function partsOf(value: string, between = " "): readonly string[] {
  const parts = [""];
  let depth = 0;
  for (const char of value) {
    if (char === "(") depth += 1;
    if (char === ")") depth -= 1;
    if (char === between && depth === 0) parts.push("");
    else parts[parts.length - 1] += char;
  }
  return parts.map((part) => part.trim()).filter((part) => part !== "");
}

const CORNERS = [
  "borderTopLeftRadius",
  "borderTopRightRadius",
  "borderBottomRightRadius",
  "borderBottomLeftRadius",
] as const;

/** The corners as far in as this from the edges of a box, or undefined if they are square there. */
function radiiOf(
  style: CSSStyleDeclaration,
  { width, height }: { readonly width: number; readonly height: number },
  [top, right, bottom, left]: readonly [number, number, number, number],
): Radii | undefined {
  const outer = CORNERS.map((name) => {
    const [across = "", down = across] = partsOf(style[name]);
    return { x: lengthOf(across, width) ?? 0, y: lengthOf(down, height) ?? 0 };
  });
  const [a, b, c, d] = outer as unknown as Radii;
  // Corners that are too large for the box all get smaller by the same part.
  const fit = Math.min(
    1,
    width / Math.max(a.x + b.x, d.x + c.x),
    height / Math.max(a.y + d.y, b.y + c.y),
  );
  const inner = (corner: Point, x: number, y: number): Point => {
    const [across, down] = [corner.x * fit - x, corner.y * fit - y];
    return across > 0 && down > 0 ? { x: across, y: down } : { x: 0, y: 0 };
  };
  const radii: Radii = [
    inner(a, left, top),
    inner(b, right, top),
    inner(c, right, bottom),
    inner(d, left, bottom),
  ];
  return radii.some(({ x }) => x > 0) ? radii : undefined;
}

/** Another shape of the corners is nothing that a path has, and of some nobody knows how large. */
const hasOtherCorners = (style: CSSStyleDeclaration) => {
  if (!/[1-9]/.test(style.borderRadius)) return false;
  const shape = style.getPropertyValue("corner-shape");
  return (
    (shape !== "" && !/^(?:(?:round|superellipse\(1\)) ?)+$/.test(shape)) ||
    CORNERS.some((name) => partsOf(style[name]).some((size) => lengthOf(size, 1) === undefined))
  );
};

const bordersOf = (style: CSSStyleDeclaration) =>
  [
    px(style.borderTopWidth),
    px(style.borderRightWidth),
    px(style.borderBottomWidth),
    px(style.borderLeftWidth),
  ] as const;

/** The size of a box before any transform. `offsetWidth` has it too, but only in whole pixels. */
function sizeOf(element: Element, style: CSSStyleDeclaration) {
  if (element instanceof SVGForeignObjectElement) {
    const { width, height } = element.getBBox();
    return { width, height };
  }
  const [top, right, bottom, left] = bordersOf(style);
  // An `<svg>` has neither, nor a scroll bar, and always has a size in its style.
  const { offsetWidth, offsetHeight } = element as HTMLElement;
  const bars =
    /auto|scroll/.test(style.overflow) &&
    (offsetWidth - element.clientWidth > Math.ceil(left + right) ||
      offsetHeight - element.clientHeight > Math.ceil(top + bottom));
  // One without a size in its style, or with a part of it taken by a scroll bar.
  if (bars || !style.width.endsWith("px") || !style.height.endsWith("px")) {
    return { width: offsetWidth, height: offsetHeight };
  }
  const isWhole = style.boxSizing === "border-box";
  const across = px(style.paddingLeft) + px(style.paddingRight) + left + right;
  const down = px(style.paddingTop) + px(style.paddingBottom) + top + bottom;
  return {
    width: px(style.width) + (isWhole ? 0 : across),
    height: px(style.height) + (isWhole ? 0 : down),
  };
}

const isMoved = ({ transform, translate, scale }: CSSStyleDeclaration) =>
  isSet(transform) || isSet(translate) || isSet(scale);

/** As above, or drawn as part of an `<svg>`, which has no whole pixels either. */
const isPlaced = (element: Element, style: CSSStyleDeclaration) =>
  isMoved(style) || isDrawn(element);

function placeOf(element: Element, style: CSSStyleDeclaration, moved: boolean): Place {
  const { left, top, width, height } = element.getBoundingClientRect();
  const size = sizeOf(element, style);
  const ratio = (shown: number, real: number) =>
    real > 0 && Math.abs(shown - real) > 0.02 ? shown / real : 1;
  return {
    left,
    top,
    ...size,
    scaleX: ratio(width, size.width),
    scaleY: ratio(height, size.height),
    moved,
  };
}

/** A box inside another one, from how far its edges are from those. */
function inside(
  place: Place,
  [top, right, bottom, left]: readonly [number, number, number, number],
  radii: Radii | undefined,
): Clip {
  const { scaleX, scaleY } = place;
  const step = place.moved ? 0 : devicePixelRatio;
  const snap = (at: number) => (step > 0 ? Math.round(at * step) / step : at);
  return {
    left: snap(place.left + left * scaleX),
    top: snap(place.top + top * scaleY),
    right: snap(place.left + (place.width - right) * scaleX),
    bottom: snap(place.top + (place.height - bottom) * scaleY),
    radii: radii?.map(({ x, y }) => ({ x: x * scaleX, y: y * scaleY })) as Radii | undefined,
  };
}

/**
 * What has no box of its own, or one that is only there for the cells of a table. Nothing cuts off
 * what is in them, whatever their style says.
 */
const NO_BOX =
  /^(?:inline(?: list-item)?|contents|ruby|ruby-text|table-(?:(?:row|header|footer|column)-group|row|column))$/;

/** Those of them that no transform does anything to. */
const NO_TRANSFORM = /^(?:inline(?: list-item)?|ruby)$/;

/** Something that `position: fixed` goes by as well. */
const holdsFixed = (style: CSSStyleDeclaration) =>
  isSet(style.filter) ||
  isSet(style.backdropFilter) ||
  /filter|contain/.test(style.willChange) ||
  (!NO_TRANSFORM.test(style.display) &&
    (isMoved(style) ||
      isSet(style.rotate) ||
      isSet(style.perspective) ||
      isSet(style.offsetPath) ||
      style.transformStyle === "preserve-3d" ||
      /transform|translate|rotate|scale|perspective|offset/.test(style.willChange))) ||
  (!NO_BOX.test(style.display) &&
    (/paint|layout|strict|content/.test(style.contain) ||
      isSet(style.contentVisibility, "visible")));

/** Whether something with this position goes by an element that it is in. */
const holds = (element: Element, style: CSSStyleDeclaration, position: string) => {
  if (element.localName === "foreignObject") return true;
  if (style.display === "contents") return false;
  if (position === "fixed") return holdsFixed(style);
  return position !== "absolute" || style.position !== "static" || holdsFixed(style);
};

/** What `image-rendering` has for pixels with edges. */
const SHARP = /pixelated|crisp-edges/;

/** `0px`, also more than one of them. */
const NONE = /^(?:0px ?)*$/;

/** One that is not the outermost: it has no box, only a place in the drawing it is in. */
const isInnerSvg = (element: Element): element is SVGSVGElement =>
  element instanceof SVGSVGElement && isDrawn(element);

/** What this one cuts off is not on the page anyway. The body almost always is one. */
function isAroundPage(element: Element, style: CSSStyleDeclaration): boolean {
  if (isInnerSvg(element) || (element.localName === "svg" && !NONE.test(style.padding))) {
    return false;
  }
  const { left, top, right, bottom } = element.getBoundingClientRect();
  return (
    left <= 0 &&
    top <= 0 &&
    right >= innerWidth &&
    bottom >= innerHeight &&
    NONE.test(style.borderWidth) &&
    NONE.test(style.borderRadius) &&
    !/auto|scroll/.test(style.overflow)
  );
}

/** Whether an element cuts off what is in it. */
export function cuts(element: Element, style: CSSStyleDeclaration): boolean {
  const { display, overflow, contain, contentVisibility } = style;
  // An `<svg>` is like a picture, and does so in a line of text as well. Its parts do not.
  if (element instanceof SVGElement) {
    return /^(?:svg|foreignObject)$/.test(element.localName) && isSet(overflow, "visible");
  }
  return (
    (isSet(overflow, "visible") ||
      (isSet(contain) && /paint|strict|content/.test(contain)) ||
      isSet(contentVisibility, "visible")) &&
    !NO_BOX.test(display)
  );
}

/**
 * Whether what the body cuts off is all that is not on the page: `<html>` has the `overflow` of the
 * body then, and the body has none.
 */
function isOnPage(style: CSSStyleDeclaration): boolean {
  const root = getComputedStyle(document.documentElement);
  return root.overflow === "visible" && !isContained(root) && !isContained(style);
}

/**
 * What of the elements around a canvas may cut something off, from the inside out, by the element
 * that the canvas is in. Many canvases of a page are in the same ones, so a picture asks only once.
 */
export type Cutting = Map<Element, readonly Element[]>;

function cuttingAround(parent: Element | null, body: Element, known: Cutting): readonly Element[] {
  const unknown: Element[] = [];
  let at = parent;
  while (at && !known.has(at)) {
    unknown.push(at);
    at = at === body ? null : at.parentElement;
  }
  let found = (at && known.get(at)) ?? [];
  for (const element of unknown.toReversed()) {
    const style = getComputedStyle(element);
    const isOne =
      cuts(element, style) &&
      !isAroundPage(element, style) &&
      !(element === body && isOnPage(style));
    if (isOne) found = [element, ...found];
    known.set(element, found);
  }
  return found;
}

/** What an `<svg>` in another one leaves of what is in it. */
function viewportOf(element: SVGSVGElement): Clip {
  const { a, d, e, f } =
    (element.parentElement as Element as SVGGraphicsElement).getScreenCTM() ?? new DOMMatrix();
  const [x, y, width, height] = [element.x, element.y, element.width, element.height].map(
    ({ baseVal }) => baseVal.value,
  ) as [number, number, number, number];
  return {
    left: e + x * a,
    top: f + y * d,
    right: e + (x + width) * a,
    bottom: f + (y + height) * d,
    radii: undefined,
  };
}

/** What an element leaves of what is in it. */
function clipOf(element: Element, style: CSSStyleDeclaration, moved: boolean): Clip {
  if (isInnerSvg(element)) return viewportOf(element);
  const place = placeOf(element, style, moved);
  const borders = bordersOf(style);
  const [top, right, bottom, left] = borders;
  const [across = "", down = across] = style.overflow.split(" ");
  const edges: [number, number, number, number] = [top, right, bottom, left];
  if (element.localName === "svg") {
    edges[0] += px(style.paddingTop);
    edges[1] += px(style.paddingRight);
    edges[2] += px(style.paddingBottom);
    edges[3] += px(style.paddingLeft);
  } else if (element instanceof HTMLElement && /auto|scroll/.test(style.overflow)) {
    // A scroll bar takes a part of it, on the left side for text that goes from right to left.
    const wide = Math.max(0, element.offsetWidth - element.clientWidth - Math.ceil(left + right));
    const high = Math.max(0, element.offsetHeight - element.clientHeight - Math.ceil(top + bottom));
    edges[style.direction === "rtl" ? 3 : 1] += wide;
    edges[2] += high;
  }
  const clip = inside(place, edges, radiiOf(style, place, edges));
  const isOpen = across === "visible" || down === "visible";
  if (across === down || !isOpen || /paint|strict|content/.test(style.contain)) return clip;
  // `clip` for one direction leaves the other one open, and has no corners then.
  const far = 1e5;
  return across === "visible"
    ? { ...clip, left: -far, right: far, radii: undefined }
    : { ...clip, top: -far, bottom: far, radii: undefined };
}

const contains = (outer: Rect, inner: Rect) =>
  outer.left <= inner.left + 0.01 &&
  outer.top <= inner.top + 0.01 &&
  outer.right >= inner.right - 0.01 &&
  outer.bottom >= inner.bottom - 0.01;

const intersect = (one: Rect, other: Rect): Rect => ({
  left: Math.max(one.left, other.left),
  top: Math.max(one.top, other.top),
  right: Math.min(one.right, other.right),
  bottom: Math.min(one.bottom, other.bottom),
});

const unite = (one: Rect, other: Rect): Rect => ({
  left: Math.min(one.left, other.left),
  top: Math.min(one.top, other.top),
  right: Math.max(one.right, other.right),
  bottom: Math.max(one.bottom, other.bottom),
});

/** How far shadows, outlines and pictures for a border go out over the edges of a box, from the top on around it. */
export function spillOf(
  style: Pick<
    CSSStyleDeclaration,
    | "borderImageOutset"
    | "borderImageSource"
    | "borderWidth"
    | "boxShadow"
    | "outlineOffset"
    | "outlineStyle"
    | "outlineWidth"
  >,
): readonly [number, number, number, number] {
  const spill: [number, number, number, number] = [0, 0, 0, 0];
  const grow = (x: number, y: number, by: number) => {
    const sides = [by - y, by + x, by + y, by - x];
    for (const [at, side] of sides.entries()) spill[at] = Math.max(spill[at] as number, side);
  };
  if (isSet(style.boxShadow)) {
    for (const shadow of partsOf(style.boxShadow, ",")) {
      if (/\binset\b/.test(shadow)) continue;
      const sizes = [...shadow.matchAll(/(-?[\d.]+(?:e[-+]?\d+)?)px/g)].map(([, size]) =>
        Number(size),
      );
      const [x = 0, y = 0, blur = 0, spread = 0] = sizes;
      // Three times as far as what a blur is counted by, which is half of it, nothing is left.
      grow(x, y, blur * 1.5 + spread);
    }
  }
  if (isSet(style.outlineStyle)) {
    // The browser may draw its own kind of it wider than it was told to.
    const extra = style.outlineStyle === "auto" ? 4 : 0;
    grow(0, 0, px(style.outlineWidth) + px(style.outlineOffset) + extra);
  }
  if (isSet(style.borderImageSource)) {
    const [outsets, widths] = [style.borderImageOutset, style.borderWidth].map((value) => {
      const [top = "0", right = top, bottom = top, left = right] = partsOf(value);
      return [top, right, bottom, left];
    }) as [string[], string[]];
    for (const [at, outset] of outsets.entries()) {
      // Without a unit, it is that many times the border.
      const size = px(outset) * (outset.endsWith("px") ? 1 : px(widths[at] as string));
      spill[at] = Math.max(spill[at] as number, size);
    }
  }
  return spill;
}

/** Where the pixels of a canvas go in the box for them, before any transform. */
export function fitOf(
  { objectFit, objectPosition }: Pick<CSSStyleDeclaration, "objectFit" | "objectPosition">,
  pixels: { readonly width: number; readonly height: number },
  box: { readonly width: number; readonly height: number },
): Point & { readonly width: number; readonly height: number; readonly known: boolean } {
  const fills = objectFit === "fill" || objectFit === "";
  const [across, down] = [box.width / pixels.width, box.height / pixels.height];
  const contained = Math.min(across, down);
  const scale =
    objectFit === "cover"
      ? Math.max(across, down)
      : objectFit === "contain"
        ? contained
        : objectFit === "scale-down"
          ? Math.min(1, contained)
          : 1;
  const [width, height] = fills
    ? [box.width, box.height]
    : [pixels.width * scale, pixels.height * scale];
  const [left = "", top = ""] = partsOf(objectPosition);
  const x = lengthOf(left, box.width - width);
  const y = lengthOf(top, box.height - height);
  return {
    x: x ?? (box.width - width) / 2,
    y: y ?? (box.height - height) / 2,
    width,
    height,
    known: x !== undefined && y !== undefined,
  };
}

/**
 * What there is to know of a canvas to draw it as a browser does, or undefined if it is nothing but
 * its pixels, over all of the place it has. That is what almost all of them are, and every picture
 * asks for every canvas, so this finds out with as little as it can.
 */
export function boxOf(
  canvas: HTMLCanvasElement,
  body: Element,
  known: Cutting = new Map(),
): CanvasBox | undefined {
  const style = getComputedStyle(canvas);
  const hasEdges = !NONE.test(style.borderWidth) || !NONE.test(style.padding);
  const isRound = !NONE.test(style.borderRadius);
  const shadow = isSet(style.boxShadow);
  const spills = shadow || isSet(style.outlineStyle) || isSet(style.borderImageSource);
  const background = hasBackground(style);
  // Percent of what is left, and there is nothing left of a box that is filled.
  const isFitted = isSet(style.objectFit, "fill") || style.objectPosition.includes("px");
  /** Its pixels can be outside of its box. A canvas cuts them off, unless it is told not to. */
  const isOpen = isFitted && style.overflow === "visible";
  const sharp = SHARP.test(style.imageRendering);
  const own = hasEdges || isRound || spills || background || isFitted || sharp;
  const cutting = cuttingAround(canvas.parentElement, body, known);
  if (!own && cutting.length === 0) return undefined;

  /** What cuts it off, and not only something that is positioned further out. */
  const clips: Clip[] = [];
  let loses = false;
  const rect: Rect = canvas.getBoundingClientRect();
  if (cutting.length > 0) {
    const chain: Element[] = [];
    for (
      let at: Element | null = canvas.parentElement;
      at;
      at = at === body ? null : at.parentElement
    ) {
      chain.push(at);
    }
    // Whether each of them, or anything it is in, has a transform.
    const moved = chain.map((at) => isPlaced(at, getComputedStyle(at)));
    for (let at = moved.length - 2; at >= 0; at -= 1) moved[at] ||= moved[at + 1] === true;
    let { position } = style;
    for (const [index, at] of chain.entries()) {
      const its = getComputedStyle(at);
      if (!holds(at, its, position)) continue;
      // The parts of an `<svg>` have none.
      position = isDrawn(at) ? "static" : its.position;
      if (!cutting.includes(at)) continue;
      const clip = clipOf(at, its, moved[index] === true);
      // Most are around all of it anyway.
      if (!clip.radii && !spills && !isOpen && contains(clip, rect)) continue;
      clips.push(clip);
      const margin = its.getPropertyValue("overflow-clip-margin");
      const isWider = /clip/.test(its.overflow) && /[1-9]/.test(margin);
      loses ||= isWider || hasOtherCorners(its);
    }
  }
  if (!own && clips.length === 0) return undefined;

  let moved = isMoved(style);
  for (let at: Element | null = canvas; at; at = at === body ? null : at.parentElement) {
    const its = getComputedStyle(at);
    // Nothing that is turned has a place that a rectangle could say, see `lossOf`.
    if (isTurned(its, at)) return undefined;
    moved ||= isPlaced(at, its);
  }
  const place = placeOf(canvas, style, moved);
  const borders = bordersOf(style);
  const edges = [
    borders[0] + px(style.paddingTop),
    borders[1] + px(style.paddingRight),
    borders[2] + px(style.paddingBottom),
    borders[3] + px(style.paddingLeft),
  ] as const;
  const content = inside(place, edges, isRound ? radiiOf(style, place, edges) : undefined);
  const [width, height] = [
    Math.max(0, place.width - edges[1] - edges[3]),
    Math.max(0, place.height - edges[0] - edges[2]),
  ];
  const fit = fitOf(style, canvas, { width, height });
  const fits: Rect = isFitted
    ? {
        left: content.left + fit.x * place.scaleX,
        top: content.top + fit.y * place.scaleY,
        right: content.left + (fit.x + fit.width) * place.scaleX,
        bottom: content.top + (fit.y + fit.height) * place.scaleY,
      }
    : content;
  const spill = spills ? spillOf(style) : [0, 0, 0, 0];
  const [up = 0, right = 0, down = 0, left = 0] = spill;
  const around: Rect = {
    left: rect.left - left * place.scaleX,
    top: rect.top - up * place.scaleY,
    right: rect.right + right * place.scaleX,
    bottom: rect.bottom + down * place.scaleY,
  };
  const outlined = isSet(style.outlineStyle) && px(style.outlineOffset) < 0;
  return {
    place,
    shows: spills || background || !NONE.test(style.borderWidth),
    layered: background || shadow || outlined,
    outlined,
    around: clips,
    pixels: fits,
    sharp,
    // A canvas cuts off its pixels by itself, unless its style has something else.
    content:
      style.overflow === "visible" || (!content.radii && contains(content, fits))
        ? undefined
        : content,
    area: clips.reduce(intersect, isOpen ? unite(rect, fits) : rect),
    reach: clips.reduce(intersect, isOpen ? unite(around, fits) : around),
    loses: loses || !fit.known || (isRound && hasOtherCorners(style)),
  };
}
