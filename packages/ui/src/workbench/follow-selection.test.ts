import { describe, expect, it } from "vitest";
import { followSelection } from "./follow-selection.ts";

function setup(active = "timeline") {
  const listeners = new Set<() => void>();
  const choices = new Set<() => void>();
  let selection: ReadonlySet<string> = new Set();
  let showing = "assets";
  const layout = {
    active,
    folded: false,
    getSnapshot: () => ({ active: layout.active, visible: new Set([showing]) }) as never,
    swapPanel(type: string) {
      if (layout.folded || showing === type) return undefined;
      const shown = showing;
      showing = type;
      return shown;
    },
  };
  followSelection(
    {
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      subscribeChoices: (listener) => {
        choices.add(listener);
        return () => choices.delete(listener);
      },
      getSnapshot: () => ({ selection }),
    },
    layout,
    (run) => run(),
  );
  return {
    layout,
    select: (...clips: string[]) => {
      selection = new Set(clips);
      for (const listener of listeners) listener();
    },
    /** A click on what is selected already. */
    click: () => {
      for (const listener of choices) listener();
    },
    show: (type: string) => (showing = type),
    showing: () => showing,
  };
}

describe("a clip people pick", () => {
  it("brings up the properties, and picking nothing brings back what was there", () => {
    const { select, showing } = setup();
    select("a");
    expect(showing()).toBe("properties");
    select("b");
    expect(showing()).toBe("properties");
    select();
    expect(showing()).toBe("assets");
  });

  it("leaves what people went to meanwhile", () => {
    const { select, show, showing } = setup();
    select("a");
    show("transitions");
    select();
    expect(showing()).toBe("transitions");
  });

  it("does not take the assets away while people are at them", () => {
    const { layout, select, showing } = setup("assets");
    select("a");
    expect(showing()).toBe("assets");
    layout.active = "timeline";
    select("a");
    expect(showing()).toBe("assets");
    select("a", "b");
    expect(showing()).toBe("properties");
  });

  it("brings them up for a clip that came in selected, once people click it", () => {
    const { layout, select, click, showing } = setup("assets");
    select("a");
    click();
    expect(showing()).toBe("assets");
    layout.active = "timeline";
    click();
    expect(showing()).toBe("properties");
    select();
    expect(showing()).toBe("assets");
    click();
    expect(showing()).toBe("assets");
  });

  it("opens nothing that is folded up", () => {
    const { layout, select, showing } = setup();
    layout.folded = true;
    select("a");
    select();
    expect(showing()).toBe("assets");
  });
});
