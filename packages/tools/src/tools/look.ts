import {
  entryOf,
  formatOf,
  timelineLength,
  type ProjectState,
  type Rect,
  type RenderPlan,
  type ProjectProblem,
} from "@animaquill/core";
import { Time, compare, formatTime, parseTime, rational, toSeconds } from "@animaquill/schema";
import { z } from "zod";
import { answer, failed, named, quoted } from "../context.ts";
import {
  checkOf,
  codeLines,
  findingLines,
  momentText,
  motionLines,
  pictureFindings,
  seenMoments,
} from "../look-report.ts";
import { unrunFiles } from "../check-code.ts";
import { stoppedText } from "../problems-en.ts";
import {
  SIDES,
  frameFacts,
  overlapOf,
  pictureRect,
  planOf,
  type ClipFact,
  type FrameFacts,
  type Side,
} from "../look-facts.ts";
import { mostLike } from "../similar.ts";
import { seconds } from "../times.ts";
import { PARAM } from "../texts/index.ts";
import type { ToolDefinition } from "../tool.ts";
import type {
  LookAnswer,
  LookFailure,
  LookImageRole,
  LookMark,
  LookRequest,
  LookShot,
  LookSize,
  LookedShot,
  ToolImage,
  ToolResult,
} from "../types.ts";

/** How large each size is on the longer side of a picture, in pixels. */
export const LOOK_SIDES: Readonly<Record<LookSize, number>> = {
  small: 512,
  medium: 1024,
  large: 1568,
};

/** What a picture costs a model, about: Anthropic counts width × height / 750 tokens. */
export const tokensOf = (width: number, height: number): number =>
  Math.ceil((width * height) / 750);

export const MOST_TIMES = 8;
/** A comparison gives three pictures for each moment. */
export const MOST_COMPARED = 4;
export const MOST_CELLS = 24;
export const DEFAULT_CELLS = 12;
/** An overview has cells wide enough to tell what is on them, so few next to each other. */
const CELL_WIDTH = 384;
const CELL_COLUMNS = 3;
const CELL_ROWS = 4;
/** About what the bar with the time under a cell and the room between two take, in pixels. */
const CELL_BAR = 26;
/** Movement is looked at for this many seconds at most, on this many frames of one picture. */
export const MOST_MOTION = 2;
const MOTION_FRAMES = 12;
const MOTION_COLUMNS = 4;
const MOST_MARKS = 20;
/** At most this many findings of one frame go to people with the result. */
const MOST_FINDINGS = 6;

const Region = z.strictObject({
  x: z.number(),
  y: z.number(),
  width: z.number().positive(),
  height: z.number().positive(),
});

const LookParams = z.strictObject({
  times: z.array(Time).min(1).max(MOST_TIMES).optional().describe(PARAM),
  range: z.strictObject({ from: Time, to: Time }).optional().describe(PARAM),
  count: z.number().int().min(2).max(MOST_CELLS).optional().describe(PARAM),
  motion: z.strictObject({ from: Time, to: Time }).optional().describe(PARAM),
  timeline: z.string().optional().describe(PARAM),
  version: z.string().optional().describe(PARAM),
  size: z.enum(["small", "medium", "large"]).optional().describe(PARAM),
  region: Region.optional().describe(PARAM),
  annotate: z
    .union([z.boolean(), z.array(z.string()).min(1).max(MOST_MARKS)])
    .optional()
    .describe(PARAM),
  compare: z.string().optional().describe(PARAM),
  safe: z.enum(["title", "douyin", "none"]).optional().describe(PARAM),
});

type Params = z.output<typeof LookParams>;

/** What kind of look a call is, for people. */
export type LookKind = "frames" | "overview" | "motion" | "zoom" | "compare";

/** Something on a frame worth a line under its picture, for people: drawn from what AI read. */
export type LookFinding =
  | {
      readonly kind: "past";
      readonly id: string;
      readonly name?: string;
      readonly side: Side;
      /** In pixels of the format. */
      readonly by: number;
    }
  | { readonly kind: "text-past"; readonly text: string; readonly side: Side; readonly by: number }
  | { readonly kind: "outside"; readonly id: string; readonly name?: string }
  | {
      readonly kind: "overlap";
      readonly id: string;
      readonly name?: string;
      readonly other: string;
      readonly otherName?: string;
    };

/** One moment of a look, for people. */
export interface LookShotData {
  readonly t: string;
  readonly seconds: number;
  readonly findings: readonly LookFinding[];
  /** Of a comparison. */
  readonly changed?: { readonly ratio: number; readonly box?: Rect };
}

/** What a call of `aq_render_frames` keeps for people with its result (`data.look`). */
export interface LookData {
  readonly kind: LookKind;
  readonly timeline: string;
  readonly timelineName?: string;
  /** The picture in world units, and how many pixels of the format a unit is. */
  readonly stage: { readonly width: number; readonly height: number };
  readonly unit: number;
  readonly region?: Rect;
  readonly range?: { readonly from: string; readonly to: string };
  readonly annotated: boolean;
  /** The model got the pictures. */
  readonly sees: boolean;
  /** About how many tokens the pictures that went to the model took. */
  readonly tokens: number;
  /** What it was compared with: the start of the task, or a revision. */
  readonly against?: string;
  readonly shots: readonly LookShotData[];
  /** What the code of the scenes did wrong as they ran for this, and what is wrong with the picture. */
  readonly found?: readonly LookProblem[];
  /** The changed code of the conversation that did not run in this editor since, by file. */
  readonly unrun?: readonly string[];
  /** Where the frame could not be rendered. */
  readonly failure?: LookFailure & {
    readonly t: string;
    readonly before?: true;
    readonly clipName?: string;
    readonly assetName?: string;
  };
}

const round = (value: number) => String(Math.round(value));
const rectText = (rect: Rect) =>
  `${round(rect.x)},${round(rect.y)} ${round(rect.width)}×${round(rect.height)}`;
const percent = (share: number) => `${Math.round(share * 1000) / 10}%`;
const ratioText = (ratio: number) => String(Math.round(ratio * 1000) / 1000);
const pastText = (past: Partial<Record<Side, number>>) =>
  SIDES.filter((side) => past[side] !== undefined)
    .map((side) => `${side} ${round(past[side] as number)}`)
    .join(", ");

const timelineOf = (state: ProjectState, id: string | undefined) => {
  const wanted = id ?? state.manifest.timelines[0];
  const timeline = wanted === undefined ? undefined : entryOf(state.timelines, wanted);
  return wanted !== undefined && timeline ? ([wanted, timeline] as const) : undefined;
};

/** The frame a moment is in, at a frame rate: the export renders frames, not moments between. */
function onFrame(time: string, fps: string): string {
  const t = parseTime(time);
  const rate = parseTime(fps);
  // Results give moments with three places, which can be a little before the frame they are of.
  const frame = (t.n * rate.n * 20n + t.d * rate.d) / (t.d * rate.d * 20n);
  return formatTime(rational(frame * rate.d, rate.n));
}

/** The moment of a frame as results and pictures say it. */
const shortTime = (time: string): string => momentText(toSeconds(parseTime(time)));

/** How an overview is laid out: wide cells, at most as many in a picture as it has room for. */
function sheetOf(
  size: LookSize | undefined,
  stage: { readonly width: number; readonly height: number },
  count: number,
  motion: boolean,
): NonNullable<LookRequest["sheet"]> {
  const most = LOOK_SIDES.large;
  const shape = stage.height / stage.width;
  if (motion) {
    // Movement has to be one picture, so the cells get as small as that takes.
    const columns = Math.min(MOTION_COLUMNS, count);
    const rows = Math.ceil(count / columns);
    const wide = (most - 4 * (columns - 1)) / columns;
    const high = (most / rows - CELL_BAR) / shape;
    return { cell: Math.floor(Math.min(wide, high, CELL_WIDTH)), columns, perPicture: count };
  }
  const columns = Math.min(CELL_COLUMNS, count);
  const fits = (cell: number) => Math.floor(most / (cell * shape + CELL_BAR));
  const large = Math.floor((most - 4 * (columns - 1)) / columns);
  const cell =
    size === "large" && fits(large) >= Math.min(CELL_ROWS, Math.ceil(count / columns))
      ? large
      : CELL_WIDTH;
  const rows = Math.max(1, Math.min(CELL_ROWS, fits(cell)));
  return { cell, columns, perPicture: columns * rows };
}

/** A clip as results name it, with its name where it has one. */
const clipText = (clip: Pick<ClipFact, "id" | "name">) => named(clip.id, clip.name);

/** The lines of what is on a frame, back to front. */
export function factLines(facts: FrameFacts): string[] {
  const lines = [`clips, back to front (${facts.clips.length}):`];
  for (const clip of facts.clips) {
    const parts = [
      `- ${clipText(clip)} ${clip.source} box ${rectText(clip.box)}`,
      `${percent(clip.share)} of the picture`,
      `opacity ${Math.round(clip.opacity * 100) / 100}`,
    ];
    if (clip.outside) parts.push("outside the picture");
    else if (Object.keys(clip.past).length > 0) parts.push(`past the edge: ${pastText(clip.past)}`);
    if (clip.cropped) parts.push("media cut to its box (fit cover)");
    if (clip.stretched) {
      const { fit, wider } = clip.stretched;
      const shape =
        wider >= 1
          ? `${ratioText(wider)}× wider than its own proportions`
          : `${ratioText(1 / wider)}× taller than its own proportions`;
      parts.push(`media stretched out of shape: ${shape} (fit ${fit})`);
    }
    if (clip.overlaps.length > 0) {
      const others = clip.overlaps.map((id) => {
        const other = facts.clips.find((each) => each.id === id);
        return other ? clipText(other) : id;
      });
      parts.push(`overlaps ${others.join(", ")}`);
    }
    lines.push(parts.join("; "));
    for (const text of clip.texts) {
      const past =
        Object.keys(text.past).length > 0 ? `; past the edge: ${pastText(text.past)}` : "";
      lines.push(`  text ${quoted(text.text)} box ${rectText(text.box)}${past}`);
    }
  }
  if (facts.clips.length === 0) lines.push("- nothing: the background only");
  if (facts.unseen > 0)
    lines.push(`${facts.unseen} more clip(s) at this moment show nothing (opacity 0 or no size)`);
  if (facts.moreTexts > 0) lines.push(`${facts.moreTexts} more text element(s) not listed`);
  return lines;
}

/** One line of an overview: which clips show, and what goes past the edges. */
function cellLine(t: string, facts: FrameFacts): string {
  const clips = facts.clips.map((clip) => {
    const past = Object.keys(clip.past).length > 0 ? ` (past ${pastText(clip.past)})` : "";
    return `${clipText(clip)}${clip.outside ? " (outside)" : past}`;
  });
  return `t=${t}: ${clips.join(", ") || "background only"}`;
}

/** What people see under the pictures of a frame. */
function findingsOf(facts: FrameFacts, unit: number): LookFinding[] {
  const found: LookFinding[] = [];
  const name = (clip: ClipFact) => (clip.name ? { name: clip.name } : {});
  for (const clip of facts.clips) {
    if (clip.outside) found.push({ kind: "outside", id: clip.id, ...name(clip) });
    else {
      for (const side of SIDES) {
        const by = clip.past[side];
        if (by !== undefined && clip.share < 0.99)
          found.push({ kind: "past", id: clip.id, ...name(clip), side, by: Math.round(by * unit) });
      }
    }
    for (const text of clip.texts) {
      for (const side of SIDES) {
        const by = text.past[side];
        if (by !== undefined)
          found.push({
            kind: "text-past",
            text: text.text.slice(0, 40),
            side,
            by: Math.round(by * unit),
          });
      }
    }
    for (const other of clip.overlaps) {
      const them = facts.clips.find((each) => each.id === other);
      // Each pair once.
      if (!them || them.depth < clip.depth) continue;
      found.push({
        kind: "overlap",
        id: clip.id,
        ...name(clip),
        other,
        ...(them.name ? { otherName: them.name } : {}),
      });
    }
  }
  return found.slice(0, MOST_FINDINGS);
}

/** The clips to draw boxes of, from what shows: all of them, or those asked for. */
function marksOf(facts: FrameFacts, annotate: Params["annotate"]): LookMark[] {
  if (annotate === undefined || annotate === false) return [];
  const wanted = annotate === true ? undefined : new Set(annotate);
  return facts.clips
    .filter((clip) => !clip.outside && (wanted === undefined || wanted.has(clip.id)))
    .slice(0, MOST_MARKS)
    .map((clip) => ({
      box: clip.box,
      label: clip.name ? `${clip.id} ${clip.name}` : clip.id,
      problem: Object.keys(clip.past).length > 0 && clip.share < 0.99,
    }));
}

/** Why a frame could not be rendered, in the words of the result, with the names that go with it. */
function failureWords(
  state: ProjectState,
  timeline: string,
  failure: LookFailure,
): { readonly text: string; readonly clipName?: string; readonly assetName?: string } {
  const layer = "layer" in failure ? failure.layer : undefined;
  const clip =
    layer === undefined
      ? undefined
      : entryOf(entryOf(state.timelines, timeline)?.clips ?? {}, layer);
  const clipName = clip?.name;
  const clipWords = layer === undefined ? "" : `clip ${named(layer, clipName)}`;
  const media = (clip?.source as { readonly media?: { readonly asset?: string } } | undefined)
    ?.media;
  const asset = media?.asset === undefined ? undefined : entryOf(state.assets, media.asset);
  const assetName = asset?.name;
  const assetWords =
    media?.asset === undefined ? "its file" : `asset ${named(media.asset, assetName)}`;
  const names = { ...(clipName && { clipName }), ...(assetName && { assetName }) };
  switch (failure.reason) {
    case "missing-file":
      return {
        text: `${clipWords} shows ${assetWords}, whose file is not on this computer`,
        ...names,
      };
    case "cannot-decode":
      return {
        text: `${clipWords} shows ${assetWords}, whose file this browser cannot decode`,
        ...names,
      };
    case "scene": {
      const why =
        failure.state === "off"
          ? failure.skipped
            ? "the editor does not run its scene, because the page hung with this code when the project was open last. Rendering again gives the same: fix the code of the scene (such as a loop that never ends, or far too much work or memory in a frame), and it runs again by itself. If nothing in the code can hang, leave it as it is and ask the user to run the scene with the button on the preview"
            : "the user opened the project without running scenes, and only the user turns them on again, with the button on the preview"
          : failure.state === "unsupported"
            ? "this browser cannot capture scenes"
            : failure.state === "too-new"
              ? "its scene was written for a newer editor"
              : failure.state === "stopped"
                ? `its scene stopped: ${failure.message ?? stoppedText(failure.why)}`
                : `its scene is not running (${failure.state})`;
      return { text: `${clipWords} cannot be drawn: ${why}`, ...names };
    }
    case "transition":
      return { text: `${clipWords} has a transition this editor cannot draw yet`, ...names };
    case "font":
      return {
        text: `${clipWords} is in the font ${quoted(failure.font)}, whose file the editor could not get: the font is not in the project, and the editor is offline and did not use it on this computer before`,
        ...names,
      };
    case "scene-frame":
      return {
        text: `the scene of ${clipWords} did not give its frame ${failure.wanted}`,
        ...names,
      };
    case "library":
      return {
        text: `the scene of ${clipWords} uses ${failure.libraries.join(", ")}, which the editor could not load: it is offline, and these were not used on this computer before`,
        ...names,
      };
    case "encoder":
    case "failed":
      return { text: `drawing failed in this browser: ${failure.message}` };
    case "graphics":
      return {
        text: "an effect or a transition of this frame needs graphics acceleration (WebGL 2), which is off in this browser; the user can turn it on in the settings of the browser",
      };
    case "compositor":
      return { text: "the renderer of the editor stopped answering" };
    case "stopped":
      return { text: "the task was stopped" };
  }
}

/** A picture of the call, with the line that says what it is. */
function imageOf(
  picture: NonNullable<LookedShot["picture"]>,
  role: LookImageRole,
  shot: number,
  note: string,
  forPeople = false,
): ToolImage {
  return { ...picture, note, role, shot, ...(forPeople && { forPeople: true as const }) };
}

/** Where the changed pixels are, from pixels of the picture to the world. */
function worldOfPixels(
  box: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
  width: number,
  height: number,
  shown: Rect,
): Rect {
  const sx = shown.width / width;
  const sy = shown.height / height;
  return {
    x: shown.x + box.x * sx,
    y: shown.y + box.y * sy,
    width: box.width * sx,
    height: box.height * sy,
  };
}

/** The parts of a problem that say it: whoever shows the result has words of its own for it. */
export type LookProblem = Pick<
  ProjectProblem,
  "code" | "severity" | "params" | "file" | "line" | "detail"
>;

/** So many of them stay with a result. */
const MOST_FOUND = 20;

const foundOf = (problems: readonly ProjectProblem[]): readonly LookProblem[] =>
  problems.slice(0, MOST_FOUND).map(({ code, severity, params, file, line, detail }) => ({
    code,
    severity,
    params,
    ...(file !== undefined && { file }),
    ...(line !== undefined && { line }),
    ...(detail !== undefined && { detail: detail.slice(0, 300) }),
  }));

const LOOK_TITLE = "Render frames";

export const renderFrames: ToolDefinition<Params> = {
  name: "aq_render_frames",
  title: LOOK_TITLE,
  params: LookParams,
  check: (args) => {
    const lines: string[] = [];
    const { times, range, motion } = args;
    if ([times, range, motion].filter((each) => each !== undefined).length !== 1)
      lines.push("give one of times (moments), range (an overview) and motion (how things move)");
    if (args.count !== undefined && args.range === undefined)
      lines.push("count goes only with range");
    if ((range ?? motion) && (args.compare !== undefined || args.region !== undefined))
      lines.push("range and motion take neither compare nor region; give times for those");
    if (args.compare !== undefined && (args.times?.length ?? 0) > MOST_COMPARED)
      lines.push(`compare takes at most ${MOST_COMPARED} times, as each gives three pictures`);
    for (const [name, stretch] of [
      ["range", range],
      ["motion", motion],
    ] as const) {
      if (stretch && compare(parseTime(stretch.from), parseTime(stretch.to)) >= 0)
        lines.push(`${name}.from has to be before ${name}.to`);
    }
    if (motion && toSeconds(parseTime(motion.to)) - toSeconds(parseTime(motion.from)) > MOST_MOTION)
      lines.push(
        `motion takes at most ${MOST_MOTION} seconds, so that the frames show how it goes`,
      );
    return lines.length === 0
      ? undefined
      : failed(
          [
            "error invalid-params",
            ...lines.map((line) => `  ${line}`),
            "nothing was rendered",
          ].join("\n"),
        );
  },
  run: async (call, args) => {
    const { host, store, caller } = call;
    if (!host.look) {
      return failed(
        "error not-available: this place cannot render frames; the AnimaQuill editor in the browser can.",
      );
    }
    const state = store.getState();
    const found = timelineOf(state, args.timeline);
    if (!found) {
      const similar = mostLike(args.timeline ?? "", Object.keys(state.timelines));
      const hint = similar.length > 0 ? `\nsimilar: ${similar.join(" | ")}` : "";
      return failed(`error not-found: no timeline ${JSON.stringify(args.timeline ?? "")}${hint}`);
    }
    const [timeline, timelineState] = found;
    const format = formatOf(
      state,
      args.version === undefined ? undefined : { format: args.version },
    );
    if (!format) {
      const ids = state.manifest.formats.map(({ id }) => id).join(", ");
      return failed(
        `error not-found: no picture format ${JSON.stringify(args.version)}; the project has ${ids}.`,
      );
    }
    const plan = planOf(state, timeline, format.id) as RenderPlan;
    const length = timelineLength(timelineState);
    const end = seconds(length);
    const picture = pictureRect(plan.stage);
    const unit = format.width / plan.stage.width;

    if (compare(length, parseTime("0")) === 0)
      return failed(
        `error out-of-range: timeline ${timeline} is empty; there is nothing to see. It ends where its last clip ends.`,
      );

    // The moments, each on the frame the export renders there.
    const asked = args.times ?? [];
    let times: string[];
    const stretch = args.range ?? args.motion;
    if (stretch) {
      const from = parseTime(stretch.from);
      const to = parseTime(stretch.to);
      const frames = Math.round(
        (toSeconds(to) - toSeconds(from)) * toSeconds(parseTime(format.fps)),
      );
      const count = args.motion
        ? Math.min(MOTION_FRAMES, Math.max(2, frames))
        : (args.count ?? DEFAULT_CELLS);
      const step = toSeconds(to) - toSeconds(from);
      times = Array.from({ length: count }, (_, index) =>
        onFrame(
          String(Math.round((toSeconds(from) + (step * index) / count) * 1e6) / 1e6),
          format.fps,
        ),
      );
      if (compare(to, length) > 0)
        return failed(
          `error out-of-range: ${args.range ? "range" : "motion"}.to ${stretch.to} is past the end of timeline ${timeline}, which is ${end} long.`,
        );
    } else {
      const late = asked.filter((time) => compare(parseTime(time), length) >= 0);
      if (late.length > 0)
        return failed(
          `error out-of-range: t=${late.join(", ")} is not before the end of timeline ${timeline}, which is ${end} long; times go from 0 to just before ${end}.`,
        );
      times = asked.map((time) => onFrame(time, format.fps));
    }
    if (args.region && !overlapOf(args.region, picture)) {
      return failed(
        `error invalid-params: region ${rectText(args.region)} is not on the picture, which is ${rectText(picture)} in world units.`,
      );
    }

    // What to compare with: the project as the task started, or at a revision a result told of.
    let before: ProjectState | undefined;
    let against: string | undefined;
    if (args.compare !== undefined) {
      const wanted = args.compare.trim().replace(/^rev\s+/, "");
      if (wanted === "task_start") {
        before = host.taskStart?.();
        if (!before)
          return failed(
            "error not-available: this place keeps no state of the project from the start of the task; compare with a revision that an earlier result of this conversation started with.",
          );
        against = "task_start";
      } else {
        before = caller.stateAt(wanted);
        if (!before)
          return failed(
            `error not-found: revision ${JSON.stringify(wanted)} is not one that a result of this conversation started with, since the editor opened; compare takes "task_start" or such a revision.`,
          );
        against = wanted;
      }
      if (!entryOf(before.timelines, timeline))
        return failed(`error not-found: timeline ${timeline} did not exist then (${against}).`);
    }

    const sheet =
      stretch && sheetOf(args.size, plan.stage, times.length, args.motion !== undefined);
    const check = checkOf(format, plan.stage, args.safe);
    const sizes = await host.textSizes?.(plan);
    const planned = times.map((t) =>
      frameFacts(state, timeline, plan, toSeconds(parseTime(t)), [], sizes),
    );
    const shots: LookShot[] = times.map((t, index) => ({
      seconds: toSeconds(parseTime(t)),
      label: shortTime(t),
      marks: marksOf(planned[index] as FrameFacts, args.annotate),
    }));
    const looked: LookAnswer = await host.look({
      state,
      ...(before && { before }),
      timeline,
      format: format.id,
      kind: sheet ? "sheet" : "frames",
      shots,
      ...(sheet && { sheet }),
      size: args.size,
      ...(args.region && { region: args.region }),
      texts: true,
      check,
      ...(args.motion && { motion: true as const }),
    });
    const unrun = () => unrunFiles(host, state, caller.changedCode);
    const kind: LookKind = sheet
      ? args.motion
        ? "motion"
        : "overview"
      : before
        ? "compare"
        : args.region
          ? "zoom"
          : "frames";
    const base = {
      kind,
      timeline,
      ...(timelineState.name !== undefined && { timelineName: timelineState.name }),
      stage: { width: plan.stage.width, height: plan.stage.height },
      unit,
      ...(args.region && { region: args.region }),
      ...(stretch && { range: { from: stretch.from, to: stretch.to } }),
      annotated: shots.some(({ marks }) => marks.length > 0),
      ...(against !== undefined && { against }),
    };
    if (!looked.ok) {
      const t = times[looked.shot] ?? times[0] ?? "0";
      const words = failureWords(
        looked.before ? (before ?? state) : state,
        timeline,
        looked.failure,
      );
      const data: LookData = {
        ...base,
        sees: false,
        tokens: 0,
        shots: [],
        failure: {
          ...looked.failure,
          t,
          ...(looked.before && { before: true as const }),
          ...(words.clipName && { clipName: words.clipName }),
          ...(words.assetName && { assetName: words.assetName }),
        },
      };
      const when = looked.before ? ` as it was (${against})` : "";
      const said = looked.problems ?? [];
      return failed(
        [
          `error render-failed: t=${shortTime(t)}${when} cannot be rendered: ${words.text}. A picture with something missing would not be what the export renders, so nothing was rendered.`,
          ...(said.length > 0 ? codeLines(state, said, 1) : []),
        ].join("\n"),
        { look: { ...data, found: foundOf(said.map(({ problem }) => problem)), unrun: unrun() } },
      );
    }

    // What was rendered, and what is on each frame with the text of its scenes.
    const measured = times.map((t, index) =>
      sheet
        ? (planned[index] as FrameFacts)
        : frameFacts(
            state,
            timeline,
            plan,
            toSeconds(parseTime(t)),
            looked.moments[index]?.texts ?? [],
            sizes,
          ),
    );
    const moments = times.map((t, index) => ({
      seconds: toSeconds(parseTime(t)),
      seen: looked.moments[index] ?? { texts: [] },
    }));
    const issues = args.region
      ? []
      : pictureFindings(state, timeline, format.id, plan, moments, check);
    host.found?.(issues, args.region ? [] : seenMoments(timeline, format.id, plan, moments));
    const shown: Rect = args.region ?? picture;
    const images: ToolImage[] = [];
    const lines: string[] = [];
    const timelineText = named(timeline, timelineState.name);
    const sizeText = `${looked.width}×${looked.height}`;
    const where = `timeline ${timelineText} in format ${format.id} (${format.width}×${format.height})`;
    let number = 0;
    const add = (
      rendered: LookedShot["picture"],
      role: LookImageRole,
      shot: number,
      what: string,
    ): string | undefined => {
      if (!rendered) return undefined;
      number += 1;
      images.push(imageOf(rendered, role, shot, `[image ${number}: ${what}]`));
      return `image ${number}`;
    };
    const shotData: LookShotData[] = [];
    if (sheet) {
      const { columns, perPicture } = sheet;
      const what = args.motion ? "movement" : "overview";
      const labels = looked.shots.flatMap((one, index) => {
        const part = times.slice(index * perPicture, (index + 1) * perPicture).map(shortTime);
        const label = add(
          one.picture,
          "sheet",
          index,
          `${what} of ${where}, ${part.length} frames from t=${part[0]} to t=${part.at(-1)}, left to right and top to bottom in ${columns} columns, each over its time, ${one.picture?.width ?? looked.width}×${one.picture?.height ?? looked.height}`,
        );
        return label ? [label] : [];
      });
      lines.push(
        `${labels.length > 0 ? `${labels.join(", ")}: ` : ""}${what} of ${where}, ${times.length} frames, ${columns} columns, each over its time`,
      );
      if (args.motion) lines.push(...motionLines(plan, moments));
      for (const [index, t] of times.entries()) {
        const cell = measured[index] as FrameFacts;
        if (!args.motion) lines.push(cellLine(shortTime(t), cell));
        shotData.push({ t, seconds: toSeconds(parseTime(t)), findings: findingsOf(cell, unit) });
      }
    } else {
      lines.push(
        `${times.length === 1 ? "the frame" : `${times.length} frames`} of ${where}, as the export renders them${args.region ? `, only region ${rectText(args.region)}` : ""}`,
      );
      for (const [index, t] of times.entries()) {
        const got = looked.shots[index] ?? {};
        const at = `t=${shortTime(t)}`;
        const marks =
          (shots[index] as LookShot).marks.length > 0
            ? ", with boxes and ids of clips drawn on it"
            : "";
        const region = args.region ? `, region ${rectText(args.region)}` : "";
        const labels: string[] = [];
        if (before) {
          const was = add(
            got.before,
            "before",
            index,
            `${at} before (${against}), ${sizeText}${region}`,
          );
          const now = add(got.picture, "after", index, `${at} now, ${sizeText}${region}${marks}`);
          const diff = add(
            got.diff,
            "diff",
            index,
            `${at}, what differs between before and now, changed pixels in red, ${sizeText}`,
          );
          if (was) labels.push(`${was} before`);
          if (now) labels.push(`${now} now`);
          if (diff) labels.push(`${diff} what differs`);
        } else {
          const label = add(
            got.picture,
            "frame",
            index,
            `${where} at ${at}, ${sizeText}${region}${marks}`,
          );
          if (label) labels.push(label);
        }
        if (got.clean && got.picture) {
          images.push(imageOf(got.clean, "clean", index, `[${at} without boxes]`, true));
        }
        lines.push("", `${at}${labels.length > 0 ? ` (${labels.join(", ")})` : ""}`);
        let changed: LookShotData["changed"];
        if (before && got.changed) {
          const box =
            got.changed.box && worldOfPixels(got.changed.box, looked.width, looked.height, shown);
          changed = { ratio: got.changed.ratio, ...(box && { box }) };
          lines.push(
            got.changed.ratio > 0
              ? `changed since ${against}: ${percent(got.changed.ratio)} of the pixels${box ? `, within box ${rectText(box)}` : ""}`
              : `changed since ${against}: no pixel`,
          );
        }
        const onIt = measured[index] as FrameFacts;
        const inRegion = args.region
          ? { ...onIt, clips: onIt.clips.filter((clip) => overlapOf(clip.box, shown)) }
          : onIt;
        lines.push(...factLines(inRegion));
        shotData.push({
          t,
          seconds: toSeconds(parseTime(t)),
          findings: findingsOf(inRegion, unit),
          ...(changed && { changed }),
        });
      }
      const wanted = Array.isArray(args.annotate) ? args.annotate : [];
      const missing = wanted.filter(
        (id) => !measured.some((facts) => facts.clips.some((clip) => clip.id === id)),
      );
      if (missing.length > 0) lines.push(`annotate: not on these frames: ${missing.join(", ")}`);
    }
    const sent = images.filter((image) => !image.forPeople);
    const tokens = sent.reduce((sum, image) => sum + tokensOf(image.width, image.height), 0);
    const head = [
      looked.sees
        ? `${sent.length === 1 ? "1 picture" : `${sent.length} pictures`} of ${sizeText} ${sent.length === 1 ? "comes" : "come"} before this text, about ${tokens} tokens in all`
        : "pictures not attached: this model cannot see pictures; this is what the frames have",
      `world units: the picture is x ${round(picture.x)}..${round(picture.x + picture.width)}, y ${round(picture.y)}..${round(picture.y + picture.height)}, origin at its center; a box is x,y of its top left corner and width×height`,
    ];
    const data: LookData = {
      ...base,
      sees: looked.sees,
      tokens: looked.sees ? tokens : 0,
      shots: shotData,
      found: foundOf([...looked.problems, ...issues].map(({ problem }) => problem)),
      unrun: unrun(),
    };
    const code = codeLines(state, looked.problems, looked.ran);
    // What the code did wrong comes first: the picture is not what it should be then.
    const parts =
      looked.problems.length > 0
        ? [...code, ...findingLines(issues), ...head, ...lines]
        : [...head, ...code, ...findingLines(issues), ...lines];
    const result: ToolResult = answer(call, parts, { look: data });
    return looked.sees && images.length > 0 ? { ...result, images } : result;
  },
};
