import {
  boxOf,
  buildRenderPlan,
  entryOf,
  isShownAt,
  layerMatrix,
  pictureIssues,
  pictureKey,
  pictureProblem,
  placeTexts,
  safeInsets,
  sceneSourceOf,
  sceneViewOf,
  shortText,
  shownAt,
  stretchProblems,
  transformPoint,
  withId,
  type PictureIssue,
  type PlacedText,
  type ProjectProblem,
  type ProjectState,
  type RenderPlan,
  type Size,
} from "@animaquill/core";
import { quoted } from "./context.ts";
import { problemLines } from "./problems-en.ts";
import type { FoundProblem, LookRequest, LookedMoment, RanProblem, SeenMoment } from "./types.ts";

/**
 * What running code and looking at frames came to, as AI reads it: what the code of the scenes did
 * wrong, with its file and line; what is wrong with the picture, as sure as it can be told; and how
 * things move. Where nothing is wrong each of them is one line. The same findings go to the host as
 * problems of the project, so that the list people see and the words here are about the same things.
 */

/** Which edges text has to stay away from, as a call says it. */
export type SafeKind = "title" | "douyin" | "none";

/** What to watch out for in a format: what the call says, else what the project says, else titles. */
export function checkOf(
  format: Pick<ProjectState["manifest"]["formats"][number], "safeArea">,
  stage: Size,
  kind: SafeKind | undefined,
): NonNullable<LookRequest["check"]> {
  if (kind === "none") return {};
  if (kind !== undefined) return { safe: safeInsets(kind, stage), strict: true };
  const { safeArea } = format;
  if (safeArea) {
    const { top, right, bottom, left } = safeArea;
    return {
      safe: {
        top: top * stage.height,
        right: right * stage.width,
        bottom: bottom * stage.height,
        left: left * stage.width,
      },
      strict: true,
    };
  }
  return { safe: safeInsets("title", stage) };
}

/** A moment as results say it: seconds, with at most three places, which is less than a frame. */
export const momentText = (seconds: number): string => String(Math.round(seconds * 1000) / 1000);

/** What the code of the scenes said, as a part of a result. */
export function codeLines(
  state: ProjectState,
  problems: readonly RanProblem[],
  ran: number,
): readonly string[] {
  if (problems.length === 0)
    return [ran > 0 ? "code problems: none" : "code problems: none (no scene on these frames)"];
  return [
    "code problems (the scenes ran for these frames):",
    ...problems.flatMap(({ problem, seconds }) =>
      problemLines(
        state,
        problem,
        seconds === undefined ? undefined : `at t=${momentText(seconds)}`,
      ),
    ),
  ];
}

const which = ({ name, layer }: PlacedText) => `(${name ? `${name} in ` : ""}${layer})`;
const textOf = (text: PlacedText) => `text ${quoted(shortText(text.text))} ${which(text)}`;
const percent = (share: number) => `${Math.round(share * 100)}%`;

/** An issue of a picture in a few words: what it is, with the numbers to change it by. */
function issueText(issue: PictureIssue): string {
  const text = textOf(issue.text);
  switch (issue.kind) {
    case "overlap":
      return `${text} and ${quoted(shortText(issue.other.text))} ${which(issue.other)} lie on each other: ${percent(issue.share)} of the smaller one`;
    case "cut":
      return issue.by === undefined
        ? `${text} is cut off at the ${issue.side ? `${issue.side} edge of the picture` : "edge of its clip"}: ${percent(issue.share)} of it does not show${issue.side ? " (large type that runs off the picture on purpose is fine)" : ""}`
        : `${text} is cut off by ${issue.by}, which is too small for it: ${percent(issue.share)} of it does not show`;
    case "edge":
      return `${text} ends ${Math.round(issue.left)} units from the ${issue.side} edge (safe area: ${Math.round(issue.safe)}, for words to read; large type that fills the picture on purpose is fine)`;
    case "small":
      return `${text} is ${Math.round(issue.size)} units high${issue.more > 0 ? `, ${issue.more} more like it` : ""}: hard to read below 28`;
    case "contrast":
      return `${text} has contrast ${issue.contrast}:1 with what is behind it: hard to see below 3`;
    case "canvas":
      return `${text} does not show: a canvas lies over it, because the page has something below that canvas: data-aq-layer="back" on the <canvas> puts it behind all of the page, with the background below it on <body>; or draw the text on the canvas, or use <svg> in place of the canvas`;
    case "outside":
      return `${text} never shows: all of it is ${issue.side ? `past the ${issue.side} edge of the picture` : "outside of its clip"} for as long as its clip is on`;
    case "font":
      return `${text} asks for ${issue.fonts.map(quoted).join(", ")}, not in the project nor on this computer: another font shows`;
  }
}

/** Something wrong with the picture, at the moments it is there. */
export interface PictureFinding {
  readonly words: string;
  readonly problem: ProjectProblem;
  readonly moments: readonly number[];
  readonly holds: FoundProblem["holds"];
  readonly at: NonNullable<FoundProblem["at"]>;
}

const clipOf = (state: ProjectState, timeline: string, id: string) =>
  entryOf(entryOf(state.timelines, timeline)?.clips ?? {}, id);

function revisionOf(state: ProjectState, timeline: string, id: string): string | undefined {
  const source = clipOf(state, timeline, id)?.source as { readonly scene?: string } | undefined;
  return source?.scene === undefined ? undefined : sceneSourceOf(state, source.scene)?.revision;
}

/** The plans of the project as it is, which every problem that is about a whole picture asks for. */
const plans = new WeakMap<ProjectState, Map<string, RenderPlan | undefined>>();

/** All that is on the picture of a moment, back to front, as text to compare. */
function pictureOf(state: ProjectState, timeline: string, seconds: number): string {
  const known = plans.get(state) ?? new Map<string, RenderPlan | undefined>();
  plans.set(state, known);
  if (!known.has(timeline)) known.set(timeline, buildRenderPlan(state, timeline));
  const shown = (known.get(timeline)?.layers ?? []).filter((layer) => isShownAt(layer, seconds));
  return JSON.stringify(
    shown.map(({ id }) => [id, clipOf(state, timeline, id), revisionOf(state, timeline, id)]),
  );
}

/** Whether what is on the picture of a moment, and its shape, are what they were. */
function pictureHolds(
  state: ProjectState,
  timeline: string,
  seconds: number,
): FoundProblem["holds"] {
  const formats = JSON.stringify(state.manifest.formats);
  const was = pictureOf(state, timeline, seconds);
  return (now) =>
    now === state ||
    (JSON.stringify(now.manifest.formats) === formats && pictureOf(now, timeline, seconds) === was);
}

/** Whether the scene and the clip of a layer, and the shape of the picture, are what they were. */
function holdsFor(
  state: ProjectState,
  timeline: string,
  layers: readonly string[],
): FoundProblem["holds"] {
  const were = layers.map((id) => ({
    id,
    clip: JSON.stringify(clipOf(state, timeline, id)),
    revision: revisionOf(state, timeline, id),
  }));
  const formats = JSON.stringify(state.manifest.formats);
  return (now) =>
    JSON.stringify(now.manifest.formats) === formats &&
    were.every(
      ({ id, clip, revision }) =>
        JSON.stringify(clipOf(now, timeline, id)) === clip &&
        revisionOf(now, timeline, id) === revision,
    );
}

/** How long the first frame of a timeline is, about: nothing at it is an empty start. */
const FIRST_FRAME = 1 / 50;

/** The picture is empty as the timeline starts, where something other than a color is meant to show. */
function emptyStart(
  state: ProjectState,
  timeline: string,
  plan: RenderPlan,
  seconds: number,
  moment: LookedMoment,
): Omit<PictureFinding, "moments" | "at"> | undefined {
  if (moment.flat !== true || seconds > FIRST_FRAME) return undefined;
  const shown = plan.layers.filter(
    (layer) => layer.source.kind !== "color" && layer.start <= seconds && layer.end > seconds,
  );
  // One that fades in starts from nothing on purpose.
  if (shown.length === 0 || shown.some((layer) => layer.enter || shownAt(layer, seconds) < 0.95))
    return undefined;
  const problem = withId({
    source: "picture",
    severity: "check",
    code: "picture-empty",
    params: {},
    subject: { kind: "timeline", id: timeline },
  });
  return {
    words: "the picture is one flat color or gradient: nothing on it yet",
    problem,
    holds: pictureHolds(state, timeline, seconds),
  };
}

/**
 * What is wrong with the pictures of some moments, each thing once with the moments it is there.
 * `plan` is what the pictures were drawn from.
 */
export function pictureFindings(
  state: ProjectState,
  timeline: string,
  format: string,
  plan: RenderPlan,
  moments: readonly { readonly seconds: number; readonly seen: LookedMoment }[],
  check: NonNullable<LookRequest["check"]>,
): readonly PictureFinding[] {
  const found = new Map<string, Omit<PictureFinding, "at">>();
  const add = (each: Omit<PictureFinding, "moments" | "at">, seconds: number) => {
    const key = pictureKey(each.problem);
    const known = found.get(key);
    found.set(key, { ...(known ?? each), moments: [...(known?.moments ?? []), seconds] });
  };
  for (const { seconds, seen } of moments) {
    const empty = emptyStart(state, timeline, plan, seconds, seen);
    if (empty) add(empty, seconds);
    for (const issue of pictureIssues(placeTexts(plan, seconds, seen.texts), plan.stage, check)) {
      const layer = plan.layers.find(({ id }) => id === issue.text.layer);
      const scene = layer?.source.kind === "scene" ? layer.source.scene : undefined;
      const layers = [issue.text.layer, ...(issue.kind === "overlap" ? [issue.other.layer] : [])];
      add(
        {
          words: issueText(issue),
          problem: pictureProblem(issue, timeline, scene),
          // Letters stand out from whatever is behind them, which any clip can change.
          holds:
            issue.kind === "contrast"
              ? pictureHolds(state, timeline, seconds)
              : holdsFor(state, timeline, layers),
        },
        seconds,
      );
    }
  }
  return [...found.values()].map((each) => ({
    ...each,
    at: { format, moments: each.moments },
  }));
}

/** The moments a look measured, as what was found at them before is over now, or found again. */
export const seenMoments = (
  timeline: string,
  format: string,
  plan: RenderPlan,
  moments: readonly { readonly seconds: number; readonly seen: LookedMoment }[],
  except?: (seconds: number) => readonly string[],
): readonly SeenMoment[] =>
  moments.flatMap(({ seconds, seen }) => {
    if (seen.unsettled) return [];
    const codes = except?.(seconds) ?? [];
    return [
      {
        timeline,
        format,
        seconds,
        clips: plan.layers.filter((layer) => isShownAt(layer, seconds)).map(({ id }) => id),
        ...(codes.length > 0 && { except: codes }),
      },
    ];
  });

/** At most this many things wrong with a picture are told: more are the same mistake again. */
const MOST_FINDINGS = 12;

/** What is wrong with the pictures, as a part of a result. */
export function findingLines(findings: readonly PictureFinding[]): readonly string[] {
  if (findings.length === 0) return ["picture issues: none"];
  const more = findings.length - MOST_FINDINGS;
  return [
    "picture issues:",
    ...findings.slice(0, MOST_FINDINGS).map(({ words, moments }) => {
      const others = moments.length > 1 ? ` (and at ${moments.length - 1} more)` : "";
      return `- t=${momentText(moments[0] as number)}${others} ${words}`;
    }),
    ...(more > 0 ? [`- and ${more} more`] : []),
  ];
}

/** Where the timeline has nothing to see, for the list of problems, for as long as it is that way. */
export function foundStretches(state: ProjectState, timeline: string): readonly FoundProblem[] {
  const content = entryOf(state.timelines, timeline);
  return stretchProblems(state, timeline).map((problem) => ({
    problem,
    holds: (now) => entryOf(now.timelines, timeline) === content,
  }));
}

/** Until where a timeline has something on it, where that is not its end, with what changes it. */
export function tailLines(state: ProjectState, timeline: string): readonly string[] {
  const tail = stretchProblems(state, timeline).find(({ code }) => code === "tail-empty");
  if (!tail) return [];
  const { end, length, empty } = tail.params;
  const words = `content ends at ${end}, the timeline ${timeline} is ${length} long: ${empty} s of background only at its end`;
  const { fix } = tail;
  return [
    words,
    ...(fix ? [`  fix: ${JSON.stringify({ op: fix.type, ...(fix.params as object) })}`] : []),
  ];
}

/** How an element is at each of the moments, in world units. */
interface Track {
  readonly name: string;
  readonly layer: string;
  readonly within: string | undefined;
  readonly x: number[];
  readonly y: number[];
  readonly width: number[];
  readonly height: number[];
  readonly opacity: number[];
}

const span = (values: readonly number[]) => Math.max(...values) - Math.min(...values);
/** Less than this many world units is no movement anybody sees. */
const MOVED = 1;
const FADED = 0.02;
/** So many things that move are told, those that move the most. */
const MOST_MOVING = 8;

const moves = (track: Track) =>
  span(track.x) > MOVED ||
  span(track.y) > MOVED ||
  span(track.width) > MOVED ||
  span(track.height) > MOVED ||
  span(track.opacity) > FADED;

/** Whether a thing does nothing of its own: it goes along with what it is in. */
function goesAlong(track: Track, outer: Track | undefined): boolean {
  if (!outer || !moves(outer) || outer.x.length !== track.x.length) return false;
  const apart = (one: readonly number[], other: readonly number[]) =>
    one.map((value, index) => value - (other[index] as number));
  return (
    span(apart(track.x, outer.x)) <= MOVED &&
    span(apart(track.y, outer.y)) <= MOVED &&
    span(track.width) <= MOVED &&
    span(track.height) <= MOVED &&
    span(apart(track.opacity, outer.opacity)) <= FADED * 2
  );
}

function tracksOf(
  plan: RenderPlan,
  moments: readonly { readonly seconds: number; readonly seen: LookedMoment }[],
): Track[] {
  const tracks = new Map<string, Track>();
  for (const { seconds, seen } of moments) {
    for (const { layer: id, boxes = [] } of seen.texts) {
      const layer = plan.layers.find((each) => each.id === id);
      if (!layer) continue;
      const view = sceneViewOf(layer, plan.stage);
      const box = boxOf(layer, seconds, undefined, plan.stage);
      const matrix = layerMatrix(layer, seconds, box);
      const sx = box.width / view.width;
      const sy = box.height / view.height;
      const across = Math.hypot(matrix[0], matrix[1]) * sx;
      const down = Math.hypot(matrix[2], matrix[3]) * sy;
      for (const each of boxes) {
        const key = `${id}\n${each.name}`;
        const outer = each.within === undefined ? undefined : boxes[each.within]?.name;
        const track = tracks.get(key) ?? {
          name: each.name,
          layer: id,
          within: outer === undefined ? undefined : `${id}\n${outer}`,
          x: [],
          y: [],
          width: [],
          height: [],
          opacity: [],
        };
        tracks.set(key, track);
        const center = transformPoint(matrix, {
          x: (each.x + each.width / 2) * sx,
          y: (each.y + each.height / 2) * sy,
        });
        track.x.push(center.x);
        track.y.push(center.y);
        track.width.push(each.width * across);
        track.height.push(each.height * down);
        track.opacity.push(each.opacity * shownAt(layer, seconds));
      }
    }
  }
  const all = [...tracks.values()].filter(moves);
  return all
    .filter((track) => !goesAlong(track, track.within ? tracks.get(track.within) : undefined))
    .toSorted((a, b) => span(b.x) + span(b.y) - span(a.x) - span(a.y));
}

const series = (values: readonly number[], digits = 0) => {
  const text = values.map((value) => String(Number(value.toFixed(digits))));
  return text.every((each) => each === text[0]) ? (text[0] as string) : text.join(" ");
};

/** How things move over the moments, as a part of a result. */
export function motionLines(
  plan: RenderPlan,
  moments: readonly { readonly seconds: number; readonly seen: LookedMoment }[],
): readonly string[] {
  const changed = moments.slice(1).map(({ seen }) => seen.changed ?? 0);
  if (changed.every((share) => share === 0))
    return ["nothing moves: every frame here is the same picture"];
  const tracks = tracksOf(plan, moments);
  const lines = tracks.slice(0, MOST_MOVING).map((track) => {
    const parts = [`x ${series(track.x)}`, `y ${series(track.y)}`];
    if (span(track.width) > MOVED || span(track.height) > MOVED)
      parts.push(`width ${series(track.width)}`, `height ${series(track.height)}`);
    if (span(track.opacity) > FADED) parts.push(`opacity ${series(track.opacity, 2)}`);
    return `- ${track.name} in ${track.layer}: ${parts.join("; ")}`;
  });
  const more = tracks.length - MOST_MOVING;
  return [
    `changed since the frame before, % of the picture: ${series(
      changed.map((share) => share * 100),
      1,
    )}`,
    ...(lines.length > 0
      ? ["what moves, its center at each frame in world units:", ...lines]
      : ["no element of a page moves: a canvas, a video or the clip itself does"]),
    ...(more > 0 ? [`- and ${more} more`] : []),
  ];
}
