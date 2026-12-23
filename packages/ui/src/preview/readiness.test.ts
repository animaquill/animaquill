import type { ClipState, ProjectState, TimelineState } from "@animaquill/core";
import type { PlayedSecond, SceneStatus } from "@animaquill/render";
import { describe, expect, it } from "vitest";
import type { MissingFile } from "../resources/missing-files.ts";
import { buildModel, type TimelineModel } from "../timeline/model.ts";
import { Readiness } from "./readiness.ts";

const clip = (
  id: string,
  start: number,
  duration: number,
  source: unknown,
  more: Partial<ClipState> = {},
): ClipState => ({
  id,
  track: "v1",
  start: String(start),
  duration: String(duration),
  source: source as ClipState["source"],
  ...more,
});

const SKY = clip("sky", 0, 20, { kind: "video", media: { asset: "a_sky" } });
const STAR = clip("star", 0, 20, { kind: "scene", scene: "star-sky" }, { track: "v2" });
const TEXT = clip("text", 0, 20, { kind: "color", color: "#ffffff" }, { track: "v2" });

function projectWith(clips: readonly ClipState[], code = "v1"): ProjectState {
  const timeline: TimelineState = {
    name: "主线",
    sections: { s: { id: "s", duration: "20", order: 0 } },
    tracks: {
      v1: { id: "v1", kind: "video", order: 0 },
      v2: { id: "v2", kind: "video", order: 1 },
      a1: { id: "a1", kind: "audio", order: 2 },
    },
    clips: Object.fromEntries(clips.map((each) => [each.id, each])),
    markers: {},
    overrides: {},
  } as unknown as TimelineState;
  return {
    timelines: { main: timeline },
    assets: {
      a_sky: { id: "a_sky", kind: "video", path: "assets/sky-4k.mp4", hash: "sha256-sky" },
      a_song: { id: "a_song", kind: "audio", path: "assets/song.mp3", hash: "sha256-song" },
    },
    manifest: { formats: [{ id: "wide", name: "横屏", width: 1920, height: 1080, fps: "30" }] },
    scenes: { "star-sky": { id: "star-sky", name: "星空", entry: "index.html", runtime: 1 } },
    files: { "scenes/star-sky/index.html": code },
  } as unknown as ProjectState;
}

/** An editor with these clips on a timeline of 20 seconds, 30 frames a second. */
function editorWith(clips: readonly ClipState[]) {
  const now = {
    project: {} as object,
    state: projectWith(clips),
    model: undefined as unknown as TimelineModel,
    missing: new Map<string, MissingFile>(),
    standsIn: false,
    scale: 1,
    disturbed: false,
  };
  const build = () => {
    const timeline = now.state.timelines["main"] as TimelineState;
    now.model = buildModel("main", timeline, "30", 1, undefined, now.state);
  };
  build();
  const readiness = new Readiness({
    project: () => now.project,
    state: () => now.state,
    model: () => now.model,
    missing: () => now.missing,
    standsIn: () => now.standsIn,
    scale: () => now.scale,
    disturbed: () => now.disturbed,
  });
  return {
    readiness,
    now,
    change(changes: Partial<typeof now>) {
      Object.assign(now, changes);
      readiness.sync();
    },
    edit(next: readonly ClipState[], code?: string) {
      now.state = projectWith(next, code);
      build();
      readiness.sync();
    },
    /** The seconds from one to another play, as `each` says it went. */
    play(from: number, to: number, each: Partial<PlayedSecond> = {}) {
      for (let at = from; at < to; at += 1) {
        const second = { from: at, to: at + 1, judged: 1, due: 30, asked: 30, drawn: 30 };
        readiness.played({ ...second, slow: [], scenes: [], ...each });
      }
    },
    get stretches() {
      return readiness.getSnapshot().stretches;
    },
  };
}

const slowVideo = {
  drawn: 12,
  slow: [{ kind: "decode", layer: "sky", standIn: false, ms: 900 }],
} satisfies Partial<PlayedSecond>;
const slowScene = (drawn: number) => ({
  scenes: [{ layer: "star", drawn, wanted: 30, seconds: 1, behind: 3 }],
});

describe("what does not play well", () => {
  it("is nothing before anything played, nor where it played well", () => {
    const editor = editorWith([SKY, STAR]);
    expect(editor.stretches).toEqual([]);
    editor.play(0, 20, slowScene(30));
    expect(editor.stretches).toEqual([]);
    expect(editor.readiness.getSnapshot()).toEqual({ timeline: "main", stretches: [] });
  });

  it("is one stretch over the seconds in a row that dropped frames, with the video to blame", () => {
    const editor = editorWith([SKY, STAR]);
    editor.play(0, 12);
    editor.play(12, 18, slowVideo);
    editor.play(18, 20);
    expect(editor.stretches).toEqual([
      {
        kind: "dropped",
        from: 12,
        to: 18,
        frames: { drawn: 12, asked: 30 },
        causes: [{ kind: "decode", clip: "sky", asset: "a_sky", file: "sha256-sky" }],
      },
    ]);
  });

  it("names a scene that gives too few pictures, on average over the stretch", () => {
    const editor = editorWith([STAR]);
    editor.play(3, 4, slowScene(18));
    editor.play(4, 5, slowScene(22));
    expect(editor.stretches).toMatchObject([
      { from: 3, to: 5, causes: [{ kind: "scene", scene: "star-sky", drawn: 20, wanted: 30 }] },
    ]);
  });

  it("says how many pictures a second a scene gave also where it showed for a part of it", () => {
    const editor = editorWith([{ ...STAR, start: "2.7", duration: "10" }]);
    const part = { layer: "star", drawn: 3, wanted: 9, seconds: 0.3, behind: 3 };
    editor.play(2, 3, { scenes: [part] });
    expect(editor.stretches).toMatchObject([{ from: 2.7, to: 3, causes: [{ drawn: 10, wanted: 30 }] }]); // prettier-ignore
    // The whole second after it says more about both together.
    editor.play(3, 4, slowScene(23));
    expect(editor.stretches).toMatchObject([{ from: 2.7, to: 4, causes: [{ drawn: 20, wanted: 30 }] }]); // prettier-ignore
  });

  it("forgives up to a fifth: of the frames, and of the pictures of a scene", () => {
    const editor = editorWith([SKY, STAR]);
    editor.play(0, 5, { ...slowVideo, drawn: 24 });
    editor.play(5, 9, slowScene(24));
    expect(editor.stretches).toEqual([]);
    editor.play(0, 1, { ...slowVideo, drawn: 23 });
    expect(editor.stretches).toHaveLength(1);
  });

  it("blames only what is far behind where the whole computer was too busy", () => {
    const editor = editorWith([SKY, STAR]);
    // The editor itself got to ask for 8 or 17 frames of 30.
    editor.play(0, 1, { ...slowScene(22), asked: 8, drawn: 8 });
    editor.play(1, 2, { ...slowScene(22), asked: 17, drawn: 17 });
    editor.play(2, 4, { ...slowVideo, asked: 8, drawn: 5 });
    expect(editor.stretches).toEqual([]);
    editor.play(6, 7, { ...slowScene(11), asked: 8, drawn: 8 });
    editor.play(9, 10, { ...slowVideo, asked: 8, drawn: 1 });
    expect(editor.stretches).toMatchObject([
      { from: 6, to: 7, causes: [{ kind: "scene" }] },
      { from: 9, to: 10, causes: [{ kind: "decode" }] },
    ]);
  });

  it("keeps stretches with nothing in common apart, and those that share a cause together", () => {
    const editor = editorWith([SKY, STAR]);
    editor.play(0, 2, slowVideo);
    editor.play(2, 4, slowScene(10));
    editor.play(6, 7, slowVideo);
    editor.play(7, 8, { ...slowVideo, ...slowScene(10) });
    expect(editor.stretches.map(({ from, to, causes }) => [from, to, causes.length])).toEqual([
      [0, 2, 1],
      [2, 4, 1],
      [6, 8, 2],
    ]);
  });

  it("ends where the clip to blame does", () => {
    const editor = editorWith([{ ...STAR, start: "2.5", duration: "3" }]);
    editor.play(2, 6, slowScene(10));
    expect(editor.stretches).toMatchObject([{ from: 2.5, to: 5.5 }]);
  });

  it("blames no clip when none took most of the drawing", () => {
    const editor = editorWith([SKY, TEXT]);
    editor.play(0, 1, { drawn: 10, slow: [{ kind: "draw", ms: 900 }] });
    editor.play(1, 2, { drawn: 10 });
    expect(editor.stretches).toMatchObject([{ from: 0, to: 2, causes: [{ kind: "draw" }] }]);
  });

  it("is over once the same seconds play well", () => {
    const editor = editorWith([SKY]);
    editor.play(4, 6, slowVideo);
    editor.play(4, 5);
    expect(editor.stretches).toMatchObject([{ from: 5, to: 6 }]);
    editor.play(5, 6);
    expect(editor.stretches).toEqual([]);
  });

  it("stays when a second played of which nothing can be said, as the first after a start", () => {
    const editor = editorWith([SKY]);
    editor.play(4, 5, slowVideo);
    editor.play(4, 5, { judged: 0, asked: 0, drawn: 0 });
    expect(editor.stretches).toHaveLength(1);
  });

  it("is not taken from a second in which the preview showed something else", () => {
    const editor = editorWith([SKY]);
    editor.change({ disturbed: true });
    editor.play(4, 5, slowVideo);
    // It was so for a part of this one.
    editor.change({ disturbed: false });
    editor.play(5, 6, slowVideo);
    expect(editor.stretches).toMatchObject([]);
    editor.play(6, 7, slowVideo);
    expect(editor.stretches).toMatchObject([{ from: 6, to: 7 }]);
  });
});

describe("what is known of a second", () => {
  it("goes when a clip to blame changes, and stays when another one does, or its name", () => {
    const editor = editorWith([SKY, TEXT]);
    editor.play(4, 6, slowVideo);
    editor.edit([SKY, { ...TEXT, duration: "5" }]);
    editor.edit([{ ...SKY, name: "天空" }, TEXT]);
    expect(editor.stretches).toHaveLength(1);
    editor.edit([{ ...SKY, offset: "1" }, TEXT]);
    expect(editor.stretches).toEqual([]);
  });

  it("goes when the code of the scene to blame changes", () => {
    const editor = editorWith([STAR]);
    editor.play(4, 6, slowScene(10));
    editor.edit([STAR], "v2");
    expect(editor.stretches).toEqual([]);
  });

  it("goes when any clip there changes and none was to blame", () => {
    const editor = editorWith([SKY, TEXT]);
    editor.play(4, 6, { drawn: 10 });
    editor.edit([SKY]);
    expect(editor.stretches).toEqual([]);
  });

  it("goes when a proxy plays for the video, whatever the size of the picture", () => {
    const editor = editorWith([SKY]);
    editor.play(4, 6, slowVideo);
    editor.change({ scale: 0.5 });
    expect(editor.stretches).toHaveLength(1);
    editor.change({ standsIn: true });
    expect(editor.stretches).toEqual([]);
    // Said late, of a frame of the video itself that was still on its way.
    editor.play(4, 6, slowVideo);
    expect(editor.stretches).toEqual([]);
  });

  it("goes when a proxy plays where drawing was slow: it is less to draw as well", () => {
    for (const slow of [
      { kind: "draw", ms: 900 },
      { kind: "draw", layer: "sky", ms: 900 },
    ] as const) {
      const editor = editorWith([SKY]);
      editor.play(4, 6, { drawn: 10, slow: [slow] });
      expect(editor.stretches).toHaveLength(1);
      editor.change({ standsIn: true });
      expect(editor.stretches).toEqual([]);
    }
  });

  it("goes with a smaller picture where drawing was slow, and stays with a larger one", () => {
    const editor = editorWith([STAR]);
    editor.change({ scale: 0.5 });
    editor.play(4, 6, slowScene(10));
    editor.change({ scale: 1 });
    expect(editor.stretches).toHaveLength(1);
    editor.change({ scale: 0.25 });
    expect(editor.stretches).toEqual([]);
  });

  it("goes with another size of the picture", () => {
    const editor = editorWith([SKY]);
    editor.play(4, 6, slowVideo);
    const [format] = editor.now.state.manifest.formats;
    const small = { ...format, width: 640, height: 360 };
    editor.change({
      state: { ...editor.now.state, manifest: { formats: [small] } } as unknown as ProjectState,
    });
    expect(editor.stretches).toEqual([]);
  });

  it("goes with the project", () => {
    const editor = editorWith([SKY]);
    editor.play(4, 6, slowVideo);
    editor.readiness.cannotDecode("sha256-sky");
    editor.change({ project: {} });
    expect(editor.stretches).toEqual([]);
  });
});

describe("what cannot play", () => {
  const stopped: SceneStatus = { state: "stopped", reason: "failed", message: "x is not defined" };

  it("shows where a file is gone, until it is back", () => {
    const song = clip(
      "song",
      5,
      10,
      { kind: "audio", media: { asset: "a_song" } },
      { track: "a1" },
    );
    const editor = editorWith([{ ...SKY, duration: "4" }, song]);
    const gone = { asset: "a_song", path: "assets/song.mp3" };
    editor.change({ missing: new Map([["a_song", gone]]) });
    expect(editor.stretches).toEqual([
      {
        kind: "broken",
        from: 5,
        to: 15,
        causes: [{ kind: "missing", clip: "song", asset: "a_song" }],
      },
    ]);
    editor.change({ missing: new Map() });
    expect(editor.stretches).toEqual([]);
  });

  it("shows for a file that cannot be decoded, until it comes again", () => {
    const editor = editorWith([SKY]);
    editor.readiness.cannotDecode("sha256-sky");
    expect(editor.stretches).toMatchObject([
      { kind: "broken", from: 0, to: 20, causes: [{ kind: "undecodable" }] },
    ]);
    editor.readiness.restored("sha256-sky");
    expect(editor.stretches).toEqual([]);
  });

  it("shows for a scene that stopped, also out of its sight, until it runs or its code changes", () => {
    const editor = editorWith([STAR]);
    editor.readiness.scene("star", stopped);
    editor.readiness.scene("star", { state: "closed" });
    expect(editor.stretches).toMatchObject([
      { kind: "broken", causes: [{ kind: "stopped", scene: "star-sky", status: stopped }] },
    ]);
    editor.readiness.scene("star", { state: "ready" });
    expect(editor.stretches).toEqual([]);
    editor.readiness.scene("star", stopped);
    editor.edit([STAR], "v2");
    expect(editor.stretches).toEqual([]);
  });

  it("is not about hidden clips, nor about scenes where this browser runs none", () => {
    const editor = editorWith([{ ...STAR, hidden: true }]);
    editor.readiness.scene("star", stopped);
    expect(editor.stretches).toEqual([]);
    editor.edit([STAR]);
    editor.readiness.scene("star", { state: "stopped", reason: "no-origin" });
    expect(editor.stretches).toEqual([]);
  });

  it("takes in what dropped frames in the same place, which shows by itself past it", () => {
    const editor = editorWith([SKY, { ...STAR, start: "6", duration: "4" }]);
    editor.readiness.scene("star", stopped);
    editor.play(4, 12, slowVideo);
    expect(
      editor.stretches.map(({ kind, from, to, causes }) => [
        kind,
        from,
        to,
        causes.map((cause) => cause.kind).join(" "),
      ]),
    ).toEqual([
      ["dropped", 4, 6, "decode"],
      ["broken", 6, 10, "stopped decode"],
      ["dropped", 10, 12, "decode"],
    ]);
  });
});

describe("what nobody played yet", () => {
  it("is all of it at first, and then what is left between and after", () => {
    const editor = editorWith([SKY]);
    expect(editor.readiness.unplayed()).toEqual([{ from: 0, to: 20 }]);
    editor.play(0, 5);
    editor.play(8, 12, slowVideo);
    expect(editor.readiness.unplayed()).toEqual([
      { from: 5, to: 8 },
      { from: 12, to: 20 },
    ]);
    editor.play(5, 20);
    expect(editor.readiness.unplayed()).toEqual([]);
  });

  it("is what played before something came there: a new clip, one that shows again, one that moved", () => {
    const hidden = { ...STAR, start: "5", duration: "3", hidden: true };
    const later = [SKY, { ...hidden, hidden: false }];
    for (const before of [[SKY], [SKY, hidden], [SKY, { ...STAR, start: "12", duration: "3" }]]) {
      const editor = editorWith(before);
      editor.play(0, 20);
      expect(editor.readiness.unplayed()).toEqual([]);
      editor.edit(later);
      expect(editor.readiness.unplayed()[0]).toEqual({ from: 5, to: 8 });
      editor.play(5, 20);
      expect(editor.readiness.unplayed()).toEqual([]);
    }
  });

  it("is also where something new came to what drops frames, which stays to blame", () => {
    const editor = editorWith([SKY]);
    editor.play(0, 20, slowVideo);
    editor.edit([SKY, { ...STAR, start: "5", duration: "3" }]);
    expect(editor.stretches).toMatchObject([{ from: 0, to: 20 }]);
    expect(editor.readiness.unplayed()).toEqual([{ from: 5, to: 8 }]);
  });

  it("is around a cut whose transition changed", () => {
    const left = { ...SKY, duration: "10" };
    const right = clip("right", 10, 10, { kind: "video", media: { asset: "a_sky" } });
    const editor = editorWith([left, right]);
    editor.play(0, 20);
    const { state } = editor.now;
    const joins = {
      j: {
        track: "v1",
        from: "sky",
        to: "right",
        transition: { type: "dissolve", duration: "1", align: "center" },
      },
    };
    const main = { ...state.timelines["main"], joins } as unknown as TimelineState;
    const next = { ...state, timelines: { main } };
    editor.change({ state: next, model: buildModel("main", main, "30", 1, undefined, next) });
    expect(editor.readiness.unplayed()).toEqual([{ from: 0, to: 20 }]);
  });

  it("is not what played without telling anything, which is said by itself", () => {
    const editor = editorWith([SKY]);
    const nothing = { judged: 0, asked: 0, drawn: 0 };
    editor.play(0, 1, nothing);
    editor.play(1, 6);
    // Held up for a part of a second.
    editor.play(6, 7, { ...nothing, to: 6.3 });
    editor.play(7, 20);
    // A start in the middle of what is known takes nothing from it.
    editor.play(3, 4, nothing);
    expect(editor.readiness.facts()).toEqual({
      timeline: "main",
      stretches: [],
      unplayed: [{ from: 6.3, to: 7 }],
      unclear: [
        { from: 0, to: 1 },
        { from: 6, to: 6.3 },
      ],
    });
  });
});
