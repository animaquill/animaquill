import { createProject, writeProject } from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import { loadFixture } from "../../../schema/scripts/fixture.ts";
import { ProjectStore } from "../store.ts";
import { contentOfTimeline, stretchProblems } from "./stretches.ts";

/** A project of ten seconds with clips of a color at the times given. */
function withClips(...ranges: readonly (readonly [start: string, duration: string])[]) {
  const files = writeProject(createProject({ name: "长度" }));
  const path = "timelines/main/timeline.json";
  const timeline = JSON.parse(files.get(path) as string) as {
    sections: { duration: string }[];
    tracks: { clips: unknown[] }[];
  };
  timeline.sections = timeline.sections.map((section) => ({ ...section, duration: "10" }));
  (timeline.tracks[0] as { clips: unknown[] }).clips = ranges.map(([start, duration], index) => ({
    id: `clip_${index}`,
    start,
    duration,
    source: { kind: "color", color: "#123456" },
  }));
  files.set(path, JSON.stringify(timeline));
  const { store } = ProjectStore.open(files);
  if (!store) throw new Error("the project did not open");
  return store;
}

describe("where a timeline has nothing to see", () => {
  it("is told with where the content ends, and what takes the end away", () => {
    const store = withClips(["0", "1.8"]);
    const [tail, ...rest] = stretchProblems(store.getState(), "main");
    expect(rest).toEqual([]);
    expect(tail).toMatchObject({
      code: "tail-empty",
      params: { end: "1.8", length: "10", empty: "8.2" },
      fix: { type: "section.update" },
    });
    const done = store.execute(tail?.fix as never);
    expect(done.ok).toBe(true);
    expect(stretchProblems(store.getState(), "main")).toEqual([]);
    expect(contentOfTimeline(store.getState(), "main")?.length).toBe(1.8);
  });

  it("is told between clips and before the first, not where they meet or overlap", () => {
    const codes = (...ranges: (readonly [string, string])[]) =>
      stretchProblems(withClips(...ranges).getState(), "main").map(({ code, params }) => [
        code,
        params["from"],
        params["to"],
      ]);
    expect(codes(["0", "4"], ["6", "4"])).toEqual([["gap-empty", "4", "6"]]);
    expect(codes(["2", "8"])).toEqual([["gap-empty", "0", "2"]]);
    expect(codes(["0", "5"], ["5", "5"])).toEqual([]);
    // A frame is a cut that is a little off, or meant.
    expect(codes(["0", "4.95"], ["5", "5"])).toEqual([]);
  });

  it("is not told where a clip is that this version cannot show, which the sample has", () => {
    const { store } = ProjectStore.open(loadFixture("v1"));
    if (!store) throw new Error("the sample did not open");
    expect(stretchProblems(store.getState(), "main")).toEqual([]);
  });

  it("is not told of an empty timeline, which is not finished yet", () => {
    expect(stretchProblems(withClips().getState(), "main")).toEqual([]);
  });
});
