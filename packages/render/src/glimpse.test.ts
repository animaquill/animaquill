import type { RenderLayer, RenderPlan } from "@animaquill/core";
import { outputPlan } from "@animaquill/core/output";
import { describe, expect, it } from "vitest";
import { luma, placeText } from "./glimpse.ts";

/** Where words of a scene end up on the frame of an output, and how bright a picture is. */

const layer = {
  id: "title",
  start: 0,
  end: 10,
  duration: 10,
  offset: 0,
  speed: 1,
  source: { kind: "scene", scene: "a", width: 1920, height: 1080 },
  channels: {},
  effects: [],
} as unknown as RenderLayer;

const plan = {
  width: 1920,
  height: 1080,
  stage: { width: 1920, height: 1080 },
  background: "#000000",
  camera: {},
  layers: [layer],
  joins: [],
  scenes: { fps: { num: 30, den: 1 } },
} as unknown as RenderPlan;

const text = { text: "标题", x: 1400, y: 500, width: 480, height: 80 };

describe("where text is on the frame", () => {
  it("is in shares of it, from the corner of the page", () => {
    const placed = placeText(plan, "title", text, 0);
    expect(placed).toMatchObject({ layer: "title", text: "标题" });
    expect(placed?.x).toBeCloseTo(1400 / 1920, 3);
    expect(placed?.y).toBeCloseTo(500 / 1080, 3);
    expect(placed?.width).toBeCloseTo(480 / 1920, 3);
    expect(placeText(plan, "gone", text, 0)).toBeUndefined();
  });

  it("is off the frame of an output that cuts it away, and on it where all of the picture shows", () => {
    const size = { width: 1080, height: 1920, fps: { num: 30, den: 1 } };
    const cut = placeText(outputPlan(plan, { ...size, fit: "crop" }), "title", text, 0);
    expect((cut?.x ?? 0) + (cut?.width ?? 0)).toBeGreaterThan(1);
    const whole = placeText(outputPlan(plan, { ...size, fit: "bars" }), "title", text, 0);
    expect((whole?.x ?? 0) + (whole?.width ?? 0)).toBeLessThanOrEqual(1);
  });
});

describe("how bright a picture is", () => {
  it("weighs the colors as the eye does", () => {
    const pixels = [0, 0, 0, 255, 255, 255, 255, 255, 255, 0, 0, 255, 0, 255, 0, 255];
    expect([...luma(new Uint8ClampedArray(pixels))]).toEqual([0, 255, 54, 182]);
  });
});
