import { MOVING_PHASES, type MovesOverview, type RepositoryMoves } from "@animaquill/host";
import { Emitter } from "../workbench/emitter.ts";
import {
  pageRepositoryEnvironment,
  type RepositoryEnvironment,
  type RepositoryTrouble,
} from "./repository-watch.ts";
import { troubleOf } from "./move.ts";

/**
 * How the moves of a person's projects saved to repositories of the server's own go, all of them
 * at once (`RepositoryMoves.overview`): what the start page shows on each card that moves, and the
 * settings say of the projects still saved there. Asked while something shows it (`look`): every
 * few seconds while a move goes by itself, every minute while those there wait for people, not at
 * all once none moves, until something says one does (`heard`). No DOM.
 */

/** A move on its way, as the overview has it. */
export type MoveSummary = MovesOverview["moves"][number];

/** The phases in which a move goes on by itself, as against waiting for people. */
const GOING: ReadonlySet<string> = new Set([
  "pushing",
  "uploading",
  "catchingUp",
  "switching",
  "waiting",
]);

export interface MovesOverviewTiming {
  /** While a move goes by itself. */
  readonly goingMs: number;
  /** While those on their way wait for people, paused or stopped. */
  readonly heldMs: number;
}

export const MOVES_OVERVIEW_TIMING: MovesOverviewTiming = { goingMs: 4000, heldMs: 60_000 };

export interface MovesOverviewSnapshot {
  readonly overview: MovesOverview | undefined;
  readonly trouble: RepositoryTrouble | undefined;
  /** The moves by project, for the cards. */
  readonly byProject: ReadonlyMap<string, MoveSummary>;
}

const EMPTY: MovesOverviewSnapshot = {
  overview: undefined,
  trouble: undefined,
  byProject: new Map(),
};

export class MovesOverviewWatch {
  readonly #moves: RepositoryMoves;
  readonly #env: RepositoryEnvironment;
  readonly #timing: MovesOverviewTiming;
  readonly #emitter = new Emitter();
  #snapshot: MovesOverviewSnapshot = EMPTY;
  #lookers = 0;
  #timer: unknown;
  #asking: Promise<void> | undefined;
  #closed = false;
  #stopVisible: (() => void) | undefined;

  constructor(options: {
    readonly moves: RepositoryMoves;
    readonly environment?: RepositoryEnvironment;
    readonly timing?: Partial<MovesOverviewTiming>;
  }) {
    this.#moves = options.moves;
    this.#env = options.environment ?? pageRepositoryEnvironment();
    this.#timing = { ...MOVES_OVERVIEW_TIMING, ...options.timing };
    this.#stopVisible = this.#env.onVisible(() => {
      if (this.#lookers > 0) void this.refresh();
    });
  }

  subscribe = this.#emitter.subscribe;
  getSnapshot = (): MovesOverviewSnapshot => this.#snapshot;

  /** Something shows the moves: asked now, and as above until it stops (the result). */
  look(): () => void {
    this.#lookers += 1;
    void this.refresh();
    let stopped = false;
    return () => {
      if (stopped) return;
      stopped = true;
      this.#lookers -= 1;
      this.#schedule();
    };
  }

  /** Something says a move started or goes: asked again now where it is not followed yet. */
  heard(project: string): void {
    if (this.#closed || this.#lookers === 0) return;
    if (!this.#snapshot.byProject.has(project) && this.#asking === undefined) void this.refresh();
  }

  refresh(): Promise<void> {
    if (this.#closed) return Promise.resolve();
    this.#asking ??= this.#ask().finally(() => {
      this.#asking = undefined;
      this.#schedule();
    });
    return this.#asking;
  }

  async #ask(): Promise<void> {
    const overview = this.#moves.overview;
    if (!overview) return;
    try {
      const said = await overview.call(this.#moves);
      if (this.#closed) return;
      this.#snapshot = {
        overview: said,
        trouble: undefined,
        byProject: new Map(
          said.moves.filter((move) => MOVING_PHASES.has(move.phase)).map((move) => [move.id, move]),
        ),
      };
    } catch (error) {
      if (this.#closed) return;
      this.#snapshot = { ...this.#snapshot, trouble: troubleOf(error) };
    }
    this.#emitter.emit();
  }

  #schedule(): void {
    this.#env.clearTimeout(this.#timer);
    this.#timer = undefined;
    if (this.#closed || this.#lookers === 0 || this.#asking !== undefined) return;
    if (this.#snapshot.trouble === "signedOut" || !this.#env.isVisible()) return;
    const moves = [...this.#snapshot.byProject.values()];
    if (moves.length === 0 && this.#snapshot.trouble === undefined) return;
    const wait = moves.some((move) => GOING.has(move.phase))
      ? this.#timing.goingMs
      : this.#timing.heldMs;
    this.#timer = this.#env.setTimeout(() => {
      this.#timer = undefined;
      if (this.#env.isVisible()) void this.refresh();
    }, wait);
  }

  close(): void {
    this.#closed = true;
    this.#stopVisible?.();
    this.#env.clearTimeout(this.#timer);
  }
}
