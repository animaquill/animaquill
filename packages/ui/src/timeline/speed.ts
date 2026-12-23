import {
  canLoop,
  clipStart,
  isTimed,
  timeOf,
  type ClipState,
  type CommandCall,
  type CommandFailure,
  type ProjectState,
  type ProjectStore,
  type ShortClip,
} from "@animaquill/core";
import {
  LEAST_SPEED,
  MOST_SPEED,
  SPEED_PLACES,
  compare,
  formatTime,
  parseTime,
  subtract,
  toSeconds,
} from "@animaquill/schema";
import { Emitter } from "../workbench/emitter.ts";
import type { FollowClock } from "./follow.ts";
import { frameTime } from "./frames.ts";
import { isInsideClip, type ClipBox, type Row, type TimelineModel } from "./model.ts";

/*
 * How fast clips go, as people change it: what a drag shows before anything is written, what a click
 * writes, and freezing a picture. The project knows how it all works out, see speed-edits.ts there.
 */

/** What people ask for: a speed, so many times the speed each has, a length, or the way it goes. */
export type SpeedChange =
  | { readonly speed: number }
  | { readonly by: number }
  /** In seconds of the timeline, exactly. */
  | { readonly duration: string }
  | { readonly reverse: boolean }
  /** Forwards, at the speed of the media. */
  | { readonly reset: true };

/** The one speed of a clip, 1 without any, and undefined where it changes along the clip. */
export function speedOf(clip: Pick<ClipState, "source" | "time">): number | undefined {
  const speed = timeOf(clip)?.speed ?? 1;
  return typeof speed === "number" ? speed : undefined;
}

export const isReversed = (clip: Pick<ClipState, "source" | "time">): boolean =>
  timeOf(clip)?.reverse === true;

/** Whether a clip stands still on one picture. */
export const isFrozen = (clip: Pick<ClipState, "source" | "time">): boolean => speedOf(clip) === 0;

/** "1.5×": as many places as it takes to tell speeds apart, and none that say nothing. */
export const formatSpeed = (speed: number): string =>
  `${Number(speed.toFixed(speed < 1 ? 3 : 2))}×`;

/** "×1.5": what clips that differ all go by, apart from "1.5×", which is how fast one goes. */
export const formatTimes = (by: number): string => `×${Number(by.toFixed(by < 1 ? 3 : 2))}`;

/** "1.5×", and "◀ 1.5×" backwards. */
export const formatPace = (speed: number, reverse = false): string =>
  `${reverse ? "◀ " : ""}${formatSpeed(speed)}`;

/** What a clip says about its speed after its name: nothing at its own speed. */
export function speedMark(clip: Pick<ClipState, "source" | "time">): string | undefined {
  const speed = speedOf(clip);
  const reverse = isReversed(clip);
  if (speed === undefined || speed === 0 || (speed === 1 && !reverse)) return undefined;
  return formatPace(speed, reverse);
}

/** Within what a clip can go, as exactly as a project says it. */
export const limitedSpeed = (speed: number): number =>
  Number(Math.min(Math.max(speed, LEAST_SPEED), MOST_SPEED).toFixed(SPEED_PLACES));

/** Whether a clip has a speed that people can change: not one that stands still. */
export const hasSpeed = (state: ProjectState, clip: ClipState): boolean =>
  isTimed(state, clip) && !isFrozen(clip);

const SHOWS = new Set(["video", "scene", "image", "timeline"]);

/** Whether a clip has a moving picture that can stand still. */
export const canFreeze = (state: ProjectState, clip: ClipState): boolean =>
  SHOWS.has(clip.source.kind) && hasSpeed(state, clip);

/** The speeds that menus offer. Any other one is typed. */
export const SPEEDS = [0.5, 0.75, 1.25, 1.5, 2, 4] as const;

/** How much of the project goes along with a change of speed, for the command. */
export interface Along {
  readonly ripple: boolean;
  readonly rippleTracks: readonly string[];
}

/** Clips that ask for the same go in one command, which works out what goes along at once. */
function grouped<T>(clips: readonly ClipState[], keyOf: (clip: ClipState) => T) {
  const groups = new Map<T, string[]>();
  for (const clip of clips) {
    const key = keyOf(clip);
    const group = groups.get(key);
    if (group) group.push(clip.id);
    else groups.set(key, [clip.id]);
  }
  return [...groups];
}

/** The commands for a change of the speed of clips. None where they are as asked already. */
export function speedCalls(
  timeline: string,
  clips: readonly ClipState[],
  change: SpeedChange,
  { ripple, rippleTracks }: Along,
): readonly CommandCall[] {
  const along = ripple ? { ripple, rippleTracks } : {};
  const call = (
    ids: readonly string[],
    params: Readonly<Record<string, unknown>>,
  ): CommandCall => ({
    type: "clip.setSpeed",
    params: { timeline, clips: ids, ...params, ...along },
  });
  const ordered = clips.toSorted((a, b) => compare(clipStart(a), clipStart(b)));
  if ("reverse" in change) {
    const turning = ordered.filter((clip) => isReversed(clip) !== change.reverse);
    // With the speed they have, so that only the way they go changes. Where it changes on the way
    // they have no one speed, and keep how long they are instead.
    const steady = turning.filter((clip) => speedOf(clip) !== undefined);
    const uneven = turning.filter((clip) => speedOf(clip) === undefined);
    const { reverse } = change;
    return [
      ...grouped(steady, speedOf).map(([speed, ids]) => call(ids, { speed, reverse })),
      ...grouped(uneven, ({ duration }) => duration).map(([duration, ids]) =>
        call(ids, { duration, reverse }),
      ),
    ];
  }
  if ("duration" in change) {
    const wanted = parseTime(change.duration);
    const other = ordered.filter((clip) => compare(parseTime(clip.duration), wanted) !== 0);
    return grouped(other, ({ duration }) => duration).map(([, ids]) =>
      call(ids, { duration: change.duration }),
    );
  }
  if ("by" in change) {
    const wanted = (clip: ClipState) => limitedSpeed((speedOf(clip) ?? 1) * change.by);
    const other = ordered.filter((clip) => wanted(clip) !== speedOf(clip));
    return grouped(other, wanted).map(([speed, ids]) => call(ids, { speed }));
  }
  if ("reset" in change) {
    const other = ordered.filter((clip) => speedOf(clip) !== 1 || isReversed(clip));
    return grouped(other, isReversed).map(([back, ids]) =>
      call(ids, { speed: 1, ...(back && { reverse: false }) }),
    );
  }
  const speed = limitedSpeed(change.speed);
  const other = ordered.filter((clip) => speedOf(clip) !== speed);
  return other.length === 0
    ? []
    : [
        call(
          ordered.map(({ id }) => id),
          { speed },
        ),
      ];
}

/**
 * A change as far as there is room for it while nothing else moves: slower takes longer, up to where
 * the next clip on the track starts.
 */
export function fittedChange(
  model: TimelineModel,
  clips: readonly ClipState[],
  change: SpeedChange,
): SpeedChange {
  if ("reverse" in change || "reset" in change) return change;
  /** How long the clip can get, if anything comes after it. */
  const roomOf = (clip: ClipState) => {
    const row = model.rowOfClip.get(clip.id)?.clips ?? [];
    const next = row[row.findIndex(({ id }) => id === clip.id) + 1];
    return next && subtract(clipStart(next.clip), clipStart(clip));
  };
  if ("duration" in change) {
    let wanted = parseTime(change.duration);
    for (const clip of clips) {
      const room = roomOf(clip);
      if (room && compare(room, wanted) < 0) wanted = room;
    }
    return { duration: formatTime(wanted) };
  }
  let least = 0;
  for (const clip of clips) {
    const room = roomOf(clip);
    const speed = speedOf(clip);
    if (!room || speed === undefined) continue;
    const share = toSeconds(parseTime(clip.duration)) / Math.max(toSeconds(room), 1e-9);
    least = Math.max(least, "by" in change ? share : share * speed);
  }
  // Rounded up: a hair faster still ends on the same frame, and a hair slower would not fit.
  const step = 10 ** SPEED_PLACES;
  least = Math.ceil(least * step - 1e-6) / step;
  if ("by" in change) return change.by < least ? { by: least } : change;
  return change.speed < least ? { speed: least } : change;
}

/** A change that is not written yet, and all of the project as it would be with it. */
export interface TriedSpeed {
  readonly change: SpeedChange;
  /** The clips whose speed changes, by id. */
  readonly clips: readonly string[];
  readonly state: ProjectState;
  readonly model: TimelineModel;
  /** All clips that go along, for AI to stay away from until people let go. */
  readonly touched: ReadonlySet<string>;
}

interface SpeedResult {
  readonly clips?: readonly { readonly id: string }[];
  readonly moved?: readonly string[];
  readonly resized?: readonly string[];
  readonly short?: readonly ShortClip[];
}

export interface SpeedHost {
  readonly store: ProjectStore | undefined;
  /** The timeline as the project has it. */
  readonly model: TimelineModel | undefined;
  readonly selection: ReadonlySet<string>;
  readonly frame: number;
  /** Whether what else is on the timeline goes along. */
  readonly ripple: boolean;
  readonly clock: FollowClock;
  /** Those that are there and not on a locked track. */
  changeable(ids: Iterable<string>): readonly string[];
  rippleTracks(): readonly string[];
  /** The timeline that a state of the project comes to. */
  modelOf(state: ProjectState): TimelineModel | undefined;
  /** What is tried changed: everything that shows the timeline has to draw. */
  show(): void;
  /** Writes commands as one step, and says so when they cannot be. Resolves to their results. */
  run(
    calls: readonly CommandCall[],
    failed?: (failure: CommandFailure) => boolean,
  ): readonly unknown[] | undefined;
  tellLockedLeft(clips: ReadonlySet<string>): void;
  /** Tracks that stayed as they are because they are locked, while the rest went along. */
  tellLockedTracks(rows: readonly Row[]): void;
  /** Slower takes longer than there is room for, and nothing goes along: `goAlong` lets it. */
  tellNoRoom(failure: CommandFailure, goAlong: () => void): void;
  /** From now on what else is on the timeline goes along. */
  letRipple(): void;
  tellShort(clips: readonly ShortClip[]): void;
  select(clip: string): void;
}

/** How long a picture stands still that people freeze, in seconds: they drag its edge from there. */
export const FREEZE_SECONDS = 3;

/**
 * Changes the speed of the selected clips. While people drag, the project only works out what it
 * would come to, at most once for each time the screen draws, and the timeline and the preview show
 * that; letting go writes it as one step. Where a change does not fit, what is shown stays at the
 * last one that did.
 */
export class SpeedEdits {
  readonly #host: SpeedHost;
  #tried: TriedSpeed | undefined;
  /** What a drag asked for last, where that was not worked out yet. */
  #wanted: SpeedChange | undefined;
  /** What it asked for last at all, for when the project changes under it. */
  #asked: SpeedChange | undefined;
  #stopWaiting: (() => void) | undefined;

  constructor(host: SpeedHost) {
    this.#host = host;
  }

  get tried(): TriedSpeed | undefined {
    return this.#tried;
  }

  /** The selected clips whose speed can change, without those on locked tracks. */
  get targets(): readonly ClipBox[] {
    return this.#targetsOf(this.#host.selection);
  }

  #targetsOf(ids: Iterable<string>): readonly ClipBox[] {
    const { store, model } = this.#host;
    if (!store || !model) return [];
    const state = store.getState();
    return this.#host.changeable(ids).flatMap((id) => {
      const box = model.boxes.get(id);
      return box && hasSpeed(state, box.clip) ? [box] : [];
    });
  }

  /** Whether a change does something, as going back to the speed of the media does not always. */
  changes(change: SpeedChange): boolean {
    return this.#callsFor(change).length > 0;
  }

  #callsFor(change: SpeedChange, targets = this.targets): readonly CommandCall[] {
    const { model, ripple } = this.#host;
    if (!model) return [];
    const clips = targets.map(({ clip }) => clip);
    return speedCalls(model.id, clips, change, {
      ripple,
      rippleTracks: this.#host.rippleTracks(),
    });
  }

  /** Whether people are dragging a change that is not written yet. */
  get isDragging(): boolean {
    return this.#asked !== undefined;
  }

  /** Shows a change without writing it, for every move of a drag. */
  preview(change: SpeedChange): void {
    this.#asked = change;
    this.#wanted = change;
    if (this.#stopWaiting) return;
    const { clock } = this.#host;
    let from = 0;
    const work = () => {
      const started = clock.now();
      this.#try();
      const done = clock.now();
      // Thousands of clips take longer than a picture of the screen: as long again goes to the rest
      // of the page, so that the pointer never waits for it.
      from = done + (done - started);
      this.#stopWaiting = clock.nextFrame(next);
    };
    const next = () => {
      this.#stopWaiting = undefined;
      if (this.#wanted === undefined) return;
      if (clock.now() < from) this.#stopWaiting = clock.nextFrame(next);
      else work();
    };
    work();
  }

  #try(): void {
    const change = this.#wanted;
    this.#wanted = undefined;
    const { store, model, ripple } = this.#host;
    if (!change || !store || !model) return;
    const targets = this.targets.map(({ clip }) => clip);
    const fitted = ripple ? change : fittedChange(model, targets, change);
    const calls = this.#callsFor(fitted);
    if (calls.length === 0) {
      // Back where it started.
      this.#show(undefined);
      return;
    }
    const outcome = store.executeBatch(calls, { dryRun: true, sketch: true });
    const state = outcome.ok ? outcome.state : undefined;
    const shown = state && this.#host.modelOf(state);
    if (!outcome.ok || !state || !shown) return;
    const touched = new Set(targets.map(({ id }) => id));
    for (const { moved = [], resized = [] } of outcome.results as readonly SpeedResult[]) {
      for (const id of moved) touched.add(id);
      for (const id of resized) touched.add(id);
    }
    const clips = targets.map(({ id }) => id);
    this.#show({ change: fitted, clips, state, model: shown, touched });
  }

  #show(tried: TriedSpeed | undefined): void {
    if (tried === this.#tried) return;
    this.#tried = tried;
    this.#host.show();
  }

  /** The project changed under a drag: what it shows is worked out again, or given up. */
  refresh(): void {
    if (this.#asked === undefined) return;
    if (this.targets.length === 0) {
      this.cancel();
      return;
    }
    this.#tried = undefined;
    this.#wanted = this.#asked;
    this.#try();
  }

  #forget(): TriedSpeed | undefined {
    const tried = this.#tried;
    this.#stopWaiting?.();
    this.#stopWaiting = undefined;
    this.#wanted = undefined;
    this.#asked = undefined;
    this.#tried = undefined;
    return tried;
  }

  /** Goes back to what the project has. */
  cancel(): void {
    if (this.#forget()) this.#host.show();
  }

  /** Writes what a drag shows, which is the last of it that fits, in one step. */
  letGo(change: SpeedChange): boolean {
    this.#asked = change;
    this.#wanted = change;
    this.#try();
    const tried = this.#forget();
    const written = tried !== undefined && this.apply(tried.change);
    if (tried && !written) this.#host.show();
    return written;
  }

  /** Writes a change that people chose or typed, in one step. */
  apply(change: SpeedChange): boolean {
    return this.#write(change, this.targets);
  }

  #write(change: SpeedChange, targets: readonly ClipBox[]): boolean {
    const { model, ripple } = this.#host;
    const calls = this.#callsFor(change, targets);
    if (!model || calls.length === 0) return false;
    const going = new Set(targets.map(({ id }) => id));
    const tellLeft = this.#leftBehind(calls, going);
    const results = this.#host.run(calls, (failure) => {
      if (ripple || failure.code !== "overlap") return false;
      this.#host.tellNoRoom(failure, () => {
        if (this.#host.model?.id !== model.id) return;
        this.#host.letRipple();
        // The clips it was about, also where people selected something else since.
        this.#write(change, this.#targetsOf(going));
      });
      return true;
    });
    if (!results) return false;
    tellLeft();
    this.#tellShort(results);
    return true;
  }

  /**
   * What locked tracks have that would have gone along, worked out before it is written: says it
   * once it is. Partners of the clips are told of by themselves where they are all there is.
   */
  #leftBehind(calls: readonly CommandCall[], going: ReadonlySet<string>): () => void {
    const { store, model } = this.#host;
    const partnersOnly = () => this.#host.tellLockedLeft(going);
    if (!store || !model) return partnersOnly;
    const locked = model.rows.filter(({ track, clips }) => track.locked && clips.length > 0);
    const rippling = calls.some(({ params }) => (params as { ripple?: boolean }).ripple === true);
    if (locked.length === 0 || !rippling) return partnersOnly;
    const alongOn = (rows: readonly Row[]): readonly string[] => {
      const outcome = store.executeBatch(
        calls.map(({ type, params }) => {
          const { rippleTracks = [] } = params as { rippleTracks?: readonly string[] };
          const all = [...rippleTracks, ...rows.map(({ id }) => id)];
          return { type, params: { ...(params as object), rippleTracks: all } };
        }),
        { dryRun: true, sketch: true },
      );
      if (outcome.ok) {
        return (outcome.results as readonly SpeedResult[]).flatMap(
          ({ moved = [], resized = [] }) => [...moved, ...resized],
        );
      }
      if (rows.length > 1) return rows.flatMap((row) => alongOn([row]));
      // Some would have got too short, which is no going along either.
      const { clips = [] } = outcome.error.params as { clips?: readonly { readonly id: string }[] };
      return clips.map(({ id }) => id);
    };
    const along = new Set(alongOn(locked));
    const links = new Set([...going].map((id) => model.boxes.get(id)?.clip.link));
    links.delete(undefined);
    const isPartner = ({ clip }: ClipBox) => links.has(clip.link);
    const left = locked.filter(({ clips }) =>
      clips.some((box) => along.has(box.id) || isPartner(box)),
    );
    const others = left.some(({ clips }) =>
      clips.some((box) => along.has(box.id) && !isPartner(box)),
    );
    return others ? () => this.#host.tellLockedTracks(left) : partnersOnly;
  }

  #tellShort(results: readonly unknown[]): void {
    const short = (results as readonly (SpeedResult | undefined)[]).flatMap(
      (result) => result?.short ?? [],
    );
    if (short.length > 0) this.#host.tellShort(short);
  }

  /** The speed that all of the selected clips have, or none where they differ. */
  get shared(): number | undefined {
    const speeds = new Set(this.targets.map(({ clip }) => speedOf(clip)));
    return speeds.size === 1 ? [...speeds][0] : undefined;
  }

  /** Whether all of the selected clips go backwards. */
  get reversed(): boolean {
    const { targets } = this;
    return targets.length > 0 && targets.every(({ clip }) => isReversed(clip));
  }

  turnAround(): boolean {
    return this.apply({ reverse: !this.reversed });
  }

  /* A speed of their own: the box in the properties, which menus and a key go to. */

  readonly #asks = new Emitter();
  #isAsking = false;
  /** Hears when people want to type a speed. */
  subscribeAsks = this.#asks.subscribe;
  /** Whether they do, and no box has the keyboard for it yet. */
  isAsking = (): boolean => this.#isAsking;

  ask(): void {
    if (this.targets.length === 0) return;
    this.#isAsking = true;
    this.#asks.emit();
  }

  answered(): void {
    this.#isAsking = false;
  }

  /* Starting over. */

  /** The selected clips that can start over when their media ends, or do already. */
  get #loopable(): readonly ClipState[] {
    const { store, model, selection } = this.#host;
    if (!store || !model) return [];
    const state = store.getState();
    return this.#host.changeable(selection).flatMap((id) => {
      const clip = model.boxes.get(id)?.clip;
      return clip && canLoop(state, clip) ? [clip] : [];
    });
  }

  /** Whether the selected clips start over, or nothing where none can. */
  get looping(): boolean | undefined {
    const clips = this.#loopable;
    return clips.length === 0 ? undefined : clips.every(({ loop }) => loop === true);
  }

  toggleLoop(): boolean {
    const { model } = this.#host;
    const clips = this.#loopable;
    if (!model || clips.length === 0) return false;
    const change = this.looping
      ? { changes: {}, clear: ["loop"] }
      : { changes: { loop: true as const } };
    const calls = clips.map(({ id }) => ({
      type: "clip.update",
      params: { timeline: model.id, clip: id, ...change },
    }));
    return this.#host.run(calls) !== undefined;
  }

  /* Standing still. */

  /**
   * The clip whose picture can stand still at a frame: of those selected, or with nothing selected,
   * the one on top.
   */
  #freezableAt(frame: number): ClipBox | undefined {
    const { store, model, selection } = this.#host;
    if (!store || !model) return undefined;
    const state = store.getState();
    const at = frameTime(frame, model.rate);
    const ids = new Set(this.#host.changeable(selection.size > 0 ? selection : model.boxes.keys()));
    for (const row of model.rows) {
      if (row.track.kind !== "video") continue;
      const box = row.clips.find(
        ({ id, clip }) => ids.has(id) && isInsideClip(clip, at) && canFreeze(state, clip),
      );
      if (box) return box;
    }
    return undefined;
  }

  /** At the playhead, or at a frame people pointed at. */
  canFreezeAt(frame = this.#host.frame): boolean {
    return this.#freezableAt(frame) !== undefined;
  }

  /**
   * Freezes the picture at the playhead, or at a frame people pointed at: a still goes in there and what follows moves on, or with
   * `rest` the clip stands still from there to its end. Linked sound comes apart at the same place.
   */
  freeze(mode: "insert" | "rest", frame = this.#host.frame): boolean {
    const { model } = this.#host;
    const box = this.#freezableAt(frame);
    if (!model || !box) return false;
    const at = frameTime(frame, model.rate);
    const { link } = box.clip;
    const linked = link === undefined ? [] : (model.links.get(link) ?? []);
    const together = this.#host.changeable(linked).filter((id) => {
      const clip = model.boxes.get(id)?.clip;
      return id !== box.id && clip !== undefined && isInsideClip(clip, at);
    });
    const calls = [
      {
        type: "clip.freeze",
        params: {
          timeline: model.id,
          clip: box.id,
          at: formatTime(at),
          mode,
          ...(together.length > 0 && { together }),
          ...(mode === "insert" && {
            duration: String(FREEZE_SECONDS),
            ripple: true,
            rippleTracks: this.#host.rippleTracks(),
          }),
        },
      },
    ];
    const tellLeft = this.#leftBehind(calls, new Set([box.id, ...together]));
    const results = this.#host.run(calls);
    if (!results) return false;
    tellLeft();
    this.#tellShort(results);
    const { id } = (results[0] ?? {}) as { readonly id?: string };
    if (id !== undefined) this.#host.select(id);
    return true;
  }
}
