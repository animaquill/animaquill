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
  type ObjectRef,
  TEXT_CODES,
} from "@animaquill/core";
import { CLIP_KINDS } from "@animaquill/schema";
import { objectText } from "./context.ts";
import { HAS_CHINESE, englishRule } from "./issues.ts";
import type { ToolHost } from "./types.ts";
import { SCENE_API_TEXTS, sceneProblemText } from "./scene-problems-en.ts";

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
  "text-font-missing": (p) =>
    `no font is called ${quoted(str(p.font))}, neither in the project nor in the editor: the text shows in the default font`,
  "font-not-in-project": (p) =>
    `the font ${quoted(str(p.font))} comes from the editor and its file is not in the project: it looks the same here, and other programs that open the project lack it`,
  "glyph-missing": (p) =>
    `no font has ${str(p.count)} of its characters: ${quoted(str(p.characters))}; they are left out of the picture`,
  "caption-too-fast": (p) =>
    `on screen for ${str(p.seconds)} s, and it takes about ${str(p.needed)} s to read`,
  "unsupported-clip-kind": (p) =>
    `its source.kind is ${quoted(str(p.kind))}, which this editor does not have: the clip shows and plays nothing. Kinds: ${CLIP_KINDS.join(", ")}`,
  "unsupported-timeline-clip": (p) =>
    `nested timeline ${str(p.timeline)} does not show in this editor version yet`,
  "asset-missing": (p) =>
    `uses asset ${str(p.asset)}${inVersion(p)}, which is not in assets.json: the clip shows and plays nothing of it`,
  "scene-missing": (p) =>
    `uses scene ${str(p.scene)}${inVersion(p)}, which the project does not have: the clip shows nothing`,
  "sound-missing": (p) =>
    `uses sound ${str(p.sound)}${inVersion(p)}, which the project does not have: the clip plays nothing`,
  "unsupported-audio-effect": (p) =>
    `${str(p.count)} sound effects on this ${str(p.where)} are of a type this editor version does not know (or for pictures); the mix leaves them out`,
  "unsupported-audio-property": (p) =>
    `${str(p.property)} does nothing on a track; set it on the clips`,
  "unsupported-time": () =>
    "a speed that changes on the way is not finished in this editor version",
  "unsupported-loop": () =>
    "nothing says how long this is, so loop has no place to start again at: a scene or a sound says it with its parameter duration (seconds), a file has it once the editor has read it",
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
    Object.hasOwn(SCENE_API_TEXTS, str(p.problem))
      ? sceneProblemText("scene-api", { code: p.problem, target: p.target })
      : `the scene registers ${str(p.target) || "something"} in a way the editor cannot use (${str(p.problem)})`,
  "scene-error": () => "the code threw an error",
  "scene-rejection": () => "a promise of the code was rejected and nothing handled it",
  "scene-loader": (p) => sceneProblemText("scene-loader", p),
  "scene-resource": (p) =>
    `${str(p.target) || "a file"} did not load: it is broken, or of a kind the browser does not read; PNG, JPEG, WebP, AVIF, SVG, WOFF2, MP3 and MP4 files are read`,
  "scene-blocked": (p) =>
    `the scene has no network and no other pages, so ${str(p.target) || "what it asked for"} is blocked (${str(p.code) || "sandbox"}); paths that code puts together at run time are not found either: files of the project work by a path written out, assets by aq.asset("id")`,
  "scene-api": (p) => sceneProblemText("scene-api", p),
  "scene-stopped": (p) => `the scene stopped for good and shows nothing: ${stoppedText(p.reason)}`,
  "handles-flood": () => "the scene draws too many handles; some are left out",
  "text-overlap": (p) =>
    `text ${quoted(p.text)} and ${quoted(p.other)} lie on each other (${str(p.share)}% of the smaller one): apart, or one after the other in time, both can be read`,
  "text-cut": (p) =>
    `text ${quoted(p.text)} is cut off by ${cutter(str(p.by))}, ${str(p.share)}% of it does not show: it fits with more room, a smaller size or another line`,
  "text-edge": (p) =>
    `text ${quoted(p.text)} ends ${str(p.left)} units from the ${str(p.side)} edge of the picture, inside the margin of ${str(p.safe)} that screens and apps may cover: that is for words to read; large type that fills the picture or runs off it on purpose is fine`,
  "text-small": (p) =>
    `text ${quoted(p.text)} is ${str(p.size)} units high${Number(p.more) > 0 ? `, ${str(p.more)} more like it` : ""}: hard to read below 28 when the picture is 1080 high`,
  "text-contrast": (p) =>
    `text ${quoted(p.text)} has contrast ${str(p.contrast)}:1 with what is behind it: from 3:1 on it can be seen, from 4.5:1 on it reads well`,
  "text-behind-canvas": (p) =>
    `text ${quoted(p.text)} does not show: a canvas of its scene lies over it, because the page has something below that canvas. data-aq-layer="back" on the <canvas> puts it behind all of the page, with the background below it on <body>; or draw the text on the canvas, or draw with <svg> in place of the canvas`,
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
  ...TEXT_CODES,
  ...TIMING_CODES,
  ...MANIFEST_CODES,
  ...PROPERTY_CODES,
  ...CURVE_CODES,
];

/** The codes of what a look at the picture and at the length of a timeline finds, likewise. */
export const PICTURE_PROBLEM_CODES: readonly string[] = [...PICTURE_CODES, ...STRETCH_CODES];

/** A place in a file: its line, or for a document the path of the field, as `tracks.0.clips.2.start`. */
function filePlace({ file, line, column, place }: ProjectProblem): string {
  if (file === undefined) return "";
  if (line !== undefined) return ` ${file}:${line}${column !== undefined ? `:${column}` : ""}`;
  return place === undefined || place === "" ? ` ${file}` : ` ${file} at ${place}`;
}

const LETTERS = { error: "E", warning: "W", check: "C" } as const;

/**
 * A problem of a file of the project folder that did not come in, or only partly: with what reading
 * it said, in English, which names the rule it breaks.
 */
export function fileProblemLine(problem: ProjectProblem): string {
  const { severity, code, params, detail } = problem;
  const known = PROBLEM_TEXTS[code]?.(params);
  const said = detail === undefined ? undefined : englishRule(detail);
  const why = said === undefined || HAS_CHINESE.test(said) ? undefined : said.slice(0, 300);
  const words = known !== undefined && why !== undefined ? `${known}: ${why}` : (known ?? why);
  return `${LETTERS[severity]} ${code}${filePlace(problem)}: ${words ?? code.replaceAll("-", " ")}`;
}

/** One problem as one line, with what fixes it on a line of its own. */
export function problemLines(
  state: ProjectState,
  problem: ProjectProblem,
  note?: string,
): readonly string[] {
  if (problem.source === "folder") return [fileProblemLine(problem)];
  const { severity, code, params, subject, file, place, detail, fix } = problem;
  const words = PROBLEM_TEXTS[code]?.(params) ?? code.replaceAll("-", " ");
  const about = subject ? ` ${objectText(state, subject)}` : "";
  const where = filePlace(problem);
  const at = place !== undefined && !file ? ` at ${place}` : "";
  // What the code said is data: as it was, unless it is in a language the words here are not.
  const said = detail === undefined ? "" : ` | said: ${JSON.stringify(detail.slice(0, 300))}`;
  const saidWords = HAS_CHINESE.test(said) && problem.source !== "runtime" ? "" : said;
  const noted = note === undefined ? "" : ` (${note})`;
  const lines = [`${LETTERS[severity]} ${code}${about}${where}${at}: ${words}${noted}${saidWords}`];
  if (fix) lines.push(`  fix: ${JSON.stringify({ op: fix.type, ...(fix.params as object) })}`);
  return lines;
}

/** The file of the project folder that holds an object: its document, or the code file itself. */
function fileOfObject({ kind, id, timeline }: ObjectRef): string | undefined {
  if (timeline !== undefined) return `timelines/${timeline}/timeline.json`;
  switch (kind) {
    case "project":
      return "animaquill.json";
    case "timeline":
      return `timelines/${id}/timeline.json`;
    case "scene":
      return `scenes/${id}/scene.json`;
    case "sound":
      return `sounds/${id}/sound.json`;
    case "asset":
      return "assets.json";
    case "file":
      return id;
    default:
      return undefined;
  }
}

/**
 * The files that a change goes to and is not in yet, as they have a problem on the disk: the editor
 * leaves such a file as whoever wrote it left it, until it can be read again.
 */
export function notInFolder(host: ToolHost, changed: readonly ObjectRef[]): string[] {
  const files = new Set(changed.map(fileOfObject));
  const held = new Map<string, string>();
  for (const problem of host.problems().all()) {
    const { source, severity, file } = problem;
    if (source !== "folder" || severity !== "error" || file === undefined) continue;
    if (files.has(file) && !held.has(file)) held.set(file, fileProblemLine(problem));
  }
  return [...held].flatMap(([file, line]) => [
    `not in the folder yet: ${file} has an error on the disk, so this change is only in the editor until the file can be read again`,
    `  ${line}`,
  ]);
}
