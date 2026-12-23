import { describe, expect, it } from "vitest";
import { builtinPanels } from "../panels/builtin.tsx";
import { sizesOf, type PanelArea, type PanelDefinition } from "../workbench/panels.ts";
import { placePanel, type PlacementGroup } from "./placement.ts";

const known = new Map(builtinPanels.map((panel) => [panel.type, panel]));
const sizes = (type: string) => {
  const panel = known.get(type);
  return panel ? sizesOf(panel) : [];
};

const panel = (type: string) => {
  const definition = known.get(type);
  if (!definition) throw new Error(type);
  const { area, beside, among } = definition;
  return { type, sizes: sizesOf(definition), area, beside, among };
};

/** Groups in the order given, all the same size and never used unless the test says otherwise. */
function groups(
  ...list: [id: string, panels: string[], more?: Partial<PlacementGroup>][]
): PlacementGroup[] {
  return list.map(([id, panels, more], order) => ({
    id,
    panels,
    used: undefined,
    width: 300,
    height: 300,
    order,
    ...more,
  }));
}

/** The default layout of the table: preview, files and assets, timeline and keyframes, properties and chat. */
const defaults = (used: Record<string, number> = {}) =>
  groups(
    ["G1", ["preview"], { used: used["G1"] }],
    ["G2", ["files", "assets"], { used: used["G2"] }],
    ["G3", ["timeline", "keyframes"], { used: used["G3"] }],
    ["G4", ["properties", "chat"], { used: used["G4"] }],
  );

const place = (type: string, layout: PlacementGroup[]) => placePanel(panel(type), layout, sizes);

describe("placing a panel", () => {
  it("1: what people pick from goes with the assets, whatever was used last", () => {
    for (const type of ["text", "transitions", "fades", "effects", "soundEffects"]) {
      expect(place(type, defaults({ G1: 30, G4: 20, G2: 10 })), type).toEqual({
        kind: "into",
        group: "G2",
      });
    }
    const layout = groups(["G2", ["assets"]], ["G1", ["preview"]], ["G4", ["properties"]]);
    expect(place("files", layout)).toEqual({ kind: "into", group: "G2" });
  });

  it("1b: without the assets, it goes where another list is, and never over the preview", () => {
    const layout = groups(
      ["G1", ["preview"], { used: 30 }],
      ["G2", ["effects"], { used: 10 }],
      ["G4", ["properties"], { used: 20 }],
    );
    expect(place("transitions", layout)).toEqual({ kind: "into", group: "G2" });
    const without = groups(["G1", ["preview"]], ["G4", ["properties"]]);
    expect(place("transitions", without)).toEqual({ kind: "new", area: "left" });
  });

  it("2: the mixer goes to the tall group used last, the chat's", () => {
    expect(place("mixer", defaults({ G4: 20, G2: 10 }))).toEqual({ kind: "into", group: "G4" });
  });

  it("3: the mixer goes to the tall group used last, the assets'", () => {
    expect(place("mixer", defaults({ G2: 20, G4: 10 }))).toEqual({ kind: "into", group: "G2" });
  });

  it("4: problems, wide and tall, go to a tall group before a wide one", () => {
    expect(place("problems", defaults({ G4: 5 }))).toEqual({ kind: "into", group: "G4" });
    expect(place("problems", defaults({ G2: 5 }))).toEqual({ kind: "into", group: "G2" });
    expect(place("problems", defaults({ G3: 50, G2: 5 }))).toEqual({ kind: "into", group: "G2" });
  });

  it("5: performance goes to the only wide group", () => {
    expect(place("performance", defaults())).toEqual({ kind: "into", group: "G3" });
  });

  it("6: without a large group, transitions go to the tall group used last", () => {
    const layout = (left: number, right: number) =>
      groups(
        ["G2", ["files"], { used: left }],
        ["G3", ["timeline"]],
        ["G4", ["properties"], { used: right }],
      );
    expect(place("mixer", layout(1, 2))).toEqual({ kind: "into", group: "G4" });
    expect(place("mixer", layout(2, 1))).toEqual({ kind: "into", group: "G2" });
  });

  it("6b: fades are made for the same room as transitions, and go next to them", () => {
    expect(sizes("fades")).toEqual(sizes("transitions"));
    const layout = groups(
      ["G2", ["files", "transitions"], { used: 1 }],
      ["G3", ["timeline"]],
      ["G4", ["properties"], { used: 2 }],
    );
    expect(place("fades", layout)).toEqual({ kind: "into", group: "G2" });
    // Without it, where transitions would go.
    const without = (left: number, right: number) =>
      groups(
        ["G2", ["files"], { used: left }],
        ["G3", ["timeline"]],
        ["G4", ["properties"], { used: right }],
      );
    expect(place("fades", without(1, 2))).toEqual(place("transitions", without(1, 2)));
    expect(place("fades", without(2, 1))).toEqual(place("transitions", without(2, 1)));
  });

  it("7: without a wide group, the timeline opens a new group below", () => {
    const layout = groups(["G1", ["preview"]], ["G2", ["files"]], ["G4", ["properties"]]);
    expect(place("timeline", layout)).toEqual({ kind: "new", area: "bottom" });
  });

  it("8: assets do not cover the preview, also where it shares its group with the chat", () => {
    const layout = groups(["G5", ["preview", "chat"]], ["G2", ["files"]]);
    expect(place("assets", layout)).toEqual({ kind: "into", group: "G2" });
  });

  it("9: the mixer goes to the group that is all tall, before the one that is half", () => {
    const layout = groups(["G5", ["preview", "chat"], { used: 10 }], ["G4", ["properties"]]);
    expect(place("mixer", layout)).toEqual({ kind: "into", group: "G4" });
  });

  it("10: between two large groups, the preview goes to the one used last", () => {
    const layout = groups(["G6", ["code"], { used: 1 }], ["G1", ["code"], { used: 2 }]);
    expect(place("preview", layout)).toEqual({ kind: "into", group: "G1" });
  });

  it("11: between two large groups nobody used, the preview goes to the larger one", () => {
    const layout = groups(
      ["G6", ["code"], { width: 280, height: 700 }],
      ["G1", ["code"], { width: 900, height: 500 }],
    );
    expect(place("preview", layout)).toEqual({ kind: "into", group: "G1" });
  });

  it("12: code opens in a column of its own next to the preview", () => {
    const layout = groups(["G1", ["preview"]], ["G2", ["files"]]);
    expect(place("code", layout)).toEqual({ kind: "beside", group: "G1" });
  });

  it("13: without the preview and a large group, code opens a new group in the middle", () => {
    const layout = groups(["G2", ["files"]], ["G3", ["timeline"]]);
    expect(place("code", layout)).toEqual({ kind: "new", area: "center" });
  });

  it("14: the chat behind properties stays where it is, and is switched to", () => {
    expect(place("chat", defaults())).toEqual({ kind: "there", group: "G4" });
  });

  it("15: an empty group is of no kind", () => {
    expect(place("preview", groups(["G0", []]))).toEqual({ kind: "new", area: "center" });
  });

  it("16: a panel of the host without sizes counts as tall on the right", () => {
    const hosted: Pick<PanelDefinition, "area" | "sizes"> = { area: "right" as PanelArea };
    const placed = { type: "hosted", sizes: sizesOf(hosted), area: hosted.area };
    expect(placed.sizes).toEqual(["tall"]);
    const layout = groups(["G1", ["preview"]], ["G3", ["timeline"]], ["G4", ["properties"]]);
    expect(placePanel(placed, layout, sizes)).toEqual({ kind: "into", group: "G4" });
  });

  it("opens the middle again for the preview, and not among lists that can be large", () => {
    const lists = ["assets", "transitions", "effects"];
    expect(place("preview", groups(["A", lists], ["B", ["chat"]]))).toEqual({
      kind: "new",
      area: "center",
    });
    expect(place("preview", groups(["A", lists], ["B", ["code"]]))).toEqual({
      kind: "into",
      group: "B",
    });
  });

  it("goes by shape only when nothing else decides, and by order after that", () => {
    const layout = groups(["A", ["files"], { height: 400 }], ["B", ["chat"], { height: 400 }]);
    expect(place("mixer", layout)).toEqual({ kind: "into", group: "A" });
  });
});

describe("sizes of the panels", () => {
  it("every panel that comes with the editor says what room it is made for", () => {
    for (const definition of builtinPanels) {
      expect(definition.sizes?.length, definition.type).toBeGreaterThan(0);
    }
    expect(builtinPanels.map((definition) => definition.type).toSorted()).toEqual(
      [
        "assets",
        "captions",
        "chat",
        "code",
        "effects",
        "exports",
        "fades",
        "files",
        "keyframes",
        "mixer",
        "performance",
        "preview",
        "problems",
        "properties",
        "soundEffects",
        "text",
        "timeline",
        "transitions",
      ].toSorted(),
    );
  });

  it("follow from the area when a panel says nothing", () => {
    expect(sizesOf({ area: "center" })).toEqual(["large"]);
    expect(sizesOf({ area: "left" })).toEqual(["tall"]);
    expect(sizesOf({ area: "bottom" })).toEqual(["wide"]);
    expect(sizesOf({ area: "bottom", sizes: [] })).toEqual(["wide"]);
  });
});
