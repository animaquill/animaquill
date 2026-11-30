import {
  RepositoryRefused,
  type MoveBlocker,
  type MovePlan,
  type MovesOverview,
  type RepositoryAccess,
  type RepositoryMoves,
} from "@animaquill/host";
import { Emitter } from "../workbench/emitter.ts";
import { troubleOf } from "./move.ts";
import { repositoryNameOf, type ToPinyin } from "./repository-name.ts";
import { nameProblem, nextRepositoryName, type NameProblem } from "./repository-text.ts";
import type { RepositoryTrouble } from "./repository-watch.ts";

/**
 * Moving many projects saved to repositories of the server's own to GitHub at once (the design of
 * moving, 2.4), as the dialog of the settings shows it: every such project, chosen unless something
 * keeps it back, each into a new private repository named after it, counted one after another as
 * the dialog opens (what each takes, and what keeps it back that only counting finds), and started
 * one after another. The server moves them one at a time in the order they were started; one that
 * is kept back or turned away keeps none of the others back. No DOM.
 *
 * Names: only the rows chosen take one. Each that people did not type is its project's name ("片子"
 * as pinyin), with "-2", "-3" where an earlier chosen row has it, or GitHub has it already; worked
 * out again for all of them as any row is chosen, left out or renamed, so that one left out holds
 * no name. One people typed is theirs: where it is another chosen row's too, or GitHub's, it says so,
 * and with which row.
 *
 * Counting: only what is chosen and not kept back, one after another; a row chosen later is counted
 * then.
 */

/** Where the dialog is: reading the projects, showing them, starting them, all started. */
export type MoveManyStage = "loading" | "failed" | "ready" | "starting" | "done";

/** What keeps a name back: as `nameProblem` says, another chosen row's, or taken on GitHub. */
export type MoveManyNameProblem = NameProblem | "duplicate" | "nameTaken";

export interface MoveManyRow {
  readonly id: string;
  readonly name: string;
  readonly archives: number;
  /** How counting it goes: what it takes is known once "counted". */
  readonly counting: "waiting" | "counting" | "counted" | "failed";
  /** What it takes, once counted. */
  readonly plan: MovePlan | undefined;
  /** Large files, as counted, or as the server noted them before. */
  readonly lfsCount: number;
  readonly lfsBytes: number;
  /** What keeps it from moving, all of it: then it is not chosen, and cannot be. */
  readonly blockers: readonly MoveBlocker[];
  /** The repository it goes to, a new private one of this name. */
  readonly repo: string;
  readonly nameProblem: MoveManyNameProblem | undefined;
  /** For "duplicate": the project of the row whose name it is too. */
  readonly sameAs: string | undefined;
  readonly selected: boolean;
  /** How starting it went: "started", or why not. */
  readonly outcome: "started" | RepositoryTrouble | undefined;
}

export interface MoveManySnapshot {
  readonly stage: MoveManyStage;
  readonly rows: readonly MoveManyRow[];
  readonly failure: RepositoryTrouble | undefined;
  readonly knows: boolean;
  /** One of those chosen has large files, and the account never said it knows what they cost. */
  readonly asksKnows: boolean;
  /** The one being started now. */
  readonly startingId: string | undefined;
}

export interface MoveManyOptions {
  readonly moves: RepositoryMoves;
  readonly access: RepositoryAccess;
  readonly acknowledged: () => boolean;
  /** Chinese names as pinyin, loaded as the dialog opens. */
  readonly pinyin?: () => Promise<ToPinyin>;
  readonly now?: () => number;
}

export class MoveManyFlow {
  readonly #options: MoveManyOptions;
  readonly #emitter = new Emitter();
  #snapshot: MoveManySnapshot = {
    stage: "loading",
    rows: [],
    failure: undefined,
    knows: false,
    asksKnows: false,
    startingId: undefined,
  };
  #closed = false;
  /** The name each row's project gives, before "-2". */
  readonly #bases = new Map<string, string>();
  /** Names people typed themselves, by row: theirs, only said to be taken. */
  readonly #typed = new Map<string, string>();
  /** Names GitHub has already (lower case). */
  readonly #taken = new Set<string>();
  /** Names GitHub was asked of already (lower case). */
  readonly #asked = new Set<string>();
  /** Counting goes on, one row after another. */
  #pumping = false;

  constructor(options: MoveManyOptions) {
    this.#options = options;
  }

  subscribe = this.#emitter.subscribe;
  getSnapshot = (): MoveManySnapshot => this.#snapshot;

  #set(change: Partial<MoveManySnapshot>): void {
    if (this.#closed) return;
    const next = { ...this.#snapshot, ...change };
    const rows = change.rows ? this.#named(next.rows) : next.rows;
    const asksKnows =
      !this.#options.acknowledged() &&
      rows.some((row) => row.selected && row.outcome !== "started" && row.lfsCount > 0);
    this.#snapshot = { ...next, rows, asksKnows };
    this.#emitter.emit();
  }

  /**
   * The names of the rows, worked out again, see above: in their order, each chosen row that people
   * did not name takes its project's name, or the next one no earlier chosen row, no typed name and
   * no repository on GitHub has.
   */
  #named(rows: readonly MoveManyRow[]): MoveManyRow[] {
    const live = (row: MoveManyRow) =>
      row.selected && row.blockers.length === 0 && row.outcome !== "started";
    /** Who holds a name (lower case): a row, by its project's name. */
    const held = new Map<string, MoveManyRow>();
    for (const row of rows) if (row.outcome === "started") held.set(row.repo.toLowerCase(), row);
    // What people typed for chosen rows holds its name first: theirs.
    for (const row of rows) {
      const typed = this.#typed.get(row.id);
      if (typed !== undefined && live(row) && !held.has(typed.toLowerCase()))
        held.set(typed.toLowerCase(), row);
    }
    return rows.map((row) => {
      if (row.outcome === "started") return row;
      const typed = this.#typed.get(row.id);
      if (typed !== undefined) {
        if (!live(row))
          return { ...row, repo: typed, nameProblem: nameProblem(typed), sameAs: undefined };
        const holder = held.get(typed.toLowerCase());
        const other = holder !== undefined && holder.id !== row.id ? holder : undefined;
        const problem: MoveManyNameProblem | undefined =
          nameProblem(typed) ??
          (other ? "duplicate" : this.#taken.has(typed.toLowerCase()) ? "nameTaken" : undefined);
        return { ...row, repo: typed, nameProblem: problem, sameAs: other?.name };
      }
      const base = this.#bases.get(row.id) ?? row.repo;
      if (!live(row)) return { ...row, repo: base, nameProblem: undefined, sameAs: undefined };
      const busy = (name: string) =>
        held.has(name.toLowerCase()) || this.#taken.has(name.toLowerCase());
      let repo: string | undefined = base;
      for (let tried = 1; repo !== undefined && busy(repo); tried += 1)
        repo = nextRepositoryName(base, tried);
      if (repo === undefined)
        return { ...row, repo: base, nameProblem: "nameTaken", sameAs: undefined };
      held.set(repo.toLowerCase(), row);
      return { ...row, repo, nameProblem: undefined, sameAs: undefined };
    });
  }

  #row(id: string, change: Partial<MoveManyRow>): void {
    this.#set({
      rows: this.#snapshot.rows.map((row) => (row.id === id ? { ...row, ...change } : row)),
    });
  }

  #rowOf(id: string): MoveManyRow | undefined {
    return this.#snapshot.rows.find((row) => row.id === id);
  }

  /** Reads the projects, names their repositories, and counts those chosen, one after another. */
  async open(): Promise<void> {
    const overview = this.#options.moves.overview;
    if (!overview) {
      this.#set({ stage: "failed", failure: "unavailable" });
      return;
    }
    this.#set({ stage: "loading", failure: undefined });
    let toPinyin: ToPinyin | undefined;
    let said: MovesOverview;
    try {
      [said] = await Promise.all([
        overview.call(this.#options.moves),
        this.#options
          .pinyin?.()
          .then((loaded) => {
            toPinyin = loaded;
          })
          // Without it Chinese names come out as the day: people can change them.
          .catch(() => {}),
      ]);
    } catch (error) {
      this.#set({ stage: "failed", failure: troubleOf(error) });
      return;
    }
    if (this.#closed) return;
    const now = this.#options.now?.() ?? Date.now();
    const rows = said.here.map((project): MoveManyRow => {
      const base = repositoryNameOf(project.name, toPinyin, now);
      this.#bases.set(project.id, base);
      return {
        id: project.id,
        name: project.name,
        archives: project.archives,
        counting: "waiting",
        plan: undefined,
        lfsCount: project.lfs.count,
        lfsBytes: project.lfs.bytes,
        blockers: project.blockers,
        repo: base,
        nameProblem: undefined,
        sameAs: undefined,
        selected: project.blockers.length === 0,
        outcome: undefined,
      };
    });
    this.#set({ stage: "ready", rows });
    await this.#pump();
  }

  /** Counts what is chosen and not counted yet, one after another, and asks GitHub of its name. */
  async #pump(): Promise<void> {
    if (this.#pumping) return;
    this.#pumping = true;
    try {
      for (;;) {
        if (this.#closed) return;
        const next = this.#snapshot.rows.find(
          (row) => row.selected && row.blockers.length === 0 && row.counting === "waiting",
        );
        if (!next) break;
        await this.#count(next.id);
        await this.#checkNames();
      }
    } finally {
      this.#pumping = false;
    }
  }

  async #count(id: string): Promise<void> {
    this.#row(id, { counting: "counting" });
    try {
      const status = await this.#options.moves.plan(id);
      const plan = status.plan;
      const row = this.#rowOf(id);
      if (!row) return;
      const blockers = [...row.blockers];
      for (const each of plan?.blockers ?? [])
        if (!blockers.some((known) => known.code === each.code)) blockers.push(each);
      this.#row(id, {
        counting: "counted",
        plan,
        ...(plan && { lfsCount: plan.lfs.count, lfsBytes: plan.lfs.bytes }),
        blockers,
        ...(blockers.length > 0 && { selected: false }),
      });
    } catch (error) {
      const code = troubleOf(error);
      // Kept back by what the server says of it: not chosen. Anything else is tried as it starts.
      if (code === "localBroken" || code === "notLocal")
        this.#row(id, {
          counting: "failed",
          blockers: [{ code: code === "localBroken" ? "localBroken" : "notLocal" }],
          selected: false,
        });
      else this.#row(id, { counting: "failed" });
    }
  }

  /** Asks GitHub of the names of the chosen rows it was not asked of yet: one it has is "-2" then. */
  async #checkNames(): Promise<void> {
    for (let rounds = 0; rounds < 50; rounds += 1) {
      const ask = this.#snapshot.rows.find(
        (row) =>
          row.selected &&
          row.outcome !== "started" &&
          (row.counting === "counted" || row.counting === "failed") &&
          nameProblem(row.repo) === undefined &&
          !this.#asked.has(row.repo.toLowerCase()),
      );
      if (!ask || this.#closed) return;
      const name = ask.repo.toLowerCase();
      this.#asked.add(name);
      try {
        const said = await this.#options.access.check({ create: { name: ask.repo } });
        if (!said.ok && said.reason === "nameTaken") {
          this.#taken.add(name);
          this.#set({ rows: this.#snapshot.rows });
        }
      } catch {
        // Not known now: starting says so where it is.
      }
    }
  }

  /** Whether a row can be chosen: nothing keeps it back, and it was not started already. */
  static choosable(row: MoveManyRow): boolean {
    return row.blockers.length === 0 && row.outcome !== "started";
  }

  toggle(id: string, selected: boolean): void {
    const row = this.#rowOf(id);
    if (!row || !MoveManyFlow.choosable(row) || this.#snapshot.stage === "starting") return;
    this.#row(id, { selected });
    void this.#pump();
  }

  setAll(selected: boolean): void {
    if (this.#snapshot.stage === "starting") return;
    this.#set({
      rows: this.#snapshot.rows.map((row) =>
        MoveManyFlow.choosable(row) ? { ...row, selected } : row,
      ),
    });
    void this.#pump();
  }

  /** A name people typed for the repository of a row: theirs from now on. */
  rename(id: string, repo: string): void {
    if (this.#snapshot.stage === "starting") return;
    const row = this.#rowOf(id);
    if (!row || row.outcome === "started") return;
    const trimmed = repo.trim();
    this.#typed.set(id, trimmed);
    this.#row(id, { outcome: undefined });
    void this.#checkNames();
  }

  setKnows(knows: boolean): void {
    this.#set({ knows });
  }

  /** The rows chosen that are still to start. */
  get chosen(): readonly MoveManyRow[] {
    return this.#snapshot.rows.filter((row) => row.selected && row.outcome !== "started");
  }

  /** What the chosen ones take, as counted (or noted, until they are). */
  get totals(): { readonly count: number; readonly lfsBytes: number; readonly bytes: number } {
    const chosen = this.chosen;
    return {
      count: chosen.length,
      lfsBytes: chosen.reduce((sum, row) => sum + row.lfsBytes, 0),
      bytes: chosen.reduce((sum, row) => sum + row.lfsBytes + (row.plan?.gitBytes ?? 0), 0),
    };
  }

  /** How far counting the chosen ones got: how many are counted, of how many. */
  get counting(): { readonly done: number; readonly of: number } {
    const chosen = this.chosen;
    return {
      done: chosen.filter((row) => row.counting === "counted" || row.counting === "failed").length,
      of: chosen.length,
    };
  }

  /** Whether everything chosen was counted. */
  get counted(): boolean {
    const { done, of } = this.counting;
    return done === of;
  }

  get canStart(): boolean {
    const { stage, asksKnows, knows } = this.#snapshot;
    const chosen = this.chosen;
    return (
      stage === "ready" &&
      chosen.length > 0 &&
      this.counted &&
      chosen.every((row) => row.nameProblem === undefined) &&
      (!asksKnows || knows)
    );
  }

  /**
   * Starts the chosen ones, one after another, in the order shown: the server moves them in that
   * order, one at a time. A name GitHub has already gets the next one, where people did not type
   * it. Resolves to how many started; the dialog stays where any did not, saying why at each.
   */
  async start(): Promise<number> {
    if (!this.canStart) return 0;
    const acknowledged = this.#snapshot.asksKnows && this.#snapshot.knows;
    this.#set({ stage: "starting", failure: undefined });
    let started = 0;
    for (const chosen of this.chosen) {
      if (this.#closed) return started;
      this.#set({ startingId: chosen.id });
      for (let tries = 0; tries < 9; tries += 1) {
        const row = this.#rowOf(chosen.id)!;
        try {
          await this.#options.moves.start(
            row.id,
            { create: { name: row.repo } },
            { ...(acknowledged && { acknowledged: true }) },
          );
          this.#row(row.id, { outcome: "started", nameProblem: undefined });
          started += 1;
          break;
        } catch (error) {
          const code = troubleOf(error);
          if (code === "nameTaken") {
            this.#taken.add(row.repo.toLowerCase());
            this.#set({ rows: this.#snapshot.rows });
            // Named anew where people did not name it: tried again with that.
            if (!this.#typed.has(row.id) && this.#rowOf(row.id)?.nameProblem === undefined)
              continue;
          }
          if (error instanceof RepositoryRefused && error.code === "blocked")
            this.#row(row.id, {
              outcome: "blocked",
              blockers: error.blockers ?? [{ code: "blocked" }],
              selected: false,
            });
          else this.#row(row.id, { outcome: code });
          // Not said to know what large files cost: none of the rest goes either.
          if (code === "notAcknowledged") {
            this.#set({ stage: "ready", startingId: undefined, knows: false });
            return started;
          }
          break;
        }
      }
    }
    const left = this.chosen.length;
    this.#set({ stage: left === 0 ? "done" : "ready", startingId: undefined });
    return started;
  }

  close(): void {
    this.#closed = true;
  }
}
