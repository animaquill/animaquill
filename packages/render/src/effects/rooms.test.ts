import type { PlannedEffect } from "@animaquill/core";
import { parseCube, type Cube } from "@animaquill/core/cube";
import { describe, expect, it } from "vitest";
import { sheetOf } from "./colors.ts";
import { EffectRunner } from "./run.ts";
import { MAX_EFFECT_SIDE, fittingRoom } from "./size.ts";

/** How much room effects take around the box of a clip, for what they paint outside of it. */

const step = (type: string, values: Record<string, unknown>) => ({
  effect: { id: type, type } as PlannedEffect,
  values,
});
const box = { width: 400, height: 200, pixelRatio: 0.5 };
const room = (...steps: ReturnType<typeof step>[]) => new EffectRunner().roomOf(steps, box);

describe("the room around a clip", () => {
  it("is none for what stays within the box", () => {
    const none = { left: 0, top: 0, right: 0, bottom: 0 };
    expect(room(step("blur", { radius: 40 }), step("vignette", { amount: 1 }))).toEqual(none);
    expect(room(step("shadow", { opacity: 0, distance: 90, blur: 90 }))).toEqual(none);
    expect(room(step("glow", { amount: 0, radius: 90 }))).toEqual(none);
  });

  it("is on the side that a shadow falls, and all around for a line", () => {
    const shadow = { opacity: 1, distance: 100, angle: 90, blur: 40 };
    expect(room(step("shadow", shadow))).toEqual({ left: 30, top: 0, right: 30, bottom: 80 });
    expect(room(step("outline", { width: 10 }))).toEqual({ left: 6, top: 6, right: 6, bottom: 6 });
    // Half as high as the box, with a gap.
    const mirror = { opacity: 1, length: 0.5, gap: 20 };
    expect(room(step("reflection", mirror))).toEqual({ left: 0, top: 0, right: 0, bottom: 110 });
  });

  it("adds up, and what is around the box gets wider with a blur and changes sides with a flip", () => {
    const line = step("outline", { width: 10 });
    expect(room(line, line).left).toBe(12);
    expect(room(line, step("blur", { radius: 20 })).left).toBeGreaterThan(30);
    const right = step("shadow", { opacity: 1, distance: 100, angle: 0, blur: 0 });
    expect(room(right, step("flip", { horizontal: true }))).toMatchObject({ left: 50, right: 50 });
  });

  it("starts with what a text has around its box, which a blur then goes past", () => {
    const own = { left: 1, top: 1, right: 1, bottom: 30 };
    const all = (...steps: ReturnType<typeof step>[]) => new EffectRunner().roomOf(steps, box, own);
    expect(all(step("crop", { left: 0.5 }))).toEqual(own);
    expect(all(step("blur", { radius: 20 }))).toEqual({ left: 31, top: 31, right: 31, bottom: 60 });
    // The shadow of a short text can be further away than the text is long.
    const far = { left: 0, top: 0, right: 0, bottom: 300 };
    const small = { width: 40, height: 60 };
    expect(fittingRoom(far, small).bottom).toBe(60);
    expect(fittingRoom(far, small, far).bottom).toBe(300);
  });

  it("is never more than a canvas has", () => {
    const wide = { left: 5000, top: 10, right: 5000, bottom: 1e9 };
    const size = { width: MAX_EFFECT_SIDE - 100, height: 300 };
    const fitted = fittingRoom(wide, size);
    expect(fitted.left + fitted.right + size.width).toBeLessThanOrEqual(MAX_EFFECT_SIDE);
    expect(fitted.top + fitted.bottom + size.height).toBeLessThanOrEqual(MAX_EFFECT_SIDE);
    expect(fittingRoom({ left: 1.2, top: 0, right: 0, bottom: 0 }, box).left).toBe(2);
  });
});

describe("a color table as a picture", () => {
  it("has a square for each blue, next to each other in rows", () => {
    const lines = Array.from({ length: 27 }, (_, at) => `${at} ${at} ${at}`).join("\n");
    const cube = parseCube(`LUT_3D_SIZE 3\n${lines}`) as Cube;
    const { width, height, across, data } = sheetOf(cube);
    expect({ width, height, across }).toEqual({ width: 6, height: 6, across: 2 });
    const at = (x: number, y: number) => data[(y * width + x) * 4];
    // Red goes to the right, green down, and the third blue starts the second row.
    expect([at(0, 0), at(1, 0), at(0, 1), at(3, 0), at(0, 3), at(2, 5)]).toEqual([
      0, 1, 3, 9, 18, 26,
    ]);
    expect(sheetOf(cube)).toBe(sheetOf(cube));
  });
});
