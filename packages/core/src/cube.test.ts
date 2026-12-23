import { describe, expect, it } from "vitest";
import { isCubeName, parseCube } from "./cube.ts";

const grid = (size: number) => {
  const lines: string[] = [];
  const at = (value: number) => (value / (size - 1)).toFixed(6);
  for (let blue = 0; blue < size; blue += 1)
    for (let green = 0; green < size; green += 1)
      for (let red = 0; red < size; red += 1) lines.push(`${at(red)} ${at(green)} ${at(blue)}`);
  return lines.join("\n");
};

describe("a file with a color table", () => {
  it("is one by its name", () => {
    expect(isCubeName("Kodak 2383.CUBE")).toBe(true);
    expect(isCubeName("cube.png")).toBe(false);
  });

  it("has a grid of colors, red first, with whatever else programs write around it", () => {
    const text = `# made by hand\r\nTITLE "Film look"\r\nLUT_3D_SIZE 3\r\nDOMAIN_MIN 0 0 0\r\nDOMAIN_MAX 1 1 1\r\n\r\n${grid(3)}\r\n`;
    const cube = parseCube(text);
    expect(cube).toMatchObject({ kind: "3d", size: 3, low: [0, 0, 0], high: [1, 1, 1] });
    expect([...(cube?.table.slice(0, 12) ?? [])]).toEqual([0, 0, 0, 1, 0.5, 0, 0, 1, 1, 0, 0, 1]);
    expect(cube?.table).toHaveLength(27 * 4);
  });

  it("can have a curve for each channel, and other limits", () => {
    const cube = parseCube("LUT_1D_SIZE 2\nLUT_1D_INPUT_RANGE -0.5 1.5\n0 0.1 0.2\n1e0 0.9 0.8");
    expect(cube).toMatchObject({ kind: "1d", size: 2, low: [-0.5, -0.5, -0.5] });
    expect(cube?.high).toEqual([1.5, 1.5, 1.5]);
  });

  it.each([
    ["nothing", ""],
    ["no size", grid(2)],
    ["too few entries", `LUT_3D_SIZE 3\n${grid(2)}`],
    ["too many entries", `LUT_3D_SIZE 2\n${grid(3)}`],
    ["something that is no number", "LUT_1D_SIZE 2\n0 0 0\n1 x 1"],
    ["a size no table has", "LUT_3D_SIZE 1\n0 0 0"],
    ["a size that would fill the memory", "LUT_3D_SIZE 4096\n0 0 0"],
    ["limits the wrong way around", `LUT_3D_SIZE 2\nDOMAIN_MIN 1 1 1\n${grid(2)}`],
  ])("is none with %s", (_, text) => {
    expect(parseCube(text)).toBeUndefined();
  });
});
