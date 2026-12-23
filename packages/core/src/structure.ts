import {
  RETIRED_ASSET_FIELDS,
  currentChange,
  currentScene,
  currentSound,
  isRetiredSource,
  isRetiredTransition,
  isRetiredValue,
  withoutBuses,
  withoutChangesOf,
  currentNote,
} from "@animaquill/schema";
import type { ClipState, JoinState, ProjectState, TimelineState } from "./model.ts";

/** Where something is in a project: keys from the root down. */
export type Path = readonly string[];

type Tree = { readonly [key: string]: Tree };

const ANY = "*";
const fields: Tree = {};

/**
 * Levels that not everything has from the start, such as the properties of a clip, or what a
 * version changes. Two people who both make the first map of such a level end up with one of the two
 * maps, and whatever is in the other one is gone. So these have no map of their own: what they hold
 * sits in the nearest map above, each value under its path from there, such as `properties/opacity`
 * in a clip, or `language.en/clips/c1/hidden` in the versions of a timeline. There is nothing to
 * create, and two values can never get in each other's way.
 *
 * Documents from before this have maps here, one inside the other. `ProjectStore` reads those too.
 */
const FLAT = new WeakSet<Tree>();
const flat = (tree: Tree = {}): Tree => {
  FLAT.add(tree);
  return tree;
};

/**
 * A flat level that is there of its own, also without anything in it: the strings of a language,
 * whose file means something when it is empty too. Its key in the map above, without anything
 * after it, says that it is there. Documents from before this have a map under that key, which says
 * the same. Each value in it can only make it be there, never take it away: two people never fight
 * over it, and it only goes when somebody takes it away as a whole.
 */
const STANDING = new WeakSet<Tree>();
const standing = (tree: Tree = {}): Tree => {
  STANDING.add(tree);
  return flat(tree);
};

const properties = flat();
const withProperties: Tree = { properties };

/**
 * What a version changes. A version comes into being with its first change, from anyone, so not
 * even it has a map: its scope, the length of sections, and what it changes about clips, also
 * about each of their properties, each sit on their own.
 */
const version = flat({ sections: flat(), clips: flat({ [ANY]: flat({ properties }) }) });

/**
 * Which levels of a project are maps of their own in the Yjs document. Two people can change two
 * keys of a map at the same time and both changes stay. Everything below these levels is one
 * value: all keys of a property are one value, so a conflict is always about one property.
 */
const CONTAINERS: Tree = {
  manifest: fields,
  assets: flat(),
  /**
   * The fields of a note each sit on their own, `notes/<id>/status`: AI answers one while people
   * change what it says, and edits of the timeline take it along. See `withWholeNotes` for what two
   * windows can leave of one.
   */
  notes: flat({ [ANY]: flat() }),
  scenes: fields,
  sounds: fields,
  files: fields,
  /** The strings of a language, each on its own. The language is there with its file, see `standing`. */
  locales: { [ANY]: standing() },
  timelines: {
    [ANY]: {
      sections: { [ANY]: fields },
      tracks: { [ANY]: withProperties },
      /**
       * The effects of a clip sit flat in its map, each field on its own: `effects/<id>/type`,
       * `enabled` and `order`. Two people can add, turn off and move effects of the same clip at
       * the same time, and what they take is in `properties`, as `effect.<id>.<parameter>`.
       */
      clips: { [ANY]: { properties, effects: flat({ [ANY]: flat() }) } },
      /**
       * Documents from before joins have no map for them, and two people who both made the first
       * one would lose what is in one of the two. So joins sit flat in the map of their timeline,
       * each field on its own: `joins/<id>/from`, `to`, `track`, and `transition` for all the rest.
       */
      joins: flat({ [ANY]: flat() }),
      markers: { [ANY]: fields },
      overrides: { [ANY]: version },
    },
  },
};

/**
 * What documents can still have that is no part of a project any more: the fades of clips and the
 * transitions of a timeline, from before transitions came as they are now (2026-11-08), where the
 * files of assets were kept besides the project, the libraries of a project, and the buses, beats and groups of tracks of timelines, and the list of the fonts of a project, which assets say themselves (2026-12-22). The effects of a
 * clip were one list under `effects` before they sat flat (2026-11-09): that key holds no map, and
 * reading it finds nothing, so it needs nothing here. They stay in the document, where a page that is still open from before goes on writing
 * them, and nothing reads them. Everything under one of these is gone as well. What is only part of
 * a value goes by `withoutRetired`, and clips that have nothing left by `withoutRetiredClips`.
 */
const RETIRED: Tree = {
  manifest: { defaultStorage: {}, fonts: {} },
  places: {},
  libraries: {},
  lock: {},
  timelines: {
    [ANY]: {
      transitions: {},
      beatGrid: {},
      tracks: { [ANY]: { sends: {}, output: {}, group: {} } },
      clips: { [ANY]: { fadeIn: {}, fadeOut: {} } },
    },
  },
};

/** Whether this path is about something that a project no longer has. See `RETIRED`. */
export function isRetired(path: Path): boolean {
  let node: Tree | undefined = RETIRED;
  for (const key of path) {
    node = Object.hasOwn(node, key) ? node[key] : node[ANY];
    if (!node) return false;
    if (Object.keys(node).length === 0) return true;
  }
  return false;
}

/**
 * A value of the document without what the format has no more, see `RETIRED`: undefined when there
 * is nothing left of it, and then it is as if it were not there.
 */
export function withoutRetired(path: Path, value: unknown): unknown {
  if (typeof value !== "object" || value === null) return value;
  if (path[0] === "timelines") return withoutRetiredIn(path.slice(2), value);
  if (path[0] === "assets" && path.length === 2) return assetOf(value);
  if (path[0] === "scenes" && path.length === 2) return currentScene(value);
  if (path[0] === "sounds" && path.length === 2) return currentSound(value);
  return value;
}

/** The same for a value of a timeline, by its path from there. */
function withoutRetiredIn([level, , field, , what]: Path, value: object): unknown {
  if (level === "overrides" && field === "clips" && what === "source") {
    return currentChange(value, isRetiredSource);
  }
  if (level === "overrides" && field === "clips" && what === "properties") {
    return currentChange(value, isRetiredValue);
  }
  if (field === "properties") return isRetiredValue(value) ? undefined : value;
  if (level === "clips" && (field === "enter" || field === "exit")) {
    return isRetiredTransition(value) ? undefined : value;
  }
  if (level === "mix" && field === undefined) return withoutBuses(value);
  return value;
}

function assetOf(value: object): object {
  if (!RETIRED_ASSET_FIELDS.some((field) => Object.hasOwn(value, field))) return value;
  return Object.fromEntries(
    Object.entries(value).filter(([field]) => !RETIRED_ASSET_FIELDS.includes(field)),
  );
}

const cleared = new WeakMap<object, object>();

/**
 * A project without the clips that have nothing left to show, because their source is one that the
 * format has no more, without the joins at their edges and what versions change about them, and
 * without joins that are such a transition. They stay in the document, as all of `RETIRED` does. The
 * same project gives the same object, and one without any is that itself.
 */
export function withoutRetiredClips(state: ProjectState): ProjectState {
  const known = cleared.get(state);
  if (known) return known as ProjectState;
  let timelines: Record<string, TimelineState> | undefined;
  for (const [id, timeline] of Object.entries(state.timelines ?? {})) {
    const now = timelineWithoutRetired(timeline);
    if (now !== timeline) (timelines ??= { ...state.timelines })[id] = now;
  }
  const now = timelines ? { ...state, timelines } : state;
  cleared.set(state, now);
  return now;
}

function timelineWithoutRetired(timeline: TimelineState): TimelineState {
  const known = cleared.get(timeline);
  if (known) return known as TimelineState;
  const gone = new Set<string>();
  // A plain walk: this runs with every change, and a timeline has thousands of clips.
  const all = timeline.clips;
  for (const id in all) if (isRetiredSource(all[id]?.source)) gone.add(id);
  const allJoins = Object.entries(timeline.joins ?? {});
  const joins = allJoins.filter(
    ([, { from, to, transition }]) =>
      !gone.has(from ?? "") && !gone.has(to ?? "") && !isRetiredTransition(transition),
  );
  let now = timeline;
  if (gone.size > 0 || joins.length < allJoins.length) {
    const clips = Object.entries(all).filter(([id]) => !gone.has(id));
    const { joins: _joins, ...rest } = timeline;
    now = {
      ...rest,
      clips: Object.fromEntries<ClipState>(clips),
      overrides: Object.fromEntries(
        Object.entries(timeline.overrides).map(([name, changes]) => [
          name,
          withoutChangesOf(changes, gone),
        ]),
      ),
      ...(joins.length > 0 && { joins: Object.fromEntries<JoinState>(joins) }),
    };
  }
  cleared.set(timeline, now);
  return now;
}

function nodeAt(path: Path): Tree | undefined {
  let node: Tree | undefined = CONTAINERS;
  for (const key of path) {
    // An id can be anything, also a name that every object has.
    node = Object.hasOwn(node, key) ? node[key] : node[ANY];
    if (!node) return undefined;
  }
  return node;
}

/** Whether this path is a level of its own, as opposed to one value. */
export const isContainer = (path: Path): boolean => nodeAt(path) !== undefined;

/**
 * A level of a project, to go down from one key at a time, where looking up each path from the top
 * would take long: a timeline has thousands of clips. Undefined where the path is one value.
 */
export type Level = Tree;

export const levelAt = (path: Path): Level | undefined => nodeAt(path);

/** The level under a key of a level, as `nodeAt` finds it. */
export const levelIn = (level: Level, key: string): Level | undefined =>
  Object.hasOwn(level, key) ? level[key] : level[ANY];

/** See `isFlat` and `isStanding`. */
export const isFlatLevel = (level: Level): boolean => FLAT.has(level);
export const isStandingLevel = (level: Level): boolean => STANDING.has(level);

/** Whether what this level holds sits in the nearest map above it. See `flat`. */
export const isFlat = (path: Path): boolean => {
  const node = nodeAt(path);
  return node !== undefined && FLAT.has(node);
};

/** Whether this flat level is there also when it is empty. See `standing`. */
export const isStanding = (path: Path): boolean => {
  const node = nodeAt(path);
  return node !== undefined && STANDING.has(node);
};

/**
 * Where it is written down who wrote that a standing level is there. Not the level itself: that it is
 * there says nothing about who wrote what is in it.
 */
export const writePathOf = (path: Path): Path => (isStanding(path) ? [...path, ""] : path);

/**
 * The things a place is a part of that have a map of their own: the timeline and the clip of a
 * field of a clip. Unlike a version or a join, which are there with whatever is written in them,
 * these come as a whole, and a field alone does not make one.
 */
export function wholesAbove(path: Path): readonly Path[] {
  const found: Path[] = [];
  let level: Tree | undefined = CONTAINERS;
  for (let index = 0; index < path.length - 1; index++) {
    const key = path[index] as string;
    const isNamed: boolean = !Object.hasOwn(level, key);
    level = isNamed ? level[ANY] : level[key];
    if (!level || FLAT.has(level)) break;
    if (isNamed) found.push(path.slice(0, index + 1));
  }
  return found;
}

const SEPARATOR = "/";

/**
 * Which note a key of the map at a path holds whole, as its path from there: documents from before
 * 2026-12-23 have each note as one value. The fields of their own count over what is in it, and the
 * first write to such a note takes it apart, see `ProjectStore`.
 */
export function wholeNoteParts(path: Path, key: string): Path | undefined {
  const parts = key.split(SEPARATOR);
  const [top, , more] = [...path, ...parts];
  return top === "notes" && path.length + parts.length === 2 && more === undefined
    ? parts
    : undefined;
}

/** The fields of a note that a document holds whole; nothing for anything else. */
export function wholeNote(value: unknown): Readonly<Record<string, unknown>> | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  // Not a map of its own, nor a list.
  if (Object.getPrototypeOf(value) !== Object.prototype) return undefined;
  return currentNote(value) as Readonly<Record<string, unknown>>;
}

/** The key of a value of flat levels in the nearest map above them: its path from there. */
export const flatKey = (parts: Path): string => parts.join(SEPARATOR);

/**
 * Which value a key of the map at a path stands for, as its path from there, when it is the key of
 * a value of flat levels. In a map of its own only a flat level starts one, next to the fields. A
 * map that an older document has for a flat level holds nothing else. The last part is the rest of
 * the key, whatever it holds: the name of a string can have the separator in it, ids cannot.
 */
export function flatParts(path: Path, key: string): Path | undefined {
  const parts: string[] = [];
  let level = path;
  let rest = key;
  for (;;) {
    const index = rest.indexOf(SEPARATOR);
    const head = index < 0 ? undefined : rest.slice(0, index);
    if (head === undefined || !isFlat([...level, head])) break;
    parts.push(head);
    level = [...level, head];
    rest = rest.slice(index + 1);
  }
  // A level is no value. What stands for one is something an older document has, or nothing.
  if (!isFlat(level) || isFlat([...level, rest])) return undefined;
  return [...parts, rest];
}
