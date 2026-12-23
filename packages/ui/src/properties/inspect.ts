import {
  channelOf,
  clipEnd,
  clipOffset,
  clipStart,
  effectiveProperties,
  entryOf,
  firstKeyFrom,
  firstValue,
  objectsOf,
  sample,
  valueWithout,
  type ClipDescription,
  type ClipState,
  type ProjectState,
  type ClipPropertyEdit,
  type Size,
} from "@animaquill/core";
import {
  add,
  compare,
  formatTime,
  isAnimation,
  parseTime,
  subtract,
  toSeconds,
  type Key,
  type ObjectDescriptor,
  type PropertySpec,
  type PropertyValue,
  type Rational,
  type Value,
} from "@animaquill/schema";
import { frameContaining, frameTime } from "../timeline/frames.ts";
import type { ClipBox, TimelineModel } from "../timeline/model.ts";
import type { PreviewedValues } from "./trial.ts";

/** A property as a control shows it at the playhead. */
export interface PropertyRow {
  readonly spec: PropertySpec;
  /** Where the clip stores it. */
  readonly path: string;
  /** What the project holds. */
  readonly stored: PropertyValue | undefined;
  /** What it comes to at the playhead. */
  readonly value: Value | undefined;
  /** It has no value of its own and follows something else, like a clip box without a size. */
  readonly automatic: boolean;
  readonly animated: boolean;
  /** When the key of this frame is, on the clock of the clip. An edit goes there. */
  readonly keyTime: string | undefined;
  /**
   * Where the arrows take the playhead: the nearest key inside the clip, and past the first and the
   * last key the first and the last frame of the clip. Nothing when the playhead is there already.
   */
  readonly previousKey: number | undefined;
  readonly nextKey: number | undefined;
  /** What it shows is being tried, and not in the project yet. */
  readonly tried: boolean;
  /** Somebody else changed what the project holds since people started to try this. */
  readonly changedElsewhere: boolean;
}

/** What is being tried out, as far as showing it goes. */
export interface TrialLook {
  apply(clip: ClipState): ClipState;
  holds(clip: string, path: string): boolean;
  changedElsewhere(clip: string, path: string): boolean;
}

/** What is being tried, with what else shows on top of the project: see `getOnPicture`. */
export const lookWith = (tried: TrialLook | undefined, values: PreviewedValues): TrialLook => ({
  apply: (clip) => {
    const own = tried?.apply(clip) ?? clip;
    const held = values.get(clip.id);
    if (!held || held.size === 0) return own;
    const properties = { ...effectiveProperties(own) };
    for (const [path, value] of held) {
      if (value === undefined) delete properties[path];
      else properties[path] = value;
    }
    return { ...own, properties };
  },
  holds: (clip, path) => tried?.holds(clip, path) === true,
  changedElsewhere: (clip, path) => tried?.changedElsewhere(clip, path) === true,
});

/**
 * Whether what a property comes to can go by other properties of its clip, see `valueWithout`: the
 * size of a box without one, and what a text says nothing about.
 */
export const goesByOthers = ({ source }: ClipState, { stored, spec }: PropertyRow): boolean =>
  stored === undefined && (spec.default === undefined || source.kind === "text");

export interface InspectedObject {
  readonly object: ObjectDescriptor;
  readonly rows: readonly PropertyRow[];
}

/**
 * What a control writes. It goes to the key of this frame, which does not have to be on the frame.
 * What cannot have keys has no moment to write at, also where a hand-written project has some.
 */
export function writeEdit(
  clip: string,
  row: PropertyRow,
  time: string,
  value: Value,
): ClipPropertyEdit {
  const target = { owner: { clip }, path: row.path };
  return row.spec.animatable === false
    ? { ...target, op: "set", value }
    : { ...target, op: "write", time: row.keyTime ?? time, value };
}

/** What the diamond does: takes the key of this frame away, or writes one with what is showing. */
export function keyEdit(
  clip: string,
  row: PropertyRow,
  time: string,
): ClipPropertyEdit | undefined {
  const target = { owner: { clip }, path: row.path };
  if (row.keyTime !== undefined) return { ...target, op: "removeKey", time: row.keyTime };
  return row.value === undefined ? undefined : { ...target, op: "setKey", time, value: row.value };
}

/** Whether a property shows a key where the playhead is, which its diamond takes away. */
export const isOnKey = ({ row, away }: InspectedProperty): boolean =>
  row.keyTime !== undefined && away === undefined;

/** Some properties of some clips, as they are now. */
type Together = readonly { readonly clip: string; readonly inspected: InspectedProperty }[];

/**
 * Whether what a row is about is on a key: each of its clips is, where the playhead is on it or at
 * its nearest frame. One clip after another never has the playhead on both, so it only has to be on
 * one of them. A clip with keys on X alone is on them at one of those, as nothing of its Y is
 * missing there.
 */
export function areOnKeys(properties: Together): boolean {
  const moving = properties.filter(({ inspected }) => inspected.row.animated);
  const clips = new Set(moving.map(({ clip }) => clip));
  return (
    properties.some(({ inspected }) => inspected.away === undefined) &&
    moving.every(({ inspected }) => inspected.row.keyTime !== undefined) &&
    properties.every(({ clip }) => clips.has(clip))
  );
}

/**
 * What the diamond of some properties does together: takes their keys at the playhead away when they
 * are on them, and gives one to those that have none otherwise. Away from all of the clips, the
 * playhead goes to the nearest one, and keys that are there stay: see `PropertyWriter.commitAt`.
 */
export function keyEdits(
  properties: Together,
  /** Where the playhead is. */
  frame: number,
): {
  readonly edits: readonly ClipPropertyEdit[];
  readonly away: number | undefined;
} {
  const all = areOnKeys(properties);
  const aways = properties.flatMap(({ inspected }) => inspected.away ?? []);
  const isAway = aways.length === properties.length;
  return {
    away: isAway
      ? aways.toSorted((one, other) => Math.abs(one - frame) - Math.abs(other - frame))[0]
      : undefined,
    edits: properties.flatMap(({ clip, inspected: { row, time } }) =>
      all || row.keyTime === undefined ? (keyEdit(clip, row, time) ?? []) : [],
    ),
  };
}

/** Why nothing can be changed right now. */
export type Blocked = "locked" | "comparing";

export type Inspection =
  /** Nothing is selected. */
  | { readonly kind: "nothing" }
  /** Selected, but it has no properties to show. */
  | { readonly kind: "no-properties" }
  /** One at a time. */
  | { readonly kind: "several"; readonly count: number }
  | {
      readonly kind: "clip";
      readonly box: ClipBox;
      readonly blocked: Blocked | undefined;
      /** The clock of the clip at the playhead, exactly, as keys write it: see `clampedFrame`. */
      readonly time: string;
      readonly objects: readonly InspectedObject[];
    };

/** Whether the picture of a moment has this clip in it. The end belongs to what comes next. */
const shows = (clip: ClipState, moment: Rational) =>
  compare(moment, clipStart(clip)) >= 0 && compare(moment, clipEnd(clip)) < 0;

/** A clip does not have to start on a frame, and the frame before it does not show it. */
function firstFrameOf(clip: ClipState, model: TimelineModel): number {
  const frame = frameContaining(clipStart(clip), model.rate);
  return shows(clip, frameTime(frame, model.rate)) ? frame : frame + 1;
}

/** The end belongs to what comes next, so the last frame is the one before the end on a frame. */
function lastFrameOf(clip: ClipState, model: TimelineModel, firstFrame: number): number {
  const frame = frameContaining(clipEnd(clip), model.rate);
  const last = shows(clip, frameTime(frame, model.rate)) ? frame : frame - 1;
  return Math.max(last, firstFrame);
}

/** Where a moment on the timeline is on the clock of a clip. */
const clockAt = (clip: ClipState, moment: Rational) =>
  add(clipOffset(clip), subtract(moment, clipStart(clip)));

/** Where a key is on the timeline. */
const momentOf = (clip: ClipState, key: Key) =>
  add(clipStart(clip), subtract(parseTime(key.time), clipOffset(clip)));

interface Place {
  readonly state: ProjectState;
  readonly model: TimelineModel;
  readonly clip: ClipState;
  /**
   * The moment of the playhead on the timeline, and on the clock of the clip: where it is, or the
   * nearest frame of the clip when it is not on the clip.
   */
  readonly moment: Rational;
  readonly clock: Rational;
  /** Where the playhead really is. */
  readonly frame: number;
  /** The frame of `moment`, when that is not where the playhead is. */
  readonly away: number | undefined;
  readonly firstFrame: number;
  /** The last frame that shows the clip. */
  readonly lastFrame: number;
  /**
   * The part of the clock that belongs to the frame of the playhead. Keys do not have to be on a
   * frame, and each one has to be somewhere people can get to. So a frame stands for all the time
   * until the next one, and the first frame of a clip also for what comes before it in that clip.
   */
  readonly from: Rational;
  readonly to: Rational;
}

/**
 * The frame of a clip nearest to the playhead: the playhead itself on the clip. What a clip has can
 * be seen and changed from anywhere, as it is there.
 */
export function clampedFrame(clip: ClipState, model: TimelineModel, frame: number): number {
  const first = firstFrameOf(clip, model);
  return Math.min(Math.max(frame, first), lastFrameOf(clip, model, first));
}

function placeOf(state: ProjectState, model: TimelineModel, clip: ClipState, frame: number): Place {
  const firstFrame = firstFrameOf(clip, model);
  const lastFrame = lastFrameOf(clip, model, firstFrame);
  const here = Math.min(Math.max(frame, firstFrame), lastFrame);
  // As for cutting at the playhead: a float would not land on a key that is exactly there.
  const moment = frameTime(here, model.rate);
  const start = here === firstFrame ? clipStart(clip) : moment;
  const next = frameTime(here + 1, model.rate);
  const end = compare(next, clipEnd(clip)) < 0 ? next : clipEnd(clip);
  return {
    state,
    model,
    clip,
    moment,
    clock: clockAt(clip, moment),
    frame,
    away: here === frame ? undefined : here,
    firstFrame,
    lastFrame,
    from: clockAt(clip, start),
    to: clockAt(clip, compare(end, start) > 0 ? end : next),
  };
}

/** The frame that stands for a key: see `from`. */
const frameOfKey = ({ clip, model, firstFrame }: Place, key: Key | undefined) =>
  key && Math.max(frameContaining(momentOf(clip, key), model.rate), firstFrame);

/**
 * The arrows stop at every key and at both ends of the clip, so past the first key they get to its
 * start and past the last one to its end. From outside the clip, they get to its nearest end first.
 */
function arrowsOf(place: Place, previousKey: number | undefined, nextKey: number | undefined) {
  const { frame, firstFrame, lastFrame } = place;
  const before = [previousKey, firstFrame, lastFrame].filter(
    (stop): stop is number => stop !== undefined && stop < frame,
  );
  const after = [nextKey, firstFrame, lastFrame].filter(
    (stop): stop is number => stop !== undefined && stop > frame,
  );
  return {
    previousKey: before.length > 0 ? Math.max(...before) : undefined,
    nextKey: after.length > 0 ? Math.min(...after) : undefined,
  };
}

function rowOf(
  spec: PropertySpec,
  place: Place,
  look: TrialLook | undefined,
  sizeOf?: SizeOfText,
): PropertyRow {
  const { state, model, clip, moment, clock, from, to } = place;
  const properties = effectiveProperties(clip);
  const { path } = spec;
  const stored = entryOf(properties, path);
  const channel = stored === undefined ? undefined : channelOf(stored, spec.type);
  const keys = stored !== undefined && isAnimation(stored) ? stored.keys : [];
  // Only what the clip shows of them: what was trimmed away is out of reach.
  const first = firstKeyFrom(keys, clockAt(clip, clipStart(clip)));
  const end = firstKeyFrom(keys, clockAt(clip, clipEnd(clip)));
  const before = Math.min(firstKeyFrom(keys, from), end);
  const after = Math.max(firstKeyFrom(keys, to), first);
  const under = before >= first && before < after ? keys[before] : undefined;
  let value: Value | undefined;
  if (spec.animatable === false && stored !== undefined) value = firstValue(stored);
  else if (under) value = under.value;
  else if (channel) value = sample(channel, toSeconds(clock));
  else {
    // A caption without a value of its own shows that of its track.
    const track = model.rowOfClip.get(clip.id)?.track;
    value = valueWithout(
      state,
      clip,
      spec,
      toSeconds(moment),
      undefined,
      track,
      sizeFor(clip, spec, sizeOf),
    );
  }
  return {
    spec,
    path,
    stored,
    value,
    automatic: stored === undefined && spec.default === undefined,
    animated: keys.length > 0,
    keyTime: under?.time,
    ...arrowsOf(
      place,
      before > first ? frameOfKey(place, keys[before - 1]) : undefined,
      after < end ? frameOfKey(place, keys[after]) : undefined,
    ),
    tried: look?.holds(clip.id, path) === true,
    changedElsewhere: look?.changedElsewhere(clip.id, path) === true,
  };
}

function blockedAt(model: TimelineModel, clip: ClipState, comparing: boolean | undefined) {
  if (comparing) return "comparing";
  return model.rowOfClip.get(clip.id)?.track.locked ? "locked" : undefined;
}

/** What a clip offers, with what its scene declares and registered when there is a way to know. */
const objectsOfClip = (clip: ClipState, describe: TrialView["describe"]) =>
  describe?.(clip)?.objects ?? objectsOf(clip);

function inspectClip(
  state: ProjectState,
  model: TimelineModel,
  box: ClipBox,
  frame: number,
  { look, comparing, describe }: TrialView,
): Inspection {
  const clip = look?.apply(box.clip) ?? box.clip;
  const place = placeOf(state, model, clip, frame);
  return {
    kind: "clip",
    box,
    blocked: blockedAt(model, clip, comparing),
    time: formatTime(place.clock),
    objects: objectsOfClip(clip, describe).map((object) => ({
      object,
      rows: object.properties.map((spec) => rowOf(spec, place, look)),
    })),
  };
}

/** One property of a clip at the playhead, as a control needs it. */
export interface InspectedProperty {
  readonly row: PropertyRow;
  readonly blocked: Blocked | undefined;
  /** The clock of the clip at the playhead, exactly, as keys write it: see `clampedFrame`. */
  readonly time: string;
  /** Where the playhead has to go for a key, when it is not on the clip. */
  readonly away: number | undefined;
}

/** Looks at one property after the other of a clip at a moment, which has its place only once. */
export function inspectorOf(
  state: ProjectState,
  model: TimelineModel,
  box: ClipBox,
  frame: number,
  { look, comparing, sizeOfText }: TrialView = {},
): (spec: PropertySpec) => InspectedProperty {
  const clip = look?.apply(box.clip) ?? box.clip;
  const place = placeOf(state, model, clip, frame);
  const blocked = blockedAt(model, clip, comparing);
  const time = formatTime(place.clock);
  return (spec) => ({ row: rowOf(spec, place, look, sizeOfText), blocked, time, away: place.away });
}

export const inspectProperty = (
  state: ProjectState,
  model: TimelineModel,
  box: ClipBox,
  spec: PropertySpec,
  frame: number,
  view: TrialView = {},
): InspectedProperty => inspectorOf(state, model, box, frame, view)(spec);

/** What the tab goes by apart from the project. */
export interface TrialView {
  /** What goes on top of the project. */
  readonly look?: TrialLook | undefined;
  /** People are looking at what is saved, so what they see is not what an edit would start from. */
  readonly comparing?: boolean;
  /** What clips offer beyond what the editor knows by itself: see `describeClip`. */
  readonly describe?: (clip: ClipState) => ClipDescription | undefined;
  /** The size of the box of a text, see `TextSizes`. */
  readonly sizeOfText?: SizeOfText | undefined;
}

/** How large the box of a text is by its clip, once somebody can tell. */
export type SizeOfText = (clip: string) => Size | undefined;

/** What `valueWithout` gets as the size, where a property of a text goes by it. */
export const sizeFor = (
  clip: ClipState,
  { path }: PropertySpec,
  sizeOf: SizeOfText | undefined,
): Size | undefined =>
  clip.source.kind === "text" && path === "transform.width" ? sizeOf?.(clip.id) : undefined;

/** What the properties tab is about, whatever the moment: which clip, and what it offers. */
export type Selected =
  | Exclude<Inspection, { kind: "clip" }>
  | {
      readonly kind: "clip";
      readonly box: ClipBox;
      readonly objects: readonly ObjectDescriptor[];
      /**
       * The sound linked to a picture that is selected with it, as a video and its sound are: its
       * volume and pan show under the picture, as in Premiere's effect controls.
       */
      readonly sound?: { readonly box: ClipBox; readonly objects: readonly ObjectDescriptor[] };
    };

/**
 * What the properties tab is about. Picture and sound of a video are selected together and only one
 * of them has anything to show here, so it comes down to the clips that do. Nothing in here goes by
 * the moment: each row looks at that for itself, see `inspectProperty`.
 */
export function inspectSelection(
  model: TimelineModel,
  selection: ReadonlySet<string>,
  trial: TrialView = {},
): Selected {
  if (selection.size === 0) return { kind: "nothing" };
  const boxes = [...selection].flatMap((id) => {
    const box = model.boxes.get(id);
    return box && objectsOfClip(box.clip, trial.describe).length > 0 ? [box] : [];
  });
  // A picture and its sound, linked, are about the picture, with the sound under it.
  const shown = pictureOfLinked(boxes);
  const [box] = shown;
  if (!box) return { kind: "no-properties" };
  if (shown.length > 1) return { kind: "several", count: shown.length };
  const clip = trial.look?.apply(box.clip) ?? box.clip;
  const sounds = shown === boxes ? [] : boxes.filter((one) => one !== box);
  const [linked] = sounds;
  const sound =
    linked && sounds.length === 1
      ? {
          box: linked,
          objects: objectsOfClip(trial.look?.apply(linked.clip) ?? linked.clip, trial.describe),
        }
      : undefined;
  return {
    kind: "clip",
    box,
    objects: objectsOfClip(clip, trial.describe),
    ...(sound && { sound }),
  };
}

/** One of several clips that are selected. */
export interface SeveralClip {
  readonly clip: string;
  readonly kind: string;
  readonly objects: readonly ObjectDescriptor[];
}

export interface Several {
  /** Those with a picture, or all of them where there is none. */
  readonly clips: readonly SeveralClip[];
  /** Those with sound only, next to others with a picture. */
  readonly sounds: readonly SeveralClip[];
  /** How many people see: the sound that a picture among them came with is one with it. */
  readonly count: number;
}

/**
 * Several clips of a selection. Pictures and sounds are two groups, as only what is alike has
 * something in common: a few videos with their sound show where they all are, and how loud.
 */
export function inspectSeveral(
  model: TimelineModel,
  selection: ReadonlySet<string>,
  { look, describe }: TrialView = {},
): Several {
  const all = [...selection].flatMap((id) => {
    const box = model.boxes.get(id);
    if (!box) return [];
    const objects = objectsOfClip(look?.apply(box.clip) ?? box.clip, describe);
    if (objects.length === 0) return [];
    const { kind } = box.clip.source;
    return [{ clip: id, kind, objects, link: box.clip.link }];
  });
  const sounds = all.filter(({ kind }) => SOUNDING.has(kind));
  if (sounds.length === all.length) return { clips: all, sounds: [], count: all.length };
  const clips = all.filter(({ kind }) => !SOUNDING.has(kind));
  const links = new Set(clips.flatMap(({ link }) => link ?? []));
  const own = sounds.filter(({ link }) => link === undefined || !links.has(link));
  return { clips, sounds, count: clips.length + own.length };
}

const SOUNDING = new Set(["audio", "sound"]);

/** Whether clips are one linked group and this is its only one with a picture. */
function isLinkedPicture(boxes: readonly ClipBox[], box: ClipBox): boolean {
  const { link } = box.clip;
  if (link === undefined || boxes.some(({ clip }) => clip.link !== link)) return false;
  const pictures = boxes.filter(({ clip }) => !SOUNDING.has(clip.source.kind));
  return pictures.length === 1 && pictures[0] === box;
}

/** The picture of a linked group with one, and otherwise the clips as they are. */
function pictureOfLinked(boxes: readonly ClipBox[]): readonly ClipBox[] {
  if (boxes.length < 2) return boxes;
  const picture = boxes.find(({ clip }) => !SOUNDING.has(clip.source.kind));
  return picture && isLinkedPicture(boxes, picture) ? [picture] : boxes;
}

/** Why a clip cannot change right now, if it cannot. */
export const inspectBlocked = (
  model: TimelineModel,
  box: ClipBox,
  { comparing }: TrialView = {},
): Blocked | undefined => blockedAt(model, box.clip, comparing);

/** All of what the properties tab shows at a moment, see `inspectSelection` and `inspectProperty`. */
export function inspect(
  state: ProjectState,
  model: TimelineModel,
  selection: ReadonlySet<string>,
  frame: number,
  trial: TrialView = {},
): Inspection {
  const selected = inspectSelection(model, selection, trial);
  if (selected.kind !== "clip") return selected;
  return inspectClip(state, model, selected.box, frame, trial);
}
