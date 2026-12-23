import { describe, expect, it, vi } from "vitest";
import { LibraryState, placeOfResource } from "./library-state.ts";

const clip = "project:p1:asset:film";

describe("where people are in the assets tab", () => {
  it("knows where each resource is listed", () => {
    expect(placeOfResource(clip)).toEqual({ side: "project" });
    expect(placeOfResource("transition:built-in:fade:enter")).toEqual({
      side: "built-in",
      category: "transitions",
    });
    expect(placeOfResource("effect:built-in:blur")).toEqual({
      side: "built-in",
      category: "effects",
    });
    expect(placeOfResource("missing:asset:gone")).toBeUndefined();
  });

  it("shows something on the side it is on, chosen alone", () => {
    const library = new LibraryState();
    library.show("built-in", "effects");
    library.pick(new Set(["a", "b"]), "b");
    expect(library.reveal(clip)).toBe(true);
    expect(library.getSnapshot()).toMatchObject({ side: "project", selected: clip, revealed: 1 });
    expect([...library.getSnapshot().picked]).toEqual([clip]);
    // Shown again, the list goes to it again.
    library.reveal(clip);
    expect(library.getSnapshot().revealed).toBe(2);
    expect(library.reveal("missing:asset:gone")).toBe(false);
  });

  it("only tells when something changed", () => {
    const library = new LibraryState();
    library.select(clip);
    const heard = vi.fn();
    library.subscribe(heard);
    library.select(clip);
    library.inspect(undefined);
    expect(heard).not.toHaveBeenCalled();
    library.inspect(clip);
    expect(heard).toHaveBeenCalledOnce();
    library.forget();
    expect(library.getSnapshot()).toMatchObject({ selected: undefined, inspected: undefined });
  });
});
