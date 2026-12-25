import { describe, expect, it } from "vitest";
import { fitOf, lengthOf } from "./canvas-box.ts";

describe("a computed length", () => {
  it.each([
    ["12px", 12],
    ["25%", 50],
    ["-4.5px", -4.5],
    ["calc(100% - 10px)", 190],
    ["calc(50% + -10px)", 90],
    ["calc(-10px + 5%)", 0],
    ["1e-3px", 0.001],
  ])("%s", (value, expected) => {
    expect(lengthOf(value, 200)).toBeCloseTo(expected, 6);
  });

  it.each(["", "auto", "min(10px, 5%)", "calc(2 * (5% + 1px))"])(
    "knows it does not know %s",
    (value) => {
      expect(lengthOf(value, 200)).toBeUndefined();
    },
  );
});

describe("where the pixels go", () => {
  const box = { width: 200, height: 100 };
  const pixels = { width: 50, height: 50 };
  const fit = (objectFit: string, objectPosition = "50% 50%", of = pixels) =>
    fitOf({ objectFit, objectPosition }, of, box);

  it("is all of the box, unless something else is wanted", () => {
    expect(fit("fill", "0px 0px")).toEqual({ x: 0, y: 0, ...box, known: true });
  });

  it("keeps their shape", () => {
    expect(fit("contain")).toMatchObject({ x: 50, y: 0, width: 100, height: 100 });
    expect(fit("cover")).toMatchObject({ x: 0, y: -50, width: 200, height: 200 });
    expect(fit("none")).toMatchObject({ x: 75, y: 25, width: 50, height: 50 });
    expect(fit("scale-down")).toMatchObject({ width: 50, height: 50 });
    expect(fit("scale-down", "50% 50%", { width: 400, height: 100 })).toMatchObject({
      width: 200,
      height: 50,
    });
  });

  it("goes by the position", () => {
    expect(fit("none", "calc(100% - 10px) 20px")).toMatchObject({ x: 140, y: 20, known: true });
    expect(fit("none", "min(10px, 5%) 0px")).toMatchObject({ x: 75, y: 0, known: false });
  });
});
