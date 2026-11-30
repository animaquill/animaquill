import { RepositoryRefused, type MovedCopyCheck, type RepositoryMoves } from "@animaquill/host";
import { Emitter } from "../workbench/emitter.ts";
import { troubleOf } from "./move.ts";
import type { RepositoryTrouble } from "./repository-watch.ts";

/**
 * Taking away the repository of the server's own a project was moved to GitHub from, as the dialog
 * of the properties does it ("删掉…"): the server looks first whether all of it is on GitHub, and
 * what of it GitHub does not have, which people see before they choose; and looks again as it takes
 * it away, which it does only where nothing changed. No DOM.
 */

/** Looking, shown, could not look, being taken away, gone. */
export type MovedCopyStage = "checking" | "ready" | "failed" | "removing" | "removed";

export interface MovedCopySnapshot {
  readonly stage: MovedCopyStage;
  /** What the server found, the last time it looked. */
  readonly check: MovedCopyCheck | undefined;
  /** Why looking or taking it away did not go, where it is not what keeps the copy. */
  readonly failure: RepositoryTrouble | undefined;
  /** How much went, once gone. */
  readonly removed: number | undefined;
}

export class MovedCopyFlow {
  readonly #moves: RepositoryMoves;
  readonly project: string;
  readonly #emitter = new Emitter();
  #snapshot: MovedCopySnapshot = {
    stage: "checking",
    check: undefined,
    failure: undefined,
    removed: undefined,
  };
  #closed = false;
  #turn = 0;

  constructor(options: { readonly moves: RepositoryMoves; readonly project: string }) {
    this.#moves = options.moves;
    this.project = options.project;
  }

  subscribe = this.#emitter.subscribe;
  getSnapshot = (): MovedCopySnapshot => this.#snapshot;

  #set(change: Partial<MovedCopySnapshot>): void {
    if (this.#closed) return;
    this.#snapshot = { ...this.#snapshot, ...change };
    this.#emitter.emit();
  }

  /** Has the server look, as the dialog opens and where people ask again. */
  async check(): Promise<void> {
    const copy = this.#moves.copy;
    const turn = ++this.#turn;
    this.#set({ stage: "checking", failure: undefined });
    if (!copy) {
      this.#set({ stage: "failed", failure: "unavailable" });
      return;
    }
    try {
      const check = await copy.call(this.#moves, this.project);
      if (turn !== this.#turn) return;
      this.#set({ stage: "ready", check });
    } catch (error) {
      if (turn !== this.#turn) return;
      this.#set({ stage: "failed", failure: troubleOf(error) });
    }
  }

  get canRemove(): boolean {
    const { stage, check } = this.#snapshot;
    return stage === "ready" && check !== undefined && check.problems.length === 0;
  }

  /**
   * Takes it away. Resolves to how many bytes went; undefined where it did not, and the dialog
   * says why (what the server found keeps it: the check as it is now).
   */
  async remove(): Promise<number | undefined> {
    const removeCopy = this.#moves.removeCopy;
    const seen = this.#snapshot.check;
    if (!this.canRemove || !removeCopy || !seen) return undefined;
    this.#turn += 1;
    this.#set({ stage: "removing", failure: undefined });
    try {
      // What people saw goes with it, or nothing goes.
      const { bytes } = await removeCopy.call(this.#moves, this.project, seen.confirm);
      this.#set({ stage: "removed", removed: bytes });
      return bytes;
    } catch (error) {
      if (
        error instanceof RepositoryRefused &&
        (error.code === "copyKept" || error.code === "copyChanged") &&
        error.copy
      ) {
        // As the server found it now, for people to look at again.
        this.#set({
          stage: "ready",
          check: { ...seen, ...error.copy, checkedAt: Date.now() },
          failure: error.code === "copyChanged" ? "copyChanged" : undefined,
        });
      } else this.#set({ stage: "ready", failure: troubleOf(error) });
      return undefined;
    }
  }

  close(): void {
    this.#closed = true;
    this.#turn += 1;
  }
}
