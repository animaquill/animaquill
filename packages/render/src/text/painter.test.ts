import type { PlannedFont, RenderLayer, TextSource } from "@animaquill/core";
import type { Matrix } from "@animaquill/core/view";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Context2D } from "../compose.ts";

/** Every call to a canvas, with the transform and the transparency it was made under. */
interface Call {
  readonly name: string;
  readonly args: readonly unknown[];
  readonly transform: readonly number[];
  readonly alpha: number;
}

let made = 0;

class FakeCanvas {
  readonly calls: Call[] = [];
  readonly context: unknown;
  #transform: readonly number[] = [1, 0, 0, 1, 0, 0];
  #width = 0;
  height: number;

  constructor(width: number, height: number) {
    made += 1;
    this.width = width;
    this.height = height;
    const settings: Record<string | symbol, unknown> = {};
    this.context = new Proxy(settings, {
      get: (target, name) => {
        if (name === "measureText") return (text: string) => this.#measure(text);
        if (name in target) return target[name];
        return (...args: unknown[]) => {
          if (name === "setTransform") this.#transform = args as number[];
          if (name === "strokeText") this.stroked();
          const alpha = Number(target["globalAlpha"] ?? 1);
          this.calls.push({ name: String(name), args, transform: this.#transform, alpha });
        };
      },
      set: (target, name, value) => {
        target[name] = value;
        return true;
      },
    });
  }

  get width() {
    return this.#width;
  }

  /** Another size empties a canvas. */
  set width(width: number) {
    this.#width = width;
    this.calls.push({ name: "reset", args: [], transform: this.#transform, alpha: 1 });
  }

  /** Called for every outline of a character. */
  stroked() {}

  getContext() {
    return this.context;
  }

  /** Every character is as wide as it is high, less wide in the font that comes later. */
  #measure(text: string) {
    const { font } = this.context as { font: string };
    const size = Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1]);
    const width = [...text].length * size * (font.includes("aq-own") ? 0.5 : 1);
    return {
      width,
      actualBoundingBoxLeft: 0,
      actualBoundingBoxRight: width,
      actualBoundingBoxAscent: size * 0.8,
      actualBoundingBoxDescent: size * 0.2,
    };
  }
}

vi.stubGlobal("OffscreenCanvas", FakeCanvas);
vi.stubGlobal(
  "FontFace",
  class {
    load = () => Promise.resolve(this);
  },
);
afterAll(() => vi.unstubAllGlobals());

const { TextFonts } = await import("./fonts.ts");
const { TextPainter } = await import("./painter.ts");

const font = (family: string, file: string): PlannedFont => ({
  family,
  files: [{ file, weight: [100, 900], style: "normal" }],
});
const OWN = font("得意黑", "own");
const DEFAULT = font("Noto Sans SC", "default");
const fileOf = () => Promise.resolve(new Blob(["font"]));

const hex = (value: number) => `#${value.toString(16).padStart(6, "0")}`;
const still = (value: unknown) => ({ kind: "still", value }) as const;
const moving = { kind: "curve", keys: [] } as unknown as RenderLayer["channels"][string];

function layerOf(
  text: string,
  channels: Readonly<Record<string, unknown>> = {},
  source: Partial<TextSource> = {},
): RenderLayer {
  const written = Object.fromEntries(
    Object.entries({ "text.font": "得意黑", "text.size": 100, ...channels }).map(
      ([path, value]) => [path, (value as unknown) === moving ? moving : still(value)],
    ),
  );
  return {
    id: "title",
    start: 0,
    end: 10,
    offset: 0,
    fit: "fixed",
    source: {
      kind: "text",
      text,
      fonts: [OWN, DEFAULT],
      maxWidth: 1600,
      pictureWidth: 1920,
      ...source,
    },
    base: { left: -960, right: 960, top: -540, bottom: 540 },
    channels: written as RenderLayer["channels"],
  };
}

async function setup(fonts: readonly PlannedFont[] = [OWN, DEFAULT]) {
  const faces = new TextFonts({ add: () => {} });
  for (const each of fonts) await faces.load(each, fileOf);
  const painter = new TextPainter(faces);
  const canvas = new FakeCanvas(1920, 1080);
  const draw = (layer: RenderLayer, matrix: Matrix = [1, 0, 0, 1, 10.4, 20.4], seconds = 1) => {
    const laid = painter.layoutOf(layer);
    if (!laid) throw new Error("No layout");
    const { context } = canvas;
    painter.paint(context as Context2D, layer, laid, matrix, seconds, 1, "source-over");
    painter.end();
    return canvas.calls.filter(({ name }) => name === "drawImage").at(-1) as Call;
  };
  return { faces, painter, draw };
}

beforeEach(() => {
  made = 0;
});

describe("texts on the picture", () => {
  it("wait for some font, then are in the default one, and in their own once that comes", async () => {
    const { faces, painter } = await setup([]);
    const layer = layerOf("标题");
    expect(painter.layoutOf(layer)).toBeUndefined();
    await faces.load(DEFAULT, fileOf);
    const byDefault = painter.layoutOf(layer)?.layout.width;
    await faces.load(OWN, fileOf);
    const own = painter.layoutOf(layer)?.layout.width;
    expect(byDefault).toBeGreaterThan(own as number);
  });

  it("are put together once, for as long as they look the same", async () => {
    const { draw } = await setup();
    const layer = layerOf("标题", { "text.stroke.color": "#000000", "text.stroke.width": 4 });
    const first = draw(layer);
    const canvases = made;
    expect(draw(layer, [1, 0, 0, 1, 300, 20]).args[0]).toBe(first.args[0]);
    expect(made).toBe(canvases);
    // Another color is another picture, of the same layout.
    expect(
      draw({
        ...layer,
        channels: { ...layer.channels, "text.color": still("#ff0000") },
      } as RenderLayer).args[0],
    ).not.toBe(first.args[0]);
  });

  it("start on a whole pixel while they stand still, and never while they move", async () => {
    const { draw } = await setup();
    const whole = draw(layerOf("标题")).transform;
    expect(whole.slice(4).every((part) => Number.isInteger(part))).toBe(true);
    const goes = draw(layerOf("标题", { "transform.x": moving })).transform;
    expect(goes[4]).toBeCloseTo(0.4 - Math.floor(0.4) + Math.floor(goes[4] as number), 5);
    expect(Number.isInteger(goes[4])).toBe(false);
    for (const path of ["transform.anchorX", "transform.anchorY"]) {
      const { transform } = draw(layerOf("标题", { [path]: moving }));
      expect(Number.isInteger(transform[4])).toBe(false);
    }
  });

  it.each(["block", "line"])("have no background (%s) without anything to read", async (shape) => {
    const { painter, draw } = await setup();
    const background = { "text.background.color": "#dc2626", "text.background.shape": shape };
    for (const text of ["", "  ", "\n"]) {
      const layer = layerOf(text, background);
      expect(draw(layer)).toBeUndefined();
      // The box stays, for the handles.
      const laid = painter.layoutOf(layer);
      expect(laid?.layout.height).toBeGreaterThan(0);
      expect(laid && painter.extentOf(layer, laid, 1).height).toBe(laid?.layout.height);
    }
    expect(draw(layerOf("标题", background))).toBeDefined();
  });

  it("are only ever made smaller while they grow, in steps", async () => {
    const { draw } = await setup();
    const grows = layerOf("标题", { "transform.scale": moving });
    const sizes = new Set<unknown>();
    for (const scale of [1, 1.05, 1.1, 1.2]) {
      const { args, transform } = draw(grows, [scale, 0, 0, scale, 0, 0]);
      sizes.add(args[0]);
      expect(transform[0]).toBeLessThanOrEqual(1);
    }
    expect(sizes.size).toBeLessThanOrEqual(2);
  });

  it("reach past their box by their outline and their shadow", async () => {
    const { painter } = await setup();
    const layer = layerOf("标题", {
      "text.stroke.color": "#000000",
      "text.stroke.width": 10,
      "text.shadow.color": "#000000",
      "text.shadow.x": 30,
      "text.shadow.y": 0,
      "text.shadow.blur": 5,
    });
    const laid = painter.layoutOf(layer);
    const { width = 0 } = laid?.layout ?? {};
    const extent = laid && painter.extentOf(layer, laid, 1);
    expect(extent?.x).toBeCloseTo(-10);
    // The outline, how far the shadow goes, and twice its blur.
    expect((extent?.x ?? 0) + (extent?.width ?? 0)).toBeCloseTo(width + 10 + 30 + 10);
  });

  it("keep no more than they may, and what is on the picture stays", async () => {
    const { painter, draw } = await setup();
    painter.most = 3_000_000;
    let last: Call | undefined;
    for (let index = 0; index < 12; index += 1) {
      last = draw(layerOf(`第 ${index} 句字幕`));
      expect((last.args[0] as FakeCanvas).width).toBeGreaterThan(0);
    }
    expect(painter.bytes).toBeLessThan(6_000_000);
  });

  it.each<[string, (frame: number) => Readonly<Record<string, unknown>>]>([
    ["color", (frame) => ({ "text.color": hex(frame) })],
    ["color of the outline", (frame) => ({ "text.stroke.color": hex(frame) })],
    ["width of the outline", (frame) => ({ "text.stroke.width": 4 + frame / 50 })],
    ["weight", (frame) => ({ "text.weight": 100 + frame })],
  ])("keep no more than they may while the %s changes in every frame", async (_, at) => {
    const { painter, draw } = await setup();
    const text = "同一段文字每一帧都换一个样子，画完就不再用了";
    const layer = (frame: number) =>
      layerOf(text, { "text.stroke.color": "#000000", "text.stroke.width": 4, ...at(frame) });
    draw(layer(0));
    const once = painter.bytes;
    painter.most = 2 * once;
    for (let frame = 1; frame <= 300; frame += 1) {
      const { args } = draw(layer(frame));
      expect((args[0] as FakeCanvas).width).toBeGreaterThan(0);
      expect(painter.bytes).toBeLessThanOrEqual(painter.most);
    }
  });

  const motion = (type: string, values: object = {}) => ({
    motion: {
      enter: {
        how: { type, values: { by: "char", stagger: 0.15, order: "forward", ...values } },
        start: 0,
        duration: 1,
      },
    },
  });
  const outlined = {
    "text.stroke.color": "#000000",
    "text.stroke.width": 4,
    "text.shadow.color": "#000000",
    "text.background.color": "#ff0000",
  };
  const TYPES = ["typewriter", "text-fade", "text-rise", "text-pop", "text-blur", "text-reveal"];

  it.each(TYPES)("are put together as ever once they are there (%s)", async (type) => {
    const { draw } = await setup();
    const { draw: drawStill } = await setup();
    draw(layerOf("标题 AVA", outlined, motion(type)), undefined, 0.5);
    const came = draw(layerOf("标题 AVA", outlined, motion(type)), undefined, 1);
    const stood = drawStill(layerOf("标题 AVA", outlined), undefined, 1);
    expect(came.transform).toEqual(stood.transform);
    // The canvas may have been one of the moments before: what counts is since it was emptied.
    const told = ({ args }: Call) => {
      const { calls } = args[0] as FakeCanvas;
      return calls
        .slice(calls.findLastIndex(({ name }) => name === "reset") + 1)
        .map(({ name, args: given, transform }) => [name, given.slice(1), transform]);
    };
    expect(told(came)).toEqual(told(stood));
  });

  it("use the same canvases again while their characters come in", async () => {
    const { painter, draw } = await setup();
    const layer = layerOf("一个一个地进来", outlined, motion("text-blur"));
    draw(layer, undefined, 0.3);
    const before = made;
    const { bytes } = painter;
    for (let at = 0.31; at < 0.4; at += 0.01) draw(layer, undefined, at);
    expect(made).toBe(before);
    expect(painter.bytes).toBe(bytes);
  });

  it("are put together once where all of them move as one", async () => {
    const { draw } = await setup();
    const layer = layerOf(
      "标题",
      { "text.stroke.color": "#000000" },
      motion("text-pop", { by: "all" }),
    );
    const [first, second] = [draw(layer, undefined, 0.3), draw(layer, undefined, 0.35)];
    expect(second.args[0]).toBe(first.args[0]);
    expect(second.transform[0]).toBeGreaterThan(first.transform[0] as number);
  });

  it("go to parts of pixels while they move, and never jump at the end", async () => {
    const { draw } = await setup();
    const at = (seconds: number) => {
      const { args, transform } = draw(
        layerOf("一二", {}, motion("text-rise")),
        undefined,
        seconds,
      );
      const last = (args[0] as FakeCanvas).calls.filter(({ name }) => name === "drawImage").at(-1);
      return (last?.args[6] as number) + (transform[5] as number);
    };
    const tops = Array.from({ length: 20 }, (_, index) => at(0.8 + index * 0.01));
    const steps = tops.slice(1).map((top, index) => (tops[index] as number) - top);
    expect(steps.every((step) => step >= 0 && step < 1)).toBe(true);
    expect(new Set(tops.map((top) => top % 1)).size).toBeGreaterThan(10);
  });

  it("reach further while they move, by the same all the while", async () => {
    const { painter } = await setup();
    const layer = layerOf("标题", {}, motion("text-rise"));
    const laid = painter.layoutOf(layer);
    const height = (at: number) => laid && painter.extentOf(layer, laid, at).height;
    expect(height(0.2)).toBe(height(0.7));
    expect(height(0.2)).toBeGreaterThan(height(1) as number);
  });

  it.each(["block", "line"])("have a background (%s) around characters apart", async (shape) => {
    const { draw } = await setup();
    const look = { "text.background.color": "#ff0000", "text.background.shape": shape };
    const widthAt = (seconds: number) => {
      const { args } = draw(
        layerOf("标题", look, motion("text-spread", { stagger: 0 })),
        undefined,
        seconds,
      );
      const { calls } = args[0] as FakeCanvas;
      const all = calls.slice(calls.findLastIndex(({ name }) => name === "reset") + 1);
      // On its way it comes by way of a canvas of its own.
      const own = (all.find(({ name }) => name === "drawImage") as Call).args[0] as FakeCanvas;
      const rect = [...own.calls, ...all].findLast(({ name }) => name === "roundRect");
      return rect?.args[2] as number;
    };
    const [first, later, there] = [widthAt(0.01), widthAt(0.4), widthAt(1)];
    expect(first).toBeGreaterThan(later);
    expect(later).toBeGreaterThan(there);
    // Two characters of 50 each, 1.4 times as far apart.
    expect(first - there).toBeCloseTo(100 * 0.4, -1);
  });

  it("draw their outlines once while only the color of the text changes", async () => {
    const { draw } = await setup();
    const layer = (color: string) =>
      layerOf("标题", { "text.stroke.color": "#000000", "text.color": color });
    draw(layer("#ff0000"));
    const strokes = vi.spyOn(FakeCanvas.prototype, "stroked");
    draw(layer("#00ff00"));
    expect(strokes).not.toHaveBeenCalled();
  });

  describe("with words that have moments", () => {
    const words = [
      { text: "一", time: "1" },
      { text: "二", time: "2" },
      { text: "", time: "3" },
      { text: "三", time: "4" },
    ];
    const drawnWith = async (channels: object, more: Partial<TextSource> = {}) => {
      const { painter, draw } = await setup();
      const layer = layerOf("一二三", { ...channels }, { words, ...more });
      return { painter, layer, at: (seconds: number) => draw(layer, undefined, seconds) };
    };
    /** Which pictures there are at these moments, by the first moment that has each. */
    const pictures = async (channels: object, moments: readonly number[]) => {
      const { at } = await drawnWith(channels);
      const canvases = moments.map((moment) => at(moment).args[0]);
      return canvases.map((canvas) => canvases.indexOf(canvas));
    };
    const MOMENTS = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 5];

    it("make a new picture only when a color changes", async () => {
      expect(await pictures({}, MOMENTS)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0]);
      const said = [0, 1, 1, 3, 3, 5, 5, 7, 7];
      expect(await pictures({ "text.spoken.color": "#ff0000" }, MOMENTS)).toEqual(said);
      expect(await pictures({ "text.speaking.color": "#ff0000" }, MOMENTS)).toEqual(said);
    });

    it("keep nothing of the moments in which a word pops, and are as ever after them", async () => {
      const { painter, at } = await drawnWith({ "text.speaking.pop": 0.1 });
      const rest = at(0.5);
      const { bytes } = painter;
      const popping = [1, 1.1, 1.2, 1.29].map((moment) => at(moment).args[0]);
      expect(popping).not.toContain(rest.args[0]);
      const canvases = made;
      for (let moment = 2; moment < 2.29; moment += 0.01) at(moment);
      expect(made).toBeLessThanOrEqual(canvases + 1);
      const after = at(1.3);
      expect(after.args[0]).toBe(rest.args[0]);
      expect(after.transform).toEqual(rest.transform);
      expect(painter.bytes).toBeGreaterThan(bytes);
      const all = painter.bytes;
      for (let moment = 1; moment < 1.29; moment += 0.01) at(moment);
      expect(painter.bytes).toBe(all);
    });

    it("pop within a text that comes in as one, which is see-through as one all the while", async () => {
      const enter = motion("text-fade", { by: "all" });
      const said = [{ text: "一", time: "0.4" }];
      const { at } = await drawnWith(
        { ...outlined, "text.speaking.pop": 0.2 },
        { ...enter, words: said },
      );
      for (const seconds of [0.3, 0.5, 0.6, 0.8]) {
        const { args, alpha } = at(seconds);
        expect(alpha).toBeCloseTo(seconds, 6);
        const { calls } = args[0] as FakeCanvas;
        const own = calls.slice(calls.findLastIndex(({ name }) => name === "reset") + 1);
        expect(own.length).toBeGreaterThan(0);
        expect(own.every((call) => call.alpha === 1)).toBe(true);
      }
      // Of one that moves apart, each has its own.
      const { at: apart } = await drawnWith(
        { "text.speaking.pop": 0.2 },
        { ...motion("text-fade"), words: said },
      );
      expect(apart(0.5).alpha).toBe(1);
    });

    it("have one all the way up at any moment while people set how far that is", async () => {
      const { at } = await drawnWith({ "text.speaking.pop": 0.2 }, { popped: 1 });
      const widths = [0.5, 1, 1.9, 3.5, 5].map((seconds) => {
        const { calls } = at(seconds).args[0] as FakeCanvas;
        const own = calls.slice(calls.findLastIndex(({ name }) => name === "reset") + 1);
        const last = own.filter(({ name }) => name === "drawImage").at(-1);
        return last?.args[7] as number;
      });
      expect(new Set(widths.map((width) => width.toFixed(6))).size).toBe(1);
      const { at: later } = await drawnWith({ "text.speaking.pop": 0.2 });
      const { calls } = later(1.1).args[0] as FakeCanvas;
      const half = calls.filter(({ name }) => name === "drawImage").at(-1);
      expect(widths[0]).toBeGreaterThan(half?.args[7] as number);
    });

    it("stand still while people type them", async () => {
      const { painter, layer, at } = await drawnWith({ "text.speaking.pop": 0.5 }, { popped: 0 });
      expect(at(1).args[0]).toBe(at(0.5).args[0]);
      const laid = painter.layoutOf(layer);
      expect(laid && painter.extentOf(layer, laid, 1).width).toBe(laid?.layout.width);
    });

    it("draw the one that pops last, and take no more room with every moment", async () => {
      const { painter, layer, at } = await drawnWith({ "text.speaking.pop": 0.1 });
      const { args } = at(1);
      const { calls } = args[0] as FakeCanvas;
      const puts = calls.filter(({ name }) => name === "drawImage");
      const lefts = puts.slice(-3).map((call) => call.args[5] as number);
      expect(lefts[2]).toBeLessThan(lefts[0] as number);
      const laid = painter.layoutOf(layer);
      const extents = [0.5, 1, 1.2, 1.5].map(
        (moment) => laid && painter.extentOf(layer, laid, moment),
      );
      expect(new Set(extents.map((extent) => JSON.stringify(extent))).size).toBe(1);
      expect(extents[0]?.width).toBeGreaterThan(laid?.layout.width as number);
      const plain = { ...layer, source: { ...layer.source, words: undefined } } as RenderLayer;
      const without = painter.layoutOf(plain);
      expect(without && painter.extentOf(plain, without, 1).width).toBe(without?.layout.width);
    });
  });
});
