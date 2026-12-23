import {
  ZERO,
  add,
  compare,
  formatTime,
  parseTime,
  subtract,
  type ClipTime,
  type Rational,
} from "@animaquill/schema";
import { isTurned, retimedClock } from "./clip-time.ts";
import { HAS_NO_BEGINNING } from "./clip-edits.ts";
import type { Draft, Step } from "./draft.ts";
import {
  clipEnd,
  clipOffset,
  clipStart,
  entryOf,
  type ClipState,
  type ProjectState,
  type TimelineState,
} from "./model.ts";
import {
  anchorOf,
  clockAt,
  placeOfNote,
  placed,
  read,
  write,
  type Note,
  type NotePosition,
  type NoteTarget,
} from "./note-edits.ts";
import { deepEqual, type Patch } from "./patch.ts";
import type { Path } from "./structure.ts";
import { sameWrites, type Written } from "./write-tree.ts";

/**
 * Taking a change back while notes have moved since. Edits of a timeline take notes along (see
 * `Draft.carry`), and so do those of others that came later, so where a note was before a change is
 * no value to write back: what the change did to it is turned around, on top of where it is now.
 */

/** What one change did to where a note is, whether people said so or it went along. */
export interface NoteMove {
  readonly note: string;
  readonly timeline: string;
  readonly from: NotePosition;
  readonly to: NotePosition;
  /** Where these were on the timeline then; not there where the clip was not. */
  readonly fromAt?: string;
  readonly toAt?: string;
  /** It was what the change was about: people pointed at something else, or a file did. */
  readonly pointed?: true;
  /** Who had last said what the note points at, before this. */
  readonly mark: Written;
}

const PLACE = new Set(["time", "end", "targets"]);

/** Whether a path is about where a note is, which edits of its timeline change too. */
export const isPlaceOfNote = (path: Path): boolean =>
  path[0] === "notes" && path.length === 3 && PLACE.has(path[2] as string);

const ANSWER = new Set(["status", "reply", "task"]);
const PROMPT = ["text", "marks", "targets", "time", "end"];

/** What an answer to a note is an answer to, for a path of the answer; nothing for other paths. */
export const promptOf = (path: Path): readonly Path[] =>
  path[0] === "notes" && path.length === 3 && ANSWER.has(path[2] as string)
    ? PROMPT.map((field) => [...path.slice(0, 2), field])
    : [];

/**
 * Notes of which only some fields are there. Every note has its id, and only taking all of it away
 * takes that: what is left was written at the same time in another window, or by somebody else.
 */
export function incompleteNotes({ notes }: ProjectState): ReadonlySet<string> {
  const found = new Set<string>();
  for (const [id, note] of Object.entries(notes ?? {})) {
    if ((note as Partial<Note>).id === undefined) found.add(id);
  }
  return found;
}

const wholes = new WeakMap<object, NonNullable<ProjectState["notes"]> | undefined>();

/** The project without the notes that are gone but for a field, see `incompleteNotes`. */
export function withWholeNotes(state: ProjectState): ProjectState {
  const { notes, ...rest } = state;
  if (!notes) return state;
  if (!wholes.has(notes)) {
    const gone = incompleteNotes(state);
    const left = Object.entries(notes).filter(([id]) => !gone.has(id));
    wholes.set(
      notes,
      gone.size === 0 ? notes : left.length > 0 ? Object.fromEntries(left) : undefined,
    );
  }
  const whole = wholes.get(notes);
  return whole === notes ? state : { ...rest, ...(whole && { notes: whole }) };
}

const positionOf = ({ time, end, targets }: NotePosition): NotePosition => ({
  time,
  ...(end !== undefined && { end }),
  ...(targets?.length && { targets }),
});

/** Who wrote here last says what a note points at, see `NoteMove.mark`. */
export const targetsPath = (note: string): Path => ["notes", note, "targets"];

function momentOf(state: ProjectState, timeline: string, position: NotePosition) {
  const place = placeOfNote(state, { ...position, timeline });
  return place && formatTime(place.time);
}

/** The notes that were there before a change and still are, and that it moved. */
export function movesOf(draft: Draft): readonly NoteMove[] {
  const touched = new Map<string, boolean>();
  for (const step of draft.steps) {
    const { path } = step.patch;
    if (!isPlaceOfNote(path)) continue;
    const id = path[1] as string;
    touched.set(id, touched.get(id) === true || !draft.isCarried(step));
  }
  return [...touched].flatMap(([id, pointed]) => {
    const was = entryOf(draft.before.notes, id);
    const is = entryOf(draft.state.notes, id);
    if (!was || !is || is.id === undefined || was.timeline !== is.timeline) return [];
    const { timeline } = is;
    const [from, to] = [positionOf(was), positionOf(is)];
    if (deepEqual(from, to)) return [];
    const fromAt = momentOf(draft.before, timeline, from);
    const toAt = momentOf(draft.state, timeline, to);
    const mark = draft.writtenBefore(targetsPath(id));
    return [
      {
        note: id,
        timeline,
        from,
        to,
        ...(fromAt !== undefined && { fromAt }),
        ...(toAt !== undefined && { toAt }),
        ...(pointed && { pointed }),
        mark,
      },
    ];
  });
}

/** One change of those going back: what it did to notes, and its steps. */
interface Going {
  readonly moves: readonly NoteMove[];
  readonly steps: readonly Step[];
}

interface Span {
  readonly start: Rational;
  readonly end: Rational;
}

const spanOf = (clip: ClipState): Span => ({ start: clipStart(clip), end: clipEnd(clip) });

interface SpeedBack {
  readonly back?: { readonly from: ClipTime | undefined; readonly to: ClipTime | undefined };
}

/** What is there around a note while something goes back. */
interface Around {
  /** The timeline after its clips went back. */
  readonly now: TimelineState;
  /** The clips that the change moved along the timeline, and whether they go back to where they were. */
  readonly moved: ReadonlyMap<string, boolean>;
  /** Where those were before anything goes back. */
  readonly spans: readonly (Span & { readonly back: boolean })[];
  /** The clips whose speed the change set, with what that goes from and to where it goes back. */
  readonly speeds: ReadonlyMap<string, SpeedBack>;
  /** Whether the sections it made longer or shorter go back too. */
  readonly sections: boolean;
  /** Where the note is on the timeline before anything goes back. */
  readonly at: Rational;
}

const minus = (a: string, b: string): Rational => subtract(parseTime(a), parseTime(b));

/** A position on the clock of a clip whose speed changed: at the same of what the clip shows. */
function retimed(
  { time, end, ...rest }: NotePosition,
  from: ClipTime | undefined,
  to: ClipTime | undefined,
): NotePosition {
  const moved = (value: string) => {
    const next = retimedClock(parseTime(value), from, to);
    return formatTime(next.n < 0n ? ZERO : next);
  };
  if (end === undefined) return { ...rest, time: moved(time) };
  // Backwards what was the end comes first.
  return isTurned(from, to)
    ? { ...rest, time: moved(end), end: moved(time) }
    : { ...rest, time: moved(time), end: moved(end) };
}

/** A position with its times later by this, never before zero. */
function shifted({ time, end, ...rest }: NotePosition, by: Rational): NotePosition {
  const later = (value: string) => {
    const next = add(parseTime(value), by);
    return formatTime(next.n < 0n ? ZERO : next);
  };
  return { ...rest, time: later(time), ...(end !== undefined && { end: later(end) }) };
}

/**
 * Which target of one list is which of another, where one came from the other by leaving some out or
 * by a clip becoming another one: the same target, or else one that says the same of another clip.
 */
function pairs(one: readonly NoteTarget[], other: readonly NoteTarget[]): Map<number, number> {
  const found = new Map<number, number>();
  const taken = new Set<number>();
  const match = (same: (a: NoteTarget, b: NoteTarget) => boolean) => {
    for (const [index, target] of one.entries()) {
      if (found.has(index)) continue;
      const at = other.findIndex((each, place) => !taken.has(place) && same(target, each));
      if (at < 0) continue;
      found.set(index, at);
      taken.add(at);
    }
  };
  match(deepEqual);
  match((a, b) => deepEqual({ ...a, clip: "" }, { ...b, clip: "" }));
  return found;
}

/**
 * Whether what is where the note is goes back along the timeline: the clip there, or the nearest one
 * the change moved. A clip that others moved since stays, and so does what is said about it. Where
 * the change moved no clips, it is about the sections.
 */
function goesBack({ spans, sections, at }: Around): boolean {
  let nearest: {
    readonly away: Rational;
    readonly start: Rational;
    readonly back: boolean;
  } | null = null;
  for (const { start, end, back } of spans) {
    const away =
      compare(at, start) < 0
        ? subtract(start, at)
        : compare(at, end) > 0
          ? subtract(at, end)
          : ZERO;
    const nearer = nearest ? compare(away, nearest.away) : -1;
    // Where one ends and the next one starts, it is the next one that shows.
    if (nearer < 0 || (nearer === 0 && nearest && compare(start, nearest.start) > 0)) {
      nearest = { away, start, back };
    }
  }
  return nearest?.back ?? sections;
}

/**
 * The clips that none of these changes wrote, and those they did, as they are before anything goes
 * back: a part that others cut of a clip these changes had moved stays when that goes back.
 */
function othersOn(was: TimelineState, now: TimelineState, touched: ReadonlySet<string>) {
  const clips = Object.values(was.clips);
  const others = clips.filter(({ id }) => !touched.has(id) && entryOf(now.clips, id));
  const own = others.length === 0 ? [] : clips.filter(({ id }) => touched.has(id));
  return { others: others.map(spanOf), own: own.map(spanOf) };
}

/** Whether what is at a moment is only on clips of others, see `othersOn`. */
function isOnOthers({ others, own }: ReturnType<typeof othersOn>, at: Rational): boolean {
  const isIn = ({ start, end }: Span) => compare(start, at) < 0 && compare(at, end) < 0;
  return others.some(isIn) && !own.some(isIn);
}

/** Where a note about a moment goes. */
function momentBack({ from, to }: NoteMove, current: NotePosition, around: Around): NotePosition {
  if (!goesBack(around)) return current;
  const { time } = shifted(current, minus(from.time, to.time));
  if (from.end === undefined) return { time };
  const end =
    current.end !== undefined && to.end !== undefined
      ? shifted({ time: current.end }, minus(from.end, to.end)).time
      : shifted({ time }, minus(from.end, from.time)).time;
  return compare(parseTime(end), parseTime(time)) > 0 ? { time, end } : { time };
}

/** Whether a clip shows what is at a time of its clock. */
const shows = (clip: ClipState, clock: Rational): boolean => {
  const within = subtract(clock, clipOffset(clip));
  return within.n >= 0n && compare(within, parseTime(clip.duration)) <= 0;
};

/** On a clip at a moment of the timeline. */
function onClip(
  clip: ClipState,
  targets: readonly NoteTarget[],
  at: Rational,
  end: Rational | undefined,
): NotePosition {
  const time = formatTime(clockAt(clip, at));
  const until = end && formatTime(clockAt(clip, end));
  return {
    time,
    ...(until !== undefined && until !== time && { end: until }),
    targets: [...targets],
  };
}

/** Where a note goes that people pointed at something else, or a file did: to what it was on. */
function pointedBack(move: NoteMove, currentAt: string | undefined, { now }: Around): NotePosition {
  const { from, fromAt, toAt } = move;
  // How far others moved it along the timeline since.
  const by = currentAt !== undefined && toAt !== undefined ? minus(currentAt, toAt) : ZERO;
  const anchor = anchorOf(from);
  if (anchor === undefined) return shifted(from, by);
  if (entryOf(now.clips, anchor) || fromAt === undefined) return from;
  const at = add(parseTime(fromAt), by);
  const end = from.end === undefined ? undefined : add(at, minus(from.end, from.time));
  const targets = (from.targets ?? []).filter(({ clip }) => entryOf(now.clips, clip));
  const next = targets[0] && entryOf(now.clips, targets[0].clip);
  if (next) return onClip(next, targets, at, end);
  return { time: formatTime(at), ...(end && { end: formatTime(end) }) };
}

/**
 * Where a note goes that went along with clips: on each clip it is on now while that is there, else
 * on the one it was on before; and again on what the change took away. With several changes going
 * back, that can be a clip that is only there until the next one, see `settled`.
 */
function clipsBack(
  { from, to }: NoteMove,
  current: NotePosition,
  state: ProjectState,
  timeline: string,
  around: Around,
): NotePosition {
  const { now, moved } = around;
  const [old, left, here] = [from.targets ?? [], to.targets ?? [], current.targets ?? []];
  // It was left without a clip, and somebody pointed it at one since.
  if (left.length === 0 && here.length > 0) return current;
  const isThere = ({ clip }: NoteTarget) => entryOf(now.clips, clip) !== undefined;
  const toLeft = pairs(old, left);
  const toHere = pairs(left, here);
  const used = new Set<number>();
  /** Each target, with which of `old` and of `here` it is. */
  const found: { target: NoteTarget; of?: number; at?: number }[] = [];
  for (const [of, target] of old.entries()) {
    const middle = toLeft.get(of);
    const at = middle === undefined ? undefined : toHere.get(middle);
    if (at !== undefined) used.add(at);
    const kept = at === undefined ? undefined : (here[at] as NoteTarget);
    // What others took away since stays away, unless the clip it was cut from shows it again.
    if (middle !== undefined && !kept) {
      const clip = entryOf(now.clips, target.clip);
      const isCut = left[middle]?.clip !== target.clip;
      if (!isCut || of > 0 || !clip || !shows(clip, parseTime(from.time))) continue;
    }
    const goes = kept && isThere(kept) ? kept : target;
    found.push({ target: goes, of, ...(at !== undefined && { at }) });
  }
  for (const [at, target] of here.entries()) {
    if (!used.has(at) && isThere(target)) found.push({ target, at });
  }
  const [first] = found;
  // Nothing of it is there: what it is on now stays, or `followNotes` sees that it is gone.
  if (!first) return current;
  const targets = found.map(({ target }) => target);
  if (first.at === 0) {
    const { targets: _targets, ...times } = current;
    // The clock of its clip moved, unless the clip stays where others put it.
    const isSame = first.of === 0 && toLeft.get(0) === 0;
    const goes = isSame && moved.get(first.target.clip) !== false;
    // Another speed is no shift: times go by how that went back, and stay where it did not.
    const speed = around.speeds.get(first.target.clip);
    if (speed) {
      const backTo = speed.back;
      return { ...(isSame && backTo ? retimed(times, backTo.from, backTo.to) : times), targets };
    }
    return { ...(goes ? shifted(times, minus(from.time, to.time)) : times), targets };
  }
  if (first.of === 0) return { ...from, targets };
  const place = placeOfNote(state, { ...current, timeline });
  const clip = entryOf(now.clips, first.target.clip);
  return place && clip ? onClip(clip, targets, place.time, place.end) : { ...current, targets };
}

/** Where a note ends up: on no clip that is not there, though its change went back without that. */
function settled(
  position: NotePosition,
  current: NotePosition,
  state: ProjectState,
  timeline: string,
  now: TimelineState,
): NotePosition {
  const isThere = ({ clip }: NoteTarget) => entryOf(now.clips, clip) !== undefined;
  const targets = (position.targets ?? []).filter(isThere);
  if (targets.length === (position.targets?.length ?? 0)) return position;
  const [first] = targets;
  if (first && first === position.targets?.[0]) return { ...position, targets };
  // Without the clip its time goes by: where it was, or on the next clip at that moment.
  const place = placeOfNote(state, { ...current, timeline });
  const clip = first && entryOf(now.clips, first.clip);
  if (!clip || !place || current.targets?.some(isThere)) return current;
  return onClip(clip, targets, place.time, place.end);
}

/** What a step writes as the `time` of a clip; nothing where it takes it away. */
const timeIn = (patch: Patch) =>
  patch.op === "set" ? (patch.value as ClipTime | undefined) : undefined;

/** What a change moved along a timeline, and whether that goes back, see `Around`. */
function movedOn(
  { steps }: Going,
  timeline: string,
  was: TimelineState,
  back: ReadonlySet<Step>,
): Pick<Around, "moved" | "spans" | "speeds" | "sections"> {
  const moved = new Map<string, boolean>();
  const speeds = new Map<string, SpeedBack>();
  let sections = true;
  for (const step of steps) {
    const [top, id, level, clip, field] = step.patch.path;
    if (top !== "timelines" || id !== timeline) continue;
    if (level === "sections" && !back.has(step)) sections = false;
    if (level === "clips" && field === "time" && clip !== undefined) {
      // The first one says what it goes to, the last one what it goes from.
      const { back: last } = speeds.get(clip) ?? {};
      const to = last ? last.to : timeIn(step.inverse);
      const from = timeIn(step.patch);
      speeds.set(clip, back.has(step) ? { back: { from, to } } : {});
    }
    if (level !== "clips" || field !== "start" || clip === undefined) continue;
    moved.set(clip, moved.get(clip) !== false && back.has(step));
  }
  const spans = [...moved].flatMap(([id, goes]) => {
    const clip = entryOf(was.clips, id);
    return clip ? [{ ...spanOf(clip), back: goes }] : [];
  });
  return { moved, spans, speeds, sections };
}

/** What a change still does to a note after a part of it went back, which took the note there. */
function moveLeft(
  move: NoteMove,
  was: NotePosition,
  is: NotePosition,
  speeds: Around["speeds"],
): NoteMove | undefined {
  if (deepEqual(was, is)) return move;
  const isAlong =
    deepEqual(was.targets ?? [], is.targets ?? []) && anchorOf(move.to) === anchorOf(was);
  const { toAt: _toAt, ...rest } = move;
  const speed = speeds.get(anchorOf(was) ?? "")?.back;
  const to = !isAlong
    ? is
    : speed
      ? retimed(move.to, speed.from, speed.to)
      : {
          ...shifted({ time: move.to.time }, minus(is.time, was.time)),
          ...(move.to.end !== undefined &&
            was.end !== undefined &&
            is.end !== undefined && {
              end: shifted({ time: move.to.end }, minus(is.end, was.end)).time,
            }),
          ...(move.to.targets && { targets: move.to.targets }),
        };
  if (deepEqual(to, move.from)) return undefined;
  return { ...rest, to, ...(anchorOf(to) === undefined && { toAt: to.time }) };
}

/**
 * Notes go back with changes whose steps in `back` just did, the oldest change first in `entries`.
 * `known` are the notes it knew what to do with; one that somebody pointed at something else since is
 * not among them. Where only a part of a change goes, `left` has what the rest of it did to notes,
 * for when that goes too. Doing something again does not ask whose clips a note is over: they were there when
 * it was taken back.
 */
export function notesBack(
  draft: Draft,
  entries: readonly Going[],
  back: ReadonlySet<Step>,
  direction: "undo" | "redo",
): {
  readonly known: ReadonlySet<string>;
  readonly left: ReadonlyMap<Going, readonly NoteMove[]>;
} {
  const known = new Set<string>();
  const left = new Map<Going, readonly NoteMove[]>();
  const byNote = new Map<string, { readonly move: NoteMove; readonly entry: Going }[]>();
  for (const entry of entries.toReversed()) {
    for (const move of entry.moves) {
      const list = byNote.get(move.note);
      if (list) list.push({ move, entry });
      else byNote.set(move.note, [{ move, entry }]);
    }
  }
  if (byNote.size === 0) return { known, left };
  const { before } = draft;
  const isAll = entries.every(({ steps }) => steps.every((step) => back.has(step)));
  const clipsOf = new Map<Going, Map<string, ReturnType<typeof movedOn>>>();
  const movedIn = (entry: Going, timeline: string, was: TimelineState) => {
    let found = clipsOf.get(entry);
    if (!found) clipsOf.set(entry, (found = new Map()));
    let on = found.get(timeline);
    if (!on) found.set(timeline, (on = movedOn(entry, timeline, was, back)));
    return on;
  };
  const touched = new Set(
    entries.flatMap(({ steps }) =>
      steps.flatMap(({ patch: { path } }) => (path[2] === "clips" && path[3] ? [path[3]] : [])),
    ),
  );
  const othersIn = new Map<string, ReturnType<typeof othersOn>>();
  for (const [id, moves] of byNote) {
    const was = entryOf(before.notes, id);
    const note = entryOf(draft.state.notes, id);
    if (!was || !note || note.id === undefined) continue;
    const { timeline } = note;
    const timelines = {
      was: entryOf(before.timelines, timeline),
      now: entryOf(draft.state.timelines, timeline),
    };
    let current = positionOf(was);
    const place = placeOfNote(before, was);
    let around = othersIn.get(timeline);
    if (!around && timelines.was && timelines.now) {
      othersIn.set(timeline, (around = othersOn(timelines.was, timelines.now, touched)));
    }
    let at = momentOf(before, timeline, current);
    // Where nothing happened to it since, it goes back to exactly where it was.
    let isExact = isAll;
    for (const { move, entry } of moves) {
      if (!sameWrites(draft.writtenAt(targetsPath(id)), move.mark)) {
        isExact = false;
        continue;
      }
      known.add(id);
      // Of a stretch that only its end was moved of, it is about the end.
      const moment =
        (move.from.time === move.to.time ? place?.end : undefined) ?? place?.time ?? ZERO;
      const stays =
        direction === "undo" &&
        anchorOf(was) === undefined &&
        around !== undefined &&
        isOnOthers(around, moment);
      if (stays && !move.pointed && anchorOf(move.from) === undefined) {
        isExact = false;
        continue;
      }
      // Between a moment and a clip, it also matters whether that clip moved.
      const isAcross = anchorOf(move.from) === undefined && anchorOf(move.to) !== undefined;
      isExact &&= deepEqual(current, move.to) && (!isAcross || at === move.toAt);
      if (isExact) {
        current = move.from;
        at = move.fromAt;
        continue;
      }
      if (!timelines.was || !timelines.now) continue;
      const there: Around = {
        now: timelines.now,
        ...movedIn(entry, timeline, timelines.was),
        at: moment,
      };
      const isTimed = [move.from, move.to, current].every((each) => anchorOf(each) === undefined);
      const from = current;
      current =
        read(() =>
          move.pointed
            ? pointedBack(move, at, there)
            : isTimed
              ? momentBack(move, from, there)
              : clipsBack(move, from, before, timeline, there),
        ) ?? from;
      if (!isAll) {
        // On a clip that does not come back yet it stays where it is, see `settled`.
        const isThere =
          current.targets?.every(({ clip }) => entryOf(there.now.clips, clip)) ?? true;
        const rest = isThere ? moveLeft(move, from, current, there.speeds) : move;
        const others = (left.get(entry) ?? entry.moves).filter((each) => each !== move);
        left.set(entry, rest ? [...others, rest] : others);
      }
      at = momentOf(draft.state, timeline, current);
    }
    if (!known.has(id)) continue;
    // While it is about the same media it stays at the same second of that, whatever speed the clip
    // has, and also where it is on another part of what was one clip.
    const [anchor, next] = [anchorOf(was), anchorOf(current)];
    const old = anchor === undefined ? undefined : entryOf(timelines.was?.clips, anchor);
    const clip = next === undefined ? undefined : entryOf(timelines.now?.clips, next);
    const isOther = next !== anchor && was.targets?.some((target) => target.clip === next);
    const isSame = !isOther && !moves.some(({ move }) => move.pointed);
    if (!isExact && isSame && old && clip && deepEqual(old.source, clip.source)) {
      // The clock of a clip without a beginning can move with nothing else saying so.
      if (!HAS_NO_BEGINNING.has(clip.source.kind) || !deepEqual(old.time, clip.time)) {
        const { targets } = current;
        const times = read(() => retimed({ time: was.time, end: was.end }, old.time, clip.time));
        if (times) current = { ...times, targets };
      }
    }
    if (!isExact && timelines.now) {
      const { now } = timelines;
      const last = current;
      current = read(() => settled(last, positionOf(was), before, timeline, now)) ?? last;
    }
    const written = read(() =>
      placed(
        note,
        parseTime(current.time),
        current.end === undefined ? undefined : parseTime(current.end),
        current.targets ?? [],
      ),
    );
    if (written) write(draft, written);
  }
  return { known, left };
}
