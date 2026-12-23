import type { ModelRef, ReasoningLevel } from "@animaquill/agent";
import type { ServiceModel } from "../settings.ts";

/** A model in the bubble's list, of its service. */
export interface Row {
  readonly service: string;
  readonly model: ServiceModel;
}

/** A group of the bubble's list: the favorites, or the models that are on of one service. */
export interface Group {
  /** The id of the service, or "" for the favorites. */
  readonly service: string;
  readonly name: string;
  /** No key, or its test failed: the group shows dim, and says where to go. */
  readonly dim: "noKey" | "failed" | undefined;
  readonly rows: readonly Row[];
}

export const keyOf = (row: Pick<Row, "service"> & { readonly model: { readonly id: string } }) =>
  `${row.service}\n${row.model.id}`;
export const refKey = (ref: ModelRef) => `${ref.service}\n${ref.model}`;

/** The models that a search finds: by name, service or id, any case. */
export function findModels(groups: readonly Group[], query: string): readonly Group[] {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return groups;
  return groups
    .map((group) => ({
      ...group,
      rows: group.rows.filter(({ model }) =>
        `${model.name ?? ""} ${model.id} ${group.name}`.toLocaleLowerCase().includes(needle),
      ),
    }))
    .filter((group) => group.rows.length > 0);
}

/** The words of a name of a model: by spaces where it has them, else by "-" (an id). */
function wordsOf(name: string): { readonly words: readonly string[]; readonly join: string } {
  const trimmed = name.trim();
  const join = /\s/.test(trimmed) ? " " : "-";
  return { words: trimmed.split(join === " " ? /\s+/ : "-").filter(Boolean), join };
}

const MOST = 14;

/** What the end of a name says that nobody tells models apart by: a date, "preview", "latest". */
const idle = (word: string) => /^(?:\d{6,8}|preview|latest)$/i.test(word);

/** Whether some words still tell which model it is: one of letters that is more than "pro". */
const telling = (words: readonly string[]) =>
  words.some((word) => /[a-z\u4e00-\u9fff]/i.test(word) && (/\d/.test(word) || word.length > 4)) ||
  words.length > 1;

/**
 * A name of a model for a narrow chat: all of it where it has at most 14 letters, else without what
 * it can do without, the date at its end and then the maker at its start ("Claude Sonnet 5.6" is
 * "Sonnet 5.6", "DeepSeek V4 Pro" is "V4 Pro"), never down to what many models have ("Pro"); with a
 * word more where another model of `others` would read the same.
 */
export function shortName(name: string, others: readonly string[] = []): string {
  const rivals = others.filter((other) => other !== name);
  const shortest = shorterOf(name);
  const from = shortest.length - 1;
  // From the shortest that will do back to the whole name.
  for (let at = from; at >= 0; at -= 1) {
    const short = shortest[at] as string;
    if (!rivals.some((other) => shorterOf(other).at(-1) === short)) return cut(short);
  }
  return cut(name.trim());
}

/** A name, then each way to say it shorter, up to one that is short enough. */
function shorterOf(name: string): readonly string[] {
  const { words, join } = wordsOf(name);
  const ways = [name.trim()];
  let left = words;
  const long = () => left.join(join).length > MOST;
  while (long() && left.length > 1 && idle(left.at(-1) as string)) {
    left = left.slice(0, -1);
    ways.push(left.join(join));
  }
  while (long() && left.length > 1 && telling(left.slice(1))) {
    left = left.slice(1);
    ways.push(left.join(join));
  }
  return ways;
}

const cut = (text: string) => (text.length > MOST ? `${text.slice(0, MOST)}…` : text);

/**
 * The next step of how hard a model reasons, as `Alt+R` goes: up through the steps it takes, then
 * back to "自动" (`undefined`).
 */
export function nextEffort(
  levels: readonly ReasoningLevel[],
  now: ReasoningLevel | undefined,
): ReasoningLevel | undefined {
  const steps: readonly (ReasoningLevel | undefined)[] = [undefined, ...levels];
  const at = steps.indexOf(now);
  return steps[(at + 1) % steps.length];
}
