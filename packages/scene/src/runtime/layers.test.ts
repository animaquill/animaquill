import { describe, expect, it } from "vitest";
import { placeCanvases, type Painted } from "./layers.ts";

interface Named extends Painted {
  readonly name: string;
}

type Options = Partial<Omit<Painted, "parent">> & { readonly parent?: Named };

const part = (name: string, options: Options = {}): Named => ({
  name,
  parent: undefined,
  z: undefined,
  raised: options.z !== undefined,
  closed: options.z !== undefined,
  shows: true,
  inline: true,
  ...options,
});

const positioned = { raised: true } as const;

/** Where the canvases of a page go: those named `canvas…`. */
function placed(elements: readonly Named[], back: readonly string[] = []) {
  const canvases = elements.filter(({ name }) => name.startsWith("canvas"));
  return placeCanvases(
    new Map(canvases.map((canvas) => [canvas, { back: back.includes(canvas.name) }])),
    elements,
  ).map((one) => ({
    canvas: one.canvas.name,
    back: one.back,
    covers: one.covers.map(({ name }) => name),
    ...(one.under.length > 0 && { under: one.under.map(({ name }) => name) }),
  }));
}

const isBack = (elements: readonly Named[]) => placed(elements)[0]?.back;

describe("where a canvas goes", () => {
  it("is below when all else is painted later", () => {
    expect(isBack([part("canvas", positioned), part("title", positioned)])).toBe(true);
    expect(isBack([part("canvas"), part("title", positioned)])).toBe(true);
    expect(isBack([part("title"), part("canvas", { z: -1 })])).toBe(true);
    expect(isBack([part("title", { z: 2 }), part("canvas", { z: 1 })])).toBe(true);
    expect(isBack([part("canvas")])).toBe(true);
  });

  it("is on top when all else is painted earlier, as a browser has it", () => {
    // What is positioned goes over what is not, whichever comes first.
    const page = [part("canvas", positioned), part("title")];
    expect(placed(page)).toEqual([{ canvas: "canvas", back: false, covers: [] }]);
    expect(placed([part("title", { z: 1 }), part("canvas", { z: 1 })])).toEqual([
      { canvas: "canvas", back: false, covers: [] },
    ]);
  });

  it("stays in its place in the flow with an `<svg>` that it is in", () => {
    const svg = part("svg", { whole: true, shows: false });
    const holder = part("holder", { parent: svg, whole: true, shows: false });
    const canvas = part("canvas", { parent: holder, ...positioned });
    const [before, after] = [part("before", { parent: svg }), part("after", { parent: svg })];
    expect(isBack([svg, holder, canvas, after])).toBe(true);
    expect(placed([svg, before, holder, canvas])).toEqual([
      { canvas: "canvas", back: false, covers: [] },
    ]);
    expect(placed([svg, before, holder, canvas, after])).toEqual([
      { canvas: "canvas", back: false, covers: ["after"] },
    ]);
    // What is positioned goes over all of it, whatever has a place of its own in there.
    expect(isBack([part("title", positioned), svg, holder, canvas])).toBe(true);
    expect(isBack([part("text"), svg, holder, canvas])).toBe(false);
  });

  it("names what it covers when it belongs in between", () => {
    const page = [part("card"), part("canvas", positioned), part("title", positioned)];
    expect(placed(page)).toEqual([{ canvas: "canvas", back: false, covers: ["title"] }]);
  });

  it("goes below when the page says so", () => {
    const page = [part("card"), part("canvas", positioned), part("title", positioned)];
    // What was below it is over it now, and can hide it.
    expect(placed(page, ["canvas"])).toEqual([
      { canvas: "canvas", back: true, covers: [], under: ["card"] },
    ]);
  });

  it("does not care about what is only there to hold others", () => {
    const wrapper = part("wrapper", { ...positioned, shows: false });
    const page = [wrapper, part("canvas", { parent: wrapper }), part("title", positioned)];
    expect(isBack(page)).toBe(true);
  });

  it("keeps what is in a stacking context in there", () => {
    const context = part("context", { z: 0, shows: false });
    const page = [context, part("canvas", { parent: context, z: 9 }), part("title", positioned)];
    expect(isBack(page)).toBe(true);
    // One that is only positioned holds nothing back.
    const holder = part("holder", { ...positioned, shows: false });
    const other = [holder, part("canvas", { parent: holder, z: 9 }), part("title", positioned)];
    expect(isBack(other)).toBe(false);
  });

  it("has the background of what it is in below it, and text in the flow by the order", () => {
    const card = part("card", { ...positioned, inline: false });
    expect(placed([card, part("canvas", { parent: card, z: -1 })])[0]?.back).toBe(true);
    const context = part("card", { z: 0 });
    expect(placed([context, part("canvas", { parent: context, z: -1 })])[0]?.back).toBe(false);
    expect(isBack([part("canvas"), part("panel", { inline: false })])).toBe(false);
  });

  it("puts several in the order they are painted in", () => {
    const page = [part("canvas a", { z: 2 }), part("canvas b", { z: 1 }), part("title", { z: 3 })];
    expect(placed(page).map(({ canvas }) => canvas)).toEqual(["canvas b", "canvas a"]);
  });
});
