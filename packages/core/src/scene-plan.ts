import {
  isAnimation,
  type MediaRef,
  type PropertyValue,
  type SceneManifest,
  type Value,
  type ValueType,
} from "@animaquill/schema";
import { fontsOfKit, librariesNamedIn } from "@animaquill/scene-kit";
import { entryOf, type ProjectState } from "./model.ts";
import { isIdPart, paramDefault, zeroOf } from "./registration.ts";
import { defaultFamilyOf, fontNames, type FontFamily, type FontFile } from "./text/families.ts";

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

/** A font that a scene can ask for by any of its names. */
export type SceneFont = Pick<FontFamily, "family" | "names"> & {
  /** Without where they are: a file is the same one in the project and in the editor. */
  readonly files: readonly Omit<FontFile, "asset">[];
};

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
  /**
   * The fonts it names, of the project or of the editor, and with them the default one, for what
   * they have not. Their files come along with its own.
   */
  readonly fonts: readonly SceneFont[];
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
  /** Whether it has a name of a font in it, by the name, once somebody asked. */
  readonly fonts: Map<string, boolean>;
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
            fonts: new Map(),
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

const plainPattern = (text: string) => text.replaceAll(/[\\^$.*+?()[\]{}|/]/g, "\\$&");

/**
 * Whether a text has the name of a font in it, as a word of its own. One in a comment counts too,
 * which only brings a file too many. A name that code puts together cannot be found.
 */
function namesFont(facts: Pick<FileFacts, "text" | "fonts">, name: string): boolean {
  const known = facts.fonts.get(name);
  if (known !== undefined) return known;
  const pattern = `(?<![\\p{L}\\p{N}_])${plainPattern(name).replaceAll(" ", "\\s+")}(?![\\p{L}\\p{N}_])`;
  const found = new RegExp(pattern, "iu").test(facts.text);
  facts.fonts.set(name, found);
  return found;
}

const paramFacts = new WeakMap<object, Pick<FileFacts, "text" | "fonts">>();

/** What a scene has in its manifest that its code can take a font from. */
function factsOfManifest(manifest: SceneManifest): Pick<FileFacts, "text" | "fonts"> {
  const known = paramFacts.get(manifest);
  if (known) return known;
  const { params } = manifest;
  const text = params ? JSON.stringify(params) : "";
  const facts = { text, fonts: new Map() };
  paramFacts.set(manifest, facts);
  return facts;
}

/** Text that scenes get from the values of their parameters, by scene. */
type GivenTexts = ReadonlyMap<string, string>;

const NOTHING_GIVEN: readonly string[] = [];
const textsOfValues = new WeakMap<object, readonly string[]>();

/** The text of a value, of each of its keys, or of what a version puts in its place. */
function textsIn(value: unknown): readonly string[] {
  if (typeof value === "string") return [value];
  if (typeof value !== "object" || value === null) return NOTHING_GIVEN;
  const { keys, value: inner } = value as { readonly keys?: unknown; readonly value?: unknown };
  return Array.isArray(keys) ? keys.flatMap(textsIn) : textsIn(inner);
}

/** The text in the values that a clip, or a version of it, gives parameters. Numbers name no font. */
function textsGiven(properties: Readonly<Record<string, unknown>> | undefined): readonly string[] {
  if (!properties) return NOTHING_GIVEN;
  const known = textsOfValues.get(properties);
  if (known) return known;
  const texts = Object.entries(properties).flatMap(([path, value]) =>
    path.startsWith("param.") ? textsIn(value) : [],
  );
  const found = texts.length > 0 ? texts : NOTHING_GIVEN;
  textsOfValues.set(properties, found);
  return found;
}

const givenByTimelines = new WeakMap<ProjectState["timelines"], GivenTexts>();

/**
 * What the clips of each scene give its parameters, also in versions: code can take a font from one.
 * All clips of a scene get the same fonts, as they show the same page.
 */
function textsGivenIn(timelines: ProjectState["timelines"]): GivenTexts {
  const known = givenByTimelines.get(timelines);
  if (known) return known;
  const found = new Map<string, Set<string>>();
  for (const { clips, overrides } of Object.values(timelines)) {
    const versions = Object.values(overrides).map((version) => version.clips);
    for (const clip of Object.values(clips)) {
      const changes = versions.map((own) => entryOf(own, clip.id));
      const texts = [clip, ...changes].flatMap((one) => textsGiven(one?.properties));
      if (texts.length === 0) continue;
      for (const source of [clip.source, ...changes.map((one) => one?.source?.value)]) {
        const { kind, scene } = (source ?? {}) as { readonly kind?: string; scene?: unknown };
        if (kind !== "scene" || typeof scene !== "string") continue;
        const own = found.get(scene) ?? new Set();
        found.set(scene, own);
        for (const text of texts) own.add(text);
      }
    }
  }
  const given = new Map([...found].map(([id, texts]) => [id, [...texts].toSorted().join("\n")]));
  givenByTimelines.set(timelines, given);
  return given;
}

/** The fonts of a scene that a clip, or a version of it, names in the value of a parameter. */
export const fontsNamedInValues = (
  state: Pick<ProjectState, "assets">,
  properties: Readonly<Record<string, unknown>> | undefined,
): readonly FontFamily[] => {
  const texts = textsGiven(properties);
  if (texts.length === 0) return [];
  return fontsNamed(state, [{ text: texts.join("\n"), fonts: new Map() }]);
};

function fontsNamed(
  state: Pick<ProjectState, "assets">,
  texts: readonly Pick<FileFacts, "text" | "fonts">[],
): readonly FontFamily[] {
  const found = new Set<FontFamily>();
  for (const [name, family] of fontNames(state)) {
    if (!found.has(family) && texts.some((facts) => namesFont(facts, name))) found.add(family);
  }
  return [...found];
}

/** Code of sounds draws nothing, and other files, such as the instructions for AI, are no code. */
const canDraw = (path: string) => path.startsWith("scenes/") || path.startsWith("code/");

const KIT = /^aq\/kit@/;
const NO_TEXT: Pick<FileFacts, "text" | "fonts"> = { text: "", fonts: new Map() };

interface KitText {
  readonly files: ProjectState["files"];
  readonly given: string;
  readonly facts: Pick<FileFacts, "text" | "fonts">;
}

const kitTexts = new WeakMap<SceneManifest, KitText>();

/** The names of the fonts a scene has from the styles of `aq/kit`, as if its own code had them. */
function factsOfKit(
  state: ProjectState,
  scene: string,
  manifest: SceneManifest,
): Pick<FileFacts, "text" | "fonts"> {
  const given = textsGivenIn(state.timelines).get(scene) ?? "";
  const known = kitTexts.get(manifest);
  if (known && known.files === state.files && known.given === given) return known.facts;
  const paths = sceneFilesOf(state, scene);
  let facts = NO_TEXT;
  if (librariesOf(state, paths).some((id) => KIT.test(id))) {
    const files = indexOf(state.files);
    const texts = [
      ...paths.map((path) => files.factsOf(path).text),
      // A parameter for the theme lists all there are: only what it starts with is in use.
      JSON.stringify(paramsOf(manifest).map((param) => param.default)),
      // Values come without quotes, which a theme is told by.
      ...given.split("\n").map((text) => JSON.stringify(text)),
    ];
    facts = { text: fontsOfKit(texts).join("\n"), fonts: new Map() };
  }
  kitTexts.set(manifest, { files: state.files, given, facts });
  return facts;
}

/** The fonts that the code of any scene names, also shared code, or a clip gives a scene. */
export function fontsNamedInCode(state: ProjectState): readonly FontFamily[] {
  const files = indexOf(state.files);
  return fontsNamed(state, [
    ...Object.keys(state.files)
      .filter(canDraw)
      .map((path) => files.factsOf(path)),
    ...Object.values(state.scenes).map(factsOfManifest),
    ...Object.entries(state.scenes).map(([id, manifest]) => factsOfKit(state, id, manifest)),
    { text: [...textsGivenIn(state.timelines).values()].join("\n"), fonts: new Map() },
  ]);
}

/** Where code names the font of an asset: a file, or the scene whose manifest does. */
function codeNamingFont(state: ProjectState, asset: string): string | undefined {
  const isIt = ({ files }: FontFamily) => files.some((file) => file.asset === asset);
  const files = indexOf(state.files);
  const names = [...fontNames(state)].flatMap(([name, family]) => (isIt(family) ? [name] : []));
  if (names.length === 0) return undefined;
  const has = (facts: Pick<FileFacts, "text" | "fonts">) =>
    names.some((name) => namesFont(facts, name));
  const paths = Object.keys(state.files).filter(canDraw);
  const named = paths.find((path) => has(files.factsOf(path)));
  if (named !== undefined) return named;
  const scene = Object.entries(state.scenes).find(
    ([id, manifest]) => has(factsOfManifest(manifest)) || has(factsOfKit(state, id, manifest)),
  );
  return scene && `scenes/${scene[0]}`;
}

/** The built-in libraries that some files import, each once. */
function librariesOf(state: ProjectState, paths: readonly string[]): readonly string[] {
  const files = indexOf(state.files);
  return [...new Set(paths.flatMap((path) => files.factsOf(path).libraries))].toSorted();
}

/**
 * What in the code of a project asks for an asset: a file that names it, or a parameter that starts
 * out with it, and for a font also what names its family. Dead code counts, because nothing can
 * tell. What code works out cannot be found.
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
  return entryOf(state.assets, asset)?.kind === "font" ? codeNamingFont(state, asset) : undefined;
}

/**
 * What scenes were shown as, by scene and then revision: one that stays what it was keeps its
 * identity. A few revisions of each, so that two states with the same scene, such as a project and
 * a copy of it, do not take turns at making it anew, and a project with many scenes keeps them all.
 */
const sources = new Map<string, Map<string, SceneSource>>();
/** How many revisions of one scene are kept, the ones last shown. */
const REVISIONS_KEPT = 4;

interface KnownFonts {
  readonly files: ProjectState["files"];
  readonly assets: ProjectState["assets"] | undefined;
  /** What clips give its parameters, as far as it is text. */
  readonly given: string;
  readonly fonts: readonly SceneFont[];
}

const knownFonts = new WeakMap<SceneManifest, KnownFonts>();

/** What a scene can have of fonts, the same however the project came by them. */
function sceneFontsOf(
  state: ProjectState,
  scene: string,
  manifest: SceneManifest,
  paths: readonly string[],
): readonly SceneFont[] {
  const { files: code, assets } = state;
  const given = textsGivenIn(state.timelines).get(scene) ?? "";
  const known = knownFonts.get(manifest);
  if (known && known.files === code && known.assets === assets && known.given === given) {
    return known.fonts;
  }
  const files = indexOf(state.files);
  const texts = [
    ...paths.map((path) => files.factsOf(path)),
    factsOfManifest(manifest),
    factsOfKit(state, scene, manifest),
    { text: given, fonts: new Map<string, boolean>() },
  ];
  const named = fontsNamed(state, texts);
  // The default font comes along: it draws every character that the others have not.
  const fonts = [...new Set(named.length > 0 ? [...named, defaultFamilyOf(state)] : [])]
    .map(({ family, names, files: own }) => ({
      family,
      names,
      files: own.map(({ hash, weight, style }) => ({ hash, weight, style })),
    }))
    .toSorted((a, b) => (a.family < b.family ? -1 : 1));
  knownFonts.set(manifest, { files: code, assets, given, fonts });
  return fonts;
}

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
  const libraries = librariesOf(state, paths);
  const fonts = sceneFontsOf(state, scene, manifest, paths);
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
