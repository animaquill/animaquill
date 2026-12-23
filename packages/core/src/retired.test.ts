import { readProject } from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { loadFixture } from "../../schema/scripts/fixture.ts";
import { ProjectStore } from "./store.ts";

/**
 * Projects are kept in the browser as Yjs documents, which still have what the format has no more:
 * it stays in the document, and neither the project nor its files have it. For files, see the test
 * of the same name in the schema.
 */

type Level = Y.Map<unknown>;

function sample(): { readonly store: ProjectStore; readonly main: Level; readonly root: Level } {
  const files = loadFixture("v1");
  // Without its locked tag, so that it can be changed.
  const manifest = JSON.parse(files.get("animaquill.json") as string);
  delete manifest.tags;
  files.set("animaquill.json", JSON.stringify(manifest));
  const { store } = ProjectStore.open(files);
  if (!store) throw new Error("the sample did not open");
  const root = store.doc.getMap<unknown>("project");
  return { store, root, main: (root.get("timelines") as Y.Map<Level>).get("main") as Level };
}

const at = (level: Level, ...path: string[]): Level =>
  path.reduce((map, key) => map.get(key) as Level, level);

const map = (fields: object): Level => new Y.Map(Object.entries(fields));

const LIBRARY_FILE = { library: "lib", path: "assets/logo.png" };

/** What a document from before could hold, by what it is about. */
const OLD: Readonly<Record<string, (levels: { root: Level; main: Level }) => void>> = {
  "libraries and their lock": ({ root }) => {
    root.set("libraries", map({ lib: { name: "素材库" } }));
    root.set("lock", map({ lib: { commit: "abc" } }));
  },
  "the presets of a scene": ({ root }) => {
    const scene = at(root, "scenes").get("title") as object;
    at(root, "scenes").set("title", { ...scene, presets: [{ name: "大", values: { size: 99 } }] });
  },
  "the beat grid": ({ main }) => void main.set("beatGrid", { bpm: 120, offset: "0" }),
  "transitions of the project": ({ main }) => {
    main.set("transitions", map({ tr_1: map({ type: "fade" }) }));
  },
  "buses, and what tracks send to them": ({ main }) => {
    main.set("mix", { ...(main.get("mix") as object), buses: { music: { volume: -6 } } });
    at(main, "tracks", "track_voice").set("sends", { reverb: -12 });
    at(main, "tracks", "track_voice").set("output", "music");
  },
  "groups of tracks": ({ main }) => void at(main, "tracks", "track_voice").set("group", "人声"),
  "clips of music and of libraries, with the joins at their edges": ({ main }) => {
    const clip = { start: "100", duration: "2", track: "track_overlay" };
    const clips = at(main, "clips");
    clips.set("old_music", map({ ...clip, source: { kind: "music", music: "theme" } }));
    const source = { kind: "scene", library: "lib", resource: "card" };
    clips.set("old_card", map({ ...clip, start: "102", source }));
    clips.set(
      "old_logo",
      map({ ...clip, start: "104", source: { kind: "image", media: LIBRARY_FILE } }),
    );
    main.set("joins/old_join/from", "old_music");
    main.set("joins/old_join/to", "old_card");
    main.set("joins/old_join/track", "track_overlay");
    main.set("joins/old_join/transition", { type: "fade", duration: "0.5" });
  },
  "what a version changes about such a clip": ({ main }) => {
    const clip = { start: "100", duration: "2", track: "track_overlay" };
    const source = { kind: "music", music: "theme" };
    at(main, "clips").set("old_music", map({ ...clip, source }));
    at(main, "overrides").set("language.en/clips/old_music/hidden", { value: true });
  },
  "transitions without a type": ({ main }) => {
    at(main, "clips", "clip_interview").set("exit", { transition: "tr_1", duration: "1" });
    at(main, "clips", "clip_logo").set("enter", {
      library: "lib",
      resource: "swirl",
      duration: "1",
    });
  },
  "values that are files of a library": ({ main }) => {
    const title = at(main, "clips", "clip_title");
    title.set("properties/param.logo", LIBRARY_FILE);
    title.set("properties/param.other", {
      keys: [
        { time: "0", value: { asset: "logo" } },
        { time: "1", value: LIBRARY_FILE },
      ],
    });
  },
  "changes of a version to a library": ({ main }) => {
    const version = at(main, "overrides");
    version.set("language.en/clips/clip_logo/source", {
      value: { kind: "image", media: LIBRARY_FILE },
      base: { kind: "image", media: { asset: "logo" } },
    });
    version.set("language.en/clips/clip_logo/properties/param.logo", {
      value: LIBRARY_FILE,
      base: 1,
    });
  },
};

describe("documents with what the format has no more", () => {
  it.each(Object.keys(OLD))("read and save without %s", (name) => {
    const { store, root, main } = sample();
    const state = store.getState();
    const { files } = store.exportFiles();
    OLD[name]?.({ root, main });
    // As the page that is open sees it, and as the next one opens it.
    const { store: reopened, damaged } = ProjectStore.fromUpdates([
      Y.encodeStateAsUpdate(store.doc),
    ]);
    expect(damaged).toBe(0);
    for (const each of [store, reopened as ProjectStore]) {
      expect(each.getState()).toEqual(state);
      const written = each.exportFiles();
      expect(written.problems).toEqual([]);
      expect(Object.fromEntries(written.files)).toEqual(Object.fromEntries(files));
    }
  });

  it("leaves it out of the join too, when only that is an old transition", () => {
    const { store, main } = sample();
    main.set("joins/join_1/transition", { transition: "tr_1", duration: "1" });
    const { timelines } = store.getState();
    expect(Object.keys(timelines["main"]?.joins ?? {})).toEqual(["join_2"]);
    expect(store.exportFiles().problems).toEqual([]);
  });

  it("goes on with commands next to it", () => {
    const { store, root, main } = sample();
    for (const add of Object.values(OLD)) add({ root, main });
    const outcome = store.execute({
      type: "clip.update",
      params: { timeline: "main", clip: "clip_title", changes: { name: "改过" } },
    });
    expect(outcome).toMatchObject({ ok: true });
    const { files, problems } = store.exportFiles();
    expect(problems).toEqual([]);
    expect(readProject(files).problems.filter(({ severity }) => severity === "error")).toEqual([]);
    expect(store.getState().timelines["main"]?.clips["old_music"]).toBeUndefined();
  });
});
