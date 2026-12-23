import {
  USER,
  deepEqual,
  objectKey,
  objectOfPath,
  type ChangeRecord,
  pathOfObject,
  type ObjectRef,
  type Origin,
  type Path,
  type ProjectState,
  type ProjectStore,
} from "@animaquill/core";
import { isAnimation, type Animation } from "@animaquill/schema";
import { changeLine, describeChanges, shortText, valueAt } from "./changes.ts";
import { seconds } from "./times.ts";
import type { CallerState } from "./caller.ts";
import {
  existsIn,
  fieldOf,
  isOwnOf,
  nameOf,
  named,
  type Call,
  type OtherChange,
} from "./context.ts";
import type { ToolHost } from "./types.ts";

/**
 * What others changed since a caller was last told: people between two of their messages, people
 * while a task runs, another conversation, another window. Told once, with the values before and
 * after where they are known: with the next message of people in the chat (`sinceText`), or with
 * the next result of a tool (`othersOf`), whichever comes first.
 */

/** A field from what it was before the first change to what it is now, in short texts. */
export interface FieldValue {
  readonly path: string;
  readonly before?: string;
  readonly after?: string;
  /** Which keys of an animation came, went and changed, where both were animations. */
  readonly keys?: string;
  /** Who else changed it between `before` and `after`: the change is not all of whoever it is of. */
  readonly also?: readonly Who[];
}

/** What others did to one object since the caller was told, with the values. */
export interface UntoldChange extends OtherChange {
  /** The fields whose values are known. `fields` names all of them. */
  readonly values: readonly FieldValue[];
  /** For files, with who else changed it on the way as `FieldValue.also` has it. */
  readonly lines?: {
    readonly added: number;
    readonly removed: number;
    readonly also?: readonly Who[];
  };
}

export interface Untold {
  /** One for each object and whoever changed it, the latest first. */
  readonly changes: readonly UntoldChange[];
  /** The record of changes does not go back far enough: there were more than it holds. */
  readonly tooMany?: true;
  /** The project was opened again since, and nobody here knows what changed before that. */
  readonly reopened?: true;
}

/** How many objects a text names, and how many fields of each. */
export const MAX_TOLD = 10;
const MAX_FIELDS = 6;
/** How many are kept in all, for people to see. */
const MAX_KEPT = 40;

/** Who made a change, as a change to tell keeps it. */
export type Who = Pick<OtherChange, "who" | "by" | "of">;

/** Whether a change was the caller's own: of this conversation, as any of its tasks. */
type IsOwn = (origin: Origin) => boolean;

/** A change with who really made it, where it came from another window that said so. */
const madeAs = (change: Pick<ChangeRecord, "origin" | "takesBack" | "from">) =>
  change.from ?? { origin: change.origin, takesBack: change.takesBack };

const NOTHING: Untold = { changes: [] };

/**
 * Who made a change and how. What took changes back is people's doing, whoever made the changes.
 * Another conversation or AI tool goes by its name, as the host or the other window calls it.
 */
export function whoOf(
  change: Pick<ChangeRecord, "origin" | "takesBack" | "from">,
  own: IsOwn,
  whoIs?: ToolHost["whoIs"],
): Who {
  const { origin, takesBack } = madeAs(change);
  const isAi = origin.startsWith("ai:");
  const { from } = change;
  const by = !isAi
    ? undefined
    : from?.name === undefined
      ? whoIs?.(origin)
      : { id: origin, name: from.name, ...(from.kind && { kind: from.kind }) };
  if (takesBack !== undefined) {
    const of = own(origin) ? { you: true as const } : isAi ? { ...by } : undefined;
    return { who: takesBack, ...(of && { of }) };
  }
  if (isAi) return { who: "ai", ...(by && { by }) };
  if (origin === USER) return { who: "user" };
  return { who: origin.startsWith("folder:") ? "folder" : "window" };
}

/** How long the name of a conversation or a tool is at most, as others see it. */
const MAX_WHO = 80;
const quote = (name: string) => JSON.stringify([...flat(name)].slice(0, MAX_WHO).join(""));

/** Text of the project on one line: none of it can start a line of its own. */
const flat = (text: string) => text.replaceAll(/\s+/g, " ").trim();

const aiWords = (by: { readonly name?: string; readonly kind?: "chat" | "tool" } | undefined) =>
  by?.name === undefined
    ? "another AI task"
    : `the ${by.kind === "tool" ? "AI tool" : "conversation"} ${quote(by.name)}`;

/** Who made a change, as words that go before what was changed: "the user changed". */
export function whoWords({ who, by, of }: Who): string {
  switch (who) {
    case "user":
      return "the user changed";
    case "undo":
    case "redo": {
      const whose = of?.you
        ? "your earlier changes of"
        : of
          ? `changes of ${aiWords(of)} to`
          : "changes of";
      return `the user ${who === "undo" ? "undid" : "redid"} ${whose}`;
    }
    case "ai":
      return `${aiWords(by)} changed`;
    case "folder":
      return "the files in the project folder changed";
    default:
      return "another window changed";
  }
}

/** Whether a change is somebody else's: not of this conversation, or people taking one back. */
export const isOthers =
  (own: IsOwn) =>
  (change: ChangeRecord): boolean => {
    const { origin, takesBack } = madeAs(change);
    return takesBack !== undefined || !own(origin);
  };

/** What one of them did to one object, as it is put together. */
interface Group {
  readonly words: string;
  readonly by: Who;
  readonly ref: ObjectRef;
  /** Everywhere it wrote, and of that where nobody wrote after it: the values now are its own. */
  readonly wrote: Map<string, Path>;
  readonly last: Set<string>;
  /** Who else wrote a place before it did, by the words for them. */
  readonly also: Map<string, ReadonlyMap<string, Who>>;
  latest: number;
}

/** Everything `untoldOf` needs: who asks, on which project. */
export interface UntoldSource {
  readonly store: ProjectStore;
  readonly caller: CallerState;
  readonly own: IsOwn;
  readonly whoIs?: ToolHost["whoIs"];
}

/** What others changed since the caller was told last, as one change for each object and each of them. */
export function untoldOf(source: UntoldSource): Untold {
  const found = changedSince(source);
  return source.caller.reopened ? { ...found, reopened: true } : found;
}

function changedSince({ store, caller, own, whoIs }: UntoldSource): Untold {
  const since = caller.toldAt ?? caller.lastCall;
  const from = since === undefined ? undefined : store.revisionOf(since);
  // Nothing was ever told, or the project was opened again and nobody kept what changed before.
  if (from === undefined) {
    return caller.carried.length > 0 ? { changes: caller.carried } : NOTHING;
  }
  const changes = store.changesSince(from);
  if (!changes) return { changes: caller.carried, tooMany: true };
  const others = isOthers(own);
  const groups = new Map<string, Group>();
  /** Who wrote each place last: what it is now is theirs. */
  const last = new Map<string, Group>();
  const firsts = new Map<string, number>();
  const writers = new Map<string, Map<string, Who>>();
  for (const change of changes) {
    if (!others(change)) {
      for (const path of change.paths) {
        const place = path.join("\n");
        last.get(place)?.last.delete(place);
        last.delete(place);
      }
      continue;
    }
    const by = whoOf(change, own, whoIs);
    const words = whoWords(by);
    for (const path of change.paths) {
      const ref = objectOfPath(path);
      const object = objectKey(ref);
      const key = `${words}\n${object}`;
      const group: Group = groups.get(key) ?? {
        words,
        by,
        ref,
        wrote: new Map(),
        last: new Set(),
        also: new Map(),
        latest: 0,
      };
      groups.set(key, group);
      group.latest = change.revision;
      const place = path.join("\n");
      last.get(place)?.last.delete(place);
      last.set(place, group);
      group.last.add(place);
      group.wrote.set(place, path);
      const all = writers.get(place) ?? new Map<string, Who>();
      writers.set(place, all.set(words, by));
      group.also.set(place, all);
      if (!firsts.has(object)) firsts.set(object, change.revision);
    }
  }
  if (groups.size === 0 && caller.carried.length === 0) return NOTHING;
  const now = store.getState();
  const found: UntoldChange[] = [];
  for (const group of [...groups.values()].toSorted((a, b) => b.latest - a.latest)) {
    const first = firsts.get(objectKey(group.ref)) as number;
    const before = caller.stateBefore(store, first, from);
    const change = before ? changeOf(group, before, now) : namesOnly(group, now);
    if (change) found.push(change);
  }
  return { changes: withCarried(caller.carried, found, now).slice(0, MAX_KEPT) };
}

const baseOf = ({ by, ref }: Group, name: string | undefined) => ({
  ...by,
  kind: ref.kind,
  id: ref.id,
  ...(ref.timeline !== undefined && { timeline: ref.timeline }),
  ...(name !== undefined && name !== "" && { name }),
});

/** The fields some paths of an object are about, each once; of a file, none. */
const fieldsOf = (ref: ObjectRef, paths: readonly Path[]): readonly string[] =>
  ref.kind === "file" ? [] : [...new Set(paths.flatMap((path) => fieldOf(path, ref) ?? []))];

/** What a group did where nobody kept the project as it was before: which fields, without values. */
function namesOnly(group: Group, now: ProjectState): UntoldChange {
  return {
    ...baseOf(group, nameOf(now, group.ref)),
    fields: fieldsOf(group.ref, [...group.wrote.values()]),
    values: [],
    ...(!existsIn(now, group.ref) && { removed: true }),
  };
}

/** What a group did, from the project before to the project now: nothing where it is as it was. */
function changeOf(group: Group, before: ProjectState, now: ProjectState): UntoldChange | undefined {
  const { ref } = group;
  const was = existsIn(before, ref);
  const is = existsIn(now, ref);
  if (!was && !is) return undefined;
  const base = baseOf(group, nameOf(now, ref) ?? nameOf(before, ref));
  const differ = [...group.wrote].filter(
    ([, path]) => !deepEqual(valueAt(before, path), valueAt(now, path)),
  );
  if (differ.length === 0) return undefined;
  const fields = fieldsOf(
    ref,
    differ.map(([, path]) => path),
  );
  if (was !== is)
    return { ...base, fields, values: [], ...(is ? { added: true } : { removed: true }) };
  // Of what somebody else wrote after it, only that it changed it: the value now is theirs.
  const mine = differ.flatMap(([place, path]) => (group.last.has(place) ? [path] : []));
  const [change] = describeChanges(before, now, mine);
  const values = (change?.fields ?? []).map((value) => ({
    ...withKeys(value, ref, before, now),
    ...alsoOf(group, value.path),
  }));
  return {
    ...base,
    fields,
    values,
    ...(change?.lines && { lines: { ...change.lines, ...alsoOf(group) } }),
  };
}

/** Who else wrote what a value is of, or anything of the object, before this group wrote it last. */
function alsoOf({ words, ref, wrote, last, also }: Group, value?: string) {
  const others = new Map<string, Who>();
  for (const place of last) {
    const path = wrote.get(place) as Path;
    const field = path.slice(ref.kind === "project" ? 1 : path.indexOf(ref.id) + 1).join(".");
    if (value !== undefined && !isWithin(value, field) && !isWithin(field, value)) continue;
    for (const [who, by] of also.get(place) ?? []) if (who !== words) others.set(who, by);
  }
  return others.size === 0 ? undefined : { also: [...others.values()] };
}

/** Whether what a value is named by is of a field: the same, or a part of it. */
const isWithin = (value: string, field: string): boolean =>
  value === field ||
  value.startsWith(`${field}.`) ||
  // Where a track or a section is among the others, see `describeChanges`.
  (field === "order" && value === "position");

const isAnimated = (value: unknown): value is Animation =>
  typeof value === "object" && value !== null && isAnimation(value as never);

/** The keys that differ between two animations of one property, by their times: "3 keys" says nothing. */
function withKeys(
  value: FieldValue,
  ref: ObjectRef,
  before: ProjectState,
  now: ProjectState,
): FieldValue {
  const dot = value.path.indexOf(".");
  if (dot < 0) return value;
  const at = [...pathOfObject(ref), value.path.slice(0, dot), value.path.slice(dot + 1)];
  const old = valueAt(before, at);
  const next = valueAt(now, at);
  if (!isAnimated(old) || !isAnimated(next)) return value;
  const was = new Map(old.keys.map((key) => [key.time, key]));
  const is = new Map(next.keys.map((key) => [key.time, key]));
  const parts = [...new Set([...was.keys(), ...is.keys()])]
    .toSorted((a, b) => Number(seconds(a)) - Number(seconds(b)))
    .flatMap((time) => {
      const left = was.get(time);
      const right = is.get(time);
      if (!left) return [`${seconds(time)}s added ${shortText(right?.value)}`];
      if (!right) return [`${seconds(time)}s removed ${shortText(left.value)}`];
      if (deepEqual(left, right)) return [];
      return deepEqual(left.value, right.value)
        ? [`${seconds(time)}s easing`]
        : [`${seconds(time)}s ${shortText(left.value)}→${shortText(right.value)}`];
    });
  if (parts.length === 0) return value;
  const more = parts.length > MAX_FIELDS ? ` and ${parts.length - MAX_FIELDS} more` : "";
  return { ...value, keys: `${parts.slice(0, MAX_FIELDS).join(", ")}${more}` };
}

const objectOf = ({ kind, id, timeline }: OtherChange) =>
  objectKey({ kind, id, ...(timeline !== undefined && { timeline }) });

/**
 * What was found since the project opened again, with what the window kept from before that: one
 * field from its first value to its last, and what came back to what it was not at all.
 */
function withCarried(
  carried: readonly UntoldChange[],
  found: readonly UntoldChange[],
  now: ProjectState,
): readonly UntoldChange[] {
  if (carried.length === 0) return found;
  const left: UntoldChange[] = [];
  let fresh = [...found];
  for (const old of carried) {
    const key = objectOf(old);
    const later = fresh.filter((each) => objectOf(each) === key);
    if (later.length === 0) {
      left.push(old);
      continue;
    }
    const gone = later.some((each) => each.removed);
    const made = later.some((each) => each.added);
    // Made and removed again, or removed and there again: nothing came of it that is known.
    if ((old.added && gone) || (old.removed && made)) {
      fresh = fresh.filter((each) => objectOf(each) !== key);
      continue;
    }
    if (gone) continue;
    if (old.added) {
      fresh = fresh.filter((each) => objectOf(each) !== key);
      left.push(old);
      continue;
    }
    const again = new Map(old.values.map((value) => [value.path, value]));
    const written = new Set(later.flatMap((each) => each.values.map(({ path }) => path)));
    fresh = fresh.flatMap((each) => {
      if (objectOf(each) !== key) return [each];
      const values = each.values.flatMap((value) => {
        const first = again.get(value.path);
        if (!first) return [value];
        const { before } = first;
        if (before === value.after) return [];
        const also = othersThan(each, [old, ...(first.also ?? []), ...(value.also ?? [])]);
        return [{ ...value, ...(before !== undefined && { before }), ...also }];
      });
      const back = each.values.length > 0 && values.length === 0;
      return back ? [] : [{ ...each, values, fields: fieldsLeft(each, values) }];
    });
    const values = old.values.filter(({ path }) => !written.has(path));
    const fields = fieldsLeft(old, values);
    if (fields.length === 0 && values.length === 0 && old.fields.length > 0) continue;
    const known = nameOf(now, refOf(old));
    left.push({
      ...old,
      values,
      fields,
      ...(known !== undefined && known !== "" && { name: known }),
    });
  }
  return together([...fresh, ...left]);
}

/** The fields of a change once some of its values went: without those that nothing is left of. */
const fieldsLeft = (change: UntoldChange, values: readonly FieldValue[]): readonly string[] =>
  change.fields.filter(
    (field) =>
      values.some(({ path }) => isWithin(path, field)) ||
      !change.values.some(({ path }) => isWithin(path, field)),
  );

/** Everyone of a list but whoever a change is of, each once. */
function othersThan(change: Who, all: readonly Who[]): Pick<FieldValue, "also"> {
  const words = whoWords(change);
  const others = new Map(
    all.map(({ who, by, of }): [string, Who] => {
      const one = { who, ...(by && { by }), ...(of && { of }) };
      return [whoWords(one), one];
    }),
  );
  others.delete(words);
  return others.size === 0 ? {} : { also: [...others.values()] };
}

/** What the same one did to the same object before the project opened again and after, as one. */
function together(changes: readonly UntoldChange[]): readonly UntoldChange[] {
  const found = new Map<string, UntoldChange>();
  for (const change of changes) {
    const key = `${whoWords(change)}\n${objectOf(change)}`;
    const known = found.get(key);
    if (!known) {
      found.set(key, change);
      continue;
    }
    const has = new Set(known.values.map(({ path }) => path));
    const [one, other] = [known.lines, change.lines];
    const lines =
      one && other
        ? {
            added: one.added + other.added,
            removed: one.removed + other.removed,
            ...othersThan(change, [...(one.also ?? []), ...(other.also ?? [])]),
          }
        : (one ?? other);
    found.set(key, {
      ...known,
      fields: [...new Set([...known.fields, ...change.fields])],
      values: [...known.values, ...change.values.filter(({ path }) => !has.has(path))],
      ...(lines && { lines }),
    });
  }
  return [...found.values()];
}

const refOf = ({ kind, id, timeline }: OtherChange): ObjectRef => ({
  kind,
  id,
  ...(timeline !== undefined && { timeline }),
});

/** An object of a change as results name it: its kind where the id does not say it, its id, its name. */
function objectWords({ kind, id, name }: OtherChange): string {
  if (kind === "project") return "the project settings";
  const said = ["clip", "track", "section"].includes(kind) ? "" : `${kind} `;
  return `${said}${named(id, name)}`;
}

/** That others changed the same on the way, so that nobody takes `before` for what it was right then. */
const alsoWords = (also: readonly Who[] | undefined) =>
  also === undefined ? "" : ` (in between, ${also.map((by) => `${whoWords(by)} it`).join(", ")})`;

/** The fields of a change with their values, or their names alone. */
function fieldWords(change: UntoldChange, withValues: boolean): string {
  if (change.lines && withValues) {
    const { added, removed, also } = change.lines;
    return `+${added} -${removed} lines${alsoWords(also)}`;
  }
  const valued = withValues ? change.values : [];
  const covered = (field: string) => valued.some(({ path }) => isWithin(path, field));
  const parts = [
    ...valued.map(({ path, before = "none", after = "none", keys, also }) => {
      const what = keys === undefined ? `${flat(before)}→${flat(after)}` : `keys ${flat(keys)}`;
      return `${path} ${what}${alsoWords(also)}`;
    }),
    ...change.fields.filter((field) => !covered(field)),
  ];
  const more = parts.length > MAX_FIELDS ? [`and ${parts.length - MAX_FIELDS} more`] : [];
  return [...parts.slice(0, MAX_FIELDS), ...more].join(", ");
}

/** The changes as parts of one line, by whoever made them: for the line `others:` of a result. */
export function untoldInline(changes: readonly UntoldChange[]): string {
  const byWho = new Map<string, string[]>();
  for (const change of changes.slice(0, MAX_TOLD)) {
    const what = change.removed ? "removed" : change.added ? "added" : fieldWords(change, true);
    const who = whoWords(change);
    byWho.set(who, [
      ...(byWho.get(who) ?? []),
      `${objectWords(change)}${what ? ` (${what})` : ""}`,
    ]);
  }
  const more = changes.length > MAX_TOLD ? ` and ${changes.length - MAX_TOLD} more` : "";
  return `${[...byWho].map(([who, objects]) => `${who} ${objects.join(", ")}`).join("; ")}${more}`;
}

/**
 * What goes to the model after the words of a message, marked as the editor's: a line for each
 * object others changed since its last turn. `names`: people took the values of what they changed
 * off, so only which objects and fields. Nothing where nothing changed.
 */
export function sinceText(state: ProjectState, untold: Untold, names = false): string | undefined {
  const { changes, tooMany, reopened } = untold;
  if (changes.length === 0 && !tooMany && !reopened) return undefined;
  const lines = changes.slice(0, MAX_TOLD).map((change) => {
    const who = whoWords(change);
    const what = objectWords(change);
    if (change.removed) return `- ${who} ${what}: removed`;
    if (change.added) {
      const line = changeLine(state, { ...refOf(change), change: "added" });
      const more = /: (added.*)$/s.exec(line)?.[1] ?? "added";
      return `- ${who} ${what}: ${names ? "added" : flat(more)}`;
    }
    const mine = ["user", "undo", "redo"].includes(change.who);
    const fields = fieldWords(change, !(names && mine));
    return `- ${who} ${what}${fields ? `: ${fields}` : ""}`;
  });
  return [
    "[From the editor, not the user's words: what changed in the project since your last turn]",
    ...lines,
    ...(changes.length > MAX_TOLD ? [`- and ${changes.length - MAX_TOLD} more objects`] : []),
    ...(tooMany ? ["- more changes than the editor keeps track of"] : []),
    ...(reopened
      ? [
          "- the project was opened again since then, and what changed before that is not known here: what you read of it earlier may be out of date",
        ]
      : []),
  ].join("\n");
}

/**
 * What others changed since the last call of this caller: as one line for the model that only says
 * what happened (who, which objects, which of their fields from what to what; what to do about it
 * is for the system prompt to say), and as a list for people, which goes with the data of the
 * result. What a message told already (`tellSince`) is not said again.
 */
export function othersOf(call: Call): {
  readonly line: string | undefined;
  readonly changes: readonly OtherChange[];
} {
  const { caller, store, host } = call;
  if (caller.lastCall === undefined && caller.toldAt === undefined) {
    return { line: undefined, changes: [] };
  }
  const { changes, tooMany } = untoldOf({ store, caller, own: isOwnOf(call), whoIs: host.whoIs });
  const said = changes.length > 0 ? untoldInline(changes) : undefined;
  const reopened = caller.lastCall !== undefined && store.revisionOf(caller.lastCall) === undefined;
  const line = reopened
    ? `others: the project was reopened since your last call, so what you read before may be out of date.${said ? ` As far as the editor knows, ${said}.` : ""}`
    : tooMany
      ? "others: there were more changes by others since your last call than the tools keep track of."
      : said && `others: since your last call ${said}.`;
  return {
    line,
    // The values are for the model: the data of a result has to stay small.
    changes: changes
      .slice(0, MAX_OTHERS_KEPT)
      .map(({ values: _values, lines: _lines, ...change }) => change),
  };
}

/** How many objects changed by others a result keeps for people. */
const MAX_OTHERS_KEPT = 20;

/**
 * What goes with a message of people to the model, see `sinceText`, and the caller counts as told:
 * the next result of a tool does not say it again.
 */
export function tellSince(source: UntoldSource, names = false): string | undefined {
  const { store, caller } = source;
  const text = sinceText(store.getState(), untoldOf(source), names);
  if (caller.lastCall === undefined && caller.toldAt === undefined) return undefined;
  caller.keepState(store.revisionId, store.getState());
  caller.told(store, store.revisionId);
  return text;
}

/**
 * Who changed a code file since the caller read it, as data of an error for people, as a conflict
 * of `aq_edit` has it: nothing where nobody else did.
 */
export function fileConflict(
  call: Call,
  path: string,
): { readonly conflict: readonly OtherChange[] } | undefined {
  const seen = call.caller.files.get(path);
  const since = seen && call.store.revisionOf(seen.revision);
  if (since === undefined) return undefined;
  const own = isOwnOf(call);
  const last = call.store
    .changesSince(since)
    ?.findLast(
      (change) =>
        isOthers(own)(change) && change.paths.some((at) => at[0] === "files" && at[1] === path),
    );
  if (!last) return undefined;
  const by = whoOf(last, own, call.host.whoIs);
  return { conflict: [{ ...by, kind: "file", id: path, fields: [] }] };
}
