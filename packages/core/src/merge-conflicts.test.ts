/** Conflicts of a batch of files from outside: both sides of each, and what it is in words. */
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

/** What was changed outside, as a batch from what the editor last wrote. */
function change(base: ReadonlyMap<string, string>, edit: (files: Files) => void): FileChange[] {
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

/** Merges without knowing the files outside of the batch. */
const merge = (store: ProjectStore, batch: readonly FileChange[]) =>
  store.mergeFiles(batch, { origin: folderBatch("merge-1"), baseOf: undefined });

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

const main = (store: ProjectStore) => store.getState().timelines["main"] as Json;
const clip = (store: ProjectStore, id = "clip_title") => main(store).clips[id];

const only = (result: MergeResult): MergeConflict => {
  const ok = merged(result);
  expect(ok.conflicts).toHaveLength(1);
  return ok.conflicts[0] as MergeConflict;
};

describe("conflicts of a merge", () => {
  it("without the files outside of it, keeps the editor's side of what it starts to point at", () => {
    const store = open();
    const base = written(store);
    run(store, "asset.remove", { asset: "raw-footage" });
    const batch = change(base, (files) =>
      editJson(files, MAIN, (document) => {
        const track = document.tracks.find((each: Json) => each.id === "track_video");
        const source = { kind: "video", media: { asset: "raw-footage" } };
        track.clips.push({ id: "clip_raw", start: "40", duration: "1", source });
        document.name = "外面改的名字";
      }),
    );
    // assets.json is not in the batch, and nobody knows what the folder has of it: the asset counts as still there, so the clip is the editor's side of a conflict.
    const conflict = only(merge(store, batch));
    expect(conflict).toMatchObject({
      kind: "removed-link",
      path: ["timelines", "main", "clips", "clip_raw"],
      ours: undefined,
      label: "片段“clip_raw”",
    });
    expect(clip(store, "clip_raw")).toBeUndefined();
    expect(main(store).name).toBe("外面改的名字");
    expect(store.exportFiles().problems).toEqual([]);
  });

  it("say both sides of a value, and what it is in words", () => {
    const store = open();
    const base = written(store);
    run(store, "clip.update", {
      timeline: "main",
      clip: "clip_title",
      changes: { name: "这里的" },
    });
    const batch = change(base, (files) =>
      editJson(files, MAIN, (document) => {
        clipIn(document, "clip_title").name = "外面的";
      }),
    );
    expect(only(merge(store, batch))).toEqual({
      file: MAIN,
      path: ["timelines", "main", "clips", "clip_title", "name"],
      kind: "value",
      label: "片段“这里的”的 name",
      ours: "这里的",
      theirs: "外面的",
    });
  });

  it("say both sides of lines of code", () => {
    const store = open();
    run(store, "file.write", { path: CODE, text: "a\nb\nc\nd\n" });
    const base = written(store);
    run(store, "file.write", { path: CODE, text: "a\nB 这里\nc\nd\n" });
    const batch = change(base, (files) => files.set(CODE, "a\nB 外面\nc\nD\n"));
    expect(only(merge(store, batch))).toEqual({
      file: CODE,
      path: ["files", CODE],
      kind: "lines",
      label: "code/animate.js 第 2 行",
      lines: { from: 1, to: 2 },
      ours: "B 这里\n",
      theirs: "B 外面\n",
      // What taking the other side finds the place by.
      around: { before: "a\n", after: "c\n" },
    });
  });

  it("say both sides of a whole file of code", () => {
    const store = open();
    run(store, "file.write", { path: "code/gone.js", text: "x\n" });
    const base = written(store);
    run(store, "file.write", { path: "code/gone.js", text: "x 这里\n" });
    const batch = change(base, (files) => files.delete("code/gone.js"));
    expect(only(merge(store, batch))).toMatchObject({
      kind: "file",
      label: "文件 code/gone.js",
      ours: "x 这里\n",
      theirs: undefined,
    });
  });

  it("say both orders of tracks", () => {
    const store = open();
    const base = written(store);
    const tracks = orderedTracks(main(store)).map(({ id }) => id);
    const [first, second, last] = [tracks[0], tracks[1], tracks.at(-1)] as string[];
    run(store, "track.move", { timeline: "main", track: last, before: first });
    const batch = change(base, (files) =>
      editJson(files, MAIN, (document) => {
        const moved = document.tracks.splice(1, 1);
        document.tracks.push(...moved);
      }),
    );
    const conflict = only(merge(store, batch));
    expect(conflict).toMatchObject({
      kind: "order",
      path: ["timelines", "main", "tracks"],
      label: "时间轴“主线”的轨道顺序",
      ours: [last, ...tracks.slice(0, -1)],
    });
    expect(conflict.theirs).toEqual([...tracks.filter((id) => id !== second), second]);
  });

  it("say both files of an asset", () => {
    const store = open();
    const base = written(store);
    const other = "sha256-UaRlWzVDiJrgB8CHNeq2VDHD-J0Xdq2jP9bQj0Ie4mI=";
    run(store, "asset.update", {
      asset: "interview",
      changes: { hash: other, size: 10 },
    });
    const batch = change(base, (files) =>
      editJson(files, "assets.json", (document) => {
        document.assets.interview.hash = "sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
        document.assets.interview.size = 11;
      }),
    );
    const conflict = only(merge(store, batch));
    expect(conflict).toMatchObject({
      kind: "asset-file",
      path: ["assets", "interview", "hash"],
      ours: other,
    });
  });
});
