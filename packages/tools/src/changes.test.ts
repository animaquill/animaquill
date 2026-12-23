import { ProjectStore, aiTask, type CommandCall } from "@animaquill/core";
import { describe, expect, it } from "vitest";
import { describeChanges } from "./changes.ts";
import { openSample } from "./test-support.ts";

/** What tools say of a change: which new clips are pieces of ones that were there. */

const AI = aiTask("t");

function changed(store: ProjectStore, ...calls: readonly CommandCall[]) {
  const before = store.getState();
  const result = store.executeBatch(calls, { origin: AI });
  if (!result.ok) throw new Error(result.error.code);
  return describeChanges(
    before,
    store.getState(),
    result.patches.map(({ path }) => path),
  );
}

const clipsIn = (changes: ReturnType<typeof changed>) =>
  changes
    .filter(({ kind }) => kind === "clip")
    .map(({ id, change, cutFrom }) => ({ id, change, cutFrom }));

const split = (clip: string, at: string, piece: string): CommandCall => ({
  type: "clip.split",
  params: { timeline: "main", clip, at, piece },
});

describe("a cut", () => {
  it("names the clip that each piece comes from", () => {
    const store = openSample();
    const { start, duration } = store.getState().timelines["main"]!.clips["clip_title"]!;
    const at = (share: number) => String(Number(start) + Number(duration) * share);
    expect(clipsIn(changed(store, split("clip_title", at(0.5), "piece")))).toEqual([
      { id: "piece", change: "added", cutFrom: "clip_title" },
      { id: "clip_title", change: "changed", cutFrom: undefined },
    ]);
  });

  it("is not what a clip put on the same track is, nor a copy somewhere else", () => {
    const store = openSample();
    const clip = store.getState().timelines["main"]!.clips["clip_title"]!;
    const end = Number(clip.start) + Number(clip.duration);
    const changes = changed(
      store,
      { type: "clip.trim", params: { timeline: "main", clip: "clip_title", end: String(end - 1) } },
      {
        type: "clip.add",
        params: {
          timeline: "main",
          track: clip.track,
          id: "other",
          start: String(end - 0.5),
          duration: "0.25",
          source: { kind: "color", color: "#ff0000" },
        },
      },
    );
    expect(clipsIn(changes).find(({ id }) => id === "other")).toEqual({
      id: "other",
      change: "added",
      cutFrom: undefined,
    });
  });
});
