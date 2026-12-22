import type { ScenePicture } from "../protocol.ts";
import { layersIn, type CanvasLayers } from "./layers.ts";
import { partBackground, type PixelSize, type Stage } from "./stage.ts";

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
    code: "canvas-hidden" | "canvas-layer" | "canvas-style" | "capture-failed" | "capture-timeout",
    target?: string,
  ): void;
  /** Real time, for waiting on the browser. */
  sleep(ms: number): Promise<void>;
  /** Runs something on the next frame of the screen, whenever that comes. */
  onScreenFrame(run: () => void): void;
}

export interface Capture {
  /** Goes on when the frame is on its way, or it is clear that there is not going to be a picture. */
  take(frame: number): Promise<void>;
  /** From the next paint on, pictures have this size. Takes none by itself. */
  resize(size: PixelSize): void;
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
  { layers = layersIn, part = partBackground } = {},
): Capture | undefined {
  const { canvas, body, backdrop, resize } = stage;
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

  canvas.addEventListener("paint", () => {
    const run = onPaint;
    onPaint = undefined;
    run?.();
  });

  /** The canvases of the page that have something to draw. */
  const canvasesNow = () => {
    // This list is kept up to date by the browser, so a frame only pays for the canvases there are.
    const all = [...document.getElementsByTagName("canvas")];
    return all.filter((nested) => {
      if (nested === canvas || nested.width === 0 || nested.height === 0) return false;
      const { width, height } = nested.getBoundingClientRect();
      return width > 0 && height > 0;
    });
  };

  /** How much of something shows through all that it is in. */
  const opacityOf = (element: Element) => {
    let opacity = 1;
    for (let at: Element | null | undefined = element; at; at = at.parentElement) {
      opacity *= Number(getComputedStyle(at).opacity);
      if (at === body) break;
    }
    return opacity;
  };

  /**
   * Whether a canvas in a page gets captured depends on what kind it is and on the graphics card, so
   * it is left out of that for all of them, see `stageStyle`. They go under the page or on top of it
   * instead, see `layersIn`, where it says they are.
   */
  const drawCanvases = (canvases: readonly HTMLCanvasElement[]) => {
    const scale = canvas.width / innerWidth;
    for (const nested of canvases) {
      const { left, top, width, height } = nested.getBoundingClientRect();
      context.globalAlpha = opacityOf(nested);
      context.drawImage(nested, left * scale, top * scale, width * scale, height * scale);
    }
    context.globalAlpha = 1;
  };

  /** Before the browser paints, because the background may have to leave the page for this. */
  const arrange = (): CanvasLayers => {
    const canvases = canvasesNow();
    const arranged =
      canvases.length === 0 ? { back: [], front: [] } : layers(body, canvases, hooks.report);
    part(stage, arranged.back.length > 0);
    return arranged;
  };

  const draw = ({ back, front }: CanvasLayers) => {
    if (size) resize(size);
    size = undefined;
    reset.call(context);
    if (back.length > 0) {
      context.globalAlpha = opacityOf(body);
      drawElementImage.call(context, backdrop, 0, 0);
      drawCanvases(back);
    }
    drawElementImage.call(context, body, 0, 0);
    drawCanvases(front);
  };

  /** Whether the canvas holds what the document shows now. */
  const drawn = () =>
    new Promise<boolean>((resolve) => {
      const arranged = arrange();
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
  };
}
