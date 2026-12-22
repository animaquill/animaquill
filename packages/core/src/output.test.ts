import { describe, expect, it } from "vitest";
import {
  encodableSize,
  isSameShape,
  outputPlan,
  outputSize,
  pictureOnFrame,
  pixelsPerUnit,
  presetSize,
  presetsFor,
} from "./output.ts";
import type { RenderPlan } from "./render-plan.ts";
import { stageOf, transformPoint, viewMatrix } from "./view.ts";

const planFor = (width: number, height: number): RenderPlan => ({
  width,
  height,
  stage: stageOf({ width, height }),
  camera: {},
  background: "#000000",
  scenes: { format: "main", language: "zh-CN", fps: { num: 30, den: 1 } },
  layers: [],
  joins: [],
});
const shape = (width: number, height: number, fit: "crop" | "bars" | "blur" = "crop") => ({
  width,
  height,
  fps: { num: 30, den: 1 },
  fit,
});

describe("presets of an output", () => {
  it("takes the shape of the project for sizes, and its own for places", () => {
    const wide = { width: 1920, height: 1080 };
    expect(presetSize("project", wide)).toEqual(wide);
    expect(presetSize("4k", wide)).toEqual({ width: 3840, height: 2160 });
    expect(presetSize("4k", { width: 1080, height: 1920 })).toEqual({ width: 2160, height: 3840 });
    expect(presetSize("vertical", wide)).toEqual({ width: 1080, height: 1920 });
    expect(presetSize("portrait", wide)).toEqual({ width: 1080, height: 1440 });
    expect(presetSize("square", wide)).toEqual({ width: 1080, height: 1080 });
  });

  it("offers nothing twice", () => {
    expect(presetsFor({ width: 1920, height: 1080 })).toEqual([
      "project",
      "4k",
      "vertical",
      "portrait",
      "square",
    ]);
    expect(presetsFor({ width: 1280, height: 720 })).toEqual([
      "project",
      "1080p",
      "4k",
      "vertical",
      "portrait",
      "square",
    ]);
    expect(presetsFor({ width: 1080, height: 1920 })).toEqual([
      "project",
      "4k",
      "landscape",
      "portrait",
      "square",
    ]);
    expect(presetsFor({ width: 3840, height: 2160 })[1]).toBe("1080p");
  });

  it("gives encoders the even sides they take", () => {
    expect(encodableSize({ width: 1081, height: 607 })).toEqual({ width: 1082, height: 608 });
    expect(encodableSize({ width: 1, height: 99_999 })).toEqual({ width: 16, height: 8192 });
  });

  it("knows a shape again whichever way it was rounded", () => {
    expect(isSameShape({ width: 1920, height: 1080 }, { width: 854, height: 480 })).toBe(true);
    expect(isSameShape({ width: 1920, height: 1080 }, { width: 1080, height: 1080 })).toBe(false);
  });
});

describe("the plan of an output", () => {
  const plan = planFor(1920, 1080);

  it("only gets more pixels in the same shape", () => {
    const large = outputPlan(plan, shape(3840, 2160));
    expect(large).toMatchObject({ width: 3840, height: 2160, stage: plan.stage, camera: {} });
    expect(large.onto).toBeUndefined();
    expect(pixelsPerUnit(large, 0)).toBeCloseTo(2);
  });

  it("cuts another shape out of the middle, at full size", () => {
    const tall = outputPlan(plan, shape(1080, 1920));
    // All of the height of the stage shows: 1080 units on 1920 pixels.
    expect(pixelsPerUnit(tall, 0)).toBeCloseTo(1920 / 1080);
    const view = viewMatrix(tall, 0);
    expect(transformPoint(view, { x: 0, y: 0 })).toEqual({ x: 540, y: 960 });
    expect(transformPoint(view, { x: 0, y: -540 }).y).toBeCloseTo(0);
    const square = outputPlan(plan, shape(1080, 1080));
    expect(pixelsPerUnit(square, 0)).toBeCloseTo(1);
  });

  it("keeps all of the picture with room around it", () => {
    const tall = outputPlan(plan, shape(1080, 1920, "bars"));
    expect(outputSize(tall)).toEqual({ width: 1080, height: 1920 });
    expect(pictureOnFrame(tall)).toEqual({ x: 0, y: 656, width: 1080, height: 608 });
    expect(tall.onto?.around).toBe("black");
    expect(outputPlan(plan, shape(1080, 1920, "blur")).onto?.around).toBe("blur");
    // The same shape has no room around it, whatever was asked.
    expect(outputPlan(plan, shape(854, 480, "bars")).onto).toBeUndefined();
  });

  it("tells scenes the rate they are made for", () => {
    const fast = outputPlan(plan, { ...shape(1920, 1080), fps: { num: 60, den: 1 } });
    expect(fast.scenes.fps).toEqual({ num: 60, den: 1 });
    expect(outputPlan(plan, shape(1920, 1080)).scenes).toBe(plan.scenes);
  });
});
