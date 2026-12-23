import {
  DEFAULT_FONT,
  EMOJI_FONT,
  hasEmoji,
  inRanges,
  isInvisible,
  unpackRanges,
  type CatalogFont,
  type Ranges,
} from "@animaquill/fonts";
import { parseTime, toSeconds } from "@animaquill/schema";
import { entryOf, type ClipState, type ProjectState } from "../model.ts";
import { fontFamilyOf, type FontFamily } from "../text/families.ts";
import { fontAsked, fontCalls } from "../text/fonts.ts";
import { inherited } from "../text/inherit.ts";
import { plannedFonts, textContentOf } from "../text/source.ts";
import { withId, type OperationCall, type ProblemSubject, type ProjectProblem } from "./model.ts";
import { outputsOf } from "./unsupported.ts";

/**
 * What is wrong with texts, from the project alone, so that the editor, a command line and AI find
 * the same. How wide characters are takes a browser, so nothing here says where text ends up.
 */
export const TEXT_CODES = [
  "text-font-missing",
  "font-not-in-project",
  "glyph-missing",
  "caption-too-fast",
] as const;

export type TextCode = (typeof TEXT_CODES)[number];

export interface TextInputs {
  /**
   * The characters a font of the editor has: `rangesOf` of `@animaquill/fonts/characters`. That is
   * large, so whoever has it hands it in, and without it no missing character is found.
   */
  readonly characters?: (font: Pick<CatalogFont, "id">) => Ranges;
}

/** How fast people can read: characters of Chinese and its neighbours, and letters, in a second. */
const IDEOGRAPHS_A_SECOND = 9;
const LETTERS_A_SECOND = 20;

const IDEOGRAPH = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;
const LETTER = /[\p{L}\p{N}]/gu;

/** How many seconds it takes to read a text. */
export function readingSeconds(text: string): number {
  const ideographs = text.match(IDEOGRAPH)?.length ?? 0;
  const letters = (text.match(LETTER)?.length ?? 0) - ideographs;
  return ideographs / IDEOGRAPHS_A_SECOND + Math.max(letters, 0) / LETTERS_A_SECOND;
}

/** More of the missing characters are named by none. */
const MOST_NAMED = 20;

/** Whether a font has a character: undefined where nobody knows, as for one without `covers`. */
type Has = (codePoint: number) => boolean | undefined;

/** Which characters of texts no font has, for one state of the project. */
class Characters {
  readonly #state: ProjectState;
  readonly #characters: NonNullable<TextInputs["characters"]>;
  readonly #has = new Map<string, Has>();
  /** By font and character, as the same ones come again and again. */
  readonly #known = new Map<string, Map<string, boolean>>();

  constructor(state: ProjectState, characters: NonNullable<TextInputs["characters"]>) {
    this.#state = state;
    this.#characters = characters;
  }

  #hasOf(name: string): Has {
    let has = this.#has.get(name);
    if (!has) this.#has.set(name, (has = this.#make(fontFamilyOf(this.#state, name))));
    return has;
  }

  #make(family: FontFamily | undefined): Has {
    if (!family) return () => false;
    if (family.builtIn) {
      const ranges = this.#characters(family.builtIn);
      return (code) => inRanges(ranges, code);
    }
    const covers = family.files.map(({ asset }) => {
      const packed = entryOf(this.#state.assets, asset ?? "")?.font?.covers;
      return packed === undefined ? undefined : unpackRanges(packed);
    });
    return (code) =>
      covers.some((ranges) => ranges !== undefined && inRanges(ranges, code)) ||
      (covers.includes(undefined) ? undefined : false);
  }

  /** The characters of a text in this font that nothing shows, each once. */
  missingIn(text: string, font: string): readonly string[] {
    let known = this.#known.get(font);
    if (!known) this.#known.set(font, (known = new Map()));
    const missing: string[] = [];
    for (const char of new Set(text)) {
      let lacks = known.get(char);
      if (lacks === undefined) {
        const code = char.codePointAt(0) as number;
        lacks =
          !isInvisible(char) &&
          !hasEmoji(char) &&
          this.#hasOf(DEFAULT_FONT.family)(code) === false &&
          this.#hasOf(EMOJI_FONT.family)(code) === false &&
          this.#hasOf(font)(code) === false;
        known.set(char, lacks);
      }
      if (lacks) missing.push(char);
    }
    return missing;
  }
}

/** What fixes a font that is not in the project: its asset, which brings its file along. */
const fixFor = (state: ProjectState, font: CatalogFont): OperationCall | undefined => {
  const [call] = fontCalls(state, [font]);
  return call && { type: call.type, params: call.params };
};

/** The problems of the texts of a project, see `TEXT_CODES`. */
export function textProblems(
  state: ProjectState,
  { characters }: TextInputs = {},
): readonly ProjectProblem[] {
  const problems: ProjectProblem[] = [];
  const checked = characters && new Characters(state, characters);
  /** Fonts of the editor without a file in the project, which are said once. */
  const said = new Set<string>();
  for (const [timelineId, timeline] of Object.entries(state.timelines)) {
    const texts = Object.values(timeline.clips).filter(({ source }) => source.kind === "text");
    if (texts.length === 0) continue;
    const { partOf } = outputsOf(timeline);
    const partOfTrack = (track: string) =>
      texts.map((clip) => (clip.track === track ? partOf(clip) : undefined)).find(Boolean);
    const report = (
      problem: Pick<ProjectProblem, "severity" | "params" | "affectsOutput" | "fix" | "place"> & {
        readonly code: TextCode;
      },
      subject: ProblemSubject,
    ) => problems.push(withId({ source: "text", subject, ...problem }));

    for (const { font, clip, track, path } of fontAsked(timelineId, timeline)) {
      const family = fontFamilyOf(state, font);
      const subject: ProblemSubject =
        track === undefined
          ? { kind: "clip", id: clip ?? "", timeline: timelineId }
          : { kind: "track", id: track, timeline: timelineId };
      if (!family) {
        const own = entryOf(timeline.clips, clip ?? "");
        const part = track === undefined ? own && partOf(own) : partOfTrack(track);
        report(
          {
            code: "text-font-missing",
            severity: "error",
            params: { font },
            ...(path !== undefined && { place: path }),
            ...(part && { affectsOutput: part }),
          },
          subject,
        );
      } else if (family.builtIn && family.files.every(({ asset }) => asset === undefined)) {
        if (said.has(family.builtIn.id)) continue;
        said.add(family.builtIn.id);
        const fix = fixFor(state, family.builtIn);
        report(
          {
            code: "font-not-in-project",
            severity: "warning",
            params: { font: family.family },
            ...(fix && { fix }),
          },
          subject,
        );
      }
    }

    for (const clip of texts) {
      const subject: ProblemSubject = { kind: "clip", id: clip.id, timeline: timelineId };
      const track = entryOf(timeline.tracks, clip.track);
      const content = textContentOf(state, clip);
      if (checked) {
        const { properties } = inherited(clip, track);
        // The first is the one of the text, and the second of the second one unless they share it.
        const [first, next] = plannedFonts(state, properties, content);
        const own = first?.family ?? DEFAULT_FONT.family;
        const lacking = new Set(checked.missingIn(content.text, own));
        if (content.second !== undefined) {
          for (const char of checked.missingIn(content.second, next?.family ?? own)) {
            lacking.add(char);
          }
        }
        if (lacking.size > 0) {
          const part = partOf(clip);
          report(
            {
              code: "glyph-missing",
              severity: "warning",
              params: {
                characters: [...lacking].slice(0, MOST_NAMED).join(""),
                count: lacking.size,
              },
              ...(part && { affectsOutput: part }),
            },
            subject,
          );
        }
      }
      if (track?.kind === "caption" && !clip.hidden) tooFast(clip, content, subject, report);
    }
  }
  return problems;
}

type Report = (
  problem: { code: TextCode; severity: "warning"; params: Record<string, string | number> },
  subject: ProblemSubject,
) => void;

const inTenths = (seconds: number) => Math.round(seconds * 10) / 10;

function tooFast(
  clip: ClipState,
  { text, second }: { readonly text: string; readonly second?: string | undefined },
  subject: ProblemSubject,
  report: Report,
): void {
  const seconds = toSeconds(parseTime(clip.duration));
  // People read one of the two.
  const needed = Math.max(readingSeconds(text), readingSeconds(second ?? ""));
  if (needed <= seconds + 1e-6) return;
  report(
    {
      code: "caption-too-fast",
      severity: "warning",
      params: { seconds: inTenths(seconds), needed: Math.ceil(needed * 10 - 1e-6) / 10 },
    },
    subject,
  );
}
