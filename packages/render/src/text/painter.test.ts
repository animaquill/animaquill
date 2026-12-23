import type { PlannedFont, RenderLayer, TextSource } from "@animaquill/core";
import type { Matrix } from "@animaquill/core/view";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Context2D } from "../compose.ts";

/** Every call to a canvas, with the transform it was made under. */
interface Call {
  readonly name: string;
  readonly args: readonly unknown[];
  readonly transform: readonly number[];
}

let made = 0;

class FakeCanvas {
  readonly calls: Call[] = [];
  readonly context: unknown;
  #transform: readonly number[] = [1, 0, 0, 1, 0, 0];

  constructor(
    public width: number,
    public height: number,
  ) {
    made += 1;
    const settings: Record<string | symbol, unknown> = {};
    this.context = new Proxy(settings, {
      get: (target, name) => {
        if (name === "measureText") return (text: string) => this.#measure(text);
        if (name in target) return target[name];
        return (...args: unknown[]) => {
          if (name === "setTransform") this.#transform = args as number[];
          if (name === "strokeText") this.stroked();
          this.calls.push({ name: String(name), args, transform: this.#transform });
        };
      },
      set: (target, name, value) => {
        target[name] = value;
        return true;
      },
    });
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
    source: { kind: "text", text, fonts: [OWN, DEFAULT], maxWidth: 1600, ...source },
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

  it("draw their outlines once while only the color of the text changes", async () => {
    const { draw } = await setup();
    const layer = (color: string) =>
      layerOf("标题", { "text.stroke.color": "#000000", "text.color": color });
    draw(layer("#ff0000"));
    const strokes = vi.spyOn(FakeCanvas.prototype, "stroked");
    draw(layer("#00ff00"));
    expect(strokes).not.toHaveBeenCalled();
  });
});
