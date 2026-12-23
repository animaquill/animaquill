import {
  OUTPUT_FITS,
  OUTPUT_PRESETS,
  encodableSize,
  entryOf,
  formatOf,
  isSameShape,
  presetSize,
  timelineLength,
  type OutputIssue,
  type ProjectState,
} from "@animaquill/core";
import { Time, compare, parseTime, toSeconds } from "@animaquill/schema";
import { z } from "zod";
import { answer, failed, named, quoted, type Call } from "../context.ts";
import { DECLINED, PLAN_FIRST, STOPPED, STOPPED_WAITING, declinedWith } from "../gate-words.ts";
import { mostLike } from "../similar.ts";
import { PARAM } from "../texts/index.ts";
import { seconds as timeText } from "../times.ts";
import type { ToolDefinition } from "../tool.ts";
import type { ExportHost, ExportOrder, ExportReport, ToolResult } from "../types.ts";

/**
 * How long a call waits for an export before it answers with how far it is, in seconds: clients of
 * AI tools give up on a call after a minute, and an export of ten minutes takes several.
 */
export const EXPORT_WAIT_SECONDS = 25;
const MOST_WAIT_SECONDS = 45;
/** So many things to look at go to the model. */
const MOST_ISSUES = 30;

export const EXPORT_ACTIONS = ["start", "status", "cancel", "check"] as const;

const Side = z.int().min(16).max(8192);

const ExportParams = z.strictObject({
  action: z.enum(EXPORT_ACTIONS).optional().describe(PARAM),
  preset: z.enum(OUTPUT_PRESETS).optional().describe(PARAM),
  width: Side.optional().describe(PARAM),
  height: Side.optional().describe(PARAM),
  fit: z
    .enum(OUTPUT_FITS as [string, ...string[]])
    .optional()
    .describe(PARAM),
  fps: z.number().min(1).max(120).optional().describe(PARAM),
  quality: z.enum(["small", "standard", "high"]).optional().describe(PARAM),
  loudness: z.boolean().optional().describe(PARAM),
  range: z.strictObject({ from: Time, to: Time }).optional().describe(PARAM),
  name: z.string().min(1).max(120).optional().describe(PARAM),
  timeline: z.string().optional().describe(PARAM),
  version: z.string().optional().describe(PARAM),
  export: z.string().optional().describe(PARAM),
  wait: z.number().min(0).max(MOST_WAIT_SECONDS).optional().describe(PARAM),
});

type Params = z.output<typeof ExportParams>;

/** What a call of `aq_export` keeps for people with its result (`data.export`). */
export interface ExportData {
  readonly action: (typeof EXPORT_ACTIONS)[number];
  readonly report?: ExportReport;
}

/** Rates of film and television are not whole: 29.97 is 30000/1001. */
export function rateText(fps: number): string {
  const whole = Math.round(fps);
  if (Math.abs(fps - whole) < 0.001) return String(whole);
  if (Math.abs(fps - (whole * 1000) / 1001) < 0.005) return `${whole * 1000}/1001`;
  return `${Math.round(fps * 1000)}/1000`;
}

const seconds = (value: number) => String(Math.round(value * 100) / 100);
const decimal = (value: number) => (Math.round(value * 10) / 10).toFixed(1);

function sizeText(bytes: number): string {
  if (bytes < 1e6) return `${Math.max(Math.round(bytes / 1e3), 1)} KB`;
  return bytes < 1e9 ? `${decimal(bytes / 1e6)} MB` : `${(bytes / 1e9).toFixed(2)} GB`;
}

const CODECS = { avc: "H.264", hevc: "H.265", vp9: "VP9", av1: "AV1", aac: "AAC", opus: "Opus" };
const codecName = (codec: string) => CODECS[codec as keyof typeof CODECS] ?? codec;

/** One thing to look at, as a line. */
function issueLine(
  state: ProjectState,
  timeline: string,
  { kind, from, to, text, layer, loudness }: OutputIssue,
): string {
  const clip = layer === undefined ? undefined : entryOf(state.timelines, timeline)?.clips[layer];
  const where = layer === undefined ? "" : ` (clip ${named(layer, clip?.name)})`;
  const words = {
    black: "the picture is all black",
    frozen: "the picture does not change",
    silent: "no sound",
    clipping: "the sound is cut off at full scale",
    loudness: `the integrated loudness is ${loudness === undefined ? "far off" : `${decimal(loudness)} LUFS`}, far from the -14 LUFS of online video`,
    "text-cut": `text ${quoted(text ?? "")} runs off the picture and stays there`,
    // Whole, not cut short like a name: this is what the next change goes by.
    "scene-error": `the code of the scene failed: ${JSON.stringify(text ?? "")}; from here on its picture may stand still or be wrong`,
    "scene-missing": `the scene cannot load ${JSON.stringify(text ?? "")}, so its picture is without it`,
    broken: `no picture or sound: ${JSON.stringify(text ?? "")}`,
  }[kind];
  return `  ${seconds(from)}-${seconds(to)} s: ${words}${where}`;
}

function issueLines(
  state: ProjectState,
  timeline: string,
  issues: readonly OutputIssue[],
): string[] {
  if (issues.length === 0) {
    return ["looked over: no black, frozen, silent or clipped stretch, and no scene that failed"];
  }
  const more = issues.length - MOST_ISSUES;
  return [
    `${issues.length} place(s) to look at, in seconds on the timeline:`,
    ...issues.slice(0, MOST_ISSUES).map((issue) => issueLine(state, timeline, issue)),
    ...(more > 0 ? [`  and ${more} more`] : []),
  ];
}

const levels = (loudness: number | undefined, truePeak: number | undefined) =>
  loudness === undefined
    ? "no sound to measure"
    : `${decimal(loudness)} LUFS integrated${truePeak === undefined ? "" : `, true peak ${decimal(truePeak)} dBTP`}`;

const DOING: Readonly<Record<NonNullable<ExportReport["doing"]>, string>> = {
  measuring: "measuring the loudness of the sound",
  sound: "waiting for a sound that code makes",
  media: "reading files of the project",
  writing: "writing the file",
  hidden:
    "standing still: the editor is in a background tab, where the browser draws nothing. It goes on once that tab is in front",
};

/** How an export or a check is doing, as the lines of a result. */
export function reportLines(state: ProjectState, report: ExportReport): string[] {
  const { id, kind, status, done, remaining, doing, failure, file, check, timeline } = report;
  const what = kind === "check" ? "check" : "export";
  const about = `${what} ${id}${report.name === undefined ? "" : ` ${quoted(report.name)}`}`;
  if (file) {
    const { path, place, width, height, fps, bytes, codec, soundCodec } = file;
    return [
      `${about}: done. The file is ${quoted(path)} in ${place}`,
      `${width}x${height}, ${decimal(fps)} fps, ${seconds(file.seconds)} s, ${sizeText(bytes)}, ${[codec, ...(soundCodec ? [soundCodec] : [])].map(codecName).join(" + ")}; ${levels(file.loudness, file.truePeak)}`,
      ...issueLines(state, timeline, file.issues),
    ];
  }
  if (check) {
    return [
      `${about}: done, ${seconds(check.from)}-${seconds(check.to)} s of timeline ${timeline}. No file was made`,
      `the mix as the project has it: ${levels(check.loudness, check.truePeak)}${check.exported === undefined ? "" : `; an export brings it to about ${decimal(check.exported)} LUFS by itself`}`,
      ...issueLines(state, timeline, check.issues),
    ];
  }
  if (status === "failed") return [`${about}: failed: ${failure ?? "no reason given"}`];
  if (status === "cancelled") return [`${about}: cancelled. No file was made`];
  if (status === "paused") {
    return [
      `${about}: paused at ${Math.floor(done * 100)}%. The user can let it go on in the list of exports`,
    ];
  }
  if (status === "waiting") return [`${about}: in line, another export runs before it`];
  const left = remaining === undefined ? "" : `, about ${Math.ceil(remaining)} s left`;
  return [
    `${about}: ${Math.floor(done * 100)}%${left}${doing === undefined ? "" : `; ${DOING[doing]}`}`,
    `it goes on by itself, and the user sees it in the list of exports: tell the user so, there is no need to wait. Only where its result is needed: {"action":"status","export":${JSON.stringify(id)}} waits for it`,
  ];
}

const REFUSED: Readonly<Record<string, string>> = {
  gone: "the timeline or the picture format is not in the project any more",
  "empty-timeline": "the timeline is empty",
  empty: "the range is shorter than one frame",
  "cannot-encode": "this browser cannot encode video; Chrome and Edge can",
  "cannot-encode-size":
    "this browser cannot encode a picture of this size at this rate; 1080p or 4k at 30 fps mostly works",
  "no-room": "the storage of the browser has no room for the video while it is made",
  "no-file":
    "the file could not be made: the folder of the project is closed to this page until the user allows it again in the editor",
};

/** The version of the project that an output is made of: the one with its shape, where there is one. */
function sourceOf(state: ProjectState, args: Params) {
  const { formats } = state.manifest;
  if (args.version !== undefined) return formatOf(state, { format: args.version });
  const [first] = formats;
  if (!first) return undefined;
  const wanted = sizeOf(args, first);
  return formats.find((format) => isSameShape(format, wanted)) ?? first;
}

function sizeOf(args: Params, format: { readonly width: number; readonly height: number }) {
  if (args.width !== undefined && args.height !== undefined) {
    return encodableSize({ width: args.width, height: args.height });
  }
  return presetSize(args.preset ?? "project", format);
}

/** What a call asks to be exported, or why it cannot be. */
function orderOf(state: ProjectState, args: Params): ExportOrder | ToolResult {
  const id = args.timeline ?? state.manifest.timelines[0] ?? "";
  const timeline = entryOf(state.timelines, id);
  if (!timeline) {
    const similar = mostLike(id, Object.keys(state.timelines));
    const hint = similar.length > 0 ? `\nsimilar: ${similar.join(" | ")}` : "";
    return failed(`error not-found: no timeline ${JSON.stringify(id)}${hint}`);
  }
  const format = sourceOf(state, args);
  if (!format) {
    const ids = state.manifest.formats.map((each) => each.id).join(", ");
    return failed(
      `error not-found: no picture format ${JSON.stringify(args.version)}; the project has ${ids}.`,
    );
  }
  const length = timelineLength(timeline);
  if (toSeconds(length) === 0) {
    return failed(`error out-of-range: timeline ${id} is empty; there is nothing to export.`);
  }
  const { range } = args;
  if (range && compare(parseTime(range.from), parseTime(range.to)) >= 0) {
    return failed("error invalid-params\n  range.from has to be before range.to");
  }
  if (range && compare(parseTime(range.to), length) > 0) {
    return failed(
      `error out-of-range: range.to ${range.to} is past the end of timeline ${id}, which is ${timeText(length)} s long.`,
    );
  }
  return {
    state,
    timeline: id,
    format: format.id,
    ...sizeOf(args, format),
    fit: (args.fit ?? "crop") as ExportOrder["fit"],
    fps: args.fps === undefined ? format.fps : rateText(args.fps),
    quality: args.quality ?? "standard",
    loudness: args.loudness ?? true,
    from: range ? toSeconds(parseTime(range.from)) : 0,
    to: toSeconds(range ? parseTime(range.to) : length),
    whole: range === undefined,
    ...(args.name !== undefined && { name: args.name.replace(/\.(mp4|webm|mov)$/iu, "") }),
  };
}

/** What became of the picture in an output of another shape, which the model may not have meant. */
function shapeLine(state: ProjectState, order: ExportOrder): string[] {
  const format = state.manifest.formats.find(({ id }) => id === order.format);
  if (!format || isSameShape(format, order)) return [];
  const done = {
    crop: "what does not fit is cut off at the sides (fit crop; bars and blur show all of it)",
    bars: "all of it shows, with black around it (fit bars)",
    blur: "all of it shows, with itself blurred around it (fit blur)",
  }[order.fit];
  return [`the project is ${format.width}x${format.height}, another shape: ${done}`];
}

/** People see what is about to be written, where they want to be asked before AI does something. */
async function allowed(
  call: Call,
  order: ExportOrder,
  host: ExportHost,
): Promise<ToolResult | undefined> {
  const { approve } = call.host;
  if (!approve || call.approvals.all) return undefined;
  const { store } = call;
  const { timeline, format, fit, width, height, from, to, fps, name = "" } = order;
  const said = await call.approvals.inTurn(() =>
    approve({
      tool: call.tool,
      changes: [],
      before: order.state,
      after: order.state,
      revision: store.revisionId,
      export: { place: host.place, name, timeline, format, fit, width, height, fps, from, to },
    }),
  );
  if (said === "stopped" || call.host.stopped?.() === true) return failed(STOPPED);
  if (said === "task") call.approvals.allowAll();
  if (said === "once" || said === "task") return undefined;
  call.caller.hold("declined");
  return {
    ...failed(typeof said === "object" ? declinedWith(said.no) : DECLINED),
    data: { declined: true, ...(typeof said === "object" && { said: said.no }) },
  };
}

export const exportVideo: ToolDefinition<Params> = {
  name: "aq_export",
  title: "Export the video",
  params: ExportParams,
  effects: true,
  check: (args) => {
    const { action = "start" } = args;
    const both = args.width !== undefined && args.height !== undefined;
    if ((args.width !== undefined || args.height !== undefined) && !both) {
      return failed("error invalid-params\n  width and height go together\nnothing was exported");
    }
    if (both && args.preset !== undefined) {
      return failed(
        "error invalid-params\n  a preset has a size of its own: preset, or width and height, not both\nnothing was exported",
      );
    }
    if ((action === "start" || action === "check") && args.export !== undefined) {
      return failed(
        `error invalid-params\n  export names one that runs, for "status" and "cancel"; a new one takes none\nnothing was exported`,
      );
    }
    return undefined;
  },
  run: async (call, args) => {
    const { exports } = call.host;
    if (!exports) {
      return failed(
        "error not-available: this place cannot export video; the AnimaQuill editor in the browser can.",
      );
    }
    const { action = "start", wait = EXPORT_WAIT_SECONDS } = args;
    const { store } = call;
    const state = store.getState();
    const told = (report: ExportReport, extra: readonly string[] = []): ToolResult => {
      const lines = [...reportLines(state, report), ...extra];
      const data = { export: { action, report } satisfies ExportData };
      return report.status === "failed"
        ? failed(["error export-failed", ...lines].join("\n"), data)
        : answer(call, lines, data);
    };
    /** What became of it once it was waited for, `gone` where nothing is known of it. */
    const waited = async (
      id: string,
      most: number,
      gone: ExportReport | string,
      extra?: readonly string[],
    ): Promise<ToolResult> => {
      const report = (await exports.wait(id, most * 1000)) ?? gone;
      if (report === "stopped") {
        return failed(STOPPED_WAITING(action === "check" ? "check" : "export", id));
      }
      return typeof report === "string" ? failed(report) : told(report, extra);
    };
    if (action === "status" || action === "cancel") {
      const report = exports.read(args.export);
      if (!report) {
        return failed(
          args.export === undefined
            ? "error not-found: no export or check was started here."
            : `error not-found: no export or check ${JSON.stringify(args.export)} of this conversation; one is forgotten once the page of the editor is loaded again.`,
        );
      }
      if (action === "cancel") {
        await exports.cancel(report.id);
        return waited(report.id, 5, { ...report, status: "cancelled" });
      }
      return waited(report.id, wait, report);
    }
    const order = orderOf(state, args);
    if ("isError" in order) return order;
    if (action === "check") {
      const { id } = exports.check(order);
      return waited(id, wait, "error failed: the check ended without a result.");
    }
    if (call.host.planFirst?.() === true) return failed(PLAN_FIRST);
    // Named before people are asked, so that they see the name the file gets.
    const withName: ExportOrder = { ...order, name: await exports.nameOf(order) };
    const declined = await allowed(call, withName, exports);
    if (declined) return declined;
    const started = await exports.start(withName);
    if ("refused" in started) {
      return failed(
        `error cannot-export: ${REFUSED[started.refused] ?? started.refused}. Nothing was exported.`,
      );
    }
    return waited(
      started.id,
      wait,
      "error failed: the export ended without a result.",
      shapeLine(state, order),
    );
  },
};
