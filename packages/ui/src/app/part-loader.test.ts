import { describe, expect, it, vi } from "vitest";
import { PartLoader } from "./part-loader.ts";

describe("a part of the page that loads on its own", () => {
  it("loads once, however often it is wanted", async () => {
    const load = vi.fn(async () => "part");
    const loader = new PartLoader(load);
    expect(loader.getSnapshot().kind).toBe("waiting");
    void loader.want();
    // Whoever asks while it is on its way waits for it too.
    await loader.want();
    await loader.want();
    expect(loader.getSnapshot()).toEqual({ kind: "here", part: "part" });
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("is missing without a network, and comes the next time it is wanted", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    let online = false;
    const loader = new PartLoader(async () => {
      if (!online) throw new TypeError("Failed to fetch dynamically imported module");
      return "part";
    });
    const seen: string[] = [];
    loader.subscribe(() => seen.push(loader.getSnapshot().kind));
    await loader.want();
    expect(loader.getSnapshot().kind).toBe("missing");
    online = true;
    await loader.want();
    expect(seen).toEqual(["missing", "waiting", "here"]);
  });
});
