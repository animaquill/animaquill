import { objectKey, type ProblemSeverity, type ProjectProblem } from "@animaquill/core";
import { Time, compare, parseTime } from "@animaquill/schema";
import { z } from "zod";
import { answer, failed } from "../context.ts";
import {
  neverRan,
  runCode,
  unrunFiles,
  type CodeRun,
  type Owner,
  type RunKind,
} from "../check-code.ts";
import { foundStretches } from "../look-report.ts";
import { offsetOf, paged } from "../page.ts";
import { problemLines } from "../problems-en.ts";
import { PARAM } from "../texts/index.ts";
import type { ToolDefinition } from "../tool.ts";
import type { ToolResult, PlaybackCause, PlaybackFacts } from "../types.ts";

/** How many steps a plan has at most. */
export const MOST_PLAN_STEPS = 20;

const PlanStep = z.strictObject({
  text: z.string().min(1).max(300).describe(PARAM),
  from: Time.optional().describe(PARAM),
  to: Time.optional().describe(PARAM),
});

// One object for every kind, not a union of them: some services take no union at the top of a
// schema. Which fields go with which kind is checked in `check`.
const ProposeParams = z.strictObject({
  kind: z.enum(["question", "plan"]).describe(PARAM),
  question: z.string().min(1).max(300).optional().describe(PARAM),
  options: z
    .array(
      z.strictObject({
        label: z.string().min(1).max(80).describe(PARAM),
        detail: z.string().max(200).optional().describe(PARAM),
      }),
    )
    .min(2)
    .max(6)
    .optional()
    .describe(PARAM),
  allow_other: z.boolean().optional().describe(PARAM),
  title: z.string().min(1).max(80).optional().describe(PARAM),
  steps: z.array(PlanStep).min(1).max(MOST_PLAN_STEPS).optional().describe(PARAM),
  length: Time.optional().describe(PARAM),
  style: z.string().max(200).optional().describe(PARAM),
});

type ProposeArgs = z.output<typeof ProposeParams>;

/** The fields of each kind: those it needs, and those it may have. */
const FIELDS = {
  question: { needs: ["question", "options"], may: ["allow_other"] },
  plan: { needs: ["title", "steps"], may: ["length", "style"] },
} as const;

/** A question to the user, as the chat shows it (`data.question`). */
export interface ProposedQuestion {
  readonly kind: "question";
  readonly question: string;
  readonly options: readonly { readonly label: string; readonly detail?: string }[];
  readonly allow_other?: boolean;
}

/** A plan for the user to change or accept before anything changes (`data.plan`). */
export interface ProposedPlan {
  readonly kind: "plan";
  readonly title: string;
  readonly steps: readonly {
    readonly text: string;
    readonly from?: string;
    readonly to?: string;
  }[];
  readonly length?: string;
  readonly style?: string;
}

function checkPropose(args: ProposeArgs): ToolResult | undefined {
  const lines: string[] = [];
  const given = (field: string) => (args as Record<string, unknown>)[field] !== undefined;
  for (const field of FIELDS[args.kind].needs) {
    if (!given(field)) lines.push(`${field}: required with kind "${args.kind}"`);
  }
  for (const [kind, fields] of Object.entries(FIELDS)) {
    if (kind === args.kind) continue;
    for (const field of [...fields.needs, ...fields.may]) {
      if (given(field)) lines.push(`${field}: goes only with kind "${kind}"`);
    }
  }
  if (args.kind === "plan") {
    for (const [index, step] of (args.steps ?? []).entries()) {
      if (step.from !== undefined && step.to !== undefined) {
        if (compare(parseTime(step.from), parseTime(step.to)) > 0)
          lines.push(`steps.${index}: from has to be before to`);
      }
    }
  }
  return lines.length === 0
    ? undefined
    : failed(
        ["error invalid-params", ...lines.map((line) => `  ${line}`), "nothing was shown"].join(
          "\n",
        ),
      );
}

export const propose: ToolDefinition<ProposeArgs> = {
  name: "aq_propose",
  title: "Ask the user",
  params: ProposeParams,
  check: checkPropose,
  run: (call, args) => {
    const { caller } = call;
    if (caller.answer.proposed) {
      return failed(
        "error one-at-a-time: this answer already hands the user a question or a plan; one per answer.",
      );
    }
    caller.hold("asked");
    if (args.kind === "plan") {
      const plan: ProposedPlan = {
        kind: "plan",
        title: args.title ?? "",
        steps: (args.steps ?? []).map((step) => ({
          text: step.text,
          ...(step.from !== undefined && { from: step.from }),
          ...(step.to !== undefined && { to: step.to }),
        })),
        ...(args.length !== undefined && { length: args.length }),
        ...(args.style !== undefined && { style: args.style }),
      };
      const result = answer(
        call,
        [
          "The plan is shown to the user, who can change it. Their answer, or the plan as they accept it, comes as the next user message.",
        ],
        { plan },
      );
      return { ...result, terminate: true };
    }
    const question: ProposedQuestion = {
      kind: "question",
      question: args.question ?? "",
      options: (args.options ?? []).map(({ label, detail }) => ({
        label,
        ...(detail !== undefined && { detail }),
      })),
      ...(args.allow_other !== undefined && { allow_other: args.allow_other }),
    };
    const result = answer(
      call,
      ["The question is shown to the user. Their answer comes as the next user message."],
      { question },
    );
    return { ...result, terminate: true };
  },
};

const CheckParams = z.strictObject({
  checks: z
    .array(z.enum(["format", "problems"]))
    .optional()
    .describe(PARAM),
  severity: z
    .array(z.enum(["error", "warning", "check"]))
    .optional()
    .describe(PARAM),
  subject: z.string().optional().describe(PARAM),
  limit: z.number().int().min(1).max(500).optional().describe(PARAM),
  cursor: z.string().optional().describe(PARAM),
  run: z.enum(["changed", "all", "none"]).optional().describe(PARAM),
});

/** The scene or sound a problem of the runtime came from. */
function ownerOf(problem: ProjectProblem): Owner | undefined {
  const { subject } = problem;
  if (subject?.kind === "scene" || subject?.kind === "sound")
    return { kind: subject.kind, id: subject.id };
  const [top, id] = (problem.file ?? "").split("/");
  if ((top === "scenes" || top === "sounds") && id !== undefined) {
    return { kind: top === "scenes" ? "scene" : "sound", id };
  }
  return undefined;
}

const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;

/** What ran for a check, in a few words for its first line. */
function ranText(run: CodeRun | undefined, kind: RunKind, canRun: boolean): string {
  if (!canRun) return "code does not run here";
  if (kind === "none") return "nothing was run";
  if (!run) return "";
  const { scenes, sounds, moments, missed, upToDate } = run;
  const parts = [
    ...(scenes > 0 ? [`${plural(scenes, "scene")} at ${plural(moments, "moment")}`] : []),
    ...(sounds > 0 ? [plural(sounds, "sound")] : []),
  ];
  if (parts.length > 0) return `ran ${parts.join(" and ")}`;
  if (missed.length > 0) return "ran nothing";
  return upToDate ? "the changed code already ran as it is" : "no changed code to run";
}

/** So many scenes and sounds that did not run get a line of their own. */
const MOST_MISSED = 20;

/** Seconds as people read them: no more digits than a frame needs. */
const secondsText = (seconds: number) => String(Math.round(seconds * 100) / 100);

const rangeText = ({ from, to }: { readonly from: number; readonly to: number }) =>
  `${secondsText(from)}-${secondsText(to)} s`;

/** How many stretches at most, each of a line for each thing to blame. */
const MOST_STRETCHES = 20;

function causeText(
  cause: PlaybackCause,
  frames: PlaybackFacts["stretches"][number]["frames"],
): string {
  const { kind } = cause;
  if (kind === "scene") {
    return `scene ${cause.scene} drew ${cause.drawn} of ${cause.wanted} frames a second in the preview (clip ${cause.clip})`;
  }
  if (kind === "stopped") return `scene ${cause.scene} stopped running (clip ${cause.clip})`;
  if (kind === "missing" || kind === "undecodable") {
    const why = kind === "missing" ? "its file is missing" : "this browser cannot decode its file";
    return `asset ${cause.asset} does not play: ${why} (clip ${cause.clip})`;
  }
  const shown = frames
    ? `the preview showed ${frames.drawn} of ${frames.asked} frames a second`
    : "the preview dropped frames";
  if (kind === "decode") {
    return `${shown}: decoding asset ${cause.asset} is too slow (clip ${cause.clip})`;
  }
  return cause.clip === undefined
    ? `${shown}: drawing the picture is too slow, with no single clip behind it`
    : `${shown}: drawing clip ${cause.clip} is too slow`;
}

/**
 * How the timeline in the editor played, as far as it did: only what did not play well. A scene that
 * stopped is on the list of problems with its error, so `told` leaves it out here.
 */
function playbackLines(facts: PlaybackFacts, told: (scene: string) => boolean): string[] {
  const { timeline, unplayed, unclear } = facts;
  const stretches = facts.stretches
    .map((stretch) => ({
      ...stretch,
      causes: stretch.causes.filter((cause) => cause.kind !== "stopped" || !told(cause.scene)),
    }))
    .filter(({ causes }) => causes.length > 0);
  const lines = stretches
    .slice(0, MOST_STRETCHES)
    .flatMap((stretch) =>
      stretch.causes.map((cause) => `${rangeText(stretch)}: ${causeText(cause, stretch.frames)}`),
    );
  const more = stretches.length - MOST_STRETCHES;
  if (more > 0)
    lines.push(
      `${more} more stretches after ${secondsText(stretches[MOST_STRETCHES - 1]?.to ?? 0)} s`,
    );
  const listOf = (ranges: PlaybackFacts["unplayed"]) => {
    const listed = ranges.slice(0, MOST_STRETCHES).map(rangeText);
    if (ranges.length > listed.length) listed.push(`${ranges.length - listed.length} more`);
    return listed.join(", ");
  };
  if (unplayed.length > 0) lines.push(`not played yet: ${listOf(unplayed)}`);
  // Said as well, or it would pass for time that went well.
  if (unclear.length > 0) {
    lines.push(
      `played but not measured (playing had just started, or the editor was held up): ${listOf(unclear)}`,
    );
  }
  if (stretches.some(({ causes }) => causes.some(({ kind }) => kind === "scene")))
    lines.push('what costs time in a scene: aq_guide topic "howto/scene-performance"');
  const nothing =
    facts.stretches.length > 0
      ? "no dropped frames seen besides the scenes that stopped, listed above"
      : "no dropped frames seen";
  return [
    `playback of timeline ${timeline} in the preview:${lines.length > 0 ? "" : ` ${nothing}`}`,
    ...lines.map((line) => `  ${line}`),
  ];
}

export const checkRun: ToolDefinition<z.output<typeof CheckParams>> = {
  name: "aq_check_run",
  title: "Check the project",
  params: CheckParams,
  run: async (call, args) => {
    const { store, host, caller } = call;
    const offset = offsetOf(call, "aq_check_run", args);
    if (typeof offset !== "number") return offset;
    const state = store.getState();
    const checks = new Set(args.checks ?? ["format", "problems"]);
    // A page further on is of the same check: what ran for the first page did.
    const kind: RunKind = args.cursor === undefined ? (args.run ?? "changed") : "none";
    const wantsProblems = checks.has("problems");
    const ran =
      wantsProblems && kind !== "none"
        ? await runCode(host, state, caller.changedCode, kind)
        : undefined;
    const stretches = wantsProblems
      ? state.manifest.timelines.flatMap((timeline) => foundStretches(state, timeline))
      : [];
    host.found?.(stretches);
    const head: string[] = [];
    let format = "";
    if (checks.has("format")) {
      const { problems } = store.exportFiles();
      format =
        problems.length === 0
          ? "format ok"
          : `${plural(problems.length, "document")} do not fit the format`;
      for (const problem of problems.slice(0, 20)) {
        head.push(
          `E invalid-document ${problem.file}${problem.path ? ` at ${problem.path}` : ""}: does not fit the project format, so it is not saved until it is fixed`,
        );
      }
    }
    let listed: readonly ProjectProblem[] = [];
    let known = 0;
    const missed = ran?.missed ?? [];
    // A command line runs no code and says so once, not of each.
    const runs = host.run !== undefined || host.ranNow !== undefined;
    const unrun = wantsProblems && runs ? neverRan(host, state) : [];
    if (wantsProblems) {
      const reported = host.problems().all();
      // A host with a list of its own has them on it by now.
      const own = host.found ? [] : stretches.map(({ problem }) => problem);
      const severities = args.severity && new Set<ProblemSeverity>(args.severity);
      known = reported.length + own.length;
      listed = [...reported, ...own].filter(
        (problem) =>
          (!severities || severities.has(problem.severity)) &&
          (args.subject === undefined ||
            problem.subject?.id === args.subject ||
            problem.file === args.subject),
      );
      const errors = listed.filter(({ severity }) => severity === "error").length;
      const text = [
        `${plural(errors, "error")}, ${plural(listed.length - errors, "warning")}`,
        ranText(ran, kind, host.run !== undefined),
        ...(format ? [format] : []),
      ].join("; ");
      const all = missed.length + (ran?.scenes ?? 0) + (ran?.sounds ?? 0);
      // Code nobody ran may have anything wrong with it: the numbers after this are not all.
      head.unshift(
        missed.length > 0
          ? `not all checked, ${missed.length} of ${all} did not run; so far ${text}`
          : text,
      );
      for (const { owner, why } of missed.slice(0, MOST_MISSED))
        head.push(`not run: ${owner.kind} ${owner.id}: ${why}`);
      if (missed.length > MOST_MISSED) head.push(`not run: ${missed.length - MOST_MISSED} more`);
      const others = unrun.filter(
        ({ kind: what, id }) => !missed.some(({ owner }) => owner.kind === what && owner.id === id),
      );
      if (others.length > 0) {
        const names = others.slice(0, 8).map((owner) => `${owner.kind} ${owner.id}`);
        const more = others.length > 8 ? ` and ${others.length - 8} more` : "";
        head.push(
          `never ran in this editor as they are: ${names.join(", ")}${more}${host.run ? ' (run "all" runs them)' : ""}`,
        );
      }
    } else {
      head.unshift(format);
    }
    // What code threw before its last change is from before it, where the editor ran it.
    const isNow =
      host.ranNow &&
      ((owner: Owner) =>
        host.ranNow?.(owner, state) === true || host.checkedNow?.(owner, state) === true);
    const before = (problem: ProjectProblem) => {
      const owner = problem.source === "runtime" ? ownerOf(problem) : undefined;
      return isNow && owner && !isNow(owner) ? "from the code before its last change" : undefined;
    };
    // About the timeline as a whole, so not where only some of the problems are asked for.
    const isAll = args.subject === undefined && args.severity === undefined && offset === 0;
    const playback = wantsProblems && isAll ? host.playback?.() : undefined;
    const isTold = (scene: string) =>
      listed.some((problem) => {
        const owner = problem.source === "runtime" ? ownerOf(problem) : undefined;
        return owner?.kind === "scene" && owner.id === scene;
      });
    const items = listed.flatMap((problem) =>
      problemLines(state, problem, before(problem)).join("\n"),
    );
    const subjects = listed.flatMap(({ subject }) => (subject ? [objectKey(subject)] : []));
    return paged(call, "aq_check_run", args, {
      head,
      items,
      offset,
      limit: args.limit ?? call.limits.problems,
      title: (first, last, total) => `problems ${first}-${last} of ${total}:`,
      ...(playback && { tail: playbackLines(playback, isTold) }),
      data: {
        problems: listed.map(({ id, code, severity }) => ({ id, code, severity })),
        subjects,
        // For the summary of a turn, which says that all is well only of what ran.
        ...(wantsProblems && {
          // All there are, whichever of them were asked for.
          total: known,
          unrun: unrunFiles(host, state, caller.changedCode),
          ran: { scenes: ran?.scenes ?? 0, sounds: ran?.sounds ?? 0, moments: ran?.moments ?? 0 },
          notRun: missed.length,
          neverRan: unrun.filter(
            ({ kind: what, id }) =>
              !missed.some(({ owner }) => owner.kind === what && owner.id === id),
          ).length,
        }),
      },
    });
  },
};
