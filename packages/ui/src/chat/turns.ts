import {
  wasCut,
  wordsOfAnswers,
  type AssistantEntry,
  type ChatEntry,
  type MessageFrom,
  type ToolCallEntry,
  type ToolEntry,
  type UserEntry,
} from "@animaquill/agent";
import { isHeld } from "./toolSummary.ts";

/**
 * A conversation by turns, as the chat shows it: what people said, the process of AI (thinking,
 * calls of tools, and what it said between them), and its answer, the words it ended with.
 */

/** One step of the process of a turn, in the order it came. */
export type Step =
  | { readonly kind: "thinking"; readonly id: string; readonly text: string; readonly ms?: number }
  | { readonly kind: "said"; readonly id: string; readonly text: string }
  | {
      readonly kind: "tool";
      readonly id: string;
      readonly call: ToolCallEntry;
      readonly result: ToolEntry | undefined;
    }
  /** A message of another conversation, or an AI tool, that the task read on its way. */
  | {
      readonly kind: "message";
      readonly id: string;
      readonly from: MessageFrom;
      readonly text: string;
    };

export interface Turn {
  readonly task: string;
  readonly user: UserEntry;
  /** Everything after what people said, as kept. */
  readonly entries: readonly ChatEntry[];
  readonly steps: readonly Step[];
  /** The last words of AI in the turn, Markdown. */
  readonly answer: string | undefined;
  /** The answer they are in. */
  readonly answerEntry: AssistantEntry | undefined;
  readonly thoughts: number;
  readonly tools: number;
  readonly failed: number;
  /** From what people said to the end of the last answer or tool, where it ended. */
  readonly ms: number | undefined;
  /** The models that answered, in order, each once. */
  readonly models: readonly string[];
}

/** The entries of a conversation by task: each message of people starts one. */
export function groupsOf(
  entries: readonly ChatEntry[],
): { readonly user: UserEntry; readonly entries: ChatEntry[] }[] {
  const groups: { user: UserEntry; entries: ChatEntry[] }[] = [];
  for (const entry of entries) {
    if (entry.role === "user") groups.push({ user: entry, entries: [] });
    else groups.at(-1)?.entries.push(entry);
  }
  return groups;
}

/** A turn of what was kept. A turn that runs has no answer yet: its words are all process. */
export function turnOf(user: UserEntry, entries: readonly ChatEntry[], running = false): Turn {
  const results = new Map<string, ToolEntry>();
  for (const entry of entries) if (entry.role === "tool") results.set(entry.call, entry);
  const answers = entries.filter((entry): entry is AssistantEntry => entry.role === "assistant");
  const last = answers.at(-1);
  // An answer cut off at its limit goes on in the next one: people read them as one.
  const words = wordsOfAnswers(answers);
  const wentOn = new Set<AssistantEntry>();
  answers.forEach((entry, at) => {
    const before = answers[at - 1];
    if (before && wasCut(before)) wentOn.add(before);
  });
  const wordsOf = (entry: AssistantEntry) => words.get(entry) ?? entry.text;
  const answerEntry = !running && last && wordsOf(last).trim() !== "" ? last : undefined;
  const steps: Step[] = [];
  const models: string[] = [];
  let thoughts = 0;
  let tools = 0;
  let failed = 0;
  let index = -1;
  entries.forEach((entry, at) => {
    if (entry.role === "message") {
      steps.push({
        kind: "message",
        id: `${user.task}/m${at}`,
        from: entry.from,
        text: entry.text,
      });
      return;
    }
    if (entry.role !== "assistant") return;
    index += 1;
    if (!models.includes(entry.model)) models.push(entry.model);
    if (entry.thinking) {
      thoughts += 1;
      steps.push({
        kind: "thinking",
        id: `${user.task}/${index}/thinking`,
        text: entry.thinking,
        ...(entry.thinkingMs !== undefined && { ms: entry.thinkingMs }),
      });
    }
    if (wordsOf(entry).trim() !== "" && entry !== answerEntry && !wentOn.has(entry)) {
      steps.push({ kind: "said", id: `${user.task}/${index}/said`, text: wordsOf(entry) });
    }
    for (const call of entry.calls) {
      const result = results.get(call.id);
      tools += 1;
      if (result && !result.ok && !isHeld(result)) failed += 1;
      steps.push({ kind: "tool", id: call.id, call, result });
    }
  });
  const ends = entries.map((entry) =>
    entry.role === "assistant" ? (entry.endedAt ?? entry.at) : entry.role === "tool" ? entry.at : 0,
  );
  const end = Math.max(0, ...ends);
  return {
    task: user.task,
    user,
    entries,
    steps,
    answer: answerEntry && wordsOf(answerEntry),
    answerEntry,
    thoughts,
    tools,
    failed,
    ms: end > user.at ? end - user.at : undefined,
    models,
  };
}

const kept = new WeakMap<UserEntry, { readonly running: boolean; readonly turn: Turn }>();

/**
 * The turn of a group, the same one as long as nothing came into it: a turn of long ago is not
 * drawn again with each answer after it.
 */
export function turnKept(user: UserEntry, entries: readonly ChatEntry[], running: boolean): Turn {
  const before = kept.get(user);
  if (
    before?.running === running &&
    before.turn.entries.length === entries.length &&
    before.turn.entries.every((entry, at) => entry === entries[at])
  )
    return before.turn;
  const turn = turnOf(user, entries, running);
  kept.set(user, { running, turn });
  return turn;
}

/** How long something took, as people read it: "0.3 秒", "41 秒", "3 分 5 秒". */
export function durationText(
  say: (key: string, options?: Readonly<Record<string, unknown>>) => string,
  ms: number,
  tenths = false,
): string {
  if (tenths && ms < 10_000) return say("chat.duration.s", { n: (ms / 1000).toFixed(1) });
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return say("chat.duration.s", { n: seconds });
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return say("chat.duration.m", { m: minutes, s: seconds % 60 });
  return say("chat.duration.h", { h: Math.floor(minutes / 60), m: minutes % 60 });
}
