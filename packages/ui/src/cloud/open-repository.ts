import {
  CloudSignedOut,
  type AccountAccess,
  type LocalRepository,
  type RepositoryAccess,
  type RepositoryChoice,
} from "@animaquill/host";
import { Emitter } from "../workbench/emitter.ts";
import { unusableReason, type ChoiceRefusal, type UnusableReason } from "./repository-text.ts";

/**
 * "从仓库打开" (the design of U1, 2.2): people choose a repository, and it opens as the project of
 * theirs that it is already, or comes back as a new one from what it has, or, empty, gets a new
 * project. On GitHub the list is the repositories the App may touch; where the server keeps every
 * project in a repository of its own, it is those of them that no project is saved to. A server
 * that has both lists either, by `source`, once it has any of its own to restore. What a
 * repository with files has at its top only the platform says, so a repository people select is
 * asked about once. No DOM: the dialog shows the snapshot.
 */

/** What the button does for the repository people selected. */
export type OpeningAction =
  /** It is a project of theirs already: that one opens. */
  | { readonly kind: "open"; readonly project: { readonly id: string; readonly name: string } }
  /** It has a project at its top: that comes back as a new project of the platform, and opens. */
  | { readonly kind: "restore" }
  /** It can take a project: a new one is made, saved to it. */
  | { readonly kind: "create" };

export type RowState =
  | { readonly kind: "action"; readonly action: OpeningAction }
  /** The platform is being asked about it. */
  | { readonly kind: "checking" }
  | {
      readonly kind: "unusable";
      readonly reason: UnusableReason;
      readonly refusal: ChoiceRefusal | undefined;
    };

export type OpeningRow =
  | { readonly id: string; readonly kind: "github"; readonly choice: RepositoryChoice }
  | { readonly id: string; readonly kind: "local"; readonly repository: LocalRepository };

/** Where the repositories of the list are: on GitHub, or the server's own. */
export type OpeningSource = "github" | "local";

export interface OpeningSnapshot {
  /** Which of `sources` is listed. */
  readonly source: OpeningSource;
  /**
   * Where people can choose from: both where the server keeps repositories of its own besides
   * GitHub and has any of them to restore, otherwise only the one there is.
   */
  readonly sources: readonly OpeningSource[];
  /**
   * There can be two (GitHub, and repositories of the server's own): the dialog keeps the place
   * of the switch from the start, so that nothing moves as it comes.
   */
  readonly maySwitch: boolean;
  readonly list: "idle" | "loading" | "ready" | "failed";
  readonly rows: readonly OpeningRow[];
  readonly more: boolean;
  readonly manageUrl: string | undefined;
  readonly filter: string;
  readonly selected: string | undefined;
  /** What each repository is, as far as it is known, by the id of its row. */
  readonly states: ReadonlyMap<string, RowState>;
  /** What has to happen before anything can be listed. */
  readonly need: "signIn" | "installApp" | undefined;
}

export interface RepositoryOpeningOptions {
  /** GitHub's repositories, where projects are saved there. */
  readonly access?: RepositoryAccess | undefined;
  /**
   * The repositories of the server's own that no project is saved to: where it keeps every
   * project in one, or, next to `access`, where it keeps some there besides GitHub.
   */
  readonly localRepositories?: (() => Promise<readonly LocalRepository[]>) | undefined;
  readonly account?: AccountAccess | undefined;
}

const RESTORE = { kind: "action", action: { kind: "restore" } } as const satisfies RowState;
const CREATE = { kind: "action", action: { kind: "create" } } as const satisfies RowState;
const CHECKING = { kind: "checking" } as const satisfies RowState;

/** What the list alone says about a repository of GitHub, or undefined where the platform has to. */
function listedState(choice: RepositoryChoice): RowState | undefined {
  if (choice.linkedProject) {
    return { kind: "action", action: { kind: "open", project: choice.linkedProject } };
  }
  const reason = unusableReason(choice, undefined, undefined);
  if (reason) return { kind: "unusable", reason, refusal: undefined };
  return choice.empty ? CREATE : undefined;
}

export class RepositoryOpening {
  readonly #options: RepositoryOpeningOptions;
  readonly #emitter = new Emitter();
  #snapshot: OpeningSnapshot;
  #page = 0;
  #closed = false;
  /** The turn of the list: one of a source people left is not shown. */
  #turn = 0;
  /** People chose which repositories are listed: nothing switches by itself from then on. */
  #chosen = false;
  /** The server's own, as asked for whether to offer them next to GitHub's. */
  #own: Promise<readonly LocalRepository[]> | undefined;

  constructor(options: RepositoryOpeningOptions) {
    this.#options = options;
    const source = options.access ? "github" : "local";
    this.#snapshot = {
      source,
      sources: [source],
      maySwitch: options.access !== undefined && options.localRepositories !== undefined,
      list: "idle",
      rows: [],
      more: false,
      manageUrl: undefined,
      filter: "",
      selected: undefined,
      states: new Map(),
      need: this.#needOf(source),
    };
  }

  subscribe = this.#emitter.subscribe;
  getSnapshot = (): OpeningSnapshot => this.#snapshot;

  #needOf(source = this.#snapshot.source): OpeningSnapshot["need"] {
    const who = this.#options.account?.getSnapshot();
    if (who?.status === "signedOut") return "signIn";
    // The App is GitHub's: the server's own repositories need none of it.
    if (
      source === "github" &&
      this.#options.access &&
      who?.status === "signedIn" &&
      who.appInstalled === false
    ) {
      return "installApp";
    }
    return undefined;
  }

  /** The rows the filter leaves, in the order of the list. */
  get shown(): readonly OpeningRow[] {
    const wanted = this.#snapshot.filter.trim().toLowerCase();
    if (wanted === "") return this.#snapshot.rows;
    return this.#snapshot.rows.filter((row) =>
      (row.kind === "github" ? row.choice.fullName : row.repository.name)
        .toLowerCase()
        .includes(wanted),
    );
  }

  get selectedRow(): OpeningRow | undefined {
    const { selected, rows } = this.#snapshot;
    return rows.find(({ id }) => id === selected);
  }

  /** What the button does now: nothing while it is not known, or where nothing can be done. */
  get action(): OpeningAction | undefined {
    const { selected, states } = this.#snapshot;
    // What the filter hides is not what people look at: nothing to do with it.
    if (selected !== undefined && !this.shown.some(({ id }) => id === selected)) return undefined;
    const state = selected === undefined ? undefined : states.get(selected);
    return state?.kind === "action" ? state.action : undefined;
  }

  stateOf(row: OpeningRow): RowState | undefined {
    return this.#snapshot.states.get(row.id);
  }

  /** Lists the first page again, as at first and after "刷新". */
  async refresh(): Promise<void> {
    this.#page = 0;
    this.#own = undefined;
    // Next to GitHub: whether the server has any of its own to restore, asked once more.
    if (this.#options.access && this.#options.localRepositories) void this.#offerOwn();
    this.#set({ need: this.#needOf() });
    if (this.#snapshot.need) return void (await this.#ownFirst());
    await this.#load(true);
  }

  /** Lists the repositories of `source` in place of those of the other one, as people chose. */
  async setSource(source: OpeningSource): Promise<void> {
    this.#chosen = true;
    await this.#switchTo(source);
  }

  /**
   * Where GitHub has nothing to open yet (the App is not installed, or nothing is listed) and the
   * server has its own to restore: those, until people choose for themselves.
   */
  async #ownFirst(): Promise<void> {
    const { source, sources, need, list, rows } = this.#snapshot;
    if (this.#chosen || this.#closed || source !== "github" || !sources.includes("local")) return;
    const nothing = need === "installApp" || (list === "ready" && rows.length === 0);
    if (nothing) await this.#switchTo("local");
  }

  async #switchTo(source: OpeningSource): Promise<void> {
    const { sources } = this.#snapshot;
    if (source === this.#snapshot.source || !sources.includes(source)) return;
    this.#page = 0;
    this.#turn++;
    this.#set({
      source,
      list: "idle",
      rows: [],
      more: false,
      manageUrl: undefined,
      selected: undefined,
      states: new Map(),
      need: this.#needOf(source),
    });
    if (this.#snapshot.need) return;
    await this.#load(true);
  }

  /** The server's own repositories, asked once until the list is read again. */
  #ownRepositories(): Promise<readonly LocalRepository[]> {
    this.#own ??= this.#options.localRepositories?.() ?? Promise.resolve([]);
    return this.#own;
  }

  /** Offers the server's own next to GitHub's, where it has any to restore. */
  async #offerOwn(): Promise<void> {
    let found: readonly LocalRepository[];
    try {
      found = await this.#ownRepositories();
    } catch {
      // Not offered while they cannot be read: GitHub's are there all the same.
      this.#own = undefined;
      return;
    }
    if (this.#closed) return;
    const has = this.#snapshot.sources.includes("local");
    if (found.length > 0 && !has) this.#set({ sources: ["github", "local"] });
    // None left, as the last one was restored: only where they are not what is listed.
    else if (found.length === 0 && has && this.#snapshot.source !== "local")
      this.#set({ sources: ["github"] });
    await this.#ownFirst();
  }

  async more(): Promise<void> {
    if (!this.#snapshot.more || this.#snapshot.list === "loading") return;
    await this.#load(false);
  }

  async #load(first: boolean): Promise<void> {
    const { access } = this.#options;
    const turn = this.#turn;
    const gone = () => this.#closed || turn !== this.#turn;
    this.#set({ list: "loading" });
    try {
      if (access && this.#snapshot.source === "github") {
        const page = this.#page + 1;
        const listed = await access.list(page);
        if (gone()) return;
        this.#page = listed.page;
        const rows: OpeningRow[] = listed.repositories.map((choice) => ({
          id: String(choice.id),
          kind: "github",
          choice,
        }));
        const states = new Map(first ? [] : this.#snapshot.states);
        for (const row of rows) {
          const known = row.kind === "github" ? listedState(row.choice) : undefined;
          if (known) states.set(row.id, known);
        }
        this.#set({
          list: "ready",
          rows: first ? rows : [...this.#snapshot.rows, ...rows],
          more: listed.more,
          manageUrl: listed.manageUrl,
          states,
          ...(first && { selected: undefined }),
        });
        if (first) void this.#ownFirst();
      } else {
        const found = await this.#ownRepositories();
        if (gone()) return;
        const rows: OpeningRow[] = found.map((repository) => ({
          id: repository.dir,
          kind: "local",
          repository,
        }));
        // Each of them has a project that no project of the platform is saved to: it comes back.
        const states = new Map<string, RowState>(rows.map(({ id }) => [id, RESTORE]));
        this.#set({ list: "ready", rows, more: false, states, selected: undefined });
      }
    } catch (error) {
      if (gone()) return;
      // Asked again next time.
      if (this.#snapshot.source === "local") this.#own = undefined;
      if (error instanceof CloudSignedOut) this.#set({ list: "idle", need: "signIn" });
      else this.#set({ list: "failed" });
    }
  }

  setFilter(filter: string): void {
    this.#set({ filter });
  }

  /** Selects a repository, and asks the platform about it where the list could not say. */
  select(id: string): void {
    const row = this.#snapshot.rows.find((each) => each.id === id);
    if (!row) return;
    const state = this.#snapshot.states.get(id);
    if (state?.kind === "unusable") return;
    this.#set({ selected: id });
    if (state === undefined && row.kind === "github") void this.#check(row);
  }

  async #check(row: Extract<OpeningRow, { kind: "github" }>): Promise<void> {
    const access = this.#options.access;
    if (!access) return;
    const turn = this.#turn;
    this.#setState(row.id, CHECKING);
    let said: RowState | undefined;
    try {
      const check = await access.check({
        existing: { id: row.choice.id },
        // Whether it is public is said when it comes back: here only what it has counts.
        ...(!row.choice.private && { confirmPublic: true }),
      });
      if (check.ok) said = CREATE;
      else if (check.reason === "hasProject") said = RESTORE;
      else {
        const refusal: ChoiceRefusal = {
          code: check.reason as ChoiceRefusal["code"],
          ...(check.files && { files: check.files }),
          ...(check.project && { project: check.project }),
        };
        if (check.reason === "linkedElsewhere" && check.project) {
          said = { kind: "action", action: { kind: "open", project: check.project } };
        } else {
          const reason = unusableReason(row.choice, refusal, undefined) ?? "notFound";
          said = { kind: "unusable", reason, refusal };
        }
      }
    } catch {
      // The platform could not say: asked again when people select it again.
      said = undefined;
    }
    if (this.#closed || turn !== this.#turn) return;
    const states = new Map(this.#snapshot.states);
    if (said) states.set(row.id, said);
    else states.delete(row.id);
    const gone = said?.kind === "unusable" && this.#snapshot.selected === row.id;
    this.#set({ states, ...(gone && { selected: undefined }) });
  }

  #setState(id: string, state: RowState): void {
    this.#set({ states: new Map(this.#snapshot.states).set(id, state) });
  }

  close(): void {
    this.#closed = true;
  }

  #set(change: Partial<OpeningSnapshot>): void {
    this.#snapshot = { ...this.#snapshot, ...change };
    this.#emitter.emit();
  }
}
