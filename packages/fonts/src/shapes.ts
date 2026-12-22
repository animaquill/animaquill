import { CHARACTERS } from "./characters.ts";
import { unpackRanges, type Ranges } from "./covers.ts";
import type { CatalogFont } from "./types.ts";

/**
 * What drawing needs of the fonts besides their files, which is large: the characters each has, and
 * the blank font. On its own (`@animaquill/fonts/characters`), so that a page has it only once
 * something draws or checks text.
 */
export { BLANK_FONT } from "./characters.ts";

const unpacked = new Map<string, Ranges>();

/** The characters of a font of the catalog, see `CHARACTERS`, unpacked once. */
export function rangesOf({ id }: Pick<CatalogFont, "id">): Ranges {
  const known = unpacked.get(id);
  if (known) return known;
  const ranges = unpackRanges(CHARACTERS[id] ?? "");
  unpacked.set(id, ranges);
  return ranges;
}
