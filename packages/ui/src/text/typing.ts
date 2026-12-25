import {
  clipEnd,
  clipFileOf,
  clipOffset,
  clipStart,
  deepEqual,
  emphasizedIn,
  entryOf,
  fontsLackedBy,
  mergeText,
  textContentOf,
  wordsAfter,
  wordsSpread,
  type ClipState,
  type CommandCall,
  type CommandFailure,
  type CommandResult,
  type ObjectRef,
  type ProjectState,
  type ProjectStore,
  type TextContent,
  type TrackState,
} from "@animaquill/core";
import type { CatalogFont } from "@animaquill/fonts";
import type { WindowMemory } from "@animaquill/host";
import {
  add,
  formatTime,
  isAnimation,
  newId,
  subtract,
  toSeconds,
  type PropertyValue,
} from "@animaquill/schema";
import { clampedFrame } from "../properties/inspect.ts";
import { frameTime } from "../timeline/frames.ts";
import type { TimelineModel } from "../timeline/model.ts";
import { Emitter } from "../workbench/emitter.ts";
import type { TextSpot } from "./caret.ts";
import { NOTHING_TYPED, type Typed, type TypedTexts } from "./typed.ts";

/** What a text says, with an empty second one for none. */
export interface Words {
  readonly text: string;
  readonly second: string;
  readonly emphasis: readonly string[];
}

/** A clip and what people have it say meanwhile. */
export type ElsewhereTyped = Pick<Words, "text" | "second"> & { readonly clip: string };

/** One of the two texts of a clip. */
type Field = "text" | "second";

const FIELDS = ["text", "second"] as const;

export interface TypingState extends Words {
  readonly clip: string;
  /** People type in a field beside the picture, which only shows it: that field has the keyboard. */
  readonly beside: boolean;
  /** Whether it is a caption, where Enter is the end of it. */
  readonly caption: boolean;
  /** Which of the texts the caret is in, and what is chosen there: from `anchor` to `head`. */
  readonly field: Field;
  readonly anchor: number;
  readonly head: number;
  /** See `TextSpot.upstream`, about `head`. */
  readonly upstream: boolean;
  /** What the input method has not made up its mind about yet. */
  readonly composing: { readonly from: number; readonly to: number } | undefined;
  /**
   * Somebody else changed the same words meanwhile: what they say now. People choose, and nothing is
   * written before that.
   */
  readonly clash: string | undefined;
}

/** What of a text people change with it: the words, and its colors by their property. */
type Values = ReadonlyMap<string, PropertyValue | undefined>;

interface Step extends Words {
  readonly field: Field;
  readonly anchor: number;
  readonly head: number;
  readonly values: Values;
}

interface Now {
  readonly state: TypingState;
  readonly timeline: string;
  readonly values: Values;
  /** What the project had when they started, or last took over what it has. */
  readonly base: Words;
  /** The clip and its track as they were last, should somebody take them away. */
  readonly last: { readonly clip: ClipState; readonly track: TrackState };
  /** The source of a text that is new, which only stands in for what people type. */
  readonly standIn?: TextSource | undefined;
}

export type TypingStart = { readonly select: "all" | "end" } | { readonly at: TextSpot };

/** What people can still have of what they typed; both take the message away. */
interface AsideAnswers {
  readonly use: () => void;
  /** They closed the message, and do not want it. */
  readonly drop: () => void;
}

export interface TypingMessages {
  failed(failure: CommandFailure): void;
  /**
   * The text went away while people typed in it; `use` puts it back with what they typed. Gives
   * what takes the message away.
   */
  gone(answers: AsideAnswers): () => void;
  /** Somebody else changed the same words, and theirs are what stayed: `use` puts `mine` there. */
  aside(mine: string, answers: AsideAnswers): () => void;
}

export interface TypingSources {
  readonly session: {
    readonly store: ProjectStore | undefined;
    getSnapshot(): { readonly key?: string | undefined };
    subscribe(listener: () => void): () => void;
  };
  readonly timeline: {
    readonly model: TimelineModel | undefined;
    readonly shownFrame: number;
    getSnapshot(): { readonly playing: boolean; readonly selection: ReadonlySet<string> };
    pause(): void;
    seek(frame: number): void;
    selectOnly(clip: string): void;
    subscribe(listener: () => void): () => void;
    subscribeView(listener: () => void): () => void;
  };
  /** Whether people look at how it was before what they try, where nothing changes. */
  readonly comparing: () => boolean;
  /** Runs commands as one step with the fonts they need, see `runWithFonts`. */
  readonly run: (
    store: ProjectStore,
    calls: readonly CommandCall[],
    /** Those that come along in any case, for a text that was put there without its font. */
    fonts?: readonly CatalogFont[],
  ) => Promise<CommandResult | undefined>;
  /** Where the picture is, so that people see what they type. */
  readonly show: () => void;
  readonly memory: WindowMemory;
  readonly messages: TypingMessages;
  readonly now?: () => number;
}

/** Keys that come one after another faster than this are one step of the undo while typing. */
const PAUSE_MS = 1000;
const MOST_STEPS = 200;
const MEMORY = "text-typing";
/** What was typed and did not go into the project, until people say what becomes of it. */
const ASIDE_MEMORY = "text-aside";
/** The most characters of it that a message has. */
const MOST_SAID = 40;
const NO_VALUES: Values = new Map();
const NOBODY: readonly ObjectRef[] = [];

/** One kind of new line, as fields of text have it. */
const plain = (text: string) => text.replaceAll(/\r\n?/gu, "\n");

export function wordsOf(state: ProjectState, clip: ClipState): Words {
  const { text, second = "", emphasis = [] } = textContentOf(state, clip);
  return { text: plain(text), second: plain(second), emphasis };
}

const sameWords = (a: Words, b: Words) =>
  a.text === b.text && a.second === b.second && deepEqual(a.emphasis, b.emphasis);

const onlyWords = ({ text, second, emphasis }: Words): Words => ({ text, second, emphasis });

/** What was added and taken away on both sides, for words that stand out. */
function mergeEmphasis(base: Words, ours: Words, theirs: Words): readonly string[] {
  const had = new Set(base.emphasis);
  const own = new Set(ours.emphasis);
  const kept = theirs.emphasis.filter((word) => own.has(word) || !had.has(word));
  const known = new Set(kept);
  return [...kept, ...ours.emphasis.filter((word) => !known.has(word) && !had.has(word))];
}

function mergeWords(base: Words, ours: Words, theirs: Words) {
  let clashes = false;
  const merged = { text: "", second: "" };
  for (const field of FIELDS) {
    const { text, conflicts } = mergeText(base[field], ours[field], theirs[field]);
    merged[field] = text;
    clashes ||= conflicts.length > 0;
  }
  return { words: { ...merged, emphasis: mergeEmphasis(base, ours, theirs) }, clashes };
}

type TextSource = Extract<ClipState["source"], { kind: "text" }>;
type TextClip = ClipState & { readonly source: TextSource };

/**
 * The words with moments of a text that says something else, see `wordsAfter`. What stands in for
 * what people are about to type was never said: the first they type gets all of the time.
 */
function momentsWith(
  state: ProjectState,
  clip: TextClip,
  text: string,
  standIn?: TextSource,
): TextSource["words"] {
  const { source } = clip;
  if (!source.words) return undefined;
  const { text: before } = wordsOf(state, clip);
  if (text === before) return source.words;
  const from = toSeconds(clipOffset(clip));
  const until = from + toSeconds(subtract(clipEnd(clip), clipStart(clip)));
  const words =
    standIn && deepEqual(standIn, source)
      ? wordsSpread(text, from, until)
      : wordsAfter(before, source.words, text, until, from);
  return words.length > 0 ? [...words] : undefined;
}

/**
 * The source of a text that says something else. A text that stays as it was stays a string of the
 * string table, where it is one.
 */
export function sourceWith(
  state: ProjectState,
  clip: TextClip,
  before: Words,
  words: Words,
  standIn?: TextSource,
): TextSource {
  const { source } = clip;
  const { text, second, emphasis: _emphasis, words: _words, ...rest } = source;
  const under = words.second === before.second ? second : words.second;
  const moments = momentsWith(state, clip, words.text, standIn);
  const stands = words.emphasis.filter(
    (word) => words.text.includes(word) || words.second.includes(word),
  );
  return {
    ...rest,
    text: words.text === before.text ? text : words.text,
    ...(words.second.trim() !== "" && under !== undefined && { second: under }),
    ...(stands.length > 0 && { emphasis: stands }),
    ...(moments && { words: moments }),
  };
}

interface Kept {
  readonly project: string;
  readonly timeline: string;
  readonly clip: ClipState;
  readonly track: TrackState;
  readonly base: Words;
  readonly own: Words;
  readonly values: readonly (readonly [string, PropertyValue | undefined])[];
}

interface Aside {
  readonly kept: Kept;
  /** Takes the message about it away; undefined while its project is not open. */
  close: (() => void) | undefined;
}

/** A clip as a text, where it is one. */
export const textOf = (clip: ClipState | undefined) =>
  clip?.source.kind === "text" ? (clip as TextClip) : undefined;

/**
 * Typing into a text right on the picture. What is typed is here and nowhere else until people are
 * done: then it goes into the project as one step. Others can change the project meanwhile. What
 * they do to the same text comes together with what is typed at the end, and where it does not,
 * people choose. When they go on with something else instead, the words in the project stay and
 * theirs wait in a message; those of a text that went away wait like that too. Nothing typed is ever
 * dropped without a word, also when the page reloads. No DOM: `TextTypingLayer` has the keyboard.
 */
export class TextTyping {
  readonly #sources: TypingSources;
  readonly #emitter = new Emitter();
  readonly #clock: () => number;
  #now: Now | undefined;
  #undo: Step[] = [];
  #redo: Step[] = [];
  /** What the last step is made of, and when it was added to: more of the same goes along. */
  #doing: { readonly kind: string; readonly at: number } | undefined;
  /** From when the input method starts until it is done, also as it takes a candidate. */
  #isComposing = false;
  /** What people try before they let go, such as a color under the pointer. */
  #trying: { readonly emphasis: readonly string[]; readonly values: Values } | undefined;
  /** Texts on their way into the project, which go on showing as typed until they are there. */
  readonly #going = new Map<string, Typed>();
  /** What people type into a text somewhere else, see `showTyped`. */
  #elsewhere: ElsewhereTyped | undefined;
  #waiting: Promise<unknown> = Promise.resolve();
  #asides: readonly Aside[] = [];
  #typed: TypedTexts = NOTHING_TYPED;
  #store: ProjectStore | undefined;
  #stopStore: (() => void) | undefined;
  readonly #stops: readonly (() => void)[];

  constructor(sources: TypingSources) {
    this.#sources = sources;
    this.#clock = sources.now ?? (() => performance.now());
    const { session, timeline } = sources;
    this.#stops = [
      session.subscribe(this.#followSession),
      timeline.subscribe(this.#followTimeline),
      timeline.subscribeView(this.#followTimeline),
    ];
    this.#followSession();
  }

  subscribe = this.#emitter.subscribe;

  /** What people type into right now; undefined while they do not. */
  getSnapshot = (): TypingState | undefined => this.#now?.state;

  /** The same, as a store for who only wants to know that. */
  readonly active = { subscribe: this.subscribe, getSnapshot: this.getSnapshot };

  /** What shows in place of the texts of the project, see `withTyped`. */
  getTyped = (): TypedTexts => this.#typed;

  /**
   * What people type into a text somewhere else, as in the list of captions, shows on the picture
   * and the timeline the same way. Who has it writes it. Nothing once they are done.
   */
  showTyped(typed: ElsewhereTyped | undefined): void {
    if (deepEqual(typed, this.#elsewhere)) return;
    this.#elsewhere = typed;
    this.#changed();
  }

  /** AI waits until people are done with a text. */
  get heldObjects(): readonly ObjectRef[] {
    const now = this.#now;
    return now ? [{ kind: "clip", id: now.state.clip, timeline: now.timeline }] : NOBODY;
  }

  dispose(): void {
    this.#stopStore?.();
    for (const stop of this.#stops) stop();
  }

  /* Starting and ending. */

  /** Whether people can type into a clip now. */
  canStart(clip: string): boolean {
    const { session, timeline, comparing } = this.#sources;
    const { model } = timeline;
    return (
      session.store !== undefined &&
      textOf(model?.boxes.get(clip)?.clip) !== undefined &&
      model?.rowOfClip.get(clip)?.track.locked !== true &&
      !comparing()
    );
  }

  /**
   * Types into the text of a clip, on the picture or in a field beside it; says whether it does. A
   * new one only says something for people to type over.
   */
  start(clip: string, how: TypingStart, { beside = false, isNew = false } = {}): boolean {
    if (this.#now?.state.clip === clip) {
      this.#update({ beside });
      this.#place(how);
      return true;
    }
    if (!this.canStart(clip) || !this.leave()) return false;
    const { session, timeline } = this.#sources;
    const { model } = timeline;
    const { store } = session;
    const state = model?.boxes.get(clip)?.clip;
    const row = model?.rowOfClip.get(clip);
    if (!store || !model || !state || !row) return false;
    timeline.pause();
    const { selection } = timeline.getSnapshot();
    if (selection.size !== 1 || !selection.has(clip)) timeline.selectOnly(clip);
    const frame = clampedFrame(state, model, timeline.shownFrame);
    if (frame !== timeline.shownFrame) timeline.seek(frame);
    this.#sources.show();
    const base = wordsOf(store.getState(), state);
    const standIn = isNew ? textOf(state)?.source : undefined;
    const { track } = row;
    this.#open({ timeline: model.id, clip: state, track, base, own: base, beside, standIn });
    this.#place(how);
    return true;
  }

  #open({
    timeline,
    clip,
    track,
    base,
    own,
    values = NO_VALUES,
    beside = false,
    standIn,
  }: {
    readonly timeline: string;
    readonly clip: ClipState;
    readonly track: TrackState;
    readonly base: Words;
    readonly own: Words;
    readonly values?: Values;
    readonly beside?: boolean;
    readonly standIn?: TextSource | undefined;
  }): void {
    this.#undo = [];
    this.#redo = [];
    this.#doing = undefined;
    this.#isComposing = false;
    this.#trying = undefined;
    const end = own.text.length;
    this.#now = {
      state: {
        ...own,
        clip: clip.id,
        beside,
        caption: track.kind === "caption",
        field: "text",
        anchor: end,
        head: end,
        upstream: false,
        composing: undefined,
        clash: undefined,
      },
      timeline,
      values,
      base,
      last: { clip, track },
      standIn,
    };
    this.#changed();
  }

  #place(how: TypingStart): void {
    if ("at" in how) {
      this.moveTo(how.at);
      return;
    }
    const length = this.#now?.state.text.length ?? 0;
    this.select("text", how.select === "all" ? 0 : length, length);
  }

  /** Whether anything is different from what the project had. */
  get isChanged(): boolean {
    const now = this.#now;
    return now !== undefined && (!sameWords(now.state, now.base) || now.values.size > 0);
  }

  /**
   * People are done: what they typed goes into the project, as one step. A text without anything in
   * it goes away. Where somebody else changed the same words, they have to say which ones to keep
   * first, and this says that it did not end.
   */
  finish(keep?: "mine" | "theirs"): boolean {
    const now = this.#now;
    if (!now) return true;
    const { store } = this.#sources.session;
    const current = store && this.#clipOf(store, now);
    if (!store || !current) {
      this.#end();
      return true;
    }
    if (this.#trying) {
      this.#trying = undefined;
      this.#changed();
    }
    if (!this.isChanged && now.state.text.trim() + now.state.second.trim() !== "") {
      this.#end();
      return true;
    }
    const theirs = wordsOf(store.getState(), current);
    const mine = onlyWords(now.state);
    const { words, clashes } = mergeWords(now.base, mine, theirs);
    if (clashes && keep === undefined) {
      this.#update({ clash: theirs[now.state.field], composing: undefined });
      return false;
    }
    const kept = clashes && keep === "theirs" ? mergeWords(now.base, theirs, mine).words : words;
    this.#write(store, now, current, theirs, kept);
    return true;
  }

  /**
   * People go on with something else. The first time that is a question where somebody else changed
   * the same words, as in `finish`; the second time they do not want to answer it now: the words of
   * the other one stay, and what they typed waits in a message. So it never keeps them from what
   * they do next.
   */
  leave(): boolean {
    return this.#now?.state.clash === undefined ? this.finish() : this.#setAside();
  }

  /** The same without the question. */
  leaveNow(): boolean {
    return this.finish() || this.#setAside();
  }

  #setAside(): boolean {
    const now = this.#now;
    const kept = now && this.#keptOf(now);
    if (kept) this.#addAside(kept);
    return this.finish("theirs");
  }

  /** Ends it and waits until it is written; says whether it did, see `finish`. */
  async settle(): Promise<boolean> {
    if (!this.finish()) {
      // The question is on the picture, and people have to see it to answer.
      if (!this.#now?.state.beside) this.#sources.show();
      return false;
    }
    await this.#waiting;
    return true;
  }

  #write(store: ProjectStore, now: Now, current: TextClip, theirs: Words, words: Words): void {
    const { clip } = now.state;
    const { timeline, values, standIn } = now;
    const state = store.getState();
    const calls: CommandCall[] = [];
    if (words.text.trim() === "" && words.second.trim() === "") {
      calls.push({ type: "clip.remove", params: { timeline, clips: [clip] } });
    } else {
      const source = sourceWith(state, current, theirs, words, standIn);
      if (!deepEqual(source, current.source)) {
        calls.push({ type: "clip.update", params: { timeline, clip, changes: { source } } });
      }
      const edits = this.#colorEdits(current, values);
      if (edits.length > 0) calls.push({ type: "property.edit", params: { timeline, edits } });
    }
    if (calls.length === 0) {
      this.#end();
      return;
    }
    const typed: Typed = { content: contentOf(state, words, current, standIn), values };
    this.#going.set(clip, typed);
    this.#now = undefined;
    this.#changed();
    // One that was just put there with a key did not wait for its font: that comes with its words.
    const stays = calls.every(({ type }) => type !== "clip.remove");
    const fonts = stays ? fontsLackedBy(store.getState(), timeline, clip) : [];
    const done = async () => {
      const result = await this.#sources.run(store, calls, fonts);
      if (result?.ok === false) this.#without(store, calls, result.error);
    };
    this.#waiting = done().finally(() => {
      if (this.#going.get(clip) === typed) this.#going.delete(clip);
      this.#forget();
      this.#changed();
    });
  }

  /** What is typed counts more than the font for it, which can come later. */
  #without(store: ProjectStore, calls: readonly CommandCall[], failure: CommandFailure): void {
    this.#sources.messages.failed(failure);
    if (failure.code !== "font-unavailable" || this.#sources.session.store !== store) return;
    const result = store.executeBatch(calls);
    if (!result.ok) this.#sources.messages.failed(result.error);
  }

  #colorEdits({ id, properties = {}, ...clip }: ClipState, values: Values) {
    const { model, shownFrame } = this.#sources.timeline;
    return [...values].flatMap(([path, value]) => {
      const before = entryOf(properties, path);
      if (value === undefined || deepEqual(before, value)) return [];
      const target = { owner: { clip: id }, path, value };
      if (!model || before === undefined || !isAnimation(before)) return [{ ...target, op: "set" }];
      const at = { id, ...clip } as ClipState;
      const clock = add(clipOffset(at), subtract(frameTime(shownFrame, model.rate), clipStart(at)));
      return [{ ...target, op: "write", time: formatTime(clock) }];
    });
  }

  #end(): void {
    this.#now = undefined;
    this.#trying = undefined;
    this.#forget();
    this.#changed();
  }

  /* What is typed. */

  /** The text of the field as it is now, with what is chosen in it, as a field of the page has it. */
  write(text: string, from: number, to: number, composing?: { from: number; to: number }): void {
    const now = this.#now;
    if (!now) return;
    const { state } = now;
    const { field } = state;
    if (text !== state[field]) {
      const kind = this.#isComposing
        ? "compose"
        : text.length < state[field].length
          ? "delete"
          : text.endsWith("\n", from) && text.length > state[field].length
            ? "line"
            : "insert";
      this.#note(kind);
    }
    this.#update({
      [field]: text,
      anchor: from,
      head: to,
      upstream: false,
      composing,
      clash: undefined,
    });
  }

  /** The input method starts to put something together, which is a step of its own. */
  composeStart(): void {
    this.#isComposing = true;
    this.#doing = undefined;
  }

  composeEnd(): void {
    this.#isComposing = false;
    this.#doing = undefined;
    const last = this.#undo.at(-1);
    if (last && this.#now && sameStep(last, this.#stepOf(this.#now))) this.#undo.pop();
    this.#update({ composing: undefined });
  }

  /** Chooses in one of the two texts; the caret is at `head`. */
  select(field: Field, anchor: number, head: number, upstream = false): void {
    const { state } = this.#now ?? {};
    if (!state) return;
    const length = state[field].length;
    const [from, to] = [Math.min(Math.max(anchor, 0), length), Math.min(Math.max(head, 0), length)];
    const isSame = state.field === field && state.anchor === from && state.head === to;
    if (isSame && state.upstream === upstream) return;
    if (!isSame) this.#doing = undefined;
    this.#update({ field, anchor: from, head: to, upstream });
  }

  /** Puts the caret somewhere, or with `extend` chooses up to there, as far as it is one text. */
  moveTo({ second, at, upstream = false }: TextSpot, extend = false): void {
    const { state } = this.#now ?? {};
    if (!state) return;
    const field = second ? "second" : "text";
    this.select(field, extend && field === state.field ? state.anchor : at, at, upstream);
  }

  /** Takes back what was typed last; at the start of it all there is nothing to take back. */
  undo(): void {
    this.#travel(this.#undo, this.#redo);
  }

  redo(): void {
    this.#travel(this.#redo, this.#undo);
  }

  #travel(from: Step[], to: Step[]): void {
    const now = this.#now;
    const step = from.at(-1);
    if (!now || !step || now.state.composing) return;
    from.pop();
    to.push(this.#stepOf(now));
    this.#doing = undefined;
    const { values, ...words } = step;
    this.#now = { ...now, values };
    this.#update({ ...words, upstream: false, clash: undefined });
  }

  #stepOf({ state, values }: Now): Step {
    const { field, anchor, head } = state;
    return { ...onlyWords(state), field, anchor, head, values };
  }

  /** Before something changes: whether it is more of the same, or a step of its own. */
  #note(kind: string): void {
    const now = this.#now;
    if (!now) return;
    const at = this.#clock();
    const goesOn =
      this.#doing?.kind === kind && (kind === "compose" || at - this.#doing.at < PAUSE_MS);
    this.#doing = { kind, at };
    if (goesOn) return;
    this.#undo.push(this.#stepOf(now));
    if (this.#undo.length > MOST_STEPS) this.#undo.shift();
    this.#redo = [];
  }

  /* How what is chosen looks. */

  /** What is chosen, without spaces around it, and a word for each line of it. */
  #chosen(): readonly string[] {
    const { state } = this.#now ?? {};
    if (!state) return [];
    const [from, to] = chosenIn(state);
    return state[state.field]
      .slice(from, to)
      .split("\n")
      .map((word) => word.trim())
      .filter((word) => word !== "");
  }

  /** Whether all that is chosen stands out. */
  get standsOut(): boolean {
    const { state } = this.#now ?? {};
    if (!state) return false;
    return isStressed(state);
  }

  /** Whether all of the text is chosen, whose color is that of the text. */
  get isWhole(): boolean {
    const { state } = this.#now ?? {};
    if (!state) return false;
    const [from, to] = chosenIn(state);
    return state[state.field].slice(from, to).trim() === state[state.field].trim();
  }

  /** The words that stand out once those chosen do, or do not any more. */
  #stressed(on: boolean): readonly string[] {
    const { state } = this.#now ?? {};
    if (!state) return [];
    const { emphasis, field } = state;
    if (on) return [...new Set([...emphasis, ...this.#chosen()])];
    const [from, to] = chosenIn(state);
    return emphasis.filter(
      (word) =>
        !emphasizedIn(state[field], [word]).some(({ start, end }) => start < to && end > from),
    );
  }

  toggleStandsOut(): void {
    if (!this.#now || this.#chosen().length === 0) return;
    const emphasis = this.#stressed(!this.standsOut);
    this.#doing = undefined;
    this.#note("look");
    this.#update({ emphasis, clash: undefined });
  }

  /** The property that has the color of what is chosen. */
  get colorPath(): string {
    if (!this.isWhole || this.standsOut) return "text.emphasis.color";
    return this.#now?.state.field === "second" ? "text.second.color" : "text.color";
  }

  /** Shows a color on what is chosen: a part of a text gets one of its own by standing out. */
  previewColor(value: string): void {
    this.#try(value);
    this.#changed();
  }

  commitColor(value: string): void {
    const now = this.#now;
    if (!now) return;
    this.#try(value);
    const tried = this.#trying;
    this.#trying = undefined;
    if (!tried) return;
    this.#doing = undefined;
    this.#note("look");
    this.#now = { ...now, values: tried.values };
    this.#update({ emphasis: tried.emphasis, clash: undefined });
  }

  cancelColor(): void {
    if (!this.#trying) return;
    this.#trying = undefined;
    this.#changed();
  }

  #try(value: string): void {
    const now = this.#now;
    if (!now || this.#chosen().length === 0) return;
    const path = this.colorPath;
    this.#trying = {
      emphasis: path === "text.emphasis.color" ? this.#stressed(true) : now.state.emphasis,
      values: new Map([...now.values, [path, value]]),
    };
  }

  /* What others do meanwhile. */

  #clipOf(store: ProjectStore, { state, timeline }: Now) {
    return this.#clipIn(store, timeline, state.clip);
  }

  #clipIn(store: ProjectStore, timeline: string, clip: string) {
    return textOf(entryOf(entryOf(store.getState().timelines, timeline)?.clips ?? {}, clip));
  }

  #followSession = (): void => {
    const { store } = this.#sources.session;
    if (store === this.#store) return;
    this.#stopStore?.();
    this.#store = store;
    this.#stopStore = store?.subscribe(this.#followStore);
    this.#going.clear();
    // They stay in the memory of the window for when their project opens again.
    const asides = this.#asides;
    this.#asides = [];
    for (const { close } of asides) close?.();
    // What was typed is in the memory of the window, for when the project opens again.
    this.#now = undefined;
    this.#trying = undefined;
    this.#changed();
  };

  #followStore = (): void => {
    const now = this.#now;
    const { store } = this.#sources.session;
    if (!now || !store) return;
    const clip = this.#clipOf(store, now);
    if (!clip) {
      const isChanged = this.isChanged;
      this.#end();
      const kept = isChanged && this.#keptOf(now);
      if (kept) this.#addAside(kept);
      return;
    }
    if (clip === now.last.clip) return;
    const track = entryOf(
      entryOf(store.getState().timelines, now.timeline)?.tracks ?? {},
      clip.track,
    );
    this.#now = { ...now, last: { clip, track: track ?? now.last.track } };
    const theirs = wordsOf(store.getState(), clip);
    if (this.isChanged || now.state.composing) {
      const { clash, field } = now.state;
      if (clash === undefined) return;
      const { clashes } = mergeWords(now.base, now.state, theirs);
      this.#update({ clash: clashes ? theirs[field] : undefined });
      return;
    }
    // Nothing typed yet: it is about the text as it is now.
    if (sameWords(theirs, now.base)) return;
    const { field, anchor, head } = now.state;
    const { length } = theirs[field];
    this.#now = { ...this.#now, base: theirs } as Now;
    this.#update({ ...theirs, anchor: Math.min(anchor, length), head: Math.min(head, length) });
  };

  /** Playing, another timeline and a playhead that goes elsewhere are the end of typing. */
  #followTimeline = (): void => {
    const now = this.#now;
    const { timeline, session } = this.#sources;
    if (!now) return;
    const { model } = timeline;
    // What the project says about the clip comes first: it may be gone, see `#followStore`.
    if (!session.store || !this.#clipOf(session.store, now)) return;
    const box = model?.boxes.get(now.state.clip);
    const isElsewhere =
      model?.id !== now.timeline ||
      (box !== undefined &&
        clampedFrame(box.clip, model, timeline.shownFrame) !== timeline.shownFrame);
    const { playing, selection } = timeline.getSnapshot();
    if (now.state.clash === undefined) {
      if (playing || isElsewhere) this.finish();
    }
    // They went on: the question went out of sight, or is about a text they are not at any more.
    if (this.#now?.state.clash === undefined) return;
    if (playing || isElsewhere || (selection.size > 0 && !selection.has(now.state.clip)))
      this.#setAside();
  };

  /** Puts a text back that went away, with what was typed, on its track or else on a new one. */
  #bringBack({
    timeline,
    state,
    values,
    last,
  }: Pick<Now, "timeline" | "values" | "last"> & {
    readonly state: Words;
  }): void {
    const { session, run, messages } = this.#sources;
    const { store } = session;
    const clip = textOf(last.clip);
    if (!store || !clip) return;
    const words = onlyWords(state);
    const file = clipFileOf(clip);
    const colors = [...values].flatMap(([path, value]) =>
      value === undefined ? [] : [[path, value]],
    );
    const { link: _link, ...rest } = file;
    const added = {
      ...rest,
      id: newId("clip"),
      source: sourceWith(store.getState(), clip, { text: "", second: "", emphasis: [] }, words),
      ...(colors.length > 0 && {
        properties: { ...file.properties, ...Object.fromEntries(colors) },
      }),
    };
    const onto = (track: string): CommandCall => ({
      type: "clip.add",
      params: { timeline, track, ...added },
    });
    const home = [onto(last.track.id)];
    const track = newId("track");
    const calls = store.executeBatch(home, { dryRun: true }).ok
      ? home
      : [
          { type: "track.add", params: { timeline, id: track, kind: last.track.kind } },
          onto(track),
        ];
    void run(store, calls).then((result) => {
      if (result?.ok === false) messages.failed(result.error);
      else if (result) this.#sources.timeline.selectOnly(added.id);
    });
  }

  /* What is kept should the page go away. */

  #remember(): void {
    const now = this.#now;
    const kept = now && this.isChanged && this.#keptOf(now);
    if (kept) this.#sources.memory.write(MEMORY, JSON.stringify(kept));
  }

  #keptOf(now: Now): Kept | undefined {
    const project = this.#sources.session.getSnapshot().key;
    if (project === undefined) return undefined;
    const { timeline, last, base, state, values } = now;
    return { project, timeline, ...last, base, own: onlyWords(state), values: [...values] };
  }

  /** What was typed waits, with a message that says so. */
  #addAside(kept: Kept): void {
    this.#writeAsides([...this.#readAsides(), kept]);
    this.#tellAside(kept);
  }

  #tellAside(kept: Kept): void {
    const { session, messages } = this.#sources;
    const { store } = session;
    if (!store) return;
    const aside: Aside = { kept, close: undefined };
    this.#asides = [...this.#asides, aside];
    const drop = () => {
      // Not when the project closed, see `#followSession`.
      if (!this.#asides.includes(aside)) return;
      this.#asides = this.#asides.filter((one) => one !== aside);
      const said = JSON.stringify(kept);
      this.#writeAsides(this.#readAsides().filter((one) => JSON.stringify(one) !== said));
    };
    const use = () => {
      drop();
      if (session.store === store) this.#useAside(kept);
    };
    const isThere = this.#clipIn(store, kept.timeline, kept.clip.id) !== undefined;
    const said = (kept.own.text.trim() || kept.own.second.trim()).replaceAll(/\s+/gu, " ");
    const mine = said.length > MOST_SAID ? `${said.slice(0, MOST_SAID)}…` : said;
    aside.close = isThere ? messages.aside(mine, { use, drop }) : messages.gone({ use, drop });
  }

  /** Writes what was typed over what the text says now, or puts back the text that went. */
  #useAside({ timeline, clip, track, base, own, values }: Kept): void {
    const { store } = this.#sources.session;
    if (!store || !this.leaveNow()) return;
    const now = this.#clipIn(store, timeline, clip.id);
    if (!now) {
      this.#bringBack({ timeline, values: new Map(values), last: { clip, track }, state: own });
      return;
    }
    this.#open({ timeline, clip: now, track, base, own, values: new Map(values) });
    this.finish("mine");
    if (this.#sources.timeline.model?.id === timeline) this.#sources.timeline.selectOnly(clip.id);
  }

  #readAsides(): readonly Kept[] {
    const said = this.#sources.memory.read(ASIDE_MEMORY);
    if (!said) return [];
    try {
      return JSON.parse(said) as readonly Kept[];
    } catch {
      return [];
    }
  }

  #writeAsides(all: readonly Kept[]): void {
    this.#sources.memory.write(ASIDE_MEMORY, all.length > 0 ? JSON.stringify(all) : "");
  }

  #forget(): void {
    if (this.#sources.memory.read(MEMORY)) this.#sources.memory.write(MEMORY, "");
  }

  /** What was being typed when the page went away goes into the project, once it is open again. */
  restore(): void {
    const { session, memory, timeline } = this.#sources;
    if (session.store && this.#asides.length === 0) {
      const project = session.getSnapshot().key;
      for (const aside of this.#readAsides()) if (aside.project === project) this.#tellAside(aside);
    }
    const said = memory.read(MEMORY);
    const { store } = session;
    if (!said || !store || this.#now) return;
    let kept: Kept;
    try {
      kept = JSON.parse(said) as Kept;
    } catch {
      this.#forget();
      return;
    }
    if (kept.project !== session.getSnapshot().key) return;
    this.#forget();
    const values = new Map(kept.values);
    const { own, base, track } = kept;
    const clip = this.#clipIn(store, kept.timeline, kept.clip.id);
    if (!clip) {
      this.#addAside(kept);
      return;
    }
    this.#open({ timeline: kept.timeline, clip, track, base, own, values });
    if (this.finish()) return;
    // People have to say which words to keep, and to see them for that.
    const { model } = timeline;
    if (model?.id !== kept.timeline) {
      this.#setAside();
      return;
    }
    timeline.selectOnly(clip.id);
    timeline.seek(clampedFrame(clip, model, timeline.shownFrame));
    this.#sources.show();
  }

  #update(changes: Partial<TypingState>): void {
    const now = this.#now;
    if (!now) return;
    this.#now = { ...now, state: { ...now.state, ...changes } };
    this.#changed();
  }

  #changed(): void {
    const now = this.#now;
    this.#remember();
    const typed = new Map(this.#going);
    const state = this.#store?.getState();
    const other = this.#elsewhere;
    const theirs = other && textOf(this.#sources.timeline.model?.boxes.get(other.clip)?.clip);
    if (state && other && theirs && now?.state.clip !== other.clip) {
      const { text, second } = other;
      const { emphasis = [] } = theirs.source;
      const content = contentOf(state, { text, second, emphasis }, theirs);
      const before = this.#typed.get(other.clip);
      const same = before && deepEqual(before.content, content);
      typed.set(other.clip, same ? before : { content, values: NO_VALUES });
    }
    if (state && now) {
      const values = this.#trying?.values ?? now.values;
      const emphasis = this.#trying?.emphasis ?? now.state.emphasis;
      const clip = textOf(now.last.clip) as TextClip;
      const before = this.#typed.get(now.state.clip);
      const words = { ...onlyWords(now.state), emphasis };
      const content = contentOf(state, words, clip, now.standIn);
      const same = before?.values === values && deepEqual(before.content, content);
      typed.set(now.state.clip, same ? before : { content, values });
    }
    const isSame =
      typed.size === this.#typed.size &&
      [...typed].every(([clip, own]) => this.#typed.get(clip) === own);
    if (!isSame) this.#typed = typed.size === 0 ? NOTHING_TYPED : typed;
    this.#emitter.emit();
  }
}

/** What a text says as it is drawn. */
function contentOf(
  state: ProjectState,
  { text, second, emphasis }: Words,
  clip: TextClip,
  standIn?: TextSource,
): TextContent {
  const words = momentsWith(state, clip, text, standIn);
  return {
    text,
    ...(second !== "" && { second }),
    ...(emphasis.length > 0 && { emphasis }),
    ...(words && { words }),
  };
}

const sameStep = (a: Step, b: Step) => sameWords(a, b) && a.values === b.values;

/** What is chosen, in the order of the text. */
export const chosenIn = ({
  anchor,
  head,
}: Pick<TypingState, "anchor" | "head">): readonly [from: number, to: number] =>
  anchor < head ? [anchor, head] : [head, anchor];

function isStressed(state: TypingState): boolean {
  const [from, to] = chosenIn(state);
  const text = state[state.field];
  const ranges = emphasizedIn(text, state.emphasis);
  let any = false;
  for (let at = from; at < to; at += 1) {
    if (/\s/u.test(text[at] as string)) continue;
    any = true;
    if (!ranges.some(({ start, end }) => start <= at && at < end)) return false;
  }
  return any;
}
