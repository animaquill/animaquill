import { DEFAULT_FONT, EMOJI_FONT, hasEmoji } from "@animaquill/fonts";
import type { Properties } from "@animaquill/schema";
import { entryOf, type ClipState, type ProjectState } from "../model.ts";
import { firstValue, type Version } from "../render-plan.ts";
import { stageOf, type TextArea } from "../view.ts";
import { fontFamilyOf } from "./families.ts";
import { widestText, type TextContent } from "./layout.ts";
import type { TextMotions } from "./motion.ts";
import { textValue } from "./style.ts";

/** A font that a text is drawn with, by the name its style says, with the files that draw it. */
export interface PlannedFont {
  readonly family: string;
  /** By their content. None for a name that nobody has: the default font stands in. */
  readonly files: readonly {
    readonly file: string;
    readonly weight: readonly [number, number];
    readonly style: "normal" | "italic";
  }[];
}

/**
 * A text ready to be laid out and drawn: what it says, with references to string tables made into
 * text, and the fonts for it: those its style names, the default one that stands in for characters
 * they lack, and the one of emoji where there are any.
 */
export interface TextSource extends TextContent {
  readonly kind: "text";
  readonly fonts: readonly PlannedFont[];
  /** How wide it gets before lines break, where the style says no width: see `widestText`. */
  readonly maxWidth: number;
  /** How wide the picture is, in world units: no motion spreads a line wider than that. */
  readonly pictureWidth: number;
  /** How its characters come and go. What else is at its edges is a transition of its layer. */
  readonly motion?: TextMotions;
  /**
   * What its words do whatever the moment: none of them pops while people type the text, and one of
   * them is all the way up while they set by how much, see `heldPop`.
   */
  readonly popped?: 0 | 1;
}

type Format = ProjectState["manifest"]["formats"][number];

/** Without a safe area, how far from the edges of the picture a text stays, as shares of it. */
const SIDES = 0.06;
const ENDS = 0.06;
/** Where phones put buttons and words over an upright video. */
const UPRIGHT_ENDS = 0.18;

/** The part of the world where the texts of a format go: its safe area, or a margin all around. */
export function textAreaOf(format: Format): TextArea {
  const { width, height } = stageOf(format);
  const ends = height > width ? UPRIGHT_ENDS : ENDS;
  const {
    left = SIDES,
    right = SIDES,
    top = ends,
    bottom = ends,
  } = format.safeArea ?? ({} as Partial<NonNullable<Format["safeArea"]>>);
  return {
    left: width * (left - 0.5),
    right: width * (0.5 - right),
    top: height * (top - 0.5),
    bottom: height * (0.5 - bottom),
  };
}

/** The widest a text gets by itself in a format, in world units. */
export const widestIn = (format: Format): number =>
  widestText(stageOf(format).width, format.safeArea);

/** The language of a version: the first one, until versions say which. */
const languageOf = (state: ProjectState, _version?: Version): string | undefined =>
  state.manifest.languages[0]?.id;

/** What a text says: itself, or the string it names, and nothing for one the project has not. */
function wordsIn(state: ProjectState, text: unknown, version?: Version): string {
  if (typeof text === "string") return text;
  const key = (text as { readonly string?: unknown } | undefined)?.string;
  const language = languageOf(state, version);
  if (typeof key !== "string" || language === undefined) return "";
  const said = (of: string) => entryOf(entryOf(state.locales, of), key)?.text;
  return said(language) ?? said(state.manifest.languages[0]?.id ?? language) ?? "";
}

type Words = NonNullable<TextContent["words"]>;

/** What the text of a clip says in a version, with strings of the string tables in place. */
export function textContentOf(
  state: ProjectState,
  clip: ClipState,
  version?: Version,
): TextContent {
  const { text, second, emphasis, words } = clip.source as {
    readonly text?: unknown;
    readonly second?: unknown;
    readonly emphasis?: readonly string[];
    readonly words?: Words;
  };
  const under = second === undefined ? "" : wordsIn(state, second, version);
  return {
    text: wordsIn(state, text, version),
    ...(under !== "" && { second: under }),
    ...(emphasis && { emphasis }),
    ...(words && { words }),
  };
}

const NONE: ProjectState["assets"] = {};
const byAssets = new WeakMap<object, Map<string, readonly PlannedFont[]>>();
/** The same fonts are the same object, so that a text stays as it is when another asset comes. */
const alike = new Map<string, readonly PlannedFont[]>();
/** Forgotten beyond this many, which only makes what comes next be told apart once more. */
const MOST_ALIKE = 1000;

/** The name of a font as a style has it: as `layoutStyleOf` says it. */
const fontIn = (properties: Properties, path: string): string => {
  const font = textValue(path, (of) => firstValue(entryOf(properties, of)));
  return typeof font === "string" ? font : DEFAULT_FONT.family;
};

/** The fonts for a text of this look: see `TextSource.fonts`. */
export function plannedFonts(
  state: Pick<ProjectState, "assets">,
  properties: Properties,
  { text, second }: TextContent,
): readonly PlannedFont[] {
  const names = new Set([fontIn(properties, "text.font")]);
  if (second !== undefined) names.add(fontIn(properties, "text.second.font"));
  names.add(DEFAULT_FONT.family);
  if (hasEmoji(text) || (second !== undefined && hasEmoji(second))) names.add(EMOJI_FONT.family);
  const assets = state.assets ?? (NONE as object);
  let known = byAssets.get(assets);
  if (!known) byAssets.set(assets, (known = new Map()));
  const key = [...names].join("\n");
  const before = known.get(key);
  if (before) return before;
  const made = [...names].map((family) => ({
    family,
    files: (fontFamilyOf(state, family)?.files ?? []).map(({ hash, weight, style: slant }) => ({
      file: hash,
      weight,
      style: slant,
    })),
  }));
  const said = JSON.stringify(made);
  const same = alike.get(said) ?? made;
  if (alike.size >= MOST_ALIKE) alike.clear();
  alike.set(said, same);
  known.set(key, same);
  return same;
}
