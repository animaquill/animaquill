// Adapted from pi-web (https://github.com/agegr/pi-web), lib/draft-store.ts and
// lib/quoted-selection.ts, commit 57cea50.
// Copyright (c) 2026 agegr. MIT License; see LICENSES/pi-web.txt.
import type { ModelRef } from "@animaquill/agent";
import type { UnsentWords, WindowMemory } from "@animaquill/host";
import { Emitter } from "../workbench/emitter.ts";

/**
 * What people wrote and did not send yet, a draft for each conversation: kept in the memory of the
 * window (`Host.windowMemory`), so that it is there again after another conversation, another
 * project or a reload, and not in the settings every window shares. A copy outlives the window
 * (`Host.unsent`), for a window that has none of its own: people close it before they send, such as
 * to get the key of an AI service. Sending clears both.
 */

/** Where the draft of a conversation of a project is kept in the memory of the window. */
export const draftKey = (project: string, chat: string): string =>
  `chat.draft\n${project}\n${chat}`;

/**
 * What goes back in the input box when words did not go out: they come first, then what people
 * typed since, a blank line between them. Either alone stays as it is.
 */
export function mergeRestored(submitted: string, current: string): string {
  if (!submitted.trim()) return current;
  if (!current.trim()) return submitted;
  if (current.startsWith(submitted)) return current;
  return `${submitted}\n\n${current}`;
}

/** Selected text as a Markdown quote, then a blank line to type after. */
export function quoteOf(text: string): string {
  const quote = text
    .trim()
    .split("\n")
    .map((line) => `> ${line}`)
    .join("\n");
  return `${quote}\n\n`;
}

/** What goes before a quote put after `before`, so that the quote starts a paragraph of its own. */
export function quoteSeparator(before: string): string {
  if (!before.trim() || before.endsWith("\n\n")) return "";
  return before.endsWith("\n") ? "\n" : "\n\n";
}

/** What a conversation with nothing said yet is to be, which nothing but its draft keeps. */
export interface DraftMarks {
  readonly model?: ModelRef;
  readonly planFirst?: true;
}

/** A draft as it outlives the window. */
interface Left extends DraftMarks {
  readonly text: string;
  readonly at: number;
}

/** How many drafts of a project outlive the window: the latest. */
const MAX_LEFT = 20;

function readLeft(kept: string | undefined): Record<string, Left> {
  if (kept === undefined) return {};
  try {
    const value = JSON.parse(kept) as Record<string, Partial<Left> | null> | null;
    return Object.fromEntries(
      Object.entries(value ?? {}).filter(
        (entry): entry is [string, Left] =>
          typeof entry[1]?.text === "string" && typeof entry[1].at === "number",
      ),
    );
  } catch {
    return {};
  }
}

/** The drafts of this window, by project and conversation. */
export class Drafts {
  readonly #memory: WindowMemory | undefined;
  readonly #unsent: UnsentWords | undefined;
  /** What was read or written, so that typing does not read the memory again. */
  readonly #known = new Map<string, string>();
  readonly #marks = new Map<string, DraftMarks>();
  readonly #emitter = new Emitter();

  constructor(memory: WindowMemory | undefined, unsent?: UnsentWords) {
    this.#memory = memory;
    this.#unsent = unsent;
  }

  subscribe = this.#emitter.subscribe;

  read(project: string, chat: string): string {
    const key = draftKey(project, chat);
    const known = this.#known.get(key);
    if (known !== undefined) return known;
    const kept = this.#memory?.read(key) ?? this.#left(project)[chat]?.text ?? "";
    this.#known.set(key, kept);
    return kept;
  }

  /** Keeps a draft; an empty one is none. */
  write(project: string, chat: string, text: string): void {
    const key = draftKey(project, chat);
    if (this.read(project, chat) === text) return;
    this.#known.set(key, text);
    this.#memory?.write(key, text);
    this.#leave(project, chat, text);
    this.#emitter.emit();
  }

  clear(project: string, chat: string): void {
    this.write(project, chat, "");
  }

  /** What a conversation with nothing said yet is to be, to go with its draft. */
  mark(project: string, chat: string, marks: DraftMarks): void {
    this.#marks.set(draftKey(project, chat), marks);
    const text = this.read(project, chat);
    if (text !== "") this.#leave(project, chat, text);
  }

  marksOf(project: string, chat: string): DraftMarks {
    const { model, planFirst } = this.#left(project)[chat] ?? {};
    return {
      ...(typeof model?.service === "string" && typeof model.model === "string" && { model }),
      ...(planFirst === true && { planFirst }),
    };
  }

  /** The conversation people wrote in last and did not send, whichever window that was in. */
  latest(project: string): string | undefined {
    // The box of an edited message is no conversation, see `UserBubble`.
    const [first] = Object.entries(this.#left(project))
      .filter(([chat, { text }]) => text.trim() !== "" && !chat.includes("#"))
      .toSorted(([, one], [, other]) => other.at - one.at);
    return first?.[0];
  }

  #left(project: string): Record<string, Left> {
    return readLeft(this.#unsent?.read(project));
  }

  /** Read again each time: other windows write there too. */
  #leave(project: string, chat: string, text: string): void {
    if (!this.#unsent) return;
    const { [chat]: before, ...others } = this.#left(project);
    if (text === "" && !before) return;
    const marks = this.#marks.get(draftKey(project, chat)) ?? this.marksOf(project, chat);
    const all = Object.entries(others)
      .toSorted(([, one], [, other]) => other.at - one.at)
      .slice(0, MAX_LEFT - 1);
    // Later than all others, also within a millisecond.
    const at = Math.max(Date.now(), (all[0]?.[1].at ?? 0) + 1);
    if (text !== "") all.push([chat, { ...marks, text, at }]);
    this.#unsent.write(
      project,
      all.length > 0 ? JSON.stringify(Object.fromEntries(all)) : undefined,
    );
  }

  /** Words that did not go out go back, ahead of what people typed since, see `mergeRestored`. */
  restore(project: string, chat: string, submitted: string): void {
    this.write(project, chat, mergeRestored(submitted, this.read(project, chat)));
  }

  /** Puts a quote at the end of a draft, as a paragraph of its own. */
  quote(project: string, chat: string, text: string): void {
    if (!text.trim()) return;
    const before = this.read(project, chat);
    this.write(project, chat, `${before}${quoteSeparator(before)}${quoteOf(text)}`);
  }
}
