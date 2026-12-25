import { afterEach, describe, expect, it, vi } from "vitest";
import { bodyEffects, rootEffects } from "./page-effects.ts";

const NONE = {
  opacity: "1",
  filter: "none",
  transform: "none",
  translate: "none",
  rotate: "none",
  scale: "none",
  perspective: "none",
  clipPath: "none",
  maskImage: "none",
  mixBlendMode: "normal",
  backgroundColor: "rgba(0, 0, 0, 0)",
  backgroundImage: "none",
  position: "relative",
  left: "0px",
  top: "0px",
  marginLeft: "0px",
  marginTop: "0px",
  marginRight: "0px",
  marginBottom: "0px",
  contain: "none",
  contentVisibility: "visible",
  containerType: "normal",
};

/** Only what a matrix is asked here, for the few that these tests have. */
class Matrix {
  readonly isIdentity: boolean;
  constructor(text: string) {
    this.isIdentity = text === "matrix(1, 0, 0, 1, 0, 0)";
  }
}

function withStyle(style: Partial<typeof NONE>, [width, height] = [640, 360]): HTMLElement {
  vi.stubGlobal("getComputedStyle", () => ({ ...NONE, ...style }));
  vi.stubGlobal("DOMMatrixReadOnly", Matrix);
  vi.stubGlobal("innerWidth", 640);
  vi.stubGlobal("innerHeight", 360);
  return { offsetWidth: width, offsetHeight: height } as HTMLElement;
}

afterEach(() => vi.unstubAllGlobals());

describe("what the body does to itself", () => {
  it("is nothing on most pages", () => {
    expect(bodyEffects(withStyle({}))).toEqual({
      opacity: 1,
      blend: "source-over",
      any: false,
      off: false,
      contained: false,
    });
  });

  it.each([
    { opacity: "0.99" },
    { filter: "invert(1)" },
    { scale: "0.5" },
    { clipPath: "circle(20%)" },
    { clipPath: "inset(-50% 100% -50% 0%)" },
    { clipPath: "inset(0px round 9px)" },
    { mixBlendMode: "screen" },
  ])("keeps the background of the page out of $0", (style) => {
    expect(bodyEffects(withStyle(style)).any).toBe(true);
  });

  it.each([
    { filter: "blur(0px)" },
    { transform: "matrix(1, 0, 0, 1, 0, 0)" },
    { scale: "1" },
    { perspective: "500px" },
    // Where the wipes of the kit end.
    { clipPath: "inset(-50% -20%)" },
    { clipPath: "inset(0px)" },
  ])("is nothing with $0", (style) => {
    expect(bodyEffects(withStyle(style)).any).toBe(false);
  });

  it("calls a blend mode what a canvas does", () => {
    expect(bodyEffects(withStyle({ mixBlendMode: "screen" })).blend).toBe("screen");
    expect(bodyEffects(withStyle({ mixBlendMode: "plus-lighter" })).blend).toBe("lighter");
  });

  it.each<[string, Partial<typeof NONE>, [number, number]?]>([
    ["margins", { marginLeft: "20px", marginTop: "20px" }],
    ["margins all around", { marginLeft: "9px", marginRight: "9px" }, [622, 360]],
    ["a place of its own", { left: "-3px" }],
    ["margins that take it out of the page", { marginLeft: "-7px" }],
  ])("leaves a part of the page free with %s", (_, style, size) => {
    expect(bodyEffects(withStyle(style, size)).off).toBe(true);
  });

  it.each<[string, Partial<typeof NONE>, [number, number]?]>([
    ["is smaller than the page, wherever it is", { marginLeft: "20px" }, [300, 360]],
    ["goes over all of the page still", { marginLeft: "-9px", marginBottom: "5px" }, [660, 360]],
    ["has no place, only the numbers of one", { position: "static", left: "20px" }],
  ])("does not when it %s", (_, style, size) => {
    expect(bodyEffects(withStyle(style, size)).off).toBe(false);
  });

  it.each([
    { contain: "paint" },
    { contentVisibility: "auto" },
    { containerType: "size" },
    { containerType: "inline-size" },
  ])("leaves its background to it with $0", (style) => {
    expect(bodyEffects(withStyle(style)).contained).toBe(true);
    expect(rootEffects(withStyle(style)).background).toBe(true);
  });

  it("does not for a container that has no containment", () => {
    const style = withStyle({ containerType: "scroll-state" });
    expect(bodyEffects(style).contained).toBe(false);
  });

  it("is nothing for one that code took out of the page", () => {
    const style = Object.fromEntries(Object.keys(NONE).map((name) => [name, ""]));
    const effects = bodyEffects(withStyle(style, [0, 0]));
    expect(effects).toMatchObject({ opacity: 1, any: false, contained: false });
  });

  it("has nothing left of what is too faint to see", () => {
    expect(bodyEffects(withStyle({ opacity: "5.55112e-17" })).opacity).toBe(0);
    expect(bodyEffects(withStyle({ opacity: "0.004" })).opacity).toBe(0.004);
  });
});

describe("what <html> does to itself", () => {
  it("is nothing on most pages", () => {
    expect(rootEffects(withStyle({}))).toEqual({
      background: false,
      opacity: 1,
      filter: undefined,
      loses: false,
    });
  });

  it("can have the background of the page", () => {
    expect(rootEffects(withStyle({ backgroundColor: "rgb(255, 0, 0)" })).background).toBe(true);
    expect(rootEffects(withStyle({ backgroundImage: "url(sky.png)" })).background).toBe(true);
  });

  it("makes lengths in a filter as long as the picture has them, and leaves the rest", () => {
    const { filter } = rootEffects(
      withStyle({
        filter: "blur(20px) brightness(1.5) drop-shadow(rgb(1, 2, 3) -4px 0.5px 1e-3px)",
      }),
    );
    expect(filter?.(2)).toBe(
      "blur(40px) brightness(1.5) drop-shadow(rgb(1, 2, 3) -8px 1px 0.002px)",
    );
  });

  it("does not go over the picture for a blur that is at nothing", () => {
    expect(rootEffects(withStyle({ filter: "blur(0px)" })).filter).toBeUndefined();
  });

  it.each([
    { transform: "matrix(2, 0, 0, 2, 0, 0)" },
    { translate: "0px 1px" },
    { rotate: "9deg" },
    { rotate: "x 9deg" },
    { scale: "11" },
    { scale: "1 0.5" },
    { clipPath: "circle(20%)" },
    { maskImage: "linear-gradient(rgb(0, 0, 0), rgba(0, 0, 0, 0))" },
    { filter: 'url("#warm")' },
  ])("loses $0", (style) => {
    const { loses, filter } = rootEffects(withStyle(style));
    expect(loses).toBe(true);
    expect(filter).toBeUndefined();
  });

  it.each([
    { transform: "matrix(1, 0, 0, 1, 0, 0)" },
    { translate: "0px 0px" },
    { rotate: "0deg" },
    { rotate: "x 0deg" },
    { scale: "1 1" },
    { clipPath: "inset(0%)" },
  ])("loses nothing of $0, which does nothing", (style) => {
    expect(rootEffects(withStyle(style)).loses).toBe(false);
  });
});
