import { CATALOG, ONLY_EMOJI } from "./catalog.ts";
import { inRanges, unpackRanges, type Ranges } from "./covers.ts";
import type { CatalogFont } from "./types.ts";

/** The font of all text that says no other, and of every character that another font has not. */
export const DEFAULT_FONT = CATALOG[0] as CatalogFont;

/** What draws emoji. */
export const EMOJI_FONT = CATALOG.find(({ emoji }) => emoji === true) as CatalogFont;

/** Those people and AI choose from, in the order of lists. */
export const CHOICES: readonly CatalogFont[] = CATALOG.filter(({ emoji }) => emoji !== true);

/** Every name a font goes by, the one to write first. */
export const namesOf = ({
  family,
  aliases,
}: Pick<CatalogFont, "family" | "aliases">): readonly string[] => [family, ...aliases];

/** Names are the same whatever case they are in, as in CSS. */
export const sameName = (name: string): string => name.trim().toLowerCase();

const byName = new Map<string, CatalogFont>();
// A newer version of a font comes after the older one, and has its names from then on.
for (const font of CATALOG) for (const name of namesOf(font)) byName.set(sameName(name), font);

const byId = new Map(CATALOG.map((font) => [font.id, font]));

export const builtInFont = (name: string): CatalogFont | undefined => byName.get(sameName(name));

export const builtInById = (id: string): CatalogFont | undefined => byId.get(id);

/** What shows nothing of its own: joiners, variation selectors, tags, marks of direction. */
const INVISIBLE = /^[\p{Default_Ignorable_Code_Point}\p{Cc}\p{Cf}\p{Zs}\p{Zl}\p{Zp}]$/u;

/** Whether a character shows nothing of its own, so that no font has to have it. */
export const isInvisible = (char: string): boolean => INVISIBLE.test(char);

let onlyEmoji: Ranges | undefined;

const EMOJI_VARIATION = 0xfe0f;

/**
 * Whether some of a text is drawn with the emoji font: what asks to be an emoji, and what no other
 * font of the editor has. A digit or © stays with the font of the text.
 */
export function hasEmoji(text: string): boolean {
  onlyEmoji ??= unpackRanges(ONLY_EMOJI);
  for (const char of text) {
    const code = char.codePointAt(0) as number;
    // Most text is one of these two, and this is asked about a lot of text.
    if (code < 0x2000 || (code >= 0x3400 && code <= 0x9fff)) continue;
    if (code === EMOJI_VARIATION) return true;
    if (inRanges(onlyEmoji, code) && !INVISIBLE.test(char)) return true;
  }
  return false;
}
