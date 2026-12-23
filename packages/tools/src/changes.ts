import { compare, isAnimation, type Animation } from "@animaquill/schema";
import {
  clipEnd,
  clipStart,
  deepEqual,
  entryOf,
  objectKey,
  objectOfPath,
  orderedSections,
  orderedTracks,
  pathOfObject,
  type ObjectKind,
  type ObjectRef,
  type ProjectState,
} from "@animaquill/core";
import { fieldOf, nameOf, objectText } from "./context.ts";
import { clipLine, transitionText } from "./lines.ts";
import { TIME_KEYS, seconds, shownTimes } from "./times.ts";

/** What a batch did to one object, for the summary of a turn and for AI. */
export interface ObjectChange {
  readonly kind: ObjectKind;
  readonly id: string;
  readonly timeline?: string;
  readonly name?: string;
  readonly change: "added" | "removed" | "changed";
  /** Short texts, at most 40 characters each, but for the picture formats. */
  readonly fields?: readonly {
    readonly path: string;
    readonly before?: string;
    readonly after?: string;
  }[];
  /** For files. */
  readonly lines?: { readonly added: number; readonly removed: number };
  /** For a new clip that is a piece of one that was there: that clip, which got cut. */
  readonly cutFrom?: string;
}

const MAX_TEXT = 40;
/** How much of the picture formats of a project shows: a project has a few, and each one counts. */
const MAX_FORMATS = 200;

/** What the project holds at a path. */
export function valueAt(state: ProjectState, path: readonly string[]): unknown {
  let node: unknown = state;
  for (const key of path) {
    if (typeof node !== "object" || node === null) return undefined;
    const record = node as Record<string, unknown>;
    node = Object.hasOwn(record, key) ? record[key] : undefined;
  }
  return node;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Keys in a few words, with what they do before and after and how they shake, which a change of
 * those alone has to show: the seed is what makes shaking come out again.
 */
function animationText({ keys, before, after, modifiers }: Animation): string {
  const parts = [`${keys.length} keys`];
  // Holding is what keys do anyway.
  if (before && before !== "hold") parts.push(`before ${before}`);
  if (after && after !== "hold") parts.push(`after ${after}`);
  for (const { amount, frequency, seed } of modifiers ?? []) {
    parts.push(
      `noise ${amount}${frequency === undefined ? "" : ` at ${frequency}/s`} seed ${seed}`,
    );
  }
  return `animated (${parts.join(", ")})`;
}

/** The picture formats of a project as people name them: "landscape 1920×1080, portrait 1080×1920". */
function formatsText(formats: unknown): string | undefined {
  if (!Array.isArray(formats)) return undefined;
  const parts = formats.map((format: unknown) => {
    const { id, width, height, fps } = (format ?? {}) as Record<string, unknown>;
    return `${String(id)} ${String(width)}×${String(height)}${typeof fps === "string" ? ` ${fps} fps` : ""}`;
  });
  const text = parts.join(", ");
  return text.length > MAX_FORMATS ? `${text.slice(0, MAX_FORMATS - 1)}…` : text;
}

/** A value in a few characters, times as `seconds` has them. */
export function shortText(value: unknown, field = ""): string {
  if (value === undefined) return "none";
  if (field === "enter" || field === "exit") return transitionText(value as never);
  if (typeof value === "object" && value !== null && isAnimation(value as never)) {
    return animationText(value as Animation);
  }
  if (field === "formats") return formatsText(value) ?? "none";
  const isTime =
    typeof value === "string" && TIME_KEYS.has(field.slice(field.lastIndexOf(".") + 1));
  const text =
    typeof value === "string"
      ? isTime
        ? seconds(value)
        : value
      : JSON.stringify(shownTimes(value));
  return [...text].length > MAX_TEXT ? `${[...text].slice(0, MAX_TEXT - 1).join("")}…` : text;
}

/** How many lines came and went between two texts, as a diff counts them. */
function lineChanges(before: string, after: string) {
  const linesOf = (text: string) => (text === "" ? [] : text.split("\n"));
  const counts = new Map<string, number>();
  for (const line of linesOf(before)) counts.set(line, (counts.get(line) ?? 0) + 1);
  let added = 0;
  for (const line of linesOf(after)) {
    const left = counts.get(line) ?? 0;
    if (left > 0) counts.set(line, left - 1);
    else added += 1;
  }
  const removed = [...counts.values()].reduce((sum, count) => sum + count, 0);
  return { added, removed };
}

/**
 * Where a track or a section is among the others, in place of the number that orders them: a track
 * by the one right in front of it (tracks go from the back of the picture forward), a section by
 * the one right after it.
 */
function positionText(state: ProjectState, ref: ObjectRef): string {
  const timeline = entryOf(state.timelines, ref.timeline ?? "");
  if (!timeline) return "none";
  const list = ref.kind === "track" ? orderedTracks(timeline) : orderedSections(timeline);
  const index = list.findIndex(({ id }) => id === ref.id);
  if (index < 0) return "none";
  const next = list[index + 1];
  if (ref.kind === "track") return next ? `behind ${next.id}` : "in front of all";
  return next ? `before ${next.id}` : "last";
}

/**
 * The clip that a new one is a piece of: it shows the same, where that clip was before and is not
 * any more. One of `touched`, since a clip that got cut is shorter now. A piece that went somewhere
 * else since is a clip like any other.
 */
function cutFrom(
  before: ProjectState,
  after: ProjectState,
  ref: ObjectRef,
  touched: Iterable<{ readonly ref: ObjectRef }>,
): string | undefined {
  const { timeline = "" } = ref;
  const was = entryOf(before.timelines, timeline)?.clips;
  const is = entryOf(after.timelines, timeline)?.clips;
  const piece = entryOf(is, ref.id);
  if (!was || !is || !piece) return undefined;
  try {
    for (const { ref: other } of touched) {
      if (other.kind !== "clip" || other.timeline !== timeline || other.id === ref.id) continue;
      const whole = entryOf(was, other.id);
      const left = entryOf(is, other.id);
      if (
        whole &&
        left &&
        whole.track === piece.track &&
        compare(clipStart(whole), clipStart(piece)) < 0 &&
        compare(clipEnd(whole), clipEnd(piece)) >= 0 &&
        compare(clipEnd(left), clipStart(piece)) <= 0 &&
        deepEqual(whole.source, piece.source)
      )
        return other.id;
    }
  } catch {
    // A time that is none, which a file can say: nobody can tell where it was.
  }
  return undefined;
}

/** What patches did to the objects they touched, before against after. */
export function describeChanges(
  before: ProjectState,
  after: ProjectState,
  paths: readonly (readonly string[])[],
): readonly ObjectChange[] {
  const touched = new Map<string, { ref: ObjectRef; fields: Set<string> }>();
  for (const path of paths) {
    const ref = objectOfPath(path);
    const key = objectKey(ref);
    const known = touched.get(key) ?? { ref, fields: new Set<string>() };
    touched.set(key, known);
    const field = fieldOf(path, ref);
    if (field !== undefined) known.fields.add(field);
  }
  return [...touched.values()].map(({ ref, fields }) => {
    const at = pathOfObject(ref);
    const was = valueAt(before, at);
    const is = valueAt(after, at);
    const name = nameOf(after, ref) ?? nameOf(before, ref);
    const base = {
      kind: ref.kind,
      id: ref.id,
      ...(ref.timeline !== undefined && { timeline: ref.timeline }),
      ...(name !== undefined && { name }),
    };
    if (ref.kind === "file") {
      const lines = lineChanges(
        typeof was === "string" ? was : "",
        typeof is === "string" ? is : "",
      );
      const change = was === undefined ? "added" : is === undefined ? "removed" : "changed";
      return { ...base, change, lines };
    }
    if (was === undefined && is !== undefined) {
      const from = ref.kind === "clip" ? cutFrom(before, after, ref, touched.values()) : undefined;
      return { ...base, change: "added", ...(from !== undefined && { cutFrom: from }) };
    }
    if (is === undefined) return { ...base, change: "removed" };
    const changed = [...fields].toSorted().flatMap((field) => {
      const where =
        field.includes(".") && /^(properties|effects)\./.test(field)
          ? [...at, field.slice(0, field.indexOf(".")), field.slice(field.indexOf(".") + 1)]
          : [...at, field];
      const old = valueAt(before, where);
      const now = valueAt(after, where);
      // Of two records, such as an effect, the fields that differ, so that a change shows.
      if (
        isRecord(old) &&
        isRecord(now) &&
        !isAnimation(old as never) &&
        !isAnimation(now as never)
      ) {
        const keys = [...new Set([...Object.keys(old), ...Object.keys(now)])].toSorted();
        return keys
          .filter((key) => JSON.stringify(old[key]) !== JSON.stringify(now[key]))
          .map((key) => ({
            path: `${field}.${key}`,
            before: shortText(old[key], key),
            after: shortText(now[key], key),
          }));
      }
      if (field === "order" && (ref.kind === "track" || ref.kind === "section")) {
        return [
          {
            path: "position",
            before: positionText(before, ref),
            after: positionText(after, ref),
          },
        ];
      }
      return [{ path: field, before: shortText(old, field), after: shortText(now, field) }];
    });
    return { ...base, change: "changed", fields: changed };
  });
}

/** One change as one line for AI. */
export function changeLine(state: ProjectState, change: ObjectChange): string {
  const ref: ObjectRef = {
    kind: change.kind,
    id: change.id,
    ...(change.timeline !== undefined && { timeline: change.timeline }),
  };
  const who = change.kind === "file" ? `file ${change.id}` : objectText(state, ref);
  if (change.lines) {
    const what = change.change === "changed" ? "" : `${change.change} `;
    return `${who}: ${what}+${change.lines.added} -${change.lines.removed} lines`;
  }
  if (change.change === "added" && change.kind === "clip") {
    const timeline = entryOf(state.timelines, change.timeline ?? "");
    const clip = timeline && entryOf(timeline.clips, change.id);
    if (clip) return `${who}: added, ${clipLine(state, clip).slice(clip.id.length).trim()}`;
  }
  if (change.change !== "changed") return `${who}: ${change.change}`;
  const fields = (change.fields ?? []).map(({ path, before, after }) =>
    path === "formats" ? `${path} ${before} → ${after}` : `${path} ${before}→${after}`,
  );
  return `${who}: ${fields.join("; ")}`;
}
