/**
 * Taking back whatever happened last, whoever did it, and doing it again: `undoLatest` and
 * `redoLatest`. The random test is in fuzz-undo-parts.test.ts.
 */
import { createProject } from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import { ProjectStore, USER, aiTask, folderBatch, type Origin } from "./store.ts";

const A = aiTask("a");
const B = aiTask("b");
const ALL = [USER, A, B];

function open(): ProjectStore {
  const store = ProjectStore.create(createProject({ name: "先后" }));
  const track = Object.values(store.getState().timelines["main"]?.tracks ?? {}).find(
    ({ kind }) => kind === "video",
  );
  const source = { kind: "color", color: "#112233" };
  for (const [index, id] of ["c", "d"].entries()) {
    const added = { id, start: String(index * 10), duration: "8", source };
    // Nobody's, so that there is nothing to take back yet.
    const params = { timeline: "main", track: track?.id, ...added };
    expect(store.execute({ type: "clip.add", params }, { origin: "setup" }).ok).toBe(true);
  }
  return store;
}

const set = (store: ProjectStore, path: string, value: number, origin: Origin = USER, clip = "c") =>
  expect(
    store.execute(
      { type: "clip.setProperty", params: { timeline: "main", clip, path, value } },
      { origin },
    ).ok,
  ).toBe(true);

const get = (store: ProjectStore, path: string, clip = "c") =>
  store.getState().timelines["main"]?.clips[clip]?.properties?.[path];

function reopened(store: ProjectStore): ProjectStore {
  const records = store.loggedOrigins.map((origin) => store.saveUndo(origin));
  const { store: again } = ProjectStore.fromUpdates([store.encodeState()]);
  if (!again) throw new Error("did not open again");
  again.restoreUndo(JSON.parse(JSON.stringify(records)) as unknown[]);
  return again;
}

describe("taking back whatever came last", () => {
  it("goes back in time through what people and AI did, and forward again", () => {
    const store = open();
    const states = [store.getState()];
    const did = (path: string, value: number, origin: Origin) => {
      set(store, path, value, origin);
      states.push(store.getState());
    };
    did("opacity", 0.1, USER);
    did("opacity", 0.2, A);
    did("transform.x", 3, USER);
    did("opacity", 0.4, B);
    did("opacity", 0.5, USER);
    did("transform.x", 6, A);
    const by = [USER, A, USER, B, USER, A];
    for (let round = 0; round < 2; round++) {
      for (let index = by.length - 1; index >= 0; index--) {
        expect(store.latestToUndo(ALL)?.origin).toBe(by[index]);
        expect(store.undoLatest(ALL)).toMatchObject({ ok: true, origin: by[index], kept: [] });
        expect(store.getState()).toEqual(states[index]);
      }
      expect(store.latestToUndo(ALL)).toBeUndefined();
      expect(store.undoLatest(ALL)).toMatchObject({ ok: false });
      for (const [index, origin] of by.entries()) {
        expect(store.latestToRedo(ALL)?.origin).toBe(origin);
        expect(store.redoLatest(ALL)).toMatchObject({ ok: true, origin });
        expect(store.getState()).toEqual(states[index + 1]);
      }
      expect(store.latestToRedo(ALL)).toBeUndefined();
    }
  });

  it("only looks at the origins it is given", () => {
    const store = open();
    set(store, "opacity", 0.1);
    set(store, "transform.x", 1, A);
    set(store, "transform.y", 1, folderBatch("x"));
    expect(store.undoLatest([USER, A])).toMatchObject({ ok: true, origin: A });
    expect(get(store, "transform.y")).toBe(1);
    expect(store.latestToUndo([])).toBeUndefined();
  });

  it("says what the change was and what comes back", () => {
    const store = open();
    set(store, "opacity", 0.1);
    set(store, "opacity", 0.7, A);
    const path = ["timelines", "main", "clips", "c", "properties", "opacity"];
    expect(store.latestToUndo(ALL)?.changes).toMatchObject([
      { patch: { op: "set", path, value: 0.7 }, inverse: { op: "set", path, value: 0.1 } },
    ]);
    store.undoLatest(ALL);
    expect(store.latestToRedo(ALL)?.changes).toMatchObject([
      { patch: { value: 0.1 }, inverse: { value: 0.7 } },
    ]);
  });

  it("keeps what people changed since, and says what stayed", () => {
    const store = open();
    const edits = ["opacity", "transform.x"].map((path) => ({
      owner: { clip: "c" },
      path,
      op: "set",
      value: 0.5,
    }));
    store.execute({ type: "property.edit", params: { timeline: "main", edits } }, { origin: A });
    set(store, "opacity", 0.9);
    const result = store.undoLatest([A]);
    expect(result).toMatchObject({
      ok: true,
      kept: [["timelines", "main", "clips", "c", "properties", "opacity"]],
      obstacle: "changed",
    });
    expect(get(store, "opacity")).toBe(0.9);
    expect(get(store, "transform.x")).toBeUndefined();
  });

  it("does nothing where all of it was changed since, and goes on to the one before", () => {
    const store = open();
    set(store, "transform.x", 1, A);
    set(store, "opacity", 0.5, A);
    set(store, "opacity", 0.9);
    expect(store.undoLatest([A])).toMatchObject({
      ok: false,
      origin: A,
      error: { code: "undo-blocked", obstacle: "changed" },
    });
    expect(store.undoLatest([A])).toMatchObject({ ok: true });
    expect(get(store, "transform.x")).toBeUndefined();
  });
});

describe("what can still be done again", () => {
  it("nothing after a new change of the person, but a task still can as a whole", () => {
    const store = open();
    set(store, "opacity", 0.5, A);
    store.undoLatest(ALL);
    set(store, "transform.x", 1);
    expect(store.latestToRedo(ALL)).toBeUndefined();
    expect(store.redoLatest(ALL)).toMatchObject({ ok: false, error: { code: "nothing-to-undo" } });
    expect(store.redoOrigin(A).ok).toBe(true);
    expect(get(store, "opacity")).toBe(0.5);
  });

  it("not what was taken back of a task before another one began", () => {
    const store = open();
    set(store, "opacity", 0.5, A);
    store.undoLatest(ALL);
    set(store, "transform.x", 1, B);
    expect(store.latestToRedo(ALL)).toBeUndefined();
    expect(store.canRedoOrigin(A)).toBe(true);
  });

  it("still what was taken back while another task was at work already", () => {
    const store = open();
    set(store, "transform.x", 1, B);
    set(store, "opacity", 0.5, A);
    store.undoLatest(ALL);
    set(store, "transform.x", 2, B);
    expect(store.redoLatest(ALL)).toMatchObject({ ok: true, origin: A });
  });

  it("what people took back of their own, whatever AI does meanwhile", () => {
    const store = open();
    set(store, "opacity", 0.5);
    store.undoLatest(ALL);
    set(store, "transform.x", 1, A);
    set(store, "transform.x", 2, B);
    expect(store.redoLatest(ALL)).toMatchObject({ ok: true, origin: USER });
    expect(get(store, "opacity")).toBe(0.5);
  });

  it("not what a task went on from, but its parts can be done again on purpose", () => {
    const store = open();
    set(store, "opacity", 0.5, A);
    store.undoLatest(ALL);
    set(store, "transform.x", 1, A);
    expect(store.latestToRedo(ALL)).toBeUndefined();
    expect(store.redoOriginPart(A, { kind: "clip", id: "c", timeline: "main" }).ok).toBe(true);
    expect(get(store, "opacity")).toBe(0.5);
  });

  it("not from before the project was opened, though undo goes there", () => {
    const store = open();
    set(store, "transform.x", 1, A);
    set(store, "opacity", 0.5, A);
    store.undoLatest(ALL);
    const again = reopened(store);
    expect(again.latestToRedo(ALL)).toBeUndefined();
    expect(again.canRedoOrigin(A)).toBe(true);
    expect(again.undoLatest(ALL).ok).toBe(true);
    expect(again.latestToRedo(ALL)?.origin).toBe(A);
  });

  it("nothing while the project is locked, and it is still there after", () => {
    const store = open();
    set(store, "opacity", 0.5, A);
    const lock = (tags: object[]) => store.execute({ type: "project.setTags", params: { tags } });
    expect(lock([{ name: "定稿", locked: true }]).ok).toBe(true);
    expect(store.undoLatest([A])).toMatchObject({ ok: false, error: { code: "project-locked" } });
    expect(store.undoOriginPart(A, ["timelines"])).toMatchObject({
      ok: false,
      error: { code: "project-locked" },
    });
    expect(lock([]).ok).toBe(true);
    expect(store.undoLatest([A]).ok).toBe(true);
  });
});
