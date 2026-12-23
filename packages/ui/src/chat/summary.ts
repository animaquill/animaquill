import type { ChatEntry, ToolEntry } from "@animaquill/agent";
import {
  objectKey,
  objectOfPath,
  pathOfObject,
  type ObjectKind,
  type Patch,
  type Path,
} from "@animaquill/core";
import { WRITE_TOOLS, shortText, type OtherChange } from "@animaquill/tools";
import { pathOfField, refOf, rowsOf } from "./change-rows.ts";

/** What a turn did to one object, as the tools tell it (`ObjectChange` of `@animaquill/tools`). */
export interface TurnChange {
  readonly key: string;
  readonly kind: ObjectKind;
  readonly id: string;
  readonly timeline?: string;
  readonly name?: string;
  readonly change: "added" | "removed" | "changed";
  readonly fields: readonly {
    readonly path: string;
    readonly before?: string;
    readonly after?: string;
  }[];
  readonly lines?: { readonly added: number; readonly removed: number };
  /** For a new clip that is a piece of one that was there: that clip, which got cut. */
  readonly cutFrom?: string;
}

/** What one task did: the changes of all its tools as one, and what AI said each batch does. */
export interface TurnSummary {
  readonly changes: readonly TurnChange[];
  /** The `summary` AI gave each batch, in order. */
  readonly said: readonly string[];
  /** Whether the tools of this task told what they changed: older ones did not. */
  readonly told: boolean;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const keyOf = (kind: string, id: string, timeline: unknown) =>
  typeof timeline === "string" ? `${kind}\n${timeline}\n${id}` : `${kind}\n${id}`;

interface Building {
  kind: ObjectKind;
  id: string;
  timeline?: string;
  name?: string;
  change: TurnChange["change"];
  fields: Map<string, { before?: string; after?: string }>;
  lines?: { added: number; removed: number };
  cutFrom?: string;
  /** It was not there before the turn. */
  new: boolean;
}

/**
 * What one task changed, from what its tools said: each field from what it was before the first
 * change of the turn to what it is after the last one, and an object that the turn made and took
 * away again not at all. Dry runs changed nothing.
 */
export function summaryOf(entries: readonly ChatEntry[]): TurnSummary {
  const objects = new Map<string, Building>();
  const said: string[] = [];
  let told = false;
  for (const entry of entries) {
    if (entry.role !== "tool" || !entry.ok || !WRITE_TOOLS.has(entry.name)) continue;
    const data = (entry as ToolEntry).data;
    if (!isRecord(data) || data.dryRun === true || !Array.isArray(data.changes)) continue;
    told = true;
    if (typeof data.summary === "string" && data.summary.trim() !== "")
      said.push(data.summary.trim());
    for (const raw of data.changes) {
      if (!isRecord(raw) || typeof raw.kind !== "string" || typeof raw.id !== "string") continue;
      const change = raw.change;
      if (change !== "added" && change !== "removed" && change !== "changed") continue;
      const key = keyOf(raw.kind, raw.id, raw.timeline);
      const known = objects.get(key);
      const object: Building = known ?? {
        kind: raw.kind as ObjectKind,
        id: raw.id,
        ...(typeof raw.timeline === "string" && { timeline: raw.timeline }),
        change,
        fields: new Map(),
        new: change === "added",
      };
      objects.set(key, object);
      if (typeof raw.name === "string") object.name = raw.name;
      if (typeof raw.cutFrom === "string") object.cutFrom = raw.cutFrom;
      // Made in this turn stays made, and what is there again after it went was only changed.
      if (known)
        object.change = change === "removed" ? "removed" : object.new ? "added" : "changed";
      for (const field of Array.isArray(raw.fields) ? raw.fields : []) {
        if (!isRecord(field) || typeof field.path !== "string") continue;
        const before = typeof field.before === "string" ? field.before : undefined;
        const after = typeof field.after === "string" ? field.after : undefined;
        const kept = object.fields.get(field.path);
        // The value before the turn is what the first change found.
        const first = kept ? kept.before : before;
        object.fields.set(field.path, {
          ...(first !== undefined && { before: first }),
          ...(after !== undefined && { after }),
        });
      }
      if (isRecord(raw.lines)) {
        const added = Number(raw.lines.added) || 0;
        const removed = Number(raw.lines.removed) || 0;
        object.lines = {
          added: (object.lines?.added ?? 0) + added,
          removed: (object.lines?.removed ?? 0) + removed,
        };
      }
    }
  }
  const changes: TurnChange[] = [];
  for (const [key, object] of objects) {
    if (object.new && object.change === "removed") continue;
    changes.push({
      key,
      kind: object.kind,
      id: object.id,
      ...(object.timeline !== undefined && { timeline: object.timeline }),
      ...(object.name !== undefined && { name: object.name }),
      change: object.change,
      fields: [...object.fields].map(([path, values]) => ({ path, ...values })),
      ...(object.lines && { lines: object.lines }),
      ...(object.cutFrom !== undefined && { cutFrom: object.cutFrom }),
    });
  }
  return { changes, said, told };
}

/** An object that people or others changed while a task ran, as the tools told AI of it. */
export interface OtherRow {
  readonly key: string;
  readonly change: OtherChange;
  /** AI changed the same fields of it after it heard: what people did is not what is there now. */
  readonly overwritten: boolean;
}

/** What others changed while a task ran: people in this window, and anywhere else. */
export interface OthersOfTurn {
  readonly mine: readonly OtherRow[];
  readonly elsewhere: readonly OtherRow[];
}

const MINE = new Set(["user", "undo", "redo"]);

const isOther = (value: unknown): value is OtherChange =>
  isRecord(value) &&
  typeof value.who === "string" &&
  typeof value.kind === "string" &&
  typeof value.id === "string" &&
  Array.isArray(value.fields);

/** Whether two fields of an object meet: the same, or one under the other. */
const meets = (a: string, b: string) => a === b || a.startsWith(`${b}.`) || b.startsWith(`${a}.`);

/**
 * What others changed while a task ran, from what its tools told AI (`others` of their data), and
 * whether a later change of AI in the task wrote the same fields again. Each object once, as last
 * told.
 */
export function othersOfTurn(entries: readonly ChatEntry[]): OthersOfTurn {
  const rows = new Map<string, { change: OtherChange; at: number }>();
  const tools = entries.filter((entry): entry is ToolEntry => entry.role === "tool");
  tools.forEach((entry, index) => {
    const others = entry.data?.others;
    if (!Array.isArray(others)) return;
    for (const change of others.filter(isOther)) {
      const key = keyOf(change.kind, change.id, change.timeline);
      const known = rows.get(key);
      const fields = [...new Set([...(known?.change.fields ?? []), ...change.fields])];
      rows.set(key, { change: { ...change, fields }, at: index });
    }
  });
  const mine: OtherRow[] = [];
  const elsewhere: OtherRow[] = [];
  for (const [key, { change, at }] of rows) {
    const later = summaryOf(tools.slice(at + 1));
    const again = later.changes.find((each) => each.key === key);
    const overwritten =
      again !== undefined &&
      (again.change === "removed" ||
        change.fields.length === 0 ||
        again.fields.some(({ path }) => change.fields.some((field) => meets(path, field))));
    (MINE.has(change.who) ? mine : elsewhere).push({ key, change, overwritten });
  }
  return { mine, elsewhere };
}

/**
 * What is known of the project as a task left it: a check or a look says something only of what was
 * there as it ran, so a change after it takes that away again.
 */
export type CheckOfTurn =
  /** Nobody checked, and no code changed that could have anything wrong as it runs. */
  | { readonly state: "none" }
  /** Code changed and did not run since. */
  | { readonly state: "not-run" }
  /** All the code that changed ran without an error, for frames nobody measured, as a part of one. */
  | { readonly state: "ran" }
  /** Something else changed after the last check. */
  | { readonly state: "changed-since" }
  /** `aq_check_run` ran after the last change. */
  | {
      readonly state: "checked";
      readonly problems: number;
      /** How many scenes and sounds it was to run and did not, and how many others never ran here. */
      readonly notRun: number;
      readonly neverRan: number;
      /** Some of what did not run is code this task changed. */
      readonly pending: boolean;
    }
  /** Only frames were looked at after the last change; `pending` as above. */
  | { readonly state: "looked"; readonly problems: number; readonly pending: boolean };

/** How the problems of the project changed with a task, and what its last check found. */
export interface ProblemsOfTurn {
  readonly added: number;
  readonly resolved: number;
  readonly check: CheckOfTurn;
}

const count = (value: unknown) => (typeof value === "number" ? value : 0);

/** Files with code that runs, by their path: those of scenes and sounds, and what they share. */
const RUNS = /^(scenes|sounds|code)\//;

export function problemsOfTurn(entries: readonly ChatEntry[]): ProblemsOfTurn {
  let added = 0;
  let resolved = 0;
  let check: CheckOfTurn = { state: "none" };
  /** The code the task changed that did not run since, as far as its tools told. */
  let pending: readonly string[] = [];
  const stillPending = (unrun: unknown) =>
    Array.isArray(unrun) ? pending.filter((path) => unrun.includes(path)) : pending;
  for (const entry of entries) {
    if (entry.role !== "tool") continue;
    const { data } = entry;
    // A look that gave no picture still tells what the code did wrong.
    const look = isRecord(data?.look) ? data.look : undefined;
    if (look) {
      const found = Array.isArray(look.found) ? look.found.length : undefined;
      if (found === undefined) continue;
      pending = stillPending(look.unrun);
      const isPending = pending.length > 0;
      if (found > 0) check = { state: "looked", problems: found, pending: isPending };
      // A look says less than the check there may be, and nothing of what it did not run or measure.
      else if (!entry.ok || check.state === "checked" || isPending) continue;
      else if (!isRecord(look.region)) check = { state: "looked", problems: 0, pending: false };
      else if (check.state === "not-run") check = { state: "ran" };
      continue;
    }
    if (!entry.ok) continue;
    const problems = data?.problems;
    if (entry.name === "aq_check_run") {
      // One that looked at the format alone, or of a version that ran no code, tells nothing of it.
      if (!Array.isArray(problems) || (!isRecord(data?.ran) && problems.length === 0)) continue;
      pending = stillPending(data?.unrun);
      check = {
        state: "checked",
        // All there are, where the call asked for some of them only.
        problems: typeof data?.total === "number" ? data.total : problems.length,
        notRun: count(data?.notRun),
        neverRan: count(data?.neverRan),
        pending: pending.length > 0,
      };
      continue;
    }
    if (isRecord(problems)) {
      added += count(problems.added);
      resolved += count(problems.resolved);
    }
    const changes = Array.isArray(data?.changes) && data.dryRun !== true ? data.changes : [];
    if (changes.length === 0) continue;
    const code = changes.flatMap((change) =>
      isRecord(change) && change.kind === "file" && RUNS.test(String(change.id))
        ? [String(change.id)]
        : [],
    );
    if (code.length > 0) {
      pending = [...new Set([...pending, ...code])];
      check = { state: "not-run" };
    } else if (check.state === "checked" || check.state === "looked" || check.state === "ran")
      check = { state: "changed-since" };
  }
  return { added, resolved, check };
}

/** What a turn says of its check, as the key of the words and their numbers; none where there is nothing. */
export function checkWords(check: CheckOfTurn):
  | {
      readonly key: string;
      readonly values?: Readonly<Record<string, number>>;
      /** Whether that is good news: only what ran and has nothing wrong. */
      readonly good: boolean;
    }
  | undefined {
  switch (check.state) {
    case "none":
      return undefined;
    case "not-run":
      return { key: "notRun", good: false };
    case "ran":
      return { key: "ran", good: false };
    case "changed-since":
      return { key: "changedSince", good: false };
    case "looked":
      if (check.problems === 0)
        return check.pending ? { key: "notRun", good: false } : { key: "lookedNone", good: true };
      return {
        key: check.pending ? "lookedNotYet" : "lookedFound",
        values: { count: check.problems },
        good: false,
      };
    case "checked": {
      const { problems, notRun, neverRan, pending } = check;
      if (problems > 0 && notRun > 0)
        return { key: "checkedPartly", values: { count: problems, notRun }, good: false };
      if (problems > 0 && pending)
        return { key: "checkedNotYet", values: { count: problems }, good: false };
      if (problems > 0) return { key: "checked", values: { count: problems }, good: false };
      if (notRun > 0) return { key: "checkedNotRun", values: { count: notRun }, good: false };
      if (pending) return { key: "notRun", good: false };
      if (neverRan > 0) return { key: "checkedNeverRan", values: { count: neverRan }, good: true };
      return { key: "checkedNone", good: true };
    }
  }
}

/**
 * How many more problems there are than before the turn, or fewer (below zero): what its changes made
 * and mended on the way is no news. Nothing where a check found nothing, which says it all.
 */
export const problemsLeft = ({ added, resolved, check }: ProblemsOfTurn): number =>
  checkWords(check)?.good === true ? 0 : added - resolved;

/**
 * The rows of the card of a turn that are about these places, by their key, see `rowsOf`: so that
 * what goes back and the card count the same way.
 */
export function rowsAt(changes: readonly TurnChange[], paths: readonly Path[]): readonly string[] {
  const objects = new Set(paths.map((path) => objectKey(objectOfPath(path))));
  return rowsOf(changes)
    .filter((row) => [row.change, ...row.pieces].some((change) => objects.has(objectKey(change))))
    .map(({ key }) => key);
}

/**
 * How many places a turn changed, as its card says "改了 N 处". With `paths`, only the places among
 * them, as what taking it back writes. A turn whose tools said nothing of what they changed counts
 * the objects of the paths.
 */
export function placesOf(summary: TurnSummary, paths?: readonly Path[]): number {
  if (!paths) return rowsOf(summary.changes).length;
  if (summary.told) return rowsAt(summary.changes, paths).length;
  return new Set(paths.map((path) => objectKey(objectOfPath(path)))).size;
}

/**
 * What AI said of the batch of commands that wrote this, in its own words, for people to know which
 * one an undo is about. Undefined where it said nothing. Several batches can have written the same
 * places: it is the one that left what is written here, and of two alike the last.
 */
export function saidOf(
  entries: readonly ChatEntry[],
  written: readonly Patch[],
): string | undefined {
  const objects = new Set(written.map(({ path }) => objectKey(objectOfPath(path))));
  const left = new Map(written.map((patch) => [patch.path.join("\n"), patch]));
  let best: { readonly said: string | undefined; readonly score: number } | undefined;
  for (const entry of entries) {
    const { changes, said, told } = summaryOf([entry]);
    if (!told || changes.length === 0) continue;
    if (!changes.every((change) => objects.has(objectKey(change)))) continue;
    let score = 0;
    for (const change of changes) {
      const at = pathOfObject(refOf(change));
      for (const { path, after } of change.fields) {
        const patch = left.get(pathOfField(at, path).join("\n"));
        if (!patch) continue;
        const value = patch.op === "delete" ? undefined : patch.value;
        score += shortText(value, path) === (after ?? "none") ? 1 : -1;
      }
    }
    if (!best || score >= best.score) best = { said: said[0], score };
  }
  return best?.said;
}
