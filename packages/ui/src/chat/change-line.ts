import {
  type ProjectState,
  clipEnd,
  clipStart,
  entryOf,
  orderedTracks,
  projectFrameRate,
} from "@animaquill/core";
import type { TFunction } from "i18next";
import type { ChangeRow, FieldRow } from "./change-rows.ts";
import {
  fieldName,
  fieldsToTell,
  isNone,
  thingOf,
  toldWords,
  type About,
  type Describe,
  type ValueWords,
} from "./change-value.ts";
import { changeName } from "./objectName.ts";
import type { TurnChange } from "./summary.ts";
import { formatTimecode, frameAt, frameRate } from "../timeline/frames.ts";
import { parseTime, toSeconds } from "@animaquill/schema";

export { fieldName } from "./change-value.ts";

/** Text from a project is text, whatever it looks like. */
const asText = { interpolation: { escapeValue: false } } as const;

type Field = Pick<FieldRow, "path" | "before" | "after">;

/** One field of an object: what it is called, and what it held before and holds now. */
export interface FieldWords {
  readonly name: string;
  /** The thing in a scene it is of, as `name` has it: that gives way first where there is no room. */
  readonly of?: string;
  readonly before?: ValueWords;
  readonly after?: ValueWords;
  /** Instead of values that nobody can tell in a line: "改了", "去掉了". */
  readonly what?: string;
}

/** What a row of the card says of a field. */
export function fieldWords(t: TFunction, field: Field, about: About, pending = false): FieldWords {
  const words = pending ? "chat.card.rowPending" : "chat.card.row";
  const { path } = field;
  const of = thingOf(path, about);
  const called = { name: fieldName(t, path, about), ...(of !== undefined && { of }) };
  const before = toldWords(t, path, field.before, about);
  const after = toldWords(t, path, field.after, about);
  if (after === undefined) {
    const isGone = isNone(field.after) && !isNone(field.before);
    return { ...called, what: t(isGone ? `${words}.cleared` : `${words}.changed`) };
  }
  return { ...called, ...(before && { before }), after };
}

/** How one change goes in words, see `changeLine`. */
type Said =
  | "lines"
  | "added"
  | "removed"
  | "changed"
  | "changedField"
  | "renamed"
  | "cleared"
  | "set"
  | "from"
  | "cut";

/** A field that ends in a letter keeps a space before the words that follow it: "位置 X 从". */
const spaced = (name: string) => (/[A-Za-z0-9]$/.test(name) ? `${name} ` : name);

/** What an object was called before the change, which is what people know it by. */
function nameBefore(
  t: TFunction,
  change: TurnChange,
  state: ProjectState | undefined,
): string | undefined {
  const renamed = change.fields.find(({ path }) => path === "name");
  return renamed && !isNone(renamed.before) ? renamed.before : changeName(t, change, state);
}

/**
 * One change of what an AI tool did, as a sentence people read at once: "把片段「标题」改名为
 * 「新标题」", "把片段「标题」的时长从 0:05/00 改成 0:06/00". An object goes by the name it had before,
 * which is what people know it by. More fields of one object end in "等 N 项". `pieces` is how many
 * clips a cut made of it.
 */
export function changeLine(
  t: TFunction,
  change: TurnChange,
  state: ProjectState | undefined,
  pending = false,
  pieces = 0,
  describe?: Describe,
): string {
  // A change people are asked about is not made yet: "新加标记", not "新加了标记".
  const words = pending ? "localAi.changePending" : "localAi.change";
  const kind = t(`chat.kinds.${change.kind}`);
  const was = nameBefore(t, change, state);
  const name = was === undefined ? "" : `「${was}」`;
  const say = (said: Said, values: Record<string, unknown> = {}) =>
    t(`${words}.${said}`, { kind, name, ...values, ...asText });
  if (change.lines) return say("lines", change.lines);
  if (change.change === "added" || change.change === "removed") return say(change.change);
  if (pieces > 0) return say("cut", { count: pieces + 1 });
  const fields = fieldsToTell(change);
  const [first] = fields;
  if (!first) return say("changed");
  const about = { change, state, describe };
  const field = spaced(fieldName(t, first.path, about));
  const told = fieldWords(t, first, about);
  const line =
    first.path === "name" && !isNone(first.after) && !isNone(first.before)
      ? say("renamed", { before: first.before, after: first.after })
      : told.after === undefined
        ? isNone(first.after) && !isNone(first.before)
          ? say("cleared", { field })
          : say("changedField", { field })
        : told.before === undefined
          ? say("set", { field, after: told.after.text })
          : say("from", { field, before: told.before.text, after: told.after.text });
  const { length } = fields;
  return length > 1 ? t(`${words}.fieldsMore`, { line, count: length, ...asText }) : line;
}

/** How a row of the card of a task reads, see `rowWords`. */
export interface RowWords {
  /** The object by its name, or by what it is where it has none: "标题", "片段 3", "项目". */
  readonly object: string;
  /** What became of it: a field ("位置 Y"), "新加的片段", "3 处属性". Empty over lines of fields. */
  readonly what: string;
  /** The thing in a scene that field is of, see `FieldWords`. */
  readonly of?: string;
  readonly before?: ValueWords;
  readonly after?: ValueWords;
  /** Its fields, each in a line under it, where they are few enough to see all of them. */
  readonly fields: readonly (FieldWords & { readonly row: FieldRow })[];
}

/** More fields than this are only counted, until the row opens. */
export const SHOWN_FIELDS = 2;

/** The scene or sound a file of code is of, and its own name; or only that, for shared code. */
function fileWords(t: TFunction, path: string, state: ProjectState | undefined) {
  const [top, id = "", ...rest] = path.split("/");
  const file = path.split("/").at(-1) ?? path;
  const kind = top === "scenes" ? "scene" : top === "sounds" ? "sound" : undefined;
  const owner = kind && rest.length > 0 ? changeName(t, { kind, id }, state) : undefined;
  return owner === undefined
    ? { object: file, what: t("chat.card.row.code") }
    : { object: owner, what: file };
}

/**
 * One row of the card of a task in words, short enough for the narrowest chat: the object, what of
 * it changed, and before and after. `changeLine` says the same as a sentence, for who hears it.
 */
export function rowWords(
  t: TFunction,
  { change, pieces, fields }: Pick<ChangeRow, "change" | "pieces" | "fields">,
  state: ProjectState | undefined,
  pending = false,
  describe?: Describe,
): RowWords {
  const words = pending ? "chat.card.rowPending" : "chat.card.row";
  const kind = t(`chat.kinds.${change.kind}`);
  const about = { change, state, describe };
  if (change.kind === "file") {
    const file = fileWords(t, change.id, state);
    const { added = 0, removed = 0 } = change.lines ?? {};
    return {
      object: file.object,
      what:
        change.change === "changed"
          ? file.what
          : t(`${words}.${change.change}`, { kind, ...asText }),
      ...(change.change === "changed" && {
        after: { text: t("chat.card.row.lines", { added, removed }) },
      }),
      fields: [],
    };
  }
  const object = change.kind === "project" ? kind : (nameBefore(t, change, state) ?? kind);
  if (change.change !== "changed") {
    return { object, what: t(`${words}.${change.change}`, { kind, ...asText }), fields: [] };
  }
  const told = fields.map((row) => ({ ...fieldWords(t, row, about, pending), row }));
  const listed = told.length <= SHOWN_FIELDS ? told : [];
  if (pieces.length > 0) {
    return { object, what: t("chat.card.row.cut", { count: pieces.length + 1 }), fields: listed };
  }
  const [only] = told;
  if (!only) return { object, what: t(`${words}.changed`), fields: [] };
  if (told.length > SHOWN_FIELDS) {
    return { object, what: t("chat.card.row.fields", { count: told.length }), fields: [] };
  }
  if (told.length > 1) return { object, what: "", fields: listed };
  // The name it had is what the row goes by already.
  if (only.row.path === "name" && only.after && !isNone(only.row.before)) {
    return { object, what: t(`${words}.renamed`), after: only.after, fields: [] };
  }
  return {
    object,
    what: only.what === undefined ? only.name : `${only.name} ${only.what}`,
    ...(only.of !== undefined && { of: only.of }),
    ...(only.before && { before: only.before }),
    ...(only.after && { after: only.after }),
    fields: [],
  };
}

/**
 * Where something new goes, for people asked to allow it: the track of a clip, when it starts and
 * how long it is ("视频 2 · 从 0:03/00 起 · 长 5 秒"), the time of a marker. `after` is the project
 * as it would be. Nothing for what has no place of its own, or is there already.
 */
export function newPlaceOf(
  t: TFunction,
  change: TurnChange,
  after: ProjectState,
): string | undefined {
  if (change.change !== "added" || change.timeline === undefined) return undefined;
  const timeline = entryOf(after.timelines, change.timeline);
  if (!timeline) return undefined;
  const rate = frameRate(projectFrameRate(after.manifest));
  const at = (seconds: number) => formatTimecode(frameAt(seconds, rate), rate);
  if (change.kind === "marker") {
    const marker = entryOf(timeline.markers, change.id);
    return marker && t("chat.approve.at", { time: at(toSeconds(parseTime(marker.time))) });
  }
  if (change.kind !== "clip") return undefined;
  const clip = entryOf(timeline.clips, change.id);
  if (!clip) return undefined;
  const track = timeline.tracks[clip.track];
  const number =
    orderedTracks(timeline)
      .filter(({ kind }) => kind === track?.kind)
      .findIndex(({ id }) => id === clip.track) + 1;
  const start = toSeconds(clipStart(clip));
  const seconds = Math.round((toSeconds(clipEnd(clip)) - start) * 100) / 100;
  return t("chat.approve.place", {
    track: track ? (track.name ?? t(`timeline.track.${track.kind}`, { number })) : clip.track,
    time: at(start),
    seconds,
    ...asText,
  });
}
