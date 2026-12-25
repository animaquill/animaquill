import { describe, expect, it } from "vitest";
import { fitOf, lengthOf, spillOf } from "./canvas-box.ts";

describe("a computed length", () => {
  it.each([
    ["12px", 12],
    ["25%", 50],
    ["-4.5px", -4.5],
    ["calc(100% - 10px)", 190],
    ["calc(50% + -10px)", 90],
    ["calc(-10px + 5%)", 0],
    ["1e-3px", 0.001],
    ["min(10px, 50%)", 10],
    ["max(10px, 50%)", 100],
    ["clamp(10px, 50%, 40px)", 40],
    ["calc(2 * (5% + 1px))", 22],
    ["min(100% - 10px, max(5px, 20%) / 2)", 20],
  ])("%s", (value, expected) => {
    expect(lengthOf(value, 200)).toBeCloseTo(expected, 6);
  });

  it.each(["", "auto", "12", "10px 5px", "min(10px", "round(up, 5%, 3px)", "calc(5% / 0)"])(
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
    expect(fit("fill", "20px calc(100% - 30px)")).toEqual({ x: 20, y: -30, ...box, known: true });
    expect(fit("none", "calc(100% - 10px) 20px")).toMatchObject({ x: 140, y: 20, known: true });
    expect(fit("none", "round(5%, 3px) 0px")).toMatchObject({ x: 75, y: 0, known: false });
  });
});

describe("how far a box goes out over its edges", () => {
  const plain = {
    borderImageOutset: "0",
    borderImageSource: "none",
    borderWidth: "0px",
    boxShadow: "none",
    outlineOffset: "0px",
    outlineStyle: "none",
    outlineWidth: "0px",
  };

  it.each([
    ["nothing", {}, [0, 0, 0, 0]],
    ["a shadow", { boxShadow: "rgb(1, 2, 3) 5px -4px 10px 2px" }, [21, 22, 13, 12]],
    [
      "the farthest of more, but none inside",
      {
        boxShadow:
          "rgba(1, 2, 3, 0.5) 9px 0px 0px 0px, red 0px 0px 0px 90px inset, red 0px 3px 0px 0px",
      },
      [0, 9, 3, 0],
    ],
    [
      "an outline",
      { outlineStyle: "solid", outlineWidth: "3px", outlineOffset: "4px" },
      [7, 7, 7, 7],
    ],
    [
      "one inside",
      { outlineStyle: "solid", outlineWidth: "3px", outlineOffset: "-9px" },
      [0, 0, 0, 0],
    ],
    [
      "a picture for the border",
      { borderImageSource: "url(a.png)", borderWidth: "5px 10px", borderImageOutset: "2 3px" },
      [10, 3, 10, 3],
    ],
  ])("%s", (_, style, expected) => {
    expect(spillOf({ ...plain, ...style })).toEqual(expected);
  });
});
