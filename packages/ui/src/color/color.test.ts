import { describe, expect, it } from "vitest";
import { colorOf, parseColor, pickedOf } from "./color.ts";

describe("what people type for a color", () => {
  it.each([
    ["#FF8800", "#ff8800"],
    ["ff8800", "#ff8800"],
    [" f80 ", "#ff8800"],
    ["#ff880080", "#ff880080"],
    ["#ff8800ff", "#ff8800"],
    ["#f808", "#ff880088"],
    ["rgb(255, 136, 0)", "#ff8800"],
    ["rgba(255 136 0 / 50%)", "#ff880080"],
  ])("%j is %s", (text, color) => {
    expect(parseColor(text)).toBe(color);
  });

  it.each(["", "#ff", "#ff88001", "橙色", "rgb(1, 2)"])("%j is none", (text) => {
    expect(parseColor(text)).toBeUndefined();
  });
});

describe("picking", () => {
  it("knows hue, saturation, brightness and how much shows", () => {
    expect(pickedOf("#ff0000")).toEqual({ hue: 0, saturation: 1, brightness: 1, alpha: 1 });
    expect(pickedOf("#00ff00").hue).toBe(120);
    expect(pickedOf("#0000ff").hue).toBe(240);
    expect(pickedOf("#808080")).toMatchObject({ hue: 0, saturation: 0 });
    expect(pickedOf("#00000000")).toEqual({ hue: 0, saturation: 0, brightness: 0, alpha: 0 });
  });

  it("writes every color the way it was", () => {
    for (const color of ["#ff8800", "#123456", "#fefefe", "#000000", "#c0ffee80", "#ff00ff"]) {
      expect(colorOf(pickedOf(color))).toBe(color);
    }
  });
});
