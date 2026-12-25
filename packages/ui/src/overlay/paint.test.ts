import { describe, expect, it } from "vitest";
import type { OverlaySnapshot } from "./editor.ts";
import type { Mark } from "./extension.ts";
import { paintOverlay } from "./paint.ts";
import { SQUARE } from "./round-frame.ts";
import { EMPTY, type SceneElement } from "./scene-of.ts";

interface Call {
  readonly name: string;
  readonly args: readonly number[];
  readonly text?: string;
}

/** A canvas that only says what was drawn on it. */
function canvas(width: number, height: number) {
  const calls: Call[] = [];
  const record =
    (name: string) =>
    (...args: number[]) =>
      calls.push({ name, args });
  const context = {
    canvas: { width, height },
    ...Object.fromEntries(
      [
        "beginPath",
        "moveTo",
        "lineTo",
        "arc",
        "closePath",
        "rect",
        "stroke",
        "fill",
        "setLineDash",
        "setTransform",
        "clearRect",
        "save",
        "restore",
        "translate",
        "rotate",
        "roundRect",
      ].map((name) => [name, record(name)]),
    ),
    measureText: (text: string) => ({ width: text.length * 10 }),
    fillText: (text: string, ...args: number[]) => calls.push({ name: "fillText", args, text }),
  };
  return { context: context as unknown as CanvasRenderingContext2D, calls };
}

const theme = {
  line: "#00f",
  fill: "#fff",
  halo: "#000",
  path: "#fa0",
  muted: "#ccc",
  onLine: "#111",
  ai: "#6ec",
  onAi: "#021",
  font: "sans-serif",
  fontScale: 1,
};

const paint = (
  scene: Partial<OverlaySnapshot["scene"]>,
  what: Partial<Omit<OverlaySnapshot, "scene">> = {},
) => {
  const { context, calls } = canvas(960, 540);
  const snapshot = { scene: { ...EMPTY, ...scene }, hovered: undefined, dragging: undefined };
  paintOverlay(context, theme, { ...snapshot, ...what }, 1);
  return calls;
};

const draw = (...marks: Mark[]) => paint({ marks });

const places = (calls: readonly Call[]) =>
  calls.filter(({ name }) => name === "moveTo" || name === "lineTo").map(({ args }) => args);

describe("drawing what is far larger than the picture", () => {
  it("draws only what shows of a ring of a million pixels, in a few steps", () => {
    const calls = draw({ kind: "ring", at: { x: 480, y: 1e6 + 300 }, radius: 1e6 });
    expect(calls.some(({ name, args }) => name === "arc" && (args[2] ?? 0) > 1e4)).toBe(false);
    const steps = places(calls);
    expect(steps.length).toBeGreaterThan(1);
    expect(steps.length).toBeLessThan(2000);
    for (const [x = 0, y = 0] of steps) {
      expect(Math.abs(x - 480)).toBeLessThan(1000);
      expect(Math.abs(y - 270)).toBeLessThan(1000);
    }
  });

  it("draws nothing of a ring away from the picture or all around it", () => {
    for (const ring of [
      { at: { x: 5000, y: 5000 }, radius: 100 },
      { at: { x: 480, y: 270 }, radius: 1e6 },
    ]) {
      const calls = draw({ kind: "ring", ...ring });
      expect(calls.filter(({ name }) => ["arc", "moveTo", "lineTo"].includes(name))).toEqual([]);
    }
  });

  it("draws a ring that is all on the picture as a ring", () => {
    const calls = draw({ kind: "ring", at: { x: 480, y: 270 }, radius: 50 });
    expect(calls.filter(({ name }) => name === "arc").map(({ args }) => args[2])).toEqual([50]);
  });

  it("cuts lines, boxes and paths down to the picture", () => {
    const far = [
      { x: -1e7, y: 100 },
      { x: 1e7, y: 400 },
    ];
    const box = [
      { x: -1e6, y: -1e6 },
      { x: 1e6, y: -1e6 },
      { x: 1e6, y: 300 },
      { x: -1e6, y: 300 },
    ];
    const calls = draw(
      { kind: "line", points: far, closed: false },
      { kind: "outline", clip: "c", corners: box, style: "target" },
      { kind: "bounds", corners: box, clip: "c", element: "object.a" },
      { kind: "path", points: far, frames: far },
      {
        kind: "stem",
        from: far[0] as { x: number; y: number },
        to: far[1] as { x: number; y: number },
      },
    );
    const steps = places(calls);
    expect(steps.length).toBeGreaterThan(0);
    for (const [x = 0, y = 0] of steps) {
      expect(x).toBeGreaterThanOrEqual(-20);
      expect(x).toBeLessThanOrEqual(980);
      expect(y).toBeGreaterThanOrEqual(-20);
      expect(y).toBeLessThanOrEqual(560);
    }
    expect(calls.filter(({ name }) => name === "arc")).toEqual([]);
  });
});

describe("the frame of something in a scene", () => {
  const boxAt = (x: number, y: number, width: number, height: number) => [
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + height },
    { x, y: y + height },
  ];
  const element = (corners: SceneElement["corners"]): SceneElement => ({
    clip: "c",
    id: "object.a",
    name: "小雨",
    corners,
    round: SQUARE,
    zIndex: 0,
    grips: ["c object a move"],
  });
  const shown = (corners: SceneElement["corners"], what?: Partial<OverlaySnapshot>) =>
    paint(
      {
        marks: [{ kind: "bounds", corners, clip: "c", element: "object.a" }],
        elements: [element(corners)],
      },
      what,
    );
  const isDashed = (calls: readonly Call[]) =>
    calls.some(({ name, args }) => name === "setLineDash" && JSON.stringify(args) === "[[4,3]]");
  const textsOf = (calls: readonly Call[]) =>
    calls.flatMap(({ name, text }) => (name === "fillText" ? [text] : []));
  const tagOf = (calls: readonly Call[]) => calls.find(({ name }) => name === "roundRect")?.args;

  it("is dashed, and has its name on it only while the pointer is on it", () => {
    const corners = boxAt(200, 100, 300, 300);
    const still = shown(corners);
    expect(isDashed(still)).toBe(true);
    expect(still.filter(({ name }) => name === "fillText")).toEqual([]);
    for (const what of [
      { hovered: "element c object.a" },
      { hovered: "c object a move" },
      { dragging: "element c object.a" },
    ]) {
      const calls = shown(corners, what);
      expect(isDashed(calls)).toBe(false);
      expect(calls.filter(({ name }) => name === "fillText").map(({ text }) => text)).toEqual([
        "小雨",
      ]);
    }
    // One in a clip that is not selected has only that.
    const ahead = paint({ ahead: [element(corners)] }, { hovered: "element c object.a" });
    expect(isDashed(ahead)).toBe(false);
    expect(ahead.some(({ name }) => name === "fillText")).toBe(true);
    // Something by the same id in the scene of another clip keeps its own.
    const other = { ...element(corners), clip: "d", name: "小雪", grips: [] };
    const both = paint(
      {
        marks: [{ kind: "bounds", corners, clip: "c", element: "object.a" }],
        elements: [element(corners)],
        ahead: [other],
      },
      { hovered: "element d object.a" },
    );
    expect(isDashed(both)).toBe(true);
    expect(textsOf(both)).toEqual(["小雪"]);
  });

  it("is also around a clip that is not selected, with what the timeline calls it", () => {
    const corners = boxAt(200, 100, 300, 300);
    const title = { clip: "t", corners, fills: false, isLarge: false, name: "标题" };
    const calls = paint({ bodies: [title] }, { hovered: "body t" });
    expect(isDashed(calls)).toBe(false);
    expect(places(calls)).toContainEqual([200, 100]);
    expect(textsOf(calls)).toEqual(["标题"]);
    expect(paint({ bodies: [title] }).filter(({ name }) => name === "fillText")).toEqual([]);
    // One without a name covers the picture, or shows as selected already.
    const ground = { clip: "g", corners, fills: true, isLarge: true };
    expect(places(paint({ bodies: [ground] }, { hovered: "body g" }))).toEqual([]);
  });

  it("has its name above it, and inside of the picture where there is no room", () => {
    const hovered = "element c object.a";
    // Two characters of ten pixels, with six on both sides, in a line of 17 pixels.
    expect(tagOf(shown(boxAt(200, 100, 300, 300), { hovered }))).toEqual([199, 84, 32, 17, 3]);
    expect(tagOf(shown(boxAt(-50, 5, 300, 300), { hovered }))).toEqual([0, 5, 32, 17, 3]);
    expect(tagOf(shown(boxAt(950, -400, 300, 900), { hovered }))).toEqual([928, 0, 32, 17, 3]);
  });

  it("has its name at the highest corner of a frame that is turned", () => {
    const hovered = "element c object.a";
    const at = (...corners: (readonly [number, number])[]) =>
      tagOf(
        shown(
          corners.map(([x, y]) => ({ x, y })),
          { hovered },
        ),
      )?.slice(0, 2);
    // Clockwise, so that the corner that was at the top left is.
    expect(at([400, 100], [600, 215], [500, 388], [300, 273])).toEqual([399, 84]);
    // The other way: the one at the top right, with the name over the frame, not beside it.
    expect(at([200, 110], [500, 100], [510, 400], [210, 410])).toEqual([479, 84]);
    // Hardly turned at all is as good as level.
    expect(at([200, 100.2], [500, 100], [500, 400], [200, 400.2])).toEqual([199, 84]);
    // That corner does not show: where the frame comes into the picture.
    expect(at([400, -100], [600, 100], [400, 300], [200, 100])).toEqual([299, 0]);
  });
});
