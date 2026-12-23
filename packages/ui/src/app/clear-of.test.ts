import { describe, expect, it } from "vitest";
import { liftClearOf } from "./clear-of.ts";

const box = (left: number, top: number, right: number, bottom: number) => ({
  left,
  top,
  right,
  bottom,
});

describe("notifications beside the box people write in", () => {
  const home = box(908, 696, 1268, 766);

  it("move up over it, with some room between", () => {
    expect(liftClearOf(home, [box(904, 674, 1228, 770)])).toBe(100);
  });

  it("stay where they are when it is elsewhere, or not on the screen", () => {
    expect(liftClearOf(home, [])).toBe(0);
    expect(liftClearOf(home, [box(904, 300, 1228, 400)])).toBe(0);
    expect(liftClearOf(home, [box(100, 674, 900, 770)])).toBe(0);
  });

  it("go on over the next one they come to lie on", () => {
    expect(liftClearOf(home, [box(904, 674, 1228, 770), box(904, 560, 1228, 670)])).toBe(214);
  });

  it("stay when there is no room above it", () => {
    expect(liftClearOf(home, [box(904, 60, 1228, 770)])).toBe(0);
  });
});
