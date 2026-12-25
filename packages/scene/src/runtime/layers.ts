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
}

/** Below what is in the flow, in the flow, and over it: `z-index` of 0 is over it already. */
const IN_FLOW = -0.5;

/** Where something gets painted among all others, to compare part by part. */
type Place = readonly number[];

/** The order of painting of CSS 2.1, appendix E, without floats. `order` is that of the page. */
function placeOf(element: Painted, order: ReadonlyMap<Painted, number>): Place {
  const around: Painted[] = [];
  for (let at: Painted | undefined = element; at; at = at.parent) {
    // One that is raised has its place in the nearest stacking context, and passes by all that is
    // raised without being one.
    const passes = around[0]?.raised === true && !at.closed;
    if (at.raised ? !passes : at.whole) around.unshift(at);
  }
  const place = around.flatMap((at) => {
    const its = order.get(at) as number;
    return at.raised ? [at.z ?? 0, its] : [IN_FLOW, 1, its];
  });
  // Its own background comes before all that is in it, also before what is below the flow there.
  if (around.at(-1) === element) return [...place, Number.NEGATIVE_INFINITY];
  return [...place, IN_FLOW, element.inline ? 1 : 0, order.get(element) as number];
}

function compare(a: Place, b: Place): number {
  for (let at = 0; at < Math.min(a.length, b.length); at += 1) {
    const [one, other] = [a[at] as number, b[at] as number];
    if (one !== other) return one - other;
  }
  return a.length - b.length;
}

export interface PlacedCanvas<T extends Painted> {
  readonly canvas: T;
  /** Below all of the page, and else over all of it. */
  readonly back: boolean;
  /** What the page has over it, and the picture below it. */
  readonly covers: readonly T[];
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
  const order = new Map<Painted, number>(elements.map((element, index) => [element, index]));
  const places = new Map(elements.map((element) => [element, placeOf(element, order)]));
  const byPlace = (a: T, b: T) => compare(places.get(a) as Place, places.get(b) as Place);
  const shown = elements.filter((element) => element.shows && !canvases.has(element));
  return [...canvases.keys()].toSorted(byPlace).map((canvas) => {
    const back =
      canvases.get(canvas)?.back === true || shown.every((element) => byPlace(element, canvas) > 0);
    const covers = back ? [] : shown.filter((element) => byPlace(element, canvas) > 0);
    const under = back ? shown.filter((element) => byPlace(element, canvas) < 0) : [];
    return { canvas, back, covers, under };
  });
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

interface PaintedElement extends Painted {
  readonly element: Element;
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

export const isSet = (value: string, unset = "none") => value !== "" && value !== unset;

/** Something with keyframes can be at zero, and then it is there and does nothing. */
export const isFiltered = ({ filter }: CSSStyleDeclaration) =>
  isSet(filter) && filter !== "blur(0px)";

/** As above: an inset of nothing, or one that goes out over the edges, takes nothing away. */
export const isClipped = ({ clipPath }: CSSStyleDeclaration) =>
  isSet(clipPath) && !/^inset\((?:(?:0|-[\d.]+)(?:px|%) ?)+\)$/.test(clipPath);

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

const hasText = (element: Element) =>
  [...element.childNodes].some(
    (node) => node.nodeType === Node.TEXT_NODE && (node.nodeValue ?? "").trim() !== "",
  );

const hasPseudo = (element: Element) =>
  ["::before", "::after"].some((pseudo) => {
    const { content } = getComputedStyle(element, pseudo);
    return content !== "none" && content !== "normal";
  });

/** Whether something makes a stacking context, but for `opacity`: that comes and goes in a fade. */
const isContext = (style: CSSStyleDeclaration) =>
  isSet(style.transform) ||
  isSet(style.translate) ||
  isSet(style.rotate) ||
  isSet(style.scale) ||
  isSet(style.filter) ||
  isSet(style.perspective) ||
  isSet(style.clipPath) ||
  isSet(style.maskImage) ||
  isSet(style.mixBlendMode, "normal") ||
  style.isolation === "isolate";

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
  };
}

/** All of the page, or undefined when that is too much to look at. */
function paintedIn(
  body: HTMLElement,
  canvases: readonly Element[],
): readonly PaintedElement[] | undefined {
  /** Those to look into. Any other is a picture, and nothing goes between its parts. */
  const open = drawingsAround(canvases);
  const known = new Map<Element, PaintedElement>();
  const all: PaintedElement[] = [];
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_ELEMENT, (node) => {
    const element = node as Element;
    const inside = element.parentElement?.closest("svg,canvas,picture,math,object") ?? null;
    if (inside && !open.has(inside) && body.contains(inside)) return NodeFilter.FILTER_REJECT;
    if (inside && isDrawn(element) && element.closest(`text,${UNDRAWN}`) !== null) {
      return element.localName === "text" ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    }
    return element.matches(UNPAINTED) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
  });
  while (walker.nextNode()) {
    if (all.length >= MAX_ELEMENTS) return undefined;
    const element = walker.currentNode as Element;
    const container = element.parentElement as Element;
    const parent = known.get(container);
    const style = getComputedStyle(element);
    const isOpen = open.has(element);
    if (isDrawn(element)) {
      const part: PaintedElement = { element, parent, ...drawnPart(element, style, isOpen) };
      known.set(element, part);
      all.push(part);
      continue;
    }
    const positioned = style.position !== "static";
    const z = style.zIndex === "auto" ? undefined : Number(style.zIndex);
    const ordered =
      z !== undefined && (positioned || /flex|grid/.test(getComputedStyle(container).display));
    const context = isContext(style);
    const isCanvas = element.localName === "canvas";
    const content =
      !isOpen && (element.matches(PICTURES) || hasText(element) || element.shadowRoot !== null);
    const inline = content || isCanvas;
    const raised = positioned || ordered || context;
    const painted: PaintedElement = {
      element,
      parent,
      z: ordered ? z : undefined,
      raised,
      closed: ordered || context || (isOpen && raised) || /fixed|sticky/.test(style.position),
      // The page never has any of a canvas to see, also of one that is hidden and not drawn at all.
      shows: !isCanvas && (content || hasBox(style) || hasPseudo(element)),
      inline,
      whole: isOpen,
    };
    known.set(element, painted);
    all.push(painted);
    // The background of what has text in it is painted before a canvas in the flow, the text after.
    if (content && !painted.raised && hasBox(style)) all.push({ ...painted, inline: false });
  }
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
  if (isSet(scale) && scale.includes("-")) return true;
  if (!isSet(transform)) return false;
  const { a, b, c, d, is2D } = new DOMMatrixReadOnly(transform);
  return !is2D || Math.abs(b) > 1e-6 || Math.abs(c) > 1e-6 || a < 0 || d < 0;
}

/** What CSS does to a canvas or to what is around it, and a picture of it has nothing of. */
function losesStyle(canvas: Element, body: Element): boolean {
  for (let at: Element | null = canvas; at; at = at === body ? null : at.parentElement) {
    const style = getComputedStyle(at);
    const { mixBlendMode, maskImage } = style;
    // How the body is blended goes for its canvases as well, see `startCapture`.
    const blended = at !== body && isSet(mixBlendMode, "normal");
    if (isFiltered(style) || isClipped(style) || blended || isSet(maskImage)) return true;
    if (isTurned(style, at)) return true;
  }
  return false;
}

/** What shows of a canvas. Things around it may cut off some of it. */
type AreaOf = (canvas: Element) => Pick<DOMRect, "left" | "top" | "right" | "bottom">;

function overlap(element: Element, other: ReturnType<AreaOf>): boolean {
  const one = element.getBoundingClientRect();
  return (
    one.left < other.right &&
    other.left < one.right &&
    one.top < other.bottom &&
    other.top < one.bottom
  );
}

/** Sizes that have a gradient go over all of an element. */
const FULL_SIZE = /^(?:auto|cover|100%|100% 100%)$/;

/** Whether nothing shows through the background of an element. Of a picture, nobody knows. */
function isSolid(style: CSSStyleDeclaration): boolean {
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
const isFilled = (element: Element, { fill, fillOpacity, rx, ry }: CSSStyleDeclaration) =>
  element.localName === "rect" &&
  fill.startsWith("rgb(") &&
  Number(fillOpacity) === 1 &&
  !/[1-9]/.test(`${rx} ${ry}`);

/** Whether an element leaves nothing to see of a canvas below it. */
function hides(element: Element, area: ReturnType<AreaOf>, body: Element): boolean {
  const style = getComputedStyle(element);
  if (!isSolid(style) && !isFilled(element, style)) return false;
  if (!element.checkVisibility({ visibilityProperty: true })) return false;
  for (let at: Element | null = element; at && at !== body; at = at.parentElement) {
    if (Number(getComputedStyle(at).opacity) < 0.99) return false;
  }
  const over = element.getBoundingClientRect();
  const { left, top, right, bottom } = area;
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
}

/** Those of these canvases that go over the page, for who only wants to know that. */
export function canvasesInFront(
  body: HTMLElement,
  canvases: readonly HTMLCanvasElement[],
): readonly HTMLCanvasElement[] {
  const others = canvases.filter((canvas) => !saysBack(canvas));
  const elements = others.length > 0 ? paintedIn(body, others) : undefined;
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
  report: (code: "canvas-hidden" | "canvas-layer" | "canvas-style", canvas: string) => void,
  areaOf: AreaOf = (canvas) => canvas.getBoundingClientRect(),
): CanvasLayers {
  for (const canvas of canvases) {
    if (losesStyle(canvas, body)) report("canvas-style", nameOf(canvas));
  }
  const own = canvases.filter(saysBack);
  const others = canvases.filter((canvas) => !saysBack(canvas));
  const matters = others.length > 0 || own.length > 1;
  const elements = matters || pictures % LOOK_EVERY === 0 ? paintedIn(body, canvases) : undefined;
  pictures += 1;
  if (!elements) return { back: own, front: others };
  const wanted = new Set<Element>(canvases);
  const found = elements.filter(({ element }) => wanted.has(element));
  const placed = placeCanvases(
    new Map(found.map((painted) => [painted, { back: saysBack(painted.element) }])),
    elements,
  );
  for (const { canvas, covers, under } of placed) {
    if (under.some(({ element }) => hides(element, areaOf(canvas.element), body))) {
      report("canvas-hidden", nameOf(canvas.element));
    }
    const covered = covers.some(
      ({ element }) =>
        element.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
        overlap(element, areaOf(canvas.element)),
    );
    if (covered) report("canvas-layer", nameOf(canvas.element));
  }
  const those = (side: boolean) =>
    placed
      .filter(({ back }) => back === side)
      .map(({ canvas }) => canvas.element as HTMLCanvasElement);
  return { back: those(true), front: those(false) };
}
