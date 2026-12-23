import {
  ProjectStore,
  USER,
  aiTask,
  type CommandCall,
  type Origin,
  type UndoPart,
} from "@animaquill/core";
import { describeChanges } from "@animaquill/tools";
import type { ChatEntry } from "@animaquill/agent";
import { describe, expect, it } from "vitest";
import { loadFixture } from "../../../schema/scripts/fixture.ts";
import { directionOf, rowsOf, tallyOf, withNow, type ChangeRow } from "./change-rows.ts";
import { placesOf, summaryOf } from "./summary.ts";

/** The rows of the card of a task: one for each thing, where it is now, and one way to count them. */

const AI = aiTask("t");

function open(): ProjectStore {
  const files = loadFixture("v1");
  // Its tags lock it.
  const manifest = JSON.parse(files.get("animaquill.json") as string);
  delete manifest.tags;
  files.set("animaquill.json", JSON.stringify(manifest));
  const { store } = ProjectStore.open(files);
  if (!store) throw new Error("fixture did not open");
  return store;
}

/** Runs commands as one batch. Of AI, what its tools say of it is kept for `rows`. */
function run(store: ProjectStore, calls: readonly CommandCall[], origin: Origin = AI): ChatEntry[] {
  const before = store.getState();
  const result = store.executeBatch(calls, { origin });
  if (!result.ok) throw new Error(`${result.error.code} ${JSON.stringify(result.error)}`);
  const paths = result.patches.map(({ path }) => path);
  return [
    {
      role: "tool",
      call: "c",
      name: "aq_edit",
      ok: true,
      text: "",
      at: 0,
      data: { changes: describeChanges(before, store.getState(), paths) },
    } as unknown as ChatEntry,
  ];
}

const setProperty = (clip: string, path: string, value: unknown): CommandCall => ({
  type: "clip.setProperty",
  params: { timeline: "main", clip, path, value },
});

const rows = (store: ProjectStore, entries: ChatEntry[]) =>
  rowsOf(summaryOf(entries).changes, store.partsOf(AI), store.getState());

const statesOf = (list: readonly ChangeRow[]) =>
  Object.fromEntries(
    list.map(({ change, place }) => [change.id, [place?.state, place?.can ?? place?.stuck]]),
  );

const fieldsOf = (row: ChangeRow | undefined) =>
  Object.fromEntries(
    (row?.fields ?? []).map(({ path, place }) => [
      path,
      [place?.state, place?.can ?? place?.stuck],
    ]),
  );

describe("what a task changed, as rows", () => {
  it("has one for each thing, with a place for each of its fields", () => {
    const store = open();
    const entries = run(store, [
      setProperty("clip_title", "transform.x", 10),
      setProperty("clip_title", "opacity", 0.5),
      setProperty("clip_logo", "transform.width", 900),
    ]);
    const all = rows(store, entries);
    expect(statesOf(all)).toEqual({ clip_title: ["in", "undo"], clip_logo: ["in", "undo"] });
    expect(fieldsOf(all[0])).toEqual({
      "properties.opacity": ["in", "undo"],
      "properties.transform.x": ["in", "undo"],
    });
    expect(tallyOf(all)).toEqual({ count: 2, undone: false });

    // One field goes, and the row says that some of it did; it still counts.
    const x = all[0]?.fields.find(({ path }) => path.endsWith("transform.x"));
    expect(store.undoOriginPart(AI, x?.place?.paths ?? []).ok).toBe(true);
    const some = rows(store, entries);
    expect(statesOf(some)).toEqual({ clip_title: ["partly", "undo"], clip_logo: ["in", "undo"] });
    expect(fieldsOf(some[0])["properties.transform.x"]).toEqual(["out", "redo"]);
    expect(tallyOf(some)).toEqual({ count: 2, undone: false });

    // The rest of the row, and it does not count any more.
    expect(store.undoOriginPart(AI, some[0]?.place?.paths ?? []).ok).toBe(true);
    const less = rows(store, entries);
    expect(statesOf(less)["clip_title"]).toEqual(["out", "redo"]);
    expect(tallyOf(less)).toEqual({ count: 1, undone: false });
    expect(directionOf(less)).toBe("undo");

    // And all that is left.
    expect(store.undoOrigin(AI).ok).toBe(true);
    const none = rows(store, entries);
    expect(tallyOf(none)).toEqual({ count: 2, undone: true });
    expect(directionOf(none)).toBe("redo");
  });

  it("says that somebody changed it since, for the row or only for one field of it", () => {
    const store = open();
    const entries = run(store, [
      setProperty("clip_title", "transform.x", 10),
      setProperty("clip_title", "opacity", 0.5),
      setProperty("clip_logo", "transform.width", 900),
    ]);
    run(
      store,
      [
        setProperty("clip_title", "transform.x", 20),
        setProperty("clip_logo", "transform.width", 5),
      ],
      USER,
    );
    const all = rows(store, entries);
    expect(statesOf(all)["clip_logo"]).toEqual(["in", "changed"]);
    expect(statesOf(all)["clip_title"]).toEqual(["in", "undo"]);
    expect(fieldsOf(all[0])["properties.transform.x"]).toEqual(["in", "changed"]);
    expect(tallyOf(all)).toEqual({ count: 2, undone: false });
  });

  it("says that only the later of two writes of a place went, with what is there now", () => {
    const store = open();
    const entries = [-100, -200].flatMap((y) =>
      run(store, [setProperty("clip_title", "transform.y", y)]),
    );
    expect(store.undoLatest([AI]).ok).toBe(true);
    const [row] = rows(store, entries);
    expect(row?.place).toMatchObject({ state: "partly", can: "undo", again: true });
    expect(row?.fields[0]?.place).toMatchObject({ state: "partly", can: "undo", again: true });
    const [now] = withNow(row ? [row] : [], () => "-100");
    expect(now?.fields[0]).toMatchObject({ after: "-100", last: "-200" });
    expect(now?.change.fields[0]).toEqual({ ...row?.change.fields[0], after: "-100" });
    expect(tallyOf(now ? [now] : [])).toEqual({ count: 1, undone: false });

    // Each of the ways leads to one end of it.
    const paths = row?.place?.paths ?? [];
    expect(store.redoOriginPart(AI, paths).ok).toBe(true);
    expect(statesOf(rows(store, entries))).toEqual({ clip_title: ["in", "undo"] });
    expect(store.undoLatest([AI]).ok).toBe(true);
    expect(store.undoOriginPart(AI, paths).ok).toBe(true);
    expect(statesOf(rows(store, entries))).toEqual({ clip_title: ["out", "redo"] });
  });

  it("lets a track go with the clips AI put on it, and not with one of people", () => {
    const store = open();
    const clip = (id: string, start: string): CommandCall => ({
      type: "clip.add",
      params: {
        timeline: "main",
        track: "new",
        id,
        start,
        duration: "1",
        source: { kind: "color", color: "#ff0000" },
      },
    });
    const before = store.getState().timelines["main"];
    const entries = run(store, [
      { type: "track.add", params: { timeline: "main", id: "new", kind: "video" } },
      clip("one", "0"),
      clip("two", "1"),
    ]);
    const all = rows(store, entries);
    const track = all.find(({ change }) => change.id === "new");
    expect(track?.place).toMatchObject({ state: "in", can: "undo" });
    const named = all.filter(({ key }) => track?.along.includes(key));
    expect(named.map(({ change }) => change.id).toSorted()).toEqual(["one", "two"]);

    run(store, [clip("mine", "3")], USER);
    expect(statesOf(rows(store, entries))["new"]).toEqual(["in", "inUse"]);
    store.undo();
    const again = rows(store, entries).find(({ change }) => change.id === "new");
    expect(store.undoOriginPart(AI, again?.place?.paths ?? []).ok).toBe(true);
    expect(store.getState().timelines["main"]?.tracks).toEqual(before?.tracks);
    expect(store.getState().timelines["main"]?.clips).toEqual(before?.clips);
    expect(directionOf(rows(store, entries))).toBe("redo");
  });

  it("takes a cut as one, whatever it is cut into, and leaves out the fields a cut changes", () => {
    const store = open();
    const { start, duration } = store.getState().timelines["main"]!.clips["clip_title"]!;
    const at = (share: number) => String(Number(start) + Number(duration) * share);
    const split = (clip: string, moment: string, piece: string): CommandCall => ({
      type: "clip.split",
      params: { timeline: "main", clip, at: moment, piece },
    });
    const first = run(store, [split("clip_title", at(0.5), "b")]);
    const second = run(store, [split("b", at(0.75), "c")]);
    const all = rows(store, [...first, ...second]);
    expect(all.map(({ change }) => change.id)).toEqual(["clip_title"]);
    expect(all[0]?.pieces.map(({ id }) => id)).toEqual(["b", "c"]);
    expect(all[0]?.fields).toEqual([]);
    expect(placesOf(summaryOf([...first, ...second]))).toBe(1);
    expect(store.undoOriginPart(AI, all[0]?.place?.paths ?? []).ok).toBe(true);
    const clips = store.getState().timelines["main"]!.clips;
    expect([clips["b"], clips["c"], clips["clip_title"]?.duration]).toEqual([
      undefined,
      undefined,
      duration,
    ]);
  });

  it("does not count a note that only went along with its clip, which goes back with the cut", () => {
    const store = open();
    const { start, duration } = store.getState().timelines["main"]!.clips["clip_title"]!;
    const at = String(Number(start) + Number(duration) * 0.1);
    const note = store.getState().notes?.["note_3"];
    const cut = { timeline: "main", clip: "clip_title", at, piece: "b" };
    const entries = run(store, [{ type: "clip.split", params: cut }]);
    // The note is on the piece now, and the tools say so to AI.
    expect(store.getState().notes?.["note_3"]).not.toEqual(note);
    expect(summaryOf(entries).changes.map(({ id }) => id)).toContain("note_3");
    const all = rows(store, entries);
    expect(all.map(({ change }) => change.id)).toEqual(["clip_title"]);
    expect(store.undoOriginPart(AI, all[0]?.place?.paths ?? []).ok).toBe(true);
    expect(store.getState().notes?.["note_3"]).toEqual(note);
  });

  it("counts a note that AI answered, without which task that was", () => {
    const store = open();
    const params = { note: "note_3", reply: "好了" };
    const [row] = rows(store, run(store, [{ type: "note.answer", params }]));
    expect(row?.fields.map(({ path }) => path).toSorted()).toEqual(["reply", "status"]);
  });

  it("does not count a section that only got longer for a clip", () => {
    const store = open();
    const state = store.getState().timelines["main"]!;
    const last = Math.max(
      ...Object.values(state.clips).map((clip) => Number(clip.start) + Number(clip.duration)),
    );
    const entries = run(store, [
      {
        type: "clip.add",
        params: {
          timeline: "main",
          track: state.clips["clip_title"]!.track,
          id: "far",
          start: String(last + 100),
          duration: "5",
          source: { kind: "color", color: "#ff0000" },
        },
      },
    ]);
    const { changes } = summaryOf(entries);
    expect(rows(store, entries).map(({ change }) => change.id)).toEqual(["far"]);
    // Also where nobody has the undo log any more.
    expect(rowsOf(changes).map(({ change }) => change.id)).toEqual(["far"]);
    expect(placesOf(summaryOf(entries))).toBe(1);
  });

  it("names the rows that go along, and has no places without an undo log", () => {
    const track = { kind: "track", id: "t1", timeline: "main" } as const;
    const clip = { kind: "clip", id: "c1", timeline: "main" } as const;
    const changes = [track, clip].map((ref) => ({
      ...ref,
      key: `${ref.kind}\n${ref.id}`,
      change: "added" as const,
      fields: [],
    }));
    const parts: UndoPart[] = [
      {
        objects: [track],
        paths: [["timelines", "main", "tracks", "t1"]],
        state: "done",
        along: [1],
      },
      { objects: [clip], paths: [["timelines", "main", "clips", "c1"]], state: "done", along: [] },
    ];
    const [first, second] = rowsOf(changes, parts);
    expect(first?.along).toEqual(["clip\nc1"]);
    expect(second?.along).toEqual([]);
    expect(rowsOf(changes).every(({ place }) => place === undefined)).toBe(true);
    expect(tallyOf(rowsOf(changes))).toEqual({ count: 2, undone: false });
  });
});
