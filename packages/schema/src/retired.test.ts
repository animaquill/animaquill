import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadFixture } from "../scripts/fixture.ts";
import { stringifyDocument } from "./json.ts";
import { readProject, writeProject } from "./project.ts";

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
