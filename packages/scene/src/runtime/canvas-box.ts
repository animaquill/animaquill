import { hasBackground, isDrawn, isSet, isTurned } from "./layers.ts";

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
  /** There is something that a picture has otherwise. */
  readonly loses: boolean;
}

const px = (length: string) => Number.parseFloat(length) || 0;

/** A computed length of pixels and percent, also a sum of them. Undefined for any other. */
export function lengthOf(value: string, whole: number): number | undefined {
  const sum = value.replace(/^calc\((.*)\)$/, "$1").replaceAll(" ", "");
  if (!/^(?:[+-]*[\d.]+(?:e[+-]?\d+)?(?:px|%))+$/.test(sum)) return undefined;
  let length = 0;
  for (const [, signs = "", size, unit] of sum.matchAll(/([+-]*)([\d.]+(?:e[+-]?\d+)?)(px|%)/g)) {
    const sign = signs.replaceAll("+", "") === "-" ? -1 : 1;
    length += sign * (unit === "%" ? (Number(size) / 100) * whole : Number(size));
  }
  return length;
}

/** The parts of a value with spaces between them, but not those within brackets. */
const partsOf = (value: string) =>
  value.match(/(?:[^\s(]|\([^()]*(?:\([^()]*\)[^()]*)*\))+/g) ?? [];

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

/** Another shape of the corners is nothing that a path has. */
const hasOtherCorners = (style: CSSStyleDeclaration) => {
  const shape = style.getPropertyValue("corner-shape");
  return (
    /[1-9]/.test(style.borderRadius) &&
    shape !== "" &&
    !/^(?:(?:round|superellipse\(1\)) ?)+$/.test(shape)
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
  /filter/.test(style.willChange) ||
  (!NO_TRANSFORM.test(style.display) &&
    (isMoved(style) ||
      isSet(style.rotate) ||
      isSet(style.perspective) ||
      style.transformStyle === "preserve-3d" ||
      /transform|translate|rotate|scale|perspective/.test(style.willChange))) ||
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
function cuts(element: Element, style: CSSStyleDeclaration): boolean {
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
 * What of the elements around a canvas may cut something off, from the inside out, by the element
 * that the canvas is in. Many canvases of a page are in the same ones, so a picture asks only once.
 */
export type Cutting = Map<Element, readonly Element[]>;

function cuttingAround(parent: Element | null, body: Element, known: Cutting): readonly Element[] {
  if (!parent) return [];
  const before = known.get(parent);
  if (before) return before;
  const further = parent === body ? [] : cuttingAround(parent.parentElement, body, known);
  const style = getComputedStyle(parent);
  const found =
    cuts(parent, style) && !isAroundPage(parent, style) ? [parent, ...further] : further;
  known.set(parent, found);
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
  if (across === down || /paint|strict|content/.test(style.contain)) return clip;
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

/** Where the pixels of a canvas go in the box for them, before any transform. */
export function fitOf(
  { objectFit, objectPosition }: Pick<CSSStyleDeclaration, "objectFit" | "objectPosition">,
  pixels: { readonly width: number; readonly height: number },
  box: { readonly width: number; readonly height: number },
): Point & { readonly width: number; readonly height: number; readonly known: boolean } {
  if (objectFit === "fill" || objectFit === "") return { x: 0, y: 0, ...box, known: true };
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
  const [width, height] = [pixels.width * scale, pixels.height * scale];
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
  const spills = shadow || isSet(style.outlineStyle);
  const background = hasBackground(style);
  const isFitted = isSet(style.objectFit, "fill");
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
      if (!clip.radii && !spills && contains(clip, rect)) continue;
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
    // Nothing that is turned has a place that a rectangle could say, see `losesStyle`.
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
  const fits = isFitted
    ? {
        left: content.left + fit.x * place.scaleX,
        top: content.top + fit.y * place.scaleY,
        right: content.left + (fit.x + fit.width) * place.scaleX,
        bottom: content.top + (fit.y + fit.height) * place.scaleY,
      }
    : content;
  return {
    place,
    shows: spills || background || !NONE.test(style.borderWidth),
    layered: background || shadow,
    around: clips,
    pixels: fits,
    sharp,
    // A canvas cuts off its pixels by itself, unless its style has something else.
    content:
      style.overflow === "visible" || (!content.radii && contains(content, fits))
        ? undefined
        : content,
    area: clips.reduce(intersect, rect),
    loses: loses || !fit.known || (isRound && hasOtherCorners(style)),
  };
}
