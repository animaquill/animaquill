import { describe, expect, it, vi } from "vitest";
import { Emitter } from "../workbench/emitter.ts";
import { memoryWindow } from "../workbench/memory-library.ts";
import { appearWithCaptions } from "./appear.ts";

/** A timeline and a layout that only say what is there. */
function setup() {
  const [timelines, layouts] = [new Emitter(), new Emitter()];
  const stateOf = (kinds: readonly string[]) => ({
    tracks: Object.fromEntries(
      kinds.map((kind, index) => [`${index}`, { id: `${index}`, kind, order: `a${index}` }]),
    ),
    clips: {},
  });
  let state = stateOf(["video"]);
  let open: ReadonlySet<string> = new Set(["timeline", "keyframes"]);
  let layout = "edit";
  // As the real one: a snapshot is the same until something changed.
  let shown = { open, layout };
  const show = (...panels: readonly string[]) => {
    open = new Set(panels);
    shown = { open, layout };
    layouts.emit();
  };
  const addPanel = vi.fn((type: string) => show(...open, type));
  appearWithCaptions(
    { subscribe: timelines.subscribe, getSnapshot: () => ({ model: { state } }) } as never,
    { subscribe: layouts.subscribe, getSnapshot: () => shown, addPanel } as never,
    memoryWindow(),
  );
  return {
    addPanel,
    show,
    tracks(...kinds: readonly string[]) {
      state = stateOf(kinds);
      timelines.emit();
    },
    switchTo(next: string, ...panels: readonly string[]) {
      layout = next;
      show(...panels);
    },
    has: () => open.has("captions"),
  };
}

describe("the list of captions in the layout", () => {
  it("comes with the first track of captions", () => {
    const world = setup();
    expect(world.has()).toBe(false);
    world.tracks("caption", "video");
    expect(world.has()).toBe(true);
  });

  it("stays away once people closed it, until they open it", () => {
    const world = setup();
    world.tracks("caption", "video");
    world.show("timeline", "keyframes");
    world.tracks("caption", "caption", "video");
    expect(world.has()).toBe(false);
    world.show("timeline", "keyframes", "captions");
    world.switchTo("motion", "timeline", "preview");
    expect(world.has()).toBe(true);
  });

  it("comes in another layout too, which people did not close it in", () => {
    const world = setup();
    world.tracks("caption", "video");
    world.switchTo("motion", "timeline", "preview");
    expect(world.addPanel).toHaveBeenCalledTimes(2);
    expect(world.has()).toBe(true);
  });
});
