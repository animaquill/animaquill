import { z } from "zod";
import { Id, LanguageId } from "./basics.ts";
import {
  Assets,
  Locale,
  ManifestFile,
  Notes,
  type ProjectManifest,
  SceneFile,
  type SceneManifest,
  SoundFile,
  type SoundManifest,
} from "./documents.ts";
import { jsonFault, stringifyDocument } from "./json.ts";
import { checkProject } from "./check.ts";
import { CURRENT_FORMAT_VERSION } from "./version.ts";
import { retiredClipsOf, retiredTransitionOf, withoutChangesOf } from "./retired.ts";
import { Overrides, Timeline, retiredFieldOf } from "./timeline.ts";

/** The content of a project folder: paths relative to its root, with the text of each file. */
export type ProjectFiles = ReadonlyMap<string, string>;

export interface Problem {
  /** An error means the file cannot be used. A warning goes to the problems tab. */
  readonly severity: "error" | "warning";
  /** A stable name, for tools. */
  readonly code: string;
  readonly file: string;
  /** Where in the file, such as tracks.0.clips.3.start. */
  readonly path?: string;
  readonly message: string;
}

export interface TimelineFiles {
  /** Missing while timeline.json is broken. */
  readonly document?: Timeline;
  /** By file name without .json. */
  readonly overrides: ReadonlyMap<string, Overrides>;
}

/**
 * A project in memory. Documents that are missing or broken are undefined, and only what is here
 * gets written back: a file nobody could read must not be replaced with something empty.
 */
export interface Project {
  readonly manifest: ProjectManifest;
  readonly assets?: Assets;
  readonly notes?: Notes;
  readonly timelines: ReadonlyMap<string, TimelineFiles>;
  readonly scenes: ReadonlyMap<string, SceneManifest>;
  readonly sounds: ReadonlyMap<string, SoundManifest>;
  readonly locales: ReadonlyMap<string, Locale>;
}

export const MANIFEST_FILE = "animaquill.json";

const DOCUMENTS: readonly (readonly [RegExp, z.ZodType])[] = [
  [/^animaquill\.json$/, ManifestFile],
  [/^assets\.json$/, Assets],
  [/^notes\.json$/, Notes],
  [/^timelines\/[^/]+\/timeline\.json$/, Timeline],
  [/^timelines\/[^/]+\/overrides\/[^/]+\.json$/, Overrides],
  [/^scenes\/[^/]+\/scene\.json$/, SceneFile],
  [/^sounds\/[^/]+\/sound\.json$/, SoundFile],
  [/^locales\/[^/]+\.json$/, Locale],
];

/** The schema of a file, or undefined for a file the format does not define. */
export function documentSchema(path: string): z.ZodType | undefined {
  return DOCUMENTS.find(([pattern]) => pattern.test(path))?.[1];
}

export interface ParsedDocument<T> {
  readonly value?: T;
  readonly problems: readonly Problem[];
}

/** Checks one file. This is what a change to a file goes through before it can enter a project. */
export function parseDocument<T>(
  path: string,
  text: string,
  schema: z.ZodType<T>,
): ParsedDocument<T> {
  let data: unknown;
  let hasProto = false;
  try {
    // Only a text that has the name, or an escape that could spell it, can have it as a key: the
    // others are read without looking at every key, which takes a while for a big file.
    data = /__proto__|\\u/.test(text)
      ? JSON.parse(text, (key, value: unknown) => {
          hasProto ||= key === "__proto__";
          return value;
        })
      : JSON.parse(text);
  } catch (error) {
    const message = `不是有效的 JSON：${jsonFault(text, error as Error)}`;
    return { problems: [{ severity: "error", code: "invalid-json", file: path, message }] };
  }
  // It cannot be a key of anything in a project, and a map would lose it without a word.
  if (hasProto) {
    const message = "不能用 __proto__ 作为名字";
    return { problems: [{ severity: "error", code: "invalid-document", file: path, message }] };
  }
  const result = schema.safeParse(data);
  if (result.success) return { value: result.data, problems: [] };
  const problems = result.error.issues.map((issue): Problem => ({
    severity: "error",
    code: "invalid-document",
    file: path,
    path: issue.path.join("."),
    message: issue.message,
  }));
  return { problems };
}

export interface ReadResult {
  /** Missing only when animaquill.json cannot be used, or the format does not match. */
  readonly project?: Project;
  readonly problems: readonly Problem[];
}

function formatVersionOf(files: ProjectFiles): number | undefined {
  try {
    const version = (JSON.parse(files.get(MANIFEST_FILE) ?? "") as { formatVersion?: unknown })
      .formatVersion;
    return typeof version === "number" ? version : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Says what a timeline file still has that the format has no more, where people could miss it:
 * fades the way they were before transitions, whole clips, and transitions. Reading drops all of it
 * without a word. Opening a project stays quiet about it; importing files says it, once for each of
 * the three in a file, so that whoever brought the file in knows why something of it is gone.
 */
export function retiredIn(file: string, text: string): Problem[] {
  if (!/^timelines\/[^/]+\/timeline\.json$/.test(file)) return [];
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return [];
  }
  const said = (code: string, path: string | undefined, message: string): Problem[] =>
    path === undefined ? [] : [{ severity: "warning", code, file, path, message }];
  return [
    ...said("fades-retired", retiredFieldOf(json), "旧的淡入淡出写法已不支持，被忽略"),
    ...said(
      "clip-retired",
      retiredClipsOf(json)[0]?.path,
      "片段的内容是音符音乐或库里的东西，已不支持，整个片段被忽略",
    ),
    ...said(
      "transition-retired",
      retiredTransitionOf(json),
      "转场没有写 type，用的是项目自己的或库里的转场，已不支持，被忽略",
    ),
  ];
}

/**
 * The versions of a timeline without what they change about clips that went as a whole when its
 * file was read: nobody deleted those, so nothing should say that a version is about a missing clip.
 */
function withoutRetiredClips(
  text: string | undefined,
  document: Timeline,
  versions: Map<string, Overrides>,
): Map<string, Overrides> {
  const known = new Set(document.tracks.flatMap(({ clips }) => clips.map(({ id }) => id)));
  const isMissing = ({ clips }: Overrides) => Object.keys(clips ?? {}).some((id) => !known.has(id));
  // The file is only looked at again when a clip is missing, which is rare.
  if (text === undefined || ![...versions.values()].some(isMissing)) return versions;
  const gone = new Set(retiredClipsOf(JSON.parse(text)).map(({ id }) => id));
  return new Map([...versions].map(([name, version]) => [name, withoutChangesOf(version, gone)]));
}

/** Reads a project. One broken file costs that file, not the whole project. */
export function readProject(files: ProjectFiles): ReadResult {
  const manifestText = files.get(MANIFEST_FILE);
  if (manifestText === undefined) {
    const message = `这里不是项目：没有 ${MANIFEST_FILE}`;
    const problem: Problem = {
      severity: "error",
      code: "not-a-project",
      file: MANIFEST_FILE,
      message,
    };
    return { problems: [problem] };
  }

  const version = formatVersionOf(files);
  if (version !== undefined && version !== CURRENT_FORMAT_VERSION) {
    const newer = version > CURRENT_FORMAT_VERSION;
    const problem: Problem = {
      severity: "error",
      code: newer ? "format-too-new" : "format-needs-migration",
      file: MANIFEST_FILE,
      path: "formatVersion",
      message: newer
        ? `这个项目用的是更新的格式（版本 ${version}），请先更新 AnimaQuill`
        : `这个项目的格式（版本 ${version}）要先升级`,
    };
    return { problems: [problem] };
  }

  const problems: Problem[] = [];
  const read = <T>(path: string, schema: z.ZodType<T>): T | undefined => {
    const text = files.get(path);
    if (text === undefined) return undefined;
    const parsed = parseDocument(path, text, schema);
    problems.push(...parsed.problems);
    return parsed.value;
  };

  const manifest = read(MANIFEST_FILE, ManifestFile);
  if (!manifest) return { problems };

  const refused = new Set<string>();
  /**
   * Names from paths become ids and paths again, so they have to be what the format says: they must
   * not lead anywhere else, and __proto__ would not survive as a key.
   */
  const matches = (pattern: RegExp, name: z.ZodType<string>) =>
    [...files.keys()].flatMap((path) => {
      const match = pattern.exec(path);
      if (!match?.[1]) return [];
      const isValid = name.safeParse(match[1]).success && !match[2]?.startsWith(".");
      if (isValid) return [{ path, id: match[1], rest: match[2] }];
      if (!refused.has(path)) {
        refused.add(path);
        const message = `这个名字不能用：${match[1]}。文件夹名就是 ID，只能用英文字母、数字、下划线和连字符`;
        problems.push({ severity: "error", code: "invalid-name", file: path, message });
      }
      return [];
    });

  const collect = <T>(pattern: RegExp, schema: z.ZodType<T>, name: z.ZodType<string> = Id) => {
    const items = new Map<string, T>();
    for (const { path, id } of matches(pattern, name)) {
      const value = read(path, schema);
      if (value) items.set(id, value);
    }
    return items;
  };

  const timelines = new Map<string, TimelineFiles>();
  const timelineIds = new Set([
    ...manifest.timelines,
    ...matches(/^timelines\/([^/]+)\/timeline\.json$/, Id).map(({ id }) => id),
  ]);
  for (const id of timelineIds) {
    const file = `timelines/${id}/timeline.json`;
    const document = read(file, Timeline);
    const overrides = new Map<string, Overrides>();
    for (const { path, id: owner, rest } of matches(
      /^timelines\/([^/]+)\/overrides\/([^/]+)\.json$/,
      Id,
    )) {
      if (owner !== id || !rest) continue;
      const value = read(path, Overrides);
      if (value) overrides.set(rest, value);
    }
    timelines.set(
      id,
      document
        ? { document, overrides: withoutRetiredClips(files.get(file), document, overrides) }
        : { overrides },
    );
  }

  const optional = <K extends string, T>(key: K, value: T | undefined) =>
    (value === undefined ? {} : { [key]: value }) as { [P in K]?: T };

  const project: Project = {
    manifest,
    ...optional("assets", read("assets.json", Assets)),
    ...optional("notes", read("notes.json", Notes)),
    timelines,
    scenes: collect(/^scenes\/([^/]+)\/scene\.json$/, SceneFile),
    sounds: collect(/^sounds\/([^/]+)\/sound\.json$/, SoundFile),
    locales: collect(/^locales\/([^/]+)\.json$/, Locale, LanguageId),
  };

  return { project, problems: [...problems, ...checkProject(project)] };
}

/** The files of a project, each in its one canonical form. */
export function writeProject(project: Project): Map<string, string> {
  const files = new Map<string, string>();
  const write = (path: string, document: unknown) => {
    if (document !== undefined) files.set(path, stringifyDocument(document));
  };
  write(MANIFEST_FILE, project.manifest);
  write("assets.json", project.assets);
  write("notes.json", project.notes);
  for (const [id, timeline] of project.timelines) {
    write(`timelines/${id}/timeline.json`, timeline.document);
    for (const [name, overrides] of timeline.overrides) {
      write(`timelines/${id}/overrides/${name}.json`, overrides);
    }
  }
  for (const [id, scene] of project.scenes) write(`scenes/${id}/scene.json`, scene);
  for (const [id, sound] of project.sounds) write(`sounds/${id}/sound.json`, sound);
  for (const [id, locale] of project.locales) write(`locales/${id}.json`, locale);
  return files;
}
