import {
  objectKey,
  objectOfPath,
  pathOfObject,
  type ObjectRef,
  type Path,
  type UndoPart,
} from "@animaquill/core";
import type { TurnChange } from "./summary.ts";

/**
 * What a task did to the project as rows people can follow, one for each thing it changed, and where
 * each of them is now: in the project, taken back, or changed by somebody since. The card of a task,
 * the list of what happened, the notices and the questions before a change all count these rows, so
 * that they never say two different numbers of the same thing.
 */

/** Where something a task wrote is now. */
export interface Place {
  /** In the project, taken back, or only some of it. */
  readonly state: "in" | "out" | "partly";
  /** What a press can do with it. */
  readonly can?: "undo" | "redo";
  /** Why a press can do nothing with it: somebody changed it since, or something else needs it. */
  readonly stuck?: "changed" | "inUse";
  /** What to take back or do again, see `ProjectStore.undoOriginPart`. */
  readonly paths: readonly Path[];
}

export interface FieldRow {
  /** As the tools name it: `duration`, `properties.opacity`, `enter.type`. */
  readonly path: string;
  /** The values as the tools said them, in short. */
  readonly before?: string;
  readonly after?: string;
  /** Nothing where nobody knows: no undo log here, or one that has nothing of this field. */
  readonly place?: Place;
}

export interface ChangeRow {
  readonly key: string;
  readonly change: TurnChange;
  /** What was cut off from it, clips of their own now: a cut is one thing people did. */
  readonly pieces: readonly TurnChange[];
  readonly fields: readonly FieldRow[];
  readonly place?: Place;
  /** The rows that go along when this one goes, by their key. */
  readonly along: readonly string[];
}

const keyOf = (path: Path) => path.join("\n");

/** Whether two places meet: the same, or one inside the other. */
const meets = (a: Path, b: Path) =>
  a.length <= b.length ? a.every((key, at) => b[at] === key) : b.every((key, at) => a[at] === key);

export const refOf = ({ kind, id, timeline }: TurnChange): ObjectRef => ({
  kind,
  id,
  ...(timeline !== undefined && { timeline }),
});

/** Where a field the tools named is in its object. Properties have dots in their names. */
export function pathOfField(at: Path, field: string): Path {
  if (field === "position") return [...at, "order"];
  if (field.startsWith("properties.")) return [...at, "properties", field.slice(11)];
  if (field.startsWith("effects.")) {
    const rest = field.slice(8);
    const dot = rest.indexOf(".");
    return dot < 0
      ? [...at, "effects", rest]
      : [...at, "effects", rest.slice(0, dot), rest.slice(dot + 1)];
  }
  return [...at, ...field.split(".")];
}

/** What a cut does to the clip it cuts, which the row of the cut says already. */
const CUT_FIELDS: ReadonlySet<string> = new Set(["duration", "exit", "link"]);
const isOfCut = (path: string) => CUT_FIELDS.has(path) || path.startsWith("exit.");

/** Whether a transition only went over to the piece that a cut left at its side. */
const isAtCut = (change: TurnChange, changes: readonly TurnChange[]): boolean =>
  change.kind === "join" &&
  change.change === "changed" &&
  change.fields.every(
    ({ path, after }) =>
      (path === "from" || path === "to") &&
      changes.some(
        ({ id, timeline, cutFrom }) =>
          cutFrom !== undefined && id === after && timeline === change.timeline,
      ),
  );

/**
 * Whether a change only made room for others, as a section that got longer for a clip: nobody asked
 * for it, and it goes back by itself (`UndoPart.follows`). Without an undo log to say so, a section
 * that is only longer or shorter counts as that when the task put clips on the same timeline.
 */
function isRoom(
  change: TurnChange,
  changes: readonly TurnChange[],
  parts: readonly UndoPart[],
): boolean {
  if (change.kind !== "section" || change.change !== "changed") return false;
  if (change.fields.some(({ path }) => path !== "duration")) return false;
  if (parts.length > 0) return parts.every(({ follows }) => follows === true);
  return changes.some(
    ({ kind, timeline, change: what, fields }) =>
      kind === "clip" &&
      timeline === change.timeline &&
      (what === "added" || fields.some(({ path }) => path === "start" || path === "duration")),
  );
}

/** Where what these parts wrote is now. `within` leaves out what they wrote elsewhere. */
function placeOf(parts: readonly UndoPart[], within: (path: Path) => boolean): Place | undefined {
  if (parts.length === 0) return undefined;
  // What was taken back and then written once more is in the project.
  const isIn = new Map<string, boolean>();
  const paths = new Map<string, Path>();
  for (const part of parts) {
    for (const path of part.paths) {
      if (!within(path)) continue;
      const key = keyOf(path);
      paths.set(key, path);
      isIn.set(key, part.state === "done" || isIn.get(key) === true);
    }
  }
  const all = [...isIn.values()];
  const state = all.every(Boolean) ? "in" : all.some(Boolean) ? "partly" : "out";
  const free = (wanted: UndoPart["state"]) =>
    parts.some((part) => part.state === wanted && part.blocked === undefined);
  const can = free("done") ? "undo" : free("undone") ? "redo" : undefined;
  // Of what is in the project it says why that stays; of what is not, why it cannot come back.
  const said = parts.filter((part) => (part.state === "done") === (state !== "out"));
  const stuck = said.some(({ blocked }) => blocked === "changed")
    ? "changed"
    : said.some(({ blocked }) => blocked === "inUse")
      ? "inUse"
      : undefined;
  return {
    state,
    ...(can ? { can } : stuck && { stuck }),
    paths: [...paths.values()],
  };
}

/**
 * The rows of what a task changed, in the order it changed them, with where each is now as far as
 * the parts of its undo log say (`ProjectStore.partsOf`). Without them, as for a change that is not
 * made yet or one whose log is gone, the same rows without that.
 */
export function rowsOf(
  changes: readonly TurnChange[],
  parts: readonly UndoPart[] = [],
): readonly ChangeRow[] {
  const partsAt = new Map<string, number[]>();
  parts.forEach((part, index) => {
    for (const object of part.objects) {
      const key = objectKey(object);
      const known = partsAt.get(key);
      if (known) known.push(index);
      else partsAt.set(key, [index]);
    }
  });
  const byKey = new Map(changes.map((change) => [objectKey(change), change]));
  /** The clip a piece belongs to in the end: a piece can be cut again. */
  const wholeOf = (change: TurnChange): TurnChange | undefined => {
    let whole: TurnChange | undefined;
    let from = change.cutFrom;
    for (let round = 0; from !== undefined && round < changes.length; round++) {
      const next = byKey.get(objectKey({ ...refOf(change), id: from }));
      if (!next || next === change || next.change === "removed") break;
      whole = next;
      from = next.cutFrom;
    }
    return whole;
  };
  const pieces = new Map<TurnChange, TurnChange[]>();
  const own = changes.filter((change) => {
    const at = partsAt.get(objectKey(change)) ?? [];
    const about = at.map((index) => parts[index] as UndoPart);
    if (isRoom(change, changes, about) || isAtCut(change, changes)) return false;
    const whole = change.change === "added" ? wholeOf(change) : undefined;
    if (!whole) return true;
    pieces.set(whole, [...(pieces.get(whole) ?? []), change]);
    return false;
  });

  const rowOfPart = new Map<number, string[]>();
  const found = own.map((change) => {
    const cut = pieces.get(change) ?? [];
    const keys = new Set([change, ...cut].map((each) => objectKey(each)));
    const at = [...new Set([...keys].flatMap((key) => partsAt.get(key) ?? []))].filter(
      (index) => parts[index]?.follows !== true,
    );
    for (const index of at) rowOfPart.set(index, [...(rowOfPart.get(index) ?? []), change.key]);
    const about = at.map((index) => parts[index] as UndoPart);
    const place = placeOf(about, (path) => keys.has(objectKey(objectOfPath(path))));
    const object = pathOfObject(refOf(change));
    const fields = change.fields
      .filter(({ path }) => cut.length === 0 || !isOfCut(path))
      .map((field): FieldRow => {
        const where = pathOfField(object, field.path);
        const touching = about.filter(({ paths }) => paths.some((path) => meets(path, where)));
        const its = placeOf(touching, (path) => meets(path, where));
        return { ...field, ...(its && { place: its }) };
      });
    return { change, cut, at, place, fields };
  });

  return found.map(({ change, cut, at, place, fields }) => {
    const going = new Set(
      at.filter((index) => {
        const part = parts[index] as UndoPart;
        return (
          place?.can !== undefined &&
          part.blocked === undefined &&
          part.state === (place.can === "undo" ? "done" : "undone")
        );
      }),
    );
    for (const index of going) for (const next of parts[index]?.along ?? []) going.add(next);
    const along = new Set([...going].flatMap((index) => rowOfPart.get(index) ?? []));
    along.delete(change.key);
    return {
      key: change.key,
      change,
      pieces: cut,
      fields,
      ...(place && { place }),
      along: [...along],
    };
  });
}

/** How many places a task changed, as every list says it, and what the number is of. */
export interface Tally {
  /** How many are in the project; or where nothing of it can go back any more, how many went. */
  readonly count: number;
  /** Everything that could be taken back was: `count` is how many. */
  readonly undone: boolean;
}

export function tallyOf(rows: readonly ChangeRow[]): Tally {
  const out = rows.filter(({ place }) => place?.state === "out").length;
  const isOver = out > 0 && !rows.some(({ place }) => place?.can === "undo");
  return { count: isOver ? out : rows.length - out, undone: isOver };
}

/** What can be done with all of the rows at once: taking back comes first. */
export const directionOf = (rows: readonly ChangeRow[]): "undo" | "redo" | undefined =>
  rows.some(({ place }) => place?.can === "undo")
    ? "undo"
    : rows.some(({ place }) => place?.can === "redo")
      ? "redo"
      : undefined;
