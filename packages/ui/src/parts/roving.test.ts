import { describe, expect, it } from "vitest";
import { movedTo } from "./roving.ts";

describe("the arrow keys in a row of choices", () => {
  const all = [false, false, false];

  it("go to the next one, and around the end", () => {
    expect(movedTo("ArrowRight", 0, all)).toBe(1);
    expect(movedTo("ArrowRight", 2, all)).toBe(0);
    expect(movedTo("ArrowLeft", 0, all)).toBe(2);
    expect(movedTo("Home", 2, all)).toBe(0);
    expect(movedTo("End", 0, all)).toBe(2);
  });

  it("pass over what cannot be chosen", () => {
    expect(movedTo("ArrowRight", 0, [false, true, false])).toBe(2);
    expect(movedTo("Home", 2, [true, false, false])).toBe(1);
    // Nothing else to go to: it stays.
    expect(movedTo("ArrowRight", 1, [true, false, true])).toBe(1);
    expect(movedTo("ArrowRight", 0, [true, true])).toBeUndefined();
  });

  it("only take the keys of their direction", () => {
    expect(movedTo("ArrowDown", 0, all)).toBeUndefined();
    expect(movedTo("ArrowDown", 0, all, true)).toBe(1);
    expect(movedTo("a", 0, all)).toBeUndefined();
  });
});
