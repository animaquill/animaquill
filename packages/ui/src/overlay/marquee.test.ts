import { cornersOf, type Point, type Rect } from "@animaquill/core";
import { describe, expect, it } from "vitest";
import { readCover } from "./cover.ts";
import { caughtIn, frameBetween, outlineOf, touches } from "./marquee.ts";
import type { Body, SceneElement } from "./scene-of.ts";

const rect = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});
const box = (x: number, y: number, width: number, height: number): readonly Point[] =>
  cornersOf([1, 0, 0, 1, 0, 0], rect(x, y, width, height));
/** A square on its corner, 100 from its middle to each of them. */
const diamond = (x: number, y: number): readonly Point[] => [
  { x, y: y - 100 },
  { x: x + 100, y },
  { x, y: y + 100 },
  { x: x - 100, y },
];

const body = (clip: string, corners: readonly Point[], more: Partial<Body> = {}): Body => ({
  clip,
  corners,
  fills: false,
  isLarge: false,
  ...more,
});
const PICTURE = box(0, 0, 400, 400);
/** Four by four cells over all of the picture, with something in these. */
const cover = (...filled: number[]) => {
  const cells = Uint8Array.from({ length: 16 }, (_, index) => (filled.includes(index) ? 255 : 0));
  return readCover({ columns: 4, rows: 4, cells });
};
const element = (corners: readonly Point[], more: Partial<SceneElement> = {}): SceneElement => ({
  clip: "scene",
  id: "object.he",
  name: "他",
  corners,
  round: [0, 0],
  zIndex: 0,
  grips: [],
  ...more,
});
const caught = (
  bodies: readonly Body[],
  frame: Rect,
  { elements = [] as readonly SceneElement[], anyway = false } = {},
) => {
  const found = caughtIn({ bodies, elements, ahead: [] }, frame, anyway);
  return { clips: found.bodies.map(({ clip }) => clip), isUnsure: found.isUnsure };
};

describe("a frame between two points", () => {
  it("is the same whichever way it was dragged", () => {
    const frame = rect(10, 20, 30, 40);
    expect(frameBetween({ x: 10, y: 20 }, { x: 40, y: 60 })).toEqual(frame);
    expect(frameBetween({ x: 40, y: 60 }, { x: 10, y: 20 })).toEqual(frame);
  });
});

describe("whether a shape touches a frame", () => {
  it("goes by the shape and not by the box around it", () => {
    expect(touches(diamond(200, 200), rect(100, 100, 40, 40))).toBe(false);
    expect(touches(diamond(200, 200), rect(100, 100, 60, 60))).toBe(true);
  });

  it("holds for one within the other, either way, and for a frame without any width", () => {
    expect(touches(box(0, 0, 100, 100), rect(40, 40, 5, 5))).toBe(true);
    expect(touches(box(40, 40, 5, 5), rect(0, 0, 100, 100))).toBe(true);
    expect(touches(box(0, 0, 100, 100), rect(50, -20, 0, 40))).toBe(true);
    expect(touches(box(0, 0, 100, 100), rect(120, -20, 0, 400))).toBe(false);
    expect(touches(box(0, 0, 100, 100), rect(50, 120, 0, 40))).toBe(false);
    expect(touches([], rect(0, 0, 10, 10))).toBe(false);
  });

  it("leaves out the corners of what is round", () => {
    const round = outlineOf(box(0, 0, 100, 100), [0.5, 0.5]);
    expect(touches(round, rect(0, 0, 12, 12))).toBe(false);
    expect(touches(round, rect(88, 88, 12, 12))).toBe(false);
    expect(touches(round, rect(0, 0, 18, 18))).toBe(true);
    expect(touches(round, rect(95, 45, 10, 10))).toBe(true);
  });
});

describe("what a frame over the picture takes", () => {
  it("is all that it touches, and nothing that is all over the picture", () => {
    const back = body("back", PICTURE, { fills: true, isLarge: true });
    const bodies = [body("a", box(10, 10, 50, 50)), body("b", box(200, 10, 50, 50)), back];
    expect(caught(bodies, rect(0, 0, 100, 100))).toEqual({ clips: ["a"], isUnsure: false });
    expect(caught(bodies, rect(0, 0, 400, 400)).clips).toEqual(["a", "b"]);
    expect(caught([body("a", PICTURE, { isUnseen: true })], rect(0, 0, 9, 9)).clips).toEqual([]);
  });

  it("goes by the lines of a text, also of one that fills the picture", () => {
    const lines = [box(100, 100, 200, 20), box(100, 130, 80, 20)];
    const text = [body("text", PICTURE, { fills: true, isLarge: true, lines })];
    expect(caught(text, rect(0, 0, 90, 400)).clips).toEqual([]);
    expect(caught(text, rect(200, 125, 90, 90)).clips).toEqual([]);
    expect(caught(text, rect(150, 125, 90, 90)).clips).toEqual(["text"]);
  });

  it("goes by what a scene draws, and by what it says is there", () => {
    const scene = (filled: number[], more: Partial<Body> = {}) =>
      body("scene", PICTURE, {
        fills: true,
        isLarge: true,
        isScene: true,
        cover: cover(...filled),
        ...more,
      });
    // The second cell of the second row: from 100 to 200 both ways.
    expect(caught([scene([5])], rect(0, 0, 90, 90))).toEqual({ clips: [], isUnsure: false });
    expect(caught([scene([5])], rect(150, 150, 9, 9)).clips).toEqual(["scene"]);
    // Between two that it has: only what is around both of them is there.
    expect(caught([scene([5, 10])], rect(220, 120, 60, 60)).clips).toEqual([]);
    const he = [element(box(300, 300, 50, 50))];
    expect(caught([scene([5])], rect(290, 290, 90, 90), { elements: he }).clips).toEqual(["scene"]);
    // Something as large as the scene says nothing about any place in it.
    const all = [element(PICTURE)];
    expect(caught([scene([5])], rect(290, 290, 90, 90), { elements: all }).clips).toEqual([]);
    // One with something nearly everywhere is a background, whoever is in it.
    const most = scene([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(caught([most], rect(290, 290, 90, 90), { elements: he }).clips).toEqual([]);
  });

  it("waits for what a scene has not said, and goes by what is known where nobody waits any more", () => {
    const about = { isScene: true, isSilent: true } as const;
    const frame = rect(290, 290, 90, 90);
    const small = [body("scene", box(200, 200, 150, 150), about)];
    expect(caught(small, frame)).toEqual({ clips: [], isUnsure: true });
    expect(caught(small, frame, { anyway: true }).clips).toEqual(["scene"]);
    const large = [body("scene", PICTURE, { ...about, fills: true, isLarge: true })];
    expect(caught(large, frame)).toEqual({ clips: [], isUnsure: true });
    expect(caught(large, frame, { anyway: true }).clips).toEqual([]);
    // Its picture has nothing there, and it may still say that something is.
    const clear = [body("scene", PICTURE, { ...about, fills: true, cover: cover(0) })];
    expect(caught(clear, frame)).toEqual({ clips: [], isUnsure: true });
    expect(caught(clear, frame, { anyway: true }).clips).toEqual([]);
    // Away from all of it there is nothing to wait for.
    expect(caught(small, rect(0, 0, 50, 50))).toEqual({ clips: [], isUnsure: false });
  });
});
