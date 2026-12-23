import {
  clipEnd,
  clipOffset,
  clockMoment,
  clipStart,
  joinedEdges,
  joinedEndsOf,
  orderedTracks,
  partsOf,
  placedJoins,
  stillDuring,
  followsContent,
  timelineLength,
  trackKindFor,
  timeOf,
  type ClipState,
  type JoinedEnds,
  type ProjectState,
  type TimelineState,
  type TrackState,
  type WholeJoin,
} from "@animaquill/core";
import {
  ZERO,
  add,
  compare,
  findTransition,
  isSupported,
  mediaOfTrack,
  parseTime,
  subtract,
  toSeconds,
  type Rational,
  type Transition,
} from "@animaquill/schema";
import { frameRate, type FrameRate } from "./frames.ts";
import { markerBoxesOf, sectionBoxesOf, type MarkerBox, type SectionBox } from "./markers.ts";

const ROW_HEIGHTS: Readonly<Record<TrackState["kind"], number>> = {
  caption: 32,
  video: 52,
  audio: 48,
};

/** The transitions at the start and the end of a clip, by the field that holds each. */
export type Edge = "enter" | "exit";

export const EDGES: readonly Edge[] = ["enter", "exit"];

/** How long a transition is in seconds, as it shows: never longer than its clip. */
function secondsOfEdge(transition: Transition | undefined, clip: ClipState): number {
  if (transition === undefined) return 0;
  try {
    const seconds = Math.min(
      toSeconds(parseTime(transition.duration)),
      toSeconds(parseTime(clip.duration)),
    );
    return Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  } catch {
    return 0;
  }
}

/** How long the transitions at the edges of a clip are, in seconds, for drawing and finding them. */
export const edgesOf = (clip: ClipState): Readonly<Record<Edge, number>> => ({
  enter: secondsOfEdge(clip.enter, clip),
  exit: secondsOfEdge(clip.exit, clip),
});

/**
 * Whether the transition at an edge of a clip does what it says. One that this editor cannot do yet,
 * or that a join wins over, stays as it is and shows that it does not.
 */
export function edgeWorks(model: TimelineModel, box: ClipBox, edge: Edge): boolean {
  const transition = box.clip[edge];
  const track = model.rowOfClip.get(box.id)?.track;
  if (!transition || !track) return false;
  if (model.joined.has(`${box.id} ${edge}`)) return false;
  const media = mediaOfTrack(track.kind);
  const source = box.clip.source.kind;
  return isSupported(findTransition(transition, media, edge, source), media, edge, source);
}

/** Why a join on a cut does not do what it says. */
export type JoinTrouble =
  /** A side is hidden, which is done on purpose: it is as if the join were not there. */
  | "hidden"
  /** Another one on the same cut comes first by id. */
  | "taken"
  /** This editor cannot do it, and the preview shows a dissolve or plays a cross-fade instead. */
  | "missing";

/** A join on the cut between two clips that follow each other, as the timeline draws it. */
export interface JoinBox {
  readonly id: string;
  readonly join: WholeJoin;
  readonly from: ClipBox;
  readonly to: ClipBox;
  /** The cut, in seconds. */
  readonly at: number;
  /** Seconds on the timeline that it takes, as the picture has it: each part fits its clip. */
  readonly start: number;
  readonly end: number;
  /** Why it does not do what it says, when it does not. */
  readonly trouble?: JoinTrouble;
  /** Where a side shows a frame that stands still, because its file has nothing more there. */
  readonly still: readonly { readonly from: number; readonly to: number }[];
}

/** How much room tracks need under their clips. */
export type RoomBelow = ReadonlyMap<string, number>;

export const NO_ROOM_BELOW: RoomBelow = new Map();

/** How far a clip is drawn from the top and the bottom of its row. */
export const ROW_INSET = 2;

/** Where a clip of a row is on screen, up and down, for a row that starts at `rowTop` there. */
export const clipAreaOf = (rowTop: number, row: Pick<Row, "height">) => ({
  top: rowTop + ROW_INSET,
  height: row.height - ROW_INSET * 2 - 1,
});

/** The band along the top of a clip with its name, as high as the blocks of its transitions. */
export const NAME_BAND = 16;
/** A clip of sound lower than this has no band: its waveform takes all of it. */
const SOUND_BAND_MIN_CLIP = 38;

/** Where the waveform and the volume line of a clip of sound are: under the band with its name. */
export function soundAreaOf<T extends { readonly top: number; readonly height: number }>(
  area: T,
): T {
  const band = area.height >= SOUND_BAND_MIN_CLIP ? NAME_BAND : 0;
  return { ...area, top: area.top + band, height: area.height - band };
}

/** A clip as the timeline draws it. Times are floats: fine for drawing, not for saving. */
export interface ClipBox {
  readonly id: string;
  readonly clip: ClipState;
  readonly start: number;
  readonly end: number;
  /** What the clock of the clip reads at its start. */
  readonly offset: number;
}

/** A track as the timeline shows it. */
export interface Row {
  readonly id: string;
  readonly track: TrackState;
  /** Counted per kind from the first track, as in V1 and V2. */
  readonly number: number;
  /** Distance from the top of the first row. */
  readonly top: number;
  readonly height: number;
  /** Room under the clips for what belongs to them, which is not part of the row itself. */
  readonly below: number;
  /** In time order. */
  readonly clips: readonly ClipBox[];
  /** The joins on cuts between its clips, in time order. */
  readonly joins: readonly JoinBox[];
  /** The latest end so far at each clip. Clips can overlap after a merge, so ends are not sorted. */
  readonly reach: Float64Array;
  /**
   * Somebody removed this track while somebody else put clips on it. The row keeps those in sight,
   * so that people can move them to a real track or delete them.
   */
  readonly gone: boolean;
}

/** A timeline prepared for drawing and for finding things quickly. */
export interface TimelineModel {
  readonly id: string;
  readonly state: TimelineState;
  /** As written in the project, to notice when it changes. */
  readonly fps: string;
  /** How tall rows are shown, 1 being the normal height. */
  readonly rowScale: number;
  /** What `below` of each row comes from, by track. */
  readonly roomBelow: RoomBelow;
  readonly rate: FrameRate;
  /** Top to bottom. */
  readonly rows: readonly Row[];
  /** Seconds. */
  readonly duration: number;
  /** It ends where its last clip does, see `followsContent`. */
  readonly follows: boolean;
  readonly height: number;
  readonly boxes: ReadonlyMap<string, ClipBox>;
  readonly rowOfClip: ReadonlyMap<string, Row>;
  /** Clips that belong together, like the picture and the sound of a video. */
  readonly links: ReadonlyMap<string, readonly string[]>;
  /**
   * Linked clips that show the same file and are no longer in step with each other, because one
   * of them moved alone, by clip. See `outOfSyncOf`.
   */
  readonly outOfSync: ReadonlyMap<string, OutOfSync>;
  /** The edges of clips that a join wins over, as `<clip> enter` and `<clip> exit`. */
  readonly joined: ReadonlySet<string>;
  /** What the joins in effect take of the clips at their ends, for how long transitions can be. */
  readonly ends: JoinedEnds;
  /** Joins on cuts, by id. */
  readonly joins: ReadonlyMap<string, JoinBox>;
  /** The files of the project, which say how much of them is past the ends of clips. */
  readonly assets: ProjectState["assets"];
  /** In order of time. */
  readonly markers: readonly MarkerBox[];
  /** End to end from zero. */
  readonly sections: readonly SectionBox[];
}

/** How far a linked clip is out of step with another one of its group that shows the same file. */
export interface OutOfSync {
  /** The clip it is measured against, which it would move to line up with. */
  readonly with: string;
  /** How much later its clock runs on the timeline than that of the other one: start − offset. */
  readonly by: Rational;
  /** The same in whole frames, never 0: what the clip says on it, as "+12" or "−12". */
  readonly frames: number;
}

/** How many frames a clip is out of step, as its name shows it: "+12" or "−12". */
export const signedFrames = ({ frames }: OutOfSync): string =>
  frames > 0 ? `+${frames}` : `\u2212${-frames}`;

/** What a clip shows that has a clock of its own: a file of pictures or of sound, as a key. */
function fileOf(clip: ClipState): string | undefined {
  const { source } = clip;
  if (source.kind !== "video" && source.kind !== "audio") return undefined;
  return JSON.stringify((source as { readonly media?: unknown }).media);
}

/** How fast and which way a clip plays: only those that go alike can be in step. */
const paceOf = (clip: ClipState): string => {
  const time = timeOf(clip);
  return JSON.stringify([time?.speed ?? 1, time?.reverse === true]);
};

/** Whether clips are the picture and the sound of one file, as a video with sound brings them. */
export function isPictureAndSound(clips: readonly ClipState[]): boolean {
  const files = new Set(clips.map(fileOf));
  const kinds = new Set(clips.map(({ source }) => source.kind));
  return files.size === 1 && !files.has(undefined) && kinds.has("video") && kinds.has("audio");
}

/**
 * Linked clips out of step, by clip: in a group, those that show the same part of the same file
 * are in step when their clocks line up, start − offset being the same. The two parts of a cut show
 * different parts and are never compared, so a group of a picture cut in two and its sound is fine.
 * A clip that is in step with none of its partners is measured against the first of them, pictures
 * first. Clips at different speeds are not measured against each other: no move brings them in step.
 */
export function outOfSyncOf(
  clips: ReadonlyMap<string, ClipBox>,
  links: ReadonlyMap<string, readonly string[]>,
  fps: number,
): ReadonlyMap<string, OutOfSync> {
  const found = new Map<string, OutOfSync>();
  const framesOf = (by: Rational) => {
    const frames = Math.round(toSeconds(by) * fps);
    return frames !== 0 ? frames : compare(by, ZERO) > 0 ? 1 : -1;
  };
  for (const ids of links.values()) {
    if (ids.length < 2) continue;
    const byFile = new Map<string, ClipState[]>();
    for (const id of ids) {
      const clip = clips.get(id)?.clip;
      const file = clip && fileOf(clip);
      // A clip that stands still is in step with nothing.
      if (!clip || file === undefined || timeOf(clip)?.speed === 0) continue;
      const alike = `${file} ${paceOf(clip)}`;
      byFile.set(alike, [...(byFile.get(alike) ?? []), clip]);
    }
    for (const same of byFile.values()) {
      if (same.length < 2) continue;
      const ordered = same.toSorted(
        (a, b) =>
          Number(a.source.kind !== "video") - Number(b.source.kind !== "video") ||
          a.id.localeCompare(b.id),
      );
      for (const clip of ordered) {
        // Only what shows the same part of the file: the two parts of a cut never do.
        const partners = ordered.filter((other) => other !== clip && sharesPart(clip, other));
        if (partners.length === 0) continue;
        if (partners.some((other) => compare(clockOf(other), clockOf(clip)) === 0)) continue;
        const other = partners[0] as ClipState;
        const by = subtract(clockOf(clip), clockOf(other));
        found.set(clip.id, { with: other.id, by, frames: framesOf(by) });
      }
    }
  }
  return found;
}

/** Where a clip starts on the clock that reads 0 at the start of its file. */
const startInFile = (clip: ClipState): Rational =>
  subtract(clipOffset(clip), clockMoment(timeOf(clip), ZERO) ?? ZERO);

/** Whether two clips at one speed show some of the same part of their file. */
function sharesPart(a: ClipState, b: ClipState): boolean {
  const [fromA, fromB] = [startInFile(a), startInFile(b)];
  const toA = add(fromA, subtract(clipEnd(a), clipStart(a)));
  const toB = add(fromB, subtract(clipEnd(b), clipStart(b)));
  return compare(fromA, toB) < 0 && compare(fromB, toA) < 0;
}

/** Where the file of a clip would start on the timeline. Unchanged clips keep theirs. */
const clocks = new WeakMap<ClipState, Rational>();

function clockOf(clip: ClipState): Rational {
  let clock = clocks.get(clip);
  if (!clock) {
    clock = subtract(clipStart(clip), startInFile(clip));
    clocks.set(clip, clock);
  }
  return clock;
}

const secondsOf = (time: string) =>
  time.includes("/") ? toSeconds(parseTime(time)) : Number(time);

/** Unchanged clips keep their identity from one state to the next, so most of this is free. */
const boxes = new WeakMap<ClipState, ClipBox>();

function boxOf(clip: ClipState): ClipBox {
  let box = boxes.get(clip);
  if (!box) {
    const start = secondsOf(clip.start);
    const offset = clip.offset === undefined ? 0 : secondsOf(clip.offset);
    box = { id: clip.id, clip, start, end: start + secondsOf(clip.duration), offset };
    boxes.set(clip, box);
  }
  return box;
}

const inTimeOrder = (a: ClipBox, b: ClipBox) => a.start - b.start || a.id.localeCompare(b.id);

function reachOf(clips: readonly ClipBox[]): Float64Array {
  const reach = new Float64Array(clips.length);
  let latest = -Infinity;
  clips.forEach((box, index) => {
    latest = Math.max(latest, box.end);
    reach[index] = latest;
  });
  return reach;
}

/** Tracks that are gone but still have clips. */
function goneTracks(state: TimelineState): readonly TrackState[] {
  const gone = new Map<string, TrackState>();
  for (const clip of Object.values(state.clips)) {
    if (state.tracks[clip.track] || gone.has(clip.track)) continue;
    const track = { id: clip.track, kind: trackKindFor(clip), order: 0 };
    gone.set(clip.track, track as TrackState);
  }
  return [...gone.values()];
}

/** Captions on top, the front of the picture above its back, and sound below all of that. */
function displayOrder(state: TimelineState): readonly (readonly [TrackState, number])[] {
  const all = [...orderedTracks(state), ...goneTracks(state)];
  const ofKind = (kind: TrackState["kind"]) =>
    all.filter((track) => track.kind === kind).map((track, index) => [track, index + 1] as const);
  return [...ofKind("caption").toReversed(), ...ofKind("video").toReversed(), ...ofKind("audio")];
}

/** The joins of a timeline that are on cuts, by track, with the clip boxes on their sides. */
function joinBoxes(
  state: TimelineState,
  project: ProjectState | undefined,
  boxOfClip: ReadonlyMap<string, ClipBox>,
): ReadonlyMap<string, readonly JoinBox[]> {
  const byTrack = new Map<string, JoinBox[]>();
  for (const [id, { join, place }] of placedJoins(state)) {
    if (place.kind !== "cut" && place.kind !== "hidden" && place.kind !== "taken") continue;
    const from = boxOfClip.get(join.from);
    const to = boxOfClip.get(join.to);
    if (!from || !to || compare(clipEnd(from.clip), clipStart(to.clip)) !== 0) continue;
    const effect = {
      id,
      track: join.track,
      from: from.clip,
      to: to.clip,
      transition: join.transition,
    };
    const cut = clipStart(to.clip);
    const [before, after] = partsOf(effect);
    const media = mediaOfTrack(state.tracks[join.track]?.kind ?? "video");
    const found = findTransition(join.transition, media, "join");
    const trouble: JoinTrouble | undefined =
      place.kind === "hidden" || place.kind === "taken"
        ? place.kind
        : isSupported(found, media, "join")
          ? undefined
          : "missing";
    const still =
      project && trouble === undefined ? stillDuring(project, { ...effect, at: cut }) : [];
    const at = toSeconds(cut);
    const box: JoinBox = {
      id,
      join,
      from,
      to,
      at,
      start: at - toSeconds(before),
      end: at + toSeconds(after),
      ...(trouble && { trouble }),
      still,
    };
    const list = byTrack.get(join.track) ?? [];
    byTrack.set(join.track, [...list, box]);
  }
  return byTrack;
}

export function buildModel(
  id: string,
  state: TimelineState,
  fps: string,
  rowScale = 1,
  roomBelow: RoomBelow = NO_ROOM_BELOW,
  project?: ProjectState,
): TimelineModel {
  const clipsByTrack = new Map<string, ClipBox[]>();
  const all = new Map<string, ClipBox>();
  const links = new Map<string, string[]>();
  for (const clip of Object.values(state.clips)) {
    const box = boxOf(clip);
    all.set(box.id, box);
    if (clip.link !== undefined) links.set(clip.link, [...(links.get(clip.link) ?? []), clip.id]);
    const list = clipsByTrack.get(clip.track);
    if (list) list.push(box);
    else clipsByTrack.set(clip.track, [box]);
  }

  const rate = frameRate(fps);
  let top = 0;
  const rowOfClip = new Map<string, Row>();
  const joinsByTrack = joinBoxes(state, project, all);
  const joins = new Map<string, JoinBox>();
  const rows = displayOrder(state).map(([track, number]) => {
    const clips = (clipsByTrack.get(track.id) ?? []).toSorted(inTimeOrder);
    const height = Math.round(ROW_HEIGHTS[track.kind] * rowScale);
    const gone = !state.tracks[track.id];
    const below = roomBelow.get(track.id) ?? 0;
    const onTrack = (joinsByTrack.get(track.id) ?? []).toSorted((a, b) => a.start - b.start);
    for (const join of onTrack) joins.set(join.id, join);
    const row: Row = {
      id: track.id,
      track,
      number,
      top,
      height,
      below,
      clips,
      joins: onTrack,
      reach: reachOf(clips),
      gone,
    };
    for (const box of clips) rowOfClip.set(box.id, row);
    top += height + below;
    return row;
  });

  return {
    id,
    state,
    fps,
    rowScale,
    roomBelow,
    rate,
    rows,
    duration: toSeconds(timelineLength(state)),
    follows: followsContent(state),
    height: top,
    boxes: all,
    rowOfClip,
    links,
    outOfSync: outOfSyncOf(all, links, rate.fps),
    joined: joinedEdges(state),
    ends: joinedEndsOf(state),
    joins,
    assets: project?.assets,
    markers: markerBoxesOf(state),
    sections: sectionBoxesOf(state),
  };
}

/** The join on a row under a moment, the one in effect first where two are on one cut. */
export function joinAt(row: Row, seconds: number): JoinBox | undefined {
  let found: JoinBox | undefined;
  for (const join of row.joins) {
    if (seconds < join.start || seconds > join.end) continue;
    if (!found || (found.trouble !== undefined && join.trouble === undefined)) found = join;
  }
  return found;
}

/** Whether a moment is strictly inside a clip, which is what it takes to cut there. */
export const isInsideClip = (clip: ClipState, moment: Rational): boolean =>
  compare(moment, clipStart(clip)) > 0 && compare(moment, clipEnd(clip)) < 0;

/** The row at a distance from the top of the first row. */
export function rowAt(model: TimelineModel, y: number): Row | undefined {
  return model.rows.find((row) => y >= row.top && y < row.top + row.height);
}

/** The first clip of a row that ends after a moment. */
export function firstEndingAfter(row: Row, seconds: number): number {
  let low = 0;
  let high = row.clips.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((row.reach[middle] as number) > seconds) high = middle;
    else low = middle + 1;
  }
  return low;
}

/** Calls back with the clips of a row that show between two moments, in time order. */
export function forEachBetween(
  row: Row,
  from: number,
  to: number,
  visit: (box: ClipBox) => void,
): void {
  for (let index = firstEndingAfter(row, from); index < row.clips.length; index++) {
    const box = row.clips[index] as ClipBox;
    if (box.start >= to) return;
    if (box.end > from) visit(box);
  }
}

/** The clip under a moment. A later clip lies on top of an earlier one. */
export function clipAt(row: Row, seconds: number): ClipBox | undefined {
  let found: ClipBox | undefined;
  forEachBetween(row, seconds, Number.POSITIVE_INFINITY, (box) => {
    if (box.start <= seconds) found = box;
  });
  return found;
}
