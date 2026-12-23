import {
  BUILT_IN_PROPERTIES,
  CLIP_VISUAL,
  ZERO,
  add,
  builtInEffect,
  compare,
  effectOfPath,
  effectPath,
  findEffect,
  parameterOf,
  edgeLength,
  findTransition,
  isAnimation,
  isSupported,
  isTextMotion,
  parseTime,
  subtract,
  toSeconds,
  type Animation,
  type Asset,
  type MediaRef,
  type PropertySpec,
  type PropertyValue,
  type SpeedCurve,
  type TransitionMedia,
  type TransitionRef,
  type TransitionUse,
  type TransitionValues,
  type Value,
  type ValueType,
  type ClipTime,
  TEXT_STYLE,
  TEXT_VISUAL,
  type Transition,
} from "@animaquill/schema";
import { compileChannel, type Channel, type Channels } from "./curve.ts";
import { effectFilesOf, plannedFilesOf } from "./effect-files.ts";
import { joinsInEffect, spanOfJoin, type JoinInEffect } from "./joins.ts";
import {
  clipEnd,
  clipOffset,
  clipStart,
  effectsOf,
  entryOf,
  orderedTracks,
  type ClipEffect,
  type ClipState,
  type JoinState,
  type TrackState,
} from "./model.ts";
import type { ProjectState, TimelineState } from "./model.ts";
import { isSceneOwned } from "./registration.ts";
import { sceneSourceOf, type SceneSource } from "./scene-plan.ts";
import {
  audibleTracks,
  gainOfDecibels,
  panOf,
  type MixEffect,
  type MixPlan,
  type MixSound,
} from "./mix-plan.ts";
import type { SoundFade } from "./sound-fades.ts";
import { madeSoundOf } from "./sound-plan.ts";
import { stageOf, type Size, type TextArea } from "./view.ts";
import { type TimeMap, mediaMapOf, isEndMoved, sourceEndOf } from "./clip-time.ts";
import { deepEqual } from "./patch.ts";
import { inherited } from "./text/inherit.ts";
import {
  plannedFonts,
  textAreaOf,
  textContentOf,
  type TextSource,
  widestIn,
} from "./text/source.ts";

/** What a picture goes onto, and what is around it there: black, or itself, blurred. */
export interface OntoFrame {
  readonly width: number;
  readonly height: number;
  readonly around: "black" | "blur";
}

/** What a compositor draws from. It knows nothing about projects, versions or Yjs. */
export interface RenderPlan {
  /** Pixels of the picture. */
  readonly width: number;
  readonly height: number;
  /** How much of the world it shows, in world units. */
  readonly stage: Size;
  /** Empty, which is a camera that stands still, until cameras exist: see viewMatrix. */
  readonly camera: Channels;
  readonly background: string;
  /**
   * A frame larger than the picture that it goes onto the middle of, as in an export of another
   * shape with room around it, see `outputPlan`. Without it the picture is the frame.
   */
  readonly onto?: OntoFrame;
  /** What scenes get told about the version they are shown in. */
  readonly scenes: SceneContext;
  /**
   * Back to front, track by track: the layers of a track are next to each other, in time order. A
   * later one is in front of an earlier one.
   */
  readonly layers: readonly RenderLayer[];
  /** Transitions on the cuts between layers of a track, from the one before to the one after. */
  readonly joins: readonly RenderJoin[];
}

export interface SceneContext {
  readonly format: string;
  readonly language: string;
  /** Frames per second of the picture, as a fraction, so that 30000/1001 stays exact. */
  readonly fps: { readonly num: number; readonly den: number };
}

export type LayerSource =
  | { readonly kind: "color"; readonly color: string }
  | { readonly kind: "image"; readonly file: string }
  | { readonly kind: "video"; readonly file: string }
  | TextSource
  | SceneSource;

/** What draws a transition. Only the built-in ones so far. */
export interface TransitionImplementation {
  readonly kind: "built-in";
  readonly type: string;
  /**
   * What its code gets as it is: a value for each of its properties, as the transition sets it or
   * else the default. Without it, none.
   */
  readonly values?: TransitionValues;
}

/** A transition ready to be drawn: what draws it, and when. */
export interface PlannedTransition {
  readonly how: TransitionImplementation;
  /** Seconds on the timeline, already no longer than it fits. Its progress goes from 0 to 1 here. */
  readonly start: number;
  readonly end: number;
  /**
   * Seconds from the exact length, which is what progress goes by: `end − start` of two floats can
   * be a little off, and a fade has always been worked out from its exact length.
   */
  readonly duration: number;
  /** Without it the speed is even. */
  readonly curve?: SpeedCurve;
  /** Its speed curve goes past 0 and 1 as it is, see `progressAt`. */
  readonly overshoot?: true;
  /**
   * It stands in for a transition that this editor cannot do, as a fade. An export stops there, so
   * that no file says something else than the project.
   */
  readonly missing?: true;
}

/**
 * A transition on the cut between two layers of a track, ready to be drawn: from the one before to
 * the one after, which show past their clips for it, see `RenderLayer.shows`. A side that is not in
 * the plan, because it has nothing to draw, is nothing there.
 */
export interface RenderJoin extends PlannedTransition {
  readonly id: string;
  readonly track: string;
  /** Layers, by id. */
  readonly from: string;
  readonly to: string;
}

/**
 * An effect ready to be drawn: which one, in its place in the list. What it takes are channels of
 * its layer, `effect.<id>.<parameter>`, so that they change like any other while people drag. Only
 * those that are on are in the plan.
 */
export interface PlannedEffect {
  readonly id: string;
  readonly type: string;
  /**
   * Seconds on the timeline when it works, from `from` up to `to`, within its clip. Without them it
   * works for as long as the layer shows: also past its clip, where a join has it go on.
   */
  readonly from?: number;
  readonly to?: number;
  /** The files it takes, by parameter, by their content: the table of a `lut`. */
  readonly files?: Readonly<Record<string, string>>;
  /**
   * This editor cannot do it. The preview goes on without it, and an export stops wherever the
   * layer shows, so that no file says something else than the project.
   */
  readonly missing?: true;
}

export interface RenderLayer {
  readonly id: string;
  /** Seconds on the timeline. */
  readonly start: number;
  readonly end: number;
  /** What the clock of the clip reads at its start: without `time`, the time in the file. */
  readonly offset: number;
  /** How its media goes along its clock, see time-map.ts. Without it both are the same. */
  readonly time?: TimeMap;
  /**
   * Where the code of a scene takes the clip to end, on the clock of the clip, when that is not
   * where it does: the part before a cut goes on as if nothing had been cut, see `sourceEndOf`.
   */
  readonly sourceEnd?: number;
  readonly source: LayerSource;
  /** How the clip box comes about and how the media goes in it. See boxOf. */
  readonly fit: "contain" | "cover" | "stretch" | "fixed";
  /**
   * Only of a text: where the texts of this format go. `text.place` is by it, and `transform.x` and
   * `y` count from there, see `baseOf`. Its box is as large as its layout.
   */
  readonly base?: TextArea;
  /** From nothing to the clip at its start, and from the clip to nothing at its end. */
  readonly enter?: PlannedTransition;
  readonly exit?: PlannedTransition;
  /**
   * Seconds on the timeline that it shows, where a join has it go on after its end or start before
   * its start: it does that on its own clock, see the project format. Without it, its own.
   */
  readonly shows?: { readonly from: number; readonly to: number };
  /**
   * What changes over time, on the clock of the clip: `transform.*`, `opacity`, `blend`, for a text
   * how it looks (`text.*`), and what its effects take, `effect.<id>.<parameter>`.
   */
  readonly channels: Channels;
  /** In the order they work, on what the clip shows in its box. Without it, none. */
  readonly effects?: readonly PlannedEffect[];
  /**
   * What the content works out by itself, as the clip stores it: a scene gets its `param.*`,
   * `element.*` and `object.*`. Only the scene knows what types those are, see `describeClip`, so
   * they go as they are and it prepares them itself.
   */
  readonly content?: Readonly<Record<string, PropertyValue>>;
}

export interface SoundLayer {
  readonly id: string;
  /** The file, by its content. */
  readonly file: string;
  /**
   * Seconds on the timeline that it sounds: its clip, and past it where a join has it go on, on its
   * own clock, as `RenderLayer.shows`.
   */
  readonly start: number;
  readonly end: number;
  /**
   * What its clock reads at `start`: without `time`, the time in the file. A join can have it start
   * before the file does, or go on past its end: there it is silent.
   */
  readonly offset: number;
  /** How the file goes along its clock, see time-map.ts. Without it both are the same. */
  readonly time?: TimeMap;
  /** How much higher it sounds, in semitones. Without, as high as its file. */
  readonly pitch?: number;
  /** Its speed changes its pitch too, as a tape does. Without, the pitch stays as it is. */
  readonly tape?: true;
  /** 1 is the original volume. */
  readonly gain: number;
  /** Its transitions, which change its gain over their time, see `fadesGainAt`. Without, none. */
  readonly fades?: readonly SoundFade[];
  /** Code makes this file, so it not being here yet is no problem, and it may be soon. */
  readonly made?: true;
}

/** What a timeline sounds like. */
export interface AudioPlan {
  readonly sounds: readonly SoundLayer[];
}

/** Which version of a timeline to look at. */
export interface Version {
  readonly format?: string;
}

type Properties = NonNullable<ClipState["properties"]>;
type AudioTrackState = Extract<TrackState, { kind: "audio" }>;

const NO_PROPERTIES: Properties = {};
const STILL_CAMERA: Channels = {};

/**
 * The properties of a clip in a version. Reading them from anywhere else would leave that place out
 * once versions change them, so this is the one way, and the place for the differences to come in.
 */
export const effectiveProperties = (clip: ClipState, _version?: Version): Properties =>
  clip.properties ?? NO_PROPERTIES;

const compiled = new WeakMap<
  Animation,
  { readonly type: ValueType; readonly channel: Channel | undefined }
>();

/** Prepares a value to be read. Keys are the expensive part and only change by being replaced. */
export function channelOf(value: PropertyValue, type: ValueType): Channel | undefined {
  if (!isAnimation(value)) return compileChannel(value, type);
  const known = compiled.get(value);
  if (known?.type === type) return known.channel;
  const channel = compileChannel(value, type);
  compiled.set(value, { type, channel });
  return channel;
}

const VISUAL_SPECS = CLIP_VISUAL.properties.filter(({ animatable }) => animatable !== false);
/** Of a text also what cannot have keys: its layout and its place are channels like the rest. */
const TEXT_SPECS = [...TEXT_VISUAL.properties, ...TEXT_STYLE.properties];

/**
 * What a compositor reads from the properties of a clip, with what its effects take. A value that
 * is not of the type of its property does nothing, and the default counts.
 */
export function channelsOf(
  properties: Properties,
  effects: readonly PlannedEffect[] = [],
  /** A text has more of them. */
  isText = false,
): Channels {
  const channels: Record<string, Channel> = {};
  const put = (path: string, type: ValueType, animatable = true) => {
    const stored = entryOf(properties, path);
    // Keys on what cannot have them come only from a hand-written file: the first one counts.
    const value = animatable ? stored : firstValue(stored);
    const channel = value === undefined ? undefined : channelOf(value, type);
    if (channel) channels[path] = channel;
  };
  for (const { path, type, animatable } of isText ? TEXT_SPECS : VISUAL_SPECS) {
    put(path, type, animatable !== false);
  }
  for (const { id, type, missing } of effects) {
    const spec = missing ? undefined : builtInEffect(type);
    for (const parameter of spec?.properties ?? []) {
      put(effectPath(id, parameter.path), parameter.type, parameter.animatable !== false);
    }
  }
  return channels;
}

/** What describes a property of a layer, for its channel: built in, or one of its effects. */
export function layerSpecOf(
  layer: Pick<RenderLayer, "effects">,
  path: string,
): PropertySpec | undefined {
  if (Object.hasOwn(BUILT_IN_PROPERTIES, path)) return BUILT_IN_PROPERTIES[path];
  const of = effectOfPath(path);
  const effect = of && layer.effects?.find(({ id }) => id === of.effect);
  const spec = effect && !effect.missing ? builtInEffect(effect.type) : undefined;
  return spec && of ? parameterOf(spec, of.parameter) : undefined;
}

const NO_PLANNED: readonly PlannedEffect[] = [];

/** The effects of a clip that are on, as a compositor draws them. Only pictures have them so far. */
export function plannedEffects(
  clip: ClipState,
  state: Pick<ProjectState, "assets"> = {},
): readonly PlannedEffect[] {
  const planned = effectsOf(clip).flatMap((effect): PlannedEffect[] => {
    const { id, type, enabled } = effect;
    if (enabled === false) return [];
    const found = findEffect(type, "picture");
    const range = effectRangeOf(clip, effect);
    if (range === "nowhere") return [];
    if (found.kind !== "built-in") return [{ id, type, ...range, missing: true }];
    const files = plannedFilesOf(state, clip, id);
    return [{ id, type, ...range, ...(files && { files }) }];
  });
  return planned.length > 0 ? planned : NO_PLANNED;
}

/**
 * When an effect of a clip works, in seconds on the timeline, as far as that is within the clip: see
 * `PlannedEffect`. Nothing for what works as long as the layer shows, `nowhere` for one that does not
 * work at all.
 */
function effectRangeOf(
  clip: ClipState,
  { start, end }: { readonly start?: string | undefined; readonly end?: string | undefined },
): { readonly from?: number; readonly to?: number } | "nowhere" {
  if (start === undefined && end === undefined) return {};
  const length = parseTime(clip.duration);
  const within = (time: string) => {
    const at = parseTime(time);
    return compare(at, length) > 0 ? length : at;
  };
  const from = start === undefined ? ZERO : within(start);
  const to = end === undefined ? length : within(end);
  if (compare(from, to) >= 0) return "nowhere";
  const begin = clipStart(clip);
  return {
    ...(start === undefined ? {} : { from: toSeconds(add(begin, from)) }),
    ...(end === undefined ? {} : { to: toSeconds(add(begin, to)) }),
  };
}

/** The one value of what cannot have keys: only a hand-written project can have them anyway. */
export const firstValue = (value: PropertyValue | undefined): Value | undefined =>
  value !== undefined && isAnimation(value) ? value.keys[0]?.value : value;

export function fitOf(properties: Properties): RenderLayer["fit"] {
  const plain = firstValue(entryOf(properties, "fit"));
  return plain === "cover" || plain === "stretch" || plain === "fixed" ? plain : "contain";
}

function assetOf(state: ProjectState, clip: ClipState): Asset | undefined {
  const { media } = clip.source as { readonly media?: MediaRef };
  return media && "asset" in media ? entryOf(state.assets, media.asset) : undefined;
}

const sceneOf = (state: ProjectState, { source }: ClipState): SceneSource | undefined =>
  source.kind === "scene" && source.scene !== undefined
    ? sceneSourceOf(state, source.scene as string)
    : undefined;

function sourceOf(clip: ClipState, asset: Asset | undefined): LayerSource | undefined {
  const { source } = clip;
  if (source.kind === "color") return { kind: "color", color: source.color as string };
  if (source.kind !== "video" && source.kind !== "image") return undefined;
  return asset?.hash === undefined ? undefined : { kind: source.kind, file: asset.hash };
}

const FADE: TransitionImplementation = { kind: "built-in", type: "fade" };

type Edge = "enter" | "exit";
const EDGES: readonly Edge[] = ["enter", "exit"];

/**
 * What draws a transition, there. One that this editor cannot do is drawn as a fade, and says so:
 * see `PlannedTransition.missing`.
 */
function implementationOf(
  transition: TransitionRef,
  use: TransitionUse,
  source?: string,
): Pick<PlannedTransition, "how" | "overshoot" | "missing"> {
  const found = findTransition(transition, "picture", use, source);
  if (found.kind !== "built-in" || !isSupported(found, "picture", use, source)) {
    return { how: FADE, missing: true };
  }
  const { type, values, spec } = found;
  const given = Object.keys(values).length > 0 ? { values } : {};
  return {
    how: { kind: "built-in", type, ...given },
    ...(spec.overshoot && { overshoot: true as const }),
  };
}

/** A transition at the start or the end of a clip, ready to draw. It is never longer than the clip. */
function plannedEdge(
  clip: ClipState,
  edge: Edge,
  transition: Transition | undefined,
): PlannedTransition | undefined {
  if (!transition) return undefined;
  const length = edgeLength(parseTime(transition.duration), parseTime(clip.duration));
  const [start, end] =
    edge === "enter"
      ? [clipStart(clip), add(clipStart(clip), length)]
      : [subtract(clipEnd(clip), length), clipEnd(clip)];
  return {
    ...implementationOf(transition, edge, clip.source.kind),
    start: toSeconds(start),
    end: toSeconds(end),
    duration: toSeconds(length),
    ...(transition.curve && { curve: transition.curve }),
  };
}

/** A join ready to draw, at its cut, as long as the clips on its sides let it be. */
function plannedJoin(join: JoinInEffect): RenderJoin {
  const { transition } = join;
  const { from, to } = spanOfJoin(join);
  return {
    id: join.id,
    track: join.track,
    from: join.from.id,
    to: join.to.id,
    ...implementationOf(transition, "join"),
    start: toSeconds(from),
    end: toSeconds(to),
    duration: toSeconds(subtract(to, from)),
    ...(transition.curve && { curve: transition.curve }),
  };
}

/** A transition that this editor does not do yet, and where it is. */
export interface TransitionNotDone {
  /** The clip that it is at, and for a join the clip before it. */
  readonly clip: string;
  /** Where it is, or `effect` for an effect of the clip that this editor cannot do. */
  readonly use: TransitionUse | "effect";
  readonly media: TransitionMedia;
  /** Seconds on the timeline. */
  readonly start: number;
  readonly end: number;
}

/**
 * Where a file of a timeline would show or sound otherwise than the project says, earliest first.
 * Transitions that this editor cannot do show and sound as fades. An export stops at the first of
 * them, instead of a file with a fade where the project says something else. Only what the file
 * gets counts: what does not show in the plan, or is not heard, is no matter.
 */
export function transitionsNotDone(
  plan: Pick<RenderPlan, "layers" | "joins">,
  audio: AudioPlan | undefined,
): readonly TransitionNotDone[] {
  const found: TransitionNotDone[] = [];
  for (const layer of plan.layers) {
    if (layer.effects?.some(({ missing }) => missing)) {
      const start = layer.shows?.from ?? layer.start;
      const end = layer.shows?.to ?? layer.end;
      found.push({ clip: layer.id, use: "effect", media: "picture", start, end });
    }
    for (const use of EDGES) {
      const transition = layer[use];
      if (!transition?.missing) continue;
      const { start, end } = transition;
      found.push({ clip: layer.id, use, media: "picture", start, end });
    }
  }
  for (const { from, missing, start, end } of plan.joins) {
    if (missing) found.push({ clip: from, use: "join", media: "picture", start, end });
  }
  // A join is there once, at the side before its cut.
  for (const { id, fades } of audio?.sounds ?? []) {
    for (const { use, way, missing, start, end } of fades ?? []) {
      if (missing && (use !== "join" || way === "out")) {
        found.push({ clip: id, use, media: "sound", start, end });
      }
    }
  }
  return found.toSorted((a, b) => a.start - b.start || a.clip.localeCompare(b.clip));
}

const NO_CONTENT: Readonly<Record<string, PropertyValue>> = {};

/** What of a clip is for its scene. */
export function contentOf(properties: Properties): Readonly<Record<string, PropertyValue>> {
  let content: Record<string, PropertyValue> | undefined;
  for (const [path, value] of Object.entries(properties)) {
    if (!isSceneOwned(path)) continue;
    content ??= {};
    content[path] = value;
  }
  return content ?? NO_CONTENT;
}

/** What of a text its layer is made from, besides the clip. */
interface TextParts {
  readonly properties: Properties;
  readonly enter: Transition | undefined;
  readonly exit: Transition | undefined;
  readonly source: TextSource;
  readonly base: TextArea;
}

interface BuiltLayer {
  readonly effects: ClipState["effects"];
  readonly asset: Asset | undefined;
  readonly scene: SceneSource | undefined;
  readonly properties: Properties;
  /** Of a text, and what they were made from. */
  readonly text: TextParts | undefined;
  readonly givens: TextGivens | undefined;
  /** Which of its edges a join has, and how far it shows past them for that. */
  readonly joined: string;
  /** The content of the files that its effects take. */
  readonly files: string;
  readonly layer: RenderLayer | undefined;
}

const built = new WeakMap<ClipState, BuiltLayer>();

/** What joins do to a clip: which of its edges they win over, and where it shows then. */
interface Joined {
  readonly enter: boolean;
  readonly exit: boolean;
  /** Seconds on the timeline, past its own ends. */
  readonly from?: number;
  readonly to?: number;
}

const NOT_JOINED: Joined = { enter: false, exit: false };

/**
 * What a text is drawn from: with the look of its track, the strings it names, its fonts and what
 * the picture format says. Nothing for what is no text, or is on a track it cannot be on.
 */
function textPartsOf(
  state: ProjectState,
  clip: ClipState,
  track: TrackState | undefined,
  version: Version | undefined,
): TextParts | undefined {
  const format = formatOf(state, version);
  if (clip.source.kind !== "text" || !format) return undefined;
  const { properties, enter, exit } = inherited(clip, track, version);
  const content = textContentOf(state, clip, version);
  const fonts = plannedFonts(state, properties, content);
  const source: TextSource = {
    kind: "text",
    ...content,
    fonts,
    maxWidth: widestIn(format),
    pictureWidth: stageOf(format).width,
  };
  return { properties, enter, exit, source, base: textAreaOf(format) };
}

/** All that the parts of a text come from, besides the clip. */
type TextGivens = readonly unknown[];

const givensOf = (
  state: ProjectState,
  track: TrackState | undefined,
  version: Version | undefined,
): TextGivens => [track, state.assets, state.locales, state.manifest, formatOf(state, version)];

/**
 * Clips that did not change keep their identity, so they keep their layer. That is what makes a
 * change to one clip of thousands cheap, and it tells at a glance which layers are still the same.
 * A text also keeps it when what it comes from changed in a way that is no matter for it: another
 * look of its track that it has a value of its own for, another string or another font.
 */
function layerOf(
  state: ProjectState,
  clip: ClipState,
  track: TrackState | undefined,
  version: Version | undefined,
  joins: Joined,
): RenderLayer | undefined {
  const asset = assetOf(state, clip);
  const scene = sceneOf(state, clip);
  const known = built.get(clip);
  const givens = clip.source.kind === "text" ? givensOf(state, track, version) : undefined;
  const isAsGiven = givens?.every((given, index) => given === known?.givens?.[index]) === true;
  const text = isAsGiven ? known?.text : textPartsOf(state, clip, track, version);
  const properties = effectiveProperties(clip, version);
  const joined = `${joins.enter} ${joins.exit} ${joins.from} ${joins.to}`;
  const files = effectFilesOf(clip)
    .map(({ asset: id }) => entryOf(state.assets, id)?.hash)
    .join();
  if (
    known?.effects === clip.effects &&
    known?.asset === asset &&
    known?.scene === scene &&
    known?.properties === properties &&
    known?.joined === joined &&
    known?.files === files &&
    deepEqual(known.text, text)
  ) {
    if (!isAsGiven) built.set(clip, { ...known, text, givens });
    return known.layer;
  }
  const edges = text ?? clip;
  const enter = joins.enter ? undefined : plannedEdge(clip, "enter", edges.enter);
  const exit = joins.exit ? undefined : plannedEdge(clip, "exit", edges.exit);
  // What moves the characters of a text is up to what draws it: only it knows them.
  const inText = (edge: PlannedTransition | undefined) =>
    edge && !edge.missing && isTextMotion(edge.how.type) ? edge : undefined;
  const [comes, goes] = [inText(enter), inText(exit)];
  const motion = { ...(comes && { enter: comes }), ...(goes && { exit: goes }) };
  const words = text && (comes || goes ? { ...text.source, motion } : text.source);
  const source = scene ?? words ?? sourceOf(clip, asset);
  const start = toSeconds(clipStart(clip));
  const end = toSeconds(clipEnd(clip));
  const shows = joins.from !== undefined || joins.to !== undefined;
  const effects = plannedEffects(clip, state);
  const time = mediaMapOf(state, clip);
  const goesOn = scene !== undefined && clip.sourceEnd !== undefined;
  const layer: RenderLayer | undefined = source && {
    id: clip.id,
    start,
    end,
    offset: toSeconds(clipOffset(clip)),
    ...(time && { time }),
    ...(goesOn && { sourceEnd: toSeconds(sourceEndOf(state, clip)) }),
    source,
    // A scene is laid out for its box, and a text makes it, so there is nothing to keep in proportion.
    fit: scene || text ? "fixed" : fitOf(properties),
    ...(text && { base: text.base }),
    ...(enter && !comes && { enter }),
    ...(exit && !goes && { exit }),
    ...(shows && { shows: { from: joins.from ?? start, to: joins.to ?? end } }),
    channels: channelsOf(text?.properties ?? properties, effects, text !== undefined),
    ...(effects.length > 0 && { effects }),
    ...(scene && { content: contentOf(properties) }),
  };
  const parts = { effects: clip.effects, asset, scene, properties, text, givens, joined, files };
  built.set(clip, { ...parts, layer });
  return layer;
}

/** What the joins of the drawn tracks do to their clips, by clip. */
function joinedClips(joins: readonly RenderJoin[]): ReadonlyMap<string, Joined> {
  const joined = new Map<string, Joined>();
  for (const join of joins) {
    const before = joined.get(join.from) ?? NOT_JOINED;
    // The clip before the cut goes on for what is after it, the one after starts early.
    joined.set(join.from, { ...before, exit: true, to: join.end });
    const after = joined.get(join.to) ?? NOT_JOINED;
    joined.set(join.to, { ...after, enter: true, from: join.start });
  }
  return joined;
}

/** A plan keeps the joins it had while they stay the same, so that it stays the same plan. */
const plannedJoins = new WeakMap<object, RenderJoin>();

function joinOf(join: JoinInEffect, state: JoinState): RenderJoin {
  const planned = plannedJoin(join);
  const known = plannedJoins.get(state);
  if (known && sameJoin(known, planned)) return known;
  plannedJoins.set(state, planned);
  return planned;
}

function sameJoin(a: RenderJoin, b: RenderJoin): boolean {
  return (
    a.id === b.id &&
    a.track === b.track &&
    a.from === b.from &&
    a.to === b.to &&
    a.start === b.start &&
    a.end === b.end &&
    a.duration === b.duration &&
    a.missing === b.missing &&
    a.overshoot === b.overshoot &&
    a.how.type === b.how.type &&
    JSON.stringify(a.how.values) === JSON.stringify(b.how.values) &&
    JSON.stringify(a.curve) === JSON.stringify(b.curve)
  );
}

/** The format of a version: the first one, unless the version says otherwise. */
export function formatOf(state: ProjectState, version?: Version) {
  const { formats } = state.manifest;
  return version?.format === undefined
    ? formats[0]
    : formats.find(({ id }) => id === version.format);
}

/**
 * Where a clip is while people drag it, and what it shows then: the exact times it would have, as
 * the project writes them. Nothing of it is in the project.
 */
export interface HeldClip {
  readonly start: string;
  readonly duration: string;
  readonly offset?: string;
  /** Its speed while that changes, null for its own. Without it, the one it has. */
  readonly time?: ClipTime | null;
  /** What it says while that changes, as a caption whose words move. Without it, its own. */
  readonly source?: ClipState["source"];
  /** It would be gone: nothing of it shows. */
  readonly gone?: boolean;
}

/** A timeline with some of its clips where a drag holds them, see `HeldClip`. */
function withHeld(
  state: ProjectState,
  timeline: TimelineState,
  held: ReadonlyMap<string, HeldClip>,
): TimelineState {
  const clips = { ...timeline.clips };
  for (const [id, { start, duration, offset, time, source, gone }] of held) {
    const clip = entryOf(timeline.clips, id);
    if (!clip) continue;
    const { offset: _offset, time: was, sourceEnd, ...rest } = clip;
    const now = time === undefined ? was : (time ?? undefined);
    const next: ClipState = {
      ...rest,
      start,
      duration,
      ...(offset !== undefined && { offset }),
      ...(now && { time: now }),
      ...(source && { source }),
      ...(gone && { hidden: true }),
    };
    // Another speed takes what it shows along, and with it where that ends.
    const goesOn =
      sourceEnd !== undefined && (time !== undefined || !isEndMoved(state, clip, next));
    clips[id] = goesOn ? { ...next, sourceEnd } : next;
  }
  return { ...timeline, clips };
}

/** What a plan leaves out. */
export interface PlanOptions {
  /** False for a picture without its captions, as when they go into a file of their own. */
  readonly captions?: boolean;
}

/**
 * What a timeline shows: a compositor needs nothing else. Captions are in front of all tracks of
 * pictures, whatever the order of the tracks says. Clips that a drag holds (`held`) are drawn where it
 * holds them, so that the picture follows a slip or a roll before anything is written: the same
 * way as what people try on properties goes on top of a plan.
 */
export function buildRenderPlan(
  state: ProjectState,
  timelineId: string,
  version?: Version,
  held?: ReadonlyMap<string, HeldClip>,
  { captions = true }: PlanOptions = {},
): RenderPlan | undefined {
  const stored = entryOf(state.timelines, timelineId);
  const timeline = stored && held && held.size > 0 ? withHeld(state, stored, held) : stored;
  const format = formatOf(state, version);
  if (!timeline || !format) return undefined;
  const { n, d } = parseTime(format.fps);
  const shown = orderedTracks(timeline).filter((track) => track.kind !== "audio" && !track.hidden);
  const tracks = [
    ...shown.filter(({ kind }) => kind === "video"),
    ...(captions ? shown.filter(({ kind }) => kind === "caption") : []),
  ];
  const lanes = new Map(tracks.map(({ id }) => [id, [] as RenderLayer[]]));
  const effective = joinsInEffect(timeline).filter(({ track }) => lanes.has(track));
  const planned = effective.map((join) => joinOf(join, timeline.joins?.[join.id] as JoinState));
  const joined = joinedClips(planned);
  for (const clip of Object.values(timeline.clips)) {
    const lane = lanes.get(clip.track);
    const joins = joined.get(clip.id) ?? NOT_JOINED;
    const track = entryOf(timeline.tracks, clip.track);
    const layer = lane && !clip.hidden ? layerOf(state, clip, track, version, joins) : undefined;
    if (layer) lane?.push(layer);
  }
  const layers = [...lanes.values()].flatMap((lane) => lane.toSorted((a, b) => a.start - b.start));
  // A join with nothing on either side draws nothing, which is no matter for anybody.
  const drawn = new Set(layers.map(({ id }) => id));
  const joins = planned
    .filter(({ from, to }) => drawn.has(from) || drawn.has(to))
    .toSorted((a, b) => a.start - b.start || a.id.localeCompare(b.id));
  return {
    width: format.width,
    height: format.height,
    stage: stageOf(format),
    camera: STILL_CAMERA,
    background: timeline.background ?? "#000000",
    scenes: {
      format: format.id,
      language: state.manifest.languages[0]?.id ?? "",
      fps: { num: Number(n), den: Number(d) },
    },
    layers,
    joins,
  };
}

const sameOnto = (a: OntoFrame | undefined, b: OntoFrame | undefined): boolean =>
  a === b ||
  (a !== undefined &&
    b !== undefined &&
    a.width === b.width &&
    a.height === b.height &&
    a.around === b.around);

/** Whether two plans draw the same. Layers that did not change are the same objects: see layerOf. */
export function samePlan(a: RenderPlan, b: RenderPlan): boolean {
  return (
    a.width === b.width &&
    a.height === b.height &&
    a.background === b.background &&
    sameOnto(a.onto, b.onto) &&
    a.camera === b.camera &&
    a.scenes.format === b.scenes.format &&
    a.scenes.language === b.scenes.language &&
    a.scenes.fps.num === b.scenes.fps.num &&
    a.scenes.fps.den === b.scenes.fps.den &&
    a.layers.length === b.layers.length &&
    a.layers.every((layer, index) => layer === b.layers[index]) &&
    a.joins.length === b.joins.length &&
    a.joins.every((join, index) => join === b.joins[index])
  );
}

/** The file of a clip with sound, as far as there is one. */
function soundFileOf(state: ProjectState, clip: ClipState): string | undefined {
  const { source } = clip;
  if (source.kind === "sound") return madeSoundOf(state, clip)?.file;
  if (source.kind !== "audio") return undefined;
  const media = source.media as MediaRef;
  return "asset" in media ? entryOf(state.assets, media.asset)?.hash : undefined;
}

/**
 * How a transition of sound goes, as far as this editor can tell. What it cannot do sounds as a
 * `fade`, and says so, as a picture shows one.
 */
function soundShapeOf(
  transition: TransitionRef,
  use: TransitionUse,
): Pick<SoundFade, "shape" | "missing"> {
  const found = findTransition(transition, "sound", use);
  if (found.kind !== "built-in" || !isSupported(found, "sound", use)) {
    return { shape: "power", missing: true };
  }
  return { shape: found.type === "fade-linear" ? "gain" : "power" };
}

/** The transition at the start or the end of a clip with sound. It is never longer than the clip. */
function edgeFade(clip: ClipState, edge: Edge): SoundFade | undefined {
  const transition = clip[edge];
  if (!transition) return undefined;
  const length = edgeLength(parseTime(transition.duration), parseTime(clip.duration));
  const [start, end] =
    edge === "enter"
      ? [clipStart(clip), add(clipStart(clip), length)]
      : [subtract(clipEnd(clip), length), clipEnd(clip)];
  return {
    use: edge,
    way: edge === "enter" ? "in" : "out",
    ...soundShapeOf(transition, edge),
    start: toSeconds(start),
    end: toSeconds(end),
    duration: toSeconds(length),
    ...(transition.curve && { curve: transition.curve }),
  };
}

/** One side of a cross-fade, over the whole of its join, with where that is, exactly. */
function joinFade(join: JoinInEffect, way: SoundFade["way"]) {
  const { from, to } = spanOfJoin(join);
  const { transition } = join;
  const fade: SoundFade = {
    use: "join",
    way,
    ...soundShapeOf(transition, "join"),
    start: toSeconds(from),
    end: toSeconds(to),
    duration: toSeconds(subtract(to, from)),
    ...(transition.curve && { curve: transition.curve }),
  };
  return { fade, from, to };
}

/**
 * What people are trying out, by clip and property path, which they have to hear: a path that is
 * there with no value is a property they took away.
 */
export type TriedValues = ReadonlyMap<string, ReadonlyMap<string, PropertyValue | undefined>>;

/** Properties with what is tried on them: undefined takes one away. */
function withTried(
  properties: Properties,
  trying: ReadonlyMap<string, PropertyValue | undefined> | undefined,
): Properties {
  if (!trying || trying.size === 0) return properties;
  const changed: Record<string, PropertyValue> = { ...properties };
  for (const [path, value] of trying) {
    if (value === undefined) delete changed[path];
    else changed[path] = value;
  }
  return changed;
}

/** A clip with sound as a mix has it, with its own properties apart from those of its track. */
interface ClipSound {
  readonly clip: ClipState;
  readonly layer: Omit<SoundLayer, "gain">;
  readonly track: AudioTrackState;
  readonly properties: Properties;
}

/** How a property of sound is mixed: still, as a number, or a curve, see `mix-plan.ts`. */
function soundChannelOf(value: PropertyValue | undefined): Channel | undefined {
  return value === undefined ? undefined : channelOf(value, "number");
}

/** The volume of a clip or a track as the mix takes it: a gain, or keys in decibels. */
function volumeOf(properties: Properties | undefined): Pick<MixSound, "gain" | "volume"> {
  const channel = soundChannelOf(entryOf(properties, "audio.volume"));
  if (channel?.kind === "curve") return { gain: 1, volume: channel };
  const decibels = channel?.kind === "still" ? (channel.value as number) : 0;
  return { gain: gainOfDecibels(decibels) };
}

/** The pan of a clip or a track as the mix takes it, and nothing for the middle. */
function panIn(properties: Properties | undefined): Pick<MixSound, "pan"> {
  const channel = soundChannelOf(entryOf(properties, "audio.pan"));
  if (!channel || (channel.kind === "still" && panOf(channel.value as number) === 0)) return {};
  return { pan: channel };
}

/** The sounds of the clips on these tracks, with their transitions and joins. */
function clipSounds(
  state: ProjectState,
  timeline: TimelineState,
  tracks: ReadonlyMap<string, AudioTrackState>,
  tried?: TriedValues,
): ClipSound[] {
  // Joins win over the transitions at their edges, and have their clips sound past the cut.
  const joined = new Map<string, JoinInEffect>();
  for (const join of joinsInEffect(timeline)) {
    if (!tracks.has(join.track)) continue;
    joined.set(`${join.from.id} exit`, join).set(`${join.to.id} enter`, join);
  }
  const sounds: ClipSound[] = [];
  for (const clip of Object.values(timeline.clips)) {
    const track = tracks.get(clip.track);
    if (!track || clip.hidden) continue;
    const file = soundFileOf(state, clip);
    if (file === undefined) continue;
    const properties = withTried(effectiveProperties(clip), tried?.get(clip.id));
    let start = clipStart(clip);
    let end = clipEnd(clip);
    const fades: SoundFade[] = [];
    const enter = joined.get(`${clip.id} enter`);
    if (enter) {
      const fade = joinFade(enter, "in");
      start = fade.from;
      fades.push(fade.fade);
    } else {
      const fade = edgeFade(clip, "enter");
      if (fade) fades.push(fade);
    }
    const exit = joined.get(`${clip.id} exit`);
    if (exit) {
      const fade = joinFade(exit, "out");
      end = fade.to;
      fades.push(fade.fade);
    } else {
      const fade = edgeFade(clip, "exit");
      if (fade) fades.push(fade);
    }
    const time = mediaMapOf(state, clip);
    const pitch = pitchOf(properties);
    const kept = firstValue(entryOf(properties, "audio.preservePitch")) !== false;
    sounds.push({
      clip,
      track,
      properties,
      layer: {
        id: clip.id,
        file,
        start: toSeconds(start),
        end: toSeconds(end),
        // Its own clock, which reads less before the clip.
        offset: toSeconds(subtract(clipOffset(clip), subtract(clipStart(clip), start))),
        ...(time && { time }),
        ...(pitch !== 0 && { pitch }),
        ...(time && !kept && changesPitch(time) && { tape: true as const }),
        ...(fades.length > 0 && { fades }),
        ...(clip.source.kind === "sound" && { made: true as const }),
      },
    });
  }
  return sounds;
}

/** Two octaves, either way. */
const MOST_PITCH = 24;

/** How many semitones higher a clip is to sound. */
function pitchOf(properties: Properties): number {
  const value = firstValue(entryOf(properties, "audio.pitch"));
  return typeof value === "number" ? Math.min(Math.max(value, -MOST_PITCH), MOST_PITCH) : 0;
}

/** Whether a sound gets higher or lower at this speed, where nothing keeps its pitch. */
const changesPitch = ({ knots, speed }: TimeMap) => knots !== undefined || speed !== 1;

const audioTracksOf = (timeline: TimelineState) =>
  orderedTracks(timeline).filter((track): track is AudioTrackState => track.kind === "audio");

/**
 * What a timeline sounds like as people hear it: the sounds of `buildMixPlan` on the tracks that are
 * heard (solo wins: as soon as one track has it, only those). `only` is one
 * track by itself, muted or not, as people pick it to look at.
 */
export function buildAudioPlan(state: ProjectState, timelineId: string, only?: string): MixPlan {
  const plan = buildMixPlan(state, timelineId);
  const heard =
    only === undefined ? audibleTracks(plan.tracks) : new Set(plan.tracks.map(({ id }) => id));
  const tracks = plan.tracks.filter(
    (track) => heard.has(track.id) && (only === undefined || track.id === only),
  );
  const kept = new Set(tracks.map(({ id }) => id));
  return {
    sounds: plan.sounds.filter((sound) => kept.has(sound.track)),
    tracks,
    ...(plan.master && { master: plan.master }),
  };
}

/**
 * What the mix engine plays: every track of sound, muted or not, with the volume and pan of a clip
 * apart from those of its track, as the mix applies them one after the other (see `mix-plan.ts`).
 * `tried` is what people are trying out, which they have to hear.
 */
export function buildMixPlan(
  state: ProjectState,
  timelineId: string,
  tried?: TriedValues,
  /** What people are trying on tracks, as a fader that is still in their hands, by track. */
  triedTracks?: TriedValues,
  /** What people are trying on the master, by path. */
  triedMaster?: ReadonlyMap<string, PropertyValue | undefined>,
): MixPlan {
  const timeline = entryOf(state.timelines, timelineId);
  if (!timeline) return { sounds: [], tracks: [] };
  const all = audioTracksOf(timeline);
  const sounds = clipSounds(state, timeline, new Map(all.map((track) => [track.id, track])), tried);
  const master = timeline.mix?.master;
  const masterProperties = withTried(master?.properties ?? {}, triedMaster);
  const limitOn = firstValue(entryOf(masterProperties, "limit.on"));
  const ceiling = firstValue(entryOf(masterProperties, "limit.ceiling"));
  const masterEffects = soundEffectsOf(master?.effects ?? [], masterProperties);
  return {
    sounds: sounds.map(({ layer, track, properties, clip }) => {
      const effects = soundEffectsOf(effectsOf(clip), properties, clip);
      return {
        ...layer,
        ...volumeOf(properties),
        ...panIn(properties),
        track: track.id,
        ...(effects.length > 0 && { effects }),
      };
    }),
    tracks: all.map((track) => {
      const properties = withTried(track.properties ?? {}, triedTracks?.get(track.id));
      const effects = soundEffectsOf(track.effects ?? [], properties);
      return {
        id: track.id,
        ...volumeOf(properties),
        ...panIn(properties),
        ...(effects.length > 0 && { effects }),
        muted: track.muted === true,
        solo: track.solo === true,
      };
    }),
    master: {
      ...volumeOf(masterProperties),
      ...(masterEffects.length > 0 && { effects: masterEffects }),
      ...((typeof limitOn === "boolean" ? limitOn : MASTER_LIMIT_ON) && {
        limit: { ceiling: ceilingOf(ceiling) },
      }),
    },
  };
}

/** Whether the safe limiter of the master is on where a project does not say: see `limit.on`. */
const MASTER_LIMIT_ON = BUILT_IN_PROPERTIES["limit.on"]?.default !== false;

/** Whether the master of a timeline has its safe limiter on, as the mix has it. */
export function masterLimited(state: ProjectState, timelineId: string): boolean {
  const on = firstValue(
    entryOf(entryOf(state.timelines, timelineId)?.mix?.master?.properties, "limit.on"),
  );
  return typeof on === "boolean" ? on : MASTER_LIMIT_ON;
}
const CEILING = BUILT_IN_PROPERTIES["limit.ceiling"];

/** The ceiling of the safe limiter, within what the format takes. */
function ceilingOf(value: Value | undefined): number {
  const fallback = (CEILING?.default as number | undefined) ?? -1;
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(Math.max(value, CEILING?.min ?? -12), CEILING?.max ?? 0);
}

/**
 * The effects of sound of a clip, a track or the master as the mix runs them: those that are on and
 * that this editor has for sound, with their parameters as numbers. A clip's have the stretch of the
 * timeline they work in.
 */
function soundEffectsOf(
  effects: readonly ClipEffect[],
  properties: Properties,
  clip?: ClipState,
): MixEffect[] {
  return effects.flatMap((effect): MixEffect[] => {
    if (effect.enabled === false) return [];
    const found = findEffect(effect.type, "sound");
    if (found.kind !== "built-in") return [];
    const range = clip ? effectRangeOf(clip, effect) : {};
    if (range === "nowhere") return [];
    const params: Record<string, Channel> = {};
    for (const spec of found.spec.properties) {
      const value = entryOf(properties, effectPath(effect.id, spec.path));
      if (value === undefined) continue;
      const channel = paramChannelOf(spec, value);
      if (channel) params[spec.path] = channel;
    }
    return [{ id: effect.id, type: effect.type, params, ...range }];
  });
}

/** A parameter of a sound effect as a number the engine reads: switches 0 or 1, choices a number. */
function paramChannelOf(spec: PropertySpec, value: PropertyValue): Channel | undefined {
  if (spec.type === "number" && spec.animatable !== false) return channelOf(value, "number");
  const plain = firstValue(value);
  const number =
    spec.type === "boolean"
      ? plain === true
        ? 1
        : plain === false
          ? 0
          : undefined
      : typeof plain === "string"
        ? Number(plain)
        : typeof plain === "number"
          ? plain
          : undefined;
  return number === undefined || !Number.isFinite(number)
    ? undefined
    : { kind: "still", value: number };
}
