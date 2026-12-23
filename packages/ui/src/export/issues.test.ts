import { ProjectStore, orderedTracks, withId, type ProjectProblem } from "@animaquill/core";
import { createProject } from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import { problemsIn } from "./issues.ts";

/** What the preview saw go wrong with the code of a scene, as far as it is in the export. */

const FORMAT = { id: "wide", name: "横屏", width: 640, height: 360, fps: "30" };

/** A scene shown twice, from 2 to 4 and from 10 to 12, and one that nothing shows. */
function project() {
  const store = ProjectStore.create(createProject({ name: "片子", format: FORMAT }));
  const run = (type: string, params: object) => {
    const done = store.execute({ type, params } as never);
    if (!done.ok) throw new Error(done.error.code);
  };
  const track = orderedTracks(store.getState().timelines["main"] as never).find(
    ({ kind }) => kind === "video",
  )?.id;
  for (const id of ["title", "unused"]) {
    const manifest = { name: id, entry: "index.html", runtime: 1 };
    run("scene.add", { id, manifest, files: { "index.html": "<h1></h1>" } });
  }
  for (const [id, start] of [
    ["a", "2"],
    ["b", "10"],
  ]) {
    const source = { kind: "scene", scene: "title" };
    run("clip.add", { timeline: "main", track, id, start, duration: "2", source });
  }
  return store.getState();
}

const problem = (changes: Partial<ProjectProblem>) =>
  withId({
    source: "runtime",
    severity: "error",
    code: "scene-error",
    params: {},
    detail: "ReferenceError: x is not defined",
    subject: { kind: "scene", id: "title" },
    ...changes,
  } as Parameters<typeof withId>[0]);

describe("the problems an export runs into", () => {
  const state = project();
  const within = (from: number, to: number, ...problems: ProjectProblem[]) =>
    problemsIn(state, problems, { timeline: "main", part: "both", from, to });

  it("have the code of a scene that failed, wherever a clip of it is in the part", () => {
    const failed = problem({});
    expect(within(0, 20, failed)).toEqual([failed]);
    expect(within(11, 20, failed)).toEqual([failed]);
    expect(within(4, 10, failed)).toEqual([]);
    expect(within(0, 20, problem({ subject: { kind: "scene", id: "unused" } }))).toEqual([]);
  });

  it("have a file a scene cannot load, but not what most likely changes nothing", () => {
    const missing = problem({
      severity: "warning",
      code: "scene-loader",
      params: { code: "missing-file", target: "a.png" },
    });
    const slow = problem({
      severity: "warning",
      code: "scene-api",
      params: { code: "content-timeout" },
    });
    expect(within(0, 20, slow, missing)).toEqual([missing]);
  });

  it("have those of a clip as before", () => {
    const stopped = problem({
      code: "scene-stopped",
      subject: { kind: "clip", id: "a", timeline: "main" },
    });
    expect(within(0, 20, stopped)).toEqual([stopped]);
    expect(within(5, 20, stopped)).toEqual([]);
  });
});
