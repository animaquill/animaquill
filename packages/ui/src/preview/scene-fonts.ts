import type { RenderPlan, SceneFont } from "@animaquill/core";
import { CATALOG, DEFAULT_FONT, fontFacesCss, sameName } from "@animaquill/fonts";
import { isSameHash } from "@animaquill/schema";
import { PAGE_STYLES, builtInPath } from "@animaquill/scene-kit";
import { editorFonts, type FontShelf } from "../text/font-shelf.ts";

/** Where the fonts of a scene are, next to the built-in libraries. */
const FOLDER = "fonts";

export interface SceneFontFiles {
  /** By where the scene has them: the files, and the stylesheet with their faces. */
  readonly files: ReadonlyMap<string, Blob>;
  /** The families whose files could not be had, as people know them. */
  readonly missing: readonly string[];
}

/** The file of a font by its hash: the one the project has first, then the editor's own. */
export async function fontFileOf(
  hash: string,
  mediaOf: (hash: string) => Promise<Blob | undefined>,
  shelf: FontShelf = editorFonts,
): Promise<Blob | undefined> {
  const own = await mediaOf(hash).catch(() => undefined);
  if (own) return own;
  const builtIn = CATALOG.find((font) => isSameHash(font.hash, hash));
  return builtIn && shelf.file(builtIn).catch(() => undefined);
}

/** Whether a text of a plan is drawn with a file. */
export const usesFont = ({ layers }: RenderPlan, file: string): boolean =>
  layers.some(
    ({ source }) =>
      source.kind === "text" &&
      source.fonts.some(({ files }) => files.some((each) => each.file === file)),
  );

const isDefault = ({ names }: SceneFont) =>
  names.some((name) => sameName(name) === sameName(DEFAULT_FONT.family));

/**
 * What makes the fonts of a scene work by name in it, see `SceneSource.fonts`. A family with a file
 * that is not there is missing as a whole: a scene never shows one weight in place of another
 * without anybody hearing of it.
 */
export async function sceneFontFiles(
  fonts: readonly SceneFont[],
  mediaOf: (hash: string) => Promise<Blob | undefined>,
  shelf: FontShelf = editorFonts,
): Promise<SceneFontFiles> {
  if (fonts.length === 0) return { files: new Map(), missing: [] };
  const hashes = [...new Set(fonts.flatMap(({ files }) => files.map(({ hash }) => hash)))];
  const found = await Promise.all(hashes.map((hash) => fontFileOf(hash, mediaOf, shelf)));
  const files = new Map<string, Blob>();
  /** The name of a file in the folder, which is no part of what it is. */
  const names = new Map<string, string>();
  for (const [index, hash] of hashes.entries()) {
    const file = found[index];
    if (!file) continue;
    const name = `${index}.woff2`;
    names.set(hash, name);
    files.set(builtInPath(FOLDER, name), file);
  }
  const isHere = (font: SceneFont) => font.files.every(({ hash }) => names.has(hash));
  const missing = fonts.filter((font) => !isHere(font)).map(({ family }) => family);
  const base = fonts.find(isDefault)?.files[0];
  const urlOf = ({ hash }: { readonly hash: string }) => names.get(hash) ?? "";
  const here = fonts.filter(isHere);
  if (here.length > 0) {
    // Without the default font, what the others have not shows in any that the computer has.
    const css = fontFacesCss(here, urlOf, (base && urlOf(base)) || undefined);
    files.set(builtInPath(FOLDER, PAGE_STYLES), new Blob([css], { type: "text/css" }));
  }
  return { files, missing };
}
