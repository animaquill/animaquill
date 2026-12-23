import { describe, expect, it } from "vitest";
import { PictureSizes } from "./picture-sizes.ts";

const BOX = { width: 1920, height: 1080 };

describe("the sizes of the pictures of a scene", () => {
  it("are what it started with, and nothing else", () => {
    const sizes = new PictureSizes(BOX, 0.5);
    expect(sizes.arrived(960, 540)).toEqual({ kind: "picture", capture: 0.5 });
    expect(sizes.arrived(1920, 1080)).toEqual({ kind: "wrong" });
    expect(sizes.arrived(960, 541)).toEqual({ kind: "wrong" });
  });

  it("change when it is asked, and the one before counts until the new one is there", () => {
    const sizes = new PictureSizes(BOX, 0.5);
    sizes.arrived(960, 540);
    expect(sizes.want(1)).toBe(1);
    expect(sizes.arrived(960, 540)).toEqual({ kind: "picture", capture: 0.5 });
    expect(sizes.arrived(1920, 1080)).toEqual({ kind: "picture", capture: 1 });
    expect(sizes.arrived(960, 540)).toEqual({ kind: "late" });
  });

  it("are asked for one at a time, and what was wanted in between is skipped", () => {
    const sizes = new PictureSizes(BOX, 0.5);
    // It has not shown anything yet: it hears of this once it did.
    expect(sizes.want(0.75)).toBeUndefined();
    expect(sizes.want(1)).toBeUndefined();
    expect(sizes.arrived(960, 540)).toEqual({ kind: "picture", capture: 0.5, ask: 1 });
    expect(sizes.want(2)).toBeUndefined();
    expect(sizes.want(0.25)).toBeUndefined();
    expect(sizes.arrived(1920, 1080)).toEqual({ kind: "picture", capture: 1, ask: 0.25 });
    expect(sizes.arrived(480, 270)).toEqual({ kind: "picture", capture: 0.25 });
  });

  it("are not asked for when they come down to the same pixels", () => {
    const sizes = new PictureSizes({ width: 100, height: 100 }, 1);
    sizes.arrived(100, 100);
    expect(sizes.want(1.001)).toBeUndefined();
    expect(sizes.arrived(100, 100)).toEqual({ kind: "picture", capture: 1.001 });
  });

  it("need no change when people went back before it was asked", () => {
    const sizes = new PictureSizes(BOX, 1);
    sizes.want(0.5);
    sizes.want(1);
    expect(sizes.arrived(1920, 1080)).toEqual({ kind: "picture", capture: 1 });
  });

  it("that never come are given up after a while, once another one is wanted", () => {
    const sizes = new PictureSizes(BOX, 0.5);
    sizes.arrived(960, 540);
    expect(sizes.giveUp(0)).toBeUndefined();
    expect(sizes.want(2)).toBe(2);
    expect(sizes.giveUp(10_000)).toBeUndefined();
    // Nothing else to ask for.
    expect(sizes.giveUp(14_000)).toBeUndefined();
    expect(sizes.want(1)).toBeUndefined();
    expect(sizes.giveUp(14_100)).toBe(1);
    // The next one has as long.
    expect(sizes.want(0.25)).toBeUndefined();
    expect(sizes.giveUp(14_200)).toBeUndefined();
    expect(sizes.giveUp(17_100)).toBeUndefined();
    expect(sizes.arrived(1920, 1080)).toEqual({ kind: "picture", capture: 1, ask: 0.25 });
  });

  it("that were given up still count when they come after all", () => {
    const sizes = new PictureSizes(BOX, 0.5);
    sizes.arrived(960, 540);
    sizes.want(2);
    sizes.want(1);
    sizes.giveUp(0);
    expect(sizes.giveUp(3000)).toBe(1);
    expect(sizes.arrived(960, 540)).toEqual({ kind: "picture", capture: 0.5 });
    expect(sizes.arrived(3840, 2160)).toEqual({ kind: "picture", capture: 2 });
    expect(sizes.arrived(1920, 1080)).toEqual({ kind: "picture", capture: 1 });
    expect(sizes.arrived(3840, 2160)).toEqual({ kind: "late" });
    expect(sizes.arrived(480, 270)).toEqual({ kind: "wrong" });
  });
});
