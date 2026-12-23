import {
  joinTexts,
  shareBefore,
  type CommandCall,
  type CommandFailure,
  type CommandResult,
} from "@animaquill/core";
import {
  add,
  compare,
  formatTime,
  fromSeconds,
  multiply,
  subtract,
  type Rational,
} from "@animaquill/schema";
import type { RunWithFonts } from "../text/with-fonts.ts";
import type { TimelineEditor } from "../timeline/editor.ts";
import { frameTime } from "../timeline/frames.ts";
import { Emitter } from "../workbench/emitter.ts";
import type { ProjectSession } from "../workbench/session.ts";
import {
  captionTracksOf,
  firstFrameOf,
  matchesOf,
  ownLookOf,
  placeFor,
  rowAt,
  rowsOf,
  type CaptionRow,
  type CaptionTexts,
  type Field,
  type Match,
  type Span,
} from "./rows.ts";

/** Where the keyboard goes in the list: in a text of a row, or on the row itself. */
export interface Goal {
  readonly id: string;
  /** Without it the row only comes into view. */
  readonly field?: Field | "row";
  readonly caret?: Caret;
  readonly serial: number;
}

/** Where in a text: at one of its ends, all of it selected, or after so many characters. */
export type Caret =
  "start" | "end" | "all" | number | { readonly from: number; readonly to: number };

export interface FindState {
  readonly find: string;
  readonly by: string;
  readonly matches: readonly Match[];
  /** Which of them people are at. */
  readonly at: number | undefined;
}

export interface CaptionSnapshot {
  readonly tracks: readonly { readonly id: string; readonly name?: string | undefined }[];
  readonly track: string | undefined;
  readonly locked: boolean;
  readonly rows: readonly CaptionRow[];
  /** Whether every row has a line for a second language. */
  readonly bilingual: boolean;
  /** Those of the rows that are selected, which is what is selected on the timeline. */
  readonly selection: ReadonlySet<string>;
  /** The row people are on. */
  readonly active: string | undefined;
  readonly goal: Goal | undefined;
  /** Undefined while people are not looking for anything. */
  readonly finding: FindState | undefined;
}

export interface CaptionMessages {
  commandFailed(failure: CommandFailure): void;
  /** Somebody else changed a text while people typed it: theirs is what stands there now. */
  changedMeanwhile(other: string, useOther: () => void): void;
  /** Somebody else deleted a caption while people typed in it. */
  removedMeanwhile(text: string, putBack: () => void): void;
}

/** Which captions move: all of the track, those from the playhead on, or the selected ones. */
export type ShiftScope = "all" | "after" | "selected";

/** What people typed in a row and is not in the project yet. */
interface Draft extends CaptionTexts {
  readonly id: string;
  /** What the project said when they started. */
  readonly base: CaptionTexts;
  /** It is as it was because the browser took typing back, which it can do again. */
  readonly undone: boolean;
}

/** A new caption, which is in the project once it says something. */
interface Fresh extends CaptionTexts {
  readonly id: string;
  readonly start: Rational;
  readonly end: Rational;
  readonly linked: false;
  readonly fast: false;
  readonly fresh: true;
  /** On its way into the project: it stays in the list until it is there. */
  readonly going: boolean;
}

/** What the rows were made of last. */
interface Seen {
  readonly clips: object | undefined;
  readonly tracks: object | undefined;
  readonly fresh: object | undefined;
  readonly track: string | undefined;
}

const NOTHING: ReadonlySet<string> = new Set();
const EMPTY: CaptionTexts = { text: "", second: "" };
const isBlank = ({ text, second }: CaptionTexts): boolean =>
  text.trim() === "" && second.trim() === "";
const saysSame = (a: CaptionTexts, b: CaptionTexts): boolean =>
  a.text === b.text && a.second === b.second;

/**
 * The list of captions: which row people are on, what they type, and everything the list can do.
 *
 * What people type stays here until they leave the row, and then goes into the project as one step;
 * cutting and merging take it along in theirs. It is never dropped: when somebody else changed or
 * deleted the caption meanwhile, people hear of it and can have either. A new caption is only in
 * the project once it says something.
 */
export class CaptionEditor {
  readonly #session: Pick<ProjectSession, "store" | "subscribe">;
  readonly #timeline: TimelineEditor;
  readonly #runCalls: RunWithFonts;
  readonly #messages: CaptionMessages;
  readonly #emitter = new Emitter();
  readonly #typed = new Emitter();
  #snapshot: CaptionSnapshot = {
    tracks: [],
    track: undefined,
    locked: false,
    rows: [],
    bilingual: false,
    selection: NOTHING,
    active: undefined,
    goal: undefined,
    finding: undefined,
  };
  /** The track people chose, or whose captions they selected last. */
  #track: string | undefined;
  #bilingual: boolean | undefined;
  #draft: Draft | undefined;
  #fresh: readonly Fresh[] = [];
  #active: string | undefined;
  #activeAt = 0;
  /** Where selecting up to another row starts. */
  #anchor: string | undefined;
  #goal: Goal | undefined;
  #finding: { find: string; by: string; at: number | undefined } | undefined;
  #serial = 0;
  #names = 0;
  /** The names rows had before they were in the project, so that they stay the same on the page. */
  readonly #keys = new Map<string, string>();
  /** What is being written, one after the other: a font can take a moment. */
  #going: Promise<unknown> | undefined;
  #seen: Seen = { clips: undefined, tracks: undefined, fresh: undefined, track: undefined };
  #seenSelection: ReadonlySet<string> = NOTHING;
  #store: unknown;

  constructor(options: {
    readonly session: Pick<ProjectSession, "store" | "subscribe">;
    readonly timeline: TimelineEditor;
    readonly run: RunWithFonts;
    readonly messages: CaptionMessages;
  }) {
    this.#session = options.session;
    this.#timeline = options.timeline;
    this.#runCalls = options.run;
    this.#messages = options.messages;
    this.#timeline.subscribe(() => this.#refresh());
    this.#session.subscribe(() => this.#refresh());
    this.#refresh();
  }

  subscribe = this.#emitter.subscribe;
  getSnapshot = (): CaptionSnapshot => this.#snapshot;
  /** Hears of every character, which the list as a whole does not have to. */
  subscribeTyped = this.#typed.subscribe;

  /** What people are typing into a caption of the project, to show it before it is written. */
  get typed():
    { readonly clip: string; readonly text: string; readonly second: string } | undefined {
    const draft = this.#draft;
    if (!draft || this.#fresh.some(({ id }) => id === draft.id)) return undefined;
    return { clip: draft.id, text: draft.text, second: draft.second };
  }

  /** What a row says, with what people are typing in it. */
  textsOf = (row: CaptionRow): CaptionTexts => (this.#draft?.id === row.id ? this.#draft : row);

  /** Whether people typed something that is not in the project yet. */
  get isTyping(): boolean {
    return this.#draft !== undefined && !saysSame(this.#draft, this.#draft.base);
  }

  /** A new one that is on its way into the project, as while its font comes: nothing changes it. */
  isGoing = (id: string): boolean => this.#fresh.some((row) => row.id === id && row.going);

  /** What tells a row from the others on the page: the same before and after it is in the project. */
  keyOf = (id: string): string => this.#keys.get(id) ?? id;

  get #timelineId(): string | undefined {
    return this.#timeline.model?.id;
  }

  /** The moment of the playhead. */
  get #now(): Rational {
    const { model, frame } = this.#timeline;
    return model ? frameTime(frame, model.rate) : fromSeconds(0);
  }

  /** The caption that shows where the playhead is. */
  get current(): string | undefined {
    return rowAt(this.#snapshot.rows, this.#now)?.id;
  }

  /* What is shown. */

  #refresh(): void {
    const { store } = this.#session;
    if (store !== this.#store) {
      this.#store = store;
      this.#forget();
    }
    const { model, selection } = this.#timeline.getSnapshot();
    const timeline = store && model ? store.getState().timelines[model.id] : undefined;
    const all = captionTracksOf(timeline);
    if (selection !== this.#seenSelection) {
      this.#seenSelection = selection;
      this.#followSelection(selection, timeline?.clips, all);
    }
    const track = (all.find(({ id }) => id === this.#track) ?? all.at(-1))?.id;
    const seen: Seen = {
      fresh: this.#fresh,
      track,
      clips: timeline?.clips,
      tracks: timeline?.tracks,
    };
    const isSame =
      seen.clips === this.#seen.clips &&
      seen.fresh === this.#seen.fresh &&
      seen.track === this.#seen.track &&
      seen.tracks === this.#seen.tracks;
    let { rows, tracks } = this.#snapshot;
    if (!isSame) {
      this.#seen = seen;
      rows = rowsOf(timeline, track, this.#fresh);
      tracks = all.map(({ id, name }) => ({ id, name }));
      this.#keepDraft(rows);
      this.#keepActive(rows);
    }
    const listed = new Set(rows.filter(({ id }) => selection.has(id)).map(({ id }) => id));
    const before = this.#snapshot;
    const same =
      listed.size === before.selection.size && [...listed].every((id) => before.selection.has(id));
    const bilingual = this.#bilingual ?? rows.some(({ second }) => second !== "");
    this.#snapshot = {
      tracks,
      track,
      locked: all.find(({ id }) => id === track)?.locked === true,
      rows,
      bilingual,
      selection: same ? before.selection : listed,
      active: this.#active,
      goal: this.#goal,
      finding: this.#found(rows, bilingual),
    };
    const now = this.#snapshot;
    const isNews = (Object.keys(now) as (keyof CaptionSnapshot)[]).some(
      (key) => now[key] !== before[key],
    );
    if (isNews) this.#emitter.emit();
    else this.#snapshot = before;
  }

  #forget(): void {
    this.#track = undefined;
    this.#bilingual = undefined;
    this.#draft = undefined;
    this.#fresh = [];
    this.#active = undefined;
    this.#goal = undefined;
    this.#finding = undefined;
    this.#keys.clear();
  }

  /** Captions people select on the timeline are the ones the list shows. */
  #followSelection(
    selection: ReadonlySet<string>,
    clips: Readonly<Record<string, { readonly track: string }>> | undefined,
    tracks: readonly { readonly id: string }[],
  ): void {
    if (!clips) return;
    const on = [...selection].flatMap((id) => {
      const track = clips[id]?.track;
      return tracks.some((one) => one.id === track) ? [{ id, track }] : [];
    });
    const [first] = on;
    if (!first) return;
    if (!on.some(({ track }) => track === this.#snapshot.track)) this.#track = first.track;
    if (this.#active !== undefined && selection.has(this.#active)) return;
    this.#active = first.id;
    this.#anchor = first.id;
    this.#goal = { id: first.id, serial: (this.#serial += 1) };
  }

  #found(rows: readonly CaptionRow[], bilingual: boolean): FindState | undefined {
    const finding = this.#finding;
    if (!finding) return undefined;
    const before = this.#snapshot.finding;
    const isSame =
      before?.find === finding.find &&
      rows === this.#snapshot.rows &&
      bilingual === this.#snapshot.bilingual;
    const fields: readonly Field[] = bilingual ? ["text", "second"] : ["text"];
    const matches = isSame ? before.matches : matchesOf(rows, finding.find, fields);
    if (finding.at !== undefined && finding.at >= matches.length)
      finding.at = matches.length > 0 ? 0 : undefined;
    if (isSame && before.by === finding.by && before.at === finding.at) return before;
    return { find: finding.find, by: finding.by, matches, at: finding.at };
  }

  /** The caption people type in went: what they typed stays theirs to put back. */
  #keepDraft(rows: readonly CaptionRow[]): void {
    const draft = this.#draft;
    if (!draft || rows.some(({ id }) => id === draft.id)) return;
    const { store } = this.#session;
    const id = this.#timelineId;
    const clip = id === undefined ? undefined : store?.getState().timelines[id]?.clips[draft.id];
    // On a track that is not shown it is there still.
    if (clip) return;
    this.#draft = undefined;
    if (saysSame(draft, draft.base) || isBlank(draft)) return;
    const was = this.#snapshot.rows.find((row) => row.id === draft.id);
    this.#tellRemoved(draft, was && { from: was.start, to: was.end });
  }

  #tellRemoved(texts: CaptionTexts, span: Span | undefined): void {
    this.#messages.removedMeanwhile(texts.text || texts.second, () => {
      void this.#run(() => {
        const { rows } = this.#snapshot;
        const place = placeFor(rows, span?.from ?? this.#now);
        return [this.#adding([{ ...texts, ...place }])];
      });
    });
  }

  /** Where people are goes to a neighbour when the row they are on goes away. */
  #keepActive(rows: readonly CaptionRow[]): void {
    if (this.#active === undefined) return;
    const at = rows.findIndex(({ id }) => id === this.#active);
    if (at >= 0) this.#activeAt = at;
    else this.#active = rows[Math.min(this.#activeAt, rows.length - 1)]?.id;
  }

  /* Writing. */

  #run(make: () => readonly CommandCall[] | undefined): Promise<CommandResult | undefined> {
    const start = async () => {
      const { store } = this.#session;
      const calls = make();
      if (!store || !calls || calls.length === 0) return undefined;
      const result = await this.#runCalls(store, calls);
      if (result && !result.ok) this.#messages.commandFailed(result.error);
      return result;
    };
    // At once when nothing is on its way, for a page that is about to go.
    const going = this.#going ? this.#going.then(start) : start();
    const rest: Promise<unknown> = going
      .catch(() => {})
      .then(() => {
        if (this.#going === rest) this.#going = undefined;
      });
    this.#going = rest;
    return going;
  }

  #adding(items: readonly (CaptionTexts & Span)[]): CommandCall {
    const { track } = this.#snapshot;
    return {
      type: "caption.add",
      params: {
        timeline: this.#timelineId,
        ...(track !== undefined && { track }),
        items: items.map(({ from, to, text, second }) => ({
          start: formatTime(from),
          end: formatTime(to),
          text,
          ...(second.trim() !== "" && { second }),
        })),
      },
    };
  }

  #updating(items: readonly object[]): CommandCall {
    return { type: "caption.update", params: { timeline: this.#timelineId, items } };
  }

  #rowOf(id: string | undefined): CaptionRow | undefined {
    return id === undefined ? undefined : this.#snapshot.rows.find((row) => row.id === id);
  }

  /** What people typed in a row, as they type it. `undone` when the browser took it back. */
  type(id: string, field: Field, text: string, undone = false): void {
    const row = this.#rowOf(id);
    if (!row || this.#snapshot.locked || row.linked || this.isGoing(id)) return;
    if (this.#draft && this.#draft.id !== id) this.commit();
    const { text: said, second } = row;
    const before = this.#draft ?? { id, text: said, second, base: { text: said, second } };
    this.#draft = { ...before, [field]: text, undone };
    this.#typed.emit();
  }

  /** Whether taking back is still the browser's: of characters, not of steps in the project. */
  takesBackTyping(direction: "undo" | "redo"): boolean {
    return this.isTyping || (direction === "redo" && this.#draft?.undone === true);
  }

  /** Takes what people typed in a row that is in the project, as the operations that write it. */
  #takeDraft(id: string): readonly CommandCall[] {
    const draft = this.#draft;
    if (!draft || draft.id !== id) return [];
    this.#draft = undefined;
    const now = this.#rowOf(id);
    if (!now) return [];
    const changes: { text?: string; second?: string } = {};
    for (const field of ["text", "second"] as const) {
      const mine = draft[field];
      if (mine === draft.base[field] || mine === now[field]) continue;
      changes[field] = mine;
      const other = now[field];
      if (other === draft.base[field]) continue;
      this.#messages.changedMeanwhile(other, () => {
        void this.#run(() => [this.#updating([{ id, [field]: other }])]);
      });
    }
    return Object.keys(changes).length === 0 ? [] : [this.#updating([{ id, ...changes }])];
  }

  /**
   * Writes what people typed. As they leave a row, one with nothing left in it goes, a new one too;
   * while they stay, as when the window goes behind another, those wait. `row` is the only one they
   * leave, where it is not all of them.
   */
  commit({
    leaving = true,
    row: left,
  }: { readonly leaving?: boolean; readonly row?: string } = {}): void {
    const draft = this.#draft;
    const fresh = this.#fresh.filter(({ going }) => !going);
    for (const row of fresh) {
      const texts = draft?.id === row.id ? draft : row;
      if (!isBlank(texts)) this.#send(row, texts);
      else if (leaving && (left ?? row.id) === row.id) this.#drop(row.id);
    }
    if (!this.#draft || this.#draft.id !== draft?.id) return;
    if (isBlank(draft)) {
      if (!leaving) return;
      this.#draft = undefined;
      if (isBlank(draft.base)) return;
      void this.#run(() => [this.#removing([draft.id])]);
      return;
    }
    const calls = this.#takeDraft(draft.id);
    if (calls.length > 0) void this.#write(draft, calls);
    else this.#typed.emit();
  }

  /** Writes a text; one that could not be written is still there to be written. */
  async #write(draft: Draft, calls: readonly CommandCall[]): Promise<CommandResult | undefined> {
    const result = await this.#run(() => calls);
    if (result && !result.ok && !this.#draft && this.#rowOf(draft.id)) {
      this.#draft = draft;
      this.#typed.emit();
    }
    return result;
  }

  #setFresh(fresh: readonly Fresh[]): void {
    this.#fresh = fresh;
    this.#refresh();
  }

  #drop(id: string): void {
    if (this.#draft?.id === id) this.#draft = undefined;
    this.#setFresh(this.#fresh.filter((row) => row.id !== id));
  }

  /** Puts a new caption into the project, or in two parts where Enter cut it. */
  #send(row: Fresh, texts: CaptionTexts, cut?: number): Promise<void> {
    if (this.#draft?.id === row.id) this.#draft = undefined;
    const { text, second } = texts;
    const going = { ...row, text, second, going: true };
    this.#setFresh(this.#fresh.map((one) => (one.id === row.id ? going : one)));
    const written = this.#run(() => {
      const others = this.#snapshot.rows.filter(({ fresh }) => !fresh);
      const isFree = others.every(
        ({ start, end }) => compare(end, row.start) <= 0 || compare(start, row.end) >= 0,
      );
      const span = isFree ? { from: row.start, to: row.end } : placeFor(others, row.start);
      if (cut === undefined) return [this.#adding([{ text, second, ...span }])];
      const share = Math.min(0.9, Math.max(0.1, shareBefore(text, cut)));
      const length = subtract(span.to, span.from);
      const middle = add(span.from, multiply(length, fromSeconds(share)));
      return [
        this.#adding([
          { text: text.slice(0, cut).trim(), second, from: span.from, to: middle },
          { text: text.slice(cut).trim(), second: "", from: middle, to: span.to },
        ]),
      ];
    });
    return written.then((result) => {
      if (!result?.ok) {
        // Still to be written: it is a row people can type in again.
        this.#setFresh(
          this.#fresh.map((one) => (one.id === row.id ? { ...row, text, second } : one)),
        );
        return;
      }
      const [first, other] = (result.results[0] as { readonly ids: readonly string[] }).ids;
      if (first !== undefined) this.#keys.set(first, this.keyOf(row.id));
      if (this.#active === row.id) this.#active = cut === undefined ? first : other;
      this.#setFresh(this.#fresh.filter(({ id }) => id !== row.id));
      if (cut !== undefined && other !== undefined) this.#go(other, "text", "start");
    });
  }

  /* Where people are. */

  #go(id: string, field: Goal["field"], caret?: Caret): void {
    this.#goal = {
      id,
      serial: (this.#serial += 1),
      ...(field && { field }),
      ...(caret !== undefined && { caret }),
    };
    this.#refresh();
  }

  /** The list went where it was asked to. */
  reached(goal: Goal): void {
    if (this.#goal?.serial !== goal.serial) return;
    this.#goal = undefined;
    this.#refresh();
  }

  /**
   * People got to a row, with the mouse or the keyboard: its caption is selected, and the playhead
   * is where it shows. Going on with the keyboard while it plays leaves the playhead alone.
   */
  enter(id: string, byPointer: boolean): void {
    const row = this.#rowOf(id);
    if (!row) return;
    this.#active = id;
    this.#anchor = id;
    const { selection, playing } = this.#timeline.getSnapshot();
    if (row.fresh) this.#timeline.clearSelection();
    else if (selection.size !== 1 || !selection.has(id)) this.#timeline.selectClips([id]);
    if (byPointer || !playing) this.#show(row);
    this.#refresh();
  }

  #show(row: CaptionRow): void {
    const { model, frame } = this.#timeline;
    if (!model) return;
    const now = frameTime(frame, model.rate);
    if (compare(now, row.start) >= 0 && compare(now, row.end) < 0) return;
    this.#timeline.goTo(firstFrameOf(row.start, model.rate));
  }

  /** Selects rows as lists do: one, one more or one less, or all up to it. */
  select(id: string, how: "only" | "toggle" | "range"): void {
    this.commit();
    const { rows, selection } = this.#snapshot;
    const isThere = (row: CaptionRow) => !row.fresh;
    if (how === "range" && this.#anchor !== undefined) {
      const [a, b] = [this.#anchor, id].map((one) => rows.findIndex((row) => row.id === one));
      if (a !== undefined && b !== undefined && a >= 0 && b >= 0) {
        const part = rows.slice(Math.min(a, b), Math.max(a, b) + 1).filter(isThere);
        this.#active = id;
        this.#timeline.selectClips(part.map((row) => row.id));
        this.#refresh();
        return;
      }
    }
    this.#active = id;
    this.#anchor = id;
    if (how === "toggle") {
      const next = new Set(selection);
      if (!next.delete(id)) next.add(id);
      this.#timeline.selectClips(next);
      this.#refresh();
    } else this.enter(id, true);
  }

  selectAll(): void {
    this.commit();
    this.#timeline.selectClips(
      this.#snapshot.rows.filter(({ fresh }) => !fresh).map(({ id }) => id),
    );
  }

  /** To the next row or the one before: with a field into its text, else onto the row itself. */
  step(id: string, by: 1 | -1, field: Field | "row", caret?: Caret): boolean {
    const { rows } = this.#snapshot;
    const next = rows[rows.findIndex((row) => row.id === id) + by];
    if (!next) return false;
    this.#go(next.id, field, caret);
    return true;
  }

  /** To a row, or into one of its texts. */
  goTo(id: string, field: Field | "row", caret?: Caret): void {
    this.#go(id, field, caret);
  }

  /** Selects up to a row with the keyboard, which goes there. */
  extend(id: string): void {
    this.select(id, "range");
    this.#go(id, "row");
  }

  /** Into a caption from somewhere else, such as a double click on the timeline. */
  open(id: string, caret: Caret = "all"): void {
    this.commit();
    const timeline = this.#timelineId;
    const clip =
      timeline === undefined
        ? undefined
        : this.#session.store?.getState().timelines[timeline]?.clips[id];
    if (clip) this.#track = clip.track;
    this.#active = id;
    this.#refresh();
    const row = this.#rowOf(id);
    // What people are about to change is what they want to see.
    if (row && !this.#timeline.getSnapshot().playing) this.#show(row);
    this.#go(id, this.#snapshot.locked ? undefined : "text", caret);
  }

  showTrack(id: string): void {
    this.commit();
    this.#track = id;
    this.#refresh();
  }

  setBilingual(on: boolean): void {
    this.commit();
    this.#bilingual = on;
    this.#refresh();
  }

  unlock(): void {
    const { track } = this.#snapshot;
    if (track !== undefined) this.#timeline.updateTrack(track, { locked: false });
  }

  /* New ones, and one out of two. */

  /** A new caption at the playhead, or at a moment of a track, to type in right away. */
  add(at?: Rational, track?: string): void {
    this.commit();
    if (track !== undefined) this.#track = track;
    this.#refresh();
    if (this.#snapshot.locked || !this.#timeline.model) return;
    this.#insert(placeFor(this.#snapshot.rows, at ?? this.#now));
  }

  addAfter(id: string): void {
    this.commit();
    const row = this.#rowOf(id);
    if (row && !this.#snapshot.locked) this.#insert(placeFor(this.#snapshot.rows, row.end));
  }

  #insert({ from, to }: Span): void {
    const id = `new-${(this.#names += 1)}`;
    const row: Fresh = {
      id,
      start: from,
      end: to,
      ...EMPTY,
      linked: false,
      fast: false,
      fresh: true,
      going: false,
    };
    this.#active = id;
    this.#fresh = [...this.#fresh, row];
    this.#go(id, "text", "start");
  }

  /**
   * Enter: at the end of a caption on to the next one, or to a new one after the last; in the
   * middle of what it says it is cut there.
   */
  next(id: string, field: Field, caret: number): void {
    const { rows, locked } = this.#snapshot;
    const at = rows.findIndex((row) => row.id === id);
    const row = rows[at];
    if (!row) return;
    const texts = this.textsOf(row);
    const { text } = texts;
    const cuts = text.slice(0, caret).trim() !== "" && text.slice(caret).trim() !== "";
    if (field === "text" && cuts && !locked && !row.linked) {
      this.#split(row, texts, caret);
      return;
    }
    const after = rows[at + 1];
    if (after) this.#go(after.id, field, "end");
    // Nothing typed yet: there is no need for one more.
    else if (!locked && !isBlank(texts)) {
      this.commit();
      this.#insert(placeFor(this.#snapshot.rows, row.end));
    }
  }

  #split(row: CaptionRow, texts: CaptionTexts, caret: number): void {
    const fresh = this.#fresh.find(({ id }) => id === row.id);
    if (fresh) {
      void this.#send(fresh, texts, caret);
      return;
    }
    const params = { timeline: this.#timelineId, clip: row.id, after: texts.text.slice(0, caret) };
    this.#together(row.id, [{ type: "caption.split", params }], (result) => {
      const { id } = result as { readonly id: string };
      this.#go(id, "text", "start");
    });
  }

  /** Runs operations in one step with what people typed in a row, and hands on the last result. */
  #together(id: string, calls: readonly CommandCall[], done: (result: unknown) => void): void {
    const draft = this.#draft;
    const first = this.#takeDraft(id);
    void this.#run(() => [...first, ...calls]).then((result) => {
      if (result?.ok) done(result.results.at(-1));
      else if (draft && !this.#draft) {
        this.#draft = draft;
        this.#typed.emit();
      }
    });
  }

  /** Backspace at the start: goes together with the one before; Delete at the end is the same. */
  mergeWith(id: string, by: 1 | -1): boolean {
    const { rows, locked } = this.#snapshot;
    const at = rows.findIndex((row) => row.id === id);
    const [first, last] = by < 0 ? [rows[at - 1], rows[at]] : [rows[at], rows[at + 1]];
    if (locked || !first || !last || first.linked || last.linked) return false;
    const [before, after] = [this.textsOf(first), this.textsOf(last)];
    const text = joinTexts(before.text, after.text);
    const said = after.text.trim();
    const caret = said !== "" && text.endsWith(said) ? text.length - said.length : text.length;
    const goTo = (one: string) => this.#go(one, "text", caret);
    const fresh = this.#fresh.find((row) => row.id === first.id || row.id === last.id);
    if (!fresh) {
      const params = { timeline: this.#timelineId, clips: [first.id, last.id] };
      this.#together(id, [{ type: "caption.merge", params }], () => goTo(first.id));
      return true;
    }
    // One that is not in the project yet: what it says goes to the other one.
    const [kept, gone] = fresh.id === last.id ? [first, last] : [last, first];
    if (fresh.going || kept.fresh) return false;
    const said2 = this.textsOf(gone);
    this.#drop(gone.id);
    if (!isBlank(said2)) {
      const second = joinTexts(before.second, after.second);
      const edges = gone === last ? { end: last.end } : { start: first.start };
      const time = Object.fromEntries(
        Object.entries(edges).map(([key, moment]) => [key, formatTime(moment)]),
      );
      void this.#run(() => [this.#updating([{ id: kept.id, text, second, ...time }])]);
    }
    goTo(kept.id);
    return true;
  }

  /* Several at once. */

  /** The selected rows, in their order. */
  get #selected(): readonly CaptionRow[] {
    const { rows, selection } = this.#snapshot;
    return rows.filter(({ id }) => selection.has(id));
  }

  /** Whether the selected ones follow each other without another in between. */
  get canMerge(): boolean {
    const rows = this.#selected;
    const [first, last] = [rows[0], rows.at(-1)];
    return (
      !this.#snapshot.locked &&
      first !== undefined &&
      last !== undefined &&
      rows.length > 1 &&
      rows.every(({ linked }) => !linked) &&
      last.number - first.number === rows.length - 1
    );
  }

  /** The captions of the track that are there at some time of a stretch. */
  within({ from, to }: Span): readonly CaptionRow[] {
    return this.#snapshot.rows.filter(
      ({ fresh, start, end }) => !fresh && compare(start, to) < 0 && compare(end, from) > 0,
    );
  }

  mergeSelected(): void {
    if (!this.canMerge) return;
    const clips = this.#selected.map(({ id }) => id);
    const params = { timeline: this.#timelineId, clips };
    void this.#run(() => [{ type: "caption.merge", params }]).then((result) => {
      if (result?.ok && clips[0] !== undefined) this.#timeline.selectClips([clips[0]]);
    });
  }

  #removing(clips: readonly string[]): CommandCall {
    return { type: "clip.remove", params: { timeline: this.#timelineId, clips } };
  }

  /** Deletes the selected rows, and goes on with the one after them. */
  removeSelected(): void {
    const { rows, locked } = this.#snapshot;
    const gone = this.#selected;
    const [first] = gone;
    if (locked || !first) return;
    const left = rows.filter(({ id }) => !gone.some((row) => row.id === id));
    const next = left.find(({ number }) => number > first.number) ?? left.at(-1);
    void this.#run(() => [this.#removing(gone.map(({ id }) => id))]);
    if (next) {
      this.#go(next.id, "row");
    }
  }

  /** Gives the selected captions a look, or all that have none of their own. */
  setStyle(style: string, scope: "track" | "selected"): void {
    const { track, locked } = this.#snapshot;
    if (locked || track === undefined) return;
    this.commit();
    const clips = this.#selected.map(({ id }) => id);
    const timeline = this.#timelineId;
    const params = scope === "track" ? { timeline, track, style } : { timeline, clips, style };
    void this.#run(() => [{ type: "text.style", params }]);
  }

  /** Whether any of the selected ones has a look of its own. */
  get canClearStyle(): boolean {
    return !this.#snapshot.locked && this.#selected.some(({ styled }) => styled);
  }

  /** Has the selected ones look as their track does. */
  clearStyle(): void {
    const { locked } = this.#snapshot;
    const id = this.#timelineId;
    const clips = id === undefined ? {} : this.#session.store?.getState().timelines[id]?.clips;
    if (locked || !clips) return;
    const edits = this.#selected.flatMap((row) =>
      ownLookOf(clips[row.id]).map((path) => ({ owner: { clip: row.id }, path, op: "clear" })),
    );
    if (edits.length === 0) return;
    void this.#run(() => [{ type: "property.edit", params: { timeline: id, edits } }]);
  }

  /** Moves captions in time, by so much. */
  shift(by: Rational, scope: ShiftScope): void {
    const { track, rows, locked } = this.#snapshot;
    if (locked || track === undefined) return;
    this.commit();
    const timeline = this.#timelineId;
    const distance = formatTime(by);
    const selected = this.#selected;
    const [first, last] = [selected[0], selected.at(-1)];
    if (scope === "selected" && first && last) {
      const follow = last.number - first.number === selected.length - 1;
      if (!follow) {
        const items = selected.map(({ id, start, end }) => ({
          id,
          start: formatTime(add(start, by)),
          end: formatTime(add(end, by)),
        }));
        void this.#run(() => [this.#updating(items)]);
        return;
      }
      const after = rows.find(({ number }) => number === last.number + 1);
      const range = {
        from: formatTime(first.start),
        ...(after && { to: formatTime(after.start) }),
      };
      const params = { timeline, track, by: distance, ...range };
      void this.#run(() => [{ type: "caption.shift", params }]);
      return;
    }
    const from = rowAt(rows, this.#now)?.start ?? this.#now;
    const range = scope === "after" ? { from: formatTime(from) } : {};
    void this.#run(() => [
      { type: "caption.shift", params: { timeline, track, by: distance, ...range } },
    ]);
  }

  /** How far it is from the first of them to the playhead. */
  distanceToPlayhead(scope: ShiftScope): Rational | undefined {
    const { rows } = this.#snapshot;
    const now = this.#now;
    const [first] =
      scope === "selected"
        ? this.#selected
        : scope === "all"
          ? rows
          : rows.filter(({ start }) => compare(start, now) >= 0);
    return first && subtract(now, first.start);
  }

  /** Changes when a caption comes or goes, by the frames people see. */
  setTimes(id: string, edges: { readonly start?: number; readonly end?: number }): void {
    const { model } = this.#timeline;
    const row = this.#rowOf(id);
    if (!model || !row || this.#snapshot.locked) return;
    const start = edges.start === undefined ? row.start : frameTime(edges.start, model.rate);
    const end = edges.end === undefined ? row.end : frameTime(edges.end, model.rate);
    if (compare(end, start) <= 0) return;
    const fresh = this.#fresh.find((one) => one.id === id);
    if (fresh) {
      this.#setFresh(this.#fresh.map((one) => (one.id === id ? { ...one, start, end } : one)));
      return;
    }
    const times = {
      ...(edges.start !== undefined && { start: formatTime(start) }),
      ...(edges.end !== undefined && { end: formatTime(end) }),
    };
    const calls = this.#takeDraft(id);
    void this.#run(() => [...calls, this.#updating([{ id, ...times }])]);
  }

  /** How far the edges of a caption can go, in frames: up to those next to it. */
  roomOf(id: string): { readonly from: number; readonly to: number } | undefined {
    const { model } = this.#timeline;
    const { rows } = this.#snapshot;
    const at = rows.findIndex((row) => row.id === id);
    if (!model || at < 0) return undefined;
    const [before, after] = [rows[at - 1], rows[at + 1]];
    return {
      from: before ? firstFrameOf(before.end, model.rate) : 0,
      to: after ? Math.max(1, firstFrameOf(after.start, model.rate)) : Number.MAX_SAFE_INTEGER,
    };
  }

  /* Finding and replacing. */

  startFinding(find?: string): void {
    this.commit();
    const before = this.#finding;
    this.#finding = {
      find: find || (before?.find ?? this.#lastFind.find),
      by: before?.by ?? this.#lastFind.by,
      at: before?.at,
    };
    this.#refresh();
  }

  #lastFind = { find: "", by: "" };

  stopFinding(): void {
    if (!this.#finding) return;
    const { find, by } = this.#finding;
    this.#lastFind = { find, by };
    this.#finding = undefined;
    this.#refresh();
  }

  setFind(find: string): void {
    if (!this.#finding) return;
    this.#finding = { ...this.#finding, find, at: undefined };
    this.#refresh();
    // The first one from where people are, as every editor goes there while they type.
    const from = this.#rowOf(this.#active)?.number ?? 1;
    const { matches } = this.#snapshot.finding ?? { matches: [] };
    if (matches.length === 0) return;
    const numbers = new Map(this.#snapshot.rows.map(({ id, number }) => [id, number]));
    const at = matches.findIndex(({ id }) => (numbers.get(id) ?? 0) >= from);
    this.#goToMatch(Math.max(at, 0));
  }

  setBy(by: string): void {
    if (!this.#finding) return;
    this.#finding = { ...this.#finding, by };
    this.#refresh();
  }

  #goToMatch(at: number): void {
    const { finding } = this.#snapshot;
    const match = finding?.matches[at];
    if (!match || !this.#finding) return;
    this.#finding = { ...this.#finding, at };
    this.enter(match.id, true);
    this.#go(match.id, undefined);
  }

  stepMatch(by: 1 | -1): void {
    const { finding } = this.#snapshot;
    const count = finding?.matches.length ?? 0;
    if (!finding || count === 0) return;
    const from = finding.at ?? (by > 0 ? -1 : 0);
    this.#goToMatch((from + by + count) % count);
  }

  /** Puts the other text in place of the one people are at, and goes on to the next. */
  replaceOne(): void {
    const { finding, locked } = this.#snapshot;
    if (!finding || locked) return;
    const match = finding.at === undefined ? undefined : finding.matches[finding.at];
    const row = this.#rowOf(match?.id);
    if (!match || !row) {
      this.stepMatch(1);
      return;
    }
    const said = row[match.field];
    const text = said.slice(0, match.from) + finding.by + said.slice(match.to);
    const place = match.from + finding.by.length;
    void this.#run(() => [this.#updating([{ id: row.id, [match.field]: text }])]).then((result) => {
      const { finding: now, rows } = this.#snapshot;
      if (!result?.ok || !now) return;
      const number = (id: string) => rows.findIndex((one) => one.id === id);
      const order = ({ id, field, from }: Match) =>
        [number(id), field === "text" ? 0 : 1, from] as const;
      const here = [number(row.id), match.field === "text" ? 0 : 1, place] as const;
      const after = now.matches.findIndex((one) => {
        const its = order(one);
        for (const [index, value] of its.entries()) {
          if (value !== here[index]) return value > (here[index] as number);
        }
        return true;
      });
      if (now.matches.length > 0) this.#goToMatch(Math.max(after, 0));
    });
  }

  /** Resolves to how many places it was. */
  async replaceAll(): Promise<number> {
    const { finding, track, bilingual, locked } = this.#snapshot;
    if (!finding || finding.matches.length === 0 || locked || track === undefined) return 0;
    const { find, by, matches } = finding;
    const result = await this.#run(() => [
      {
        type: "caption.replace",
        params: {
          timeline: this.#timelineId,
          find,
          with: by,
          track,
          ...(!bilingual && { in: "text" }),
        },
      },
    ]);
    return result?.ok ? matches.length : 0;
  }
}
