import type { RenderPlan } from "@animaquill/core";
import { describe, expect, it } from "vitest";
import { ownTrouble, SceneTroubles } from "./scene-troubles.ts";

const layer = (id: string, start: number, end: number) => ({ id, start, end });
const plan = { layers: [layer("title", 2, 6), layer("end", 8, 12)] } as unknown as RenderPlan;
const failed = {
  kind: "error",
  message: "TypeError: x is null",
  file: "scenes/t/a.js",
  line: 12,
};

describe("what scenes run into while they are rendered", () => {
  it("counts from the moment it showed until the clip ends, once", () => {
    const troubles = new SceneTroubles({ from: 0, to: 10 });
    expect(troubles.note(plan, "title", failed, 3.2)).toBe(true);
    expect(troubles.note(plan, "title", failed, 3.3)).toBe(false);
    expect(troubles.issues).toEqual([
      {
        kind: "scene-error",
        from: 3.2,
        to: 6,
        text: "TypeError: x is null (scenes/t/a.js:12)",
        layer: "title",
      },
    ]);
  });

  it("starts where the clip does for a scene that loads ahead of it, and stays in the part", () => {
    const troubles = new SceneTroubles({ from: 0, to: 10 });
    troubles.note(plan, "end", { kind: "loader", code: "missing-file", target: "a.png" }, 7);
    expect(troubles.issues).toEqual([
      { kind: "scene-missing", from: 8, to: 10, text: "a.png", layer: "end" },
    ]);
    const before = new SceneTroubles({ from: 0, to: 2 });
    expect(before.note(plan, "title", failed, 1.9)).toBe(false);
  });

  it("leaves what most likely changes nothing, and layers nobody knows", () => {
    const troubles = new SceneTroubles({ from: 0, to: 10 });
    troubles.note(plan, "title", { kind: "api", code: "content-timeout" }, 3);
    troubles.note(plan, "title", { kind: "blocked", target: "https://example.com" }, 3);
    troubles.note(plan, "nobody", failed, 3);
    for (let count = 0; count < 100; count += 1) {
      troubles.note(plan, "title", { ...failed, line: count }, 3);
    }
    expect(troubles.issues).toHaveLength(20);
  });

  it("is checked as it comes out of the sandbox", () => {
    expect(ownTrouble(undefined)).toBeUndefined();
    expect(ownTrouble({ kind: 1 })).toBeUndefined();
    expect(ownTrouble({ ...failed, line: "12", message: {}, frame: 3 })).toEqual({
      kind: "error",
      file: "scenes/t/a.js",
    });
    expect(ownTrouble({ ...failed, message: "x".repeat(9999) })?.message).toHaveLength(300);
  });
});
