import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  INSTRUCTIONS_FILE,
  INSTRUCTIONS_START,
  MAX_PROJECT_NOTES,
  projectNotes,
  secondsOf,
} from "@animaquill/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../i18n/i18n.ts";
import { readProjectFolder } from "../transfer/import.ts";
import { folderOfExample, parseExamples, StartExamples } from "./examples.ts";

const BASE = "https://editor.example/examples/";
const right = {
  id: "sky",
  kind: "example",
  name: "天为什么是蓝的",
  seconds: 90,
  width: 1080,
  height: 1920,
  cover: "cover.webp",
  files: ["animaquill.json", "scenes/一/index.html"],
};
const index = (...examples: unknown[]) => ({ version: 1, examples });

beforeEach(() => void vi.spyOn(console, "warn").mockImplementation(() => {}));
afterEach(() => void vi.restoreAllMocks());

describe("the examples", () => {
  it("are read with the addresses of their files", () => {
    const [example] = parseExamples(index(right), BASE);
    expect(example).toMatchObject({ kind: "example", seconds: 90, ratio: 9 / 16 });
    expect(example?.cover).toBe(`${BASE}sky/cover.webp`);
    expect(example?.files[1]).toEqual({
      path: "scenes/一/index.html",
      url: `${BASE}sky/project/scenes/${encodeURIComponent("一")}/index.html`,
    });
  });

  it("leave out what is not listed right, and all of an index of another kind", () => {
    expect(
      parseExamples(
        index(
          null,
          { ...right, kind: "other" },
          { ...right, files: ["../../secret"] },
          { ...right, files: [] },
          { ...right, id: "a/b" },
          right,
        ),
        BASE,
      ),
    ).toHaveLength(1);
    expect(parseExamples({ version: 2, examples: [right] }, BASE)).toEqual([]);
    expect(parseExamples(undefined, BASE)).toEqual([]);
  });

  it("are none where the server has none, and are looked for again after no network", async () => {
    const page = new Response("<!doctype html>", { headers: { "content-type": "text/html" } });
    const none = new StartExamples(
      async () => page,
      () => BASE,
    );
    await none.load();
    expect(none.getSnapshot()).toEqual([]);

    const get = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockResolvedValue(Response.json(index(right)));
    const examples = new StartExamples(get, () => BASE);
    await examples.load();
    expect(examples.getSnapshot()).toEqual([]);
    await examples.load();
    expect(examples.getSnapshot()).toHaveLength(1);
    await examples.load();
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("are project folders, whose files are all asked for as the first is read", async () => {
    const [example] = parseExamples(index(right), BASE);
    if (!example) throw new Error("No example");
    const get = vi.fn(async (url: string) =>
      url.endsWith("animaquill.json") ? new Response("{}") : new Response("", { status: 404 }),
    );
    const files = [];
    for await (const each of folderOfExample(example, get).files()) files.push(each);
    expect(get).not.toHaveBeenCalled();
    const first = files[0]?.read();
    expect(get.mock.calls.map(([url]) => url)).toEqual(example.files.map(({ url }) => url));
    expect(await (await first)?.text()).toBe("{}");
    await expect(files[1]?.read()).rejects.toThrow("404");
    expect(await (await files[0]?.read())?.text()).toBe("{}");
    expect(get).toHaveBeenCalledTimes(2);
  });
});

/** Those that come with the web app, see their README. */
const SHIPPED = fileURLToPath(new URL("../../../web/examples", import.meta.url));
/** Whose songs are in which of them. */
const SONGS = fileURLToPath(new URL("../../../../LICENSES/example-songs.txt", import.meta.url));
const ids = readdirSync(SHIPPED, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map(({ name }) => name);

describe.each(ids)("the example %s", (id) => {
  const folder = join(SHIPPED, id);
  const about = JSON.parse(readFileSync(join(folder, "example.json"), "utf8")) as {
    name: string;
    cover: string;
    preview?: string;
    width: number;
    height: number;
  };

  it("has its pictures, and a project with nothing wrong in it", async () => {
    for (const picture of [about.cover, about.preview]) {
      if (picture !== undefined) expect(existsSync(join(folder, picture))).toBe(true);
    }
    const { t } = await createI18n();
    const project = join(folder, "project");
    const paths = readdirSync(project, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name).slice(project.length + 1));
    const read = await readProjectFolder(
      {
        name: id,
        async *files() {
          for (const path of paths) {
            yield { path, read: async () => new File([readFileSync(join(project, path))], path) };
          }
        },
      },
      t,
    );
    expect(read.lost).toEqual([]);
    expect(read.warnings).toEqual([]);
    expect(read.project.manifest.name).toBe(about.name);
    const [format] = read.project.manifest.formats;
    expect([format?.width, format?.height]).toEqual([about.width, about.height]);
    // The narrowest panel has room for two lines of four characters. What is in brackets at the end
    // of a name is not part of that.
    const { scenes, sounds } = read.project;
    const names = [scenes, sounds]
      .flatMap((of) => Object.values(of))
      .flatMap(({ manifest }) => manifest.params ?? [])
      .map(({ id: param, name = param }) => name.replace(/（.+）$/, ""));
    expect(names.filter((name) => [...name].length > 8)).toEqual([]);
  });

  it("says whose each song is: in the project, and among the licenses", () => {
    const at = (file: string) => join(folder, "project", file);
    const { credits = [] } = JSON.parse(readFileSync(at("animaquill.json"), "utf8")) as {
      credits?: readonly { readonly name: string }[];
    };
    const { assets } = existsSync(at("assets.json"))
      ? (JSON.parse(readFileSync(at("assets.json"), "utf8")) as {
          assets: Record<string, { kind: string; name: string; license?: string; credit?: string }>;
        })
      : { assets: {} };
    const songs = Object.values(assets).filter(({ kind }) => kind === "audio");
    const notices = readFileSync(SONGS, "utf8")
      .split("\n")
      .filter((line) => line.startsWith(`${id} `));
    expect(notices).toHaveLength(songs.length);
    for (const { name, license, credit } of songs) {
      expect(license, name).toBeTruthy();
      expect(credits.map((each) => each.name)).toContain(credit);
      expect(notices.some((line) => line.includes(` ${name}, by `))).toBe(true);
    }
    // Whoever goes on with the project, AI too, reads there that a song is not free to use elsewhere.
    const instructions = readFileSync(at(INSTRUCTIONS_FILE), "utf8");
    if (songs.length > 0) expect(instructions).toMatch(/经授权收录.+要授权/);
  });

  it("has the last word of every caption lit up for a moment, before the next one comes", () => {
    const timelines = join(folder, "project", "timelines");
    const unseen = readdirSync(timelines).flatMap((timeline) => {
      const { tracks } = JSON.parse(
        readFileSync(join(timelines, timeline, "timeline.json"), "utf8"),
      ) as {
        tracks: readonly {
          readonly clips: readonly {
            readonly id: string;
            readonly duration: string;
            readonly source: { readonly words?: readonly { text: string; time?: string }[] };
          }[];
        }[];
      };
      return tracks
        .flatMap(({ clips }) => clips)
        .filter(({ duration, source: { words = [] } }) => {
          const last = words.findLast(({ text }) => text.trim() !== "")?.time;
          return last !== undefined && secondsOf(duration) - secondsOf(last) < 0.09;
        })
        .map(({ id: clip }) => clip);
    });
    expect(unseen).toEqual([]);
  });

  it("tells AI how to change it, as a new project does, in as much as AI gets", () => {
    const text = readFileSync(join(folder, "project", INSTRUCTIONS_FILE), "utf8");
    expect(text.startsWith(INSTRUCTIONS_START)).toBe(true);
    const notes = [...projectNotes(text)].length;
    expect(notes).toBeGreaterThan(0);
    expect(notes).toBeLessThanOrEqual(MAX_PROJECT_NOTES);
  });
});
