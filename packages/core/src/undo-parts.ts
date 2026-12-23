import { ZERO, add, compare, parseTime, subtract, type Rational } from "@animaquill/schema";
import type { Step } from "./draft.ts";
import {
  clipEnd,
  clipStart,
  entryOf,
  followsContent,
  timelineLength,
  type ClipState,
  type ProjectState,
  type TimelineState,
} from "./model.ts";
import { objectKey, objectOfPath, type ObjectRef } from "./object-of-path.ts";
import { getIn } from "./patch.ts";
import { linkFrom, pointingAt, targetsAt } from "./references.ts";
import { writePathOf, type Path } from "./structure.ts";
import { FOLLOWS, Together } from "./undo-units.ts";
import { WriteTree, sameWrites, type Written } from "./write-tree.ts";

/**
 * One thing that an AI task or a batch did and that can go back, or be done again, on its own, see
 * `ProjectStore.partsOf`: the places it wrote that must not come apart.
 */
export interface UndoPart {
  /** What it is about, in the order it was written: a cut is about both of its clips. */
  readonly objects: readonly ObjectRef[];
  /** Where it wrote. Any of them stands for all of the part in `undoOriginPart`. */
  readonly paths: readonly Path[];
  /** Whether it is in the project now, or was taken back. */
  readonly state: "done" | "undone";
  /**
   * Why it stays as it is, where it has to: somebody changed it since (`changed`), or something else
   * would be left without what it needs (`inUse`).
   */
  readonly blocked?: "changed" | "inUse";
  /**
   * Other parts that go along when this one goes, by their place in the list, and what goes along
   * with those in turn: a clip that comes back needs its track to come back too.
   */
  readonly along: readonly number[];
  /**
   * It only made room for the others, as a timeline that got longer for a clip. It goes back by
   * itself once nothing needs the room, so there is nothing for people to decide about it.
   */
  readonly follows?: true;
}

/** What to take back of an origin: an object, or whatever was written at a path and below it. */
export type PartSelection = ObjectRef | Path;

/** An entry of an undo log, as far as its parts go. */
export interface PartsEntry {
  readonly serial: number;
  readonly made: number;
  readonly steps: readonly Step[];
  readonly parts?: readonly number[] | undefined;
  readonly danglingBefore: readonly string[];
  readonly outside?: readonly string[] | undefined;
}

/** Where a clip is. */
interface Place {
  readonly track: string;
  readonly from: Rational;
  readonly to: Rational;
}

interface PlacedClip extends Place {
  readonly id: string;
}

interface PlacedTrack {
  /** In the order they start. */
  readonly clips: PlacedClip[];
  /** For each of them, where the last of the clips up to it ends. */
  readonly reach: readonly Rational[];
  /** Where clipsAt() looked last: it is mostly asked for one clip after the other. */
  near: number;
}

interface Group {
  readonly steps: number[];
  readonly needs: Set<number>;
  blocked: "changed" | "inUse" | undefined;
}

type PlaceField = "track" | "start" | "duration";
const PLACE_FIELDS: ReadonlySet<string> = new Set<PlaceField>(["track", "start", "duration"]);

const inOrder = <T extends PartsEntry>(entries: readonly T[]): readonly T[] =>
  entries.toSorted((a, b) => a.made - b.made || a.serial - b.serial);

/** What decides whether the transitions of a clip fit in it. */
const EDGE_FIELDS = ["enter", "exit", "duration"] as const;

const keyOf = (path: Path) => path.join("\n");
const isEdgeField = (path: Path) =>
  path.length === 5 &&
  path[2] === "clips" &&
  (EDGE_FIELDS as readonly string[]).includes(path[4] as string);
const isWholeClip = (path: Path) => path.length === 4 && path[2] === "clips";
const isPlaceField = (path: Path) =>
  path.length === 5 && path[2] === "clips" && PLACE_FIELDS.has(path[4] as string);
const isSection = (path: Path) => path[0] === "timelines" && path[2] === "sections";

/** What a path says by itself, which is asked for all steps again after every change. */
interface PathFacts {
  readonly key: string;
  /** The keys of the paths above it, the shortest first. */
  readonly above: readonly string[];
  readonly where: Path;
  readonly owner: string | undefined;
  readonly object: ObjectRef;
  readonly objectKey: string;
  /** The key of the clip, where this is the clip as a whole or says where it is. */
  readonly clip: string | undefined;
}

const knownFacts = new WeakMap<Path, PathFacts>();

function factsOfPath(path: Path): PathFacts {
  const known = knownFacts.get(path);
  if (known) return known;
  const above = path.slice(0, -1).map((_, index) => keyOf(path.slice(0, index + 1)));
  const key = keyOf(path);
  const owner = belongsTo(path);
  const object = objectOfPath(path);
  const facts: PathFacts = {
    key,
    above,
    where: writePathOf(path),
    owner: owner && keyOf(owner),
    object,
    objectKey: objectKey(object),
    clip: isWholeClip(path) ? key : isPlaceField(path) ? above[3] : undefined,
  };
  knownFacts.set(path, facts);
  return facts;
}

const NO_PLACES: ReadonlyMap<string, BackPlace> = new Map();

const later = (a: Rational, b: Rational) => (compare(a, b) >= 0 ? a : b);

function placeOf(clip: Partial<ClipState> | undefined): Place | undefined {
  if (clip?.track === undefined || clip.start === undefined || clip.duration === undefined) {
    return undefined;
  }
  try {
    const whole = clip as ClipState;
    return { track: clip.track, from: clipStart(whole), to: clipEnd(whole) };
  } catch {
    // A file can say anything. What has no time is in nobody's way.
    return undefined;
  }
}

const knownPlaces = new WeakMap<ClipState, PlacedClip | undefined>();

/** The same for a clip as the project has it, which is the same object until it changes. */
function placeOfClip(clip: ClipState | undefined): PlacedClip | undefined {
  if (!clip) return undefined;
  const known = knownPlaces.get(clip);
  if (known || knownPlaces.has(clip)) return known;
  const place = placeOf(clip);
  const placed = place && { ...place, id: clip.id };
  knownPlaces.set(clip, placed);
  return placed;
}

/** Where a step alone puts its clip back, and which clip that was worked out on. */
const knownBacks = new WeakMap<
  Step,
  { readonly base: unknown; readonly places: ReadonlyMap<string, BackPlace> }
>();

const overlaps = (a: Place, b: Place) =>
  a.track === b.track && compare(a.from, b.to) < 0 && compare(b.from, a.to) < 0;

const placedByTimeline = new WeakMap<TimelineState["clips"], ReadonlyMap<string, PlacedTrack>>();

/** The clips of a timeline by track. */
function placedClips(timeline: TimelineState): ReadonlyMap<string, PlacedTrack> {
  const cached = placedByTimeline.get(timeline.clips);
  if (cached) return cached;
  const byTrack = new Map<string, PlacedClip[]>();
  for (const clip of Object.values(timeline.clips)) {
    const place = placeOfClip(clip);
    if (!place) continue;
    const known = byTrack.get(place.track);
    if (known) known.push(place);
    else byTrack.set(place.track, [place]);
  }
  const tracks = new Map<string, PlacedTrack>();
  for (const [track, clips] of byTrack) {
    clips.sort((a, b) => compare(a.from, b.from));
    let last = ZERO;
    const reach = clips.map(({ to }) => (last = later(last, to)));
    tracks.set(track, { clips, reach, near: 0 });
  }
  placedByTimeline.set(timeline.clips, tracks);
  return tracks;
}

/** The clips that share a moment with a place on its track. */
function clipsAt(timeline: TimelineState, place: Place, but: string): readonly PlacedClip[] {
  const on = placedClips(timeline).get(place.track);
  if (!on) return [];
  const { clips, reach } = on;
  const isBefore = (index: number) => compare((clips[index] as PlacedClip).from, place.to) < 0;
  let low = 0;
  let high = clips.length;
  if (on.near < high) {
    if (isBefore(on.near)) low = on.near + 1;
    else high = on.near;
    if (low + 1 < high && low > 0 && !isBefore(low + 1)) high = low + 1;
  }
  while (low < high) {
    const middle = (low + high) >> 1;
    if (isBefore(middle)) low = middle + 1;
    else high = middle;
  }
  on.near = Math.max(low - 1, 0);
  const found: PlacedClip[] = [];
  for (let index = low - 1; index >= 0; index--) {
    const clip = clips[index] as PlacedClip;
    if (compare(reach[index] as Rational, place.from) <= 0) break;
    if (clip.id !== but && compare(clip.to, place.from) > 0) found.push(clip);
  }
  return found;
}

/** Where the last clip of a timeline ends. */
function contentEnd(timeline: TimelineState): Rational {
  let end = ZERO;
  for (const { reach } of placedClips(timeline).values()) end = later(end, reach.at(-1) ?? ZERO);
  return end;
}

const lengthOf = (timeline: TimelineState): Rational | undefined => {
  try {
    return timelineLength(timeline);
  } catch {
    return undefined;
  }
};

/** Whether a clip is past the end of a timeline that has a length of its own. */
function isPastEnd(timeline: TimelineState | undefined, id: string): boolean {
  const place = placeOfClip(timeline && entryOf(timeline.clips, id));
  if (!timeline || !place || followsContent(timeline)) return false;
  const length = lengthOf(timeline);
  return length !== undefined && compare(place.to, length) > 0;
}

/** The clips that these steps say the place of and that are past the end now, by their keys. */
export function outsideNow(state: ProjectState, steps: readonly Step[]): readonly string[] {
  const outside = new Set<string>();
  for (const { patch } of steps) {
    const { clip } = factsOfPath(patch.path);
    const [, timeline = "", , id = ""] = patch.path;
    if (clip === undefined || outside.has(clip)) continue;
    if (isPastEnd(entryOf(state.timelines, timeline), id)) outside.add(clip);
  }
  return [...outside];
}

/**
 * The clips that had room when these changes were taken back, by their keys. One that was past the
 * end then can come back to there.
 */
function fittedBefore(entries: readonly PartsEntry[]): ReadonlySet<string> {
  const fitted = new Set<string>();
  const others = new Set<string>();
  for (const { steps, outside } of entries) {
    for (const key of outside ?? []) others.add(key);
    for (const { patch } of steps) {
      const { clip } = factsOfPath(patch.path);
      if (clip !== undefined) (outside ? fitted : others).add(clip);
    }
  }
  for (const key of others) fitted.delete(key);
  return fitted;
}

/** A step on its way back, and which others belong to the same change of the timeline. */
interface GoingBack {
  readonly step: Step;
  readonly unit: string | number;
}

/** The steps of these entries, in the order they go back: the last one first. */
const backwards = (entries: readonly PartsEntry[]): readonly GoingBack[] =>
  entries
    .flatMap(({ steps, parts }, entry) =>
      steps.map((step, at) => {
        const unit = parts?.[at] ?? 0;
        return { step, unit: unit === FOLLOWS ? `${entry} ${at} follows` : `${entry} ${unit}` };
      }),
    )
    .toReversed();

/** What of these changes is still how long a timeline is: nobody else said so since. */
function lengthsStanding(
  entries: readonly PartsEntry[],
  timeline: string,
  written: Written,
): readonly GoingBack[] {
  const writes = new WriteTree(written);
  return backwards(entries).filter(({ step: { patch, replaced, left } }) => {
    if (patch.path[1] !== timeline || !isSection(patch.path)) return false;
    if (!sameWrites(writes.at(patch.path), left)) return false;
    writes.put(patch.path, replaced);
    return true;
  });
}

type Sections = Readonly<Record<string, unknown>>;

/** The sections of a timeline once a step went, the same object where it is about something else. */
function sectionsWithout(sections: Sections, timeline: string, { patch, inverse }: Step): Sections {
  const [, on, , item = "", field] = patch.path;
  if (on !== timeline || !isSection(patch.path)) return sections;
  const back = inverse.op === "delete" ? undefined : inverse.value;
  if (field !== undefined) {
    const known = entryOf(sections, item);
    return known ? { ...sections, [item]: { ...known, [field]: back } } : sections;
  }
  if (back !== undefined) return { ...sections, [item]: back };
  const { [item]: _gone, ...others } = sections;
  return others;
}

/**
 * How long a timeline can be at most by what one origin did to it: with each of its sections as long
 * as it ever is while these steps go, each list on its own from how the timeline is now. Sections
 * that one change wrote together, as a cut does, count together. The origin can have done all of it
 * in another order than it goes back, so how long the whole of it is on the way does not say it.
 * Nothing where the timeline ends with its last clip on the way: then whatever is on it fits.
 */
function longestOf(
  now: TimelineState,
  timeline: string,
  walks: readonly (readonly GoingBack[])[],
): Rational | undefined {
  const own = walks.map((steps) =>
    steps.filter(({ step: { patch } }) => patch.path[1] === timeline && isSection(patch.path)),
  );
  const sectionOf = ({ step }: GoingBack) => step.patch.path[3] as string;
  const ids = [...new Set([...Object.keys(now.sections), ...own.flat().map(sectionOf)])];
  const at = new Map(ids.map((id, index) => [id, index]));
  const together = new Together(ids.length);
  for (const steps of own) {
    steps.forEach((step, index) => {
      const before = steps[index - 1];
      if (before?.unit !== step.unit) return;
      together.join(at.get(sectionOf(before)) as number, at.get(sectionOf(step)) as number);
    });
  }
  const longest = new Map<number, Rational>();
  for (const steps of own) {
    let sections: Sections = now.sections;
    for (let index = 0; index <= steps.length; index++) {
      const next = steps[index];
      // Between two steps of one change it is no length that it ever had.
      if (index === 0 || next?.unit !== steps[index - 1]?.unit) {
        const then = { ...now, sections: sections as TimelineState["sections"] };
        if (followsContent(then)) return undefined;
        const lengths = new Map<number, Rational>();
        for (const [id, section] of Object.entries(then.sections)) {
          const group = together.of(at.get(id) as number);
          const length = lengthOf({ ...then, sections: { [id]: section }, clips: {} }) ?? ZERO;
          lengths.set(group, add(lengths.get(group) ?? ZERO, length));
        }
        for (const [group, length] of lengths) {
          longest.set(group, later(longest.get(group) ?? ZERO, length));
        }
      }
      if (next) sections = sectionsWithout(sections, timeline, next.step);
    }
  }
  return [...longest.values()].reduce(add, ZERO);
}

/**
 * Which of these steps would put clips past the end that people gave the timeline since, where they
 * had room when they were taken back. Where the changes themselves made it too short, now or in what
 * the same origin did (`own`) before, that is how they left it, and the clips go there. What one command did stays together, so the clips that would
 * have made way for one that stays do not move either.
 */
export function stepsPastEnd(
  entries: readonly PartsEntry[],
  back: ReadonlySet<Step>,
  { before, after }: { readonly before: ProjectState; readonly after: ProjectState },
  own: readonly PartsEntry[],
  written: Written,
): readonly Step[] {
  const past = new Set<string>();
  const rooms = new Map<string, (end: Rational) => boolean>();
  const roomOn = (id: string) => {
    const known = rooms.get(id);
    if (known) return known;
    const now = entryOf(before.timelines, id);
    const going = backwards(entries).filter(({ step }) => back.has(step));
    const longest = now && longestOf(now, id, [lengthsStanding(own, id, written), going]);
    const hasRoom = (end: Rational) => !longest || compare(longest, end) >= 0;
    rooms.set(id, hasRoom);
    return hasRoom;
  };
  for (const key of fittedBefore(entries)) {
    const [, timeline = "", , id = ""] = key.split("\n");
    const now = entryOf(after.timelines, timeline);
    if (!now || !isPastEnd(now, id)) continue;
    const place = placeOfClip(entryOf(now.clips, id));
    if (place && !roomOn(timeline)(place.to)) past.add(key);
  }
  if (past.size === 0) return [];
  return entries.flatMap(({ steps, parts }) => {
    const isOn = (step: Step) => past.has(factsOfPath(step.patch.path).clip ?? "");
    const units = new Set(parts?.filter((_, index) => isOn(steps[index] as Step)));
    return steps.filter(
      (step, index) => back.has(step) && (parts ? units.has(parts[index] as number) : isOn(step)),
    );
  });
}

/** Whether the transitions at both ends of a clip take more than there is of it. */
function isOverfull({ enter, exit, duration }: ClipState): boolean {
  if (!enter && !exit) return false;
  try {
    const taken = [enter, exit].reduce(
      (sum, edge) => (edge ? add(sum, parseTime(edge.duration)) : sum),
      ZERO,
    );
    return compare(taken, parseTime(duration)) > 0;
  } catch {
    return false;
  }
}

/** How much longer the section of a step gets when the step goes back. */
function gainOf({ patch, inverse }: Step): Rational | undefined {
  if (patch.op !== "set" || inverse.op !== "set") return undefined;
  try {
    return subtract(parseTime(inverse.value as string), parseTime(patch.value as string));
  } catch {
    return undefined;
  }
}

/**
 * Paths that a step belongs under, besides those above its own: what a version changes about a clip
 * belongs to that clip, what an effect takes to the effect, and a file to its scene or sound. Those go
 * when the thing itself goes, or there would be something left of what never was.
 */
function belongsTo(path: Path): Path | undefined {
  const [root, id = "", level, item = "", field, name = ""] = path;
  if (root === "files") {
    const [folder = "", owner = ""] = id.split("/");
    return folder === "scenes" || folder === "sounds" ? [folder, owner] : undefined;
  }
  // A note is there with its id, and goes as a whole, see `incompleteNotes`.
  if (root === "notes") return level === "id" ? undefined : [root, id, "id"];
  if (root !== "timelines") return undefined;
  if (level === "overrides" && field === "clips" && path.length > 5) {
    return ["timelines", id, "clips", name];
  }
  if (level === "clips" && field === "properties" && name.startsWith("effect.")) {
    const effect = name.split(".")[1] ?? "";
    return ["timelines", id, "clips", item, "effects", effect, "type"];
  }
  return undefined;
}

const comesOrGoes = ({ patch, inverse }: Step) => patch.op === "delete" || inverse.op === "delete";

/**
 * What an origin did, or what of it was taken back, as parts that can go on their own.
 *
 * Which steps are one part is known from when they were made: those of one call of a command, unless
 * the command says they come apart (`unitsOf`), and writes of one value right after each other.
 * What else a part needs is found from the project as it is now, and never goes by itself:
 * - what the origin wrote later at, in or around the same place goes back first;
 * - what comes back needs what it points at: a clip its track, a join its clips;
 * - what comes back to a place on a track needs whatever this origin put there to go;
 * - a transition that comes back needs one at the other end to go, where the clip has no room for
 *   both.
 * A part that takes away what something else still uses stays (`inUse`), also when it is this origin
 * that uses it: taking a clip along with its asset is more than anybody asked for.
 */
export class UndoParts<T extends PartsEntry = PartsEntry> {
  readonly entries: readonly T[];
  /** All steps, in the order they were written. */
  readonly steps: readonly Step[];
  /** The part of each step, by its place in `parts`. */
  readonly partOf: readonly number[];
  readonly #state: ProjectState;
  readonly #parts: Group[] = [];
  readonly #follows: readonly boolean[];
  /** What the path of each step says by itself. */
  readonly #facts: readonly PathFacts[];
  /** The steps at each path, in the order they were written. */
  readonly #at = new Map<string, number[]>();
  readonly #places = new Map<number, ReadonlyMap<string, BackPlace>>();
  readonly #fitted: ReadonlySet<string>;
  /** Which steps belong to one change, see `GoingBack`. */
  readonly #units: readonly number[];
  readonly #own: readonly PartsEntry[];
  readonly #written: Written;
  readonly #ownLengths = new Map<string, readonly GoingBack[]>();

  /** `own` is what else the same origin did that is there now, where these were taken back. */
  constructor(
    entries: readonly T[],
    state: ProjectState,
    written: Written,
    own: readonly PartsEntry[] = [],
  ) {
    this.#state = state;
    this.#own = inOrder(own);
    this.#written = written;
    this.entries = inOrder(entries);
    const steps: Step[] = [];
    const follows: boolean[] = [];
    const units: number[] = [];
    this.entries.forEach((entry) => {
      const known = new Map<number, number>();
      entry.steps.forEach((step, at) => {
        const unit = entry.parts?.[at] ?? 0;
        const first = unit === FOLLOWS ? steps.length : (known.get(unit) ?? steps.length);
        known.set(unit, first);
        units.push(first);
        follows.push(unit === FOLLOWS);
        steps.push(step);
      });
    });
    this.steps = steps;
    this.#follows = follows;
    this.#fitted = fittedBefore(this.entries);
    this.#units = units;

    const facts = steps.map(({ patch }) => factsOfPath(patch.path));
    this.#facts = facts;

    const together = new Together(steps.length);
    steps.forEach((step, index) => {
      together.join(units[index] as number, index);
      const { key } = facts[index] as PathFacts;
      const before = this.#at.get(key);
      if (!before) {
        this.#at.set(key, [index]);
        return;
      }
      // One value written twice is one thing, unless somebody else wrote there in between: then the
      // later write can go back to theirs, and the earlier one cannot go anywhere.
      const last = before.at(-1) as number;
      const isNext = sameWrites(step.replaced, (steps[last] as Step).left);
      if (isNext && !follows[index] && !follows[last]) together.join(last, index);
      before.push(index);
    });
    const numbers = new Map<number, number>();
    this.partOf = steps.map((_, index) => {
      const root = together.of(index);
      let number = numbers.get(root);
      if (number === undefined) {
        number = this.#parts.length;
        numbers.set(root, number);
        this.#parts.push({ steps: [], needs: new Set(), blocked: undefined });
      }
      (this.#parts[number] as Group).steps.push(index);
      return number;
    });

    this.#findOrder();
    this.#findChanged(written);
    const known = new Set(this.entries.flatMap((entry) => entry.danglingBefore));
    this.#parts.forEach((_, part) => {
      this.#findPointers(part, known);
      this.#findRoom(part);
    });
    this.#parts.forEach((_, part) => this.#findEdges(part));
    this.#spreadBlocked();
    this.#findPastEnd();
    this.#findNoRoom();
    this.#findShort();
  }

  /** The parts as people see them, `offset` more than their place in this. */
  list(state: UndoPart["state"], offset: number): readonly UndoPart[] {
    const aboutOf = (steps: readonly number[]): Pick<UndoPart, "objects" | "paths"> => {
      const [first = 0] = steps;
      if (steps.length === 1) {
        const { object } = this.#facts[first] as PathFacts;
        return { objects: [object], paths: [(this.steps[first] as Step).patch.path] };
      }
      const paths = new Map<string, Path>();
      const objects = new Map<string, ObjectRef>();
      for (const index of steps) {
        const { key, object, objectKey: name } = this.#facts[index] as PathFacts;
        paths.set(key, (this.steps[index] as Step).patch.path);
        objects.set(name, object);
      }
      return { objects: [...objects.values()], paths: [...paths.values()] };
    };
    return this.#parts.map(({ steps, needs, blocked }) => {
      return {
        ...aboutOf(steps),
        state,
        ...(blocked && { blocked }),
        along: [...needs].map((part) => part + offset),
        ...(this.#follows[steps[0] as number] === true && { follows: true as const }),
      };
    });
  }

  /** The steps that a selection is about. */
  select(selections: readonly PartSelection[]): ReadonlySet<number> {
    const objects = new Set<string>();
    const paths: Path[] = [];
    for (const each of selections) {
      if (isPath(each)) paths.push(each);
      else objects.add(objectKey(each));
    }
    const exact = new Set(paths.map(keyOf));
    const lengths = new Set(paths.map((path) => path.length));
    const selected = new Set<number>();
    this.steps.forEach(({ patch: { path } }, index) => {
      const isIn =
        objects.has((this.#facts[index] as PathFacts).objectKey) ||
        [...lengths].some(
          (length) => length <= path.length && exact.has(keyOf(path.slice(0, length))),
        );
      if (isIn) selected.add(index);
    });
    return selected;
  }

  /** A part, and all that goes along with it. */
  closure(part: number): ReadonlySet<number> {
    const found = new Set([part]);
    for (const each of found) {
      for (const needed of (this.#parts[each] as Group).needs) found.add(needed);
    }
    return found;
  }

  stepsOf(part: number): readonly number[] {
    return (this.#parts[part] as Group).steps;
  }

  /**
   * What has to go too, or can go now, once these parts went and the project came to this: what
   * is in the way of clips that came back, transitions that no longer fit in their clip together,
   * and the room that was only made for clips that are gone. `stuck` are parts that still do not
   * fit, because what is in their way is not of this origin, or because clips would be left past the
   * end of the timeline.
   */
  settle(
    taken: ReadonlySet<number>,
    after: ProjectState,
    cannot: ReadonlySet<number>,
  ): { readonly more: ReadonlySet<number>; readonly stuck: ReadonlySet<number> } {
    const more = new Set<number>();
    const stuck = new Set<number>();
    const clips = new Map<string, { timeline: string; clip: string; part: number }>();
    const edges = new Map<string, { timeline: string; clip: string; part: number }>();
    const lengths = new Map<string, number[]>();
    for (const part of taken) {
      for (const index of this.stepsOf(part)) {
        const { path } = (this.steps[index] as Step).patch;
        if (isEdgeField(path)) {
          const [, timeline = "", , clip = ""] = path;
          edges.set(keyOf(path.slice(0, 4)), { timeline, clip, part });
        }
        const [, timeline = "", , item = ""] = path;
        if (isWholeClip(path) || isPlaceField(path)) {
          clips.set(keyOf(path.slice(0, 4)), { timeline, clip: item, part });
        } else if (isSection(path) && this.#follows[index]) {
          const known = lengths.get(timeline);
          if (known) known.push(part);
          else lengths.set(timeline, [part]);
        }
      }
    }
    for (const { timeline, clip, part } of clips.values()) {
      const now = entryOf(after.timelines, timeline);
      const place = placeOf(now && entryOf(now.clips, clip));
      if (!now || !place) continue;
      const before = this.#placeNow(timeline, clip);
      for (const other of clipsAt(now, place, clip)) {
        const otherBefore = this.#placeNow(timeline, other.id);
        if (before && otherBefore && overlaps(before, otherBefore)) continue;
        const ways = [other.id, clip].flatMap((id) => this.#placing(timeline, id));
        const way = ways.find((each) => !taken.has(each) && !cannot.has(each));
        if (way === undefined) stuck.add(part);
        else more.add(way);
      }
    }
    for (const { timeline, clip, part } of edges.values()) {
      const before = entryOf(this.#state.timelines, timeline)?.clips[clip];
      const now = entryOf(after.timelines, timeline)?.clips[clip];
      if (!before || !now || isOverfull(before) || !isOverfull(now)) continue;
      const way = this.#edging(timeline, clip).find(
        (each) => !taken.has(each) && !cannot.has(each),
      );
      if (way === undefined) stuck.add(part);
      else more.add(way);
    }
    // What still has to go can be what is past the end now.
    const isDone = more.size === 0;
    const timelines = new Set([
      ...[...clips.values()].map(({ timeline }) => timeline),
      ...lengths.keys(),
    ]);
    for (const timeline of timelines) {
      const now = entryOf(after.timelines, timeline);
      const before = entryOf(this.#state.timelines, timeline);
      const length = now && lengthOf(now);
      if (!now || !length) continue;
      const end = contentEnd(now);
      const room = this.#roomFor(timeline, length, end, new Set([...taken, ...more]), cannot);
      for (const part of room.parts) more.add(part);
      const going = new Set([...taken, ...room.parts]);
      const isOwnDoing = (to: Rational) =>
        before !== undefined && this.#isOwnDoing(before, timeline, going, to);
      if (isDone && !followsContent(now)) {
        for (const [key, { timeline: on, clip, part }] of clips) {
          const place = on === timeline ? placeOfClip(entryOf(now.clips, clip)) : undefined;
          if (!place || !this.#fitted.has(key) || compare(place.to, room.length) <= 0) continue;
          if (!isOwnDoing(place.to)) stuck.add(part);
        }
      }
      const was = before && lengthOf(before);
      const wasShort = !before || !was || compare(contentEnd(before), was) > 0;
      if (wasShort || compare(room.length, end) >= 0 || isOwnDoing(end)) continue;
      for (const part of lengths.get(timeline) ?? []) stuck.add(part);
      if (!isDone || !room.wasMade) continue;
      for (const { timeline: on, clip, part } of clips.values()) {
        const place = on === timeline ? placeOfClip(entryOf(now.clips, clip)) : undefined;
        if (place && compare(place.to, room.length) > 0) stuck.add(part);
      }
    }
    return { more, stuck };
  }

  /**
   * Which steps that only made room go along when a timeline of this length has clips up to `end`,
   * the last one first: they make it longer as far as those need it, or shorter where nothing is
   * any more. Without an end, how long it could get. `wasMade` says that room was made here, also
   * where that cannot go again, as when people changed the length since: a clip that is still past
   * the end then has no room, while one that nobody made room for was past it all along. One that
   * waits for other parts first says nothing yet.
   */
  #roomFor(
    timeline: string,
    length: Rational,
    end: Rational | undefined,
    taken: ReadonlySet<number>,
    cannot: ReadonlySet<number>,
  ): { readonly parts: ReadonlySet<number>; readonly length: Rational; readonly wasMade: boolean } {
    const parts = new Set<number>();
    let wasMade = false;
    let reached = length;
    for (const index of this.#roomSteps(timeline).toReversed()) {
      const part = this.partOf[index] as number;
      if (taken.has(part)) continue;
      const gain = gainOf(this.steps[index] as Step);
      if (!gain) break;
      const next = add(reached, gain);
      const isShorter = compare(gain, ZERO) < 0;
      if (isShorter && (!end || compare(next, end) < 0)) break;
      if (!isShorter && end && compare(reached, end) >= 0) break;
      const { needs, blocked } = this.#parts[part] as Group;
      const isNext = [...needs].every((each) => taken.has(each) || parts.has(each));
      if (!isShorter && (isNext || blocked === "changed")) wasMade = true;
      if (!isNext || cannot.has(part)) break;
      parts.add(part);
      reached = next;
    }
    return { parts, length: reached, wasMade };
  }

  /** The steps that only made a timeline longer, in the order they were written. */
  #roomSteps(timeline: string): readonly number[] {
    const found: number[] = [];
    this.#follows.forEach((follows, index) => {
      if (follows && (this.steps[index] as Step).patch.path[1] === timeline) found.push(index);
    });
    return found;
  }

  #placeNow(timeline: string, clip: string): Place | undefined {
    const now = entryOf(this.#state.timelines, timeline);
    return placeOfClip(now && entryOf(now.clips, clip));
  }

  /** The parts that say where a clip is, the last written first. */
  #placing(timeline: string, clip: string): readonly number[] {
    const path = ["timelines", timeline, "clips", clip];
    const steps = [path, ...[...PLACE_FIELDS].map((field) => [...path, field])]
      .flatMap((each) => this.#at.get(keyOf(each)) ?? [])
      .toSorted((a, b) => b - a);
    return [...new Set(steps.map((index) => this.partOf[index] as number))];
  }

  /** The parts that say how long the transitions of a clip are, or the clip, the last written first. */
  #edging(timeline: string, clip: string): readonly number[] {
    const steps = EDGE_FIELDS.flatMap(
      (field) => this.#at.get(keyOf(["timelines", timeline, "clips", clip, field])) ?? [],
    ).toSorted((a, b) => b - a);
    return [...new Set(steps.map((index) => this.partOf[index] as number))];
  }

  /** A clip with its ends as they are once these parts went, when it is there before and after. */
  #edgesAfter(gone: ReadonlySet<number>, timeline: string, id: string): ClipState | undefined {
    const now = entryOf(this.#state.timelines, timeline)?.clips[id];
    const path = ["timelines", timeline, "clips", id];
    const firstAt = (at: Path) =>
      this.#at.get(keyOf(at))?.find((index) => gone.has(this.partOf[index] as number));
    if (!now || firstAt(path) !== undefined) return undefined;
    const fields = EDGE_FIELDS.flatMap((field): [string, unknown][] => {
      const first = firstAt([...path, field]);
      if (first === undefined) return [];
      const { inverse } = this.steps[first] as Step;
      return [[field, inverse.op === "delete" ? undefined : inverse.value]];
    });
    return { ...now, ...Object.fromEntries(fields) };
  }

  /**
   * The transitions at the two ends of a clip share its length, which no command lets them go over.
   * So one that gets longer again needs the other one, or the length of the clip, to go back too.
   */
  #findEdges(part: number): void {
    const group = this.#parts[part] as Group;
    const seen = new Set<string>();
    for (const index of this.stepsOf(part)) {
      const { path } = (this.steps[index] as Step).patch;
      if (!isEdgeField(path)) continue;
      const [, timeline = "", , id = ""] = path;
      const key = keyOf(path.slice(0, 4));
      if (seen.has(key)) continue;
      seen.add(key);
      const now = entryOf(this.#state.timelines, timeline)?.clips[id];
      const hasEdges =
        now?.enter || now?.exit || this.#at.has(`${key}\nenter`) || this.#at.has(`${key}\nexit`);
      if (!now || !hasEdges || isOverfull(now)) continue;
      const along = this.closure(part);
      const isFull = (gone: ReadonlySet<number>) => {
        const clip = this.#edgesAfter(gone, timeline, id);
        return clip !== undefined && isOverfull(clip);
      };
      if (!isFull(along)) continue;
      const way = this.#edging(timeline, id).find(
        (each) => !along.has(each) && !isFull(new Set([...along, ...this.closure(each)])),
      );
      if (way === undefined) group.blocked ??= "inUse";
      else group.needs.add(way);
    }
  }

  #need(step: number, other: number): void {
    const [part, needed] = [this.partOf[step] as number, this.partOf[other] as number];
    if (part !== needed) (this.#parts[part] as Group).needs.add(needed);
  }

  /** What was written later at, in or around a place goes back before what was written there. */
  #findOrder(): void {
    const around = (index: number, others: readonly number[]) => {
      // Only the nearest of each side: the others at that path go along with those.
      let low = 0;
      let high = others.length;
      while (low < high) {
        const middle = (low + high) >> 1;
        if ((others[middle] as number) < index) low = middle + 1;
        else high = middle;
      }
      return { before: others[low - 1], after: others[low] };
    };
    for (const others of this.#at.values()) {
      for (let at = 1; at < others.length; at++) {
        this.#need(others[at - 1] as number, others[at] as number);
      }
    }
    // Few of the paths have others above them, and then not at every length.
    const lengths = [...new Set(this.steps.map(({ patch }) => patch.path.length))];
    this.steps.forEach(({ patch: { path } }, index) => {
      const { above, owner } = this.#facts[index] as PathFacts;
      for (const length of lengths) {
        const others = length < path.length && this.#at.get(above[length - 1] as string);
        if (!others) continue;
        const { before, after } = around(index, others);
        if (before !== undefined) this.#need(before, index);
        if (after !== undefined) this.#need(index, after);
      }
      const others = owner === undefined ? undefined : this.#at.get(owner);
      const before = others && around(index, others).before;
      if (before !== undefined && comesOrGoes(this.steps[before] as Step)) {
        this.#need(before, index);
      }
    });
  }

  /**
   * What the document no longer holds as it was written. What goes back later in the order cannot
   * change that for another part, apart from what that part needs anyway, so taking all of it back
   * once tells it for each of them.
   */
  #findChanged(written: Written): void {
    const writes = new WriteTree(written);
    // Only what is written at, above or below another place makes a difference to that one.
    const lengths = [...new Set(this.steps.map(({ patch }) => patch.path.length))];
    const isAbove = new Set<string>();
    for (const { above } of this.#facts) {
      for (const length of lengths) {
        const key = above[length - 1];
        if (key !== undefined && this.#at.has(key)) isAbove.add(key);
      }
    }
    for (let index = this.steps.length - 1; index >= 0; index--) {
      const { left, replaced } = this.steps[index] as Step;
      const { key, above, where } = this.#facts[index] as PathFacts;
      if (sameWrites(writes.at(where), left)) {
        const isAlone =
          this.#at.get(key)?.length === 1 &&
          !isAbove.has(key) &&
          !(isAbove.size > 0 && above.some((each) => isAbove.has(each)));
        if (!isAlone) writes.put(where, replaced);
      } else (this.#parts[this.partOf[index] as number] as Group).blocked = "changed";
    }
  }

  /** The first step of a part at each path: what the path goes back to. */
  #firsts(part: number): readonly number[] {
    const steps = this.stepsOf(part);
    if (steps.length === 1) return steps;
    const seen = new Set<string>();
    return steps.filter((index) => {
      const { key } = this.#facts[index] as PathFacts;
      return !seen.has(key) && seen.add(key);
    });
  }

  /**
   * The last step that took away what is at a path, if it is there again once the part of that step
   * went back. A part that made it as well leaves nothing there.
   */
  #lastBack(path: Path): number | undefined {
    const steps = this.#at.get(keyOf(path)) ?? [];
    const last = steps.at(-1);
    if (last === undefined) return undefined;
    const first = steps.find((index) => this.partOf[index] === this.partOf[last]) as number;
    return (this.steps[first] as Step).inverse.op === "delete" ? undefined : last;
  }

  /**
   * An earlier step of another part that made what goes back here point at this target. Once that
   * went as well, it points at what it did before.
   */
  #pointsAway(index: number, target: Path): number | undefined {
    const { path } = (this.steps[index] as Step).patch;
    return [path, [...path, "track"], [...path, "source"]]
      .flatMap((each) => this.#at.get(keyOf(each)) ?? [])
      .find((each) => {
        if (each >= index || this.partOf[each] === this.partOf[index]) return false;
        const { patch, inverse } = this.steps[each] as Step;
        const pointsAt = ({ op, value }: { op: string; value?: unknown }) =>
          op !== "delete" && targetsAt(patch.path, value).some((to) => keyOf(to) === keyOf(target));
        return pointsAt(patch) && !pointsAt(inverse);
      });
  }

  #findPointers(part: number, known: ReadonlySet<string>): void {
    const group = this.#parts[part] as Group;
    for (const index of this.#firsts(part)) {
      const { patch, inverse } = this.steps[index] as Step;
      const { path } = patch;
      if (inverse.op !== "delete") {
        for (const target of targetsAt(path, inverse.value)) {
          if (getIn(this.#state, target) !== undefined) continue;
          const last = this.#lastBack(target);
          if (last !== undefined) {
            this.#need(index, last);
            continue;
          }
          if (known.has(linkFrom(path, target))) continue;
          const way = this.#pointsAway(index, target);
          if (way === undefined) group.blocked ??= "inUse";
          else this.#need(index, way);
        }
        continue;
      }
      let along: ReadonlySet<number> | undefined;
      for (const { owner, link } of pointingAt(this.#state, path)) {
        if (known.has(link)) continue;
        const paths = [owner, ...["track", "source", "from", "to"].map((key) => [...owner, key])];
        const steps = paths.flatMap((each) => this.#at.get(keyOf(each)) ?? []);
        if (steps.length > 0) along ??= this.closure(part);
        const isLetGo = steps
          .filter((each) => along?.has(this.partOf[each] as number))
          .some((each) => {
            const back = (this.steps[each] as Step).inverse;
            if (back.op === "delete") return true;
            const targets = targetsAt(back.path, back.value).map(keyOf);
            const now = targetsAt(back.path, getIn(this.#state, back.path)).map(keyOf);
            return now.includes(keyOf(path)) && !targets.includes(keyOf(path));
          });
        if (!isLetGo) {
          group.blocked ??= "inUse";
          break;
        }
      }
    }
  }

  /** Where the clips of a part are once it went back, for those that it moves or brings back. */
  #backPlaces(part: number): ReadonlyMap<string, BackPlace> {
    const cached = this.#places.get(part);
    if (cached) return cached;
    const places = this.#knownBack(part) ?? this.#findBackPlaces(part);
    this.#places.set(part, places);
    return places;
  }

  /** Thousands of clips that moved one by one mostly go back to where they did a change ago. */
  #knownBack(part: number): ReadonlyMap<string, BackPlace> | undefined {
    const [index = 0, second] = this.stepsOf(part);
    if (second !== undefined) return undefined;
    const { clip } = this.#facts[index] as PathFacts;
    if (clip === undefined) return NO_PLACES;
    const step = this.steps[index] as Step;
    const known = knownBacks.get(step);
    if (!known) return undefined;
    const [, timeline = "", , id = "", field] = step.patch.path;
    const base = this.#baseOf(clip, timeline, id, field === undefined ? index : undefined);
    return known.base === base ? known.places : undefined;
  }

  #findBackPlaces(part: number): ReadonlyMap<string, BackPlace> {
    const firsts = this.#firsts(part);
    if (firsts.every((index) => (this.#facts[index] as PathFacts).clip === undefined)) {
      return NO_PLACES;
    }
    const wholes = new Map<string, number>();
    const clips = new Map<string, { timeline: string; id: string; fields: Partial<ClipState> }>();
    for (const index of firsts) {
      const { patch, inverse } = this.steps[index] as Step;
      const { clip: key } = this.#facts[index] as PathFacts;
      if (key === undefined) continue;
      const [, timeline = "", , id = "", field] = patch.path;
      const isWhole = field === undefined;
      const known = clips.get(key) ?? { timeline, id, fields: {} };
      if (isWhole) wholes.set(key, index);
      else if (inverse.op !== "delete") {
        known.fields = { ...known.fields, [field]: inverse.value };
      }
      clips.set(key, known);
    }
    const places = new Map<string, BackPlace>();
    for (const [key, { timeline, id, fields }] of clips) {
      const base = this.#baseOf(key, timeline, id, wholes.get(key));
      const place = base ? placeOf({ ...(base as ClipState), ...fields }) : undefined;
      places.set(key, { timeline, id, place, fields });
      if (firsts.length === 1)
        knownBacks.set(this.steps[firsts[0] as number] as Step, { base, places });
    }
    return places;
  }

  /** The clip that goes back, apart from the fields that go back by themselves. */
  #baseOf(key: string, timeline: string, id: string, first: number | undefined): unknown {
    const now = entryOf(this.#state.timelines, timeline)?.clips[id];
    const whole = first ?? (now ? undefined : this.#at.get(key)?.at(-1));
    if (whole === undefined) return now;
    const { inverse } = this.steps[whole] as Step;
    return inverse.op === "delete" ? undefined : inverse.value;
  }

  /** Two clips cannot share a moment of a track, so what is where a clip goes back to has to go. */
  #findRoom(part: number): void {
    const group = this.#parts[part] as Group;
    const places = this.#backPlaces(part);
    if (places.size === 0) return;
    for (const { timeline, id, place } of places.values()) {
      const now = entryOf(this.#state.timelines, timeline);
      if (!place || !now) continue;
      const before = this.#placeNow(timeline, id);
      for (const other of clipsAt(now, place, id)) {
        if (before && overlaps(before, other)) continue;
        const key = keyOf(["timelines", timeline, "clips", other.id]);
        const isClear = (back: BackPlace | undefined) =>
          back !== undefined && (!back.place || !overlaps(back.place, place));
        if (isClear(places.get(key))) continue;
        const way =
          this.#placing(timeline, other.id).find((each) =>
            isClear(this.#backPlaces(each).get(key)),
          ) ?? this.#ownWay(part, timeline, id, other);
        if (way === undefined) group.blocked ??= "inUse";
        else group.needs.add(way);
      }
    }
    if (places.size > 1) this.#findOwnRoom(part, places);
  }

  /** Another part that moved the same clip, and with which it goes back to where nothing is. */
  #ownWay(part: number, timeline: string, id: string, other: Place): number | undefined {
    const key = keyOf(["timelines", timeline, "clips", id]);
    const now = entryOf(this.#state.timelines, timeline)?.clips[id];
    const { fields } = this.#backPlaces(part).get(key) ?? {};
    return this.#placing(timeline, id).find((each) => {
      if (each === part) return false;
      const place = placeOf({ ...now, ...this.#backPlaces(each).get(key)?.fields, ...fields });
      return place !== undefined && !overlaps(place, other);
    });
  }

  /**
   * Clips that were in each other's way already when this part took them away would come back like
   * that. They do not on their own, only together with what put them there, see settle().
   */
  #findOwnRoom(part: number, places: ReadonlyMap<string, BackPlace>): void {
    const group = this.#parts[part] as Group;
    const byTrack = new Map<string, { timeline: string; id: string; place: Place }[]>();
    for (const { timeline, id, place } of places.values()) {
      if (!place) continue;
      const track = keyOf([timeline, place.track]);
      const known = byTrack.get(track);
      if (known) known.push({ timeline, id, place });
      else byTrack.set(track, [{ timeline, id, place }]);
    }
    for (const clips of byTrack.values()) {
      clips.sort((a, b) => compare(a.place.from, b.place.from));
      let last = clips[0];
      for (const clip of clips.slice(1)) {
        const { timeline, id, place } = clip;
        if (last && overlaps(last.place, place)) {
          const [one, other] = [this.#placeNow(timeline, last.id), this.#placeNow(timeline, id)];
          if (!one || !other || !overlaps(one, other)) {
            const way = [last.id, id]
              .flatMap((each) => this.#placing(timeline, each))
              .find((each) => each !== part);
            if (way === undefined) group.blocked ??= "inUse";
            else group.needs.add(way);
          }
        }
        if (!last || compare(place.to, last.place.to) > 0) last = clip;
      }
    }
  }

  /**
   * The room that was made for clips stays while there are clips in it, also for what can only go
   * with it: a section that got shorter first and then longer for a clip. How long people or AI
   * made a section on purpose is theirs to say, as it is for the command that does it.
   *
   * This is about each part with all that goes along with it, so it does not spread to those that need
   * it: what goes along with them can leave room enough.
   */
  #findShort(): void {
    const isRoom = (part: number) => this.#follows[this.stepsOf(part)[0] as number] === true;
    // Mostly one after the other, for clip after clip at the end: then its own step says it all.
    const onlyRoom = this.#parts.map(() => false);
    const short: number[] = [];
    for (let part = this.#parts.length - 1; part >= 0; part--) {
      const { needs, steps } = this.#parts[part] as Group;
      const first = this.steps[steps[0] as number] as Step;
      if (steps.length === 1 && !isSection(first.patch.path)) continue;
      onlyRoom[part] = isRoom(part) && [...needs].every((each) => onlyRoom[each] === true);
      if (onlyRoom[part]) {
        if (this.#isShort(first.patch.path[1] as string, [steps[0] as number])) short.push(part);
        continue;
      }
      if (!steps.some((index) => isSection((this.steps[index] as Step).patch.path))) continue;
      const timelines = new Set<string>();
      const all: number[] = [];
      for (const each of this.closure(part)) {
        for (const index of this.stepsOf(each)) {
          all.push(index);
          if (isRoom(each)) timelines.add((this.steps[index] as Step).patch.path[1] as string);
        }
      }
      all.sort((a, b) => a - b);
      if ([...timelines].some((timeline) => this.#isShort(timeline, all))) short.push(part);
    }
    for (const part of short) (this.#parts[part] as Group).blocked ??= "inUse";
  }

  /** Whether clips are past the end of a timeline once these steps went, and are not now. */
  #isShort(timeline: string, steps: readonly number[]): boolean {
    const now = entryOf(this.#state.timelines, timeline);
    const length = now && lengthOf(now);
    if (!now || !length || compare(contentEnd(now), length) > 0) return false;
    const moved = new Map<string, Place | undefined>();
    for (const index of steps.toReversed()) {
      const { path } = (this.steps[index] as Step).patch;
      const [, on, , item = ""] = path;
      if (on !== timeline || !(isWholeClip(path) || isPlaceField(path))) continue;
      const places = this.#backPlaces(this.partOf[index] as number);
      moved.set(item, places.get(keyOf(path.slice(0, 4)))?.place);
    }
    const next = this.#lengthAfter(now, timeline, steps);
    if (!next) return false;
    let end = moved.size === 0 ? contentEnd(now) : ZERO;
    if (moved.size > 0) {
      for (const { clips } of placedClips(now).values()) {
        for (const clip of clips) if (!moved.has(clip.id)) end = later(end, clip.to);
      }
      for (const place of moved.values()) if (place) end = later(end, place.to);
    }
    return compare(next, end) < 0;
  }

  /**
   * How long a timeline is once these steps went, in the order they were written. Nothing where it
   * ends with its last clip then: whatever is on it fits.
   */
  #lengthAfter(
    now: TimelineState,
    timeline: string,
    steps: readonly number[],
  ): Rational | undefined {
    let sections: Sections = now.sections;
    for (const index of steps.toReversed()) {
      sections = sectionsWithout(sections, timeline, this.steps[index] as Step);
    }
    const after = { ...now, sections: sections as TimelineState["sections"] };
    return followsContent(after) ? undefined : lengthOf(after);
  }

  /**
   * Clips that would come back past the end of the timeline, and the room that was made for them
   * cannot: people made the timeline as long as they want it since. As in #findShort, it is about a
   * part with all that goes along with it. A clip that nobody made room for was past the end when it
   * went, so it can come back to there.
   */
  #findPastEnd(): void {
    const timelines = new Map<string, { length: Rational; reach: Rational; wasMade: boolean }>();
    const cannot = new Set(this.#parts.flatMap(({ blocked }, part) => (blocked ? [part] : [])));
    const roomOf = (id: string) => {
      const known = timelines.get(id);
      if (known) return known;
      const now = entryOf(this.#state.timelines, id);
      const length = now && lengthOf(now);
      if (!now || !length || compare(contentEnd(now), length) > 0) return undefined;
      // It ends with its last clip, so a clip that comes back always fits.
      if (followsContent(now)) return undefined;
      const { length: reach, wasMade } = this.#roomFor(id, length, undefined, new Set(), cannot);
      const room = { length, reach, wasMade };
      timelines.set(id, room);
      return room;
    };
    if (!this.#follows.some(Boolean)) return;
    const past = this.#parts.flatMap((_, part) => {
      const isPast = [...this.#backPlaces(part).values()].some(({ timeline, place }) => {
        const room = place && roomOf(timeline);
        return room !== undefined && compare(place!.to, room.length) > 0;
      });
      return isPast ? [part] : [];
    });
    if (past.length === 0) return;
    const neededBy = this.#neededBy();
    const candidates = new Set(past);
    for (const part of candidates) {
      for (const each of neededBy[part] as number[]) candidates.add(each);
    }
    for (const part of candidates) {
      const group = this.#parts[part] as Group;
      if (!group.blocked && this.#isPastEnd(this.closure(part), roomOf, cannot))
        group.blocked = "inUse";
    }
  }

  /**
   * The same for clips that had room when they were taken back, where nothing had to be made for
   * them: the timeline ended with its last clip, and people gave it a length since. Where this origin
   * made it longer on purpose, that comes along, and where it made it shorter itself, nothing is in
   * the way: that is how it left it.
   */
  #findNoRoom(): void {
    if (this.#fitted.size === 0) return;
    const cannot = new Set(this.#parts.flatMap(({ blocked }, part) => (blocked ? [part] : [])));
    const isOut = (part: number) =>
      [...this.#backPlaces(part)].some(([key, { timeline, place }]) => {
        const now = place && this.#fitted.has(key) && entryOf(this.#state.timelines, timeline);
        const length = now && !followsContent(now) ? lengthOf(now) : undefined;
        return place && length && compare(place.to, length) > 0;
      });
    const past = this.#parts.flatMap((_, part) => (isOut(part) ? [part] : []));
    for (const part of past) {
      const group = this.#parts[part] as Group;
      if (group.blocked) continue;
      const along = this.#roomAlong(part, cannot);
      if (along) for (const each of along) group.needs.add(each);
      else group.blocked = "inUse";
    }
    if (past.length > 0) this.#spreadBlocked();
  }

  /** What else has to go for the clips of a part to have room, undefined where nothing makes it. */
  #roomAlong(part: number, cannot: ReadonlySet<number>): readonly number[] | undefined {
    const gone = new Set(this.closure(part));
    const more: number[] = [];
    const ends = new Map<string, Rational>();
    for (const each of [...gone].toSorted((a, b) => b - a)) {
      for (const [key, { timeline, place }] of this.#backPlaces(each)) {
        if (!place || !this.#fitted.has(key)) continue;
        ends.set(timeline, later(ends.get(timeline) ?? ZERO, place.to));
      }
    }
    for (const [timeline, end] of ends) {
      const now = entryOf(this.#state.timelines, timeline);
      if (!now) continue;
      const length = () => {
        const steps = [...gone].flatMap((each) => this.stepsOf(each)).toSorted((a, b) => a - b);
        return this.#lengthAfter(now, timeline, steps);
      };
      const reached = length();
      if (!reached || compare(reached, end) >= 0) continue;
      // Room that was only made for clips comes by itself, see settle().
      const room = this.#roomFor(timeline, reached, end, gone, cannot);
      if (compare(room.length, end) >= 0) continue;
      const going = new Set([...gone, ...room.parts]);
      if (this.#isOwnDoing(now, timeline, going, end)) continue;
      let fits = false;
      for (const index of this.#sectionSteps(timeline).toReversed()) {
        const each = this.partOf[index] as number;
        if (gone.has(each)) continue;
        const closure = this.closure(each);
        if ([...closure].some((one) => cannot.has(one))) continue;
        for (const one of closure) {
          gone.add(one);
          going.add(one);
        }
        more.push(each);
        const next = length();
        fits = !next || compare(next, end) >= 0 || this.#isOwnDoing(now, timeline, going, end);
        if (fits) break;
      }
      if (!fits) return undefined;
    }
    return more;
  }

  /**
   * Whether there is room up to `end` but for what this origin did itself: what it did that is there
   * now, or these parts on their way.
   */
  #isOwnDoing(
    now: TimelineState,
    timeline: string,
    gone: ReadonlySet<number>,
    end: Rational,
  ): boolean {
    // Only of what was taken back can anybody say what else there is now.
    if (this.#fitted.size === 0) return false;
    let own = this.#ownLengths.get(timeline);
    if (!own) {
      own = lengthsStanding(this.#own, timeline, this.#written);
      this.#ownLengths.set(timeline, own);
    }
    const going = this.#sectionSteps(timeline)
      .filter((index) => gone.has(this.partOf[index] as number))
      .map((index) => ({ step: this.steps[index] as Step, unit: this.#units[index] as number }));
    const longest = longestOf(now, timeline, [own, going.toReversed()]);
    return !longest || compare(longest, end) >= 0;
  }

  #sectionSteps(timeline: string): readonly number[] {
    return this.steps.flatMap(({ patch: { path } }, index) =>
      path[1] === timeline && isSection(path) ? [index] : [],
    );
  }

  #isPastEnd(
    gone: ReadonlySet<number>,
    roomOf: (
      timeline: string,
    ) => { length: Rational; reach: Rational; wasMade: boolean } | undefined,
    cannot: ReadonlySet<number>,
  ): boolean {
    const places = new Map<string, BackPlace>();
    // The first write says where a clip goes back to.
    for (const part of [...gone].toSorted((a, b) => b - a)) {
      for (const [key, back] of this.#backPlaces(part)) places.set(key, back);
    }
    const ends = new Map<string, Rational>();
    for (const { timeline, place } of places.values()) {
      if (place) ends.set(timeline, later(ends.get(timeline) ?? ZERO, place.to));
    }
    const steps = [...gone].flatMap((part) => this.stepsOf(part)).toSorted((a, b) => a - b);
    return [...ends].some(([timeline, end]) => {
      const now = entryOf(this.#state.timelines, timeline);
      const room = roomOf(timeline);
      if (!now || !room) return false;
      const isSteady = !steps.some((index) => {
        const { path } = (this.steps[index] as Step).patch;
        return path[1] === timeline && isSection(path);
      });
      const length = isSteady ? room.length : this.#lengthAfter(now, timeline, steps);
      if (!length) return false;
      const own = isSteady ? undefined : this.#roomFor(timeline, length, end, gone, cannot);
      const { wasMade, reach } = own ? { wasMade: own.wasMade, reach: own.length } : room;
      if (!wasMade || compare(reach, end) >= 0) return false;
      const { parts } = own ?? this.#roomFor(timeline, length, end, gone, cannot);
      return !this.#isOwnDoing(now, timeline, new Set([...gone, ...parts]), end);
    });
  }

  /** For each part, those that cannot go without it. */
  #neededBy(): readonly number[][] {
    const neededBy = this.#parts.map((): number[] => []);
    this.#parts.forEach(({ needs }, part) => {
      for (const needed of needs) (neededBy[needed] as number[]).push(part);
    });
    return neededBy;
  }

  /** A part cannot go without what has to go along with it. */
  #spreadBlocked(): void {
    const neededBy = this.#neededBy();
    const open = this.#parts.flatMap(({ blocked }, part) => (blocked ? [part] : []));
    for (let part = open.pop(); part !== undefined; part = open.pop()) {
      const { blocked } = this.#parts[part] as Group;
      for (const each of neededBy[part] as number[]) {
        const group = this.#parts[each] as Group;
        if (group.blocked) continue;
        group.blocked = blocked;
        open.push(each);
      }
    }
  }
}

interface BackPlace {
  readonly timeline: string;
  readonly id: string;
  /** Undefined where it is not there any more. */
  readonly place: Place | undefined;
  /** What the part itself says of that, for a clip that it does not bring back as a whole. */
  readonly fields: Partial<ClipState>;
}

const isPath = (selection: PartSelection): selection is Path => Array.isArray(selection);

/** What came as one selection or several, as several. */
export const selectionsOf = (
  which: PartSelection | readonly PartSelection[],
): readonly PartSelection[] => {
  if (!Array.isArray(which)) return [which as ObjectRef];
  const isOne = which.length > 0 && which.every((item) => typeof item === "string");
  return isOne ? [which as Path] : (which as readonly PartSelection[]);
};

/**
 * The steps of what was taken back that a new change of the same origin leaves as they were, by
 * whole units: where it wrote itself, doing the old one again would be going back over it.
 */
export function untouchedBy<T extends PartsEntry>(
  entries: readonly T[],
  paths: readonly Path[],
  slice: (entry: T, keep: (index: number) => boolean) => T | undefined,
): readonly T[] {
  const written = new Set(paths.map(keyOf));
  const above = new Set(
    paths.flatMap((path) => path.map((_, index) => keyOf(path.slice(0, index)))),
  );
  return entries.flatMap((entry) => {
    const gone = new Set<number>();
    const unitOf = (index: number) => entry.parts?.[index] ?? 0;
    entry.steps.forEach(({ patch: { path } }, index) => {
      const isTouched =
        above.has(keyOf(path)) ||
        path.some((_, depth) => written.has(keyOf(path.slice(0, depth + 1))));
      if (isTouched) gone.add(unitOf(index));
    });
    const left = slice(entry, (index) => !gone.has(unitOf(index)));
    return left ? [left] : [];
  });
}
