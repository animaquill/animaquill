import { Emitter } from "../workbench/emitter.ts";

export interface ChosenSnapshot {
  /** The resource that is chosen, by its id. */
  readonly selected: string | undefined;
  /** Goes up each time one is shown from elsewhere, which the list then scrolls to. */
  readonly revealed: number;
}

/** Which resource is chosen in a tab that lists some, kept outside of it so that others can. */
export class Chosen {
  readonly #emitter = new Emitter();
  #snapshot: ChosenSnapshot = { selected: undefined, revealed: 0 };

  subscribe = this.#emitter.subscribe;
  getSnapshot = (): ChosenSnapshot => this.#snapshot;

  select(id: string): void {
    if (id !== this.#snapshot.selected) this.#set({ ...this.#snapshot, selected: id });
  }

  /** Chooses a resource and brings it into view. */
  reveal(id: string): void {
    this.#set({ selected: id, revealed: this.#snapshot.revealed + 1 });
  }

  #set(snapshot: ChosenSnapshot): void {
    this.#snapshot = snapshot;
    this.#emitter.emit();
  }
}
