import type { ProjectState } from "@animaquill/core";
import { BUILT_IN_PROPERTIES } from "@animaquill/schema";
import type { FieldValue, OtherChange, UntoldChange } from "@animaquill/tools";
import type { TFunction } from "i18next";
import { textOf } from "../properties/names.ts";
import {
  fieldName,
  isNone,
  objectNameOf,
  registeredOf,
  thingOf,
  toldWords,
  type About,
  type Describe,
} from "./change-value.ts";
import { changeName } from "./objectName.ts";

/**
 * What people changed themselves, in the words of the chat: for the tag over the input box that
 * goes with their next message, and for a change of AI that came upon one of theirs.
 */

/** Text from a project is text, whatever it looks like. */
const asText = { interpolation: { escapeValue: false } } as const;

const PROPERTY = "properties.";
/** Groups whose parts are only letters, such as X and Y: those say nothing without the group. */
const NAMED_BY_GROUP: ReadonlySet<string> = new Set(["position", "anchor"]);

const groupOf = (field: string): string | undefined => {
  if (!field.startsWith(PROPERTY)) return undefined;
  const group = BUILT_IN_PROPERTIES[field.slice(PROPERTY.length)]?.group;
  return group !== undefined && NAMED_BY_GROUP.has(group) ? group : undefined;
};

const groupName = (t: TFunction, group: string) => textOf(t, `property.group.${group}`, group);

/** What in a scene has its place changed by this field and another one of these, as a drag does. */
function placed(field: string, fields: readonly string[], about: About): string | undefined {
  const [, start] = /^(properties\.object\..+\.)[xy]$/.exec(field) ?? [];
  if (start === undefined || !["x", "y"].every((axis) => fields.includes(start + axis))) {
    return undefined;
  }
  const registered = registeredOf(field.slice(PROPERTY.length), about);
  return registered && objectNameOf(registered.object);
}

/** What these fields are called, with the parts of one thing by that: X and Y are "位置". */
function namesOf(t: TFunction, fields: readonly string[], about: About): readonly string[] {
  const names = fields.map((field) => {
    const group = groupOf(field);
    if (group !== undefined) return groupName(t, group);
    const object = placed(field, fields, about);
    if (object === undefined) return fieldName(t, field, about);
    return t("chat.fields.inScene", { object, name: groupName(t, "position"), ...asText });
  });
  return [...new Set(names)];
}

/** What of an object changed, in a word or two: "位置", "位置和时长", "位置等 3 项". */
function fieldsWords(t: TFunction, fields: readonly string[], about: About): string {
  const names = namesOf(t, fields, about);
  const [first = "", second] = names;
  if (second === undefined) return first;
  return names.length === 2
    ? t("chat.yours.two", { first, second, ...asText })
    : t("chat.yours.more", { first, count: names.length, ...asText });
}

/** "片段「标题」", or the kind alone where the object has no name to tell. */
function objectWords(
  t: TFunction,
  change: Pick<OtherChange, "kind" | "id" | "timeline" | "name">,
  state: ProjectState | undefined,
): string {
  const name = changeName(t, change, state);
  return `${t(`chat.kinds.${change.kind}`)}${name === undefined ? "" : `「${name}」`}`;
}

/** A value as the editor shows it elsewhere, with a minus sign and not a hyphen. */
function shown(
  t: TFunction,
  path: string,
  value: string | undefined,
  about: About,
): string | undefined {
  if (value === undefined || isNone(value)) return undefined;
  const text = toldWords(t, path, value, about)?.text ?? value;
  return text.replace(/^-(?=[\d.])/, "−");
}

export interface YoursRow {
  readonly key: string;
  /** "片段「标题」". */
  readonly object: string;
  /** What became of it, or of its fields: "删了", "撤销了 AI 改的". */
  readonly did?: string;
  readonly fields: readonly {
    readonly name: string;
    /** The thing in a scene it is of, as `name` has it. */
    readonly of?: string;
    readonly before?: string;
    readonly after?: string;
    /** Who else changed it on the way: "其间「配乐」也改过". */
    readonly between?: string;
  }[];
}

/** Who changed something, in a word: people are "你", a conversation goes by its name. */
const whoName = (t: TFunction, { who, by }: Pick<OtherChange, "who" | "by">): string =>
  ["user", "undo", "redo"].includes(who)
    ? t("chat.yours.you")
    : who === "ai" && by
      ? `「${by.name}」`
      : t(`chat.yours.who.${who}`, { defaultValue: t("chat.yours.who.window") });

/** The others that changed the same on the way, but for people themselves. */
function betweenWords(t: TFunction, also: FieldValue["also"]): string | undefined {
  const names = (also ?? [])
    .filter(({ who }) => who === "ai" || who === "folder" || who === "window")
    .map((one) => whoName(t, one));
  const who = [...new Set(names)].join("、");
  return who === "" ? undefined : t("chat.yours.between", { who, ...asText });
}

/** One object people changed, as the list of the tag has it. */
export function yoursRow(
  t: TFunction,
  change: UntoldChange,
  state: ProjectState | undefined,
  describe?: Describe,
): YoursRow {
  const did = change.removed
    ? t("chat.yours.removed")
    : change.added
      ? t("chat.yours.added")
      : change.who === "undo" || change.who === "redo"
        ? t(`chat.yours.${change.who}${change.of ? "Ai" : ""}`)
        : undefined;
  const about: About = { change, state, describe };
  const known = new Map(change.values.map((value) => [value.path, value]));
  const covered = (field: string) =>
    [...known.keys()].some((path) => path === field || path.startsWith(`${field}.`)) ||
    (field === "order" && known.has("position"));
  const fields =
    change.removed || change.added
      ? []
      : [
          ...change.values.map(({ path, before, after, keys, also }) => {
            const between = betweenWords(t, also);
            const from = keys === undefined ? shown(t, path, before, about) : undefined;
            const to = keys === undefined ? shown(t, path, after, about) : t("chat.yours.keys");
            const of = thingOf(path, about);
            return {
              name: path === "position" ? t("chat.yours.order") : fieldName(t, path, about),
              ...(of !== undefined && { of }),
              // Where a track or a section is among the others reads as words for AI only.
              ...(from !== undefined && path !== "position" && { before: from }),
              ...(to !== undefined && path !== "position" && { after: to }),
              ...(between !== undefined && { between }),
            };
          }),
          ...change.fields
            .filter((field) => !covered(field))
            .map((field) => ({ name: fieldName(t, field, about) })),
          ...(change.lines ? [{ name: t("chat.card.row.lines", change.lines) }] : []),
        ];
  return {
    key: `${change.who}\n${change.kind}\n${change.timeline ?? ""}\n${change.id}`,
    object: objectWords(t, change, state),
    ...(did !== undefined && { did }),
    fields,
  };
}

/** How many fields of an object the line of what others changed names. */
const OTHER_FIELDS = 3;

/** An object that others changed while a task ran, and what of it: "片段「标题」 位置". */
export function otherText(
  t: TFunction,
  change: OtherChange,
  state: ProjectState | undefined,
  describe?: Describe,
): string {
  const object = objectWords(t, change, state);
  const about: About = { change, state, describe };
  const named = namesOf(t, change.fields, about).slice(0, OTHER_FIELDS);
  return named.length > 0 ? `${object} ${named.join("、")}` : object;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The objects a result says in its data, such as those of a conflict: what cannot be read is left out. */
export function objectsIn(data: unknown): readonly Partial<OtherChange>[] {
  return Array.isArray(data)
    ? data.filter((each) => isRecord(each) && typeof each.id === "string" && "kind" in each)
    : [];
}

/**
 * Whose change one of AI came upon, and of what, as the line of the step says: "你刚改了「标题」的
 * 位置，AI 重新看了一眼". Another conversation, the files of the folder and another window by what
 * they are.
 */
export function conflictLine(
  t: TFunction,
  data: unknown,
  state?: ProjectState,
  describe?: Describe,
): string {
  const changes = objectsIn(data) as readonly OtherChange[];
  const [first] = changes;
  if (!first) return t("chat.yours.conflict");
  const who = whoName(t, first);
  const object = first.name ? `「${first.name}」` : t(`chat.kinds.${first.kind}`);
  const values = { who, object, count: changes.length, ...asText };
  if (changes.length > 1) return t("chat.yours.conflictMany", values);
  if (first.removed) return t("chat.yours.conflictRemoved", values);
  const fields = Array.isArray(first.fields) ? first.fields : [];
  return fields.length === 0
    ? t("chat.yours.conflictObject", values)
    : t("chat.yours.conflictField", {
        ...values,
        field: fieldsWords(t, fields, { change: first, state, describe }),
      });
}

/** What people held for so long that AI went on without it: "你还拿着「标题」，AI 先没改". */
export function busyLine(t: TFunction, data: unknown): string {
  const [first] = objectsIn(data);
  const object = first?.name
    ? `「${first.name}」`
    : t(`chat.kinds.${first?.kind ?? "clip"}`, { defaultValue: "" });
  return t("chat.yours.busy", { object, ...asText });
}
