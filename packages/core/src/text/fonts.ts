import { CATALOG, DEFAULT_FONT, EMOJI_FONT, hasEmoji, type CatalogFont } from "@animaquill/fonts";
import { isSameHash, type Asset } from "@animaquill/schema";
import type { CommandCall } from "../store.ts";
import { entryOf, type ProjectState, type TimelineState } from "../model.ts";
import { fontsNamedInCode, fontsNamedInValues } from "../scene-plan.ts";
import { fontFamilyOf } from "./families.ts";

/** The properties that say a font, by its name. */
export const FONT_PROPERTIES = ["text.font", "text.second.font"] as const;

/** Where the font of some text is said, or the text itself is. */
export interface FontUse {
  readonly timeline: string;
  readonly clip?: string;
  /** All the text of a track, by its id. */
  readonly track?: string;
  /** A version says it of the clip, by its name in `overrides`. */
  readonly version?: string;
}

/** What one place asks for: a font by its name, or its text, which may have emoji. */
interface Asked extends FontUse {
  readonly font?: string;
  /** The property that says it. */
  readonly path?: string;
  readonly text?: unknown;
}

type Values = Readonly<Record<string, unknown>> | undefined;

interface TextSource {
  readonly kind?: string;
  readonly text?: unknown;
  readonly second?: unknown;
}

/** Documents that are open since before captions were texts call them captions. */
const TEXT_KINDS: ReadonlySet<unknown> = new Set(["text", "caption"]);

const isText = (source: unknown): source is TextSource =>
  TEXT_KINDS.has((source as TextSource | undefined)?.kind);

function* saidBy(use: FontUse, values: Values): Generator<Asked> {
  for (const path of FONT_PROPERTIES) {
    const font = values?.[path];
    if (typeof font === "string") yield { ...use, font, path };
  }
}

function* textsOf(use: FontUse, { text, second }: TextSource): Generator<Asked> {
  yield { ...use, text };
  if (second !== undefined) yield { ...use, text: second };
}

/** Everything in a timeline that decides which fonts its text is drawn with. */
function* askedIn(id: string, timeline: TimelineState): Generator<Asked> {
  for (const [track, state] of Object.entries(timeline.tracks)) {
    yield* saidBy({ timeline: id, track }, (state as { readonly properties?: Values }).properties);
  }
  for (const clip of Object.values(timeline.clips)) {
    if (!isText(clip.source)) continue;
    const use = { timeline: id, clip: clip.id };
    yield* saidBy(use, clip.properties);
    yield* textsOf(use, clip.source);
    const track = entryOf(timeline.tracks, clip.track) as { readonly properties?: Values };
    const own = clip.properties?.["text.font"] ?? track?.properties?.["text.font"];
    if (own === undefined) yield { ...use, font: DEFAULT_FONT.family };
  }
  for (const [version, { clips }] of Object.entries(timeline.overrides)) {
    for (const [clip, { source, properties }] of Object.entries(clips ?? {})) {
      const use = { timeline: id, clip, version };
      const values = Object.fromEntries(
        FONT_PROPERTIES.map((path) => [path, entryOf(properties, path)?.value]),
      );
      yield* saidBy(use, values);
      if (source && isText(source.value)) yield* textsOf(use, source.value);
    }
  }
}

/** Text in every language, for text that names one of the strings of the project. */
function wordsOf(state: ProjectState, text: unknown): readonly string[] {
  if (typeof text === "string") return [text];
  const key = (text as { readonly string?: unknown } | undefined)?.string;
  if (typeof key !== "string") return [];
  return Object.values(state.locales).flatMap((strings) => entryOf(strings, key)?.text ?? []);
}

/**
 * Every font that the texts of a timeline name, with who says it: a clip or a track, and by which
 * property, or none for a text that names no font and gets the default one. Not what versions say,
 * which do not show yet, nor the font of emoji, which is `EMOJI_FONT` wherever there are any.
 */
export function* fontAsked(
  id: string,
  timeline: TimelineState,
): Generator<{
  readonly font: string;
  readonly clip?: string;
  readonly track?: string;
  readonly path?: string;
}> {
  for (const { font, clip, track, version, path } of askedIn(id, timeline)) {
    if (font === undefined || version !== undefined) continue;
    yield {
      font,
      ...(clip !== undefined && { clip }),
      ...(track !== undefined && { track }),
      ...(path !== undefined && { path }),
    };
  }
}

const usedByState = new WeakMap<ProjectState, ReadonlySet<CatalogFont>>();

/**
 * The fonts of the editor that a project asks for and has no file of: text by the properties of
 * clips, tracks and versions, scenes by their code, and the one of emoji by the text itself.
 */
function lackingIn(state: ProjectState): ReadonlySet<CatalogFont> {
  const known = usedByState.get(state);
  if (known) return known;
  const lacking = new Set<CatalogFont>();
  const seen = new Set<string>();
  const needs = (name: string) => {
    if (seen.has(name)) return;
    seen.add(name);
    const found = fontFamilyOf(state, name);
    if (found?.builtIn && found.files.every(({ asset }) => asset === undefined)) {
      lacking.add(found.builtIn);
    }
  };
  let emoji = false;
  for (const [id, timeline] of Object.entries(state.timelines)) {
    for (const { font, text } of askedIn(id, timeline)) {
      if (font !== undefined) needs(font);
      if (!emoji && text !== undefined) emoji = wordsOf(state, text).some(hasEmoji);
    }
  }
  if (emoji) needs(EMOJI_FONT.family);
  for (const { family } of fontsNamedInCode(state)) needs(family);
  usedByState.set(state, lacking);
  return lacking;
}

/**
 * The fonts of the editor that a change starts to use, and the project has no file of: they come
 * into the project with the change, see `fontCalls`. What was used without a file before stays as
 * it is, and is drawn all the same: a change does not put right what it is not about.
 */
export function fontsMissing(before: ProjectState, after: ProjectState): readonly CatalogFont[] {
  const lacking = lackingIn(after);
  if (lacking.size === 0) return [];
  const already = lackingIn(before);
  return CATALOG.filter((font) => lacking.has(font) && !already.has(font));
}

/**
 * The fonts of the editor that one text is drawn with, by itself or as its track has it, and the
 * project has no file of. For a change of its words, which brings them, see `executeWithFonts`.
 */
export function fontsLackedBy(
  state: ProjectState,
  timeline: string,
  id: string,
): readonly CatalogFont[] {
  const lacking = lackingIn(state);
  const found = entryOf(state.timelines, timeline);
  const clip = found && entryOf(found.clips, id);
  if (lacking.size === 0 || !found || !clip) return [];
  const names = new Set<string>();
  for (const { font, path, ...use } of askedIn(timeline, found)) {
    if (font === undefined || use.version !== undefined) continue;
    const isOwn = use.clip === id;
    const isOfTrack = use.track === clip.track && clip.properties?.[path ?? ""] === undefined;
    if (isOwn || isOfTrack) names.add(font);
  }
  const used = new Set([...names].map((name) => fontFamilyOf(state, name)?.builtIn));
  return CATALOG.filter((font) => lacking.has(font) && used.has(font));
}

/** Where the file of a font of the editor is in a project. */
export const fontPath = ({ file }: CatalogFont): string => `assets/fonts/${file}`;

/** The id of its asset: the same in every project, so that two people who add it add one. */
const assetIdOf = ({ id }: CatalogFont): string => {
  const [slug, version] = id.split("@");
  return `font-${slug}${version === "1" ? "" : `-${version}`}`;
};

/** A font of the editor as an asset, which is all in the catalog. */
export const fontAsset = (font: CatalogFont) =>
  ({
    name: font.label,
    kind: "font",
    path: fontPath(font),
    hash: font.hash,
    size: font.size,
    font: { family: font.family, weight: [...font.weight], style: "normal" },
    license: font.license,
  }) as const satisfies Asset;

/**
 * What puts fonts into a project, before the change that uses them and in the same step. Those the
 * project has by now are left out, as when somebody else added one meanwhile.
 */
export function fontCalls(
  state: ProjectState,
  fonts: readonly CatalogFont[],
): readonly CommandCall[] {
  const assets = Object.values(state.assets ?? {});
  return fonts
    .filter(({ hash }) => !assets.some((asset) => asset.hash && isSameHash(asset.hash, hash)))
    .map((font) => {
      const id = assetIdOf(font);
      // An asset of the person can have the id, and then this one gets another.
      let free = id;
      for (let count = 2; entryOf(state.assets, free); count += 1) free = `${id}-v${count}`;
      return { type: "asset.add", params: { id: free, asset: fontAsset(font) } };
    });
}

/**
 * Where text uses the font of an asset, by its family, and which clips give a scene its name. Code
 * is not among them.
 */
export function usesOfFont(state: ProjectState, asset: string): readonly FontUse[] {
  if (entryOf(state.assets, asset)?.kind !== "font") return [];
  const seen = new Map<string, boolean>();
  const isIt = (name: string) => {
    const known = seen.get(name);
    if (known !== undefined) return known;
    const is = fontFamilyOf(state, name)?.files.some((file) => file.asset === asset) === true;
    seen.set(name, is);
    return is;
  };
  const emojiFont = isIt(EMOJI_FONT.family);
  const uses = new Map<string, FontUse>();
  const names = (properties: Values) =>
    fontsNamedInValues(state, properties).some(({ files }) =>
      files.some((file) => file.asset === asset),
    );
  const add = (use: FontUse) => uses.set(JSON.stringify(use), use);
  for (const [id, timeline] of Object.entries(state.timelines)) {
    for (const clip of Object.values(timeline.clips)) {
      if (names(clip.properties)) add({ timeline: id, clip: clip.id });
    }
    for (const [version, { clips }] of Object.entries(timeline.overrides)) {
      for (const [clip, { properties }] of Object.entries(clips ?? {})) {
        if (names(properties)) add({ timeline: id, clip, version });
      }
    }
    for (const { font, text, path: _path, ...use } of askedIn(id, timeline)) {
      const used =
        (font !== undefined && isIt(font)) ||
        (emojiFont && text !== undefined && wordsOf(state, text).some(hasEmoji));
      if (used) add(use);
    }
  }
  return [...uses.values()];
}
