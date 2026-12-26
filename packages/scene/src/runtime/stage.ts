import { type SceneLoad, type SceneView } from "../protocol.ts";
import type { Place } from "./canvas-box.ts";
import { hasBackground, isIn, type PageMoves, type Pseudo } from "./layers.ts";

/**
 * What holds the canvas that the scene gets captured from. The canvas is in a closed shadow root: a
 * page finds its own canvases and nothing else, and does nothing to this one by accident. Code that
 * wants to can get there all the same, and nothing depends on that it does not. The body is slotted
 * in, which is enough for the browser to draw it.
 */
const STAGE_TAG = "aq-stage";

/** The one that `enterStage` made. A scene can have elements of its own with that name. */
let made: Element | undefined;

export const isStage = (element: Element): boolean => element === made;

/** What the canvas needs, where no style of the page reaches. */
const SHADOW_STYLE =
  `canvas{position:fixed;left:0;top:0;display:block;width:100vw;height:100vh;background:inherit}` +
  // What there is to draw, see `Stage`. What is not in use is not there.
  `.ground,.behind,.page,.within,.canvas{position:absolute;left:0;top:0;width:100vw;height:100vh}` +
  `canvas:not([data-ground])>.ground,canvas:not([data-parted~=out])>.behind,` +
  `canvas:not([data-parted~=in]) .within,.canvas:not([data-used]){display:none}` +
  // The background of <html> is that of all of the page, and comes down to here.
  `.ground,.page{background:inherit}` +
  `canvas[data-ground]>.page{background:none}` +
  // The background of the page is below all that is in it, also below what has a negative `z-index`.
  // While the body paints it, nothing of that may pass by the body. Once it is apart from that, it
  // has the lowest place there is.
  `canvas[data-on-body]:not([data-parted])>.page>slot::slotted(body){isolation:isolate!important}` +
  `.within{z-index:-2147483648}` +
  // The body then paints no background, while its code and its transitions still find the one it has:
  // what scrolls along with it is never where its border is.
  `canvas[data-parted]>.page>slot::slotted(body){background-clip:border-area!important;` +
  `background-attachment:local!important}` +
  `.box{border:0 solid transparent}` +
  `canvas[data-parted~=page] .box{position:static!important;margin:0!important;` +
  `min-width:100%!important;min-height:100%!important;background-origin:border-box!important;` +
  `background-clip:border-box!important;border-radius:0!important;border-shape:none!important}`;

/** What of a background the body has something else for once it paints none itself. */
const HIDING = ["background-clip", "background-attachment"] as const;

/** What else there is to see in the background of an element: how it is drawn, and on which box. */
const LOOK = [
  "background-color",
  "background-image",
  "background-position",
  "background-size",
  "background-repeat",
  "background-origin",
  "background-blend-mode",
  "image-rendering",
  "visibility",
  "zoom",
  "position",
  "left",
  "top",
  "margin",
  "box-sizing",
  "width",
  "height",
  "padding",
  "border-width",
  "border-radius",
  "corner-shape",
  "border-shape",
] as const;

/** What an element does to all of itself, but for how much of it shows and how it is blended. */
const EFFECTS = [
  "transform",
  "transform-origin",
  "translate",
  "rotate",
  "scale",
  "filter",
  "clip-path",
  "mask",
] as const;

/** What there is to see of the box of a canvas. */
const BOX_LOOK = [
  "background-color",
  "background-image",
  "background-position",
  "background-size",
  "background-repeat",
  "background-origin",
  "background-clip",
  "background-attachment",
  "background-blend-mode",
  "image-rendering",
  "padding",
  "border-width",
  "border-style",
  "border-color",
  "border-radius",
  "corner-shape",
  "border-image-source",
  "border-image-slice",
  "border-image-width",
  "border-image-outset",
  "border-image-repeat",
  "box-shadow",
  "outline-width",
  "outline-style",
  "outline-color",
  "outline-offset",
] as const;

/** What of these is the outline, and what that goes around. */
const OUTLINE = BOX_LOOK.filter((name) => /^(?:outline-|border-radius|corner-shape)/.test(name));

/**
 * How the background of the body looks once it is apart from it, see `partBackground`:
 * - `box`: as the body has it, with its corners and all, but without what the body does to itself.
 *   That often begins in the middle of a scene, and nothing may jump then.
 * - `page`: over all of the page, as a browser has it.
 * - `body`: with all that the body does to itself. It is only the body's own, because the page has
 *   that of <html>.
 */
export type Parting = "box" | "page" | "body";

/**
 * What every page starts with. It comes before anything of the project, so whatever the project
 * says about the same things wins, as it would over a browser's defaults.
 */
export function stageStyle({ width, height, pixelRatio }: SceneView, stage: SceneLoad["stage"]) {
  const variables = `:root{--aq-width:${width}px;--aq-height:${height}px;--aq-pixel-ratio:${pixelRatio}}`;
  if (stage === "plain") return variables;
  return (
    variables +
    `html{overflow:hidden}` +
    // <html> is not captured, so its background goes down to what is.
    `html>${STAGE_TAG}{background:inherit}` +
    `body{position:relative;width:100%;height:100%;margin:0;overflow:hidden}`
  );
}

/** Tells the page who it is for, before any of its own code runs. */
export function describeDocument({ language, format }: SceneView): void {
  const root = document.documentElement;
  root.lang = language;
  root.dataset.format = format;
}

/**
 * What keeps the canvases of a page out of what the browser paints of it. They get drawn by
 * themselves, see `startCapture`, and should not show twice.
 */
export interface Cover {
  /**
   * Puts it over all of these, until it is lifted. Of those that should `stay`, it only covers the
   * pixels, and says for which of them it did. Each comes with what has to move then, see
   * `movesFor`.
   */
  drop(canvases: readonly Element[], stay: ReadonlyMap<Element, PageMoves>): ReadonlySet<Element>;
  /** Takes it away, so that the page has the `visibility` that the scene gave it. */
  lift(): void;
}

/** Code of a scene can have something of its own with these names, and that is no business of this. */
const { Animation: RealAnimation, KeyframeEffect: RealEffect } = globalThis;

/** Those of `makeCover`. */
const covers = new WeakSet<Animation>();

/**
 * Code that runs while a picture is made, for an image that arrived, finds no animation there that is
 * not its own. It would cancel that with all others, or wait for it to end, and it never does.
 */
export function keepCoversUnseen(): void {
  const withoutCovers = (found: Animation[]) => found.filter((one) => !covers.has(one));
  for (const { prototype } of [Document, ShadowRoot]) {
    const { getAnimations } = prototype;
    prototype.getAnimations = function getOwnAnimations(this: Document & ShadowRoot) {
      return withoutCovers(getAnimations.call(this));
    };
  }
  const { getAnimations } = Element.prototype;
  Element.prototype.getAnimations = function getOwnAnimations(options) {
    return withoutCovers(getAnimations.call(this, options));
  };
}

/** Along two edges and back: nothing is in it, and it is still as large as what it is on. */
const NOTHING = "polygon(0px 0px, 100% 0px, 0px 0px, 0px 100%)";

/** Over all that has no `z-index`, see `movesFor`. */
const UP = ["1", "1"];

/** One that is `static` and not in a flex box or a grid needs a position for that, where it is. */
const upwards = (element: Element) => {
  const isFree =
    getComputedStyle(element).position === "static" && !isIn(element.parentElement as Element);
  if (!isFree) return { zIndex: UP };
  return { zIndex: UP, position: ["relative", "relative"], inset: ["auto", "auto"] };
};

/** A background that shows nothing. One as large as a picture takes the browser as long as that. */
const NO_PICTURE = {
  backgroundImage: "linear-gradient(transparent, transparent)",
  backgroundSize: "1px 1px",
  backgroundRepeat: "no-repeat",
};

/**
 * Has the browser draw the box of a canvas, and not its pixels. That also keeps the browser from
 * sizing the box by them, so it is told how many there are and what shape that makes. In a flex box
 * that is not enough, and there the box is `fixed` to the size it has.
 *
 * It leaves a background that is only a color to the layer that has the pixels, and that is not
 * there then. One that has a picture as well is never left out.
 */
const onlyBox = (canvas: Element, style: CSSStyleDeclaration, fixed: boolean) => {
  const { aspectRatio, backgroundImage } = style;
  // Sizes come in steps of 1/64, and the browser says them with three digits. It would cut that off.
  const exact = (size: string) => `${Math.round(Number.parseFloat(size) * 64) / 64}px`;
  const [across, down] = [exact(style.width), exact(style.height)];
  const { width, height } = canvas as HTMLCanvasElement;
  const keyframes = {
    contentVisibility: "hidden",
    containIntrinsicSize: `${width}px ${height}px`,
    ...(aspectRatio === "auto" && { aspectRatio: `${width} / ${height}` }),
    ...(fixed && { width: across, minWidth: across, maxWidth: across }),
    ...(fixed && { height: down, minHeight: down, maxHeight: down }),
    ...(backgroundImage === "none" && NO_PICTURE),
  };
  return Object.fromEntries(
    Object.entries(keyframes).map(([name, value]) => [name, [value, value]]),
  );
};

/** Whether the box of a canvas shows something of itself outside of its border. */
const reachesOut = (canvas: Element) => {
  const { boxShadow, borderImageOutset } = getComputedStyle(canvas);
  return boxShadow !== "none" || /[1-9]/.test(borderImageOutset);
};

/** Where an element is, and what is next to it or has its size from it. */
const placesAround = (element: Element) =>
  [element, element.parentElement, element.previousElementSibling, element.nextElementSibling].map(
    (one) => one?.getBoundingClientRect(),
  );

/**
 * Nothing costs the browser less than a canvas with `visibility: hidden`: it does not even ask for
 * its pixels. But that is also what a scene can say itself. So it is only there from when a picture
 * read what the scene says until the next frame begins, and it is an animation that stands still:
 * unlike a style that comes and goes, that starts no transition, and changes no style but this one.
 *
 * Only `!important` is stronger. Such a canvas gets a `clip-path` with nothing in it. It is as large
 * as the canvas for an `IntersectionObserver`: some scenes only draw while that says they are seen.
 *
 * One that stays only has its pixels covered, see `onlyBox`. If the page looks any different for
 * that, it does not stay.
 */
export function makeCover(): Cover {
  const make = () => new WeakMap<Element, Animation>();
  const known = { all: make(), "::before": make(), "::after": make() };
  const putOn = (
    element: Element,
    effect: KeyframeEffect,
    side: Pseudo["side"] | "all" = "all",
  ) => {
    let animation = known[side].get(element);
    if (!animation) {
      // Without a timeline the clock of the scene has nothing to do with it.
      animation = new RealAnimation(null, null);
      animation.currentTime = 0;
      covers.add(animation);
      known[side].set(element, animation);
    }
    animation.effect = effect;
    return animation;
  };
  const cover = (element: Element, keyframes: PropertyIndexedKeyframes, side?: Pseudo["side"]) => {
    const timing = { duration: 1, fill: "both", pseudoElement: side ?? null } as const;
    return putOn(element, new RealEffect(element, keyframes, timing), side);
  };
  /** Most canvases only ever get this. To make it for each picture takes longer than to read them. */
  const hiding = new WeakMap<Element, KeyframeEffect>();
  const hide = (canvas: Element) => {
    const effect =
      hiding.get(canvas) ??
      new RealEffect(canvas, { visibility: ["hidden", "hidden"] }, { duration: 1, fill: "both" });
    hiding.set(canvas, effect);
    return putOn(canvas, effect);
  };
  const { elementFromPoint } = document;
  let covered: readonly Animation[] = [];
  let targets: readonly { readonly element: Element; readonly side?: Pseudo["side"] }[] = [];
  /** Those that only look the same with a size that is fixed. */
  const sized = new WeakSet<Element>();
  return {
    drop: (canvases, stay) => {
      const looks = new Map(
        [...stay.keys()].map((canvas) => {
          const style = getComputedStyle(canvas);
          const zIndex = stay.get(canvas)?.up.has(canvas) && { zIndex: UP };
          const [free, fixed] = [false, true].map((is) => ({
            ...onlyBox(canvas, style, is),
            ...zIndex,
          })) as [PropertyIndexedKeyframes, PropertyIndexedKeyframes];
          return [canvas, { free, fixed, places: placesAround(canvas) }] as const;
        }),
      );
      // The browser only works out how far a shadow goes while the pixels are not covered. Without
      // this it cuts off what is new of it, wherever the canvas fades together with something.
      if ([...stay.keys()].some(reachesOut)) elementFromPoint.call(document, 0, 0);
      targets = canvases.map((element) => ({ element }));
      covered = canvases.map((canvas) => {
        const look = looks.get(canvas);
        if (!look) return hide(canvas);
        return cover(canvas, sized.has(canvas) ? look.fixed : look.free);
      });
      const isThere = (canvas: Element) => {
        const before = looks.get(canvas)?.places;
        const { contentVisibility, backgroundImage } = getComputedStyle(canvas);
        if (contentVisibility !== "hidden" || backgroundImage === "none") return false;
        return placesAround(canvas).every((now, index) =>
          (["left", "top", "width", "height"] as const).every(
            (side) => Math.abs((before?.[index]?.[side] ?? 0) - (now?.[side] ?? 0)) < 0.01,
          ),
        );
      };
      for (const [canvas, look] of looks) {
        if (isThere(canvas)) continue;
        // What it was on the last picture may be wrong for this one.
        const isFixed = !sized.delete(canvas);
        if (isFixed) sized.add(canvas);
        cover(canvas, isFixed ? look.fixed : look.free);
      }
      const stayed = new Set([...stay.keys()].filter(isThere));
      for (const canvas of canvases) {
        if (stayed.has(canvas)) continue;
        if (stay.has(canvas)) {
          sized.delete(canvas);
          hide(canvas);
        }
        if (getComputedStyle(canvas).visibility !== "visible") continue;
        cover(canvas, { clipPath: [NOTHING, NOTHING] });
      }
      // They all come with the same.
      const moves = [...stayed].map((canvas) => stay.get(canvas))[0];
      if (!moves) return stayed;
      const { lifted, up, pseudos } = moves;
      const moved = [...new Set([...lifted, ...up])].filter((element) => !stay.has(element));
      const isolation = ["isolate", "isolate"];
      covered = [
        ...covered,
        ...moved.map((one) => cover(one, { isolation, ...(up.has(one) && upwards(one)) })),
        ...pseudos.map(({ element, side }) => cover(element, { zIndex: UP }, side)),
      ];
      targets = [...targets, ...moved.map((element) => ({ element })), ...pseudos];
      return stayed;
    },
    lift: () => {
      for (const animation of covered) animation.effect = null;
      // Else the browser compares what the scene does next with the cover, and starts no transition
      // to something that is as hidden as that.
      for (const { element, side } of targets) void getComputedStyle(element, side).visibility;
      covered = [];
      targets = [];
    },
  };
}

/** What a scene gets captured from. */
export interface Stage {
  readonly canvas: HTMLCanvasElement;
  readonly body: HTMLElement;
  /**
   * All of the page. The body is in it and is not drawn by itself, because the browser does not draw
   * a thing again when all that changes is where that is or how much of it shows. It does for what
   * is in it.
   */
  readonly page: HTMLElement;
  /** The background of <html> while that is apart from the page. */
  readonly ground: HTMLElement;
  /** The background of the body while that is apart from the page, see `partBackground`. */
  readonly behind: HTMLElement;
  /** The same while that is only apart from the body. It is in the page, below everything. */
  readonly within: HTMLElement;
  /** Those of the canvases of the page, as many as there ever were at once, see `makeBoxes`. */
  readonly boxes: HTMLElement[];
  /**
   * Gives the canvas other pixels, which wipes it. The box of the canvas on the page stays, and so
   * does everything in it: the browser lays out nothing of the page again.
   */
  readonly resize: (size: PixelSize) => void;
}

export interface PixelSize {
  readonly width: number;
  readonly height: number;
}

function wear(element: HTMLElement, name: string, value: string): void {
  if (element.style.getPropertyValue(name) !== value) element.style.setProperty(name, value);
}

/**
 * Takes the background of <html> out of the page, or puts it back. If the one of the page `isRoots`,
 * the body has its background only for itself, and what has a negative `z-index` goes below that.
 * Else that of the body is the one of the page.
 */
export function partGround({ canvas, body }: Stage, isRoots: boolean, apart: boolean): void {
  canvas.toggleAttribute("data-ground", isRoots && apart);
  canvas.toggleAttribute("data-on-body", !isRoots && hasBackground(getComputedStyle(body)));
}

/**
 * Takes the background of the body apart from it, or puts it back, and says whether the two are
 * apart. It stays in the page, below the body, or is `out` of that, for something to go between the
 * two. This has to be done before the browser paints a frame, and for every frame: the background
 * may be moving. One in the shape of the text is part of the text, and stays with that.
 */
export function partBackground(
  { canvas, body, behind, within }: Stage,
  how: Parting | undefined,
  out: boolean,
): boolean {
  const boxes = [within, behind].map((layer) => layer.firstElementChild as HTMLElement);
  const box = boxes[Number(out)] as HTMLElement;
  const style = getComputedStyle(body);
  if (how && !canvas.hasAttribute("data-parted")) {
    for (const each of boxes) {
      for (const name of HIDING) wear(each, name, style.getPropertyValue(name));
    }
  }
  if (!how || !hasBackground(style) || box.style.backgroundClip.includes("text")) {
    canvas.removeAttribute("data-parted");
    return false;
  }
  const parted = `${how} ${out ? "out" : "in"}`;
  if (canvas.dataset["parted"] !== parted) canvas.dataset["parted"] = parted;
  for (const name of LOOK) wear(box, name, style.getPropertyValue(name));
  for (const name of EFFECTS) wear(box, name, how === "body" ? style.getPropertyValue(name) : "");
  return true;
}

/** What to draw for a canvas: its box, or only the outline of that, or only the rest. */
export interface WantedBox {
  readonly canvas: Element;
  readonly place: Place;
  readonly part: "all" | "outline" | "rest";
}

/**
 * Makes the boxes of these canvases without their pixels, each to be drawn by itself, and in the
 * same order. The browser draws them, so they have all that a box can have. This has to be done
 * before it paints a frame, and for every frame.
 */
export function makeBoxes(
  { canvas, boxes }: Stage,
  wanted: readonly WantedBox[],
): readonly Element[] {
  while (boxes.length < wanted.length) {
    const layer = document.createElement("div");
    layer.className = "canvas";
    layer.setAttribute("drawable", "");
    const box = document.createElement("div");
    // The place is on this one, because the browser does not draw a layer again for its own.
    box.style.cssText = "position:absolute;box-sizing:border-box;transform-origin:0 0";
    layer.append(box);
    canvas.append(layer);
    boxes.push(layer);
  }
  for (const [index, layer] of boxes.entries()) {
    const one = wanted[index];
    if (layer.hasAttribute("data-used") !== (one !== undefined)) layer.toggleAttribute("data-used");
    if (!one) continue;
    const box = layer.firstElementChild as HTMLElement;
    const { left, top, width, height, scaleX, scaleY, moved } = one.place;
    const style = getComputedStyle(one.canvas);
    const { part } = one;
    for (const name of BOX_LOOK) {
      const isWorn = part === "all" || (part === "outline") === OUTLINE.includes(name);
      const isShared = name === "border-radius" || name === "corner-shape";
      wear(box, name, isWorn || isShared ? style.getPropertyValue(name) : "");
    }
    wear(box, "width", `${width}px`);
    wear(box, "height", `${height}px`);
    // The browser puts a box on whole pixels, but not what a transform does to it.
    wear(box, "left", moved ? "0px" : `${left}px`);
    wear(box, "top", moved ? "0px" : `${top}px`);
    const scale = `scale(${scaleX}, ${scaleY})`;
    const isScaled = scaleX !== 1 || scaleY !== 1;
    wear(
      box,
      "transform",
      moved ? `translate(${left}px, ${top}px) ${scale}` : isScaled ? scale : "none",
    );
  }
  return boxes.slice(0, wanted.length);
}

/**
 * Puts the body into the canvas. Only what is in the canvas can be captured. This runs as the first
 * thing in the body, and the parser goes on adding to the element it opened, wherever that went. So
 * the page's own scripts and its markup land in the canvas from the start, in order, and scripts in
 * the body find everything in its final place.
 */
export function enterStage({ width, height }: PixelSize): Stage {
  const body = document.body;
  const host = document.createElement(STAGE_TAG);
  made = host;
  const shadow = host.attachShadow({ mode: "closed" });
  const style = document.createElement("style");
  style.textContent = SHADOW_STYLE;
  const canvas = document.createElement("canvas");
  canvas.setAttribute("content", "drawable");
  canvas.width = width;
  canvas.height = height;
  const make = (name: string, ...inside: readonly Element[]) => {
    const element = document.createElement("div");
    element.className = name;
    element.append(...inside);
    return element;
  };
  const within = make("within", make("box"));
  const layers = [
    make("ground"),
    make("behind", make("box")),
    make("page", within, document.createElement("slot")),
  ] as const;
  // Only these: one that is in another one does not get drawn.
  for (const layer of layers) layer.setAttribute("drawable", "");
  const [ground, behind, page] = layers;
  canvas.append(...layers);
  shadow.append(style, canvas);
  document.documentElement.replaceChild(host, body);
  host.append(body);
  // Project code runs later, and it can replace what these go through.
  const set = (name: "width" | "height") =>
    Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, name)?.set?.bind(canvas);
  const setWidth = set("width");
  const setHeight = set("height");
  // The browser only takes a child of <html> for the body.
  Object.defineProperty(Document.prototype, "body", { configurable: true, get: () => body });
  return {
    canvas,
    body,
    page,
    ground,
    behind,
    within,
    boxes: [],
    resize: (size) => {
      setWidth?.(size.width);
      setHeight?.(size.height);
    },
  };
}

/**
 * WebGL wipes what it drew once that reached the screen, and a picture gets taken after that. Project
 * code runs later, so that it gets this for the asking.
 */
export function keepDrawings(): void {
  const { getContext } = HTMLCanvasElement.prototype;
  HTMLCanvasElement.prototype.getContext = function kept(
    this: HTMLCanvasElement,
    type: string,
    options?: Readonly<Record<string, unknown>>,
  ) {
    const isWebGl = /^(experimental-)?webgl2?$/.test(type);
    return getContext.call(
      this,
      type,
      isWebGl ? { ...options, preserveDrawingBuffer: true } : options,
    );
  } as typeof getContext;
}

/**
 * What a frame does to the history goes into the history of the whole tab, and the Back button of
 * the editor would have to work its way through it. This only keeps code from doing that by the
 * way: it can still get at the real thing from a frame of its own, and through `location.hash`.
 */
export function keepHistory(): void {
  const { replaceState } = History.prototype;
  const stay = function stay(this: History, state: unknown) {
    replaceState.call(this, state, "");
  };
  History.prototype.pushState = stay;
  History.prototype.replaceState = stay;
  History.prototype.back = () => {};
  History.prototype.forward = () => {};
  History.prototype.go = () => {};
}

/**
 * Nobody is at the keyboard of a scene, and if a scene has the focus the editor does not. Code that
 * means no harm stops here. What does mean harm finds a way around this, and the compositor has to
 * deal with that, see `SceneHost.focusTaken`.
 */
export function keepFocusAway(warn: () => void): void {
  const nowhere = () => warn();
  HTMLElement.prototype.focus = nowhere;
  SVGElement.prototype.focus = nowhere;
  MathMLElement.prototype.focus = nowhere;
  window.focus = nowhere;
}

/** Top layer elements are drawn above the document and never reach the canvas. */
export function warnAboutTopLayer(warn: (api: string) => void): void {
  const wrap = <T extends object>(prototype: T, name: keyof T & string) => {
    const real = prototype[name] as (...args: unknown[]) => unknown;
    prototype[name] = function warned(this: unknown, ...args: unknown[]) {
      warn(name);
      return real.apply(this, args);
    } as never;
  };
  wrap(HTMLDialogElement.prototype, "showModal");
  wrap(HTMLElement.prototype, "showPopover");
  wrap(HTMLElement.prototype, "togglePopover");
  wrap(Element.prototype, "requestFullscreen");
}
