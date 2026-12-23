import { createProject } from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import { ProjectStore, USER, aiTask, type CommandCall } from "./store.ts";

const AI = aiTask("big");
const COUNT = 2000;

/** The fastest of several, each after a change that makes it work everything out again. */
function fastest(times: number, prepare: (index: number) => void, run: () => void): number {
  let best = Infinity;
  for (let index = 0; index < times; index++) {
    prepare(index);
    const started = performance.now();
    run();
    best = Math.min(best, performance.now() - started);
  }
  return best;
}

function open(): ProjectStore {
  const store = ProjectStore.create(createProject({ name: "大" }));
  const calls: CommandCall[] = [
    { type: "track.add", params: { timeline: "main", id: "v", kind: "video" } },
    ...Array.from({ length: COUNT }, (_, index) => ({
      type: "clip.add",
      params: {
        timeline: "main",
        track: "v",
        id: `c${index}`,
        start: String(index * 2),
        duration: "1",
        source: { kind: "color", color: "#000000" },
      },
    })),
    { type: "track.add", params: { timeline: "main", id: "w", kind: "video" } },
    {
      type: "clip.add",
      params: {
        timeline: "main",
        track: "w",
        id: "other",
        start: "0",
        duration: "1",
        source: { kind: "color", color: "#000000" },
      },
    },
  ];
  expect(store.executeBatch(calls, { origin: "setup" }).ok).toBe(true);
  return store;
}

const ids = Array.from({ length: COUNT }, (_, index) => `c${index}`);
const ROUNDS: Readonly<Record<string, CommandCall>> = {
  properties: {
    type: "property.edit",
    params: {
      timeline: "main",
      edits: ids.map((clip) => ({ owner: { clip }, path: "opacity", op: "set", value: 0.5 })),
    },
  },
  moves: {
    type: "clip.move",
    params: {
      timeline: "main",
      clips: ids.map((clip, index) => ({ clip, start: `${index * 2}.5` })),
    },
  },
  removals: { type: "clip.remove", params: { timeline: "main", clips: ids } },
};

describe("a task that did 2000 things", { timeout: 60_000 }, () => {
  it.each(Object.keys(ROUNDS))("lists its parts again within 20 ms after a change: %s", (name) => {
    const store = open();
    expect(store.executeBatch([ROUNDS[name] as CommandCall], { origin: AI }).ok).toBe(true);
    // Another clip of the same timeline, which is what people change meanwhile.
    const rename = (index: number) => {
      const changes = { name: `n${index}` };
      const params = { timeline: "main", clip: "other", changes };
      expect(store.execute({ type: "clip.update", params }).ok).toBe(true);
    };
    const took = fastest(30, rename, () => store.partsOf(AI));
    // Moving the last clip also made room for it at the end, which is a part of its own.
    expect(store.partsOf(AI).filter(({ follows }) => !follows)).toHaveLength(COUNT);
    expect(took).toBeLessThan(20);
  });

  it.each(Object.keys(ROUNDS))("lists its parts the first time without a pause: %s", (name) => {
    const store = open();
    expect(store.executeBatch([ROUNDS[name] as CommandCall], { origin: AI }).ok).toBe(true);
    // What each step says by itself is only worked out now, so this takes several times as long:
    // 30 to 170 ms on a busy server.
    expect(
      fastest(
        1,
        () => {},
        () => store.partsOf(AI),
      ),
    ).toBeLessThan(400);
  });

  it("says what came last at once, however much that was", () => {
    const store = open();
    store.executeBatch([ROUNDS["properties"] as CommandCall], { origin: AI });
    const took = fastest(
      5,
      () => {},
      () => {
        for (let index = 0; index < 1000; index++) store.latestToUndo([USER, AI]);
      },
    );
    expect(store.latestToUndo([USER, AI])?.changes).toHaveLength(COUNT);
    expect(took).toBeLessThan(5);
  });

  it("takes back one of them, and does it again, quickly", () => {
    const store = open();
    store.executeBatch([ROUNDS["moves"] as CommandCall], { origin: AI });
    const part = { kind: "clip", id: "c7", timeline: "main" } as const;
    const took = fastest(
      5,
      () => {},
      () => {
        expect(store.undoOriginPart(AI, part).ok).toBe(true);
        expect(store.redoOriginPart(AI, part).ok).toBe(true);
      },
    );
    expect(took).toBeLessThan(200);
  });
});
