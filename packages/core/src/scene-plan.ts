import {
  isAnimation,
  type MediaRef,
  type PropertyValue,
  type SceneManifest,
  type Value,
  type ValueType,
} from "@animaquill/schema";
import { fontsNamedIn, librariesNamedIn } from "@animaquill/scene-kit";
import { entryOf, type ProjectState } from "./model.ts";
import { isIdPart, paramDefault, zeroOf } from "./registration.ts";

/** One asset a scene can ask for with `aq.asset(id)`. */
export interface SceneAsset {
  readonly id: string;
  /** The file, by its content. */
  readonly file: string;
}

/** A parameter a scene declares, as far as its code needs to know: `aq.param(id)`. */
export interface SceneParam {
  readonly id: string;
  readonly type: ValueType;
  readonly default?: Value;
}

/** What a clip shows when it shows a scene. Two of these are the same scene when they are equal. */
export interface SceneSource {
  readonly kind: "scene";
  readonly scene: string;
  /** The file to start with, from the root of the project. */
  readonly entry: string;
  readonly runtime: number;
  /** Changes when anything the scene gets changes, and only then. */
  readonly revision: string;
  readonly assets: readonly SceneAsset[];
  /** The built-in libraries its code imports, by id with the version, such as `three@0.188.0`. */
  readonly libraries: readonly string[];
  /** The built-in fonts it names, by id. Their files come along the way those of a library do. */
  readonly fonts: readonly string[];
  /** What `scene.json` declares. Clips give them values with `param.<id>`. */
  readonly params: readonly SceneParam[];
  /** What its random numbers come from. A clip that gets cut in two goes on as it was. */
  readonly seed: number;
}

/**
 * Parameters with an id that no path can hold cannot get a value from a clip, so they stay out. A
 * default of another type than its parameter is no default: code gets what its type starts from.
 */
const paramsOf = (manifest: SceneManifest): readonly SceneParam[] =>
  (manifest.params ?? []).flatMap((param) => {
    if (!isIdPart(param.id)) return [];
    const type = param.type as ValueType;
    const given = paramDefault(param);
    const fallback = given ?? zeroOf(type, param.options);
    return [{ id: param.id, type, ...(fallback !== undefined && { default: fallback }) }];
  });

/** Everything in here goes to every scene and sound that asks. */
const SHARED_FOLDER = "code/";

const folderOf = (scene: string) => `scenes/${scene}/`;
const soundFolderOf = (sound: string) => `sounds/${sound}/`;

/**
 * Tells two texts apart: this is about seeing that something changed, and keeps nobody from doing
 * anything. cyrb53, by bryc, which is in the public domain.
 */
export function hashOfText(text: string): string {
  let first = 0xdeadbeef;
  let second = 0x41c6ce57;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    first = Math.imul(first ^ code, 2654435761);
    second = Math.imul(second ^ code, 1597334677);
  }
  first =
    Math.imul(first ^ (first >>> 16), 2246822507) ^ Math.imul(second ^ (second >>> 13), 3266489909);
  second =
    Math.imul(second ^ (second >>> 16), 2246822507) ^ Math.imul(first ^ (first >>> 13), 3266489909);
  return (4294967296 * (2097151 & second) + (first >>> 0)).toString(36);
}

/** `aq.asset("logo")`. An id that code works out cannot be found here, see the scene runtime. */
const ASSET_CALL = /\baq\s*\.\s*asset\(\s*(["'`])([A-Za-z0-9][A-Za-z0-9_-]*)\1\s*\)/g;

/** The assets that code asks for by name, see `ASSET_CALL`. */
export const assetsNamedIn = (text: string): readonly string[] =>
  [...text.matchAll(ASSET_CALL)].map((call) => call[2] as string);

interface FileFacts {
  readonly text: string;
  readonly hash: string;
  readonly assets: readonly string[];
  readonly libraries: readonly string[];
  readonly fonts: readonly string[];
}

/**
 * What is known about the files of a project. Files only change by being replaced, and one change
 * leaves all others as they were, so all of this carries over from one state to the next.
 */
class FileIndex {
  readonly #files: ProjectState["files"];
  #before: FileIndex | undefined;
  readonly #facts = new Map<string, FileFacts>();
  /** The paths in each folder of `scenes/` and `sounds/`, and in `code/`. */
  #folders: Map<string, string[]> | undefined;

  constructor(files: ProjectState["files"], before: FileIndex | undefined) {
    this.#files = files;
    this.#before = before;
  }

  /** Only what the last state knew carries over, or all states would stay around for ever. */
  forget(): void {
    this.#before = undefined;
  }

  factsOf(path: string): FileFacts {
    const known = this.#facts.get(path);
    if (known) return known;
    const text = entryOf(this.#files, path) ?? "";
    const before = this.#before?.seen(path);
    const facts =
      before?.text === text
        ? before
        : {
            text,
            hash: hashOfText(text),
            assets: assetsNamedIn(text),
            libraries: librariesNamedIn(text),
            fonts: fontsNamedIn(text),
          };
    this.#facts.set(path, facts);
    return facts;
  }

  seen(path: string): FileFacts | undefined {
    return this.#facts.get(path);
  }

  /** Which files a scene or sound gets: its own folder and what all of them share. */
  pathsIn(own: string): readonly string[] {
    if (!this.#folders) {
      this.#folders = new Map();
      for (const path of Object.keys(this.#files)) {
        const folder = path.startsWith(SHARED_FOLDER)
          ? SHARED_FOLDER
          : /^(?:scenes|sounds)\/[^/]+\//.exec(path)?.[0];
        if (folder === undefined) continue;
        const paths = this.#folders.get(folder);
        if (paths) paths.push(path);
        else this.#folders.set(folder, [path]);
      }
    }
    return [
      ...(this.#folders.get(own) ?? []),
      ...(this.#folders.get(SHARED_FOLDER) ?? []),
    ].toSorted();
  }
}

const indexes = new WeakMap<ProjectState["files"], FileIndex>();
let latest: FileIndex | undefined;

function indexOf(files: ProjectState["files"]): FileIndex {
  const known = indexes.get(files);
  if (known) return known;
  latest?.forget();
  latest = new FileIndex(files, latest);
  indexes.set(files, latest);
  return latest;
}

/**
 * The files of the project a scene may read. The sandbox only gets these, so whatever a scene does
 * with what it reads, it cannot be about anything else in the project.
 */
export const sceneFilesOf = (state: ProjectState, scene: string): readonly string[] =>
  indexOf(state.files).pathsIn(folderOf(scene));

/** The same for a sound, which gets nothing else either. */
export const soundFilesOf = (state: ProjectState, sound: string): readonly string[] =>
  indexOf(state.files).pathsIn(soundFolderOf(sound));

/** What the content of some files comes to. It changes when one of them does, and only then. */
export function revisionOfFiles(state: ProjectState, paths: readonly string[]): readonly string[] {
  const files = indexOf(state.files);
  return paths.map((path) => `${path}\n${files.factsOf(path).hash}`);
}

const assetIdOf = (value: PropertyValue | undefined) => {
  const plain = value !== undefined && isAnimation(value) ? undefined : value;
  const media = (typeof plain === "object" ? plain : undefined) as MediaRef | undefined;
  return media && "asset" in media ? media.asset : undefined;
};

/** What a scene can have of the assets: what its code names, and what a parameter starts out with. */
function assetsOf(
  state: ProjectState,
  scene: string,
  paths: readonly string[],
): readonly SceneAsset[] {
  const files = indexOf(state.files);
  const ids = new Set(paths.flatMap((path) => files.factsOf(path).assets));
  for (const param of entryOf(state.scenes, scene)?.params ?? []) {
    const id = param.type === "asset" ? assetIdOf(param.default) : undefined;
    if (id !== undefined) ids.add(id);
  }
  return [...ids].toSorted().flatMap((id) => {
    const file = entryOf(state.assets, id)?.hash;
    return file === undefined ? [] : [{ id, file }];
  });
}

/** What is built in that some files name, each once. */
function builtInOf(
  state: ProjectState,
  paths: readonly string[],
  kind: "libraries" | "fonts",
): readonly string[] {
  const files = indexOf(state.files);
  return [...new Set(paths.flatMap((path) => files.factsOf(path)[kind]))].toSorted();
}

/**
 * What in the code of a project asks for an asset: a file that names it, or a parameter that starts
 * out with it. Dead code counts, because nothing can tell. What code works out cannot be found.
 */
export function codeUsingAsset(state: ProjectState, asset: string): string | undefined {
  const files = indexOf(state.files);
  const named = Object.keys(state.files).find((path) => files.factsOf(path).assets.includes(asset));
  if (named !== undefined) return named;
  for (const [root, manifests] of Object.entries({ scenes: state.scenes, sounds: state.sounds })) {
    for (const [id, { params = [] }] of Object.entries(manifests)) {
      const startsWithIt = (param: (typeof params)[number]) =>
        param.type === "asset" && assetIdOf(param.default) === asset;
      if (params.some(startsWithIt)) return `${root}/${id}`;
    }
  }
  return undefined;
}

/**
 * What scenes were shown as, by scene and then revision: one that stays what it was keeps its
 * identity. A few revisions of each, so that two states with the same scene, such as a project and
 * a copy of it, do not take turns at making it anew, and a project with many scenes keeps them all.
 */
const sources = new Map<string, Map<string, SceneSource>>();
/** How many revisions of one scene are kept, the ones last shown. */
const REVISIONS_KEPT = 4;

/** What a compositor has to know to show a scene, or undefined when there is no such scene. */
export function sceneSourceOf(state: ProjectState, scene: string): SceneSource | undefined {
  const manifest = entryOf(state.scenes, scene);
  if (!manifest) return undefined;
  const paths = sceneFilesOf(state, scene);
  const assets = assetsOf(state, scene, paths);
  const entry = `${folderOf(scene)}${manifest.entry}`;
  const { runtime } = manifest;
  const content = revisionOfFiles(state, paths);
  const params = paramsOf(manifest);
  const libraries = builtInOf(state, paths, "libraries");
  const fonts = builtInOf(state, paths, "fonts");
  const made = [entry, runtime, content, assets, params, libraries, fonts];
  const revision = hashOfText(JSON.stringify(made));
  const kept = sources.get(scene) ?? new Map<string, SceneSource>();
  sources.set(scene, kept);
  const known = kept.get(revision);
  // A scene that stays what it was keeps its identity, which is how a plan sees that nothing changed.
  if (known) {
    kept.delete(revision);
    kept.set(revision, known);
    return known;
  }
  const source: SceneSource = {
    kind: "scene",
    scene,
    entry,
    runtime,
    revision,
    assets,
    libraries,
    fonts,
    params,
    seed: Number.parseInt(hashOfText(scene).slice(0, 6), 36),
  };
  kept.set(revision, source);
  if (kept.size > REVISIONS_KEPT) {
    const [oldest] = kept.keys();
    if (oldest !== undefined) kept.delete(oldest);
  }
  return source;
}
