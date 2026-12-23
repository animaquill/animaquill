import type { AttachedImage, ConversationSnapshot, ServiceFailure } from "@animaquill/agent";
import type { SelectionFacts } from "@animaquill/tools";
import { Emitter } from "../../workbench/emitter.ts";
import type { Drafts } from "../drafts.ts";
import type { AskState, ChatHold, Queued } from "../session.ts";
import { groupsOf, turnOf } from "../turns.ts";
import type { Anchor } from "./place.ts";
import { firstSentence, isAbout, messageOf, type AskRef, type AskTarget } from "./targets.ts";

/**
 * Talking to AI beside what it is about, without the chat: the one box that is open, and what
 * became of what people sent from it, which shows beside the same object until people go on. Every
 * message is one of a conversation of the chat, as if it was written there (`ChatSession.ask`).
 * Nothing here knows the page: where things are is asked of the anchors it is given.
 */

/** Where something is in the window now; nothing while it does not show. */
export type AnchorOf = () => Anchor | undefined;

/** The box people write in, beside what it is about. */
export interface OpenBox {
  readonly target: AskTarget;
  readonly anchor: AnchorOf;
  /** What it is about now: people take some away, and add others. */
  readonly about: readonly AskRef[];
  /** The conversation it goes on, where people say something more to an answer. */
  readonly chat: string | undefined;
  /** Changes each time it is opened, also where it is open already: it takes the focus again. */
  readonly opened: number;
}

/** What became of a message sent beside an object. */
export type AskStage =
  /** It is about to go. */
  | { readonly kind: "starting" }
  /** Something is missing before it can go, such as a model: it goes by itself once that is there. */
  | { readonly kind: "setup"; readonly why: ChatHold }
  | { readonly kind: "queued"; readonly place: number; readonly held: boolean }
  | { readonly kind: "running"; readonly task: string }
  /** It waits for people: a change to allow. */
  | { readonly kind: "waiting"; readonly task: string }
  | {
      readonly kind: "done";
      readonly task: string;
      /** The first thing AI said, on one line; empty where it said nothing. */
      readonly words: string;
      /** AI asked something, or gave a plan: the chat has it. */
      readonly asks: boolean;
    }
  | { readonly kind: "stopped"; readonly task: string }
  | {
      readonly kind: "failed";
      readonly task: string;
      readonly failure: ServiceFailure | undefined;
    };

export interface Ask {
  readonly id: string;
  readonly target: AskTarget;
  readonly anchor: AnchorOf;
  readonly about: readonly AskRef[];
  /** The message as it went, blocks as their links. */
  readonly message: string;
  /** The conversation it is in, once it is in one. */
  readonly chat: string | undefined;
  readonly stage: AskStage;
  /** Quiet: only a dot, which opens again on a click. */
  readonly folded: boolean;
}

export interface InlineAsksSnapshot {
  readonly box: OpenBox | undefined;
  readonly asks: readonly Ask[];
}

/** What it needs of the chat of the window. */
export interface AskChat {
  subscribe(listener: () => void): () => void;
  readonly projectKey: string | undefined;
  readonly drafts: Pick<Drafts, "read" | "write" | "restore">;
  readonly attachments: {
    holdsBack(project: string, chat: string): "working" | "failed" | undefined;
    ready(project: string, chat: string): readonly AttachedImage[];
    clear(project: string, chat: string): void;
    restore(project: string, chat: string, images: readonly AttachedImage[]): void;
  };
  ask(
    text: string,
    images: readonly AttachedImage[],
    where: { chat?: string; selection?: SelectionFacts },
  ): { readonly chat: string; readonly ticket: string } | undefined;
  askState(ticket: string): AskState;
  unask(ticket: string): Queued | undefined;
  askNow(ticket: string): void;
  holdFor(images: readonly AttachedImage[], chat?: string): Promise<ChatHold | undefined>;
  conversationOf(chat: string): { getSnapshot(): ConversationSnapshot } | undefined;
  readonly waiting: (task: string) => boolean;
}

export interface InlineAsksOptions {
  readonly chat: AskChat;
  /** Whatever says that a model may be there now: the settings of AI, the settings open or not. */
  readonly watchSetup: (listener: () => void) => () => void;
  /** Opens what is missing before a message can go. */
  readonly setUp: (why: ChatHold) => void;
  /**
   * Whether people are still at it: a service just added has no key yet, and the model may be
   * another in a moment. What waits goes once they are back.
   */
  readonly settingUp: () => boolean;
  /** What the editor shows, as a message keeps it, see `ChatSession.shownNow`. */
  readonly selection: () => SelectionFacts;
  /** Whether what a block points at is no more. */
  readonly gone: (href: string) => boolean;
  readonly later: (run: () => void, ms: number) => () => void;
}

/** How long an answer shows before it is only a dot, while nobody is on it. */
export const QUIET_MS = 8_000;

/** The element of the line of an ask, for putting the focus in it. */
export const lineId = (id: string): string => `ask-line-${id}`;

/** Where the draft of a target is kept, beside the drafts of the chat. */
export const draftOf = (target: AskTarget): string => `#ask:${target.key}`;

interface Kept {
  ask: Ask;
  ticket: string | undefined;
  readonly images: readonly AttachedImage[];
  readonly selection: SelectionFacts;
  /** What people typed, which goes back to the draft where it does not go. */
  readonly text: string;
  /** Somebody is on it: it does not go quiet meanwhile. */
  busy: boolean;
  quiet: (() => void) | undefined;
  /** How many messages of people its conversation had once it was over: more is something new. */
  heard: number | undefined;
  checking: boolean;
  /** Its conversation had it, running or done. */
  seen: boolean;
  /** What it is about was gone when it was over: AI took it away, which people can take back. */
  goneAtEnd: boolean;
}

/** Whether people wrote it in the box, so that it is a draft while it cannot go. */
const isWritten = ({ text, images }: Kept): boolean => text !== "" || images.length > 0;

const FINISHED: ReadonlySet<AskStage["kind"]> = new Set(["done", "stopped", "failed"]);

export const isFinished = (stage: AskStage): boolean => FINISHED.has(stage.kind);

/** The problems AI is asked to fix and is not through with, by their ids. */
export const fixing = (asks: readonly Ask[]): ReadonlySet<string> =>
  new Set(asks.flatMap(({ target, stage }) => (isFinished(stage) ? [] : (target.fixes ?? []))));

export class InlineAsks {
  readonly #options: InlineAsksOptions;
  readonly #emitter = new Emitter();
  #snapshot: InlineAsksSnapshot = { box: undefined, asks: [] };
  #kept: Kept[] = [];
  /** What people added to a target, beside its draft, while the page is open. */
  readonly #added = new Map<string, readonly AskRef[]>();
  #opened = 0;
  #count = 0;
  #project: string | undefined;

  constructor(options: InlineAsksOptions) {
    this.#options = options;
    this.#project = options.chat.projectKey;
    options.chat.subscribe(() => this.refresh());
    options.watchSetup(() => void this.#checkSetup());
  }

  subscribe = this.#emitter.subscribe;
  getSnapshot = (): InlineAsksSnapshot => this.#snapshot;

  #emit(changes: { readonly box?: OpenBox | undefined } = {}): void {
    this.#snapshot = {
      box: "box" in changes ? changes.box : this.#snapshot.box,
      asks: this.#kept.map(({ ask }) => ask),
    };
    this.#emitter.emit();
  }

  /**
   * Opens the box beside something, with what people wrote about it and did not send; also with what
   * waits for a model, which is written on then. Going on in a conversation (`chat`), that knows
   * what it is about: what is gone since is left out.
   */
  open(target: AskTarget, anchor: AnchorOf, chat?: string): void {
    this.close();
    this.#drop(
      (kept) =>
        kept.ask.stage.kind === "setup" && kept.ask.target.key === target.key && isWritten(kept),
    );
    const added = (this.#added.get(target.key) ?? []).filter(
      ({ ref }) => ref && !isAbout(target.about, ref.href),
    );
    this.#emit({
      box: {
        target,
        anchor,
        about: [
          ...(chat === undefined ? target.about : target.about.filter((each) => !this.#gone(each))),
          ...added,
        ],
        chat,
        opened: ++this.#opened,
      },
    });
  }

  /** Closes the box. What people wrote stays as a draft of what it is about. */
  close(): void {
    const { box } = this.#snapshot;
    if (!box) return;
    const own = new Set(box.target.about.map(({ ref }) => ref?.href));
    const added = box.about.filter(({ ref }) => ref && !own.has(ref.href));
    if (added.length > 0 && this.draft(box.target).trim() !== "") {
      this.#added.set(box.target.key, added);
    } else this.#added.delete(box.target.key);
    this.#emit({ box: undefined });
  }

  /** Something more the open box is about. */
  add(about: readonly AskRef[]): void {
    const { box } = this.#snapshot;
    if (!box) return;
    const more = about.filter(({ ref }) => !ref || !isAbout(box.about, ref.href));
    if (more.length > 0) this.#emit({ box: { ...box, about: [...box.about, ...more] } });
  }

  /** Something the open box is not about after all. */
  remove(index: number): void {
    const { box } = this.#snapshot;
    if (!box) return;
    this.#emit({ box: { ...box, about: box.about.filter((_, at) => at !== index) } });
  }

  /** What people wrote about a target and did not send. */
  draft(target: AskTarget): string {
    const { chat } = this.#options;
    return chat.projectKey === undefined ? "" : chat.drafts.read(chat.projectKey, draftOf(target));
  }

  write(target: AskTarget, text: string): void {
    const { chat } = this.#options;
    if (chat.projectKey !== undefined) chat.drafts.write(chat.projectKey, draftOf(target), text);
  }

  /**
   * What the box has, taken out of it, to go on with it in the chat: the message as it would go,
   * and its pictures. The box closes. Nothing goes while one of the pictures is not ready, as with
   * `send`: it would be gone without a word.
   */
  take(): { readonly message: string; readonly images: readonly AttachedImage[] } | undefined {
    const { box } = this.#snapshot;
    const { chat } = this.#options;
    const project = chat.projectKey;
    if (!box || project === undefined) return undefined;
    if (chat.attachments.holdsBack(project, draftOf(box.target))) return undefined;
    const message = messageOf(box.about, this.draft(box.target));
    const images = chat.attachments.ready(project, draftOf(box.target));
    this.#clearDraft(box.target);
    this.close();
    return { message, images };
  }

  #clearDraft(target: AskTarget): void {
    const { chat } = this.#options;
    if (chat.projectKey === undefined) return;
    chat.drafts.write(chat.projectKey, draftOf(target), "");
    chat.attachments.clear(chat.projectKey, draftOf(target));
    this.#added.delete(target.key);
  }

  #gone({ ref }: AskRef): boolean {
    return ref !== undefined && this.#options.gone(ref.href);
  }

  /** Whether all that the open box is about is gone: there is nothing left to do it to. */
  get isStranded(): boolean {
    const about = this.#snapshot.box?.about ?? [];
    return about.length > 0 && about.every((each) => this.#gone(each));
  }

  /** Whether what something stands beside is gone: it stays where that was. */
  isAdrift({ target }: Pick<Ask, "target">): boolean {
    return target.about.length > 0 && target.about.every((each) => this.#gone(each));
  }

  /** Whether all that an ask is about is gone, or what it is beside where people took that out. */
  #hasGone(ask: Ask): boolean {
    return ask.about.length > 0 ? ask.about.every((each) => this.#gone(each)) : this.isAdrift(ask);
  }

  /**
   * Sends what the box has, and closes it: about what of it is still there. Whether there was
   * anything to send, and anything to do it to.
   */
  send(): boolean {
    const { box } = this.#snapshot;
    const { chat } = this.#options;
    const project = chat.projectKey;
    if (!box || project === undefined) return false;
    if (chat.attachments.holdsBack(project, draftOf(box.target))) return false;
    const text = this.draft(box.target);
    const images = chat.attachments.ready(project, draftOf(box.target));
    if ((text.trim() === "" && images.length === 0) || this.isStranded) return false;
    const about = box.about.filter((each) => !this.#gone(each));
    this.#clearDraft(box.target);
    this.close();
    this.#begin({ ...box, about }, messageOf(about, text), text, images);
    return true;
  }

  /**
   * Sends a message about something right away, as asking to fix a problem does. Asked again while
   * it is under way, it does not go twice: what it still waits for opens again.
   */
  sendNow(target: AskTarget, anchor: AnchorOf, message: string): void {
    const same = this.#kept.find(
      ({ ask }) => ask.target.key === target.key && !isFinished(ask.stage),
    );
    if (same) return this.setUpAgain(same.ask.id);
    this.#begin({ target, anchor, about: target.about, chat: undefined }, message, "", []);
  }

  #begin(
    { target, anchor, about, chat }: Pick<OpenBox, "target" | "anchor" | "about" | "chat">,
    message: string,
    text: string,
    images: readonly AttachedImage[],
  ): void {
    this.#count += 1;
    const id = `ask-${this.#count}`;
    // What was over already is not looked at any more. What is not stays, also beside the same
    // thing: people can stop it, or take it back.
    this.#drop((each) => isFinished(each.ask.stage));
    const kept: Kept = {
      ask: {
        id,
        target,
        anchor,
        about,
        message,
        chat,
        stage: { kind: "starting" },
        folded: false,
      },
      ticket: undefined,
      images,
      selection: this.#options.selection(),
      text,
      busy: false,
      quiet: undefined,
      heard: undefined,
      checking: false,
      seen: false,
      goneAtEnd: false,
    };
    this.#kept = [...this.#kept, kept];
    this.#emit();
    void this.#go(kept, true);
  }

  /** Sends a message where nothing is missing any more; else says what is, and opens it (`ask`). */
  async #go(kept: Kept, ask: boolean): Promise<void> {
    const { chat } = this.#options;
    if (kept.checking || kept.ticket !== undefined) return;
    kept.checking = true;
    const why = await chat.holdFor(kept.images, kept.ask.chat).finally(() => {
      kept.checking = false;
    });
    if (!this.#kept.includes(kept)) return;
    const waited = kept.ask.stage.kind === "setup";
    if (why) {
      // It can take a while, and the page may go meanwhile: the words are a draft until they go.
      if (!waited) this.#restoreDraft(kept);
      this.#change(kept, { stage: { kind: "setup", why } });
      if (ask) this.#options.setUp(why);
      return;
    }
    const sent = chat.ask(kept.ask.message, kept.images, {
      ...(kept.ask.chat !== undefined && { chat: kept.ask.chat }),
      selection: kept.selection,
    });
    if (!sent) {
      this.#giveBack(kept);
      return;
    }
    if (waited && isWritten(kept)) this.#clearDraft(kept.ask.target);
    kept.ticket = sent.ticket;
    this.#change(kept, { chat: sent.chat, stage: { kind: "starting" } });
    this.refresh();
  }

  /** Whether what was missing is there now, for what waits for it. */
  async #checkSetup(): Promise<void> {
    if (this.#options.settingUp()) return;
    for (const kept of this.#kept) {
      if (kept.ask.stage.kind === "setup") await this.#go(kept, false);
    }
  }

  /** Opens what is missing once more. */
  setUpAgain(id: string): void {
    const kept = this.#of(id);
    if (kept?.ask.stage.kind === "setup") this.#options.setUp(kept.ask.stage.why);
  }

  /** Sends one that waits in the queue though nothing runs any more. */
  sendHeld(id: string): void {
    const ticket = this.#of(id)?.ticket;
    if (ticket !== undefined) this.#options.chat.askNow(ticket);
  }

  /** Takes one back that did not go yet: its words are a draft again. */
  cancel(id: string): void {
    const kept = this.#of(id);
    if (!kept || (kept.ask.stage.kind !== "queued" && kept.ask.stage.kind !== "setup")) return;
    if (kept.ticket !== undefined && !this.#options.chat.unask(kept.ticket)) return;
    this.#giveBack(kept);
  }

  #giveBack(kept: Kept): void {
    if (kept.ask.stage.kind !== "setup") this.#restoreDraft(kept);
    this.#drop((each) => each === kept);
    this.#emit();
  }

  #restoreDraft(kept: Kept): void {
    const { chat } = this.#options;
    const { target, about } = kept.ask;
    const project = chat.projectKey;
    if (project !== undefined && kept.text.trim() !== "") {
      chat.drafts.restore(project, draftOf(target), kept.text);
      const own = new Set(target.about.map(({ ref }) => ref?.href));
      const added = about.filter(({ ref }) => ref && !own.has(ref.href));
      if (added.length > 0) this.#added.set(target.key, added);
    }
    if (project !== undefined && kept.images.length > 0) {
      chat.attachments.restore(project, draftOf(target), kept.images);
    }
  }

  /** Says something more to an answer: the box again, in the same conversation. */
  again(id: string): void {
    const kept = this.#of(id);
    if (!kept) return;
    const { target, anchor, chat } = kept.ask;
    this.open(target, anchor, chat);
  }

  /** Somebody is on it, or left: it goes quiet a while after they left. */
  hold(id: string, busy: boolean): void {
    const kept = this.#of(id);
    if (!kept || kept.busy === busy) return;
    kept.busy = busy;
    this.#quieten(kept);
  }

  /** From a dot to its words, and back. */
  fold(id: string, folded: boolean): void {
    const kept = this.#of(id);
    if (!kept || !isFinished(kept.ask.stage)) return;
    if (folded && this.#isStale(kept)) {
      this.dismiss(id);
      return;
    }
    this.#change(kept, { folded });
    this.#quieten(kept);
  }

  dismiss(id: string): void {
    this.#drop((each) => each.ask.id === id);
    this.#emit();
  }

  #of(id: string): Kept | undefined {
    return this.#kept.find(({ ask }) => ask.id === id);
  }

  #drop(which: (kept: Kept) => boolean): void {
    this.#kept = this.#kept.filter((kept) => {
      if (!which(kept)) return true;
      kept.quiet?.();
      return false;
    });
  }

  #change(kept: Kept, changes: Partial<Ask>): void {
    kept.ask = { ...kept.ask, ...changes };
    this.#emit();
  }

  /** Counts down to a dot, while it is over, open, and nobody is on it. */
  #quieten(kept: Kept): void {
    kept.quiet?.();
    kept.quiet = undefined;
    if (!isFinished(kept.ask.stage) || kept.ask.folded || kept.busy) return;
    kept.quiet = this.#options.later(() => {
      kept.quiet = undefined;
      this.fold(kept.ask.id, true);
    }, QUIET_MS);
  }

  /** Nothing to look at any more: people said something else since, or what it is about is gone. */
  #isStale(kept: Kept): boolean {
    if (kept.heard !== undefined && this.#said(kept.ask.chat) > kept.heard) return true;
    return this.#hasGone(kept.ask);
  }

  /** How many messages people sent in a conversation. */
  #said(chat: string | undefined): number {
    const entries =
      chat === undefined
        ? undefined
        : this.#options.chat.conversationOf(chat)?.getSnapshot().entries;
    return entries?.filter((entry) => entry.role === "user").length ?? 0;
  }

  /** Looks again how each stands, as the chat or the project changed. */
  refresh(): void {
    const { chat } = this.#options;
    if (chat.projectKey !== this.#project) {
      this.#project = chat.projectKey;
      this.#drop(() => true);
      this.#added.clear();
      this.#emit({ box: undefined });
      return;
    }
    let changed = false;
    for (const kept of this.#kept) {
      const before = kept.ask.stage;
      if (kept.ticket === undefined) continue;
      const stage = this.#stageOf(kept, kept.ticket);
      // People took away what it is about since: nothing is left for it to be beside.
      const left = isFinished(before) && !kept.goneAtEnd && this.#hasGone(kept.ask);
      if (stage === undefined || left || (kept.ask.folded && this.#isStale(kept))) {
        this.#drop((each) => each === kept);
        changed = true;
        continue;
      }
      if (sameStage(before, stage)) continue;
      changed = true;
      kept.ask = { ...kept.ask, stage };
      if (isFinished(stage) && !isFinished(before)) {
        kept.heard = this.#said(kept.ask.chat);
        kept.goneAtEnd = this.#hasGone(kept.ask);
        this.#quieten(kept);
      }
    }
    if (changed) this.#emit();
  }

  #stageOf(kept: Kept, ticket: string): AskStage | undefined {
    const { chat } = this.#options;
    const state = chat.askState(ticket);
    if (state.kind === "starting" || state.kind === "queued") return state;
    // Taken out of the queue in the chat, or back in its box: the chat has it now.
    if (state.kind === "lost") return undefined;
    const { task } = state;
    const talk =
      kept.ask.chat === undefined ? undefined : chat.conversationOf(kept.ask.chat)?.getSnapshot();
    // The window let go of the conversation: how it ended stays as it was.
    if (!talk) return isFinished(kept.ask.stage) ? kept.ask.stage : undefined;
    if (talk.running?.task === task) {
      kept.seen = true;
      return { kind: chat.waiting(task) ? "waiting" : "running", task };
    }
    const group = groupsOf(talk.entries).find(({ user }) => user.task === task);
    // On its way into the conversation; once it was there, people took it out.
    if (!group) return kept.seen ? undefined : { kind: "running", task };
    kept.seen = true;
    const last = group.entries.findLast((entry) => entry.role === "assistant");
    const outcome = talk.last?.task === task ? talk.last : undefined;
    const end = outcome?.end ?? (last?.role === "assistant" ? last.end : "stopped");
    if (end === "stopped") return { kind: "stopped", task };
    if (end === "failed") return { kind: "failed", task, failure: outcome?.failure };
    const { answer } = turnOf(group.user, group.entries);
    const asks = group.entries.some(
      (entry) => entry.role === "tool" && entry.name === "aq_propose" && entry.ok,
    );
    return { kind: "done", task, words: firstSentence(answer ?? ""), asks };
  }
}

function sameStage(a: AskStage, b: AskStage): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === "queued" && b.kind === "queued") return a.place === b.place && a.held === b.held;
  if (a.kind === "done" && b.kind === "done") return a.words === b.words;
  return true;
}
