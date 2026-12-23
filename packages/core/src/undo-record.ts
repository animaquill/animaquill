import type { ClipFact } from "./draft.ts";
import type { Origin } from "./origin.ts";
import type { Patch } from "./patch.ts";
import type { Path } from "./structure.ts";
import type { Mark } from "./undo-marks.ts";
import type { NoteMove } from "./note-moves.ts";

/**
 * Who wrote what at a path, as `Written`, with each write by a name that stays the same when it is
 * saved and read again. Null is nobody: the project was opened like that.
 */
export interface SavedWritten {
  readonly by: string | null;
  readonly below?: readonly (readonly [string, SavedWritten])[];
}

/** One step of a change, and how to take it back, see `Step`. */
export interface SavedStep {
  readonly patch: Patch;
  readonly inverse: Patch;
  readonly replaced: SavedWritten;
  readonly left: SavedWritten;
  /** What the store said was written at the path of the step when this was saved. */
  readonly now: SavedWritten;
  /**
   * The same number for the steps of a record that only go back together, see `Draft.together`. Not
   * there for one that goes on its own, nor in records from before anybody kept this.
   */
  readonly bond?: number;
}

export interface SavedEntry {
  readonly steps: readonly SavedStep[];
  readonly facts: readonly ClipFact[] | null;
  /** When it was made, see `UndoEntry.made`. Records saved before 2026-11-16 do not say. */
  readonly made?: number;
  readonly danglingBefore: readonly string[];
  readonly danglingAfter: readonly string[];
  /** The clips that were past the end when this was taken back, see `UndoEntry.outside`. */
  readonly outside?: readonly string[];
  /** For each step which others it goes back with, see `UndoEntry.parts`. Not there: with all. */
  readonly parts?: readonly number[];
  /** Which notes went along, see `NoteMove`. Records saved before 2026-12-23 do not say. */
  readonly moves?: readonly SavedMove[];
}

export interface SavedMove extends Omit<NoteMove, "mark"> {
  readonly mark: SavedWritten;
  /** Who had said what the note points at when this was saved: no step is there to tell. */
  readonly now: SavedWritten;
}

/**
 * What it takes to take back, or do again, everything that came from one origin, as an AI task or a
 * batch of files, after the project was closed and opened again: `ProjectStore.saveUndo` and
 * `restoreUndo`. A person's own steps can be saved the same way, which nothing does yet.
 *
 * The store knows which write the document holds where only while it is open (`Written`). What it
 * knew is saved with each step (`now`), together with marks of what the document held at those
 * places (`Mark`). Opened again, what still has its mark is as it was when this was saved; where
 * something else was written since, the mark is different, and that place counts as written by
 * somebody else, as it would have in the store that saved this.
 */
export interface UndoRecord {
  readonly format: typeof UNDO_FORMAT;
  readonly origin: Origin;
  /**
   * When it was saved, in milliseconds since 1970, and always later than every record the store
   * that saved it knew: what a later record knew of a place counts over what an earlier one did.
   */
  readonly at: number;
  readonly done: readonly SavedEntry[];
  readonly undone: readonly SavedEntry[];
  /**
   * What is in neither any more and can still go back or be done again in parts, see
   * `UndoLog.aside`. An editor from before parts leaves it out, and reads the rest as always.
   */
  readonly aside?: {
    readonly done: readonly SavedEntry[];
    readonly undone: readonly SavedEntry[];
  };
  /** The places the steps are about, and their marks when this was saved. */
  readonly marks: readonly (readonly [Path, Mark])[];
  /** Which document this is about: a project that was made again from its files is another one. */
  readonly doc: {
    readonly manifest: Mark;
    /**
     * The version of the format of projects the steps were written in, see `CURRENT_FORMAT_VERSION`:
     * a step of an older one would put back a value in a shape the project no longer has.
     */
    readonly formatVersion: number;
  };
}

export const UNDO_FORMAT = 1;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isStrings = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

/** A path, never one that means something to every object, whatever wrote it down. */
const isPath = (value: unknown): value is readonly string[] =>
  isStrings(value) && value.length > 0 && !value.includes("__proto__");

function isPatch(value: unknown): value is Patch {
  if (!isObject(value) || !isPath(value.path)) return false;
  if (value.op === "delete") return true;
  if (value.op === "text") return typeof value.value === "string";
  return value.op === "set" && "value" in value;
}

function isWritten(value: unknown, depth = 0): value is SavedWritten {
  if (!isObject(value) || depth > 64) return false;
  if (value.by !== null && typeof value.by !== "string") return false;
  if (value.below === undefined) return true;
  return (
    Array.isArray(value.below) &&
    value.below.every(
      (pair: unknown) =>
        Array.isArray(pair) &&
        pair.length === 2 &&
        typeof pair[0] === "string" &&
        pair[0] !== "__proto__" &&
        isWritten(pair[1], depth + 1),
    )
  );
}

const isStep = (value: unknown): value is SavedStep =>
  isObject(value) &&
  isPatch(value.patch) &&
  isPatch(value.inverse) &&
  isWritten(value.replaced) &&
  isWritten(value.left) &&
  isWritten(value.now) &&
  (value.bond === undefined || Number.isInteger(value.bond));

const isPosition = (value: unknown): boolean =>
  isObject(value) &&
  typeof value.time === "string" &&
  (value.end === undefined || typeof value.end === "string") &&
  (value.targets === undefined ||
    (Array.isArray(value.targets) &&
      value.targets.every((target) => isObject(target) && typeof target.clip === "string")));

const isMove = (value: unknown): value is SavedMove =>
  isObject(value) &&
  typeof value.note === "string" &&
  typeof value.timeline === "string" &&
  isPosition(value.from) &&
  isPosition(value.to) &&
  isWritten(value.mark) &&
  isWritten(value.now);

const isEntry = (value: unknown): value is SavedEntry =>
  isObject(value) &&
  Array.isArray(value.steps) &&
  value.steps.every(isStep) &&
  (value.facts === null || Array.isArray(value.facts)) &&
  (value.made === undefined || Number.isFinite(value.made)) &&
  isStrings(value.danglingBefore) &&
  isStrings(value.danglingAfter) &&
  (value.outside === undefined || isStrings(value.outside)) &&
  (value.moves === undefined || (Array.isArray(value.moves) && value.moves.every(isMove))) &&
  (value.parts === undefined ||
    (Array.isArray(value.parts) &&
      value.parts.length === value.steps.length &&
      value.parts.every(Number.isInteger)));

const areEntries = (value: unknown): boolean => Array.isArray(value) && value.every(isEntry);

/** Whether something read back is a record this editor can use, whoever kept it. */
export function isUndoRecord(value: unknown): value is UndoRecord {
  if (
    !isObject(value) ||
    value.format !== UNDO_FORMAT ||
    typeof value.origin !== "string" ||
    typeof value.at !== "number"
  ) {
    return false;
  }
  const doc = value.doc;
  return (
    isObject(doc) &&
    typeof doc.manifest === "string" &&
    Number.isInteger(doc.formatVersion) &&
    areEntries(value.done) &&
    areEntries(value.undone) &&
    (value.aside === undefined ||
      (isObject(value.aside) && areEntries(value.aside.done) && areEntries(value.aside.undone))) &&
    Array.isArray(value.marks) &&
    value.marks.every(
      (pair: unknown) =>
        Array.isArray(pair) && pair.length === 2 && isPath(pair[0]) && typeof pair[1] === "string",
    )
  );
}
