import {
  entryOf,
  pathOfObject,
  type ObjectRef,
  type ProjectState,
  type ProjectStore,
  clipNameOf,
  type ClipState,
} from "@animaquill/core";
import type { Approvals } from "./approve.ts";
import type { CallerState } from "./caller.ts";
import type { DetailLimits } from "./packs/detail.ts";
import type { TextTable } from "./texts/index.ts";
import type { ToolHost, ToolResult } from "./types.ts";

/**
 * How long one result may be, in characters, at the standard detail: about 10 000 tokens, which
 * leaves room in small models. A model pack may ask for less, see `DETAIL_LIMITS`.
 */
export const MAX_RESULT = 40_000;
/** How long a name is shown, in characters. */
const MAX_NAME = 40;

/** A name as results show it: quoted as JSON, cut short when it is long. */
export function quoted(name: string, max = MAX_NAME): string {
  const short = [...name].length > max ? `${[...name].slice(0, max).join("")}…` : name;
  return JSON.stringify(short);
}

/** An id and, where it has one, its name. */
export const named = (id: string, name: string | undefined): string =>
  name === undefined || name === "" ? id : `${id} ${quoted(name)}`;

/** What a clip is called, as people see it: see `clipNameOf`. */
const clipName = (state: ProjectState, clip: ClipState | undefined) =>
  clip && clipNameOf(state, clip);

/** The name of an object in the project, where it has one. */
export function nameOf(state: ProjectState, ref: ObjectRef): string | undefined {
  const timeline = ref.timeline === undefined ? undefined : entryOf(state.timelines, ref.timeline);
  switch (ref.kind) {
    case "clip":
      return clipName(state, timeline && entryOf(timeline.clips, ref.id));
    case "track":
      return timeline && entryOf(timeline.tracks, ref.id)?.name;
    case "section":
      return timeline && entryOf(timeline.sections, ref.id)?.name;
    case "marker":
      return timeline && entryOf(timeline.markers, ref.id)?.name;
    case "timeline":
      return entryOf(state.timelines, ref.id)?.name;
    case "scene":
      return entryOf(state.scenes, ref.id)?.name;
    case "sound":
      return entryOf(state.sounds, ref.id)?.name;
    case "asset":
      return entryOf(state.assets, ref.id)?.name;
    default:
      return undefined;
  }
}

/** An object as results name it: its kind where the id does not say it, its id, its name. */
export function objectText(state: ProjectState, ref: ObjectRef): string {
  if (ref.kind === "project") return "the project settings";
  const kind = ["clip", "track", "section"].includes(ref.kind) ? "" : `${ref.kind} `;
  return `${kind}${named(ref.id, nameOf(state, ref))}`;
}

/**
 * What of an object a path is about, as the parameters of operations name it: `start`,
 * `properties.opacity`. The settings of the project lie right under its manifest, which has no id
 * in its paths: `["manifest", "formats"]` is `formats`.
 */
export function fieldOf(path: readonly string[], ref: ObjectRef): string | undefined {
  if (ref.kind === "project") return path[0] === "manifest" ? path[1] : undefined;
  const at = path.indexOf(ref.id);
  const rest = at < 0 ? [] : path.slice(at + 1);
  const [first, second] = rest;
  if (first === undefined) return undefined;
  return (first === "properties" || first === "effects") && second !== undefined
    ? `${first}.${second}`
    : first;
}

/** Whether an object is in the project. */
export function existsIn(state: ProjectState, ref: ObjectRef): boolean {
  let node: unknown = state;
  for (const key of pathOfObject(ref)) {
    if (typeof node !== "object" || node === null || !Object.hasOwn(node, key)) return false;
    node = (node as Record<string, unknown>)[key];
  }
  return node !== undefined;
}

/** Whether a change was the caller's own: of this conversation, as any of its tasks. */
export const isOwnOf =
  (call: Call) =>
  (origin: string): boolean =>
    origin === call.host.origin() || call.caller.own.has(origin);

/** Everything a tool works with during one call. */
export interface Call {
  readonly host: ToolHost;
  readonly caller: CallerState;
  readonly store: ProjectStore;
  /** The words of the tools, where a result uses them, such as an example after an error. */
  readonly texts: TextTable;
  /** The tool that runs, by name. */
  readonly tool: string;
  /** How much results give, as the model pack has it. */
  readonly limits: DetailLimits;
  /** What people allowed in this run, see `Approvals`. */
  readonly approvals: Approvals;
  /**
   * The tool only works out what it would change, for people to allow: the store writes nothing,
   * and what the caller read or wrote stays as it was, as for a dry run.
   */
  readonly preview?: true;
}

/**
 * Who changed something besides this conversation, for people: the user, the user taking back or
 * doing again, another AI task, the files of the project folder, another window.
 */
export type OtherWho = "user" | "undo" | "redo" | "ai" | "folder" | "window";

/** A conversation of the chat, or an AI tool on this computer, as people know it. */
export interface AiName {
  readonly id: string;
  readonly name: string;
  readonly kind?: "chat" | "tool";
}

/** One object that others changed since the last call of a caller, for people to see. */
export interface OtherChange {
  readonly who: OtherWho;
  readonly kind: ObjectRef["kind"];
  readonly id: string;
  readonly timeline?: string;
  readonly name?: string;
  readonly fields: readonly string[];
  /** It is not in the project any more. */
  readonly removed?: true;
  /** It was not in the project before. */
  readonly added?: true;
  /** The conversation or AI tool that changed it, where the host knows it: by its id and name. */
  readonly by?: AiName;
  /** Whose changes people took back or did again: the caller's own, or those of another AI task. */
  readonly of?: { readonly you?: true } & Partial<AiName>;
}

/** Lines as one text, cut at a whole line when too long, with a word on what was left out. */
const tooLong = (max: number) => `one result holds at most ${max.toLocaleString("en")} characters`;

/** What makes a result of a tool smaller, by tool, for what a result has to leave out. */
const NARROWER: Readonly<Record<string, string>> = {
  aq_timeline_read: "limit, from and to, or tracks give a smaller one",
  aq_object_read: "fields or fewer ids give a smaller one",
  aq_search: "limit, kinds or query give a smaller one",
  aq_check_run: "limit, severity or subject give a smaller one",
};

/** What a result left out, and what makes it smaller where the tool has a way. */
export const leftOut = (tool: string, left: number, max = MAX_RESULT): string =>
  `${left} more lines left out: ${tooLong(max)}${NARROWER[tool] ? `; ${NARROWER[tool]}` : ""}.`;

export function fitted(
  lines: readonly string[],
  more?: (left: number) => string,
  max = MAX_RESULT,
): string {
  let length = 0;
  for (let index = 0; index < lines.length; index += 1) {
    length += (lines[index] as string).length + 1;
    if (length > max - 200) {
      const left = lines.length - index;
      const tail = more ? more(left) : `${left} more lines left out: ${tooLong(max)}.`;
      return [...lines.slice(0, index), tail].join("\n");
    }
  }
  return lines.join("\n");
}

/** A result of a call that worked: the revision first, the line about others last. */
export function answer(
  call: Call,
  lines: readonly string[],
  data?: Readonly<Record<string, unknown>>,
  others?: string,
): ToolResult {
  const text = fitted(
    [`rev ${call.store.revisionId}`, ...lines, ...(others ? [others] : [])],
    (left) => leftOut(call.tool, left, call.limits.result),
    call.limits.result,
  );
  return { text, isError: false, ...(data && { data }) };
}

/** A result of a call that did not work. */
export const failed = (text: string, data?: Readonly<Record<string, unknown>>): ToolResult => ({
  text,
  isError: true,
  ...(data && { data }),
});
