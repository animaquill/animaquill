import {
  CURVE_CODES,
  PICTURE_CODES,
  PROPERTY_CODES,
  REFERENCE_CODES,
  MANIFEST_CODES,
  STRETCH_CODES,
  TIMING_CODES,
  UNSUPPORTED_CODES,
  type ProjectProblem,
  type ProjectState,
} from "@animaquill/core";
import { objectText } from "./context.ts";
import { HAS_CHINESE } from "./issues.ts";

/**
 * Problems as AI reads them, one line each: E for errors, W for warnings, C for checks, the code,
 * what it is about and where, in English from its code and parameters. What code threw is data,
 * not words of ours: it comes last, as it was, quoted.
 */

type Params = Readonly<Record<string, string | number>>;

const str = (value: unknown) => String(value ?? "");

const quoted = (value: unknown) => JSON.stringify(str(value));

/** What cuts a text off: an element by its name, or an edge. */
function cutter(by: string): string {
  if (by === "edge") return "the edge of its clip";
  return by.startsWith("edge-") ? `the ${by.slice(5)} edge of the picture` : `${by}, its box`;
}

/** Why a scene stopped for good, and what to look for. */
export function stoppedText(reason: unknown): string {
  switch (reason) {
    case "silent":
      return "its code ran on and never came back, most likely a loop that never ends";
    case "stuck":
      return "its code never got to the frame: it waits for what does not come, or does far too much";
    case "flood":
    case "oversized":
      return "its code sent far too much to the editor";
    case "replay":
      return "its code keeps starting over";
    case "focus":
      return "its code keeps taking the keyboard from the editor";
    case "no-origin":
      return "scenes hung so often that the page has nowhere left to run one; only the user reloading the editor page helps";
    default:
      return "it could not run";
  }
}

/** Where a version, not the master, uses something. */
const inVersion = (p: Params) => (p.version === undefined ? "" : ` in version ${str(p.version)}`);

/** The words of problems that the project alone tells, by code. */
export const PROBLEM_TEXTS: Readonly<Record<string, (params: Params) => string>> = {
  "unsupported-timeline-clip": (p) =>
    `nested timeline ${str(p.timeline)} does not show in this editor version yet`,
  "asset-missing": (p) =>
    `uses asset ${str(p.asset)}${inVersion(p)}, which is not in assets.json: the clip shows and plays nothing of it`,
  "scene-missing": (p) =>
    `uses scene ${str(p.scene)}${inVersion(p)}, which the project does not have: the clip shows nothing`,
  "sound-missing": (p) =>
    `uses sound ${str(p.sound)}${inVersion(p)}, which the project does not have: the clip plays nothing`,
  "unsupported-caption-display": (p) =>
    `${str(p.count)} captions on this track do not show in this editor version yet, nor in exported video`,
  "unsupported-audio-effect": (p) =>
    `${str(p.count)} sound effects on this ${str(p.where)} are of a type this editor version does not know (or for pictures); the mix leaves them out`,
  "unsupported-audio-property": (p) =>
    `${str(p.property)} is not applied by this editor version yet; preview and export ignore it`,
  "unsupported-loop": () =>
    "loop is not applied to video and sound by this editor version yet: the media does not start again",
  "version-unlisted": (p) =>
    `this version is about ${str(p.missing)}, which animaquill.json does not list: nothing uses it`,
  "strings-unlisted": (p) =>
    `the strings of language ${str(p.language)}, which animaquill.json does not list: nothing uses them`,
  "language-without-strings": (p) =>
    `language ${str(p.language)} has no string table (locales/${str(p.language)}.json): its texts are those of the master`,
  "manifest-over-limit": (p) =>
    `${str(p.field)} is ${str(p.value)}, more than the ${str(p.limit)} the editor writes; the project opens as it is`,
  "time-off-grid": (p) =>
    `${str(p.count)} of its times are between frames of the editing frame rate ${str(p.fps)}; playing and exporting are as usual, and dragging lands on frames`,
  "unsupported-draft": () => "a draft clip still shows and exports in this editor version",
  "unsupported-override": (p) =>
    `the changes of version ${str(p.version ?? p.format ?? p.language)} are not applied by this editor version yet`,
  "property-orphan": (p) =>
    `nothing in the scene takes ${str(p.path)}, so its keyframes do nothing`,
  "property-orphan-element": (p) =>
    `the scene page has no element for ${str(p.path)} right now, so its keyframes wait for it`,
  "property-renamed": (p) =>
    `${str(p.from)} is now ${str(p.to)}; the keyframes still work under the old path`,
  "property-mismatch": (p) =>
    `the value of ${str(p.path)} is no ${str(p.type)}, so the default applies`,
  "unknown-ease-preset": (p) =>
    `${str(p.path)} has preset ${JSON.stringify(str(p.preset))}, which this editor version does not know: that stretch goes linearly`,
  "ease-params-invalid": (p) =>
    p.reason === "steps"
      ? `${str(p.path)} has a preset in steps without a whole number of steps above 0: that stretch goes linearly`
      : `${str(p.path)} has a ${str(p.interp)} whose values are out of range (amplitude below 1, period not above 0, or a spring that overflows): that stretch goes linearly`,
  "noise-not-applicable": (p) =>
    `${str(p.path)} is a ${str(p.type)}, which noise cannot shake: the noise does nothing`,
  "scene-param-id": (p) =>
    `the id of parameter ${JSON.stringify(str(p.name))} cannot be a property path, which has only letters, digits, _ and -`,
  "drawing-font": (p) =>
    `the text of SVG asset ${str(p.asset)} asks for the font ${JSON.stringify(str(p.font))}, which this computer does not have: another font shows`,
  "drawing-outside": (p) =>
    `SVG asset ${str(p.asset)} refers to other image files, which are left out of the picture: put them into the SVG as data: addresses`,
  "drawing-moves": (p) =>
    `SVG asset ${str(p.asset)} has an animation of its own, which an image clip does not play: it stands still`,
  "scene-registration": (p) =>
    `the scene registers ${str(p.target) || "something"} in a way the editor cannot use (${str(p.problem)})`,
  "scene-error": () => "the code threw an error",
  "scene-rejection": () => "a promise of the code was rejected and nothing handled it",
  "scene-loader": () => "the scene could not load",
  "scene-resource": () => "a file the scene asked for did not load",
  "scene-blocked": () => "the scene asked for something it may not have",
  "scene-api": (p) => `the scene used the runtime in a way it does not take (${str(p.code)})`,
  "scene-stopped": (p) => `the scene stopped for good and shows nothing: ${stoppedText(p.reason)}`,
  "handles-flood": () => "the scene draws too many handles; some are left out",
  "text-overlap": (p) =>
    `text ${quoted(p.text)} and ${quoted(p.other)} lie on each other (${str(p.share)}% of the smaller one): apart, or one after the other in time, both can be read`,
  "text-cut": (p) =>
    `text ${quoted(p.text)} is cut off by ${cutter(str(p.by))}, ${str(p.share)}% of it does not show: it fits with more room, a smaller size or another line`,
  "text-edge": (p) =>
    `text ${quoted(p.text)} ends ${str(p.left)} units from the ${str(p.side)} edge of the picture, inside the margin of ${str(p.safe)} that screens and apps may cover`,
  "text-small": (p) =>
    `text ${quoted(p.text)} is ${str(p.size)} units high${Number(p.more) > 0 ? `, ${str(p.more)} more like it` : ""}: hard to read below 28 when the picture is 1080 high`,
  "text-contrast": (p) =>
    `text ${quoted(p.text)} has contrast ${str(p.contrast)}:1 with what is behind it: from 3:1 on it can be seen, from 4.5:1 on it reads well`,
  "text-behind-canvas": (p) =>
    `text ${quoted(p.text)} does not show: every canvas of a scene lies over its HTML, whatever z-index says. Draw the text on the canvas, or draw with <svg> or CSS in place of the canvas, or put the canvas in a scene of its own below this one`,
  "text-outside": (p) =>
    `text ${quoted(p.text)} never shows: all of it is laid out past ${cutter(str(p.by))}, from the start of its clip to its end. Its left and top have to be inside of the page of the scene, which is as large as the clip`,
  "font-missing": (p) =>
    `text ${quoted(p.text)} asks for ${str(p.fonts)}, which is neither in the project nor on this computer, so another font shows: a font that is an asset shows everywhere`,
  "picture-empty": () =>
    "the first frame is one flat color or gradient, and it is what covers and previews show: something on it from 0 on changes that",
  "nothing-moves": (p) =>
    `scene ${str(p.scene)} has code that animates, and its first, middle and last frame are the same picture: its animation does not run, or not on what shows`,
  "tail-empty": (p) =>
    `content ends at ${str(p.end)} and the timeline is ${str(p.length)} long: ${str(p.empty)} s of background only at its end`,
  "gap-empty": (p) => `nothing to see from ${str(p.from)} to ${str(p.to)}: background only`,
  "sound-past-picture": (p) =>
    `the last picture ends at ${str(p.picture)} and sound goes on to ${str(p.sound)}, over background only`,
  "editor-diagnostic": () => "the code editor reports this",
  "folder-file": () => "a file of the project folder could not come in",
  "import-note": () => "the import notes this",
};

/** All codes the project alone tells, which have to have words here. */
export const STATIC_PROBLEM_CODES: readonly string[] = [
  ...REFERENCE_CODES,
  ...UNSUPPORTED_CODES,
  ...TIMING_CODES,
  ...MANIFEST_CODES,
  ...PROPERTY_CODES,
  ...CURVE_CODES,
];

/** The codes of what a look at the picture and at the length of a timeline finds, likewise. */
export const PICTURE_PROBLEM_CODES: readonly string[] = [...PICTURE_CODES, ...STRETCH_CODES];

const LETTERS = { error: "E", warning: "W", check: "C" } as const;

/** One problem as one line, with what fixes it on a line of its own. */
export function problemLines(
  state: ProjectState,
  problem: ProjectProblem,
  note?: string,
): readonly string[] {
  const { severity, code, params, subject, file, line, column, place, detail, fix } = problem;
  const words = PROBLEM_TEXTS[code]?.(params) ?? code.replaceAll("-", " ");
  const about = subject ? ` ${objectText(state, subject)}` : "";
  const where = file
    ? ` ${file}${line !== undefined ? `:${line}${column !== undefined ? `:${column}` : ""}` : ""}`
    : "";
  const at = place !== undefined && !file ? ` at ${place}` : "";
  // What the code said is data: as it was, unless it is in a language the words here are not.
  const said = detail === undefined ? "" : ` | said: ${JSON.stringify(detail.slice(0, 300))}`;
  const saidWords = HAS_CHINESE.test(said) && problem.source !== "runtime" ? "" : said;
  const noted = note === undefined ? "" : ` (${note})`;
  const lines = [`${LETTERS[severity]} ${code}${about}${where}${at}: ${words}${noted}${saidWords}`];
  if (fix) lines.push(`  fix: ${JSON.stringify({ op: fix.type, ...(fix.params as object) })}`);
  return lines;
}
