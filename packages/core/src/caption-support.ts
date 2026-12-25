import { createProject, writeProject } from "@animaquill/schema";
import type { ClipState, TimelineState } from "./model.ts";
import { ProjectStore, type CommandResult } from "./store.ts";

/** What the tests of captions share: a project with captions on `C1`, by their times and texts. */

const MAIN = "timelines/main/timeline.json";

export type Line = readonly [
  id: string,
  start: string,
  duration: string,
  text: string,
  more?: object,
];

/** A timeline of 60 seconds with captions on `C1`, and colors on `V1`. */
export function withCaptions(
  lines: readonly Line[],
  colors: readonly (readonly [id: string, start: string, duration: string])[] = [],
  /** What another language says instead, by caption: the source of each. */
  english: Readonly<Record<string, object>> = {},
  /** The string table of the project, by key. */
  strings: Readonly<Record<string, string>> = {},
): ProjectStore {
  const files = writeProject(createProject({ name: "字幕" }));
  const timeline = JSON.parse(files.get(MAIN) as string);
  timeline.sections = [{ id: "s1", duration: "60" }];
  timeline.tracks = [
    {
      id: "V1",
      kind: "video",
      clips: colors.map(([id, start, duration]) => ({
        id,
        start,
        duration,
        source: { kind: "color", color: "#336699" },
      })),
    },
    {
      id: "C1",
      kind: "caption",
      clips: lines.map(([id, start, duration, text, more]) => ({
        id,
        start,
        duration,
        source: { kind: "text", text, ...more },
      })),
    },
  ];
  files.set(MAIN, JSON.stringify(timeline));
  if (Object.keys(english).length > 0) {
    const manifest = JSON.parse(files.get("animaquill.json") as string);
    manifest.languages = [...manifest.languages, { id: "en", name: "English" }];
    files.set("animaquill.json", JSON.stringify(manifest));
    const clips = Object.fromEntries(
      Object.entries(english).map(([id, source]) => [
        id,
        { source: { value: { kind: "text", ...source } } },
      ]),
    );
    files.set(
      "timelines/main/overrides/language.en.json",
      JSON.stringify({ scope: { language: "en" }, clips }),
    );
  }
  if (Object.keys(strings).length > 0) {
    const [language] = JSON.parse(files.get("animaquill.json") as string).languages;
    const said = Object.entries(strings).map(([key, text]) => [key, { text }]);
    files.set(`locales/${language.id}.json`, JSON.stringify({ strings: Object.fromEntries(said) }));
  }
  const { store, problems } = ProjectStore.open(files);
  if (!store) throw new Error(JSON.stringify(problems));
  return store;
}

export const main = (store: ProjectStore): TimelineState =>
  store.getState().timelines["main"] as TimelineState;

export const run = (store: ProjectStore, type: string, params: object): CommandResult =>
  store.execute({ type, params: { timeline: "main", ...params } });

/** Runs a command that has to go through, and gives what it answers. */
export function done(store: ProjectStore, type: string, params: object): any {
  const outcome = run(store, type, params);
  if (!outcome.ok) throw new Error(JSON.stringify(outcome.error));
  return outcome.results[0];
}

/** What the captions say and when, in order: `start+duration text`. */
export const said = (store: ProjectStore, track = "C1"): readonly string[] =>
  Object.values(main(store).clips)
    .filter((clip) => clip.track === track)
    .toSorted((a, b) => Number(seconds(a.start)) - Number(seconds(b.start)))
    .map((clip) => `${clip.start}+${clip.duration} ${textOf(clip)}`);

export const seconds = (time: string): number => {
  const [n = "0", d = "1"] = time.split("/");
  return Number(n) / Number(d);
};

export const textOf = (clip: ClipState | undefined): string => {
  const { text, second } = (clip?.source ?? {}) as { text?: string; second?: string };
  return second === undefined ? String(text) : `${text} | ${second}`;
};

export const wordsOf = (clip: ClipState | undefined) =>
  (clip?.source as { words?: { text: string; time: string }[] } | undefined)?.words;

/** What another language says of each caption, by its id. */
export const inEnglish = (store: ProjectStore): Readonly<Record<string, any>> =>
  Object.fromEntries(
    Object.entries(main(store).overrides["language.en"]?.clips ?? {}).map(([id, changes]) => [
      id,
      changes.source?.value,
    ]),
  );
