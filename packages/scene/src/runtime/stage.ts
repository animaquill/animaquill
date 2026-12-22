import { type SceneLoad, type SceneView } from "../protocol.ts";

/**
 * What holds the canvas that the scene gets captured from. The canvas is in a closed shadow root:
 * the page finds its own canvases and nothing else, and its code cannot get at the size of the
 * picture. The body is slotted in, which is enough for the browser to draw it.
 */
const STAGE_TAG = "aq-stage";

/** What the canvas needs, where nothing of the page reaches. */
const SHADOW_STYLE =
  `canvas{position:fixed;left:0;top:0;display:block;width:100vw;height:100vh;background:inherit}` +
  `slot{background:inherit}` +
  // The background of the page, for when something goes between that and the page. It then paints
  // none itself, while its code and its transitions still find the one it has.
  `div{position:absolute;left:0;top:0}` +
  `canvas:not([data-parted])>div{display:none}` +
  `canvas[data-parted]>slot::slotted(body){background-clip:border-area!important}`;

/** What makes up a background, all of it but where it is clipped. */
const BACKGROUND = [
  "background-color",
  "background-image",
  "background-position",
  "background-size",
  "background-repeat",
  "background-origin",
  "background-attachment",
  "background-blend-mode",
] as const;

/**
 * What every page starts with. It comes before anything of the project, so whatever the project
 * says about the same things wins, as it would over a browser's defaults.
 */
export function stageStyle({ width, height, pixelRatio }: SceneView, stage: SceneLoad["stage"]) {
  const variables = `:root{--aq-width:${width}px;--aq-height:${height}px;--aq-pixel-ratio:${pixelRatio}}`;
  if (stage === "plain") return variables;
  // The background goes down from <html>, which is not captured, to <body>, which is.
  return (
    variables +
    `html{overflow:hidden}` +
    `${STAGE_TAG}{background:inherit}` +
    `body{position:relative;width:100%;height:100%;margin:0;overflow:hidden;background:inherit}` +
    // These get drawn by themselves, see `startCapture`, and should not show twice. The stage is
    // out of reach of this.
    `canvas{visibility:hidden!important}`
  );
}

/** Tells the page who it is for, before any of its own code runs. */
export function describeDocument({ language, format }: SceneView): void {
  const root = document.documentElement;
  root.lang = language;
  root.dataset.format = format;
}

/** What a scene gets captured from. */
export interface Stage {
  readonly canvas: HTMLCanvasElement;
  readonly body: HTMLElement;
  /** Has the background of the body while the two are parted, see `partBackground`. */
  readonly backdrop: HTMLElement;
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

/**
 * Takes the background of the page apart from the page, or puts it back. This has to be done before
 * the browser paints a frame, and for every frame: the background may be moving.
 */
export function partBackground({ canvas, body, backdrop }: Stage, parted: boolean): void {
  canvas.toggleAttribute("data-parted", parted);
  if (!parted) return;
  const style = getComputedStyle(body);
  const set = (name: string, value: string) => {
    if (backdrop.style.getPropertyValue(name) !== value) backdrop.style.setProperty(name, value);
  };
  for (const name of BACKGROUND) set(name, style.getPropertyValue(name));
  set("width", `${body.offsetWidth}px`);
  set("height", `${body.offsetHeight}px`);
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
  const shadow = host.attachShadow({ mode: "closed" });
  const style = document.createElement("style");
  style.textContent = SHADOW_STYLE;
  const canvas = document.createElement("canvas");
  canvas.setAttribute("content", "drawable");
  canvas.width = width;
  canvas.height = height;
  const backdrop = document.createElement("div");
  backdrop.setAttribute("drawable", "");
  canvas.append(backdrop, document.createElement("slot"));
  shadow.append(style, canvas);
  document.documentElement.replaceChild(host, body);
  host.append(body);
  body.setAttribute("drawable", "");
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
    backdrop,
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
