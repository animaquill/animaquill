/** Taking the other side of a conflict of a merge: what the file has where the editor's stayed. */
import { describe, expect, it } from "vitest";
import { loadFixture } from "../../schema/scripts/fixture.ts";
import type { FileChange, MergeConflict } from "./merge-files.ts";
import { orderedTracks } from "./model.ts";
import {
  ProjectStore,
  folderBatch,
  type CommandCall,
  type CommandResult,
  type ExecuteOptions,
  type MergeResult,
} from "./store.ts";

const MAIN = "timelines/main/timeline.json";
const CODE = "code/animate.js";

type Files = Map<string, string>;
// Documents as JSON, which is what these tests change.
type Json = any;

function open(): ProjectStore {
  const files = loadFixture("v1");
  const manifest = JSON.parse(files.get("animaquill.json") as string);
  delete manifest.tags;
  files.set("animaquill.json", JSON.stringify(manifest));
  const { store } = ProjectStore.open(files);
  if (!store) throw new Error("fixture did not open");
  return store;
}

/** What the editor last wrote into the folder. */
const written = (store: ProjectStore) => store.exportFiles().files;

/** What something else changed in the folder since, as a batch. */
function edited(base: ReadonlyMap<string, string>, edit: (files: Files) => void): FileChange[] {
  const next = new Map(base);
  edit(next);
  return [...new Set([...base.keys(), ...next.keys()])]
    .filter((path) => base.get(path) !== next.get(path))
    .map((path) => ({ path, base: base.get(path), text: next.get(path) }));
}

function editJson(files: Files, path: string, edit: (document: Json) => void): void {
  const document = JSON.parse(files.get(path) as string);
  edit(document);
  files.set(path, JSON.stringify(document, null, 2));
}

const clipIn = (document: Json, id: string) =>
  document.tracks.flatMap((track: Json) => track.clips).find((item: Json) => item.id === id);

const merge = (store: ProjectStore, batch: readonly FileChange[]) => {
  const folder = written(store);
  return store.mergeFiles(batch, {
    origin: folderBatch("1"),
    baseOf: (path) => folder.get(path),
  });
};

function merged(result: MergeResult) {
  if (!result.ok) throw new Error(`${result.error.code}: ${JSON.stringify(result.error.params)}`);
  return result;
}

function success(result: CommandResult) {
  if (!result.ok) throw new Error(`${result.error.code}: ${JSON.stringify(result.error.params)}`);
  return result;
}

const run = (store: ProjectStore, type: string, params: unknown, options: ExecuteOptions = {}) =>
  success(store.execute({ type, params } as CommandCall, options));

const take = (store: ProjectStore, conflict: MergeConflict) =>
  store.execute({ type: "conflict.take", params: { conflict } });

const main = (store: ProjectStore) => store.getState().timelines["main"] as Json;
const clip = (store: ProjectStore, id = "clip_title") => main(store).clips[id];

const only = (result: MergeResult): MergeConflict => {
  const ok = merged(result);
  expect(ok.conflicts).toHaveLength(1);
  return ok.conflicts[0] as MergeConflict;
};

describe("conflict.take", () => {
  it("takes the other value, which goes back with undo", () => {
    const store = open();
    const base = written(store);
    run(store, "clip.update", {
      timeline: "main",
      clip: "clip_title",
      changes: { name: "这里的" },
    });
    const batch = edited(base, (files) =>
      editJson(files, MAIN, (document) => {
        clipIn(document, "clip_title").name = "外面的";
      }),
    );
    const conflict = only(merge(store, batch));
    const before = store.getState();
    success(take(store, conflict));
    expect(clip(store).name).toBe("外面的");
    // Once more changes nothing.
    expect(success(take(store, conflict)).patches).toEqual([]);
    expect(store.undo().ok).toBe(true);
    expect(store.getState()).toEqual(before);
  });

  it("takes the other lines, found by what they are, also after other lines moved", () => {
    const store = open();
    run(store, "file.write", { path: CODE, text: "a\nb\nc\nd\n" });
    const base = written(store);
    run(store, "file.write", { path: CODE, text: "a\nB 这里\nc\nd\n" });
    const conflict = only(
      merge(
        store,
        edited(base, (files) => files.set(CODE, "a\nB\nc\n")),
      ),
    );
    run(store, "file.write", { path: CODE, text: "新的一行\na\nB 这里\nc\n" });
    success(take(store, conflict));
    expect(store.getState().files[CODE]).toBe("新的一行\na\nB\nc\n");
  });

  it("does not find lines that are there twice, or not any more", () => {
    const store = open();
    run(store, "file.write", { path: CODE, text: "a\nb\nc\n" });
    const base = written(store);
    run(store, "file.write", { path: CODE, text: "a\nB 这里\nc\n" });
    const conflict = only(
      merge(
        store,
        edited(base, (files) => files.set(CODE, "a\nB\nc\n")),
      ),
    );
    for (const text of ["a\nB 这里\nc\na\nB 这里\nc\n", "a\nB 又改了\nc\n"]) {
      run(store, "file.write", { path: CODE, text });
      const result = take(store, conflict);
      expect(result.ok || result.error).toMatchObject({
        code: "conflict-not-taken",
        params: { why: "not-found" },
      });
      expect(store.getState().files[CODE]).toBe(text);
    }
  });

  it("takes the other whole file of code, also where it was taken away", () => {
    const store = open();
    run(store, "file.write", { path: "code/gone.js", text: "x\n" });
    const base = written(store);
    run(store, "file.write", { path: "code/gone.js", text: "x 这里\n" });
    const conflict = only(
      merge(
        store,
        edited(base, (files) => files.delete("code/gone.js")),
      ),
    );
    success(take(store, conflict));
    expect(store.getState().files["code/gone.js"]).toBeUndefined();
  });

  it("takes the other order", () => {
    const store = open();
    const base = written(store);
    const tracks = orderedTracks(main(store)).map(({ id }) => id);
    const [first, last] = [tracks[0], tracks.at(-1)] as string[];
    run(store, "track.move", { timeline: "main", track: last, before: first });
    const batch = edited(base, (files) =>
      editJson(files, MAIN, (document) => {
        const moved = document.tracks.splice(1, 1);
        document.tracks.push(...moved);
      }),
    );
    const conflict = only(merge(store, batch));
    success(take(store, conflict));
    expect(orderedTracks(main(store)).map(({ id }) => id)).toEqual(conflict.theirs);
  });

  it("brings back what the editor took away, where the other side changed it", () => {
    const store = open();
    const base = written(store);
    const marker = main(store).markers["marker_turn"];
    run(store, "marker.remove", { timeline: "main", marker: "marker_turn" });
    const batch = edited(base, (files) =>
      editJson(files, MAIN, (document) => {
        document.markers.find((each: Json) => each.id === "marker_turn").name = "外面的";
      }),
    );
    const conflict = only(merge(store, batch));
    expect(conflict).toMatchObject({ kind: "value", ours: undefined });
    success(take(store, conflict));
    expect(main(store).markers["marker_turn"]).toEqual({ ...marker, name: "外面的" });
    expect(store.exportFiles().problems).toEqual([]);
  });

  it("brings back a whole track in its place, or after the others", () => {
    const store = open();
    run(store, "track.add", { timeline: "main", id: "track_extra", kind: "video" });
    const base = written(store);
    run(store, "track.remove", { timeline: "main", track: "track_extra" });
    const batch = edited(base, (files) =>
      editJson(files, MAIN, (document) => {
        document.tracks.find((each: Json) => each.id === "track_extra").name = "外面的";
      }),
    );
    const conflict = only(merge(store, batch));
    expect(conflict).toMatchObject({
      kind: "value",
      path: ["timelines", "main", "tracks", "track_extra"],
      ours: undefined,
      theirs: { name: "外面的", kind: "video" },
    });
    success(take(store, conflict));
    expect(orderedTracks(main(store)).at(-1)).toMatchObject({
      id: "track_extra",
      name: "外面的",
    });
    expect(store.exportFiles().problems).toEqual([]);
  });

  it("does not write over what changed there since", () => {
    const store = open();
    const base = written(store);
    run(store, "clip.update", {
      timeline: "main",
      clip: "clip_title",
      changes: { name: "这里的" },
    });
    const batch = edited(base, (files) =>
      editJson(files, MAIN, (document) => {
        clipIn(document, "clip_title").name = "外面的";
      }),
    );
    const conflict = only(merge(store, batch));
    run(store, "clip.update", {
      timeline: "main",
      clip: "clip_title",
      changes: { name: "又改了" },
    });
    const result = take(store, conflict);
    expect(result.ok || result.error).toMatchObject({
      code: "conflict-not-taken",
      params: { why: "changed", file: MAIN },
    });
    expect(clip(store).name).toBe("又改了");
  });

  it("does not leave anything pointing at nothing", () => {
    const store = open();
    const base = written(store);
    run(store, "clip.remove", { timeline: "main", clips: ["clip_title"] });
    const batch = edited(base, (files) =>
      editJson(files, MAIN, (document) => {
        clipIn(document, "clip_title").name = "外面的";
      }),
    );
    const conflict = only(merge(store, batch));
    expect(conflict).toMatchObject({ path: ["timelines", "main", "clips", "clip_title"] });
    // The track of the clip is gone now too: the clip would be on nothing.
    const before = store.getState();
    run(store, "track.remove", { timeline: "main", track: "track_video" });
    const result = take(store, conflict);
    expect(result.ok || result.error).toMatchObject({
      code: "conflict-not-taken",
      params: { why: "would-break" },
    });
    expect(clip(store)).toBeUndefined();
    expect(before.timelines["main"]?.tracks["track_video"]).toBeDefined();
  });

  it("is for people only", () => {
    const store = open();
    const base = written(store);
    run(store, "clip.update", {
      timeline: "main",
      clip: "clip_title",
      changes: { name: "这里的" },
    });
    const batch = edited(base, (files) =>
      editJson(files, MAIN, (document) => {
        clipIn(document, "clip_title").name = "外面的";
      }),
    );
    const conflict = only(merge(store, batch));
    const result = store.execute(
      { type: "conflict.take", params: { conflict } },
      { origin: "ai:task" },
    );
    expect(result.ok || result.error.code).toBe("user-only");
  });
});
