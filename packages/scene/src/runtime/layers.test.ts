import { describe, expect, it } from "vitest";
import { movesFor, placeCanvases, type Effort, type Painted } from "./layers.ts";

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

describe("what has to move for canvases that are stacking contexts", () => {
  const moves = (elements: readonly Named[], covers: readonly string[], apart = "") => {
    const named = (name: string) => elements.find((one) => one.name === name) as Named;
    const canvases = elements.filter(({ name }) => name.startsWith("canvas"));
    const found = movesFor(
      new Map(canvases.map((canvas) => [canvas, covers.map(named)])),
      elements,
      (one, other) => ![one.name, other.name].includes(apart),
      { once: 100, left: 100 },
    );
    const names = (those: ReadonlySet<Named>) => [...those].map(({ name }) => name);
    return found && { lifted: names(found.lifted), up: names(found.up) };
  };
  const none = { lifted: [], up: [] };
  const movable = { ...positioned, movable: true } as const;

  it("is nothing when the order stays the same", () => {
    expect(moves([part("canvas", positioned), part("title", positioned)], ["title"])).toEqual(none);
    expect(moves([part("canvas"), part("title", positioned)], ["title"])).toEqual(none);
    expect(moves([part("title", { z: 1 }), part("canvas")], ["title"])).toEqual(none);
  });

  it("is what is in the flow after it", () => {
    const page = [part("card"), part("canvas"), part("title"), part("footer")];
    expect(moves(page, ["title"], "footer")).toEqual({ lifted: ["title"], up: [] });
  });

  it("is a title as a whole, and not each letter of it", () => {
    const title = part("title", { shows: false });
    const letters = ["a", "b", "c"].map((name) => part(name, { parent: title }));
    const page = [part("canvas"), title, ...letters];
    expect(moves(page, ["a", "b", "c"])).toEqual({ lifted: ["title"], up: [] });
    const word = part("word", { ...positioned, parent: title });
    expect(moves([...page, word], ["a", "word"])).toEqual({ lifted: ["title"], up: [] });
  });

  it("is only a part of that when the rest was below something else", () => {
    const text = part("text", { shows: false });
    const first = part("first", { parent: text });
    const page = [part("badge", positioned), part("canvas"), text, first];
    expect(moves(page, ["first"], "badge")).toEqual({ lifted: ["text"], up: [] });
    expect(moves(page, ["first"])).toBeUndefined();
  });

  it("goes up when it comes before the canvas, with all that was over it", () => {
    const [title, badge] = [part("title", movable), part("badge", movable)];
    expect(moves([title, part("canvas")], ["title"])).toEqual({ lifted: [], up: ["title"] });
    expect(moves([title, part("canvas"), badge], ["title"])).toEqual({
      lifted: [],
      up: ["title", "badge"],
    });
    expect(moves([title, part("canvas"), badge], ["title"], "badge")?.up).toEqual(["title"]);
    expect(moves([badge, part("canvas"), part("title")], ["title"])).toEqual({
      lifted: ["title"],
      up: ["badge"],
    });
    const inside = part("inside", { parent: title });
    expect(moves([title, inside, part("canvas")], ["inside"])?.up).toEqual(["title"]);
  });

  it("keeps canvases in order", () => {
    const page = [part("canvas a", movable), part("canvas b"), part("title", movable)];
    expect(moves(page, ["title"])).toEqual({ lifted: [], up: ["canvas a", "title"] });
  });

  it("goes by what is a stacking context on this frame", () => {
    const page = [part("canvas"), part("title", { fades: true })];
    expect(moves(page, ["title"])).toEqual(none);
    expect(moves([part("canvas", { fades: true }), part("title")], ["title"])).toEqual(none);
  });

  it("is not possible without another order", () => {
    const badge = part("badge", positioned);
    expect(moves([badge, part("canvas"), part("title")], ["title"])).toBeUndefined();
    const title = part("title");
    const page = [part("canvas"), title, part("badge", { parent: title, z: -1 })];
    expect(moves(page, ["title"])).toBeUndefined();
    expect(moves([part("canvas"), part("title", { blends: true })], ["title"])).toBeUndefined();
  });

  it("does not look at each letter of a title for each other one", () => {
    let looks = 0;
    const title = part("title", { shows: false });
    const letters = Array.from({ length: 400 }, (_, index) => ({
      ...part(`letter ${index}`),
      get parent() {
        looks += 1;
        return title;
      },
    }));
    const page = [part("canvas"), title, ...letters];
    let compared = 0;
    const meet = () => {
      compared += 1;
      return true;
    };
    const effort = { once: 10_000, left: 10_000 };
    const found = movesFor(new Map([[page[0] as Named, letters]]), page, meet, effort);
    expect([...(found?.lifted ?? [])]).toEqual([title]);
    expect(looks).toBeLessThan(400 * 30);
    expect(compared).toBeLessThan(400 * 5);
  });

  it("gives up where hundreds would all change places with one another", () => {
    // The words of all cards are over the backgrounds of all cards. One by one, they no longer are.
    const lift = (count: number, effort: Effort) => {
      const cards = Array.from({ length: count }, (_, index) => {
        const card = part(`card ${index}`, { inline: false });
        return [card, part(`word ${index}`, { parent: card })];
      }).flat();
      const canvas = part("canvas", { inline: false });
      let compared = 0;
      const meet = () => {
        compared += 1;
        return false;
      };
      const found = movesFor(new Map([[canvas, cards]]), [canvas, ...cards], meet, effort);
      return { lifted: found?.lifted.size, compared };
    };
    const effort = { once: 5000, left: 20_000 };
    expect(lift(100, effort)).toEqual({ lifted: 100, compared: 4950 });
    // One that is too much takes nothing from the others.
    expect(lift(400, effort)).toEqual({ lifted: undefined, compared: 0 });
    expect(effort.left).toBe(20_000 - 4950);
    // Nor do all of them together go on for ever.
    for (let at = 0; at < 3; at += 1) expect(lift(100, effort).lifted).toBe(100);
    expect(lift(100, effort)).toEqual({ lifted: undefined, compared: 0 });
    expect(lift(10, effort).lifted).toBe(10);
  });
});
