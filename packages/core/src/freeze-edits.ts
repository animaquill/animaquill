import {
  BUILT_IN_PROPERTIES,
  ZERO,
  add,
  compare,
  effectOfPath,
  findEffect,
  formatTime,
  isAnimation,
  multiply,
  newId,
  parseTime,
  rational,
  subtract,
  toSeconds,
  type ClipTime,
  type PropertySpec,
  type PropertyValue,
  type Rational,
  type Value,
  type ValueType,
} from "@animaquill/schema";
import {
  PieceLinks,
  assertFree,
  clipPath,
  extendToFit,
  followJoins,
  forEachOverride,
  joinPath,
  joinsTogether,
  splitClip,
  timelineOf,
  timelinePath,
  type Span,
} from "./clip-edits.ts";
import { isTimed, loopLength, mediaMoment, sourceEndOf, timeOf } from "./clip-time.ts";
import { accepts, compileChannel, sample } from "./curve.ts";
import type { Draft } from "./draft.ts";
import { fail, nameOf } from "./failures.ts";
import {
  clipEnd,
  clipOffset,
  clipStart,
  contentEnd,
  effectsOf,
  entryOf,
  type ClipState,
  type ProjectState,
} from "./model.ts";
import { checkTracks, oneFrame, type RippleTracks } from "./ripple-edits.ts";
import { checkNoNewOverlap } from "./slip-edits.ts";
import { goesAlong } from "./speed-edits.ts";
import { FrameGrid, Warp, applyWarp, warpSections, type ShortClip } from "./time-warp.ts";

/*
 * Standing still on a frame. The still is a clip of its own at speed 0: the clip is cut where it
 * stands still, and goes on after it, or not at all.
 */

export interface Freeze {
  readonly clip: string;
  readonly at: string;
  readonly duration?: string | undefined;
  /** `insert` puts the still in between, `rest` has the clip stand still from there on. */
  readonly mode?: "insert" | "rest" | undefined;
  /** Clips that are cut at the same moment and wait until the clip goes on, such as its sound. */
  readonly together?: readonly string[] | undefined;
  readonly ripple?: boolean | undefined;
  readonly rippleTracks?: RippleTracks;
  readonly id?: string | undefined;
}

export interface Frozen {
  /** The still. */
  readonly id: string;
  /** What goes on after it. */
  readonly after?: string;
  readonly moved: readonly string[];
  readonly resized: readonly string[];
  readonly short: readonly ShortClip[];
  readonly joinsRemoved: readonly string[];
}

const DEFAULT_SECONDS = "3";
/** Kinds that have a time of their own and nothing to see: standing still, a sound is silence. */
const HEARD = new Set(["audio", "sound"]);

/** What a property of a clip is, as far as the project says: code says itself what its own are. */
function specOf(state: ProjectState, clip: ClipState, path: string): PropertySpec | undefined {
  const built = entryOf(BUILT_IN_PROPERTIES, path);
  if (built) return built;
  const effect = effectOfPath(path);
  if (effect) {
    const type = effectsOf(clip).find(({ id }) => id === effect.effect)?.type;
    const found = type === undefined ? undefined : findEffect(type, "picture");
    return found?.kind === "built-in"
      ? found.spec.properties.find((spec) => spec.path === effect.parameter)
      : undefined;
  }
  const { source } = clip;
  if (source.kind !== "scene" || !path.startsWith("param.")) return undefined;
  const scene = entryOf(state.scenes, (source as { readonly scene: string }).scene);
  const param = scene?.params?.find(({ id }) => `param.${id}` === path);
  return param && ({ ...param, path } as unknown as PropertySpec);
}

/** What values without a description can be mixed as. */
const GUESSES: readonly ValueType[] = ["number", "color", "numbers"];

/** The value of a property when the clock of its clip reads this, shaking included. */
function heldAt(spec: PropertySpec | undefined, value: PropertyValue, clock: number): Value {
  if (!isAnimation(value)) return value;
  const first = value.keys[0]?.value as Value;
  if (spec?.animatable === false) return first;
  const type =
    spec?.type ?? GUESSES.find((guess) => value.keys.every((key) => accepts(guess, key.value)));
  const channel = compileChannel(value, type ?? (typeof first === "boolean" ? "boolean" : "text"));
  const held = channel ? sample(channel, clock) : first;
  // On its way it can go past what may be written.
  if (typeof held !== "number") return held;
  return Math.min(Math.max(held, spec?.min ?? -Infinity), spec?.max ?? Infinity);
}

type Properties = Readonly<Record<string, PropertyValue>>;

/** The properties of a clip as they are at a reading of its clock, for good. */
function heldProperties(
  state: ProjectState,
  clip: ClipState,
  properties: Properties | undefined,
  clock: Rational,
  isKept: (path: string) => boolean,
): Properties | undefined {
  const held = Object.entries(properties ?? {})
    .filter(([path]) => isKept(path))
    .map(([path, value]) => [path, heldAt(specOf(state, clip, path), value, toSeconds(clock))]);
  return held.length > 0 ? (Object.fromEntries(held) as Properties) : undefined;
}

/** The second that shows, within one time around the media of a clip that starts over. */
function withinLoop(media: Rational, length: Rational | undefined, back: boolean): Rational {
  if (!length || compare(length, ZERO) <= 0) return media;
  const { n, d } = { n: media.n * length.d, d: media.d * length.n };
  let laps = n / d;
  if (n < 0n && n % d !== 0n) laps -= 1n;
  // Backwards the seam belongs to the time around that ends there.
  if (back && n % d === 0n) laps -= 1n;
  return subtract(media, multiply(length, rational(laps)));
}

/** Writes the clip `id` as the still of `clip` at `at`, which says where it is and its edges. */
function writeStill(
  draft: Draft,
  timeline: string,
  clip: ClipState,
  at: Rational,
  still: Pick<ClipState, "id" | "start" | "duration"> &
    Partial<Pick<ClipState, "enter" | "exit" | "link">>,
): void {
  const {
    time: _time,
    loop: _loop,
    enter: _enter,
    exit: _exit,
    link: _link,
    offset: _offset,
    properties,
    effects,
    ...rest
  } = clip;
  const since = subtract(at, clipStart(clip));
  const clock = add(clipOffset(clip), since);
  const from = timeOf(clip);
  const back = from?.reverse === true;
  const media = withinLoop(mediaMoment(from, clock), loopLength(draft.state, clip), back);
  const time: ClipTime = {
    speed: 0,
    ...(back && { reverse: true }),
    ...(compare(media, ZERO) !== 0 && { zero: formatTime(media) }),
  };
  // Effects that work at this moment go on doing that, for as long as it stands still.
  const working = new Set(
    effectsOf(clip)
      .filter(
        ({ start, end }) =>
          (start === undefined || compare(parseTime(start), since) <= 0) &&
          (end === undefined || compare(parseTime(end), since) > 0),
      )
      .map(({ id }) => id),
  );
  const kept = Object.entries(effects ?? {})
    .filter(([id]) => working.has(id))
    .map(([id, { start: _start, end: _end, ...effect }]) => [id, effect]);
  const isKept = (path: string) => {
    const effect = effectOfPath(path);
    return effect === undefined || working.has(effect.effect);
  };
  const { state } = draft;
  const held = heldProperties(state, clip, properties, clock, isKept);
  draft.set(clipPath(timeline, still.id), {
    ...rest,
    ...still,
    ...(compare(clock, ZERO) !== 0 && { offset: formatTime(clock) }),
    time,
    // Its code draws the frame as it was, also in the middle of an exit.
    ...(clip.source.kind === "scene" && { sourceEnd: formatTime(sourceEndOf(state, clip)) }),
    ...(held && { properties: held }),
    ...(kept.length > 0 && { effects: Object.fromEntries(kept) }),
  });
  forEachOverride(draft, timeline, clip.id, (changes, _path, version) => {
    const {
      start: _start,
      duration: _duration,
      offset: _changed,
      properties: changed,
      ...shared
    } = changes;
    const fixed = Object.entries(changed ?? {}).flatMap(([path, { value, base }]) => {
      if (!isKept(path)) return [];
      const spec = specOf(state, clip, path);
      const seconds = toSeconds(clock);
      const now = {
        value: heldAt(spec, value, seconds),
        ...(base !== undefined && { base: heldAt(spec, base, seconds) }),
      };
      return [[path, now] as const];
    });
    const all = { ...shared, ...(fixed.length > 0 && { properties: Object.fromEntries(fixed) }) };
    const target = [...timelinePath(timeline), "overrides", version, "clips", still.id];
    if (Object.keys(all).length > 0) draft.set(target, all);
    else if (still.id === clip.id) draft.delete(target);
  });
}

export function freezeClip(draft: Draft, timeline: string, freeze: Freeze): Frozen {
  const target = timelineOf(draft, timeline);
  const clipOf = (id: string) =>
    entryOf(target.clips, id) ?? fail("not-found", { kind: "clip", id });
  const clip = clipOf(freeze.clip);
  const { kind } = clip.source;
  if (!isTimed(draft.state, clip) || HEARD.has(kind)) {
    fail("invalid-value", { rule: "freeze-kind", clip: clip.id, ...nameOf(clip), kind });
  }
  const at = parseTime(freeze.at);
  const [start, end] = [clipStart(clip), clipEnd(clip)];
  if (compare(at, start) < 0 || compare(at, end) >= 0) {
    fail("invalid-value", { rule: "cut-outside", clip: clip.id, at: freeze.at });
  }
  const atStart = compare(at, start) === 0;
  const together = joinsTogether(target);
  const nothing = { moved: [], resized: [], short: [] };

  if (freeze.mode === "rest") {
    const id = atStart ? clip.id : (freeze.id ?? newId("clip"));
    if (!atStart) {
      splitClip(draft, timeline, clip, at, id);
    }
    const now = entryOf(timelineOf(draft, timeline).clips, id) as ClipState;
    const { start: from, duration, enter, exit, link } = now;
    writeStill(draft, timeline, clip, at, {
      id,
      start: from,
      duration,
      ...(enter && { enter }),
      ...(exit && { exit }),
      ...(link !== undefined && { link }),
    });
    return { id, ...nothing, joinsRemoved: followJoins(draft, timeline, together) };
  }

  const { ripple = true, rippleTracks } = freeze;
  const grid = new FrameGrid(oneFrame(draft));
  const wanted = add(at, parseTime(freeze.duration ?? DEFAULT_SECONDS));
  // What goes on is on a frame again when the cut is.
  const nearest = grid.isOn(at) ? grid.nearest(wanted) : wanted;
  const least = add(at, grid.frame);
  const resumes = compare(nearest, least) < 0 ? least : nearest;
  const length = subtract(resumes, at);
  const isInside = (each: ClipState) =>
    compare(clipStart(each), at) < 0 && compare(clipEnd(each), at) > 0;
  const others = [...new Set(freeze.together ?? [])].filter((id) => id !== clip.id).map(clipOf);
  const cut = [clip, ...others].filter(isInside);
  // What starts right here waits as a whole.
  const waiting = [clip, ...others].filter((each) => compare(clipStart(each), at) === 0);
  const later = (each: ClipState): Span => ({
    from: add(clipStart(each), length),
    to: add(clipEnd(each), length),
  });

  const warp = new Warp(grid);
  const changed = new Map<string, Span>([
    ...cut.map((each) => [each.id, { from: clipStart(each), to: at }] as const),
    ...waiting.map((each) => [each.id, later(each)] as const),
  ]);
  let along: ReturnType<typeof goesAlong> | undefined;
  if (ripple) {
    checkTracks(target, rippleTracks);
    // What starts here or later waits for the still to be over, and what goes on over it lasts on.
    // At the very start of the clip the still is what starts here, with all else that does.
    const to = atStart ? add(at, grid.frame) : at;
    const into = (moment: Rational) => (compare(moment, at) === 0 ? moment : add(moment, length));
    warp.push({ from: at, to, into }, atStart ? undefined : resumes);
    along = goesAlong(draft, target, warp, changed, grid, rippleTracks);
    checkNoNewOverlap(target, new Map([...changed, ...along.placed]));
  } else {
    const moving = new Set(changed.keys());
    for (const each of [...cut, ...waiting]) {
      assertFree(target, each.track, [{ from: at, to: later(each).to }], moving);
    }
  }

  const id = freeze.id ?? newId("clip");
  const links = new PieceLinks();
  for (const each of cut) links.expect(each.link, at);
  let after: string = clip.id;
  const pieces: string[] = [];
  for (const each of cut) {
    const piece = newId("clip");
    splitClip(draft, timeline, each, at, piece, links.linkFor(each.link, at));
    if (each.id === clip.id) after = piece;
    pieces.push(piece);
  }
  writeStill(draft, timeline, clip, at, {
    id,
    start: formatTime(at),
    duration: formatTime(length),
    // At its very start the still is what comes in, and what the clip before it goes over to.
    ...(atStart && clip.enter && { enter: clip.enter }),
  });
  if (atStart) {
    if (clip.enter) draft.delete([...clipPath(timeline, clip.id), "enter"]);
    for (const [join, { to }] of Object.entries(timelineOf(draft, timeline).joins ?? {})) {
      if (to === clip.id) draft.set([...joinPath(timeline, join), "to"], id);
    }
  }
  for (const each of waiting) {
    draft.set([...clipPath(timeline, each.id), "start"], formatTime(later(each).from));
  }
  for (const piece of pieces) {
    draft.set([...clipPath(timeline, piece), "start"], formatTime(resumes));
  }
  if (along) applyWarp(draft, timeline, warp, along.placed);
  if (along?.whole) warpSections(draft, timeline, warp, grid.frame);
  extendToFit(draft, timeline, contentEnd(timelineOf(draft, timeline)));
  const joinsRemoved = followJoins(draft, timeline, together);
  const { moved, resized, short } = along ?? nothing;
  return { id, after, moved, resized, short, joinsRemoved };
}
