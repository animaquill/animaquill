import {
  objectKey,
  type ObjectRef,
  type Origin,
  type ProjectState,
  type ProjectStore,
  type RevisionId,
} from "@animaquill/core";
import type { UntoldChange } from "./since.ts";
import type { ToolResult } from "./types.ts";

/** How long a hold lasts where the host says nothing of answers, see `beginAnswer`. */
export const HOLD_MS = 15_000;

/** How many results of calls with a `request_id` are kept, to answer one sent again the same way. */
const KEPT_RESULTS = 50;
/** How long a cursor of a list lasts. */
export const CURSOR_MS = 10 * 60 * 1000;
const KEPT_CURSORS = 20;
/**
 * How many states of the project, by the revision a result started with, are kept to compare with
 * (`aq_render_frames` compare): states share what did not change, so that these cost little.
 */
const KEPT_STATES = 40;
/** The version of what `toJSON` gives, for reading it back later. */
const SNAPSHOT_VERSION = 1;

/**
 * What a change is of, to tell whether a later one goes by it: a file, or a batch of operations with
 * its text, where the ids it names are. Undefined where it cannot be told.
 */
export type WriteTarget = { readonly file: string } | { readonly batch: string } | undefined;

/** Files that belong together: those of one scene or sound, else a file by itself. */
function ownerOf(path: string): string {
  const [top, owner] = path.split("/");
  return (top === "scenes" || top === "sounds") && owner ? `${top}/${owner}` : path;
}

/**
 * Whether a change may go by one that failed before it, which then holds it back. A batch may go by
 * anything, as a clip by what the code of its scene became. A file goes by files of the same scene or
 * sound, and by a batch that names it or the scene or sound it is in.
 */
function goesBy(next: WriteTarget, failed: WriteTarget): boolean {
  if (next === undefined || failed === undefined || "batch" in next) return true;
  if ("file" in failed) return ownerOf(next.file) === ownerOf(failed.file);
  const owner = ownerOf(next.file);
  if (owner === next.file) return failed.batch.includes(JSON.stringify(next.file));
  const id = JSON.stringify(owner.slice(owner.indexOf("/") + 1));
  return failed.batch.includes(id) || failed.batch.includes(`${owner}/`);
}

/** Where a list goes on, for the call that asks for its next part. */
export interface Cursor {
  readonly tool: string;
  /** The parameters of the call it goes on from, without the cursor, as JSON. */
  readonly args: string;
  readonly revision: RevisionId;
  /** The first item of the next part. */
  readonly offset: number;
  readonly made: number;
}

/**
 * What of a file was read, of the text it had then: the lines that results gave whole, as ranges
 * from 1. Replacing a whole file needs every line of it read, of the text it has now.
 */
export interface FileSeen {
  readonly revision: RevisionId;
  readonly hash: string;
  readonly lines: number;
  readonly ranges: readonly (readonly [number, number])[];
}

/**
 * When an object was last read: in an overview (a line of a list, which shows where it is and what
 * it is) and whole (every field, also the values of its properties and keyframes). An overview
 * never stands for having read it whole, and a later overview does not make a whole read older.
 */
export interface Seen {
  readonly overview?: RevisionId;
  readonly full?: RevisionId;
  /**
   * Parts of it read whole on their own, by the field a read asked for ("properties.opacity",
   * "name"): what a whole read of a part shows counts for that part and what is under it, also
   * where the object is too large to read whole. A whole read of the object covers them all.
   */
  readonly fields?: Readonly<Record<string, RevisionId>>;
}

/** What is kept of a record of reading: what has the shape of one, else nothing of it. */
function seenFrom(value: unknown): Seen | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { overview, full, fields } = value as Record<string, unknown>;
  const parts =
    typeof fields === "object" && fields !== null && !Array.isArray(fields)
      ? Object.fromEntries(
          Object.entries(fields).filter(([, revision]) => typeof revision === "string"),
        )
      : {};
  return {
    ...(typeof overview === "string" && { overview }),
    ...(typeof full === "string" && { full }),
    ...(Object.keys(parts).length > 0 && { fields: parts as Record<string, RevisionId> }),
  };
}

/** What `CallerState.toJSON` gives: plain data, to keep with a conversation and read back. */
export interface CallerSnapshot {
  readonly version: number;
  readonly seen: readonly (readonly [string, Seen])[];
  readonly files: readonly (readonly [string, FileSeen])[];
  readonly own: readonly Origin[];
  readonly changedCode?: readonly string[];
  readonly lastRead?: RevisionId;
  readonly lastCall?: RevisionId;
}

/** Ranges with another one in them, merged. */
function withRange(
  ranges: readonly (readonly [number, number])[],
  added: readonly [number, number],
): readonly (readonly [number, number])[] {
  const all = [...ranges, added].toSorted((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const [from, to] of all) {
    const last = merged.at(-1);
    if (last && from <= last[1] + 1) last[1] = Math.max(last[1], to);
    else merged.push([from, to]);
  }
  return merged;
}

/**
 * What one caller, such as one conversation, has read of the project and when: the tools use it to
 * keep AI from overwriting what somebody else changed since, so that AI never passes revisions
 * itself. It lasts as long as the conversation, over all its messages, also over a reload when the
 * host keeps `toJSON` with the conversation. Revisions are those of one open project, see
 * `RevisionId`: after the project opens again, none of them counts any more.
 */
export class CallerState {
  /** When each object was last read, by `objectKey`. */
  readonly seen = new Map<string, Seen>();
  readonly files = new Map<string, FileSeen>();
  /** The origins this conversation changed the project as: each of its messages can be a task. */
  readonly own = new Set<Origin>();
  /** The code files this conversation wrote, which aq_check_run tells whether they have run. */
  readonly changedCode = new Set<string>();
  /**
   * Other conversations by the names `aq_agents_list` last gave them, for a name that changed
   * since: never kept, as names do.
   */
  readonly agentNames = new Map<string, string>();
  /** The last revision at which anything was read: the base of objects that were not read. */
  lastRead: RevisionId | undefined;
  /** The revision after the last call, to tell what others changed since. */
  lastCall: RevisionId | undefined;
  /**
   * Up to where the caller was told what others changed: by its last call, or by a message since,
   * see `tellSince`. Of the project as it is open now, so never kept with it.
   */
  toldAt: RevisionId | undefined;
  /** What others changed that it was not told before the project opened again, see `carry`. */
  carried: readonly UntoldChange[] = [];
  /** Nobody knows what changed before the project opened again, see `carry`. */
  reopened = false;
  readonly #results = new Map<string, { readonly call: string; readonly result: ToolResult }>();
  readonly #cursors = new Map<string, Cursor>();
  #cursorCount = 0;
  /** The project at the revisions results told of, for as long as the page: never kept with it. */
  readonly #states = new Map<RevisionId, ProjectState>();
  /** What happened so far in the answer of the model that is running, see `beginAnswer`. */
  answer: {
    /** What the changes that failed are of. */
    failed: WriteTarget[];
    proposed: boolean;
    declined: boolean;
  } = { failed: [], proposed: false, declined: false };
  /** Which answer `answer` is of, as the host numbers them, see `answerIs`. */
  #answerId: string | undefined;
  /** When what holds back changes happened, see `answerIs`. */
  #heldAt = 0;
  readonly #now: () => number;

  constructor(now: () => number = Date.now) {
    this.#now = now;
  }

  /** What to keep with the conversation, to read back with `from` after a reload. */
  toJSON(): CallerSnapshot {
    return {
      version: SNAPSHOT_VERSION,
      seen: [...this.seen],
      files: [...this.files],
      own: [...this.own],
      changedCode: [...this.changedCode],
      ...(this.lastRead !== undefined && { lastRead: this.lastRead }),
      ...(this.lastCall !== undefined && { lastCall: this.lastCall }),
    };
  }

  /** What `toJSON` gave, back as a caller: a snapshot it cannot read gives a new one. */
  static from(snapshot: unknown, now?: () => number): CallerState {
    const caller = new CallerState(now);
    const data = snapshot as Partial<CallerSnapshot> | undefined;
    if (data?.version !== SNAPSHOT_VERSION) return caller;
    for (const [key, seen] of data.seen ?? []) {
      // What is not a record of reading counts as nothing read: never as more than it says.
      const kept = typeof key === "string" ? seenFrom(seen) : undefined;
      if (kept) caller.seen.set(key, kept);
    }
    for (const [path, file] of data.files ?? []) caller.files.set(path, file);
    for (const origin of data.own ?? []) caller.own.add(origin);
    for (const path of data.changedCode ?? []) {
      if (typeof path === "string") caller.changedCode.add(path);
    }
    if (typeof data.lastRead === "string") caller.lastRead = data.lastRead;
    if (typeof data.lastCall === "string") caller.lastCall = data.lastCall;
    return caller;
  }

  get now(): number {
    return this.#now();
  }

  /** The project as it was at a revision a result told of, see `stateAt`. */
  keepState(revision: RevisionId, state: ProjectState): void {
    this.#states.delete(revision);
    this.#states.set(revision, state);
    for (const old of this.#states.keys()) {
      if (this.#states.size <= KEPT_STATES) break;
      this.#states.delete(old);
    }
  }

  /** The caller was told of what others changed up to a revision: never one before what it was told. */
  told(store: ProjectStore, at: RevisionId): void {
    this.carried = [];
    this.reopened = false;
    const last = this.toldAt === undefined ? undefined : store.revisionOf(this.toldAt);
    const now = store.revisionOf(at);
    if (last === undefined || now === undefined || now >= last) this.toldAt = at;
  }

  /**
   * The project opened again: what others changed before that and the caller was not told, as the
   * host kept it. What they change from `from` on is told with it: the project as it opened, or up
   * to where the host kept it, where the project is still the one it was. `reopened` where the
   * host kept nothing: then the caller hears that there may be more.
   */
  carry(
    store: ProjectStore,
    changes: readonly UntoldChange[],
    from: { readonly at: RevisionId; readonly state?: ProjectState } = {
      at: store.revisionId,
      state: store.getState(),
    },
    reopened = false,
  ): void {
    this.carried = changes;
    this.reopened = reopened;
    this.toldAt = from.at;
    if (from.state) this.keepState(from.at, from.state);
  }

  /**
   * Goes on from what another one of the same conversation was told and what it kept to compare
   * with. False where the calls of this one were made elsewhere since, as in another window: what
   * it was told there, nobody knows here.
   */
  goOnFrom(before: CallerState): boolean {
    // Revisions of one open project have one epoch and count up, see `RevisionId`.
    const [epoch, count] = partsOf(this.lastCall);
    const [known, upTo] = partsOf(before.lastCall);
    if (epoch !== known || count > upTo) return false;
    this.carried = before.carried;
    this.reopened = before.reopened;
    this.toldAt = before.toldAt ?? before.lastCall;
    for (const [revision, state] of before.#states) this.keepState(revision, state);
    return true;
  }

  /** The latest project kept from before a revision, and not from before another one. */
  stateBefore(store: ProjectStore, before: number, from: number): ProjectState | undefined {
    let found: ProjectState | undefined;
    let latest: number | undefined;
    for (const [id, state] of this.#states) {
      const revision = store.revisionOf(id);
      if (revision === undefined || revision >= before || revision < from) continue;
      if (latest !== undefined && revision <= latest) continue;
      found = state;
      latest = revision;
    }
    return found;
  }

  /** The project at a revision a result of this page told of, where it is still kept. */
  stateAt(revision: RevisionId): ProjectState | undefined {
    return this.#states.get(revision);
  }

  /**
   * A new answer of the model begins, with the calls it makes together: one of them that asks the
   * user holds back the changes after it in the same answer, one that failed those that may go by
   * it. The host says so, once for each answer: with this, or with `ToolHost.answer`. A host that
   * does neither gets the hold let go after `HOLD_MS`, so that one failure never holds back the rest
   * of a conversation: the calls of one answer run right after each other.
   */
  beginAnswer(): void {
    this.answer = { failed: [], proposed: false, declined: false };
  }

  /** The answer a call is of, by the host's id of it, before the call: another one begins anew. */
  answerIs(id: string | undefined): void {
    if (id !== undefined) {
      if (id !== this.#answerId) this.beginAnswer();
      this.#answerId = id;
      return;
    }
    const held = this.answer.failed.length > 0 || this.answer.proposed || this.answer.declined;
    if (held && this.#now() - this.#heldAt > HOLD_MS) this.beginAnswer();
  }

  /**
   * Holds back the changes after this one in the same answer: it failed (then only those that may go
   * by it, see `heldByFailure`), it asked the user, or the user did not allow it.
   */
  hold(why: "failed" | "asked" | "declined", target?: WriteTarget): void {
    this.#heldAt = this.#now();
    if (why === "failed") this.answer.failed.push(target);
    else if (why === "declined") this.answer.declined = true;
    else this.answer.proposed = true;
  }

  /** Whether a change that failed in this answer holds back one of this target. */
  heldByFailure(next: WriteTarget): boolean {
    return this.answer.failed.some((failed) => goesBy(next, failed));
  }

  /**
   * An object was read, in an overview or whole, at a revision; in an overview, `fields` are the
   * parts of it the read showed whole.
   */
  saw(
    object: ObjectRef,
    revision: RevisionId,
    depth: "overview" | "full" = "overview",
    fields: readonly string[] = [],
  ): void {
    const key = objectKey(object);
    const known = this.seen.get(key) ?? {};
    if (depth === "full") {
      this.seen.set(key, { overview: revision, full: revision });
      return;
    }
    const parts =
      fields.length > 0
        ? { ...known.fields, ...Object.fromEntries(fields.map((field) => [field, revision])) }
        : known.fields;
    this.seen.set(key, { ...known, overview: revision, ...(parts && { fields: parts }) });
  }

  seenOf(object: ObjectRef): Seen {
    return this.seen.get(objectKey(object)) ?? {};
  }

  /**
   * When parts of an object that cover a field were read whole on their own: the part itself or
   * one it is under ("properties" covers "properties.opacity"), each at the revision it was read.
   */
  fieldSeen(object: ObjectRef, field: string): readonly RevisionId[] {
    const fields = this.seen.get(objectKey(object))?.fields ?? {};
    return Object.entries(fields)
      .filter(([part]) => field === part || field.startsWith(`${part}.`))
      .map(([, revision]) => revision);
  }

  read(revision: RevisionId): void {
    this.lastRead = revision;
  }

  /** Lines of a file that a result gave whole, of its text with this hash. */
  readFile(
    path: string,
    revision: RevisionId,
    hash: string,
    lines: number,
    range?: readonly [number, number],
  ): void {
    const known = this.files.get(path);
    const ranges = known && known.hash === hash ? known.ranges : [];
    this.files.set(path, {
      revision,
      hash,
      lines,
      ranges: range ? withRange(ranges, range) : ranges,
    });
  }

  /** The result of a call with this request id, when the call was the same; or that it was not. */
  resultOf(request: string, call: string): ToolResult | "other" | undefined {
    const known = this.#results.get(request);
    if (!known) return undefined;
    return known.call === call ? known.result : "other";
  }

  keepResult(request: string, call: string, result: ToolResult): void {
    this.#results.delete(request);
    this.#results.set(request, { call, result });
    while (this.#results.size > KEPT_RESULTS) {
      const [oldest] = this.#results.keys();
      if (oldest !== undefined) this.#results.delete(oldest);
    }
  }

  /** A cursor for the rest of a list, by a short name that the model passes back. */
  cursor(cursor: Omit<Cursor, "made">): string {
    this.#cursorCount += 1;
    const name = `c${this.#cursorCount}`;
    this.#cursors.set(name, { ...cursor, made: this.#now() });
    while (this.#cursors.size > KEPT_CURSORS) {
      const [oldest] = this.#cursors.keys();
      if (oldest !== undefined) this.#cursors.delete(oldest);
    }
    return name;
  }

  cursorOf(name: string): Cursor | undefined {
    const cursor = this.#cursors.get(name);
    if (!cursor || this.#now() - cursor.made > CURSOR_MS) return undefined;
    return cursor;
  }
}

const partsOf = (revision: RevisionId = ""): readonly [epoch: string, count: number] => {
  const at = revision.lastIndexOf(":");
  return [revision.slice(0, Math.max(at, 0)), Number(revision.slice(at + 1))];
};

/** Whether every line of a file was read, of the text it has now. */
export function readWhole(seen: FileSeen | undefined, hash: string, lines: number): boolean {
  if (!seen || seen.hash !== hash) return false;
  const [first] = seen.ranges;
  return seen.ranges.length === 1 && first !== undefined && first[0] <= 1 && first[1] >= lines;
}
