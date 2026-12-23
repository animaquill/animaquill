/**
 * Taking back one thing of what an AI task did, `undoOriginPart`, and what of it hangs together,
 * `partsOf`. The random test is in fuzz-undo-parts.test.ts.
 */
import { createProject, toSeconds } from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import {
  ProjectStore,
  USER,
  aiTask,
  type CommandCall,
  type Origin,
  type PartUndoResult,
} from "./store.ts";
import { timelineLength } from "./model.ts";
import type { PartSelection, UndoPart } from "./undo-parts.ts";
import { isUndoRecord } from "./undo-record.ts";

const AI = aiTask("turn");
const color = { kind: "color", color: "#112233" };

/**
 * Three clips on the first track, with room after each: c 0–8, d 10–18, e 20–28. The timeline has a
 * length of its own, unlike a new one, which ends with its last clip.
 */
function open(): ProjectStore {
  const store = ProjectStore.create(createProject({ name: "一处一处" }));
  const [section = ""] = Object.keys(main(store).sections);
  run(
    store,
    "setup",
    { type: "section.update", params: { timeline: "main", section, duration: "10" } },
    { type: "track.add", params: { timeline: "main", id: "v", kind: "video" } },
    ...["c", "d", "e"].map((id, index) => add(id, String(index * 10), "8")),
  );
  return store;
}

const add = (id: string, start: string, duration: string, track = "v"): CommandCall => ({
  type: "clip.add",
  params: { timeline: "main", track, id, start, duration, source: color },
});
const move = (...clips: [string, string][]): CommandCall => ({
  type: "clip.move",
  params: { timeline: "main", clips: clips.map(([clip, start]) => ({ clip, start })) },
});
const edit = (...edits: [string, string, unknown][]): CommandCall => ({
  type: "property.edit",
  params: {
    timeline: "main",
    edits: edits.map(([clip, path, value]) => ({ owner: { clip }, path, op: "set", value })),
  },
});
const remove = (clips: string[], ripple = false): CommandCall => ({
  type: "clip.remove",
  params: { timeline: "main", clips, ...(ripple && { ripple }) },
});

function run(store: ProjectStore, origin: Origin, ...calls: CommandCall[]): void {
  const result = store.executeBatch(calls, { origin });
  if (!result.ok) throw new Error(`${result.error.code} ${JSON.stringify(result.error.params)}`);
}

const clip = (id: string) => ({ kind: "clip", id, timeline: "main" }) as const;
const at = (...path: string[]) => ["timelines", "main", ...path];
const property = (id: string, path: string) => at("clips", id, "properties", path);
const main = (store: ProjectStore) => store.getState().timelines["main"]!;
const value = (store: ProjectStore, id: string, path: string) =>
  main(store).clips[id]?.properties?.[path];
const length = (store: ProjectStore) => toSeconds(timelineLength(main(store)));

function reopened(store: ProjectStore): ProjectStore {
  const records = store.loggedOrigins.map((origin) => store.saveUndo(origin));
  expect(records.every(isUndoRecord)).toBe(true);
  const { store: again } = ProjectStore.fromUpdates([store.encodeState()]);
  if (!again) throw new Error("did not open again");
  again.restoreUndo(JSON.parse(JSON.stringify(records)) as unknown[]);
  return again;
}

function went(result: PartUndoResult) {
  if (!result.ok) throw new Error(`${result.error.code} ${result.error.obstacle}`);
  return result;
}

/** The parts as one line each, without those that only made room. */
const lines = (parts: readonly UndoPart[]) =>
  parts
    .filter(({ follows }) => !follows)
    .map(
      ({ objects, state, blocked }) =>
        `${objects.map(({ kind, id }) => `${kind} ${id}`).join(", ")}: ${blocked ?? state}`,
    );

describe("taking back one thing of a task", () => {
  it("leaves the rest where it is, and the task takes back what is left", () => {
    const store = open();
    const before = store.getState();
    run(store, AI, edit(["c", "opacity", 0.1], ["d", "opacity", 0.2], ["e", "opacity", 0.3]));
    const all = store.getState();
    expect(went(store.undoOriginPart(AI, clip("d")))).toMatchObject({ kept: [], along: [] });
    expect([value(store, "c", "opacity"), value(store, "d", "opacity")]).toEqual([0.1, undefined]);
    expect(value(store, "e", "opacity")).toBe(0.3);
    expect(lines(store.partsOf(AI))).toEqual(["clip c: done", "clip e: done", "clip d: undone"]);
    went(store.redoOriginPart(AI, clip("d")));
    expect(store.getState()).toEqual(all);
    went(store.undoOriginPart(AI, clip("d")));
    expect(store.undoOrigin(AI)).toMatchObject({ ok: true, kept: [] });
    expect(store.getState()).toEqual(before);
    expect(lines(store.partsOf(AI)).toSorted()).toEqual([
      "clip c: undone",
      "clip d: undone",
      "clip e: undone",
    ]);
  });

  it("takes a single property, several things, or whatever is below a path", () => {
    const store = open();
    run(store, AI, edit(["c", "opacity", 0.1], ["c", "transform.x", 5], ["d", "opacity", 0.2]));
    went(store.undoOriginPart(AI, property("c", "opacity")));
    expect([value(store, "c", "opacity"), value(store, "c", "transform.x")]).toEqual([
      undefined,
      5,
    ]);
    went(store.undoOriginPart(AI, [clip("d"), property("c", "transform.x")]));
    expect(value(store, "c", "transform.x")).toBeUndefined();
    expect(value(store, "d", "opacity")).toBeUndefined();
    went(store.redoOriginPart(AI, at("clips", "c")));
    expect([value(store, "c", "opacity"), value(store, "c", "transform.x")]).toEqual([0.1, 5]);
    expect(value(store, "d", "opacity")).toBeUndefined();
  });

  it("takes all that the task wrote at one place, over several batches", () => {
    const store = open();
    run(store, AI, edit(["c", "opacity", 0.1]));
    run(store, AI, edit(["d", "opacity", 0.2]));
    run(store, AI, edit(["c", "opacity", 0.3]));
    expect(store.partsOf(AI)).toHaveLength(2);
    went(store.undoOriginPart(AI, clip("c")));
    expect(value(store, "c", "opacity")).toBeUndefined();
    went(store.redoOriginPart(AI, clip("c")));
    expect(value(store, "c", "opacity")).toBe(0.3);
  });

  it("keeps when each half was made, so the order in time stays", () => {
    const store = open();
    run(store, AI, edit(["c", "opacity", 0.1], ["d", "opacity", 0.2]));
    const made = store.saveUndo(AI)?.done[0]?.made;
    run(store, USER, edit(["e", "opacity", 0.9]));
    went(store.undoOriginPart(AI, clip("c")));
    expect(store.saveUndo(AI)?.done[0]?.made).toBe(made);
    expect(store.latestToUndo([USER, AI])?.origin).toBe(USER);
  });

  it("has nothing to do for the person, for what the task did not write, or twice", () => {
    const store = open();
    run(store, AI, edit(["c", "opacity", 0.1]));
    const code = (result: PartUndoResult) => (result.ok ? "ok" : result.error.code);
    expect(code(store.undoOriginPart(USER, clip("c")))).toBe("undo-one-by-one");
    expect(code(store.undoOriginPart(AI, clip("d")))).toBe("nothing-to-undo");
    expect(code(store.redoOriginPart(AI, clip("c")))).toBe("nothing-to-undo");
    expect(code(store.undoOriginPart(AI, []))).toBe("nothing-to-undo");
    expect(code(store.undoOriginPart(AI, clip("c")))).toBe("ok");
    expect(code(store.undoOriginPart(AI, clip("c")))).toBe("nothing-to-undo");
    expect(store.partsOf(USER)).toEqual([]);
    expect(store.partsOf(aiTask("nobody"))).toEqual([]);
  });

  it("leaves what people changed since, and can once they took that back", () => {
    const store = open();
    run(store, AI, edit(["c", "opacity", 0.1], ["c", "transform.x", 5]));
    run(store, USER, edit(["c", "opacity", 0.9]));
    expect(lines(store.partsOf(AI))).toEqual(["clip c: changed", "clip c: done"]);
    expect(store.undoOriginPart(AI, property("c", "opacity"))).toMatchObject({
      ok: false,
      error: { code: "undo-blocked", obstacle: "changed", conflicts: [property("c", "opacity")] },
    });
    expect(went(store.undoOriginPart(AI, clip("c")))).toMatchObject({
      kept: [property("c", "opacity")],
      obstacle: "changed",
    });
    expect(value(store, "c", "opacity")).toBe(0.9);
    store.undo();
    expect(lines(store.partsOf(AI))).toEqual(["clip c: done", "clip c: undone"]);
    went(store.undoOriginPart(AI, property("c", "opacity")));
    expect(value(store, "c", "opacity")).toBeUndefined();
  });

  it("goes back to what people wrote in between", () => {
    const store = open();
    run(store, AI, edit(["c", "opacity", 0.1]));
    run(store, USER, edit(["c", "opacity", 0.5]));
    run(store, AI, edit(["c", "opacity", 0.7]));
    expect(went(store.undoOriginPart(AI, clip("c"))).kept).toEqual([property("c", "opacity")]);
    expect(value(store, "c", "opacity")).toBe(0.5);
  });

  it("knows every place of a change of so many that its record only has the objects", () => {
    const store = open();
    const paths = Array.from({ length: 200 }, (_, index) => `param.p${index}`);
    const many = ["c", "d", "e"].flatMap((id) =>
      paths.map((path): [string, string, unknown] => [id, path, 1]),
    );
    run(store, AI, edit(...many));
    expect(store.keptChanges().at(-1)).toMatchObject({ partial: true });
    expect(store.keptChanges().at(-1)?.paths).toHaveLength(3);
    expect(store.partsOf(AI).flatMap((part) => part.paths)).toHaveLength(600);
    run(store, AI, edit(["c", "opacity", 0.1]));
    expect(store.keptChanges().at(-1)).not.toHaveProperty("partial");
  });

  it("still shows what stayed after the whole task was taken back", () => {
    const store = open();
    run(store, AI, edit(["c", "opacity", 0.1], ["d", "opacity", 0.2]));
    run(store, USER, edit(["c", "opacity", 0.9]));
    expect(store.undoOrigin(AI)).toMatchObject({ ok: true, obstacle: "changed" });
    expect(lines(store.partsOf(AI))).toEqual(["clip c: changed", "clip d: undone"]);
    expect(store.canUndoOrigin(AI)).toBe(false);
    expect(reopened(store).partsOf(AI)).toEqual(store.partsOf(AI));
  });

  it("can do again what was taken back before the task went on, but not under what it wrote", () => {
    const store = open();
    run(store, AI, edit(["c", "opacity", 0.1], ["d", "opacity", 0.2]));
    store.undoOriginPart(AI, [clip("c"), clip("d")]);
    run(store, AI, edit(["c", "opacity", 0.6]));
    expect(lines(store.partsOf(AI))).toEqual(["clip c: done", "clip d: undone"]);
    expect(store.canRedoOrigin(AI)).toBe(false);
    went(store.redoOriginPart(AI, clip("d")));
    expect([value(store, "c", "opacity"), value(store, "d", "opacity")]).toEqual([0.6, 0.2]);
  });
});

describe("what goes together", () => {
  it("both sides of a cut", () => {
    const store = open();
    const before = store.getState();
    const cut = {
      type: "clip.split",
      params: { timeline: "main", clip: "c", at: "3", piece: "p" },
    };
    run(store, AI, cut, edit(["d", "opacity", 0.2]));
    expect(lines(store.partsOf(AI))).toEqual(["clip p, clip c: done", "clip d: done"]);
    const result = went(store.undoOriginPart(AI, clip("p")));
    expect(result.along).toContainEqual(at("clips", "c", "duration"));
    expect(main(store).clips["c"]).toEqual(before.timelines["main"]?.clips["c"]);
    expect(main(store).clips["p"]).toBeUndefined();
    went(store.redoOriginPart(AI, clip("c")));
    expect(main(store).clips["p"]?.start).toBe("3");
  });

  it("neither side of a cut once people changed one of them", () => {
    const store = open();
    const cut = {
      type: "clip.split",
      params: { timeline: "main", clip: "c", at: "3", piece: "p" },
    };
    run(store, AI, cut);
    run(store, USER, edit(["p", "opacity", 0.4]));
    expect(lines(store.partsOf(AI))).toEqual(["clip p, clip c: changed"]);
    const before = store.getState();
    expect(store.undoOriginPart(AI, clip("c"))).toMatchObject({ ok: false });
    expect(store.getState()).toBe(before);
  });

  it("everything a ripple moved", () => {
    const store = open();
    const before = main(store).clips;
    run(store, AI, remove(["c"], true));
    expect(main(store).clips["e"]?.start).toBe("12");
    expect(store.partsOf(AI).filter(({ follows }) => !follows)).toHaveLength(1);
    went(store.undoOriginPart(AI, clip("e")));
    expect(main(store).clips).toEqual(before);
  });

  it("not clips that were only moved or removed in one call", () => {
    const store = open();
    run(store, AI, move(["c", "1"], ["d", "11"]), remove(["e"]));
    expect(lines(store.partsOf(AI))).toEqual(["clip c: done", "clip d: done", "clip e: done"]);
    went(store.undoOriginPart(AI, clip("d")));
    expect([main(store).clips["c"]?.start, main(store).clips["d"]?.start]).toEqual(["1", "10"]);
    went(store.undoOriginPart(AI, clip("e")));
    expect(main(store).clips["e"]?.start).toBe("20");
  });

  it("linked clips, which would get out of step", () => {
    const store = open();
    run(store, "setup", { type: "clip.link", params: { timeline: "main", clips: ["c", "d"] } });
    run(store, AI, move(["c", "1"], ["d", "11"], ["e", "21"]));
    expect(lines(store.partsOf(AI))).toEqual(["clip c, clip d: done", "clip e: done"]);
  });

  it("a clip that was put over another one, and what that lost", () => {
    const store = open();
    const params = { timeline: "main", clips: [{ clip: "e", start: "12" }], overlap: "overwrite" };
    run(store, AI, { type: "clip.move", params });
    const [part] = store.partsOf(AI);
    expect(part?.objects.map(({ id }) => id)).toEqual(expect.arrayContaining(["d", "e"]));
  });

  it("clips that changed places, whichever was moved when", () => {
    const store = open();
    run(store, AI, move(["c", "40"]));
    run(store, AI, move(["d", "0"]));
    const parts = store.partsOf(AI);
    const c = parts.findIndex(({ objects }) => objects[0]?.id === "c");
    const d = parts.findIndex(({ objects }) => objects[0]?.id === "d");
    expect(parts[c]?.along).toEqual([d]);
    expect(parts[d]?.along).toEqual([]);
    const result = went(store.undoOriginPart(AI, clip("c")));
    expect(result.along).toContainEqual(at("clips", "d", "start"));
    expect([main(store).clips["c"]?.start, main(store).clips["d"]?.start]).toEqual(["0", "10"]);
  });

  it("not a clip whose place somebody else took", () => {
    const store = open();
    run(store, AI, move(["c", "40"]));
    run(store, USER, move(["d", "0"]));
    expect(lines(store.partsOf(AI))).toEqual(["clip c: inUse"]);
    expect(store.undoOriginPart(AI, clip("c"))).toMatchObject({
      ok: false,
      error: { obstacle: "inUse" },
    });
    expect(main(store).clips["c"]?.start).toBe("40");
  });
});

describe("what other things need", () => {
  const track: CommandCall = {
    type: "track.add",
    params: { timeline: "main", id: "n", kind: "video" },
  };

  it("a track stays while a clip is on it, and goes with it", () => {
    const store = open();
    const before = store.getState();
    run(store, AI, track, add("x", "0", "4", "n"));
    expect(lines(store.partsOf(AI))).toEqual(["track n: inUse", "clip x: done"]);
    const only = { kind: "track", id: "n", timeline: "main" } as const;
    expect(store.undoOriginPart(AI, only)).toMatchObject({
      ok: false,
      error: { code: "undo-blocked", obstacle: "inUse" },
    });
    went(store.undoOriginPart(AI, [only, clip("x")]));
    expect(store.getState()).toEqual(before);
    // Nor can the clip be done again without its track.
    expect(went(store.redoOriginPart(AI, clip("x"))).along).toEqual([at("tracks", "n")]);
    expect(main(store).clips["x"]?.track).toBe("n");
  });

  it("a scene stays while a clip of a person shows it", () => {
    const store = open();
    run(store, AI, {
      type: "scene.add",
      params: {
        id: "s",
        manifest: { name: "场景", entry: "index.html", runtime: 1 },
        files: { "index.html": "<p>1</p>" },
      },
    });
    const scene = { kind: "scene", id: "s" } as const;
    const source = { kind: "scene", scene: "s" };
    run(store, USER, {
      type: "clip.add",
      params: { timeline: "main", track: "v", id: "x", start: "40", duration: "2", source },
    });
    expect(lines(store.partsOf(AI))).toEqual(["scene s, file scenes/s/index.html: inUse"]);
    expect(store.undoOriginPart(AI, scene)).toMatchObject({ error: { obstacle: "inUse" } });
    store.undo();
    went(store.undoOriginPart(AI, scene));
    expect(store.getState().files["scenes/s/index.html"]).toBeUndefined();
  });

  it("a clip that comes back brings the track that went without it", () => {
    const store = open();
    run(store, "setup", track, add("x", "0", "4", "n"));
    store.setTidying({ emptyTracks: true });
    run(store, AI, remove(["x"]));
    expect(main(store).tracks["n"]).toBeUndefined();
    const result = went(store.undoOriginPart(AI, clip("x")));
    expect(result.along).toEqual([at("tracks", "n")]);
    expect(main(store).clips["x"]?.track).toBe("n");
  });

  it("a clip cannot come back to a track that the task made and removed again", () => {
    const store = open();
    run(store, AI, track);
    run(store, USER, add("x", "0", "4", "n"));
    run(store, AI, remove(["x"]));
    run(store, AI, { type: "track.remove", params: { timeline: "main", track: "n" } });
    expect(lines(store.partsOf(AI))).toEqual(["track n: done", "clip x: inUse"]);
    expect(store.undoOriginPart(AI, clip("x"))).toMatchObject({
      ok: false,
      error: { obstacle: "inUse" },
    });
  });

  it("what an effect takes goes with the effect", () => {
    const store = open();
    const before = store.getState();
    run(
      store,
      AI,
      { type: "effect.add", params: { timeline: "main", clip: "c", id: "fx", type: "blur" } },
      edit(["c", "effect.fx.radius", 9]),
    );
    went(store.undoOriginPart(AI, property("c", "effect.fx.radius")));
    expect(main(store).clips["c"]?.effects?.["fx"]).toBeDefined();
    went(store.redoOriginPart(AI, property("c", "effect.fx.radius")));
    went(store.undoOriginPart(AI, at("clips", "c", "effects", "fx")));
    expect(store.getState()).toEqual(before);
  });
});

describe("a timeline that got longer", () => {
  it("does not tie the clips together that it got longer for", () => {
    const store = open();
    const start = length(store);
    run(store, AI, add("x", "100", "10"));
    run(store, AI, add("y", "110", "10"), add("z", "120", "10"));
    expect(length(store)).toBe(130);
    expect(lines(store.partsOf(AI))).toEqual(["clip x: done", "clip y: done", "clip z: done"]);
    went(store.undoOriginPart(AI, clip("y")));
    expect(length(store)).toBe(130);
    // Nothing needs the room of the last two any more.
    const along = went(store.undoOriginPart(AI, clip("z"))).along;
    expect(along).toHaveLength(1);
    expect(length(store)).toBe(110);
    went(store.undoOriginPart(AI, clip("x")));
    expect(length(store)).toBe(start);
    went(store.redoOriginPart(AI, clip("z")));
    expect(length(store)).toBe(130);
    expect(Object.keys(main(store).clips)).toEqual(expect.not.arrayContaining(["x", "y"]));
  });

  it("does not get shorter than what is on it", () => {
    const store = open();
    run(store, AI, add("x", "100", "10"));
    const section = store.partsOf(AI).find(({ follows }) => follows);
    expect(section?.blocked).toBe("inUse");
    const result = store.undoOriginPart(AI, section?.paths[0] as PartSelection);
    expect(result).toMatchObject({ ok: false, error: { obstacle: "inUse" } });
    expect(length(store)).toBe(110);
  });

  const shorten = (store: ProjectStore, duration: string) => {
    const [section = ""] = Object.keys(main(store).sections);
    const params = { timeline: "main", section, duration };
    run(store, USER, { type: "section.update", params });
  };

  it("does not do a clip again past the end that people gave it since", () => {
    const store = open();
    run(store, AI, add("x", "100", "10"));
    went(store.undoOriginPart(AI, clip("x")));
    shorten(store, "31");
    expect(lines(store.partsOf(AI))).toEqual(["clip x: inUse"]);
    expect(store.redoOriginPart(AI, clip("x"))).toMatchObject({
      ok: false,
      error: { code: "undo-blocked", obstacle: "inUse" },
    });
    expect([main(store).clips["x"], length(store)]).toEqual([undefined, 31]);
    // Long enough, it can.
    shorten(store, "200");
    expect(lines(store.partsOf(AI))).toEqual(["clip x: undone"]);
    went(store.redoOriginPart(AI, clip("x")));
    expect([main(store).clips["x"]?.start, length(store)]).toEqual(["100", 200]);
  });

  /** One that ends with its last clip, as a new one does. */
  function openFollowing(): ProjectStore {
    const store = open();
    const [section = ""] = Object.keys(main(store).sections);
    const params = { timeline: "main", section, clear: ["duration"] };
    run(store, USER, { type: "section.update", params });
    return store;
  }

  it.each([
    ["still has room for the others", "31"],
    ["is shorter than what is on it", "15"],
  ])("does nothing again past the end of one that people gave a length and %s", (_, duration) => {
    for (const again of [(store: ProjectStore) => store, reopened]) {
      let store = openFollowing();
      run(store, AI, add("x", "100", "10"), edit(["x", "opacity", 0.5], ["c", "opacity", 0.5]));
      expect(store.undoOrigin(AI)).toMatchObject({ ok: true, kept: [] });
      shorten(store, duration);
      store = again(store);
      expect(lines(store.partsOf(AI))).toEqual([
        "clip c: undone",
        "clip x: inUse",
        "clip x: inUse",
      ]);
      expect(store.redoOriginPart(AI, clip("x"))).toMatchObject({
        ok: false,
        error: { code: "undo-blocked", obstacle: "inUse" },
      });
      // The whole comes again without it, and says so.
      const result = store.redoOrigin(AI);
      expect(result).toMatchObject({ ok: true, obstacle: "inUse" });
      expect(result.ok && result.kept).toContainEqual(at("clips", "x"));
      expect(Object.keys(main(store).clips).toSorted()).toEqual(["c", "d", "e"]);
      expect([value(store, "c", "opacity"), length(store)]).toEqual([0.5, Number(duration)]);
      // It can still come once there is room.
      shorten(store, "200");
      went(store.redoOriginPart(AI, at("clips", "x")));
      expect([main(store).clips["x"]?.start, length(store)]).toEqual(["100", 200]);
    }
  });

  describe("that the task made shorter itself", () => {
    const whole = (store: ProjectStore) => {
      const [section = ""] = Object.keys(main(store).sections);
      return ["timelines", "main", "sections", section];
    };
    const setLength = (store: ProjectStore, duration: string): CommandCall => ({
      type: "section.update",
      params: { timeline: "main", section: whole(store).at(-1), duration },
    });

    /** The task moves e to 50–58, and cuts the timeline off at 40, or the other way round. */
    function cutOff(isTogether = false) {
      const store = open();
      shorten(store, "100");
      const calls = [move(["e", "50"]), setLength(store, "40")];
      if (isTogether) run(store, AI, ...calls);
      else for (const call of calls) run(store, AI, call);
      return { store, end: store.getState() };
    }

    it.each([
      ["in one batch", true],
      ["one after the other", false],
    ])("does everything again in any order, done %s", (_, isTogether) => {
      for (const again of [(store: ProjectStore) => store, reopened]) {
        for (const lengthFirst of [true, false]) {
          const { store: first, end } = cutOff(isTogether);
          const parts = [whole(first), clip("e")];
          went(first.undoOriginPart(AI, parts[0] as PartSelection));
          went(first.undoOriginPart(AI, parts[1] as PartSelection));
          let store = again(first);
          for (const part of lengthFirst ? parts : parts.toReversed()) {
            went(store.redoOriginPart(AI, part as PartSelection));
            store = again(store);
          }
          expect(store.getState()).toEqual(end);
        }
      }
    });

    /** All that was taken back, one thing after the other as it went. */
    const everythingAgain = (store: ProjectStore) => {
      while (store.canRedoOrigin(AI)) {
        expect(store.redoOrigin(AI)).toMatchObject({ ok: true, kept: [] });
      }
    };

    it.each([
      ["the length", true],
      ["the clip", false],
    ])("does it again without choosing parts, after %s went first", (_, lengthFirst) => {
      const { store, end } = cutOff();
      const parts = [whole(store), clip("e")];
      for (const part of lengthFirst ? parts : parts.toReversed()) {
        went(store.undoOriginPart(AI, part as PartSelection));
      }
      everythingAgain(store);
      expect(store.getState()).toEqual(end);
    });

    it("does it again where it got longer for a clip first", () => {
      const store = open();
      run(store, AI, add("x", "100", "10"));
      run(store, AI, setLength(store, "40"));
      const end = store.getState();
      went(store.undoOriginPart(AI, whole(store)));
      if (main(store).clips["x"]) went(store.undoOriginPart(AI, clip("x")));
      expect(length(store)).toBe(28);
      everythingAgain(store);
      expect(store.getState()).toEqual(end);
    });

    it("still does nothing past the end that people gave it after that", () => {
      const { store } = cutOff();
      went(store.undoOriginPart(AI, whole(store)));
      went(store.undoOriginPart(AI, clip("e")));
      went(store.redoOriginPart(AI, whole(store)));
      shorten(store, "45");
      expect(store.redoOriginPart(AI, clip("e"))).toMatchObject({
        ok: false,
        error: { obstacle: "inUse" },
      });
      expect(store.redoOrigin(AI)).toMatchObject({ ok: false, error: { obstacle: "inUse" } });
      expect(main(store).clips["e"]?.start).toBe("20");
    });
  });

  it("does not make way again for a clip that has no room", () => {
    const store = openFollowing();
    const clips = [{ clip: "c", start: "26" }];
    run(store, AI, {
      type: "clip.move",
      params: { timeline: "main", clips, overlap: "overwrite" },
    });
    expect(main(store).clips["e"]?.duration).toBe("6");
    went(store.undoOriginPart(AI, clip("c")));
    const before = main(store).clips;
    shorten(store, "31");
    expect(store.redoOrigin(AI)).toMatchObject({ ok: false, error: { obstacle: "inUse" } });
    expect(main(store).clips).toEqual(before);
  });

  it("brings the length along that the task gave the timeline for a clip", () => {
    const store = open();
    const [section = ""] = Object.keys(main(store).sections);
    const update = { timeline: "main", section, duration: "200" };
    run(store, AI, { type: "section.update", params: update }, add("x", "100", "10"));
    expect(store.undoOrigin(AI)).toMatchObject({ ok: true, kept: [] });
    expect(length(store)).toBe(28);
    went(store.redoOriginPart(AI, clip("x")));
    expect([main(store).clips["x"]?.start, length(store)]).toEqual(["100", 200]);
  });

  it("does a clip again where it was past the end already when it was taken back", () => {
    const store = openFollowing();
    run(store, AI, add("x", "100", "10"));
    shorten(store, "31");
    went(store.undoOriginPart(AI, clip("x")));
    went(store.redoOriginPart(AI, clip("x")));
    expect(store.undoOrigin(AI)).toMatchObject({ ok: true });
    expect(store.redoOrigin(AI)).toMatchObject({ ok: true, kept: [] });
    expect([main(store).clips["x"]?.start, length(store)]).toEqual(["100", 31]);
  });

  it("gives back any clip where the timeline ends with its last one", () => {
    const store = open();
    const [section = ""] = Object.keys(main(store).sections);
    const params = { timeline: "main", section, clear: ["duration"] };
    run(store, USER, { type: "section.update", params });
    const end = length(store);
    run(store, AI, add("x", "100", "10"));
    went(store.undoOriginPart(AI, clip("x")));
    expect(length(store)).toBe(end);
    went(store.redoOriginPart(AI, clip("x")));
    expect(length(store)).toBe(110);
  });

  it("gives back a clip that was past the end already when the task removed it", () => {
    const store = open();
    shorten(store, "15");
    run(store, AI, remove(["e"]), remove(["d"]));
    expect(lines(store.partsOf(AI))).toEqual(["clip e: done", "clip d: done"]);
    went(store.undoOriginPart(AI, clip("e")));
    expect([main(store).clips["e"]?.start, length(store)]).toEqual(["20", 15]);
  });
});

describe("transitions at both ends of a clip", () => {
  const fade = (duration: string) => ({ type: "fade", duration });
  const set = (edges: Record<string, unknown>): CommandCall => ({
    type: "clip.setTransition",
    params: { timeline: "main", clip: "c", ...edges },
  });
  const edges = (store: ProjectStore) =>
    ["enter", "exit"].map((edge) => {
      const { duration } = (main(store).clips["c"]?.[edge as "enter" | "exit"] ?? {}) as Partial<
        ReturnType<typeof fade>
      >;
      return duration;
    });

  it.each([
    ["one command", [set({ enter: fade("1"), exit: fade("6") })]],
    ["two commands", [set({ enter: fade("1") }), set({ exit: fade("6") })]],
  ])("go together where the clip has no room for what would be left: %s", (_, calls) => {
    const store = open();
    run(store, USER, set({ enter: fade("6") }));
    const before = store.getState();
    run(store, AI, ...calls);
    const enter = store
      .partsOf(AI)
      .find(({ paths }) => paths.some((path) => path.at(-1) === "enter"));
    expect(enter?.along).toHaveLength(1);
    expect(went(store.undoOriginPart(AI, at("clips", "c", "enter"))).along).toEqual([
      at("clips", "c", "exit"),
    ]);
    expect(store.getState()).toEqual(before);
  });

  it("come apart where there is room", () => {
    const store = open();
    run(store, AI, set({ enter: fade("1"), exit: fade("6") }));
    went(store.undoOriginPart(AI, at("clips", "c", "enter")));
    expect(edges(store)).toEqual([undefined, "6"]);
  });

  it("stay where the other one is of a person", () => {
    const store = open();
    run(store, USER, set({ enter: fade("6") }));
    run(store, AI, set({ enter: fade("1") }));
    run(store, USER, set({ exit: fade("6") }));
    expect(lines(store.partsOf(AI))).toEqual(["clip c: inUse"]);
    expect(store.undoOriginPart(AI, clip("c"))).toMatchObject({
      ok: false,
      error: { obstacle: "inUse" },
    });
    expect(edges(store)).toEqual(["1", "6"]);
    store.undo();
    went(store.undoOriginPart(AI, clip("c")));
    expect(edges(store)).toEqual(["6", undefined]);
  });
});

describe("a clip that was changed and then removed, and has no track to come back to", () => {
  const changes: Record<string, CommandCall> = {
    transition: {
      type: "clip.setTransition",
      params: { timeline: "main", clip: "x", enter: { type: "fade", duration: "1" } },
    },
    trim: {
      type: "clip.trim",
      params: { timeline: "main", clip: "x", end: "2" },
    },
  };
  const ways: Record<string, (store: ProjectStore) => { readonly ok: boolean }> = {
    undoOrigin: (store) => store.undoOrigin(AI),
    undoLatest: (store) => store.undoLatest([AI]),
    undoOriginPart: (store) => store.undoOriginPart(AI, clip("x")),
  };
  const cases = Object.keys(changes).flatMap((change) =>
    Object.keys(ways).flatMap((way) => [
      [change, way, "one batch"] as const,
      [change, way, "two batches"] as const,
    ]),
  );

  it.each(cases)("does not come back in part: %s, %s, %s", (change, way, batches) => {
    const store = open();
    run(
      store,
      "setup",
      { type: "track.add", params: { timeline: "main", id: "n", kind: "video" } },
      add("x", "0", "4", "n"),
    );
    const all = [changes[change]!, remove(["x"])];
    if (batches === "one batch") run(store, AI, ...all);
    else for (const call of all) run(store, AI, call);
    run(store, USER, { type: "track.remove", params: { timeline: "main", track: "n" } });
    const before = store.getState();
    const parts = store.partsOf(AI);
    expect(store.undoOutlook(AI)).toEqual({ direction: "undo", blocked: "inUse" });
    expect(ways[way]!(store)).toMatchObject({
      ok: false,
      error: { code: "undo-blocked", obstacle: "inUse" },
    });
    expect(store.getState()).toBe(before);
    expect(store.partsOf(AI)).toEqual(parts);
    const again = reopened(store);
    expect(Object.keys(main(again).clips)).toEqual(["c", "d", "e"]);
    expect(again.exportFiles().problems).toEqual([]);
    // Nothing is forgotten: once the track is there again, so can the clip be, as it was.
    store.undo();
    went(store.undoOriginPart(AI, clip("x")));
    expect(main(store).clips["x"]).toMatchObject({ track: "n", duration: "4" });
    expect(main(store).clips["x"]?.enter).toBeUndefined();
  });
});

describe("parts after a reload", () => {
  it("are the same, and go the same way", () => {
    const store = open();
    run(
      store,
      AI,
      { type: "clip.split", params: { timeline: "main", clip: "c", at: "3", piece: "p" } },
      edit(["d", "opacity", 0.2], ["e", "opacity", 0.3]),
      add("x", "100", "10"),
    );
    run(store, USER, edit(["e", "opacity", 0.9]));
    went(store.undoOriginPart(AI, clip("d")));
    const again = reopened(store);
    expect(again.partsOf(AI)).toEqual(store.partsOf(AI));
    for (const each of [store, again]) {
      went(each.redoOriginPart(AI, clip("d")));
      went(each.undoOriginPart(AI, clip("p")));
      expect(each.undoOrigin(AI)).toMatchObject({ ok: true, obstacle: "changed" });
    }
    expect(again.getState()).toEqual(store.getState());
    expect(again.partsOf(AI)).toEqual(store.partsOf(AI));
    expect(reopened(again).partsOf(AI)).toEqual(store.partsOf(AI));
  });

  it("are one for each batch in a record from before parts", () => {
    const store = open();
    run(store, AI, edit(["c", "opacity", 0.1], ["d", "opacity", 0.2]));
    run(store, AI, edit(["e", "opacity", 0.3]));
    const record = JSON.parse(JSON.stringify(store.saveUndo(AI))) as {
      done: { parts?: unknown }[];
    };
    for (const entry of record.done) delete entry.parts;
    expect(isUndoRecord(record)).toBe(true);
    const { store: again } = ProjectStore.fromUpdates([store.encodeState()]);
    again?.restoreUndo([record]);
    expect(lines(again?.partsOf(AI) ?? [])).toEqual(["clip c, clip d: done", "clip e: done"]);
  });

  it("leave out a record whose parts do not fit its steps", () => {
    const store = open();
    run(store, AI, edit(["c", "opacity", 0.1]));
    const record = store.saveUndo(AI)!;
    expect(isUndoRecord({ ...record, done: [{ ...record.done[0], parts: [0, 1] }] })).toBe(false);
    expect(isUndoRecord({ ...record, aside: { done: 1, undone: [] } })).toBe(false);
  });
});
