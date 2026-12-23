import { CATALOG, DEFAULT_FONT, builtInFont, namesOf, sameName } from "@animaquill/fonts";
import type { CatalogFont } from "@animaquill/fonts";
import { isSameHash } from "@animaquill/schema";
import type { ProjectState } from "../model.ts";

/** A file that draws a family, or some weights of it. */
export interface FontFile {
  /** Its asset, where the project has it. */
  readonly asset?: string;
  readonly hash: string;
  readonly weight: readonly [number, number];
  readonly style: "normal" | "italic";
}

/** A font as text and scenes ask for it: by any of its names. */
export interface FontFamily {
  /** The name to write. */
  readonly family: string;
  readonly names: readonly string[];
  readonly files: readonly FontFile[];
  /** The font of the editor that this is, also where the project has its file. */
  readonly builtIn?: CatalogFont;
}

const ofCatalog = new Map(
  CATALOG.map((font): readonly [string, FontFamily] => [
    font.id,
    {
      family: font.family,
      names: namesOf(font),
      files: [{ hash: font.hash, weight: font.weight, style: "normal" }],
      builtIn: font,
    },
  ]),
);

/** The families of the project by name, whichever case it is in. */
type Families = ReadonlyMap<string, FontFamily>;

const NONE: Families = new Map();
const byAssets = new WeakMap<object, Families>();

/** The font of the editor that a file is, whatever its asset is called. */
const builtInOf = (hash: string): CatalogFont | undefined =>
  CATALOG.find((font) => isSameHash(font.hash, hash));

function familiesIn(assets: NonNullable<ProjectState["assets"]>): Families {
  const known = byAssets.get(assets);
  if (known) return known;
  const found = new Map<string, FontFamily>();
  // By id, so that of two files of the same weight it is the same one for everybody.
  const fonts = Object.keys(assets)
    .filter((id) => assets[id]?.kind === "font")
    .toSorted();
  for (const id of fonts) {
    const { font, hash } = assets[id] as (typeof assets)[string];
    if (hash === undefined) continue;
    const builtIn = builtInOf(hash);
    const family = builtIn?.family ?? font?.family;
    if (family === undefined) continue;
    const file: FontFile = {
      asset: id,
      hash,
      weight: builtIn?.weight ?? font?.weight ?? [400, 400],
      style: builtIn ? "normal" : (font?.style ?? "normal"),
    };
    const names = builtIn ? namesOf(builtIn) : [family];
    const before = found.get(sameName(family));
    const files = before ? [...before.files, file] : [file];
    // A family with a file of its own is the person's, although one of the files is the editor's.
    const own = !builtIn || (before && !before.builtIn);
    const all = before?.names ?? names;
    const made: FontFamily = {
      family: before?.family ?? family,
      names: all,
      files,
      ...(!own && { builtIn }),
    };
    for (const name of all) found.set(sameName(name), made);
  }
  byAssets.set(assets, found);
  return found;
}

const projectFamilies = ({ assets }: Pick<ProjectState, "assets">): Families =>
  assets ? familiesIn(assets) : NONE;

/**
 * What a name of a font means in a project: a font of the project first, then one that comes with
 * the editor. Nothing for a name nobody has: the fonts of the computer never count.
 */
export function fontFamilyOf(
  state: Pick<ProjectState, "assets">,
  name: string,
): FontFamily | undefined {
  const own = projectFamilies(state).get(sameName(name));
  if (own) return own;
  const builtIn = builtInFont(name);
  return builtIn && ofCatalog.get(builtIn.id);
}

/** The font of text that says no other. */
export const defaultFamilyOf = (state: Pick<ProjectState, "assets">): FontFamily =>
  fontFamilyOf(state, DEFAULT_FONT.family) as FontFamily;

/** Every name of a font there is in a project, with what it means. */
export function* fontNames(
  state: Pick<ProjectState, "assets">,
): Generator<readonly [string, FontFamily]> {
  const own = projectFamilies(state);
  yield* own;
  for (const font of CATALOG) {
    // An older version of a font has no name of its own any more, see `builtInFont`.
    if (font.emoji || builtInFont(font.family) !== font) continue;
    const family = ofCatalog.get(font.id) as FontFamily;
    for (const name of namesOf(font)) {
      const key = sameName(name);
      if (!own.has(key)) yield [key, family];
    }
  }
}
