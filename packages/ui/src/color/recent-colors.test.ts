import { describe, expect, it, vi } from "vitest";
import { RECENT_LIMIT, RecentColors } from "./recent-colors.ts";

function setup(saved?: unknown) {
  const save = vi.fn(async (_key: string, _value: unknown) => {});
  let heard: ((value: unknown) => void) | undefined;
  const colors = new RecentColors({
    load: async () => saved,
    save,
    listen: (_key: string, listener: (value: unknown) => void) => {
      heard = listener;
      return () => {};
    },
  } as never);
  return { colors, save, hear: (value: unknown) => heard?.(value) };
}

describe("the colors used last", () => {
  it("has the latest first, each once, and as many as fit", () => {
    const { colors, save } = setup();
    colors.note("#ff0000");
    colors.note("#00ff00");
    colors.note("#FF0000");
    expect(colors.getColors()).toEqual(["#ff0000", "#00ff00"]);
    expect(save).toHaveBeenLastCalledWith("recentColors", {
      version: 1,
      colors: ["#ff0000", "#00ff00"],
    });
    for (let index = 0; index < 30; index += 1) colors.note(`#0000${10 + index}`);
    expect(colors.getColors()).toHaveLength(RECENT_LIMIT);
  });

  it("takes no note of what is no color, or of the same one again", () => {
    const { colors, save } = setup();
    colors.note("red-ish");
    colors.note("#ff0000");
    colors.note("#ff0000");
    expect(save).toHaveBeenCalledOnce();
  });

  it("comes back in the next window, and follows the others, whatever is saved", async () => {
    const { colors, hear } = setup({ version: 1, colors: ["#ff0000", 3, "?"] });
    await colors.load();
    expect(colors.getColors()).toEqual(["#ff0000"]);
    hear({ version: 1, colors: ["#00ff00"] });
    expect(colors.getColors()).toEqual(["#00ff00"]);
    hear({ version: 9 });
    expect(colors.getColors()).toEqual(["#00ff00"]);
  });
});
