import { Track, canHold } from "@animaquill/schema";
import { effectFilesOf } from "./effect-files.ts";
import { entryOf, type ClipState, type ProjectState, type TimelineState } from "./model.ts";
import { getIn } from "./patch.ts";
import type { Path } from "./structure.ts";
import { usesOfFont } from "./text/fonts.ts";

const NONE: readonly string[] = [];

/** One thing that points at another, which is not there. */
const link = (from: string, to: Path) => `${from} -> ${to.join("/")}`;

/** What a source needs. Plugin sources can hold anything, so only the known kinds are read. */
function targetsOf(source: unknown): readonly Path[] {
  const { kind, media, scene, sound, timeline } = (source ?? {}) as {
    readonly kind?: string;
    readonly media?: { readonly asset?: string };
    readonly scene?: string;
    readonly sound?: string;
    readonly timeline?: string;
  };
  switch (kind) {
    case "video":
    case "image":
    case "audio":
      return media?.asset === undefined ? [] : [["assets", media.asset]];
    case "scene":
      return scene === undefined ? [] : [["scenes", scene]];
    case "sound":
      return sound === undefined ? [] : [["sounds", sound]];
    case "timeline":
      return timeline === undefined ? [] : [["timelines", timeline]];
    default:
      return [];
  }
}

/** Every source in a project, and where it is: clips, and what versions change about them. */
function* sourcesIn(state: ProjectState): Generator<readonly [string, unknown]> {
  for (const [id, timeline] of Object.entries(state.timelines)) {
    for (const clip of Object.values(timeline.clips)) {
      yield [`timelines/${id}/clips/${clip.id}`, clip.source];
    }
    for (const [name, { clips }] of Object.entries(timeline.overrides)) {
      for (const [clip, changes] of Object.entries(clips ?? {})) {
        const from = `timelines/${id}/overrides/${name}/clips/${clip}`;
        if (changes.source) yield [from, changes.source.value];
      }
    }
  }
}

/** Every asset that an effect of a clip takes, and where it is. */
function* effectAssetsIn(state: ProjectState): Generator<readonly [string, Path]> {
  for (const [id, timeline] of Object.entries(state.timelines)) {
    for (const clip of Object.values(timeline.clips)) {
      for (const { asset } of effectFilesOf(clip)) {
        yield [`timelines/${id}/clips/${clip.id}`, ["assets", asset]];
      }
    }
  }
}

/** A state does not change, and a file can take away thousands of assets from a big project. */
const usersByState = new WeakMap<ProjectState, ReadonlyMap<string, readonly string[]>>();

function usersIn(state: ProjectState): ReadonlyMap<string, readonly string[]> {
  const cached = usersByState.get(state);
  if (cached) return cached;
  const users = new Map<string, string[]>();
  const note = (from: string, target: Path) => {
    const key = target.join("/");
    const known = users.get(key);
    if (known) known.push(from);
    else users.set(key, [from]);
  };
  for (const [from, source] of sourcesIn(state)) {
    for (const target of targetsOf(source)) note(from, target);
  }
  for (const [from, target] of effectAssetsIn(state)) note(from, target);
  usersByState.set(state, users);
  return users;
}

const usersOf = (state: ProjectState, target: Path) =>
  (usersIn(state).get(target.join("/")) ?? NONE).map((from) => link(from, target));

/** Whether clips, or what versions change about them, use something. Fonts are used by name. */
export const isInUse = (state: ProjectState, target: Path): boolean =>
  usersIn(state).has(target.join("/")) ||
  (target[0] === "assets" && usesOfFont(state, target[1] ?? "").length > 0);

/** What something else in the project points at, and which of its own fields do that. */
export interface PointingAt {
  /** Where what points is: a clip, a join, or what a version changes about a clip. */
  readonly owner: Path;
  /** The same as in `danglingAt`, for a target that is gone. */
  readonly link: string;
}

interface TimelineUsers {
  readonly ofTrack: ReadonlyMap<string, readonly Path[]>;
  readonly ofClip: ReadonlyMap<string, readonly Path[]>;
}

const usersByTimeline = new WeakMap<TimelineState, TimelineUsers>();

/** What is on each track, and the joins of each clip. */
function usersInTimeline(id: string, timeline: TimelineState): TimelineUsers {
  const cached = usersByTimeline.get(timeline);
  if (cached) return cached;
  const ofTrack = new Map<string, Path[]>();
  const ofClip = new Map<string, Path[]>();
  const put = (users: Map<string, Path[]>, target: string | undefined, owner: Path) => {
    if (target === undefined) return;
    const known = users.get(target);
    if (known) known.push(owner);
    else users.set(target, [owner]);
  };
  for (const clip of Object.values(timeline.clips)) {
    put(ofTrack, clip.track, ["timelines", id, "clips", clip.id]);
  }
  for (const [join, { from, to, track }] of Object.entries(timeline.joins ?? {})) {
    const owner = ["timelines", id, "joins", join];
    put(ofTrack, track, owner);
    put(ofClip, from, owner);
    if (to !== from) put(ofClip, to, owner);
  }
  const users = { ofTrack, ofClip };
  usersByTimeline.set(timeline, users);
  return users;
}

/**
 * What would point at nothing if the thing at a path went: the other way round from `danglingAt`,
 * and quick for every one of thousands of paths.
 */
export function pointingAt(state: ProjectState, target: Path): readonly PointingAt[] {
  const [root, id = "", level, item = ""] = target;
  const isWhole =
    target.length === 2 && ["assets", "scenes", "sounds", "timelines"].includes(root ?? "");
  if (isWhole) {
    return (usersIn(state).get(target.join("/")) ?? NONE).map((from) => ({
      owner: from.split("/"),
      link: link(from, target),
    }));
  }
  const timeline = root === "timelines" ? entryOf(state.timelines, id) : undefined;
  if (!timeline || target.length !== 4 || (level !== "tracks" && level !== "clips")) return [];
  const { ofTrack, ofClip } = usersInTimeline(id, timeline);
  const owners = (level === "tracks" ? ofTrack : ofClip).get(item) ?? [];
  return owners.map((owner) => ({ owner, link: link(owner.join("/"), target) }));
}

/** What a value at a path points at: a clip at its track and its source, a join at its clips. */
export function targetsAt(path: Path, value: unknown): readonly Path[] {
  const [root, id = "", level, , field] = path;
  if (root !== "timelines") return [];
  const inTimeline = (kind: "tracks" | "clips", item: unknown): readonly Path[] =>
    typeof item === "string" ? [["timelines", id, kind, item]] : [];
  if (path.length === 2) {
    const { clips } = (value ?? {}) as Partial<TimelineState>;
    return Object.values(clips ?? {}).flatMap((clip) => targetsOf(clip.source));
  }
  if (level === "clips" && path.length === 4) {
    const { track, source } = (value ?? {}) as Partial<ClipState>;
    return [...inTimeline("tracks", track), ...targetsOf(source)];
  }
  if (level === "clips" && path.length === 5) {
    if (field === "track") return inTimeline("tracks", value);
    return field === "source" ? targetsOf(value) : [];
  }
  if (level === "joins" && path.length === 5) {
    if (field === "track") return inTimeline("tracks", value);
    return field === "from" || field === "to" ? inTimeline("clips", value) : [];
  }
  if (level === "overrides" && path.length === 7 && path[6] === "source") {
    return targetsOf((value as { readonly value?: unknown } | undefined)?.value);
  }
  return [];
}

/** How `danglingAt` names what something at a path would point at, when that is not there. */
export function linkFrom(path: Path, target: Path): string {
  const owner = path[2] === "overrides" ? path.slice(0, 6) : path.slice(0, 4);
  return link(owner.join("/"), target);
}

const missing = (state: ProjectState, from: string, source: unknown) =>
  targetsOf(source)
    .filter((target) => getIn(state, target) === undefined)
    .map((target) => link(from, target));

function danglingFromClip(
  state: ProjectState,
  id: string,
  timeline: TimelineState,
  clip: ClipState,
): readonly string[] {
  const from = `timelines/${id}/clips/${clip.id}`;
  const home = ["timelines", id, "tracks", clip.track];
  const track = entryOf(timeline.tracks, clip.track);
  const kind = (clip.source as { readonly kind?: string } | undefined)?.kind;
  // A track that cannot hold a clip takes the whole timeline out of the files.
  const fits = !track || kind === undefined || canHold(track.kind, kind);
  return [
    ...(track ? [] : [link(from, home)]),
    ...(fits ? [] : [`${link(from, home)} of another kind`]),
    ...missing(state, from, clip.source),
    ...missingEffectFiles(state, from, clip),
  ];
}

const missingEffectFiles = (state: ProjectState, from: string, clip: ClipState) =>
  effectFilesOf(clip).flatMap(({ asset }) =>
    entryOf(state.assets, asset) ? [] : [link(from, ["assets", asset])],
  );

/** The clips and the track a join names. Only some of a join can be there, see `JoinState`. */
function danglingFromJoin(id: string, timeline: TimelineState, joinId: string): readonly string[] {
  const join = entryOf(timeline.joins, joinId);
  if (!join) return NONE;
  const from = `timelines/${id}/joins/${joinId}`;
  const clips = [join.from, join.to].flatMap((clip) =>
    clip === undefined || entryOf(timeline.clips, clip)
      ? []
      : [link(from, ["timelines", id, "clips", clip])],
  );
  return join.track === undefined || entryOf(timeline.tracks, join.track)
    ? clips
    : [...clips, link(from, ["timelines", id, "tracks", join.track])];
}

function danglingFromOverride(
  state: ProjectState,
  id: string,
  timeline: TimelineState,
  name: string,
  only: string | undefined,
): readonly string[] {
  const clips = entryOf(timeline.overrides, name)?.clips ?? {};
  const ids = only === undefined ? Object.keys(clips) : [only];
  return ids.flatMap((clip) => {
    const source = entryOf(clips, clip)?.source;
    const from = `timelines/${id}/overrides/${name}/clips/${clip}`;
    return source ? missing(state, from, source.value) : [];
  });
}

/** What is on a track that is gone. */
function usersOfTrack(id: string, timeline: TimelineState, path: Path): readonly string[] {
  const track = path.at(-1);
  return [
    ...Object.values(timeline.clips)
      .filter((clip) => clip.track === track)
      .map((clip) => link(`timelines/${id}/clips/${clip.id}`, path)),
    ...Object.entries(timeline.joins ?? {})
      .filter(([, join]) => join.track === track)
      .map(([join]) => link(`timelines/${id}/joins/${join}`, path)),
  ];
}

/** What goes from or to a clip that is gone. */
function usersOfClip(id: string, timeline: TimelineState, path: Path): readonly string[] {
  const clip = path.at(-1);
  return Object.entries(timeline.joins ?? {})
    .filter(([, join]) => join.from === clip || join.to === clip)
    .map(([join]) => link(`timelines/${id}/joins/${join}`, path));
}

/**
 * What a track that is there is not fit for: clips on it of a kind it cannot hold, or fields that
 * its kind has no place for. Changing what a track is and what is on it apart can leave it like that.
 */
function unfitTrack(id: string, timeline: TimelineState, item: string): readonly string[] {
  const track = entryOf(timeline.tracks, item);
  if (!track) return NONE;
  const home = ["timelines", id, "tracks", item];
  const clips = Object.values(timeline.clips).flatMap((clip) =>
    clip.track === item && !canHold(track.kind, clip.source.kind)
      ? [`${link(`timelines/${id}/clips/${clip.id}`, home)} of another kind`]
      : [],
  );
  const { order: _order, ...fields } = track;
  const fits = Track.safeParse({ ...fields, clips: [] }).success;
  return fits ? clips : [...clips, `${home.join("/")} -> its kind`];
}

/** What is wrong around a path inside of a timeline. */
function danglingInTimeline(state: ProjectState, path: Path): readonly string[] {
  const [, id = "", level, item = "", field] = path;
  const timeline = entryOf(state.timelines, id);
  if (!timeline) return NONE;
  switch (level) {
    case "tracks":
      if (path.length > 4) return unfitTrack(id, timeline, item);
      return path.length === 4 && !entryOf(timeline.tracks, item)
        ? usersOfTrack(id, timeline, path)
        : NONE;
    case "sections":
      return Object.keys(timeline.sections).length === 0 ? [`timelines/${id} -> a section`] : NONE;
    case "clips": {
      const clip = entryOf(timeline.clips, item);
      if (!clip) return path.length === 4 ? usersOfClip(id, timeline, path) : NONE;
      if (field === "properties" || field === "effects") {
        return missingEffectFiles(state, `timelines/${id}/clips/${clip.id}`, clip);
      }
      return path.length === 4 || field === "track" || field === "source"
        ? danglingFromClip(state, id, timeline, clip)
        : NONE;
    }
    case "joins":
      return danglingFromJoin(id, timeline, item);
    case "overrides":
      return path.length <= 6 || path[6] === "source"
        ? danglingFromOverride(state, id, timeline, item, path[5])
        : NONE;
    default:
      return NONE;
  }
}

/**
 * A whole timeline can come back, which is everything in it at once. Only some of a timeline can be
 * there, while a change to it is being taken apart: what is not there points at nothing.
 */
function danglingFromTimeline(
  state: ProjectState,
  id: string,
  timeline: Partial<TimelineState>,
): readonly string[] {
  const whole = { clips: {}, tracks: {}, overrides: {}, ...timeline } as TimelineState;
  return [
    ...Object.values(whole.clips).flatMap((clip) => danglingFromClip(state, id, whole, clip)),
    ...Object.keys(whole.joins ?? {}).flatMap((join) => danglingFromJoin(id, whole, join)),
    ...Object.keys(whole.overrides).flatMap((name) =>
      danglingFromOverride(state, id, whole, name, undefined),
    ),
  ];
}

/**
 * A file that a scene or sound can miss. Writing a new file to one that was there all along knows
 * this from before, so that step is free to go back: this only keeps the files of something that
 * has to stay from going back with it. Either both go, or they stay together.
 */
function danglingFile(state: ProjectState, path: Path): readonly string[] {
  const [, file = ""] = path;
  const [folder = "", name = ""] = file.split("/");
  const owner = [folder, name];
  const isOwned = CODE_ROOTS.includes(folder) && getIn(state, owner) !== undefined;
  return isOwned && getIn(state, path) === undefined ? [link(owner.join("/"), path)] : NONE;
}

/**
 * What points at nothing because of what is at a path now, or is no longer there: a clip whose track
 * or asset is gone, a join without its clips, a timeline without sections, or a scene without
 * a file of it. Commands do not do this, but a file and two people at once can. Taking a change back
 * has to look, because it puts back an older state while the rest of the project moved on.
 */
export function danglingAt(state: ProjectState, path: Path): readonly string[] {
  const [root, id = ""] = path;
  if (root === "files") return danglingFile(state, path);
  if (root === "timelines") {
    if (path.length > 2) return danglingInTimeline(state, path);
    const timeline = entryOf(state.timelines, id);
    return timeline ? danglingFromTimeline(state, id, timeline) : usersOf(state, path);
  }
  const isTarget = root === "assets" || root === "scenes" || root === "sounds";
  return isTarget && path.length === 2 && getIn(state, path) === undefined
    ? usersOf(state, path)
    : NONE;
}

const CODE_ROOTS = ["scenes", "sounds"];
