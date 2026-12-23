import { describe, expect, it } from "vitest";
import { around, insideOf, placeBeside, placeInside, type Box } from "./place.ts";

const WINDOW = { width: 1280, height: 720 };
const SIZE = { width: 340, height: 90 };

const covers = (at: { left: number; top: number }, box: Box) =>
  insideOf({ ...at, ...SIZE }, box) !== undefined;

describe("placing a box beside what it is about", () => {
  it("goes under it, and over it where there is no room under it", () => {
    const high = { left: 200, top: 100, width: 300, height: 40 };
    expect(placeBeside(high, SIZE, WINDOW)).toEqual({ side: "below", left: 200, top: 146 });
    const low = { ...high, top: 640 };
    const over = placeBeside(low, SIZE, WINDOW);
    expect(over).toEqual({ side: "above", left: 200, top: 544 });
    expect(covers(over, low)).toBe(false);
  });

  it("goes beside what is as tall as the window, and stays in the window", () => {
    const tall = { left: 300, top: 0, width: 200, height: 720 };
    const right = placeBeside(tall, SIZE, WINDOW);
    expect(right.side).toBe("right");
    expect(covers(right, tall)).toBe(false);
    expect(placeBeside({ ...tall, left: 1000 }, SIZE, WINDOW).side).toBe("left");
    const corner = placeBeside({ left: 1270, top: 10, width: 10, height: 10 }, SIZE, WINDOW);
    expect(corner.left + SIZE.width).toBeLessThanOrEqual(WINDOW.width);
  });

  it("takes the first side asked for that has room", () => {
    const row = { left: 900, top: 300, width: 300, height: 24 };
    expect(placeBeside(row, SIZE, WINDOW, ["left", "below", "above"]).side).toBe("left");
    expect(placeBeside({ ...row, left: 100 }, SIZE, WINDOW, ["left", "below"]).side).toBe("below");
  });

  it("goes around the point people pointed at on something wide, and not past its ends", () => {
    const wide = { left: 100, top: 100, width: 1000, height: 40 };
    expect(placeBeside({ ...wide, at: 700 }, SIZE, WINDOW).left).toBe(530);
    expect(placeBeside({ ...wide, at: 110 }, SIZE, WINDOW).left).toBe(100);
  });

  it("goes in the empty part of a row where a line has room, and nowhere in it where not", () => {
    const row = { left: 40, top: 500, width: 1200, height: 22 };
    const free = { left: 400, right: 1140 };
    const line = { width: 420, height: 26 };
    expect(placeInside({ ...row, free }, line)).toEqual({ left: 714, top: 498 });
    const start = { ...free, atStart: true };
    expect(placeInside({ ...row, free: start }, line)?.left).toBe(406);
    expect(placeInside(row, line)).toBeUndefined();
    expect(placeInside({ ...row, free: { left: 800, right: 1140 } }, line)).toBeUndefined();
    expect(placeInside({ ...row, free }, SIZE)).toBeUndefined();
  });

  it("finds the part of a box in sight, and a box around several", () => {
    const view = { left: 0, top: 0, width: 100, height: 100 };
    expect(insideOf({ left: -20, top: 10, width: 50, height: 10 }, view)).toEqual({
      left: 0,
      top: 10,
      width: 30,
      height: 10,
    });
    expect(insideOf({ left: 200, top: 10, width: 50, height: 10 }, view)).toBeUndefined();
    expect(
      around([
        { left: 10, top: 10, width: 10, height: 10 },
        { left: 50, top: 5, width: 10, height: 10 },
      ]),
    ).toEqual({ left: 10, top: 5, width: 50, height: 15 });
    expect(around([])).toBeUndefined();
  });
});
