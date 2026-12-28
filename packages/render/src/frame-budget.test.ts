import { describe, expect, it } from "vitest";
import { FrameBudget } from "./frame-budget.ts";

const nothing = () => {};

describe("the part of a budget that a reader has", () => {
  it("counts each frame as large as it is, when they change their size", () => {
    const budget = new FrameBudget(100);
    const share = budget.join(10, nothing);
    for (let count = 0; count < 9; count += 1) share.keep(10);
    expect(share).toMatchObject({ held: 9, room: 10, isFull: false, isOver: false });
    share.keep(10);
    expect(share).toMatchObject({ held: 10, room: 10, isFull: true, isOver: false });
    // There is room for many more of the smaller ones, but only once a large one goes.
    share.expect(2);
    expect(share).toMatchObject({ room: 50, isFull: true, isOver: false });
    share.letGo(10);
    for (let count = 0; count < 5; count += 1) {
      expect(share.isFull).toBe(false);
      share.keep(2);
    }
    expect(share).toMatchObject({ held: 14, heldBytes: 100, isFull: true, isOver: false });
    expect(budget.held).toBe(100);
    share.keep(2);
    expect(share.isOver).toBe(true);
  });

  it("has room for one, however large that is", () => {
    const share = new FrameBudget(1).join(10, nothing);
    expect(share).toMatchObject({ room: 1, isFull: false });
    share.keep(10);
    expect(share).toMatchObject({ isFull: true, isOver: false });
    share.keep(10);
    expect(share.isOver).toBe(true);
  });

  it("gets smaller when somebody joins, and larger again when they leave", () => {
    const budget = new FrameBudget(100);
    const share = budget.join(10, () => {
      while (share.isOver) share.letGo(10);
    });
    for (let count = 0; count < 10; count += 1) share.keep(10);
    const other = budget.join(50, nothing);
    expect(share).toMatchObject({ held: 5, room: 5, isFull: true });
    expect(other).toMatchObject({ room: 1, isFull: false });
    other.leave();
    expect(share).toMatchObject({ held: 5, room: 10, isFull: false });
  });
});
