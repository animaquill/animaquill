import type { ScenePicture } from "../protocol.ts";
import { boxOf, type CanvasBox, type Clip, type Cutting } from "./canvas-box.ts";
import { layersIn, nameOf, type CanvasLayers } from "./layers.ts";
import { bodyEffects, rootEffects, type BodyEffects, type RootEffects } from "./page-effects.ts";
import {
  makeBoxes,
  makeCover,
  partBackground,
  partGround,
  type PixelSize,
  type Stage,
} from "./stage.ts";

/**
 * How long a picture waits for the browser to paint. A frame that is hidden gets no paint at all,
 * and a walk through time cannot wait for that. Nobody is looking then anyway.
 */
const PAINT_LIMIT_MS = 1000;

/** What only browsers with capture have. */
interface CaptureCanvas extends HTMLCanvasElement {
  requestPaint(): void;
}

interface CaptureContext extends CanvasRenderingContext2D {
  drawElementImage(element: Element, x: number, y: number): unknown;
}

export interface CaptureHooks {
  send(picture: ScenePicture): void;
  /** The target is the canvas it is about, by its id if it has one. */
  report(
    code:
      | "canvas-hidden"
      | "canvas-layer"
      | "canvas-style"
      | "capture-failed"
      | "capture-timeout"
      | "page-style",
    target?: string,
  ): void;
  /** Real time, for waiting on the browser. */
  sleep(ms: number): Promise<void>;
  /** Runs something on the next frame of the screen, whenever that comes. */
  onScreenFrame(run: () => void): void;
}

/** A canvas that is more than its pixels. */
interface Boxed extends CanvasBox {
  /** What the browser draws its box from, if there is something to see of that. */
  readonly element: Element | undefined;
}

/** All that a picture is made of, as it was before the browser painted. */
interface Arranged extends CanvasLayers {
  /** Of the canvases that have one, and most have none. */
  readonly boxes: ReadonlyMap<Element, Boxed>;
  /** The background of the page, if that is apart from it. */
  readonly under: Element | undefined;
  /** The background that the body has besides, if that is apart from it. */
  readonly own: Element | undefined;
  readonly onBody: BodyEffects;
  readonly onRoot: RootEffects;
  /** The page and its canvases have to be put together before they go on the background. */
  readonly whole: boolean;
}

export interface Capture {
  /** Goes on when the frame is on its way, or it is clear that there is not going to be a picture. */
  take(frame: number): Promise<void>;
  /** From the next paint on, pictures have this size. Takes none by itself. */
  resize(size: PixelSize): void;
  /** Code of the scene is about to run: it finds its canvases as it left them. */
  release(): void;
  /** Whether the scene had this canvas hidden in the last picture. Its style does not say so. */
  hides(canvas: Element): boolean;
}

/**
 * Makes pictures of the stage. This is where the browser rules for capture are: what is on the
 * screen is settled in the frame of the screen, and drawing it is only possible in the `paint` event
 * of that frame. The picture has the size of the canvas, so that text gets drawn for that size and
 * nothing has to be scaled afterwards.
 *
 * The canvas gets another size in the `paint` event as well, right before it is drawn on. That costs
 * no extra paint, and a picture that was asked for before has either size as a whole.
 *
 * Project code shares this page. It can draw on the canvas, which the next picture wipes out, or
 * replace these functions, which gets it the picture it deserves. Both only ever change what its
 * own scene looks like, and that is up to it anyway.
 */
export function startCapture(
  stage: Stage,
  hooks: CaptureHooks,
  /** What the page itself has to say is separate, because only a browser knows. */
  {
    layers = layersIn,
    lay = partGround,
    part = partBackground,
    bodyOf = bodyEffects,
    rootOf = rootEffects,
    boxed = boxOf,
    coverOf = makeCover,
  } = {},
): Capture | undefined {
  const { canvas, body, page, ground, behind, resize } = stage;
  const context = canvas.getContext("2d") as CaptureContext | null;
  if (!context || !("drawElementImage" in context) || !("requestPaint" in canvas)) return undefined;
  const { requestPaint } = canvas as CaptureCanvas;
  const { drawElementImage, reset } = context;
  const makeImage = createImageBitmap.bind(window);
  let onPaint: (() => void) | undefined;
  /** The frame that was asked for last, which is the only one worth another try. */
  let latest = -1;
  /** What the canvas gets with the next paint. */
  let size: PixelSize | undefined;
  /** Where all that is there is while the canvas gets something by itself. */
  let aside: OffscreenCanvas | undefined;

  canvas.addEventListener("paint", () => {
    const run = onPaint;
    onPaint = undefined;
    run?.();
  });

  const cover = coverOf();
  /** The canvases that the scene hid from the last picture, and all others. */
  let hidden: ReadonlySet<Element> = new Set();
  let seen: readonly HTMLCanvasElement[] = [];

  /** The canvases of the page that have something to draw. */
  const canvasesNow = () => {
    // This list is kept up to date by the browser, so a frame only pays for the canvases there are.
    const all = [...document.getElementsByTagName("canvas")].filter((nested) => nested !== canvas);
    hidden = new Set(all.filter((nested) => getComputedStyle(nested).visibility !== "visible"));
    seen = all.filter((nested) => !hidden.has(nested));
    return seen.filter((nested) => {
      if (nested.width === 0 || nested.height === 0) return false;
      const { width, height } = nested.getBoundingClientRect();
      return width > 0 && height > 0;
    });
  };

  /** How much of something shows through all that it is in, up to the page as a whole. */
  const opacityOf = (element: Element) => {
    let opacity = 1;
    for (let at: Element | null | undefined = element; at && at !== body; at = at.parentElement) {
      opacity *= Number(getComputedStyle(at).opacity);
    }
    return opacity;
  };

  const drawElement = (element: Element | undefined) => {
    if (element) drawElementImage.call(context, element, 0, 0);
  };

  const cut = ({ left, top, right, bottom, radii }: Clip, scale: number) => {
    const [x, y, width, height] = [left, top, right - left, bottom - top].map(
      (at) => at * scale,
    ) as [number, number, number, number];
    context.beginPath();
    if (radii) {
      const corners = radii.map((corner) => ({ x: corner.x * scale, y: corner.y * scale }));
      context.roundRect(x, y, Math.max(0, width), Math.max(0, height), corners);
    } else {
      context.rect(x, y, Math.max(0, width), Math.max(0, height));
    }
    context.clip();
  };

  /** Keeps all that is there somewhere else, and wipes it here. */
  const putAside = () => {
    aside ??= new OffscreenCanvas(1, 1);
    // This also wipes it.
    aside.width = canvas.width;
    aside.height = canvas.height;
    aside.getContext("2d")?.drawImage(canvas, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    return aside;
  };

  /** One that has a border, corners, or something around it that cuts it off. */
  const drawBoxed = (nested: HTMLCanvasElement, box: Boxed, scale: number, under: boolean) => {
    const opacity = opacityOf(nested);
    if (opacity === 0) return;
    const { element, layered, around, content, pixels, sharp } = box;
    // What is see-through as one cannot be drawn part by part on what is there.
    const apart = layered && opacity < 1 ? putAside() : undefined;
    const drawPixels = () => {
      if (pixels.right <= pixels.left || pixels.bottom <= pixels.top) return;
      context.save();
      if (content) cut(content, scale);
      const [width, height] = [pixels.right - pixels.left, pixels.bottom - pixels.top];
      const [x, y] = [pixels.left * scale, pixels.top * scale];
      if (sharp) context.imageSmoothingEnabled = false;
      context.drawImage(nested, x, y, width * scale, height * scale);
      context.restore();
    };
    context.save();
    for (const clip of around) cut(clip, scale);
    context.globalAlpha = apart ? 1 : opacity;
    context.globalCompositeOperation = under && !apart ? "destination-over" : "source-over";
    // Below all that is there, what is on top comes first.
    if (under && !apart) drawPixels();
    drawElement(element);
    if (!under || apart) drawPixels();
    context.restore();
    if (!apart) return;
    fade(opacity);
    context.globalCompositeOperation = under ? "source-over" : "destination-over";
    context.drawImage(apart, 0, 0);
    context.globalCompositeOperation = under ? "destination-over" : "source-over";
  };

  /**
   * Whether a canvas in a page gets captured depends on what kind it is and on the graphics card, so
   * it is left out of that for all of them, see `stageStyle`. They go under the page or on top of it
   * instead, see `layersIn`, where it says they are. With `under`, each goes below all that is there.
   */
  const drawCanvases = (
    canvases: readonly HTMLCanvasElement[],
    boxes: Arranged["boxes"],
    under = false,
  ) => {
    const scale = canvas.width / innerWidth;
    for (const nested of canvases) {
      const box = boxes.get(nested);
      if (box) {
        drawBoxed(nested, box, scale, under);
        continue;
      }
      const { left, top, width, height } = nested.getBoundingClientRect();
      context.globalAlpha = opacityOf(nested);
      context.drawImage(nested, left * scale, top * scale, width * scale, height * scale);
      context.globalAlpha = 1;
    }
  };

  /** What CSS makes of these canvases, and what the browser has to draw for that. */
  const boxesOf = (canvases: readonly HTMLCanvasElement[]): Arranged["boxes"] => {
    const known: Cutting = new Map();
    const found = canvases.flatMap((nested) => {
      const box = boxed(nested, body, known);
      if (box?.loses) hooks.report("canvas-style", nameOf(nested));
      return box ? [{ canvas: nested, box, place: box.place }] : [];
    });
    const shown = found.filter(({ box }) => box.shows);
    const elements = shown.length > 0 || stage.boxes.length > 0 ? makeBoxes(stage, shown) : [];
    return new Map(
      found.map((one) => [one.canvas, { ...one.box, element: elements[shown.indexOf(one)] }]),
    );
  };

  /** Before the browser paints, because the backgrounds may have to leave the page for this. */
  const arrange = (): Arranged => {
    const canvases = canvasesNow();
    const boxes = boxesOf(canvases);
    const areaOf = (nested: Element) => boxes.get(nested)?.area ?? nested.getBoundingClientRect();
    const { back, front } =
      canvases.length === 0
        ? { back: [], front: [] }
        : layers(body, canvases, hooks.report, areaOf);
    const [onBody, onRoot] = [bodyOf(body), rootOf(document.documentElement)];
    if (onRoot.loses) hooks.report("page-style");
    const whole = canvases.length > 0 && (onBody.opacity < 1 || onBody.blend !== "source-over");
    const hasBack = back.length > 0;
    const out = hasBack || whole;
    const isRoots = onRoot.background || onBody.contained;
    lay(stage, isRoots, out);
    if (isRoots) {
      const own = part(stage, hasBack ? "body" : undefined, out) ? behind : undefined;
      return { back, front, boxes, under: out ? ground : undefined, own, onBody, onRoot, whole };
    }
    const box = onBody.any ? "box" : undefined;
    const parted = part(stage, hasBack || onBody.off ? "page" : box, out);
    const under = parted && out ? behind : undefined;
    return { back, front, boxes, under, own: undefined, onBody, onRoot, whole };
  };

  /** Leaves this much of all that is there. */
  const fade = (opacity: number) => {
    if (opacity >= 1) return;
    // `destination-in` would do as well, and takes the browser longer.
    context.globalCompositeOperation = "destination-out";
    context.globalAlpha = 1 - opacity;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.globalAlpha = 1;
    context.globalCompositeOperation = "source-over";
  };

  /**
   * Takes back what `fade` does. Drawing on itself like this adds up, and what gets lost in that is
   * less than what shows once it is faded again.
   */
  const unfade = (opacity: number) => {
    context.globalCompositeOperation = "lighter";
    let missing = 1 / opacity;
    for (; missing >= 2; missing /= 2) context.drawImage(canvas, 0, 0);
    if (missing > 1) {
      context.globalAlpha = missing - 1;
      context.drawImage(canvas, 0, 0);
    }
    context.globalAlpha = 1;
    context.globalCompositeOperation = "source-over";
  };

  /** Draws something below all that is there. */
  const below = (run: () => void) => {
    context.globalCompositeOperation = "destination-over";
    run();
    context.globalCompositeOperation = "source-over";
  };

  /**
   * A body that fades or is blended with what is below it, with canvases under or over it. It does so
   * as one with them, and the picture of the page has it without them. So its opacity comes off that
   * first, and then goes on all of them. How it is blended is not in there: that takes what is below
   * the page.
   */
  const drawWhole = ({ back, front, boxes, under, own, onBody }: Arranged) => {
    if (onBody.opacity > 0) {
      drawElement(page);
      unfade(onBody.opacity);
      below(() => {
        drawCanvases(back.toReversed(), boxes, true);
        drawElement(own);
      });
      drawCanvases(front, boxes);
      fade(onBody.opacity);
    }
    if (onBody.blend === "source-over") {
      below(() => drawElement(under));
      return;
    }
    const all = putAside();
    drawElement(under);
    context.globalCompositeOperation = onBody.blend;
    context.drawImage(all, 0, 0);
    context.globalCompositeOperation = "source-over";
  };

  const draw = (arranged: Arranged) => {
    if (size) resize(size);
    size = undefined;
    reset.call(context);
    const { back, front, boxes, under, own, onRoot, whole } = arranged;
    if (whole) {
      drawWhole(arranged);
    } else {
      drawElement(under);
      drawElement(own);
      drawCanvases(back, boxes);
      drawElement(page);
      drawCanvases(front, boxes);
    }
    // Nothing of what <html> does to itself is in a picture of the page.
    if (onRoot.filter !== undefined) {
      context.globalCompositeOperation = "copy";
      context.filter = onRoot.filter(canvas.width / innerWidth);
      context.drawImage(canvas, 0, 0);
      context.filter = "none";
      context.globalCompositeOperation = "source-over";
    }
    fade(onRoot.opacity);
  };

  /** Whether the canvas holds what the document shows now. */
  const drawn = () =>
    new Promise<boolean>((resolve) => {
      // The browser paints none of the canvases, and they still say what the scene has for them.
      cover.lift();
      const arranged = arrange();
      cover.drop(seen);
      onPaint = () => {
        try {
          draw(arranged);
          resolve(true);
        } catch {
          hooks.report("capture-failed");
          resolve(false);
        }
      };
      requestPaint.call(canvas);
    });

  async function take(frame: number): Promise<void> {
    latest = frame;
    const painted = await Promise.race([drawn(), hooks.sleep(PAINT_LIMIT_MS)]);
    if (painted === undefined) {
      // People moved on behind another tab. When they come back, this is what they should see.
      onPaint = undefined;
      hooks.report("capture-timeout");
      hooks.onScreenFrame(() => {
        if (latest === frame) void take(frame);
      });
    }
    if (!painted) return;
    try {
      hooks.send({ frame, image: await makeImage(canvas) });
    } catch {
      hooks.report("capture-failed");
    }
  }

  return {
    take,
    resize: (wanted) => {
      size = wanted;
    },
    release: () => {
      // One that is still waiting for the browser would have the canvases twice.
      if (!onPaint) cover.lift();
    },
    hides: (nested) => hidden.has(nested),
  };
}
