import type { FolderRecord, FolderRecords, ProjectLibrary, ProjectSummary } from "@animaquill/host";
import { Emitter } from "../workbench/emitter.ts";

/**
 * What the start page lists: the folders this browser knows, which are its projects, and the
 * projects that are only in this browser, as where it cannot write folders. Every project shows
 * once.
 *
 * No DOM. `composeStartList` is the rule, and `StartList` reads what it needs and keeps up.
 */

/** A project that is a folder on this computer. */
export interface FolderRow {
  /** What this browser keeps it by, see `FolderRecord.id`. */
  readonly key: string;
  readonly record: FolderRecord;
  readonly name: string;
  /** What its folder is called. */
  readonly folder: string;
  /** Milliseconds since 1970. */
  readonly openedAt: number;
  /** When it last changed, as far as its log in this browser knows. */
  readonly updatedAt: number | undefined;
  /** What it says about itself, as this browser noted it. */
  readonly description: string | undefined;
}

export interface StartLists {
  /** The most recently opened first. */
  readonly folders: readonly FolderRow[];
  /** The projects that are only in this browser, the most recently changed first. */
  readonly browser: readonly ProjectSummary[];
}

export interface StartInput {
  /**
   * The folders this browser knows, the most recently opened first: none where it cannot write
   * folders. Undefined: they cannot be read, and nothing tells which projects are folders then.
   */
  readonly records: readonly FolderRecord[] | undefined;
  /** What this browser keeps, the logs of folders among it. Undefined: it cannot be read. */
  readonly projects: readonly ProjectSummary[] | undefined;
}

/** The rule of the start page: which project shows where, once. */
export function composeStartList({ records, projects = [] }: StartInput): StartLists {
  const keptOf = new Map(projects.map((summary) => [summary.id, summary]));
  const known = new Set((records ?? []).map(({ id }) => id));
  return {
    folders: (records ?? []).map((record): FolderRow => ({
      key: record.id,
      record,
      name: record.name,
      folder: record.folder.name,
      openedAt: record.openedAt,
      updatedAt: keptOf.get(record.id)?.updatedAt,
      description: keptOf.get(record.id)?.description,
    })),
    // The log of a folder is in the browser too, and is no project of the browser. Where the
    // folders cannot be read, nothing tells the two apart: then none of them shows as one.
    browser:
      records === undefined
        ? []
        : projects.filter((summary) => summary.folder !== true && !known.has(summary.id)),
  };
}

export interface StartListSnapshot extends StartLists {
  /** Nothing was read yet. */
  readonly loading: boolean;
  /** Something could not be read: "no projects yet" is not what to say then. */
  readonly failed: boolean;
}

export interface StartListOptions {
  readonly projects: Pick<ProjectLibrary, "list">;
  /** The folders this browser knows, where it can write folders. */
  readonly records?: Pick<FolderRecords, "list">;
}

export class StartList {
  readonly #options: StartListOptions;
  readonly #emitter = new Emitter();
  #snapshot: StartListSnapshot = { loading: true, failed: false, folders: [], browser: [] };
  /** Only the last time everything was read counts. */
  #turn = 0;

  constructor(options: StartListOptions) {
    this.#options = options;
  }

  subscribe = this.#emitter.subscribe;
  getSnapshot = (): StartListSnapshot => this.#snapshot;

  /** Reads everything again. Never rejects: what cannot be read shows in the snapshot. */
  async refresh(): Promise<void> {
    const turn = ++this.#turn;
    const read = <T>(what: string, work: () => Promise<T>): Promise<T | undefined> =>
      work().catch((error: unknown) => {
        console.warn(`${what} could not be listed`, error);
        return undefined;
      });
    const { projects: library, records: folders } = this.#options;
    const [projects, records] = await Promise.all([
      read("Projects", () => library.list()),
      folders ? read("Project folders", () => folders.list()) : Promise.resolve([]),
    ]);
    if (turn !== this.#turn) return;
    this.#snapshot = {
      ...composeStartList({ records, projects }),
      loading: false,
      failed: projects === undefined || records === undefined,
    };
    this.#emitter.emit();
  }
}
