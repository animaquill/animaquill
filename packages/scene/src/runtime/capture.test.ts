import { afterEach, describe, expect, it, vi } from "vitest";
import type { ScenePicture } from "../protocol.ts";
import { startCapture } from "./capture.ts";
import type { layersIn } from "./layers.ts";
import type { BodyEffects, RootEffects } from "./page-effects.ts";
import type { Cover, partBackground, partGround, Stage } from "./stage.ts";

function setup({
  canCapture = true,
  makesImages = true,
  onBody = {} as Partial<BodyEffects>,
  onRoot = {} as Partial<RootEffects>,
} = {}) {
  const listeners: (() => void)[] = [];
  const screen: (() => void)[] = [];
  const context = {
    reset: vi.fn(),
    drawImage: vi.fn(),
    fillRect: vi.fn(),
    globalAlpha: 1,
    globalCompositeOperation: "source-over",
    filter: "none",
    ...(canCapture && { drawElementImage: vi.fn() }),
  };
  const canvas = {
    width: 3840,
    getContext: () => context,
    addEventListener: (_: string, listener: () => void) => listeners.push(listener),
    requestPaint: vi.fn(),
  };
  const nested: unknown[] = [canvas];
  vi.stubGlobal("document", { getElementsByTagName: () => nested });
  vi.stubGlobal("innerWidth", 1920);
  vi.stubGlobal("getComputedStyle", (element: Record<string, string | undefined>) => ({
    opacity: element["opacity"] ?? "1",
    visibility: element["visibility"] ?? "visible",
  }));
  const sent: ScenePicture[] = [];
  const reported: string[] = [];
  const wake: (() => void)[] = [];
  const image = { width: 1 };
  const made = makesImages ? Promise.resolve(image) : Promise.reject(new Error("no"));
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(() => made),
  );
  vi.stubGlobal("window", {});
  const body = {} as HTMLElement;
  /** What there is to draw, and the browser has to know which of it before it paints. */
  const [ground, behind, page] = [{}, {}, {}] as [HTMLElement, HTMLElement, HTMLElement];
  const resize = vi.fn();
  /** The canvases that go below the page. */
  const below = new Set<unknown>();
  const layers = vi.fn<typeof layersIn>((_, canvases) => ({
    back: canvases.filter((one) => below.has(one)),
    front: canvases.filter((one) => !below.has(one)),
    bare: new Set(),
    covered: new Map(),
  }));
  const lay = vi.fn<typeof partGround>();
  const part = vi.fn<typeof partBackground>((_, how) => how !== undefined);
  const cover = { lift: vi.fn<Cover["lift"]>(), drop: vi.fn<Cover["drop"]>(() => new Set()) };
  const capture = startCapture(
    { canvas, body, ground, behind, page, resize, boxes: [] } as unknown as Stage,
    {
      send: (picture) => sent.push(picture),
      report: (code) => reported.push(code),
      animations: () => [],
      sleep: () => new Promise((resolve) => wake.push(resolve)),
      onScreenFrame: (run) => screen.push(run),
    },
    {
      layers,
      lay,
      part,
      boxed: () => undefined,
      coverOf: () => cover,
      bodyOf: () => ({
        opacity: 1,
        blend: "source-over",
        any: false,
        off: false,
        contained: false,
        ...onBody,
      }),
      rootOf: () => ({
        background: false,
        opacity: 1,
        filter: undefined,
        loses: false,
        ...onRoot,
      }),
    },
  );
  /** A frame of the screen and the paint that comes with it, which only something can ask for. */
  const screenFrame = () => {
    for (const run of screen.splice(0)) run();
  };
  const paint = () => {
    screenFrame();
    for (const listener of listeners) listener();
  };
  /** What was drawn, in that order. */
  const drawn: unknown[] = [];
  context.drawElementImage?.mockImplementation((what: unknown) => drawn.push(what));
  context.drawImage.mockImplementation((what: unknown) => drawn.push(what));
  return {
    capture,
    context,
    canvas,
    resize,
    ground,
    behind,
    page,
    cover,
    drawn,
    below,
    layers,
    lay,
    part,
    nested,
    sent,
    reported,
    screenFrame,
    listeners,
    wake,
    paint,
    image,
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("taking a picture", () => {
  it("is nothing a browser without capture can do", () => {
    expect(setup({ canCapture: false }).capture).toBeUndefined();
  });

  it("waits for the browser to paint, and draws in that moment", async () => {
    const { capture, context, canvas, page, paint, sent, image } = setup();
    const taking = capture?.take(7);
    expect(canvas.requestPaint).toHaveBeenCalledTimes(1);
    expect(context.drawElementImage).not.toHaveBeenCalled();
    paint();
    expect(context.reset).toHaveBeenCalledTimes(1);
    expect(context.drawElementImage).toHaveBeenCalledWith(page, 0, 0);
    await taking;
    expect(sent).toEqual([{ frame: 7, image }]);
  });

  it("gets its new size in the paint, right before it is drawn, and only once", async () => {
    const { capture, context, resize, paint } = setup();
    capture?.resize({ width: 10, height: 10 });
    capture?.resize({ width: 960, height: 540 });
    const taking = capture?.take(7);
    expect(resize).not.toHaveBeenCalled();
    paint();
    await taking;
    expect(resize.mock.calls).toEqual([[{ width: 960, height: 540 }]]);
    expect(resize.mock.invocationCallOrder[0]).toBeLessThan(
      context.drawElementImage?.mock.invocationCallOrder[0] as number,
    );
    const again = capture?.take(7);
    paint();
    await again;
    expect(resize).toHaveBeenCalledTimes(1);
  });

  it("goes on when there is no paint, and says so: a hidden frame gets none", async () => {
    const { capture, wake, sent, reported } = setup();
    const taking = capture?.take(7);
    wake[0]?.();
    await taking;
    expect(sent).toEqual([]);
    expect(reported).toEqual(["capture-timeout"]);
  });

  it("tries again when the screen comes back, for what is still the latest frame", async () => {
    const { capture, wake, screenFrame, paint, sent, image } = setup();
    const taking = capture?.take(7);
    wake[0]?.();
    await taking;
    screenFrame();
    paint();
    await vi.waitFor(() => expect(sent).toEqual([{ frame: 7, image }]));
  });

  it("leaves that when another frame was asked for in the meantime", async () => {
    const { capture, wake, screenFrame, paint, sent } = setup();
    const first = capture?.take(7);
    wake[0]?.();
    await first;
    const second = capture?.take(8);
    screenFrame();
    paint();
    await second;
    expect(sent.map(({ frame }) => frame)).toEqual([8]);
  });

  it("a paint that comes too late does not draw anything any more", async () => {
    const { capture, context, wake, listeners } = setup();
    const taking = capture?.take(7);
    wake[0]?.();
    await taking;
    for (const listener of listeners) listener();
    expect(context.drawElementImage).not.toHaveBeenCalled();
  });

  it("says so when the browser cannot draw it, and goes on", async () => {
    const { capture, context, paint, sent, reported } = setup();
    context.drawElementImage?.mockImplementation(() => {
      throw new Error("no");
    });
    const taking = capture?.take(7);
    paint();
    await taking;
    expect(sent).toEqual([]);
    expect(reported).toEqual(["capture-failed"]);
  });

  it("says so when there is no image to be had, and goes on", async () => {
    const { capture, paint, sent, reported } = setup({ makesImages: false });
    const taking = capture?.take(7);
    paint();
    await taking;
    expect(sent).toEqual([]);
    expect(reported).toEqual(["capture-failed"]);
  });

  it("leaves the background where it is while the body does something to itself", async () => {
    const { capture, context, page, drawn, part, paint } = setup({
      onBody: { opacity: 0.5, any: true },
    });
    const taking = capture?.take(7);
    expect(part).toHaveBeenCalledWith(expect.anything(), "box", false);
    paint();
    await taking;
    // The browser draws the body with its opacity, so nothing has to be faded here.
    expect(drawn).toEqual([page]);
    expect(context.fillRect).not.toHaveBeenCalled();
  });

  it("has the background go on where the body leaves a part of the page free", async () => {
    const { capture, page, drawn, part, paint } = setup({ onBody: { any: true, off: true } });
    const taking = capture?.take(7);
    expect(part).toHaveBeenCalledWith(expect.anything(), "page", false);
    paint();
    await taking;
    expect(drawn).toEqual([page]);
  });

  it.each([
    ["<html> has another one", { background: true }, {}],
    ["it has any containment", {}, { contained: true }],
  ])("leaves the background to the body when %s", async (_, onRoot, more) => {
    const { capture, page, drawn, lay, part, paint } = setup({
      onRoot,
      onBody: { opacity: 0.5, any: true, off: true, ...more },
    });
    const taking = capture?.take(7);
    expect(lay).toHaveBeenCalledWith(expect.anything(), true, false);
    expect(part).toHaveBeenCalledWith(expect.anything(), undefined, false);
    paint();
    await taking;
    expect(drawn).toEqual([page]);
  });

  it("fades and filters all of the picture with <html>", async () => {
    const { capture, context, canvas, paint, reported } = setup({
      onRoot: { opacity: 0.25, filter: (scale) => `blur(${scale}px)`, loses: true },
    });
    const seen: unknown[] = [];
    context.drawImage.mockImplementation((what) =>
      seen.push([what === canvas, context.globalCompositeOperation, context.filter]),
    );
    context.fillRect.mockImplementation(() =>
      seen.push([context.globalCompositeOperation, context.globalAlpha]),
    );
    const taking = capture?.take(7);
    paint();
    await taking;
    expect(seen).toEqual([
      [true, "copy", "blur(2px)"],
      ["destination-out", 0.75],
    ]);
    expect(reported).toEqual(["page-style"]);
  });

  describe("with a canvas in the page", () => {
    const inner = (box: object, more: object = {}) => ({
      width: 100,
      height: 100,
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100, ...box }),
      checkVisibility: () => true,
      ...more,
    });

    it("draws it on top of the page, where it is, in the pixels of the picture", async () => {
      const { capture, context, nested, paint, reported } = setup();
      const element = inner({ left: 10, top: 20, width: 300, height: 200 });
      nested.push(element);
      const taking = capture?.take(7);
      paint();
      await taking;
      expect(context.drawImage).toHaveBeenCalledWith(element, 20, 40, 600, 400);
      const order = (fake: { mock: { invocationCallOrder: readonly number[] } }) =>
        fake.mock.invocationCallOrder[0] as number;
      expect(order(context.drawElementImage as never)).toBeLessThan(order(context.drawImage));
      // There is nothing wrong with a canvas by itself, only with what it covers, see `layersIn`.
      expect(reported).toEqual([]);
    });

    it("draws none that is hidden, and says nothing about it", async () => {
      const { capture, context, nested, paint, layers } = setup();
      const shown = inner({});
      nested.push(
        inner({}, { visibility: "hidden" }),
        shown,
        inner({}, { visibility: "collapse" }),
      );
      const taking = capture?.take(7);
      paint();
      await taking;
      expect(context.drawImage.mock.calls.map(([what]) => what)).toEqual([shown]);
      expect(layers.mock.calls[0]?.[1]).toEqual([shown]);
    });

    it("covers all of them from when it read them until code runs again", async () => {
      const { capture, nested, canvas, paint, cover } = setup();
      const [shown, gone] = [inner({}), inner({}, { visibility: "hidden" })];
      nested.push(shown, gone);
      const taking = capture?.take(7);
      expect(cover.lift).toHaveBeenCalledTimes(1);
      expect(cover.drop).toHaveBeenCalledWith([shown], new Map());
      expect(nested).toContain(canvas);
      expect(capture?.hides(gone as never)).toBe(true);
      expect(capture?.hides(shown as never)).toBe(false);
      // Not while the browser has yet to paint: they would be in the picture twice.
      capture?.release();
      expect(cover.lift).toHaveBeenCalledTimes(1);
      paint();
      await taking;
      capture?.release();
      expect(cover.lift).toHaveBeenCalledTimes(2);
      expect(cover.drop).toHaveBeenCalledTimes(1);
    });

    it("draws one that belongs below the page between that and its background", async () => {
      const { capture, context, canvas, behind, page, below, nested, drawn, part, paint } = setup();
      const [first, second] = [inner({}, { opacity: "0.5" }), inner({})];
      nested.push(first, second);
      below.add(first);
      const alphas: number[] = [];
      context.drawImage.mockImplementation((what: unknown) => {
        drawn.push(what);
        alphas.push(context.globalAlpha);
      });
      const taking = capture?.take(7);
      // The browser has to know about the background before it paints.
      expect(part).toHaveBeenCalledWith(expect.objectContaining({ canvas }), "page", true);
      expect(part.mock.invocationCallOrder[0]).toBeLessThan(
        canvas.requestPaint.mock.invocationCallOrder[0] as number,
      );
      paint();
      await taking;
      expect(drawn).toEqual([behind, first, page, second]);
      expect(alphas).toEqual([0.5, 1]);
    });

    it("draws one between the page and both backgrounds, that of <html> and that of the body", async () => {
      const { capture, ground, behind, page, below, nested, drawn, lay, part, paint } = setup({
        onRoot: { background: true },
      });
      const element = inner({});
      nested.push(element);
      below.add(element);
      const taking = capture?.take(7);
      expect(lay).toHaveBeenCalledWith(expect.anything(), true, true);
      // It is the body's own then, and goes where that goes.
      expect(part).toHaveBeenCalledWith(expect.anything(), "body", true);
      paint();
      await taking;
      expect(drawn).toEqual([ground, behind, element, page]);
    });

    it("has the background leave the page while the two have to fade together", async () => {
      const { capture, behind, page, nested, drawn, part, paint } = setup({
        onBody: { opacity: 0.6, any: true },
      });
      const element = inner({});
      nested.push(element);
      const taking = capture?.take(7);
      expect(part).toHaveBeenCalledWith(expect.anything(), "box", true);
      paint();
      await taking;
      expect(drawn.filter((what) => what === behind || what === page || what === element)).toEqual([
        page,
        element,
        behind,
      ]);
    });

    it("keeps its opacity", async () => {
      const { capture, context, nested, paint } = setup();
      nested.push(inner({}, { opacity: "0.25" }));
      const alphas: number[] = [];
      context.drawImage.mockImplementation(() => alphas.push(context.globalAlpha));
      const taking = capture?.take(7);
      paint();
      await taking;
      expect(alphas).toEqual([0.25]);
    });

    it("fades with what it is in", async () => {
      const { capture, context, nested, paint } = setup();
      nested.push(inner({}, { opacity: "0.5", parentElement: { opacity: "0.5" } }));
      const alphas: number[] = [];
      context.drawImage.mockImplementation(() => alphas.push(context.globalAlpha));
      const taking = capture?.take(7);
      paint();
      await taking;
      expect(alphas).toEqual([0.25]);
    });

    it("leaves out what has no box or no pixels, and says nothing", async () => {
      const { capture, context, nested, paint, reported } = setup();
      const skipped = inner({}, { checkVisibility: () => false });
      nested.push(inner({ width: 0 }), inner({}, { height: 0 }), skipped);
      const taking = capture?.take(7);
      paint();
      await taking;
      expect(context.drawImage).not.toHaveBeenCalled();
      expect(reported).toEqual([]);
    });

    it("does not draw the stage on itself", async () => {
      const { capture, context, canvas, paint } = setup();
      Object.assign(canvas, {
        height: 2160,
        getBoundingClientRect: () => ({ width: 1, height: 1 }),
      });
      const taking = capture?.take(7);
      paint();
      await taking;
      expect(context.drawImage).not.toHaveBeenCalled();
    });
  });

  it("does not use what the project put in place of the real thing", async () => {
    const { capture, paint, image, sent } = setup();
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(() => Promise.resolve("not a picture")),
    );
    const taking = capture?.take(7);
    paint();
    await taking;
    expect(sent).toEqual([{ frame: 7, image }]);
  });
});
