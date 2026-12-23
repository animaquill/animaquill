import {
  captionWithoutSpan,
  captionWithRoom,
  clipEnd,
  clipFileOf,
  clipOffset,
  clipStart,
  isCaption,
  longestJoin,
  takenAt,
  timelineLength,
  type ClipState,
  type CommandCall,
  type HeldClip,
  type WarpedCaption,
  type WholeJoin,
  type ProjectState,
  type ClockRange,
} from "@animaquill/core";
import {
  EVEN_SPEED,
  ZERO,
  add,
  compare,
  formatTime,
  newId,
  parseTime,
  rational,
  subtract,
  toSeconds,
  type Clip,
  type Rational,
  type Transition,
} from "@animaquill/schema";
import { frameAt, frameSeconds, frameTime, framesIn, lastFrameBefore } from "./frames.ts";
import {
  clipAt,
  edgesOf,
  forEachBetween,
  isInsideClip,
  type ClipBox,
  type Edge,
  type JoinBox,
  type Row,
  type TimelineModel,
} from "./model.ts";
import {
  besideBefore,
  hasOtherAt,
  hasOtherBetween,
  isInRow,
  sideOf,
  type Side,
  type TrackKind,
} from "./new-track.ts";
import { snapPointsOf, type SnapPoint, type SnapPoints } from "./snap.ts";

/** Where the pointer is, in pixels from the top left of the timeline area. */
export interface Pointer {
  readonly x: number;
  readonly y: number;
  readonly shift: boolean;
  readonly alt: boolean;
  readonly mod: boolean;
}

/** A clip somewhere else than it is. */
export interface PreviewClip {
  readonly row: Row;
  readonly start: number;
  readonly end: number;
  /** On the new track next to `row` with this key, see `Preview.besides`. */
  readonly beside?: string;
}

/** A track that a drag would make next to a row, see `Preview.besides`. */
export interface BesideTrack {
  /** Which new track, for what lands on it. */
  readonly key: string;
  /** The row it comes next to. */
  readonly row: string;
  readonly side: Side;
  readonly kind: TrackKind;
}

/** A stretch of a track that is about to be overwritten. */
export interface CoveredSpan {
  readonly row: Row;
  readonly from: number;
  readonly to: number;
}

/** Where an edit that is dragged would take a caption, in seconds and exactly. */
export interface ShiftedCaption {
  readonly start: number;
  readonly end: number;
  readonly warped: WarpedCaption;
}

/**
 * Time that an edit puts in or takes out while it is dragged: on the rows that take part, clips from
 * `at` on show `by` seconds later (earlier for less than zero), apart from those `aside`, which the
 * edit puts somewhere itself. Putting time in cuts what is across `at`, which shows as two parts,
 * with a line at `at` across the rows. Captions are never cut: those the edit reaches into are in
 * `captions`, with where they go, or undefined for one that goes away.
 */
export interface PreviewShift {
  readonly at: number;
  readonly by: number;
  readonly rows: ReadonlySet<string>;
  readonly aside: ReadonlySet<string>;
  readonly captions: ReadonlyMap<string, ShiftedCaption | undefined>;
}

/** An area of the timeline: seconds across, pixels from the top of the first row down. */
export interface Marquee {
  readonly from: number;
  readonly to: number;
  readonly top: number;
  readonly bottom: number;
}

/** What a drag would do. Nothing of it is in the project until the drag ends. */
export interface Preview {
  readonly clips?: ReadonlyMap<string, PreviewClip>;
  readonly covered?: readonly CoveredSpan[];
  /** Where something snapped, for the line that shows it. */
  readonly snap?: number;
  readonly marquee?: Marquee;
  /** The end of the timeline while it is being dragged. */
  readonly end?: number;
  /** Clips stay where they are, and what `clips` shows are copies. */
  readonly copying?: boolean;
  /** How long a transition at an edge of a clip is while its handle is dragged, in seconds. */
  readonly transition?: { readonly clip: string; readonly edge: Edge; readonly seconds: number };
  /** Where a join is while an edge of it is dragged, in seconds. */
  readonly join?: { readonly id: string; readonly start: number; readonly end: number };
  /**
   * The clips that something dragged here from elsewhere would make, where they would land: on a
   * track by its id, or on a new track of their kind without one.
   */
  readonly adding?: readonly {
    readonly kind: "video" | "audio";
    readonly row: string | undefined;
    readonly start: number;
    readonly end: number;
    readonly label: string;
    /** On the new track with this key, see `besides`. */
    readonly beside?: string;
  }[];
  /**
   * New tracks that what is dropped on other clips would make, next to the row it was dropped on,
   * as long as neither overwriting nor inserting is on.
   */
  readonly besides?: readonly BesideTrack[];
  /** Where a transition dragged from the transitions tab would go, in seconds on a track. */
  readonly transitionDrop?: { readonly row: string; readonly start: number; readonly end: number };
  /** What the picture shows with it there, see `TriedDrop`. */
  readonly tried?: TriedDrop;
  /** What follows moves on or back, as inserting and ripple trims make it. */
  readonly shift?: PreviewShift;
  /** Where a marker is while it is dragged, in seconds; `end` for one with a duration. */
  readonly marker?: {
    readonly id: string;
    readonly time: number;
    readonly end?: number | undefined;
  };
  /** Where the boundary after a section is while it is dragged, in seconds. */
  readonly boundary?: { readonly section: string; readonly seconds: number };
  /** What the picture shows while the drag goes on, see `HeldPreview`. */
  readonly held?: HeldPreview;
  /** How far the drag went and what that makes, see `PreviewDelta`. */
  readonly delta?: PreviewDelta;
}

/**
 * Clips as a drag holds them, for the preview to show before anything is written (slip, slide,
 * roll, ripple trim), and the moment it shows meanwhile: the edit point, not the playhead.
 */
export interface HeldPreview {
  readonly clips: ReadonlyMap<string, HeldClip>;
  /** In seconds of the timeline. */
  readonly seconds: number;
}

/**
 * The project as a drop would leave it, for the picture to show while a transition or an effect is
 * held over the clip or the cut it would go on. Nothing of it is written.
 */
export interface TriedDrop {
  /** What the project was when it was worked out: it no longer counts once that changes. */
  readonly on: ProjectState;
  readonly state: ProjectState;
  /** A moment that shows what it does, in seconds of the timeline. */
  readonly seconds: number;
}

/**
 * How far a drag went and what that makes, shown next to the pointer while it goes on: numbers of
 * frames, which the timeline writes as it writes times.
 */
export interface PreviewDelta {
  readonly frames: number;
  /**
   * What `now` is: when the clip starts, how long it is, where the cut is, or where in its content
   * the clip begins.
   */
  readonly of: "start" | "length" | "cut" | "content";
  readonly now: number;
  /** The pointer, in pixels from the top left of the timeline area. */
  readonly x: number;
  readonly y: number;
}

/** Something people do with the mouse, from pressing the button to letting go. */
export interface Gesture {
  move(pointer: Pointer): void;
  end(pointer: Pointer): void;
  /** Goes away without leaving a trace. */
  cancel(): void;
  /** Whether a change in the project pulled the ground from under this drag. */
  isStale?(model: TimelineModel): boolean;
  /** Whether it is about rows, so that the view should scroll through them along the way. */
  readonly reachesRows?: boolean;
}

/** What gestures need from the timeline. */
export interface GestureHost {
  readonly model: TimelineModel;
  readonly frame: number;
  readonly selection: ReadonlySet<string>;
  /** Whether a drop covers what is in the way. Otherwise it goes to the nearest free place. */
  readonly overwriting: boolean;
  /** Whether a drop makes room by moving what follows on, as `overlap: "insert"` does. */
  readonly inserting: boolean;
  /** Whether clicks add to the selection. */
  readonly multiSelecting: boolean;
  timeAt(x: number): number;
  /** The distance from the top of the first row. */
  laneAt(y: number): number;
  /** How close in seconds something has to be to snap. Zero when it should not. */
  snapDistance(pointer: Pointer): number;
  /** Between which readings of its clock a clip has something to show. */
  clockRange(clip: ClipState): ClockRange;
  setPreview(preview: Preview | undefined): void;
  select(clips: ReadonlySet<string>): void;
  /** Selects the transition at an edge of a clip, instead of clips. */
  selectTransition(clip: string, edge: Edge): void;
  /** Selects a join, instead of clips. */
  selectJoin(join: string): void;
  seek(frame: number): void;
  run(calls: readonly CommandCall[]): boolean;
  /** The tracks that ripple and insert move: those not locked, see `TimelineEditor`. */
  rippleTracks(): readonly string[];
  /**
   * Runs a ripple edit, which tells about what is in the way when it is blocked and offers to do it
   * again on only these tracks.
   */
  runRipple(
    call: { readonly type: string; readonly params: Readonly<Record<string, unknown>> },
    onlyThese: readonly string[],
  ): boolean;
}

/** The rows that ripple edits move, by id, as `GestureHost.rippleTracks` has them. */
export function rippleRows(host: Pick<GestureHost, "rippleTracks">): ReadonlySet<string> {
  return new Set(host.rippleTracks());
}

/**
 * What makes room for clips that land from `from` to `to` (exact), as one stretch, before they are
 * added: nothing past the end of the timeline, where there is nothing to push.
 */
export function openGapCall(
  model: TimelineModel,
  from: Rational,
  to: Rational,
  rippleTracks: readonly string[],
): CommandCall[] {
  const length = subtract(to, from);
  if (compare(from, timelineLength(model.state)) > 0 || compare(length, ZERO) <= 0) return [];
  const params = {
    timeline: model.id,
    at: formatTime(from),
    duration: formatTime(length),
    rippleTracks,
  };
  return [{ type: "timeline.openGap", params }];
}

/**
 * Where captions go that time is put into or taken out of, for `PreviewShift`: by the same rules as
 * when it is written. Those before and after it are not in there, as they go as other clips do.
 */
export function shiftedCaptions(
  model: TimelineModel,
  { rows, aside }: Pick<PreviewShift, "rows" | "aside">,
  { from, to }: { readonly from: Rational; readonly to: Rational },
  edit: "opens" | "closes",
): PreviewShift["captions"] {
  const captions = new Map<string, ShiftedCaption | undefined>();
  const length = subtract(to, from);
  if (compare(length, ZERO) <= 0) return captions;
  const start = toSeconds(from);
  const end = edit === "opens" ? start : toSeconds(to);
  const least = frameTime(1, model.rate);
  for (const row of model.rows) {
    if (row.track.kind !== "caption" || !rows.has(row.id)) continue;
    forEachBetween(row, start, end + TOUCHING, ({ id, clip }) => {
      if (aside.has(id) || !isCaption(model.state, clip)) return;
      const warped =
        edit === "opens"
          ? captionWithRoom(clip, from, length)
          : captionWithoutSpan(clip, { from, to }, least);
      const shown = warped && {
        start: toSeconds(warped.span.from),
        end: toSeconds(warped.span.to),
        warped,
      };
      captions.set(id, shown);
    });
  }
  return captions;
}

/** A press is a click until the pointer has moved this far, so that a click never moves a clip. */
const DRAG_THRESHOLD = 4;
/** Clips that touch differ by this much as floats, and that is no overlap. */
const TOUCHING = 1e-9;
/** How many clips a search for a free place jumps over before it gives up. */
const MAX_JUMPS = 500;

/** Where something ends up: on a frame, or exactly on what it snapped to. */
export interface Landing {
  readonly seconds: number;
  exact(): Rational;
  /** Where to show that it snapped. */
  readonly line?: number;
}

export function landOn(
  host: Pick<GestureHost, "model">,
  seconds: number,
  point: SnapPoint | undefined,
): Landing {
  if (point) return { seconds: point.seconds, exact: () => point.exact(), line: point.seconds };
  const { rate } = host.model;
  const frame = frameAt(seconds, rate);
  return { seconds: frameSeconds(frame, rate), exact: () => frameTime(frame, rate) };
}

const lineOf = ({ line }: Landing) => (line === undefined ? {} : { snap: line });

export const hasMoved = (press: Pointer, pointer: Pointer): boolean =>
  Math.hypot(pointer.x - press.x, pointer.y - press.y) >= DRAG_THRESHOLD;

/** A clip at a place it could go to. */
export interface Placed {
  readonly row: Row;
  readonly start: number;
  readonly end: number;
  exactStart(): Rational;
  exactEnd(): Rational;
}

/** How far clips have to go to be free of others, and where they then touch something. */
export interface FreeShift {
  readonly seconds: number;
  exact(): Rational;
  readonly contact?: number;
}

function firstClash(
  placed: readonly Placed[],
  ignored: ReadonlySet<string>,
  shift: number,
): { readonly item: Placed; readonly other: ClipBox } | undefined {
  for (const item of placed) {
    let other: ClipBox | undefined;
    const from = item.start + shift + TOUCHING;
    const to = item.end + shift - TOUCHING;
    forEachBetween(item.row, from, to, (box) => {
      if (!ignored.has(box.id)) other ??= box;
    });
    if (other) return { item, other };
  }
  return undefined;
}

/**
 * The shortest way in one direction to a place where all of these fit. Jumps from clip to clip, so
 * it only looks at what is really in the way. Undefined when it gives up.
 */
export function freeShift(
  placed: readonly Placed[],
  ignored: ReadonlySet<string>,
  direction: 1 | -1,
): FreeShift | undefined {
  let found: FreeShift = { seconds: 0, exact: () => ZERO };
  for (let jump = 0; jump < MAX_JUMPS; jump++) {
    const clash = firstClash(placed, ignored, found.seconds);
    if (!clash) return found;
    const { item, other } = clash;
    found =
      direction > 0
        ? {
            seconds: other.end - item.start,
            exact: () => subtract(clipEnd(other.clip), item.exactStart()),
            contact: other.end,
          }
        : {
            seconds: other.start - item.end,
            exact: () => subtract(clipStart(other.clip), item.exactEnd()),
            contact: other.start,
          };
  }
  return undefined;
}

const rowsOfKind = (model: TimelineModel, kind: string) =>
  model.rows.filter((row) => row.track.kind === kind);

/** The row of a kind that a height is closest to, so that dragging past the edge still works. */
function nearestRow(rows: readonly Row[], lane: number): Row | undefined {
  let best: Row | undefined;
  let distance = Number.POSITIVE_INFINITY;
  for (const row of rows) {
    const away = Math.abs(lane - (row.top + row.height / 2));
    if (away < distance) [best, distance] = [row, away];
  }
  return best;
}

/**
 * Where clips of a drag go when they land on others with neither overwriting nor inserting: on a
 * new track next to the row they land on, on one side for all of them. By the clips that do.
 */
interface Beside {
  readonly side: Side;
  readonly rows: ReadonlyMap<string, Row>;
}

/**
 * Moves the selected clips together, or copies them with Ctrl held. What is in the way stays: they
 * go to the nearest free place, unless people turned on overwriting, or insert: with the switch, or
 * for as long as Shift is held, what follows where they land moves on to make room. Dropped right
 * on another clip, they go on a new track above or below it instead, by the half of the row the
 * pointer is in.
 */
export class MoveGesture implements Gesture {
  readonly reachesRows = true;
  readonly #host: GestureHost;
  readonly #grabbed: ClipBox;
  readonly #row: Row;
  readonly #press: Pointer;
  readonly #grabTime: number;
  readonly #moving: readonly { readonly box: ClipBox; readonly row: Row }[];
  readonly #ids: ReadonlySet<string>;
  readonly #points: SnapPoints;
  readonly #sameKind: readonly Row[];
  /** Moving the first clip to the start of the timeline stops all of them. */
  readonly #earliest: number;
  readonly #onClick: () => void;
  #dragging = false;
  #copying = false;
  #inserting = false;
  #shift = 0;
  #landing: Landing | undefined;
  #beside: Beside | undefined;

  constructor(host: GestureHost, grabbed: ClipBox, row: Row, press: Pointer, onClick: () => void) {
    this.#host = host;
    this.#grabbed = grabbed;
    this.#row = row;
    this.#press = press;
    this.#grabTime = host.timeAt(press.x);
    this.#onClick = onClick;
    const { model, selection } = host;
    this.#moving = [...selection].flatMap((id) => {
      const box = model.boxes.get(id);
      const home = model.rowOfClip.get(id);
      return box && home && !home.track.locked ? [{ box, row: home }] : [];
    });
    this.#ids = new Set(this.#moving.map(({ box }) => box.id));
    this.#points = snapPointsOf(model, host.frame, this.#ids);
    this.#sameKind = rowsOfKind(model, row.track.kind);
    this.#earliest = Math.min(...this.#moving.map(({ box }) => box.start));
  }

  move(pointer: Pointer): void {
    if (!this.#dragging && !hasMoved(this.#press, pointer)) return;
    this.#dragging = true;
    this.#copying = pointer.mod;
    this.#inserting = pointer.shift || this.#host.inserting;
    this.#shift = this.#allowedShift(pointer);
    const landing = this.#land(pointer);
    this.#beside = this.#besideAt(pointer, landing);
    this.#landing = this.#beside ? landing : (this.#avoidOthers(landing) ?? this.#landing);
    this.#showPreview(pointer);
  }

  /**
   * Whether the clips go on new tracks: only right on another clip, where the pointer is, not
   * where they just touch one at their ends. Then every clip that would cover something does.
   */
  #besideAt(pointer: Pointer, landing: Landing): Beside | undefined {
    if (this.#host.overwriting || this.#inserting) return undefined;
    const target = this.#targetRow(this.#row);
    const lane = this.#host.laneAt(pointer.y);
    if (target.track.locked || !isInRow(target, lane)) return undefined;
    // Copies leave the clips they are made of where they are, in the way.
    const ignored = this.#copying ? new Set<string>() : this.#ids;
    if (!hasOtherAt(target, this.#host.timeAt(pointer.x), ignored)) return undefined;
    const delta = landing.seconds - this.#grabbed.start;
    const rows = new Map<string, Row>();
    for (const { box, row } of this.#moving) {
      const to = this.#targetRow(row);
      if (hasOtherBetween(to, box.start + delta, box.end + delta, ignored)) rows.set(box.id, to);
    }
    return rows.size > 0 ? { side: sideOf(target, lane), rows } : undefined;
  }

  /** The new tracks the clips go on, by the row each comes next to, and the commands for them. */
  #newTracks(): { readonly ids: ReadonlyMap<string, string>; readonly calls: CommandCall[] } {
    const beside = this.#beside;
    const ids = new Map<string, string>();
    const calls: CommandCall[] = [];
    if (!beside) return { ids, calls };
    const { model } = this.#host;
    for (const row of new Set(beside.rows.values())) {
      const id = newId("track");
      ids.set(row.id, id);
      const before = besideBefore(model, row, beside.side);
      const params = { timeline: model.id, id, kind: row.track.kind, ...(before && { before }) };
      calls.push({ type: "track.add", params });
    }
    return { ids, calls };
  }

  end(pointer: Pointer): void {
    if (!this.#dragging) {
      this.#onClick();
      return;
    }
    this.move(pointer);
    this.#commit();
    this.#host.setPreview(undefined);
  }

  /** Before the preview goes: the view may have scrolled to a place only the preview reaches. */
  #commit(): void {
    const landing = this.#landing;
    if (!landing) return;
    const delta = subtract(landing.exact(), clipStart(this.#grabbed.clip));
    const unchanged = compare(delta, ZERO) === 0 && this.#shift === 0 && !this.#beside;
    if (unchanged) return;
    if (this.#copying) this.#commitCopies(delta);
    else this.#commitMove(delta);
  }

  #overlap() {
    if (this.#inserting) return { overlap: "insert", rippleTracks: this.#host.rippleTracks() };
    return this.#host.overwriting ? { overlap: "overwrite" } : {};
  }

  /** The track a clip goes on: next to its row, on a new one, or the row it lands on. */
  #trackOf(box: ClipBox, row: Row, made: ReadonlyMap<string, string>): string {
    const target = this.#targetRow(row);
    const next = this.#beside?.rows.get(box.id);
    return (next && made.get(next.id)) ?? target.id;
  }

  #commitMove(delta: Rational): void {
    const made = this.#newTracks();
    const clips = this.#moving.map(({ box, row }) => {
      const track = this.#trackOf(box, row, made.ids);
      return {
        clip: box.id,
        start: formatTime(add(clipStart(box.clip), delta)),
        ...(track === row.id ? {} : { track }),
      };
    });
    const { id: timeline } = this.#host.model;
    const move = { type: "clip.move", params: { timeline, clips, ...this.#overlap() } };
    this.#host.run([...made.calls, move]);
  }

  #commitCopies(delta: Rational): void {
    const copies = copiesOf(this.#moving.map(({ box }) => box.clip));
    // Copies that go in make room once, for all of them, and then land where it is free.
    const overlap = this.#inserting ? {} : this.#overlap();
    const made = this.#newTracks();
    const calls = this.#moving.map(({ box, row }, index) => {
      const copy = copies[index] as ClipCopy;
      const clip = { ...copy, start: formatTime(add(clipStart(box.clip), delta)) };
      const { id: timeline } = this.#host.model;
      const track = this.#trackOf(box, row, made.ids);
      return { type: "clip.add", params: { timeline, track, ...clip, ...overlap } };
    });
    const originals = this.#moving.map(({ box }) => box.id);
    const { model } = this.#host;
    const joins = copiedJoins(model.id, joinsAmong(model, originals), originals, copies);
    const room = this.#inserting ? this.#roomFor(delta) : [];
    if (this.#host.run([...made.calls, ...room, ...calls, ...joins])) {
      this.#host.select(new Set(copies.map(({ id }) => id)));
    }
  }

  /** From where the first of the clips lands to where the last ends, exactly. */
  #landed(delta: Rational): { readonly from: Rational; readonly to: Rational } {
    const starts = this.#moving.map(({ box }) => add(clipStart(box.clip), delta));
    const ends = this.#moving.map(({ box }) => add(clipEnd(box.clip), delta));
    const from = starts.reduce((a, b) => (compare(a, b) <= 0 ? a : b));
    const to = ends.reduce((a, b) => (compare(a, b) >= 0 ? a : b));
    return { from, to };
  }

  /** Room for copies that go in, from the first of them to the end of the last. */
  #roomFor(delta: Rational): CommandCall[] {
    const { from, to } = this.#landed(delta);
    return openGapCall(this.#host.model, from, to, this.#host.rippleTracks());
  }

  #shiftFrom(landing: Landing, shift: Omit<PreviewShift, "captions">): PreviewShift {
    const span = this.#landed(subtract(landing.exact(), clipStart(this.#grabbed.clip)));
    return { ...shift, captions: shiftedCaptions(this.#host.model, shift, span, "opens") };
  }

  cancel(): void {
    this.#host.setPreview(undefined);
  }

  /** Also where a track it can go to went away, as somebody else or AI removed it. */
  isStale(model: TimelineModel): boolean {
    const gone = (row: Row) => !row.gone && model.state.tracks[row.id] === undefined;
    return [...this.#ids].some((id) => !model.boxes.has(id)) || this.#sameKind.some(gone);
  }

  /** Rows of other kinds stay: a picture cannot land on a sound track. */
  #targetRow(row: Row): Row {
    if (row.track.kind !== this.#row.track.kind) return row;
    return this.#sameKind[this.#sameKind.indexOf(row) + this.#shift] ?? row;
  }

  /** How many rows to move. A place some clip cannot go is not taken, and the last one stays. */
  #allowedShift(pointer: Pointer): number {
    const wanted = nearestRow(this.#sameKind, this.#host.laneAt(pointer.y));
    if (!wanted) return this.#shift;
    const shift = this.#sameKind.indexOf(wanted) - this.#sameKind.indexOf(this.#row);
    const fits = this.#moving.every(({ row }) => {
      if (row.track.kind !== this.#row.track.kind) return true;
      const target = this.#sameKind[this.#sameKind.indexOf(row) + shift];
      return target !== undefined && !target.track.locked && (target === row || !target.gone);
    });
    return fits ? shift : this.#shift;
  }

  #land(pointer: Pointer): Landing {
    const { start, end } = this.#grabbed;
    const lowest = start - this.#earliest;
    const wanted = start + this.#host.timeAt(pointer.x) - this.#grabTime;
    const within = this.#host.snapDistance(pointer);
    // Back where it came from is the easiest way to change one's mind.
    if (!this.#copying && Math.abs(wanted - start) < within) {
      return { seconds: start, exact: () => clipStart(this.#grabbed.clip), line: start };
    }
    const byStart = this.#points.nearest(wanted, within);
    const byEnd = this.#points.nearest(wanted + end - start, within);
    const startGap = byStart ? Math.abs(byStart.seconds - wanted) : Number.POSITIVE_INFINITY;
    const endGap = byEnd
      ? Math.abs(byEnd.seconds - (wanted + end - start))
      : Number.POSITIVE_INFINITY;
    if (byEnd && endGap < startGap && byEnd.seconds - (end - start) >= lowest) {
      const seconds = byEnd.seconds - (end - start);
      const exact = () => subtract(byEnd.exact(), parseTime(this.#grabbed.clip.duration));
      return { seconds, exact, line: byEnd.seconds };
    }
    const landing = landOn(this.#host, wanted, byStart);
    // Off the frame grid is fine for a clip, but not in front of the start.
    return landing.seconds < lowest
      ? { seconds: lowest, exact: () => this.#earliestLanding() }
      : landing;
  }

  /** The nearest place from a landing where nothing gets covered. */
  #avoidOthers(landing: Landing): Landing | undefined {
    if (this.#host.overwriting || this.#inserting) return landing;
    const delta = landing.seconds - this.#grabbed.start;
    const exactDelta = () => subtract(landing.exact(), clipStart(this.#grabbed.clip));
    const placed = this.#moving.map(({ box, row }): Placed => ({
      row: this.#targetRow(row),
      start: box.start + delta,
      end: box.end + delta,
      exactStart: () => add(clipStart(box.clip), exactDelta()),
      exactEnd: () => add(clipEnd(box.clip), exactDelta()),
    }));
    const ignored = this.#copying ? new Set<string>() : this.#ids;
    const later = freeShift(placed, ignored, 1);
    if (later?.seconds === 0) return landing;
    const earlier = freeShift(placed, ignored, -1);
    const lowest = this.#grabbed.start - this.#earliest;
    const canGoBack = earlier && landing.seconds + earlier.seconds >= lowest - TOUCHING;
    const shift = canGoBack && (!later || -earlier.seconds < later.seconds) ? earlier : later;
    if (!shift) return undefined;
    return {
      seconds: landing.seconds + shift.seconds,
      exact: () => add(landing.exact(), shift.exact()),
      ...(shift.contact === undefined ? {} : { line: shift.contact }),
    };
  }

  /** The start of the grabbed clip when the earliest clip of the selection is at zero. */
  #earliestLanding(): Rational {
    const first = this.#moving.reduce((a, b) => (a.box.start <= b.box.start ? a : b));
    return subtract(clipStart(this.#grabbed.clip), clipStart(first.box.clip));
  }

  #showPreview(pointer: Pointer): void {
    const landing = this.#landing;
    if (!landing) return;
    const delta = landing.seconds - this.#grabbed.start;
    const clips = new Map<string, PreviewClip>();
    const covered: CoveredSpan[] = [];
    let first = Number.POSITIVE_INFINITY;
    let last = Number.NEGATIVE_INFINITY;
    const rows = new Set(rippleRows(this.#host));
    const besides = new Map<string, BesideTrack>();
    for (const { box, row } of this.#moving) {
      const target = this.#targetRow(row);
      const start = box.start + delta;
      const end = box.end + delta;
      const next = this.#beside?.rows.get(box.id);
      if (next && this.#beside) {
        const { side } = this.#beside;
        besides.set(next.id, { key: next.id, row: next.id, side, kind: next.track.kind });
        clips.set(box.id, { row: target, start, end, beside: next.id });
      } else {
        clips.set(box.id, { row: target, start, end });
      }
      first = Math.min(first, start);
      last = Math.max(last, end);
      rows.add(target.id);
      if (this.#inserting || !this.#host.overwriting) continue;
      forEachBetween(target, start, end, (other) => {
        if (!this.#copying && this.#ids.has(other.id)) return;
        const from = Math.max(start, other.start);
        const to = Math.min(end, other.end);
        covered.push({ row: target, from, to });
      });
    }
    const copying = this.#copying ? { copying: true } : {};
    const aside = this.#copying ? new Set<string>() : this.#ids;
    const shift = this.#inserting
      ? { shift: this.#shiftFrom(landing, { at: first, by: last - first, rows, aside }) }
      : {};
    const beside = besides.size > 0 ? { besides: [...besides.values()] } : {};
    const { rate } = this.#host.model;
    const start = framesIn(clipStart(this.#grabbed.clip), rate);
    const now = framesIn(landing.exact(), rate);
    this.#host.setPreview({
      clips,
      covered,
      ...copying,
      ...shift,
      ...beside,
      ...lineOf(landing),
      delta: { frames: now - start, of: "start", now, x: pointer.x, y: pointer.y },
    });
  }
}

/**
 * Moves one edge of a clip. Unlike a move, it stops at its neighbours. As a ripple trim, what follows
 * the edge moves along instead, so that nothing stops it but what the clip can show; at the start,
 * the clip stays where it starts and what it shows moves, as in Premiere.
 */
export class TrimGesture implements Gesture {
  readonly #host: GestureHost;
  readonly #box: ClipBox;
  readonly #row: Row;
  readonly #edge: "start" | "end";
  readonly #ripple: boolean;
  readonly #press: Pointer;
  readonly #grabTime: number;
  readonly #points: SnapPoints;
  readonly #lower: SnapPoint;
  readonly #upper: SnapPoint;
  /** Linked clips that end at the same place go along, unless the press was with Alt. */
  readonly #partners: readonly { readonly box: ClipBox; readonly row: Row }[];
  #landing: Landing | undefined;

  constructor(
    host: GestureHost,
    box: ClipBox,
    row: Row,
    edge: "start" | "end",
    press: Pointer,
    ripple = false,
  ) {
    this.#host = host;
    this.#box = box;
    this.#row = row;
    this.#edge = edge;
    this.#ripple = ripple;
    this.#press = press;
    this.#grabTime = host.timeAt(press.x);
    this.#partners = this.#findPartners();
    this.#points = snapPointsOf(
      host.model,
      host.frame,
      new Set([box.id, ...this.#partners.map((partner) => partner.box.id)]),
    );
    // Each clip goes by as much as this one: its limits, as where this edge would be then.
    const here = { seconds: box[edge], exact: () => this.#exactEdge() };
    const limits = [{ box, row }, ...this.#partners].map((item) => {
      const own = item.box[edge];
      const ownExact = () => (edge === "start" ? clipStart : clipEnd)(item.box.clip);
      const moved = (limit: SnapPoint): SnapPoint => ({
        seconds: limit.seconds - own + here.seconds,
        exact: () => add(subtract(limit.exact(), ownExact()), here.exact()),
      });
      const [lower, upper] = this.#limits(item.box, item.row);
      return [moved(lower), moved(upper)] as const;
    });
    this.#lower = limits.map(([lower]) => lower).reduce((a, b) => (a.seconds >= b.seconds ? a : b));
    this.#upper = limits
      .map(([, upper]) => upper)
      .reduce((a, b) => (a.seconds <= b.seconds ? a : b));
  }

  #findPartners(): readonly { readonly box: ClipBox; readonly row: Row }[] {
    const { model } = this.#host;
    const { clip } = this.#box;
    // With Alt the edge goes alone, for the sound to start before the picture or after it.
    if (this.#press.alt) return [];
    const here = this.#exactEdge();
    const edgeOf = (other: ClipState) => (this.#edge === "start" ? clipStart : clipEnd)(other);
    const ids = clip.link === undefined ? [] : (model.links.get(clip.link) ?? []);
    return ids.flatMap((id) => {
      const box = model.boxes.get(id);
      const row = model.rowOfClip.get(id);
      const usable = box && row && id !== clip.id && !row.track.locked;
      if (!usable) return [];
      // A ripple trim takes along the partners at the same time on other tracks, wherever their
      // edges are, such as a sound longer than its picture: they stay in step.
      const along = this.#ripple
        ? box.clip.track !== clip.track &&
          compare(clipStart(box.clip), clipEnd(clip)) < 0 &&
          compare(clipStart(clip), clipEnd(box.clip)) < 0
        : compare(edgeOf(box.clip), here) === 0;
      return along ? [{ box, row }] : [];
    });
  }

  /** Where this edge can go. A kind of clip that has a beginning cannot go past it. */
  #limits(box: ClipBox, row: Row): readonly [SnapPoint, SnapPoint] {
    const { clip, start, end } = box;
    const { rate } = this.#host.model;
    const index = row.clips.indexOf(box);
    const before = row.clips[index - 1];
    const after = row.clips[index + 1];
    const frame = frameTime(1, rate);
    // What follows moves along in a ripple trim: neighbours are no limit then.
    const next = this.#ripple ? undefined : after;
    if (this.#edge === "end") {
      const lower = {
        seconds: start + 1 / rate.fps,
        exact: () => add(clipStart(clip), frame),
      };
      const neighbour = next
        ? { seconds: next.start, exact: () => clipStart(next.clip) }
        : { seconds: Number.POSITIVE_INFINITY, exact: () => ZERO };
      const { to } = this.#host.clockRange(clip);
      if (!to) return [lower, neighbour];
      const contentEnd = add(clipStart(clip), subtract(to, clipOffset(clip)));
      const seconds = toSeconds(contentEnd);
      const content = { seconds, exact: () => contentEnd };
      return [lower, seconds < neighbour.seconds ? content : neighbour];
    }
    const upper = {
      seconds: end - 1 / rate.fps,
      exact: () => subtract(clipEnd(clip), frame),
    };
    const { from } = this.#host.clockRange(clip);
    const beginning = from ? add(clipStart(clip), subtract(from, clipOffset(clip))) : ZERO;
    const floor =
      compare(beginning, ZERO) < 0
        ? { seconds: 0, exact: () => ZERO }
        : { seconds: toSeconds(beginning), exact: () => beginning };
    const neighbour = !this.#ripple && before && before.end > floor.seconds ? before : undefined;
    const lower = neighbour
      ? { seconds: neighbour.end, exact: () => clipEnd(neighbour.clip) }
      : floor;
    return [lower, upper];
  }

  move(pointer: Pointer): void {
    if (!this.#landing && !hasMoved(this.#press, pointer)) return;
    const edge = this.#box[this.#edge];
    const wanted = edge + this.#host.timeAt(pointer.x) - this.#grabTime;
    const within = this.#host.snapDistance(pointer);
    // Back where it came from is the easiest way to change one's mind.
    const point =
      Math.abs(wanted - edge) < within
        ? { seconds: edge, exact: () => this.#exactEdge() }
        : this.#points.nearest(wanted, within);
    const landing = landOn(this.#host, wanted, point);
    this.#landing = this.#clamped(landing);
    const { seconds } = this.#landing;
    const clips = new Map<string, PreviewClip>();
    const by = seconds - this.#box[this.#edge];
    for (const { box, row } of [{ box: this.#box, row: this.#row }, ...this.#partners]) {
      clips.set(box.id, { row, ...this.#trimmed(box, by) });
    }
    const exactBy = subtract(this.#landing.exact(), this.#exactEdge());
    const shift = this.#ripple ? this.#shiftAfter(seconds, exactBy) : undefined;
    const { model } = this.#host;
    const before = subtract(clipEnd(this.#box.clip), clipStart(this.#box.clip));
    const length = this.#edge === "end" ? add(before, exactBy) : subtract(before, exactBy);
    this.#host.setPreview({
      clips,
      ...(shift && { shift }),
      ...lineOf(this.#landing),
      ...(shift && { held: this.#held(exactBy, shift) }),
      delta: {
        // How much longer it gets, at either edge.
        frames: framesIn(subtract(length, before), model.rate),
        of: "length",
        now: framesIn(length, model.rate),
        x: pointer.x,
        y: pointer.y,
      },
    });
  }

  /**
   * What the picture shows during a ripple trim: the trimmed clips as they would be, and what moves
   * along with them where it shows at the edit or did, at the last frame of a clip whose end is
   * trimmed, or the first of one whose start is.
   */
  #held(by: Rational, { captions }: PreviewShift): HeldPreview {
    const { model } = this.#host;
    const trimmed = [{ box: this.#box, row: this.#row }, ...this.#partners];
    const clips = new Map<string, HeldClip>();
    const timing = (start: Rational, end: Rational, offset: Rational): HeldClip => ({
      start: formatTime(start),
      duration: formatTime(subtract(end, start)),
      ...(compare(offset, ZERO) === 0 ? {} : { offset: formatTime(offset) }),
    });
    for (const { box } of trimmed) {
      const { clip } = box;
      const [start, end, offset] =
        this.#edge === "end"
          ? [clipStart(clip), add(clipEnd(clip), by), clipOffset(clip)]
          : [clipStart(clip), subtract(clipEnd(clip), by), add(clipOffset(clip), by)];
      clips.set(box.id, timing(start, end, offset));
    }
    const main = clips.get(this.#box.id) as HeldClip;
    const seconds =
      this.#edge === "end"
        ? lastFrameBefore(add(parseTime(main.start), parseTime(main.duration)), model.rate)
        : this.#box.start;
    // What follows goes along by as much as the clips get longer, and at the start that is less
    // for more.
    const along = this.#edge === "end" ? by : subtract(ZERO, by);
    for (const [id, caption] of captions) {
      const { clip } = model.boxes.get(id) as ClipBox;
      const { from, to } = caption?.warped.span ?? { from: clipStart(clip), to: clipEnd(clip) };
      clips.set(id, {
        ...timing(from, to, clipOffset(clip)),
        ...(caption ? { source: caption.warped.source(clip.source) } : { gone: true }),
      });
    }
    const rows = new Set([...rippleRows(this.#host), ...trimmed.map(({ row }) => row.id)]);
    const at = this.#exactEdge();
    const shift = toSeconds(along);
    for (const row of model.rows) {
      if (!rows.has(row.id)) continue;
      for (const box of row.clips) {
        if (clips.has(box.id) || compare(clipStart(box.clip), at) < 0) continue;
        const shows = (from: number, to: number) => from <= seconds && seconds < to;
        if (!shows(box.start, box.end) && !shows(box.start + shift, box.end + shift)) continue;
        const { clip } = box;
        clips.set(
          box.id,
          timing(add(clipStart(clip), along), add(clipEnd(clip), along), clipOffset(clip)),
        );
      }
    }
    return { clips, seconds };
  }

  /** Where a clip of the trim would be with its edge `by` seconds on. */
  #trimmed(box: ClipBox, by: number): { readonly start: number; readonly end: number } {
    if (this.#edge === "end") return { start: box.start, end: box.end + by };
    // A ripple trim at the start keeps the clip where it starts, and what follows moves instead.
    if (this.#ripple) return { start: box.start, end: box.end - by };
    return { start: box.start + by, end: box.end };
  }

  /** What follows the edge in a ripple trim, moving along with it: `exactly` as far as the edge. */
  #shiftAfter(seconds: number, exactly: Rational): PreviewShift {
    const edge = this.#box[this.#edge];
    const by = this.#edge === "end" ? seconds - edge : edge - seconds;
    const trimmed = [{ box: this.#box, row: this.#row }, ...this.#partners];
    const rows = new Set([...rippleRows(this.#host), ...trimmed.map(({ row }) => row.id)]);
    const aside = new Set(trimmed.map(({ box }) => box.id));
    const shift = { at: edge, by, rows, aside };
    // Longer puts time in at the edge. Shorter takes it out: before the end, or after the start.
    const at = this.#exactEdge();
    const longer = this.#edge === "end" ? exactly : subtract(ZERO, exactly);
    const opens = compare(longer, ZERO) >= 0;
    const span =
      this.#edge === "end" && !opens
        ? { from: add(at, longer), to: at }
        : { from: at, to: opens ? add(at, longer) : subtract(at, longer) };
    const { model } = this.#host;
    return { ...shift, captions: shiftedCaptions(model, shift, span, opens ? "opens" : "closes") };
  }

  end(pointer: Pointer): void {
    this.move(pointer);
    this.#commit();
    this.#host.setPreview(undefined);
  }

  #commit(): void {
    const landing = this.#landing;
    if (!landing) return;
    const { clip } = this.#box;
    const exact = landing.exact();
    if (compare(exact, this.#exactEdge()) === 0) return;
    const ids = [clip.id, ...this.#partners.map(({ box }) => box.id)];
    const timeline = this.#host.model.id;
    if (this.#ripple) {
      const together = ids.slice(1);
      const params = {
        timeline,
        clip: clip.id,
        [this.#edge]: formatTime(exact),
        ...(together.length > 0 && { together }),
        ripple: true,
        rippleTracks: this.#host.rippleTracks(),
      };
      const own = [this.#box, ...this.#partners.map(({ box }) => box)].map((box) => box.clip.track);
      this.#host.runRipple({ type: "clip.trim", params }, [...new Set(own)]);
      return;
    }
    this.#host.run(
      ids.map((id) => ({
        type: "clip.trim",
        params: { timeline, clip: id, [this.#edge]: formatTime(exact) },
      })),
    );
  }

  cancel(): void {
    this.#host.setPreview(undefined);
  }

  isStale(model: TimelineModel): boolean {
    return !model.boxes.has(this.#box.id);
  }

  #exactEdge(): Rational {
    const { clip } = this.#box;
    return this.#edge === "start" ? clipStart(clip) : clipEnd(clip);
  }

  #clamped(landing: Landing): Landing {
    const limit = ({ seconds, exact }: SnapPoint) => ({ seconds, exact });
    if (landing.seconds <= this.#lower.seconds) return limit(this.#lower);
    if (landing.seconds >= this.#upper.seconds) return limit(this.#upper);
    return landing;
  }
}

const OTHER_EDGE: Readonly<Record<Edge, Edge>> = { enter: "exit", exit: "enter" };

/** How long a transition is, exactly. What cannot be read counts as none, as it does in the picture. */
function exactLength(clip: ClipState, edge: Edge): Rational {
  const transition = clip[edge];
  if (transition === undefined) return ZERO;
  try {
    const length = parseTime(transition.duration);
    return compare(length, ZERO) > 0 ? length : ZERO;
  } catch {
    return ZERO;
  }
}

/**
 * How long the transition at an edge of a clip can be: all of it, apart from the other edge, which
 * a join takes instead of the transition there where one is.
 */
export function longestTransition(
  clip: ClipState,
  edge: Edge,
  model?: Pick<TimelineModel, "ends">,
): Rational {
  const otherEdge = OTHER_EDGE[edge];
  const other = model
    ? takenAt(model.ends, clip, otherEdge === "enter" ? "start" : "end")
    : exactLength(clip, otherEdge);
  const raw = exactLength(clip, otherEdge);
  const taken = compare(other, raw) > 0 ? other : raw;
  const room = subtract(parseTime(clip.duration), taken);
  return compare(room, ZERO) > 0 ? room : ZERO;
}

/**
 * Cuts a clip at a moment, with the clips linked to it, apart from those on locked tracks: they stay
 * whole, and keep their link.
 */
export function splitCall(model: TimelineModel, clip: ClipState, at: string): CommandCall {
  const linked = clip.link === undefined ? [] : (model.links.get(clip.link) ?? []);
  const keep = linked.filter((id) => model.rowOfClip.get(id)?.track.locked === true);
  const params = { timeline: model.id, clip: clip.id, at, ...(keep.length > 0 && { keep }) };
  return { type: "clip.split", params };
}

/**
 * What makes the transition at an edge of a clip this long, or nothing when it stays as it is. One
 * that is not there yet is a fade. A transition of no time is none, and goes from the clip.
 */
export function transitionCall(
  timeline: string,
  clip: ClipState,
  edge: Edge,
  length: Rational,
  model?: Pick<TimelineModel, "ends">,
): CommandCall | undefined {
  const longest = longestTransition(clip, edge, model);
  const limited =
    compare(length, ZERO) < 0 ? ZERO : compare(length, longest) > 0 ? longest : length;
  const current = clip[edge];
  const params = { timeline, clip: clip.id };
  if (compare(limited, ZERO) === 0) {
    if (current === undefined) return undefined;
    return { type: "clip.setTransition", params: { ...params, [edge]: null } };
  }
  if (current !== undefined && compare(limited, exactLength(clip, edge)) === 0) return undefined;
  const duration = formatTime(limited);
  const transition = current ? { ...current, duration } : { type: "fade", duration };
  return { type: "clip.setTransition", params: { ...params, [edge]: transition } };
}

/**
 * Drags the handle at a top corner of a clip, where its transition at that edge ends, as with the
 * fades of most video editors. Only an edge with a transition has one. It goes by frames, or to what
 * it snaps to, and never past the transition at the other edge.
 */
export class TransitionGesture implements Gesture {
  readonly #host: GestureHost;
  readonly #box: ClipBox;
  readonly #edge: Edge;
  readonly #press: Pointer;
  readonly #grabTime: number;
  readonly #points: SnapPoints;
  #length: Landing | undefined;

  constructor(host: GestureHost, box: ClipBox, edge: Edge, press: Pointer) {
    this.#host = host;
    this.#box = box;
    this.#edge = edge;
    this.#press = press;
    this.#grabTime = host.timeAt(press.x);
    this.#points = snapPointsOf(host.model, host.frame, new Set([box.id]));
  }

  move(pointer: Pointer): void {
    if (!this.#length && !hasMoved(this.#press, pointer)) return;
    const { clip, start, end } = this.#box;
    const edges = edgesOf(clip);
    const entering = this.#edge === "enter";
    const handle = entering ? start + edges.enter : end - edges.exit;
    const wanted = handle + this.#host.timeAt(pointer.x) - this.#grabTime;
    const point = this.#points.nearest(wanted, this.#host.snapDistance(pointer));
    const length = point
      ? this.#snapped(point)
      : this.#onFrames(entering ? wanted - start : end - wanted);
    this.#length = this.#limited(length);
    const transition = { clip: this.#box.id, edge: this.#edge, seconds: this.#length.seconds };
    const line = this.#length.line === undefined ? {} : { snap: this.#length.line };
    this.#host.setPreview({ transition, ...line });
  }

  end(pointer: Pointer): void {
    this.move(pointer);
    const length = this.#length;
    if (length) {
      const { model } = this.#host;
      const call = transitionCall(model.id, this.#box.clip, this.#edge, length.exact(), model);
      if (call && this.#host.run([call]) && compare(length.exact(), ZERO) > 0) {
        this.#host.selectTransition(this.#box.id, this.#edge);
      }
    }
    this.#host.setPreview(undefined);
  }

  cancel(): void {
    this.#host.setPreview(undefined);
  }

  isStale(model: TimelineModel): boolean {
    return !model.boxes.has(this.#box.id);
  }

  /** A whole number of frames from the edge, which is what people see in the preview. */
  #onFrames(seconds: number): Landing {
    const { rate } = this.#host.model;
    const frames = Math.max(Math.round(seconds * rate.fps), 0);
    return { seconds: frameSeconds(frames, rate), exact: () => frameTime(frames, rate) };
  }

  #snapped(point: SnapPoint): Landing {
    const { clip, start, end } = this.#box;
    return this.#edge === "enter"
      ? {
          seconds: point.seconds - start,
          exact: () => subtract(point.exact(), clipStart(clip)),
          line: point.seconds,
        }
      : {
          seconds: end - point.seconds,
          exact: () => subtract(clipEnd(clip), point.exact()),
          line: point.seconds,
        };
  }

  #limited(length: Landing): Landing {
    const longest = longestTransition(this.#box.clip, this.#edge, this.#host.model);
    if (length.seconds <= 0) return { seconds: 0, exact: () => ZERO };
    if (length.seconds >= toSeconds(longest))
      return { seconds: toSeconds(longest), exact: () => longest };
    return length;
  }
}

/**
 * Drags an edge of a join, which changes how long it is. In the middle of its cut both edges go,
 * so that it stays in the middle; otherwise the edge away from the cut goes. It goes by frames, or
 * to what it snaps to, and never past what the clips leave room for. Dragged to nothing, it goes.
 */
export class JoinGesture implements Gesture {
  readonly #host: GestureHost;
  readonly #join: JoinBox;
  readonly #edge: "start" | "end";
  readonly #press: Pointer;
  readonly #grabTime: number;
  readonly #points: SnapPoints;
  /** How long the part on the side of the edge is: half of it in the middle of the cut. */
  #part: Landing | undefined;

  constructor(host: GestureHost, join: JoinBox, edge: "start" | "end", press: Pointer) {
    this.#host = host;
    this.#join = join;
    this.#edge = edge;
    this.#press = press;
    this.#grabTime = host.timeAt(press.x);
    this.#points = snapPointsOf(host.model, host.frame, new Set());
  }

  get #centered(): boolean {
    const { align } = this.#join.join.transition;
    return align !== "before" && align !== "after";
  }

  move(pointer: Pointer): void {
    if (!this.#part && !hasMoved(this.#press, pointer)) return;
    const { at, start, end } = this.#join;
    const before = this.#edge === "start";
    const wanted = (before ? start : end) + this.#host.timeAt(pointer.x) - this.#grabTime;
    const point = this.#points.nearest(wanted, this.#host.snapDistance(pointer));
    const cut = () => clipStart(this.#join.to.clip);
    const part: Landing = point
      ? {
          seconds: before ? at - point.seconds : point.seconds - at,
          exact: () => (before ? subtract(cut(), point.exact()) : subtract(point.exact(), cut())),
          line: point.seconds,
        }
      : this.#onFrames(before ? at - wanted : wanted - at);
    this.#part = this.#limited(part);
    const seconds = this.#part.seconds;
    const shown = this.#centered
      ? { start: at - seconds, end: at + seconds }
      : before
        ? { start: at - seconds, end: at }
        : { start: at, end: at + seconds };
    const line = this.#part.line === undefined ? {} : { snap: this.#part.line };
    this.#host.setPreview({ join: { id: this.#join.id, ...shown }, ...line });
  }

  end(pointer: Pointer): void {
    this.move(pointer);
    this.#commit();
    this.#host.setPreview(undefined);
  }

  #commit(): void {
    const part = this.#part;
    if (!part) return;
    const exact = part.exact();
    const length = this.#centered ? add(exact, exact) : exact;
    const { model } = this.#host;
    const { id } = this.#join;
    if (compare(length, ZERO) <= 0) {
      this.#host.run([{ type: "join.remove", params: { timeline: model.id, joins: [id] } }]);
      return;
    }
    if (formatTime(length) === this.#join.join.transition.duration) return;
    const changes = { duration: formatTime(length) };
    if (
      this.#host.run([{ type: "join.update", params: { timeline: model.id, join: id, changes } }])
    ) {
      this.#host.selectJoin(id);
    }
  }

  cancel(): void {
    this.#host.setPreview(undefined);
  }

  isStale(model: TimelineModel): boolean {
    return !model.joins.has(this.#join.id);
  }

  /** A whole number of frames from the cut, which is what people see in the preview. */
  #onFrames(seconds: number): Landing {
    const { rate } = this.#host.model;
    const frames = Math.max(Math.round(seconds * rate.fps), 0);
    return { seconds: frameSeconds(frames, rate), exact: () => frameTime(frames, rate) };
  }

  #limited(part: Landing): Landing {
    const { from, to, join } = this.#join;
    const longest = longestJoin(this.#host.model.ends, from.clip, to.clip, join.transition.align);
    const most = this.#centered ? rational(longest.n, longest.d * 2n) : longest;
    if (part.seconds <= 0) return { seconds: 0, exact: () => ZERO };
    if (part.seconds >= toSeconds(most)) return { seconds: toSeconds(most), exact: () => most };
    return part;
  }
}

/**
 * Draws a box around clips to select them. It adds to the selection when asked to. A box is for
 * doing something with clips, so locked ones stay out of it. With `onClick` it starts on something
 * that a click means something for, and the selection stays until it is clear which of the two it
 * is.
 */
/**
 * A press on the block of a transition. A click selects the transition, and a drag is what it is
 * from anywhere else on the clip: the clip moves, or a copy of it. The clip only gets selected once
 * the drag starts, so that a click goes straight from the transition to the transition.
 */
export class TransitionPressGesture implements Gesture {
  readonly reachesRows = true;
  readonly #press: Pointer;
  readonly #drag: () => Gesture;
  readonly #onClick: () => void;
  #moving: Gesture | undefined;

  constructor(press: Pointer, drag: () => Gesture, onClick: () => void) {
    this.#press = press;
    this.#drag = drag;
    this.#onClick = onClick;
  }

  move(pointer: Pointer): void {
    if (!this.#moving && !hasMoved(this.#press, pointer)) return;
    this.#moving ??= this.#drag();
    this.#moving.move(pointer);
  }

  end(pointer: Pointer): void {
    if (this.#moving) this.#moving.end(pointer);
    else this.#onClick();
  }

  cancel(): void {
    this.#moving?.cancel();
  }

  isStale(model: TimelineModel): boolean {
    return this.#moving?.isStale?.(model) ?? false;
  }
}

export class MarqueeGesture implements Gesture {
  readonly reachesRows = true;
  readonly #host: GestureHost;
  readonly #before: ReadonlySet<string>;
  readonly #base: ReadonlySet<string>;
  readonly #fromTime: number;
  readonly #fromLane: number;
  readonly #press: Pointer;
  readonly #onClick: (() => void) | undefined;
  #active = false;

  constructor(host: GestureHost, press: Pointer, onClick?: () => void) {
    this.#host = host;
    this.#press = press;
    this.#onClick = onClick;
    this.#before = host.selection;
    const adding = press.shift || press.mod || host.multiSelecting;
    this.#base = adding ? host.selection : new Set();
    this.#fromTime = host.timeAt(press.x);
    this.#fromLane = host.laneAt(press.y);
    if (!adding && !onClick) host.select(new Set());
  }

  move(pointer: Pointer): void {
    if (!this.#active && !hasMoved(this.#press, pointer)) return;
    this.#active = true;
    const time = this.#host.timeAt(pointer.x);
    const lane = this.#host.laneAt(pointer.y);
    const marquee: Marquee = {
      from: Math.min(time, this.#fromTime),
      to: Math.max(time, this.#fromTime),
      top: Math.min(lane, this.#fromLane),
      bottom: Math.max(lane, this.#fromLane),
    };
    const selected = new Set(this.#base);
    for (const row of this.#host.model.rows) {
      if (row.top + row.height <= marquee.top || row.top >= marquee.bottom) continue;
      if (row.track.locked) continue;
      forEachBetween(row, marquee.from, marquee.to, (box) => selected.add(box.id));
    }
    this.#host.select(selected);
    this.#host.setPreview({ marquee });
  }

  end(): void {
    if (!this.#active) this.#onClick?.();
    this.#host.setPreview(undefined);
  }

  cancel(): void {
    this.#host.select(this.#before);
    this.#host.setPreview(undefined);
  }
}

/** What it takes to move the playhead by hand. */
export type ScrubHost = Pick<GestureHost, "model" | "frame" | "timeAt" | "snapDistance" | "seek">;

/** Moves the playhead. It goes through every frame, unless asked to stick to edits. */
export class ScrubGesture implements Gesture {
  readonly #host: ScrubHost;
  readonly #points: SnapPoints;
  readonly #before: number;

  constructor(host: ScrubHost, press: Pointer) {
    this.#host = host;
    this.#before = host.frame;
    this.#points = snapPointsOf(host.model, host.frame, new Set());
    this.move(press);
  }

  move(pointer: Pointer): void {
    const { rate } = this.#host.model;
    const seconds = Math.max(this.#host.timeAt(pointer.x), 0);
    const within = pointer.shift ? this.#host.snapDistance({ ...pointer, alt: false }) : 0;
    const point = this.#points.nearest(seconds, within);
    this.#host.seek(frameAt(point?.seconds ?? seconds, rate));
  }

  end(pointer: Pointer): void {
    this.move(pointer);
  }

  cancel(): void {
    this.#host.seek(this.#before);
  }
}

/** Drags the end of the timeline. A clip cannot end up behind it. */
export class EndGesture implements Gesture {
  readonly #host: GestureHost;
  readonly #points: SnapPoints;
  readonly #lower: SnapPoint;
  readonly #section: { readonly id: string; readonly start: Rational };
  readonly #press: Pointer;
  #landing: Landing | undefined;

  constructor(host: GestureHost, section: { id: string; start: Rational }, press: Pointer) {
    this.#host = host;
    this.#section = section;
    this.#press = press;
    this.#points = snapPointsOf(host.model, host.frame, new Set());
    this.#lower = this.#limit();
  }

  /** The last moment anything shows, and the last section needs some length of its own. */
  #limit(): SnapPoint {
    const { model } = this.#host;
    const { rate } = model;
    const start = this.#section.start;
    let last: SnapPoint = {
      seconds: toSeconds(start) + 1 / rate.fps,
      exact: () => add(start, frameTime(1, rate)),
    };
    for (const box of model.boxes.values()) {
      if (box.end > last.seconds) last = { seconds: box.end, exact: () => clipEnd(box.clip) };
    }
    return last;
  }

  move(pointer: Pointer): void {
    if (!this.#landing && !hasMoved(this.#press, pointer)) return;
    const wanted = this.#host.timeAt(pointer.x);
    const point = this.#points.nearest(wanted, this.#host.snapDistance(pointer));
    const landing = landOn(this.#host, wanted, point);
    const { seconds, exact } = this.#lower;
    this.#landing = landing.seconds <= seconds ? { seconds, exact } : landing;
    this.#host.setPreview({ end: this.#landing.seconds, ...lineOf(this.#landing) });
  }

  end(pointer: Pointer): void {
    this.move(pointer);
    this.#commit();
    this.#host.setPreview(undefined);
  }

  #commit(): void {
    const landing = this.#landing;
    if (!landing) return;
    const { model } = this.#host;
    // Back where it was, it goes on following the clips where it did.
    if (compare(landing.exact(), timelineLength(model.state)) === 0) return;
    const duration = subtract(landing.exact(), this.#section.start);
    this.#host.run([
      {
        type: "section.update",
        params: {
          timeline: model.id,
          section: this.#section.id,
          duration: formatTime(duration),
        },
      },
    ]);
  }

  cancel(): void {
    this.#host.setPreview(undefined);
  }
}

export type ClipCopy = Clip;

/**
 * The joins on the cuts between clips of a timeline that are all in a set, as they are: what comes
 * along when those clips get copied. One that another join keeps from its cut does nothing, and
 * stays behind.
 */
export function joinsAmong(model: TimelineModel, clips: Iterable<string>): readonly WholeJoin[] {
  const among = new Set(clips);
  return [...model.joins.values()].flatMap(({ join, trouble }) =>
    trouble !== "taken" && among.has(join.from) && among.has(join.to) ? [join] : [],
  );
}

/**
 * The joins between clips that get copied together, for their copies, which keep where they are
 * to each other: each goes along with a new id, as it was. Where it does not fit, it gets shorter,
 * see `copied` of `join.add`, so that it never stops the copies from coming.
 */
export function copiedJoins(
  timeline: string,
  joins: readonly WholeJoin[],
  clips: readonly string[],
  copies: readonly { readonly id: string }[],
): readonly CommandCall[] {
  const copyOf = new Map(clips.map((id, index) => [id, copies[index]?.id]));
  return joins.flatMap((join) => {
    const from = copyOf.get(join.from);
    const to = copyOf.get(join.to);
    if (from === undefined || to === undefined) return [];
    const { align, ...transition } = join.transition;
    const where = { align: align ?? "center", copied: true };
    return [{ type: "join.add", params: { timeline, from, to, ...transition, ...where } }];
  });
}

/** A transition for a copy, which goes as it did: an even speed has to say so, see `atItsSpeed`. */
const asItGoes = (transition: Transition): Transition =>
  transition.curve ? transition : { ...transition, curve: [...EVEN_SPEED] };

/** Clips as new clips. Copies that were linked stay linked to each other, not to the originals. */
export function copiesOf(clips: readonly ClipState[]): readonly ClipCopy[] {
  const links = new Map<string, string>();
  return clips.map((state) => {
    // As a file has it: that is what `clip.add` takes, effects and all.
    const file = clipFileOf(state);
    const clip = {
      ...file,
      ...(file.enter && { enter: asItGoes(file.enter) }),
      ...(file.exit && { exit: asItGoes(file.exit) }),
    };
    const { link } = clip;
    if (link === undefined) return { ...clip, id: newId("clip") };
    if (!links.has(link)) links.set(link, newId("link"));
    return { ...clip, id: newId("clip"), link: links.get(link) as string };
  });
}

/** Where a cut would go: on a frame, or on the playhead when that is close. */
export function cutAt(host: GestureHost, pointer: Pointer): Landing {
  const { model, frame } = host;
  const seconds = Math.max(host.timeAt(pointer.x), 0);
  const playhead: SnapPoint = {
    seconds: frameSeconds(frame, model.rate),
    exact: () => frameTime(frame, model.rate),
  };
  const near = Math.abs(playhead.seconds - seconds) < host.snapDistance(pointer);
  return landOn(host, seconds, near ? playhead : undefined);
}

/** Clicks with the razor. With Shift it cuts through every track that can be changed. */
export class RazorGesture implements Gesture {
  readonly #host: GestureHost;
  readonly #targets: readonly Row[];

  constructor(host: GestureHost, row: Row, press: Pointer) {
    this.#host = host;
    this.#targets = press.shift ? host.model.rows : [row];
  }

  move(): void {}

  end(pointer: Pointer): void {
    const { seconds, exact } = cutAt(this.#host, pointer);
    const moment = exact();
    const at = formatTime(moment);
    const { model } = this.#host;
    const seenLinks = new Set<string>();
    const calls = this.#targets.flatMap((row) => {
      const box = row.track.locked ? undefined : clipAt(row, seconds);
      if (!box || !isInsideClip(box.clip, moment)) return [];
      const { link } = box.clip;
      if (link !== undefined && seenLinks.has(link)) return [];
      if (link !== undefined) seenLinks.add(link);
      return [splitCall(model, box.clip, at)];
    });
    if (calls.length > 0) this.#host.run(calls);
  }

  cancel(): void {}
}
