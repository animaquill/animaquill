import type { ChatEntry } from "@animaquill/agent";
import {
  objectKey,
  pathOfObject,
  type Origin,
  type Patch,
  type Path,
  type ProjectStore,
  type UndoPart,
} from "@animaquill/core";
import { describeChanges } from "@animaquill/tools";
import {
  isBehind,
  pathOfField,
  refOf,
  rowsOf,
  tallyOf,
  withNow,
  type ChangeRow,
  type Tally,
} from "../chat/change-rows.ts";
import { rowsAt, saidOf, summaryOf, type TurnChange } from "../chat/summary.ts";

export interface AiChangesOptions {
  readonly store: () => ProjectStore | undefined;
  /** What the tools of an AI task answered, where a conversation of this window has it. */
  readonly entriesOf: (origin: Origin) => readonly ChatEntry[];
}

interface Known {
  readonly changes: readonly TurnChange[];
  readonly parts: readonly UndoPart[];
  readonly rows: readonly ChangeRow[];
}

const NO_PARTS: readonly UndoPart[] = [];

/** How many tasks and batches it keeps what it worked out of. */
const MOST_KNOWN = 400;

/**
 * What each AI task and each batch of an AI tool changed in the open project, as rows with where
 * they are now (`rowsOf`): for the card of a task, the list of what happened, the notices and the
 * numbers they all say. It asks the conversation or the batch what it changed, and where neither
 * knows, as after a reload, the undo log.
 */
export class AiChanges {
  readonly #options: AiChangesOptions;
  readonly #known = new Map<Origin, Known>();
  readonly #told = new WeakMap<readonly ChatEntry[], readonly TurnChange[] | undefined>();
  readonly #logged = new WeakMap<readonly UndoPart[], readonly TurnChange[]>();

  constructor(options: AiChangesOptions) {
    this.#options = options;
  }

  /** What an origin changed, the first change of each thing first. */
  changesOf(origin: Origin): readonly TurnChange[] {
    return this.#toldOf(origin) ?? this.#changesIn(origin);
  }

  #toldOf(origin: Origin): readonly TurnChange[] | undefined {
    const entries = this.#options.entriesOf(origin);
    if (entries.length === 0) return undefined;
    if (!this.#told.has(entries)) {
      const { told, changes } = summaryOf(entries);
      this.#told.set(entries, told ? changes : undefined);
    }
    return this.#told.get(entries);
  }

  /** The same from the undo log: what is there before and after it, object by object. */
  #changesIn(origin: Origin): readonly TurnChange[] {
    const store = this.#options.store();
    const parts = store?.partsOf(origin) ?? NO_PARTS;
    const known = this.#logged.get(parts);
    if (known || parts.length === 0) return known ?? [];
    const seen = store?.beforeAfterOf(origin);
    const paths = parts.flatMap((part): readonly Path[] => part.paths);
    const changes = seen
      ? summaryOf([
          {
            role: "tool",
            name: "aq_edit",
            ok: true,
            data: { changes: describeChanges(seen.before, seen.after, paths) },
          } as unknown as ChatEntry,
        ]).changes
      : [];
    this.#logged.set(parts, changes);
    return changes;
  }

  /** The rows of an origin; of `changes`, where its card has them already. */
  rowsOf(origin: Origin, changes = this.changesOf(origin)): readonly ChangeRow[] {
    const parts = this.#options.store()?.partsOf(origin) ?? NO_PARTS;
    const known = this.#known.get(origin);
    if (known?.parts === parts && known.changes === changes) return known.rows;
    const rows = this.#asNow(origin, rowsOf(changes, parts, this.#options.store()?.getState()));
    this.#known.delete(origin);
    this.#known.set(origin, { changes, parts, rows });
    if (this.#known.size > MOST_KNOWN) {
      const [oldest] = this.#known.keys();
      if (oldest !== undefined) this.#known.delete(oldest);
    }
    return rows;
  }

  /** What is in the project where only the last of several writes of a task went, see `withNow`. */
  #asNow(origin: Origin, rows: readonly ChangeRow[]): readonly ChangeRow[] {
    const paths = rows.flatMap(({ change, fields }) => {
      const at = pathOfObject(refOf(change));
      return fields.filter(isBehind).map(({ path }) => pathOfField(at, path));
    });
    const store = this.#options.store();
    const before = paths.length > 0 ? store?.beforeAfterOf(origin)?.before : undefined;
    if (!store || !before) return rows;
    const told = new Map(
      describeChanges(before, store.getState(), paths).map((change) => [objectKey(change), change]),
    );
    return withNow(rows, ({ change }, { path, before: was }) => {
      const now = told.get(objectKey(change))?.fields?.find((field) => field.path === path);
      return now?.after ?? was;
    });
  }

  /** How many places an origin changed that are in the project now. Undefined where nobody knows. */
  tallyOf(origin: Origin): Tally | undefined {
    const rows = this.rowsOf(origin);
    return rows.length === 0 ? undefined : tallyOf(rows);
  }

  /** How many places of an origin are among these paths, see `rowsAt`. */
  rowsAt(origin: Origin, paths: readonly Path[]): readonly string[] {
    return rowsAt(this.changesOf(origin), paths);
  }

  /** What AI said of the batch of an origin that wrote this, see `saidOf`. */
  saidOf(origin: Origin, written: readonly Patch[]): string | undefined {
    return saidOf(this.#options.entriesOf(origin), written);
  }
}
