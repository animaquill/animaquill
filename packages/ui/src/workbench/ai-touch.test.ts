import { ProjectStore, type ProjectState } from "@animaquill/core";
import { createProject } from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import { propertyAt, spanOf, touchedBy } from "./ai-touch.ts";

/**
 * What each call of AI is about, by its tool and its parameters: the clips, the files and the
 * elements of scenes it singles out, and nothing for what is about all of it or none of it.
 */

const SCENE = "opening";
const FILE = `scenes/${SCENE}/index.html`;

/** A video track v with a (0–4, scene s, twice on the timeline), b (4–8) and a text track t. */
function project(): ProjectState {
  const store = ProjectStore.create(createProject({ name: "涉及谁" }));
  const color = { kind: "color", color: "#112233" };
  const scene = { kind: "scene", scene: SCENE };
  const result = store.executeBatch(
    [
      {
        type: "scene.add",
        params: {
          id: SCENE,
          manifest: { name: "场景", entry: "index.html", runtime: 1 },
          files: { "index.html": "<p>场景</p>" },
        },
      },
      { type: "track.add", params: { timeline: "main", id: "v", kind: "video" } },
      { type: "track.add", params: { timeline: "main", id: "w", kind: "video" } },
      { type: "track.add", params: { timeline: "main", id: "s", kind: "audio" } },
      ...(
        [
          ["a", "v", "0", scene],
          ["b", "v", "4", color],
          ["c", "w", "0", color],
          ["d", "w", "8", scene],
        ] as const
      ).map(([id, track, start, source]) => ({
        type: "clip.add",
        params: { timeline: "main", track, id, start, duration: "4", source },
      })),
      { type: "marker.add", params: { timeline: "main", id: "m", time: "1", name: "点" } },
    ],
    { origin: "setup" },
  );
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  const state = store.getState();
  store.destroy();
  return state;
}

const state = project();
const VIEW = { timeline: "main", seconds: 5 };

/** What it is about in one line: `changing clip a, clip b@title`, or nothing. */
function said(tool: string, parameters: unknown, view = VIEW): string | undefined {
  const touch = touchedBy(tool, parameters, state, view);
  if (!touch) return undefined;
  const objects = touch.objects.map(({ kind, id }) => {
    const elements = touch.elements.get(id);
    return `${kind} ${id}${elements ? `@${elements.join("+")}` : ""}`;
  });
  return `${touch.how} ${objects.join(", ")}`;
}

const edit = (...operations: unknown[]) => ({ operations });
/** One operation that sets properties, each as a clip and a path. */
const set = (...edits: [clip: string, path: string][]) => ({
  op: "property.edit",
  timeline: "main",
  edits: edits.map(([clip, path]) => ({ owner: { clip }, path, op: "set", value: 1 })),
});

describe("what a call of AI is about", () => {
  it.each<[string, string, unknown, string | undefined]>([
    [
      "one clip moved",
      "aq_edit",
      edit({ op: "clip.move", clips: [{ clip: "a", start: "9" }] }),
      "changing clip a",
    ],
    [
      "several clips",
      "aq_edit",
      edit({ op: "clip.remove", clips: ["a", "b"] }),
      "changing clip a, clip b",
    ],
    ["a property", "aq_edit", edit(set(["a", "opacity"])), "changing clip a"],
    [
      "an element of a scene",
      "aq_edit",
      edit(set(["a", "element.title.x"])),
      "changing clip a@title",
    ],
    [
      "two elements",
      "aq_edit",
      edit(set(["a", "element.title.x"], ["a", "element.line.y"], ["a", "element.line.x"])),
      "changing clip a@title+line",
    ],
    [
      "an element, and the clip itself",
      "aq_edit",
      edit(set(["a", "element.title.x"]), set(["a", "opacity"])),
      "changing clip a",
    ],
    [
      "a dry run only looks",
      "aq_edit",
      { ...edit(set(["b", "opacity"])), dry_run: true },
      "looking clip b",
    ],
    ["a clip that is not there", "aq_edit", edit({ op: "clip.trim", clip: "gone" }), undefined],
    [
      "a clip that comes in, which is not on its track yet",
      "aq_edit",
      edit({ op: "clip.add", timeline: "main", track: "v", id: "n", start: "20", duration: "1" }),
      undefined,
    ],
    [
      "a clip to another track",
      "aq_edit",
      edit({ op: "clip.move", clips: [{ clip: "a", track: "w" }] }),
      "changing clip a",
    ],
    [
      "an edge between two",
      "aq_edit",
      edit({
        op: "clip.roll",
        edges: [
          { clip: "a", edge: "end" },
          { clip: "b", edge: "start" },
        ],
      }),
      "changing clip a, clip b",
    ],
    [
      "a transition between two",
      "aq_edit",
      edit({ op: "join.add", from: "a", to: "b" }),
      "changing clip a, clip b",
    ],
    [
      "an effect of a clip",
      "aq_edit",
      edit({ op: "effect.add", clip: "b", id: "e" }),
      "changing clip b",
    ],
    [
      "the sound of a track",
      "aq_edit",
      edit({ op: "property.edit", edits: [{ owner: { track: "s" }, path: "audio.volume" }] }),
      "changing track s",
    ],
    [
      "the master",
      "aq_edit",
      edit({ op: "property.edit", edits: [{ owner: { master: true }, path: "audio.volume" }] }),
      undefined,
    ],
    [
      "a scene",
      "aq_edit",
      edit({ op: "scene.update", scene: SCENE, changes: {} }),
      `changing scene ${SCENE}`,
    ],
    [
      "a marker",
      "aq_edit",
      edit({ op: "marker.update", marker: "m", timeline: "main" }),
      "changing marker m",
    ],
    [
      "a file taken away",
      "aq_edit",
      edit({ op: "file.remove", path: FILE }),
      `changing file ${FILE}`,
    ],
    ["no operations at all", "aq_edit", { operations: "all" }, undefined],
    ["parameters that are none", "aq_edit", "nonsense", undefined],
    ["a file written", "aq_file_write", { path: FILE, content: "" }, `changing file ${FILE}`],
    ["a file read", "aq_file_read", { path: FILE }, `looking file ${FILE}`],
    [
      "objects read",
      "aq_object_read",
      { ids: ["b", "gone", SCENE] },
      `looking clip b, scene ${SCENE}`,
    ],
    ["all of a timeline", "aq_timeline_read", { timeline: "main" }, undefined],
    [
      "a stretch of it",
      "aq_timeline_read",
      { timeline: "main", from: "4", to: "8" },
      "looking clip b",
    ],
    [
      "one track",
      "aq_timeline_read",
      { timeline: "main", tracks: ["w"] },
      "looking clip c, clip d",
    ],
    [
      "frames at a time",
      "aq_render_frames",
      { timeline: "main", times: ["1", 9] },
      "looking clip a, clip c, clip d",
    ],
    ["a frame at the playhead", "aq_render_frames", {}, "looking clip b"],
    [
      "frames of a stretch",
      "aq_render_frames",
      { range: { from: "5", to: "6" } },
      "looking clip b",
    ],
    ["the sound of a clip", "aq_audio_analyze", { clip: "b" }, "looking clip b"],
    ["the sound of all", "aq_audio_analyze", {}, undefined],
    ["a search", "aq_search", { query: "a" }, undefined],
    ["the guide", "aq_guide", { topic: "a" }, undefined],
    ["the state of the project", "aq_status", {}, undefined],
  ])("%s", (_, tool, parameters, expected) => {
    expect(said(tool, parameters)).toBe(expected);
  });

  it("goes by the timeline people look at where a call names none", () => {
    expect(said("aq_render_frames", {}, { timeline: "main", seconds: 9 })).toBe("looking clip d");
    expect(said("aq_render_frames", {}, { timeline: "gone", seconds: 9 })).toBeUndefined();
  });

  it("finds the property a path is, or is inside of", () => {
    const at = ["timelines", "main", "clips", "a", "properties", "opacity"];
    const place = { kind: "clip", id: "a", timeline: "main", property: "opacity" };
    expect(propertyAt(at)).toEqual(place);
    expect(propertyAt([...at, "keys", "k1"])).toEqual(place);
    expect(propertyAt(["timelines", "main", "tracks", "s", "properties", "audio.volume"])).toEqual({
      kind: "track",
      id: "s",
      timeline: "main",
      property: "audio.volume",
    });
    expect(propertyAt(["timelines", "main", "clips", "a", "start"])).toBeUndefined();
    expect(propertyAt(["scenes", "s"])).toBeUndefined();
  });

  it("says no span for a clip whose file has none", () => {
    const { a } = state.timelines["main"]!.clips;
    expect(spanOf(a!)).toEqual({ from: 0, to: 4 });
    expect(spanOf({ ...a!, start: "soon" }).from).toBeNaN();
  });
});
