import { Emitter } from "../workbench/emitter.ts";

/** The field of a property that the keyboard should go to. */
export interface AskedField {
  readonly clip: string;
  readonly path: string;
}

/** What asks for a field that does not come up is over: later it would take the keyboard away. */
const LASTS = 3000;

/**
 * Something elsewhere made a clip whose words people type next: once its properties show, the
 * keyboard goes to one of them, with what it says selected. The row of that property takes it.
 */
export class FieldFocus {
  readonly #emitter = new Emitter();
  readonly #now: () => number;
  #asked: { readonly field: AskedField; readonly until: number } | undefined;

  constructor(now: () => number = () => Date.now()) {
    this.#now = now;
  }

  subscribe = this.#emitter.subscribe;

  ask(field: AskedField): void {
    this.#asked = { field, until: this.#now() + LASTS };
    this.#emitter.emit();
  }

  isAsked(clip: string, path: string): boolean {
    const asked = this.#asked;
    return (
      asked !== undefined &&
      asked.field.clip === clip &&
      asked.field.path === path &&
      this.#now() < asked.until
    );
  }

  /** The keyboard is there. */
  done(): void {
    this.#asked = undefined;
    this.#emitter.emit();
  }
}
