import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadFixture } from "../scripts/fixture.ts";
import { stringifyDocument } from "./json.ts";
import { readProject, retiredIn, writeProject } from "./project.ts";

/**
 * Projects from before 1.0 that still have what the format has no more, one for each kind of it in
 * fixtures/retired: they open without a problem, and saved again they are the same without it.
 */

/* oxlint-disable typescript/no-explicit-any */
type Edits = Readonly<Record<string, (document: any) => void>>;

const MAIN = "timelines/main/timeline.json";
const ENGLISH = "timelines/main/overrides/language.en.json";

/** What goes from each file when a project is read, by fixture; `null` is the whole file. */
const GONE: Readonly<Record<string, Readonly<Record<string, Edits[string] | null>>>> = {
  music: {
    [MAIN]: (document) => {
      const [track] = document.tracks;
      track.clips.splice(1, 1);
      track.joins = [];
    },
    [ENGLISH]: (document) => delete document.clips.clip_tail.source,
  },
  buses: {
    [MAIN]: (document) => {
      delete document.tracks[0].sends;
      delete document.tracks[0].output;
      delete document.mix.buses;
    },
  },
  transitions: {
    [MAIN]: (document) => {
      const [track] = document.tracks;
      delete track.clips[0].enter;
      delete track.clips[2].exit;
      track.joins.shift();
    },
  },
  libraries: {
    "libraries.json": null,
    "libraries.lock.json": null,
    "scenes/title/scene.json": (document) => delete document.params[0].default,
    [MAIN]: (document) => {
      const [video, audio] = document.tracks;
      video.clips.splice(1);
      video.joins = [];
      delete video.clips[0].properties["param.logo"];
      delete video.clips[0].properties["param.other"];
      audio.clips = [];
    },
    [ENGLISH]: (document) => {
      const { properties } = document.clips.clip_title;
      delete properties["param.logo"].base;
      delete properties["param.size"];
    },
  },
  "track-group": {
    [MAIN]: (document) => {
      for (const track of document.tracks) delete track.group;
    },
  },
  "scene-presets": { "scenes/title/scene.json": (document) => delete document.presets },
  "beat-grid": { [MAIN]: (document) => delete document.beatGrid },
};

/** The documents of the format in a folder: the rest is not the editor's, and stays as it is. */
const isDocument = (path: string) => path.endsWith(".json") && !/^(music|transitions)\//.test(path);

describe("what the format has no more", () => {
  it("has a project for each kind of it", () => {
    const folder = new URL("../fixtures/retired/", import.meta.url);
    expect(readdirSync(folder).toSorted()).toEqual(Object.keys(GONE).toSorted());
  });

  it.each(Object.keys(GONE))("opens and is gone once saved, the rest as it was: %s", (name) => {
    const files = loadFixture(`retired/${name}`);
    const { project, problems } = readProject(files);
    expect(problems).toEqual([]);
    const expected = new Map<string, string>();
    for (const [path, text] of files) {
      const edit = GONE[name]?.[path];
      if (!isDocument(path) || edit === null) continue;
      const document = JSON.parse(text);
      edit?.(document);
      expected.set(path, edit ? stringifyDocument(document) : text);
    }
    const written = writeProject(project as NonNullable<typeof project>);
    expect(Object.fromEntries(written)).toEqual(Object.fromEntries(expected));
    expect(readProject(written).problems).toEqual([]);
  });

  /** A fixture with other changes in English, and what they are after it was read and saved. */
  function savedChanges(name: string, clips: object) {
    const files = loadFixture(`retired/${name}`);
    files.set(ENGLISH, JSON.stringify({ scope: { language: "en" }, clips }));
    const { project, problems } = readProject(files);
    const written = writeProject(project as NonNullable<typeof project>);
    const again = readProject(written).problems;
    return { problems, again, saved: JSON.parse(written.get(ENGLISH) as string) };
  }

  it("takes what a version changes about a clip that goes along with it", () => {
    const hidden = { value: true };
    const changes = { clip_theme: { hidden }, clip_bed: { hidden } };
    const { problems, again, saved } = savedChanges("music", changes);
    expect([problems, again]).toEqual([[], []]);
    expect(saved).toEqual({ scope: { language: "en" }, clips: { clip_bed: { hidden } } });
    expect(savedChanges("music", { clip_theme: { hidden } }).saved).toEqual({
      scope: { language: "en" },
    });
  });

  it("still says that a version is about a clip that somebody deleted", () => {
    const changes = { clip_theme: { hidden: { value: true } }, gone: { hidden: { value: true } } };
    const { problems, again, saved } = savedChanges("music", changes);
    for (const found of [problems, again]) {
      expect(found.map(({ code, path }) => [code, path])).toEqual([
        ["override-orphan", "clips.gone"],
      ]);
    }
    expect(Object.keys(saved.clips)).toEqual(["gone"]);
  });

  it("leaves no empty shell of a change to only such things", () => {
    const value = { library: "lib", path: "assets/logo.png" };
    const changes = {
      clip_title: { properties: { "param.logo": { value } } },
      other: { hidden: { value: true }, properties: { "param.logo": { value } } },
    };
    expect(savedChanges("libraries", changes).saved.clips).toEqual({
      other: { hidden: { value: true } },
    });
  });

  it("is said for whole clips and transitions when a file comes in", () => {
    const said = (name: string) =>
      retiredIn(MAIN, loadFixture(`retired/${name}`).get(MAIN) as string).map(({ code, path }) => [
        code,
        path,
      ]);
    expect(said("music")).toEqual([["clip-retired", "tracks.0.clips.1"]]);
    expect(said("transitions")).toEqual([["transition-retired", "tracks.0.clips.0.enter"]]);
    expect(said("buses")).toEqual([]);
  });

  it("leaves no empty mix where only buses were", () => {
    const files = loadFixture("retired/buses");
    const document = JSON.parse(files.get(MAIN) as string);
    delete document.mix.master;
    files.set(MAIN, JSON.stringify(document));
    const main = readProject(files).project?.timelines.get("main")?.document;
    expect(main).toBeDefined();
    expect(main).not.toHaveProperty("mix");
  });
});
