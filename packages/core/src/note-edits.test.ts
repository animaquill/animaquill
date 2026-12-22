import { createProject, writeProject } from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { areaOfNote, placeOfNote, type Note } from "./note-edits.ts";
import { replica, sync } from "./fuzz-support.ts";
import { ProjectStore, USER, aiTask, type CommandCall } from "./store.ts";

/** Notes: the four commands, and that a note stays with what it is about through every edit. */

const MAIN = "timelines/main/timeline.json";
const AI = aiTask("t_1");
const NOW = "2026-11-05T10:00:00.000Z";

const color = (id: string, start: string, duration: string, more: object = {}) => ({
  id,
  start,
  duration,
  source: { kind: "color", color: "#ff0000" },
  ...more,
});
const video = (id: string, start: string, duration: string, more: object = {}) => ({
  id,
  start,
  duration,
  source: { kind: "video", media: { asset: "file" } },
  ...more,
});
const note = (id: string, time: string, more: object = {}) => ({
  id,
  status: "pending",
  text: "改这里",
  timeline: "main",
  time,
  createdAt: NOW,
  ...more,
});
const on = (...clips: readonly string[]) => ({ targets: clips.map((clip) => ({ clip })) });

/** Twenty seconds: `a` from 0 to 6, `b` from 6 to 10 with an offset of 2, `c` from 12 to 16. */
function open(notes: readonly object[] = [], joins: readonly object[] = []): ProjectStore {
  const files = writeProject(createProject({ name: "批注" }));
  const timeline = JSON.parse(files.get(MAIN) as string);
  timeline.sections = [{ id: "s1", duration: "20" }];
  timeline.tracks = [
    {
      id: "V1",
      kind: "video",
      clips: [video("a", "0", "6"), video("b", "6", "4", { offset: "2" }), video("c", "12", "4")],
      ...(joins.length > 0 && { joins }),
    },
    { id: "V2", kind: "video", clips: [color("d", "1", "8")] },
  ];
  files.set(MAIN, JSON.stringify(timeline));
  files.set("notes.json", JSON.stringify({ notes }));
  const { store, problems } = ProjectStore.open(files);
  if (!store) throw new Error(JSON.stringify(problems));
  return store;
}

function success<R extends { readonly ok: boolean }>(result: R): Extract<R, { readonly ok: true }> {
  if (!result.ok) throw new Error(JSON.stringify(result));
  return result as Extract<R, { readonly ok: true }>;
}

const run = (store: ProjectStore, type: string, params: object, origin = USER) =>
  success(store.execute({ type, params } as CommandCall, { origin })).results[0] as any;
const failure = (store: ProjectStore, type: string, params: object, origin = USER) => {
  const result = store.execute({ type, params } as CommandCall, { origin });
  if (result.ok) throw new Error("it worked");
  return result.error;
};
const noteOf = (store: ProjectStore, id = "n"): Note => store.getState().notes![id]!;
/** What a note is on, and what the clock of it says. */
const at = (store: ProjectStore, id = "n") => {
  const { time, end, targets = [] } = noteOf(store, id);
  return `${targets.map(({ clip }) => clip).join("+") || "-"}@${time}${end ? `-${end}` : ""}`;
};
const onTimeline = (store: ProjectStore, id = "n") => {
  const place = placeOfNote(store.getState(), noteOf(store, id));
  return place && Number(place.time.n) / Number(place.time.d);
};

describe("note.add", () => {
  it("writes the moment on the clock of the first clip, and the area as fractions", () => {
    const store = open();
    const { id } = run(store, "note.add", {
      timeline: "main",
      time: "7",
      end: "8",
      text: "  标题大一点 ",
      targets: [{ clip: "b", object: "element.title" }, { clip: "d" }],
      area: { x: -960, y: -540, width: 960, height: 540 },
    });
    const { createdAt, ...written } = noteOf(store, id);
    expect(written).toEqual({
      id,
      status: "pending",
      text: "标题大一点",
      timeline: "main",
      time: "3",
      end: "4",
      format: store.getState().manifest.formats[0]!.id,
      targets: [{ clip: "b", path: "element.title" }, { clip: "d" }],
      marks: [{ type: "area", x: 0, y: 0, width: 0.5, height: 0.5 }],
    });
    expect(Date.parse(createdAt)).not.toBeNaN();
    expect(onTimeline(store, id)).toBe(7);
    expect(areaOfNote(store.getState(), noteOf(store, id))).toEqual({
      x: -960,
      y: -540,
      width: 960,
      height: 540,
    });
  });

  it("is about a moment of the timeline without clips, and says when AI wrote it", () => {
    const store = open();
    const { id } = run(store, "note.add", { timeline: "main", time: "12", text: "x" }, AI);
    expect(noteOf(store, id)).toMatchObject({ time: "12", by: "ai" });
    expect(noteOf(store, id)).not.toHaveProperty("targets");
  });

  it("keeps how people found an element that has no id, which AI cannot say", () => {
    const store = open();
    const params = {
      timeline: "main",
      time: "1",
      text: "x",
      targets: [{ clip: "a" }, { clip: "a", selector: "p:nth-of-type(2)", text: "字", name: "副" }],
    };
    const { id } = run(store, "note.add", params);
    expect(noteOf(store, id).targets?.[1]).toEqual({
      clip: "a",
      selector: "p:nth-of-type(2)",
      text: "字",
      name: "副",
    });
    expect(failure(store, "note.add", params, AI).code).toBe("user-only");
  });

  it("refuses what is not there and a moment that the clip is not on", () => {
    const store = open();
    const add = (more: object) =>
      failure(store, "note.add", { timeline: "main", time: "1", text: "x", ...more });
    expect(add({ timeline: "no" }).params).toEqual({ kind: "timeline", id: "no" });
    expect(add(on("no")).params).toEqual({ kind: "clip", id: "no" });
    expect(add({ format: "no" }).params).toEqual({ kind: "format", id: "no" });
    expect(add({ time: "21" }).params).toMatchObject({ rule: "time-outside" });
    expect(add({ end: "1" }).params).toMatchObject({ rule: "range-backwards" });
    expect(add({ end: "21" }).params).toMatchObject({ rule: "range-outside" });
    expect(add(on("b")).params).toEqual({
      rule: "note-outside",
      clip: "b",
      time: "1",
      from: "6",
      to: "10",
    });
    expect(add({ text: " " }).code).toBe("invalid-params");
    expect(add({ text: "x".repeat(2001) }).code).toBe("invalid-params");
    expect(add(on(...Array.from({ length: 9 }, () => "a"))).code).toBe("invalid-params");
  });

  it("takes a moment where a join still shows the clip, at the end of it", () => {
    const join = { id: "j", from: "a", to: "b", type: "fade", duration: "2" };
    const store = open([], [join]);
    const { id } = run(store, "note.add", { timeline: "main", time: "6.5", text: "x", ...on("a") });
    expect(at(store, id)).toBe("a@6");
    expect(
      failure(store, "note.add", { timeline: "main", time: "7.5", text: "x", ...on("a") }).params,
    ).toMatchObject({ rule: "note-outside", to: "7" });
  });
});

describe("note.answer", () => {
  it("leaves it for people to look at, with the task and what it says", () => {
    const store = open([note("n", "1")]);
    expect(run(store, "note.answer", { note: "n", reply: "改成 96" }, AI)).toBeUndefined();
    expect(noteOf(store)).toMatchObject({ status: "review", reply: "改成 96", task: AI });
    // Another answer is about this round: nothing of the last one stays.
    run(store, "note.answer", { note: "n" });
    expect(noteOf(store)).toEqual({ ...note("n", "1"), status: "review" });
  });

  it("refuses a note that is not there and one that people said is done", () => {
    const store = open([note("n", "1", { status: "done" })]);
    expect(failure(store, "note.answer", { note: "x" }, AI)).toMatchObject({ code: "not-found" });
    expect(failure(store, "note.answer", { note: "n" }, AI)).toMatchObject({
      code: "note-done",
      params: { note: "n" },
    });
    expect(failure(store, "note.answer", { note: "n", reply: "x".repeat(501) }).code).toBe(
      "invalid-params",
    );
  });

  it("goes with the rest of the task when that is taken back", () => {
    const store = open([note("n", "1", on("a"))]);
    run(store, "clip.setProperty", { timeline: "main", clip: "a", path: "opacity", value: 0 }, AI);
    run(store, "note.answer", { note: "n", reply: "好了" }, AI);
    success(store.undoOrigin(AI));
    expect(noteOf(store)).toEqual(note("n", "1", on("a")));
  });
});

describe("note.update and note.remove", () => {
  it("are of people only", () => {
    const store = open([note("n", "1")]);
    for (const [type, params] of [
      ["note.update", { note: "n", changes: { status: "done" } }],
      ["note.remove", { note: "n" }],
    ] as const) {
      expect(failure(store, type, params, AI).code).toBe("user-only");
      expect(failure(store, type, params, "nobody").code).toBe("user-only");
      expect(failure(store, type, { ...params, note: "x" })).toMatchObject({
        code: "not-found",
        params: { kind: "note", id: "x" },
      });
    }
    expect(noteOf(store)).toEqual(note("n", "1"));
  });

  it("change what is given, and leave the arrows and strokes where an area changes", () => {
    const arrow = { type: "arrow", from: [0, 0], to: [1, 1] };
    const store = open([note("n", "1", { marks: [arrow] })]);
    const area = { x: 0, y: 0, width: 960, height: 540 };
    run(store, "note.update", { note: "n", changes: { text: "新的", status: "done", area } });
    expect(noteOf(store)).toMatchObject({
      text: "新的",
      status: "done",
      marks: [{ type: "area", x: 0.5, y: 0.5, width: 0.5, height: 0.5 }, arrow],
    });
    run(store, "note.update", { note: "n", changes: { area: null } });
    expect(noteOf(store).marks).toEqual([arrow]);
    run(store, "note.remove", { note: "n" });
    expect(Object.keys(store.getState().notes ?? {})).toEqual([]);
  });

  it("stay at the moment of the timeline when they point at something else", () => {
    const store = open([note("n", "3", { end: "4", ...on("b") })]);
    const point = (...clips: string[]) =>
      run(store, "note.update", { note: "n", changes: on(...clips) });
    expect(onTimeline(store)).toBe(7);
    point("d", "b");
    expect(at(store)).toBe("d+b@6-7");
    expect(onTimeline(store)).toBe(7);
    // The first is the same: its time stays as it is.
    point("d");
    expect(at(store)).toBe("d@6-7");
    point();
    expect(at(store)).toBe("-@7-8");
    point("b");
    expect(at(store)).toBe("b@3-4");
  });
});

describe("a note on a clip", () => {
  const main = { timeline: "main" };

  it("stays on what the clip shows when it moves and is trimmed", () => {
    const store = open([note("n", "3", on("b"))]);
    run(store, "clip.move", { ...main, clips: [{ clip: "b", start: "16" }] });
    expect([at(store), onTimeline(store)]).toEqual(["b@3", 17]);
    run(store, "clip.trim", { ...main, clip: "b", start: "18" });
    // Trimmed away: it says so, and is back once the clip shows that again.
    expect(at(store)).toBe("b@3");
    expect(placeOfNote(store.getState(), noteOf(store))?.shown).toBe(false);
    run(store, "clip.trim", { ...main, clip: "b", start: "16.5" });
    expect([at(store), onTimeline(store)]).toEqual(["b@3", 17]);
    expect(placeOfNote(store.getState(), noteOf(store))?.shown).toBe(true);
  });

  it("moves with the clock of a clip that has no beginning", () => {
    const store = open([note("n", "1", { end: "2", ...on("d") })]);
    run(store, "clip.trim", { ...main, clip: "d", start: "0" });
    expect([at(store), onTimeline(store)]).toEqual(["d@2-3", 2]);
    success(store.undo());
    expect(at(store)).toBe("d@1-2");
  });

  it("goes with the part after a cut, from the cut on", () => {
    const notes = [
      note("early", "2.9", on("b")),
      note("cut", "3", on("b")),
      note("late", "4", on("d", "b")),
    ];
    const store = open(notes);
    const { id } = run(store, "clip.split", { ...main, clip: "b", at: "7" });
    expect(at(store, "early")).toBe("b@2.9");
    expect(at(store, "cut")).toBe(`${id}@3`);
    expect(onTimeline(store, "cut")).toBe(7);
    // It is at 5 on the timeline, by the clock of `d`.
    expect(at(store, "late")).toBe("d+b@4");
  });

  it("stays without it when the clip goes, where the clip started", () => {
    const store = open([note("n", "3", { end: "4", ...on("b") }), note("two", "3", on("b", "d"))]);
    run(store, "clip.remove", { ...main, clips: ["b"] });
    expect(at(store)).toBe("-@6");
    // On the next of what it points at, at the same moment.
    expect([at(store, "two"), onTimeline(store, "two")]).toEqual(["d@6", 7]);
    success(store.undo());
    expect([at(store), at(store, "two")]).toEqual(["b@3-4", "b+d@3"]);
  });

  it("stays when its track goes, and when what the clip shows goes", () => {
    const store = open([note("n", "2", on("d")), note("m", "2", on("a"))]);
    run(store, "track.remove", { ...main, track: "V2" });
    expect(at(store)).toBe("-@1");
    run(store, "track.remove", { ...main, track: "V1" });
    expect(at(store, "m")).toBe("-@0");
  });

  it("follows through ripple edits, as notes about moments do", () => {
    const store = open([
      note("clip", "1", on("c")),
      note("gone", "3", on("b")),
      note("later", "13"),
      note("in", "7"),
      note("over", "5", { end: "12" }),
      note("before", "2"),
    ]);
    const ids = ["clip", "gone", "later", "in", "over", "before"];
    const all = () => ids.map((id) => at(store, id));
    run(store, "track.remove", { ...main, track: "V2" });
    run(store, "clip.remove", { ...main, clips: ["b"], ripple: true });
    expect(all()).toEqual(["c@1", "-@6", "-@9", "-@6", "-@5-8", "-@2"]);
    expect(onTimeline(store, "clip")).toBe(9);
    run(store, "timeline.openGap", { ...main, at: "6", duration: "2" });
    expect(all()).toEqual(["c@1", "-@8", "-@11", "-@8", "-@5-10", "-@2"]);
    // An insert in the middle of a clip cuts it: the note goes on with its part.
    run(store, "timeline.openGap", { ...main, at: "10.5", duration: "1" });
    expect(noteOf(store, "clip").targets?.[0]?.clip).not.toBe("c");
    expect(onTimeline(store, "clip")).toBe(12);
  });

  it("stays on what the clip shows when that gets faster or slower, and is back exactly", () => {
    const store = open([
      note("n", "3", { end: "4", ...on("b") }),
      note("last", "6", on("b")),
      note("other", "3", on("c", "b")),
      note("later", "13"),
    ]);
    const all = () => ["n", "last", "other", "later"].map((id) => at(store, id));
    const before = all();
    run(store, "clip.setSpeed", { timeline: "main", clips: ["b"], speed: 2, ripple: true });
    // A second into it, and now half of one. What came after is two seconds earlier.
    expect(["n", "last", "other", "later"].map((id) => onTimeline(store, id))).toEqual([
      6.5, 8, 13, 11,
    ]);
    expect(at(store)).toBe("b@1.5-2");
    store.undo();
    expect(all()).toEqual(before);
    // To a length that is no whole number of frames of it: still at the very end, and shown.
    run(store, "clip.setSpeed", { timeline: "main", clips: ["b"], speed: 1.7 });
    const place = placeOfNote(store.getState(), noteOf(store, "last"));
    expect(place?.shown).toBe(true);
    run(store, "clip.setSpeed", { timeline: "main", clips: ["b"], speed: 1 });
    expect(at(store)).toBe(before[0]);
  });

  it("written on a clip that AI sped up stays on what it shows when that goes back", () => {
    const store = open();
    run(store, "clip.setSpeed", { timeline: "main", clips: ["b"], speed: 2 }, AI);
    const { id } = run(store, "note.add", {
      timeline: "main",
      time: "7",
      text: "这里",
      targets: [{ clip: "b" }],
    });
    success(store.undoOrigin(AI));
    expect(onTimeline(store, id)).toBe(8);
  });

  it("goes along when the clip is cut and pasted, to where that is", () => {
    const store = open([
      note("n", "3", { end: "4", ...on("b", "d") }),
      note("m", "2", on("d", "b")),
    ]);
    const source = { kind: "video", media: { asset: "file" } };
    const paste = {
      ...main,
      id: "pasted",
      track: "V1",
      start: "16",
      duration: "4",
      offset: "2",
      source,
      movedFrom: "b",
    };
    success(
      store.executeBatch([
        { type: "clip.remove", params: { ...main, clips: ["b"] } },
        { type: "clip.add", params: paste },
      ]),
    );
    expect([at(store), onTimeline(store)]).toEqual(["pasted+d@3-4", 17]);
    expect(at(store, "m")).toBe("d+pasted@2");
    success(store.undo());
    expect([at(store), at(store, "m")]).toEqual(["b+d@3-4", "d+b@2"]);
  });

  it("written after a change stays on something when that change is taken back", () => {
    const store = open();
    const { id: piece } = run(store, "clip.split", { ...main, clip: "b", at: "7" }, AI);
    const { id } = run(store, "note.add", { ...main, time: "8", text: "x", ...on(piece) });
    success(store.undoOrigin(AI));
    expect(store.getState().timelines["main"]!.clips[piece]).toBeUndefined();
    expect([at(store, id), onTimeline(store, id)]).toEqual(["b@4", 8]);

    const added = {
      ...main,
      track: "V1",
      start: "17",
      duration: "2",
      source: { kind: "color", color: "#ffffff" },
    };
    const { id: clip } = run(store, "clip.add", added, AI);
    const { id: other } = run(store, "note.add", { ...main, time: "18", text: "x", ...on(clip) });
    success(store.undoOrigin(AI));
    expect(at(store, other)).toBe("-@17");
  });

  it("changed after a cut goes back with the clip when the cut is taken back", () => {
    const store = open([note("n", "4", on("b"))]);
    const { id: piece } = run(store, "clip.split", { ...main, clip: "b", at: "7" }, AI);
    run(store, "note.update", { note: "n", changes: { text: "改过" } });
    expect(at(store)).toBe(`${piece}@4`);
    success(store.undoOrigin(AI));
    expect(noteOf(store).text).toBe("改过");
    expect([at(store), onTimeline(store)]).toEqual(["b@4", 8]);
  });

  it("does not stop AI that has not read it from changing the clip", () => {
    const store = open();
    const { revision } = store;
    run(store, "note.add", { ...main, time: "1", text: "x", ...on("a") });
    const result = store.execute(
      { type: "clip.remove", params: { ...main, clips: ["a"] } },
      { origin: AI, baseRevision: revision },
    );
    expect(success(result).ok).toBe(true);
    const [id] = Object.keys(store.getState().notes ?? {});
    expect(at(store, id)).toBe("-@0");
  });

  it("from before reads without what notes no longer say, and is to do where it was not done", () => {
    const old = { changes: [{ path: "param.size", to: 96 }] };
    const store = open([
      note("n", "1", { status: "working", ...old }),
      note("m", "1", { status: "rejected" }),
      note("k", "1", { status: "done" }),
    ]);
    expect(noteOf(store)).toEqual(note("n", "1"));
    expect([noteOf(store, "m").status, noteOf(store, "k").status]).toEqual(["pending", "done"]);
  });

  it("is written out as it came in", () => {
    const notes = [
      note("n", "3", {
        end: "4",
        status: "review",
        language: "zh",
        targets: [{ clip: "b", selector: "p", text: "字", name: "副" }],
        marks: [
          {
            type: "stroke",
            points: [
              [0, 0],
              [1, 1],
            ],
          },
        ],
        reply: "好了",
        task: AI,
        by: "ai",
      }),
    ];
    const { files, problems } = open(notes).exportFiles();
    expect(problems).toEqual([]);
    expect(JSON.parse(files.get("notes.json") as string).notes).toEqual(notes);
  });
});

/**
 * Taking changes back while others went on editing: each takes back its own, and a note stays on
 * what it is about.
 */
describe("a note when a change is taken back after others changed the timeline", () => {
  const main = { timeline: "main" };
  const answer = (store: ProjectStore) =>
    run(store, "note.answer", { note: "n", reply: "好了" }, AI);
  const answered = (store: ProjectStore) => {
    const { status, reply, task } = noteOf(store);
    return { status, reply, task };
  };
  const NOT_ANSWERED = { status: "pending", reply: undefined, task: undefined };
  const opacity = (store: ProjectStore, clip: string, origin: string) =>
    run(store, "clip.setProperty", { ...main, clip, path: "opacity", value: 0.5 }, origin);
  /** Without the clip on the other track, which would hold back what is about the whole timeline. */
  const openOne = (...given: Parameters<typeof open>) => {
    const store = open(...given);
    run(store, "track.remove", { ...main, track: "V2" });
    return store;
  };

  it("takes back an answer to a note that people's ripple moved, and leaves it there", () => {
    const store = openOne([note("n", "10")]);
    opacity(store, "b", AI);
    answer(store);
    run(store, "clip.remove", { ...main, clips: ["a"], ripple: true });
    expect(at(store)).toBe("-@4");
    expect(success(store.undoOrigin(AI)).kept).toEqual([]);
    expect(answered(store)).toEqual(NOT_ANSWERED);
    expect(at(store)).toBe("-@4");
    success(store.redoOrigin(AI));
    expect(answered(store)).toEqual({ status: "review", reply: "好了", task: AI });
    expect(at(store)).toBe("-@4");
  });

  it("takes back an answer to a note on a clip that people cut", () => {
    const store = open([note("n", "4", on("a"))]);
    opacity(store, "b", AI);
    answer(store);
    const { id: piece } = run(store, "clip.split", { ...main, clip: "a", at: "2" });
    expect(success(store.undoOrigin(AI)).kept).toEqual([]);
    expect(answered(store)).toEqual(NOT_ANSWERED);
    expect(at(store)).toBe(`${piece}@4`);
  });

  it("takes back a question of AI on a clip that people cut or removed, all of it", () => {
    for (const edit of [
      { type: "clip.split", params: { ...main, clip: "a", at: "2" } },
      { type: "clip.remove", params: { ...main, clips: ["a"] } },
    ]) {
      const store = open();
      run(store, "note.add", { ...main, time: "4", text: "？", ...on("a") }, AI);
      success(store.execute(edit as CommandCall));
      expect(success(store.undoOrigin(AI)).kept).toEqual([]);
      expect(store.getState().notes).toBeUndefined();
    }
  });

  it("puts a note people changed the words of back on a clip that AI had removed", () => {
    const store = open([note("n", "4", on("a"))]);
    run(store, "clip.remove", { ...main, clips: ["a"] }, AI);
    run(store, "note.update", { note: "n", changes: { text: "改过" } });
    success(store.undoOrigin(AI));
    expect(store.getState().timelines["main"]!.clips["a"]).toBeDefined();
    expect([at(store), noteOf(store).text]).toEqual(["a@4", "改过"]);
    success(store.redoOrigin(AI));
    expect([at(store), noteOf(store).text]).toEqual(["-@0", "改过"]);
  });

  it("puts a note people changed the words of back where it was before AI's ripple", () => {
    const store = openOne([note("n", "10", { end: "11" })]);
    run(store, "clip.remove", { ...main, clips: ["a"], ripple: true }, AI);
    run(store, "note.update", { note: "n", changes: { text: "改过" } });
    expect(at(store)).toBe("-@4-5");
    success(store.undoOrigin(AI));
    expect([at(store), noteOf(store).text]).toEqual(["-@10-11", "改过"]);
  });

  it("turns the ripple around from where others moved it to, not to where it was", () => {
    // Nothing is after the stretch that AI takes out, so all of its change goes back.
    const store = openOne([note("n", "18", { end: "19" })]);
    run(store, "section.split", { ...main, at: "14" });
    run(store, "timeline.closeGap", { ...main, ranges: [{ from: "16", to: "17.5" }] }, AI);
    expect(at(store)).toBe("-@16.5-17.5");
    run(store, "timeline.openGap", { ...main, at: "0", duration: "2" });
    expect(at(store)).toBe("-@18.5-19.5");
    expect(success(store.undoOrigin(AI)).kept).toEqual([]);
    expect(at(store)).toBe("-@20-21");
    success(store.redoOrigin(AI));
    expect(at(store)).toBe("-@18.5-19.5");
  });

  it("stays with a clip that people moved on, when AI's ripple goes back without that", () => {
    // Over `c`, a second into it.
    const store = openOne([note("n", "13")]);
    run(store, "clip.remove", { ...main, clips: ["a"], ripple: true }, AI);
    run(store, "timeline.openGap", { ...main, at: "0", duration: "3" });
    expect(at(store)).toBe("-@10");
    success(store.undoOrigin(AI));
    const { start } = store.getState().timelines["main"]!.clips["c"]!;
    expect([start, at(store)]).toEqual(["9", "-@10"]);
  });

  it("stays on the part people cut from a part that AI cut", () => {
    const store = open([note("n", "5", on("a"))]);
    const { id: piece } = run(store, "clip.split", { ...main, clip: "a", at: "2" }, AI);
    const { id: last } = run(store, "clip.split", { ...main, clip: piece, at: "4" });
    expect(at(store)).toBe(`${last}@5`);
    success(store.undoOrigin(AI));
    expect(at(store)).toBe(`${last}@5`);
    expect(onTimeline(store)).toBe(5);
  });

  it("is back on all of its clips where AI removed one and people cut the other", () => {
    const store = open([note("n", "4", on("a", "d"))]);
    run(store, "clip.remove", { ...main, clips: ["a"] }, AI);
    expect(at(store)).toBe("d@3");
    const { id: piece } = run(store, "clip.split", { ...main, clip: "d", at: "2" });
    success(store.undoOrigin(AI));
    expect(at(store)).toBe(`a+${piece}@4`);
  });

  it("stays on what people pointed it at since", () => {
    const store = open([note("n", "4", on("a"))]);
    run(store, "clip.remove", { ...main, clips: ["a"] }, AI);
    run(store, "note.update", { note: "n", changes: on("d") });
    const now = at(store);
    success(store.undoOrigin(AI));
    expect(at(store)).toBe(now);
  });

  it("lets people take back what they wrote on a clip that AI cut since", () => {
    const store = open();
    run(store, "note.add", { ...main, time: "4", text: "x", ...on("a") });
    run(store, "clip.split", { ...main, clip: "a", at: "2" }, AI);
    expect(success(store.undo()).kept).toEqual([]);
    expect(store.getState().notes).toBeUndefined();
    success(store.redo());
    const [id] = Object.keys(store.getState().notes!);
    expect(onTimeline(store, id)).toBe(4);
  });

  it("lets people take back a tick after AI's ripple, and what they pointed at", () => {
    const store = openOne([note("n", "13")]);
    run(store, "note.update", { note: "n", changes: { status: "done" } });
    run(store, "note.update", { note: "n", changes: on("c") });
    run(store, "clip.remove", { ...main, clips: ["b"], ripple: true }, AI);
    expect([at(store), onTimeline(store)]).toEqual(["c@1", 9]);
    success(store.undo());
    expect(at(store)).toBe("-@9");
    success(store.undo());
    expect([at(store), noteOf(store).status]).toEqual(["-@9", "pending"]);
  });

  it("keeps a question of AI that people wrote on, whole, and takes back the rest", () => {
    const store = open();
    opacity(store, "a", AI);
    const { id } = run(store, "note.add", { ...main, time: "4", text: "？", ...on("a") }, AI);
    run(store, "note.update", { note: id, changes: { status: "done" } });
    const before = noteOf(store, id);
    expect(success(store.undoOrigin(AI)).obstacle).toBe("changed");
    expect(noteOf(store, id)).toEqual(before);
    expect(store.getState().timelines["main"]!.clips["a"]!.properties).toBeUndefined();
  });

  it("keeps a later answer when an earlier one is taken back", () => {
    const later = aiTask("t_2");
    const store = open([note("n", "1")]);
    answer(store);
    run(store, "note.answer", { note: "n", reply: "又改了" }, later);
    expect(store.undoOrigin(AI).ok).toBe(false);
    expect(answered(store)).toEqual({ status: "review", reply: "又改了", task: later });
  });

  it("does so also after the project was closed and opened again", () => {
    const store = open([note("n", "4", on("a")), note("m", "4", on("d"))]);
    run(store, "clip.remove", { ...main, clips: ["a"] }, AI);
    run(store, "note.answer", { note: "m", reply: "好了" }, AI);
    run(store, "note.add", { ...main, time: "7", text: "？", ...on("b") }, AI);
    // Saved before people went on, as when a page goes.
    const record = JSON.parse(JSON.stringify(store.saveUndo(AI)));
    run(store, "note.update", { note: "n", changes: { text: "改过" } });
    run(store, "clip.split", { ...main, clip: "d", at: "2" });
    run(store, "clip.split", { ...main, clip: "b", at: "6.5" });
    const { store: again } = ProjectStore.fromUpdates([store.encodeState()]);
    expect(again!.restoreUndo([record])).toEqual([AI]);
    expect(success(again!.undoOrigin(AI)).kept).toEqual([]);
    expect(Object.keys(again!.getState().notes!).toSorted()).toEqual(["m", "n"]);
    expect([at(again!), noteOf(again!).text]).toEqual(["a@4", "改过"]);
    expect([noteOf(again!, "m").status, onTimeline(again!, "m")]).toEqual(["pending", 5]);
  });
});

describe("a note when only a part of what AI did goes back", () => {
  const main = { timeline: "main" };
  const starts = (store: ProjectStore) =>
    Object.values(store.getState().timelines["main"]!.clips).map(({ id, start }) => [id, start]);
  const batch = (store: ProjectStore, ...calls: readonly CommandCall[]) =>
    success(store.executeBatch(calls, { origin: AI })).results as any[];
  const gap = (duration: string): CommandCall => ({
    type: "timeline.openGap",
    params: { ...main, at: "0", duration },
  });

  it("goes back with the part that moved it, and not once more with the rest", () => {
    const store = open([note("n", "18"), note("m", "1", on("a"))]);
    const first = starts(store);
    batch(store, gap("2"), {
      type: "clip.setProperty",
      params: { ...main, clip: "d", path: "opacity", value: 0.5 },
    });
    expect(at(store)).toBe("-@20");
    const [moved] = store.partsOf(AI);
    success(store.undoOriginPart(AI, moved!.paths));
    expect(at(store)).toBe("-@18");
    success(store.redoOriginPart(AI, moved!.paths));
    expect(at(store)).toBe("-@20");
    success(store.undoOriginPart(AI, moved!.paths));
    expect(success(store.undoOrigin(AI)).kept).toEqual([]);
    expect([starts(store), at(store), at(store, "m")]).toEqual([first, "-@18", "a@1"]);
    success(store.redoOrigin(AI));
    expect(at(store)).toBe("-@18");
    success(store.redoOrigin(AI));
    expect(at(store)).toBe("-@20");
  });

  it("is on the whole clip again once a cut went, whatever goes back after that", () => {
    const store = open([note("n", "5", on("a"))]);
    const [{ id: piece }] = batch(
      store,
      { type: "clip.split", params: { ...main, clip: "a", at: "2" } },
      { type: "clip.setProperty", params: { ...main, clip: "c", path: "opacity", value: 0.5 } },
    );
    expect(at(store)).toBe(`${piece}@5`);
    success(store.undoOriginPart(AI, { kind: "clip", id: piece, timeline: "main" }));
    expect(at(store)).toBe("a@5");
    expect(success(store.undoOrigin(AI)).kept).toEqual([]);
    expect(at(store)).toBe("a@5");
  });

  it("points at each clip once, however many parts go one by one", () => {
    const store = open([note("n", "1", on("a", "c"))]);
    batch(
      store,
      { type: "clip.remove", params: { ...main, clips: ["c"] } },
      { type: "clip.setProperty", params: { ...main, clip: "a", path: "opacity", value: 0.5 } },
      { type: "clip.setProperty", params: { ...main, clip: "b", path: "opacity", value: 0.5 } },
    );
    expect(at(store)).toBe("a@1");
    for (const id of ["c", "a", "b"]) {
      success(store.undoOriginPart(AI, { kind: "clip", id, timeline: "main" }));
      expect(at(store)).toBe("a+c@1");
    }
  });

  it("does not stay on a clip of AI that goes after another part did", () => {
    const store = open();
    const [{ id: clip }] = batch(
      store,
      {
        type: "clip.add",
        params: {
          ...main,
          track: "V1",
          start: "17",
          duration: "2",
          source: { kind: "color", color: "#00ff00" },
        },
      },
      { type: "clip.setProperty", params: { ...main, clip: "c", path: "opacity", value: 0.5 } },
    );
    const { id } = run(store, "note.add", {
      ...main,
      time: "18",
      text: "这里",
      targets: [{ clip }],
    });
    success(store.undoOriginPart(AI, { kind: "clip", id: "c", timeline: "main" }));
    expect(at(store, id)).toBe(`${clip}@1`);
    success(store.undoOriginPart(AI, { kind: "clip", id: clip, timeline: "main" }));
    expect(at(store, id)).toBe("-@17");
    expect(store.exportFiles().problems).toEqual([]);
  });

  it("takes an answer back alone, also after the timeline moved the note", () => {
    const store = open([note("n", "18")]);
    batch(store, gap("2"), { type: "note.answer", params: { note: "n", reply: "好了" } });
    success(store.undoOriginPart(AI, { kind: "note", id: "n" }));
    expect([at(store), noteOf(store).status, noteOf(store).reply]).toEqual([
      "-@20",
      "pending",
      undefined,
    ]);
    expect(success(store.undoOrigin(AI)).kept).toEqual([]);
    expect(at(store)).toBe("-@18");
  });
});

describe("a note that people wrote here, after the project was closed and opened again", () => {
  const main = { timeline: "main" };
  const write = (store: ProjectStore) =>
    run(store, "note.add", { ...main, time: "4", text: "这里", targets: [{ clip: "a" }] })
      .id as string;
  const again = (store: ProjectStore): ProjectStore => {
    const record = JSON.parse(JSON.stringify(store.saveUndo(AI)));
    const { store: opened } = ProjectStore.fromUpdates([store.encodeState()]);
    if (!opened) throw new Error("did not open again");
    expect(opened.restoreUndo([record])).toEqual([AI]);
    return opened;
  };

  it.each([true, false])("is back on a clip that AI removed, ripple %s", (ripple) => {
    const store = open();
    const id = write(store);
    run(store, "clip.remove", { ...main, clips: ["d"] });
    run(store, "clip.remove", { ...main, clips: ["a"], ripple }, AI);
    expect(at(store, id)).toBe("-@0");
    const opened = again(store);
    run(opened, "note.update", { note: id, changes: { text: "改过" } });
    expect(success(opened.undoOrigin(AI)).kept).toEqual([]);
    expect([at(opened, id), noteOf(opened, id).text]).toEqual(["a@4", "改过"]);
    success(opened.redoOrigin(AI));
    expect(at(opened, id)).toBe("-@0");
  });

  it("stays on what they pointed it at before that", () => {
    const store = open();
    const id = write(store);
    run(store, "clip.remove", { ...main, clips: ["a"] }, AI);
    run(store, "note.update", { note: id, changes: { targets: [{ clip: "c" }] } });
    const pointed = at(store, id);
    expect(pointed).toMatch(/^c@/);
    const opened = again(store);
    success(opened.undoOrigin(AI));
    expect(at(opened, id)).toBe(pointed);
  });
});

describe("an answer of AI to a note that changed since it read it", () => {
  const main = { timeline: "main" };
  const answer = (store: ProjectStore, baseRevision: number) =>
    store.execute(
      { type: "note.answer", params: { note: "n", reply: "好了" } },
      { origin: AI, baseRevision },
    );

  it("goes through when only the timeline moved it, here or in another window", () => {
    const store = open([note("n", "7", on("d")), note("m", "18")]);
    const { revision } = store;
    run(store, "clip.split", { ...main, clip: "d", at: "3" });
    const other = replica(store);
    run(other, "clip.remove", { ...main, clips: ["d"] });
    sync(store, other);
    success(answer(store, revision));
  });

  it("stops when people changed what it asks for, what it points at, or finished it", () => {
    for (const [changes, field] of [
      [{ text: "别的" }, "text"],
      [on("a"), "targets"],
      [{ area: { x: 0, y: 0, width: 10, height: 10 } }, "marks"],
      [{ status: "done" }, undefined],
    ] as const) {
      const store = open([note("n", "2", on("d"))]);
      const { revision } = store;
      run(store, "note.update", { note: "n", changes });
      const result = answer(store, revision);
      if (result.ok) throw new Error("it worked");
      if (field === undefined) expect(result.error.code).toBe("note-done");
      else expect(result.error).toMatchObject({ code: "conflict" });
      if (field) expect(result.error.conflicts).toContainEqual(["notes", "n", field]);
    }
  });
});

describe("a note that two windows change at the same time", () => {
  it("keeps what both did, and is gone when one of them took it away", () => {
    const one = open([note("n", "2", on("d"))]);
    const two = replica(one);
    run(one, "note.update", { note: "n", changes: { text: "改过" } });
    run(two, "note.answer", { note: "n", reply: "好了" }, AI);
    sync(one, two);
    expect(noteOf(one)).toMatchObject({ text: "改过", status: "review", reply: "好了" });
    expect(two.getState()).toEqual(one.getState());

    run(one, "note.remove", { note: "n" });
    run(two, "note.answer", { note: "n", reply: "又改了" }, AI);
    sync(one, two);
    for (const store of [one, two, replica(one)]) {
      expect(store.getState().notes).toBeUndefined();
      expect(store.exportFiles().problems).toEqual([]);
    }
  });
});

describe("notes of a document that has each as one value", () => {
  /** As the code before 2026-12-23 wrote them: a key for each note, or a map of all of them. */
  function old(inMap: boolean): ProjectStore {
    const { doc } = replica(open([note("n", "4", on("a")), note("m", "10")]));
    const root = doc.getMap<unknown>("project");
    doc.transact(() => {
      const notes = [
        note("n", "4", { ...on("a"), status: "working", changes: [] }),
        note("m", "10", { status: "review", reply: "好了" }),
      ];
      for (const key of Array.from(root.keys())) if (key.startsWith("notes/")) root.delete(key);
      const map = new Y.Map<unknown>();
      if (inMap) root.set("notes", map);
      for (const each of notes) {
        if (inMap) map.set(each.id, each);
        else root.set(`notes/${each.id}`, each);
      }
    });
    return new ProjectStore(doc);
  }

  it.each([false, true])(
    "reads them, and takes one apart when it changes (in a map: %s)",
    (inMap) => {
      const store = old(inMap);
      const other = replica(store);
      expect(noteOf(store)).toEqual(note("n", "4", on("a")));
      expect(noteOf(store, "m")).toMatchObject({ status: "review", reply: "好了" });
      expect(Object.keys(store.getState()).some((key) => key.startsWith("notes/"))).toBe(false);

      run(store, "clip.remove", { timeline: "main", clips: ["a"] });
      run(store, "note.answer", { note: "m" }, AI);
      expect(noteOf(store)).toEqual(note("n", "0"));
      expect(noteOf(store, "m")).not.toHaveProperty("reply");
      const same = (one: ProjectStore) => expect(one.getState()).toEqual(store.getState());
      same(new ProjectStore(replica(store).doc));
      sync(store, other);
      same(other);

      success(store.undoOrigin(AI));
      expect(noteOf(store, "m")).toEqual(note("m", "10", { status: "review", reply: "好了" }));
      success(store.undo());
      expect(noteOf(store)).toEqual(note("n", "4", on("a")));
      run(store, "note.remove", { note: "n" });
      expect(Object.keys(replica(store).getState().notes!)).toEqual(["m"]);
    },
  );
});
