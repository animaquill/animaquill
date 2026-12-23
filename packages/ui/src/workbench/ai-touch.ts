import {
  clipEnd,
  clipStart,
  entryOf,
  type ClipState,
  type ObjectKind,
  type ObjectRef,
  type Path,
  type ProjectState,
  type TimelineState,
} from "@animaquill/core";
import { parseTime, toSeconds } from "@animaquill/schema";
import { WRITE_TOOLS, withoutAddresses } from "@animaquill/tools";

/**
 * What a call of AI is about, worked out from its tool and its parameters against the project: the
 * clips, the files and the elements of scenes that people see it look at or change, see
 * `AiPresence`. Only what a call singles out counts. Reading an outline of everything points at
 * nothing in particular, and showing it as everything would only be noise.
 */

/** Whether AI only looks at something, or changes it. */
export type AiDoing = "looking" | "changing";

export interface AiTouch {
  readonly how: AiDoing;
  readonly objects: readonly ObjectRef[];
  /** The elements of its scene a clip is touched at, by the id of the clip: `element.<id>.*`. */
  readonly elements: ReadonlyMap<string, readonly string[]>;
}

/** What the editor shows, which is what a call without a time or a timeline is about. */
export interface AiView {
  readonly timeline: string | undefined;
  /** Where the playhead is, in seconds. */
  readonly seconds: number;
}

type Args = Readonly<Record<string, unknown>>;

const ELEMENT = /^element\.([^.]+)\./;
/** The element a property of a clip is of, if it is of one. */
export const elementOf = (property: string): string | undefined => ELEMENT.exec(property)?.[1];

const isArgs = (value: unknown): value is Args =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const textIn = (value: unknown): string | undefined =>
  typeof value === "string" && value !== "" ? value : undefined;

const textsIn = (value: unknown): readonly string[] =>
  Array.isArray(value)
    ? value.filter((each): each is string => typeof each === "string")
    : typeof value === "string"
      ? [value]
      : [];

function secondsIn(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value !== "string") return undefined;
  try {
    return toSeconds(parseTime(value));
  } catch {
    return undefined;
  }
}

/** Where a clip is on its timeline, in seconds; nowhere for one whose file says no time. */
export function spanOf(clip: ClipState): { readonly from: number; readonly to: number } {
  try {
    return { from: toSeconds(clipStart(clip)), to: toSeconds(clipEnd(clip)) };
  } catch {
    return { from: Number.NaN, to: Number.NaN };
  }
}

const LEVELS = [
  ["clip", "clips"],
  ["track", "tracks"],
  ["section", "sections"],
  ["marker", "markers"],
  ["join", "joins"],
] as const;

function onTimeline(state: ProjectState, timeline: string, id: string): ObjectRef | undefined {
  const known = entryOf(state.timelines, timeline);
  const level = known && LEVELS.find(([, each]) => Object.hasOwn(known[each] ?? {}, id));
  return level && { kind: level[0], id, timeline };
}

/** The object of an id, as tools take it: on the timeline it says, or wherever it is. */
export function objectOfId(
  state: ProjectState,
  id: string,
  timeline?: string,
): ObjectRef | undefined {
  const timelines = Object.keys(state.timelines);
  for (const each of timeline === undefined ? timelines : [timeline, ...timelines]) {
    const there = onTimeline(state, each, id);
    if (there) return there;
  }
  const kinds: readonly (readonly [ObjectKind, Readonly<Record<string, unknown>> | undefined])[] = [
    ["scene", state.scenes],
    ["sound", state.sounds],
    ["asset", state.assets],
    ["timeline", state.timelines],
  ];
  const kind = kinds.find(([, all]) => all && Object.hasOwn(all, id))?.[0];
  return kind && { kind, id };
}

/** The scene or the sound a code file is of: the one whose folder it is in. */
export function ownerOfFile(state: ProjectState, path: string): ObjectRef | undefined {
  const [top, id] = path.split("/");
  if (id === undefined) return undefined;
  if (top === "scenes" && entryOf(state.scenes, id)) return { kind: "scene", id };
  if (top === "sounds" && state.sounds && entryOf(state.sounds, id)) return { kind: "sound", id };
  return undefined;
}

/** The clips that show a scene, play a sound, or have an asset, on every timeline. */
export function clipsWith(state: ProjectState, { kind, id }: ObjectRef): readonly ObjectRef[] {
  if (kind !== "scene" && kind !== "sound" && kind !== "asset") return [];
  return Object.entries(state.timelines).flatMap(([timeline, { clips }]) =>
    Object.values(clips).flatMap((clip): ObjectRef[] => {
      const source = clip.source as Readonly<Record<string, unknown>> | undefined;
      return source?.[kind] === id ? [{ kind: "clip", id: clip.id, timeline }] : [];
    }),
  );
}

/** What `touchedBy` gathers, each object once. */
class Touched {
  readonly #objects = new Map<string, ObjectRef>();
  readonly #elements = new Map<string, Set<string>>();

  add(ref: ObjectRef | undefined, property?: string): void {
    if (!ref) return;
    this.#objects.set(`${ref.kind}\n${ref.timeline ?? ""}\n${ref.id}`, ref);
    if (ref.kind !== "clip") return;
    const element = property === undefined ? undefined : elementOf(property);
    // Anything else of the clip is about all of it.
    const known = this.#elements.get(ref.id);
    if (element === undefined) this.#elements.set(ref.id, new Set());
    else if (!known) this.#elements.set(ref.id, new Set([element]));
    else if (known.size > 0) known.add(element);
  }

  touch(how: AiDoing): AiTouch | undefined {
    if (this.#objects.size === 0) return undefined;
    const elements = [...this.#elements].filter(([, ids]) => ids.size > 0);
    return {
      how,
      objects: [...this.#objects.values()],
      elements: new Map(elements.map(([clip, ids]) => [clip, [...ids]])),
    };
  }
}

/** The clips of a timeline that share a moment with any of the spans, on tracks of a kind. */
function clipsDuring(
  { id, clips }: { readonly id: string; readonly clips: TimelineState["clips"] },
  spans: readonly (readonly [number, number])[],
  on: (track: string) => boolean,
): readonly ObjectRef[] {
  return Object.values(clips).flatMap((clip): ObjectRef[] => {
    if (!on(clip.track)) return [];
    const { from, to } = spanOf(clip);
    const shares = spans.some(([start, end]) =>
      start === end ? from <= start && start < to : from < end && start < to,
    );
    return shares ? [{ kind: "clip", id: clip.id, timeline: id }] : [];
  });
}

const rangeIn = (value: unknown): readonly [number, number] | undefined => {
  if (!isArgs(value)) return undefined;
  const from = secondsIn(value.from);
  const to = secondsIn(value.to);
  return from === undefined || to === undefined ? undefined : [from, to];
};

/** Parameters of operations that name one object or several by their ids. */
const OWN = ["clip", "clips", "section", "marker", "join", "joins"] as const;
const RESOURCES = ["scene", "sound", "asset"] as const;
/** Lists of operations whose items each say what they are about themselves. */
const LISTS = ["clips", "edges", "edits", "renames"] as const;

/** An operation, and each item of its lists that says for itself what it is about. */
const partsOf = (operation: Args): readonly Args[] => [
  operation,
  ...LISTS.flatMap((key) => {
    const list = operation[key];
    return Array.isArray(list) ? list.filter(isArgs) : [];
  }),
];

/** What an operation of `aq_edit` is about. What it adds is known once it is there. */
function operationTouches(state: ProjectState, operation: Args, found: Touched): void {
  const name = textIn(operation.op) ?? "";
  const [group = ""] = name.split(".");
  const timeline = textIn(operation.timeline);
  if (name === "file.remove" || name === "file.rename") {
    const path = textIn(operation.path ?? operation.from);
    if (path !== undefined) found.add({ kind: "file", id: path });
    return;
  }
  if (name === "join.add") {
    for (const id of textsIn([operation.from, operation.to])) {
      found.add(objectOfId(state, id, timeline));
    }
    return;
  }
  // A clip or a track that comes in says where it goes, and that is not what it changes.
  if (name.endsWith(".add") && group !== "effect") return;
  for (const part of partsOf(operation)) {
    const owner = isArgs(part.owner) ? part.owner : part;
    const property = textIn(part.path);
    const own = OWN.flatMap((key) => textsIn(owner[key]));
    for (const id of own) found.add(objectOfId(state, id, timeline), property);
    // Next to a clip, the track is where that goes.
    if (own.length === 0) {
      for (const id of textsIn(owner.track)) found.add(objectOfId(state, id, timeline), property);
    }
  }
  for (const key of RESOURCES) {
    for (const id of textsIn(operation[key])) found.add(objectOfId(state, id));
  }
}

/**
 * What a call of a tool is about, or undefined where it is about nothing in particular. Parameters
 * come as the model wrote them, so anything can be in them.
 */
export function touchedBy(
  tool: string,
  parameters: unknown,
  state: ProjectState,
  view: AiView,
): AiTouch | undefined {
  const args = withoutAddresses(parameters);
  if (!isArgs(args)) return undefined;
  const found = new Touched();
  const id = textIn(args.timeline) ?? view.timeline;
  const clips = id === undefined ? undefined : entryOf(state.timelines, id)?.clips;
  const timeline = id !== undefined && clips ? { id, clips } : undefined;
  const trackOf = (track: string) =>
    id === undefined ? undefined : entryOf(entryOf(state.timelines, id)?.tracks, track);
  const addFile = (path: unknown) => {
    const text = textIn(path);
    if (text !== undefined) found.add({ kind: "file", id: text });
  };
  switch (tool) {
    case "aq_edit": {
      if (!Array.isArray(args.operations)) return undefined;
      for (const operation of args.operations) {
        if (isArgs(operation)) operationTouches(state, operation, found);
      }
      break;
    }
    case "aq_file_edit":
    case "aq_file_write":
    case "aq_file_read":
      addFile(args.path);
      break;
    case "aq_object_read":
      for (const each of textsIn(args.ids)) {
        found.add(objectOfId(state, each, textIn(args.timeline)));
      }
      break;
    case "aq_timeline_read": {
      if (!timeline) return undefined;
      const tracks = new Set(textsIn(args.tracks));
      const from = secondsIn(args.from);
      const to = secondsIn(args.to);
      // All of it is no place in particular.
      if (tracks.size === 0 && from === undefined && to === undefined) return undefined;
      const during = [from ?? 0, to ?? Number.POSITIVE_INFINITY] as const;
      const on = (track: string) => tracks.size === 0 || tracks.has(track);
      for (const ref of clipsDuring(timeline, [during], on)) found.add(ref);
      break;
    }
    case "aq_render_frames": {
      if (!timeline) return undefined;
      const times = Array.isArray(args.times) ? args.times.map(secondsIn) : [];
      const range = rangeIn(args.range);
      const spans = [
        ...times.flatMap((time) => (time === undefined ? [] : [[time, time] as const])),
        ...(range ? [range] : []),
      ];
      if (spans.length === 0) spans.push([view.seconds, view.seconds]);
      const seen = (track: string) => trackOf(track)?.kind !== "audio";
      for (const ref of clipsDuring(timeline, spans, seen)) found.add(ref);
      break;
    }
    case "aq_audio_analyze": {
      if (!timeline) return undefined;
      const clip = textIn(args.clip);
      if (clip !== undefined) {
        found.add(objectOfId(state, clip, timeline.id));
        break;
      }
      const range = rangeIn(args.range);
      if (!range) return undefined;
      const heard = (track: string) => trackOf(track)?.kind === "audio";
      for (const ref of clipsDuring(timeline, [range], heard)) found.add(ref);
      break;
    }
    default:
      return undefined;
  }
  return found.touch(WRITE_TOOLS.has(tool) && args.dry_run !== true ? "changing" : "looking");
}

/** A property of a clip or a track, by the id of either, on its timeline. */
export interface PropertyPlace {
  readonly kind: "clip" | "track";
  readonly id: string;
  readonly timeline: string;
  readonly property: string;
}

/** The property a path of the project is, or is inside of, as the keys of one are. */
export function propertyAt(path: Path): PropertyPlace | undefined {
  const [top, timeline, level, id, inner, property] = path;
  if (top !== "timelines" || timeline === undefined || id === undefined) return undefined;
  if (inner !== "properties" || property === undefined) return undefined;
  if (level === "clips") return { kind: "clip", id, timeline, property };
  return level === "tracks" ? { kind: "track", id, timeline, property } : undefined;
}
