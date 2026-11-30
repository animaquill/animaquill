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
 * keeps it back, each into a new private repository named after it (the same name twice, or one
 * GitHub has already, gets "-2", "-3"), counted one after another as the dialog opens (what each
 * takes, and what keeps it back that only counting finds), and started one after another. The
 * server moves them one at a time in the order they were started; one that is kept back or turned
 * away keeps none of the others back. No DOM.
 */

/** Where the dialog is: reading the projects, showing them, starting them, all started. */
export type MoveManyStage = "loading" | "failed" | "ready" | "starting" | "done";

/** What keeps a name back: as `nameProblem` says, used twice in the dialog, or taken on GitHub. */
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

/** What starting turns away that is about the name, which another name helps. */
const NAME_REFUSALS: ReadonlySet<string> = new Set(["nameTaken", "invalidName"]);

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
  /** Names people typed themselves: not changed for them, only said to be taken. */
  readonly #typed = new Set<string>();

  constructor(options: MoveManyOptions) {
    this.#options = options;
  }

  subscribe = this.#emitter.subscribe;
  getSnapshot = (): MoveManySnapshot => this.#snapshot;

  #set(change: Partial<MoveManySnapshot>): void {
    if (this.#closed) return;
    const next = { ...this.#snapshot, ...change };
    const asksKnows =
      !this.#options.acknowledged() &&
      next.rows.some((row) => row.selected && row.outcome !== "started" && row.lfsCount > 0);
    this.#snapshot = { ...next, asksKnows };
    this.#emitter.emit();
  }

  #row(id: string, change: Partial<MoveManyRow>): void {
    this.#set({
      rows: this.#snapshot.rows.map((row) => (row.id === id ? { ...row, ...change } : row)),
    });
  }

  #rowOf(id: string): MoveManyRow | undefined {
    return this.#snapshot.rows.find((row) => row.id === id);
  }

  /** Reads the projects, names their repositories, and counts each, one after another. */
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
    const used = new Set<string>();
    const rows = said.here.map((project): MoveManyRow => {
      const base = repositoryNameOf(project.name, toPinyin, now);
      let repo = base;
      for (let tried = 1; used.has(repo.toLowerCase()); tried += 1)
        repo = nextRepositoryName(base, tried) ?? `${base}-${tried + 1}`;
      used.add(repo.toLowerCase());
      return {
        id: project.id,
        name: project.name,
        archives: project.archives,
        counting: "waiting",
        plan: undefined,
        lfsCount: project.lfs.count,
        lfsBytes: project.lfs.bytes,
        blockers: project.blockers,
        repo,
        nameProblem: undefined,
        selected: project.blockers.length === 0,
        outcome: undefined,
      };
    });
    this.#set({ stage: "ready", rows });
    for (const row of rows) {
      if (this.#closed) return;
      await this.#count(row.id);
      await this.#checkName(row.id);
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

  /** Asks GitHub whether the name is free, and takes the next one where it is not. */
  async #checkName(id: string): Promise<void> {
    for (let tried = 1; tried <= 9; tried += 1) {
      const row = this.#rowOf(id);
      if (!row || this.#closed || row.nameProblem !== undefined) return;
      let taken = false;
      try {
        const said = await this.#options.access.check({ create: { name: row.repo } });
        taken = !said.ok && said.reason === "nameTaken";
      } catch {
        // Not known now: starting says so where it is.
        return;
      }
      if (!taken) return;
      if (this.#typed.has(id)) {
        this.#row(id, { nameProblem: "nameTaken" });
        return;
      }
      const next = this.#nextFree(row.repo, id);
      if (next === undefined) {
        this.#row(id, { nameProblem: "nameTaken" });
        return;
      }
      this.#row(id, { repo: next });
    }
  }

  /** The next name after `name` that no other row has. */
  #nextFree(name: string, id: string): string | undefined {
    const base = name.replace(/-\d+$/, "");
    const others = new Set(
      this.#snapshot.rows.filter((row) => row.id !== id).map((row) => row.repo.toLowerCase()),
    );
    const match = /-(\d+)$/.exec(name);
    for (let tried = match ? Number(match[1]) : 1; tried < 9; tried += 1) {
      const next = nextRepositoryName(base, tried);
      if (next === undefined) return undefined;
      if (!others.has(next.toLowerCase())) return next;
    }
    return undefined;
  }

  /** Whether a row can be chosen: nothing keeps it back, and it was not started already. */
  static choosable(row: MoveManyRow): boolean {
    return row.blockers.length === 0 && row.outcome !== "started";
  }

  toggle(id: string, selected: boolean): void {
    const row = this.#rowOf(id);
    if (!row || !MoveManyFlow.choosable(row) || this.#snapshot.stage === "starting") return;
    this.#row(id, { selected });
  }

  setAll(selected: boolean): void {
    if (this.#snapshot.stage === "starting") return;
    this.#set({
      rows: this.#snapshot.rows.map((row) =>
        MoveManyFlow.choosable(row) ? { ...row, selected } : row,
      ),
    });
  }

  /** A name people typed for the repository of a row. */
  rename(id: string, repo: string): void {
    if (this.#snapshot.stage === "starting") return;
    this.#typed.add(id);
    const trimmed = repo.trim();
    const duplicate = this.#snapshot.rows.some(
      (row) => row.id !== id && row.repo.toLowerCase() === trimmed.toLowerCase(),
    );
    this.#row(id, {
      repo: trimmed,
      nameProblem: nameProblem(trimmed) ?? (duplicate ? "duplicate" : undefined),
      ...(this.#rowOf(id)?.outcome !== "started" && { outcome: undefined }),
    });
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

  /** Whether everything chosen was counted. */
  get counted(): boolean {
    return this.chosen.every((row) => row.counting === "counted" || row.counting === "failed");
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
   * order, one at a time. A name GitHub has already gets the next one. Resolves to how many
   * started; the dialog stays where any did not, saying why at each.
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
          if (code === "nameTaken" && !this.#typed.has(row.id)) {
            const next = this.#nextFree(row.repo, row.id);
            if (next !== undefined) {
              this.#row(row.id, { repo: next });
              continue;
            }
          }
          if (error instanceof RepositoryRefused && error.code === "blocked")
            this.#row(row.id, {
              outcome: "blocked",
              blockers: error.blockers ?? [{ code: "blocked" }],
              selected: false,
            });
          else if (NAME_REFUSALS.has(code))
            this.#row(row.id, {
              outcome: code,
              nameProblem: code === "nameTaken" ? "nameTaken" : "characters",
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
