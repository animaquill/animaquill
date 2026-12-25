import { Emitter } from "../workbench/emitter.ts";

/** The field of a property that the keyboard should go to. */
export interface AskedField {
  readonly clip: string;
  readonly path: string;
}

/** A group of properties that should come into view, by its id, see sections.ts. */
export interface AskedSection {
  readonly clip: string;
  readonly section: string;
}

/** What asks for something that does not come up is over: later it would take the keyboard away. */
const LASTS = 3000;

/**
 * What something elsewhere wants of the properties of a clip once they show. It made a clip whose
 * words people type next: the keyboard goes to one of them, with what it says selected. Or people
 * clicked on something in the picture: the group with its properties opens and comes into view. The
 * row and the group take that themselves.
 */
export class FieldFocus {
  readonly #emitter = new Emitter();
  readonly #now: () => number;
  #asked: { readonly what: AskedField | AskedSection; readonly until: number } | undefined;

  constructor(now: () => number = () => Date.now()) {
    this.#now = now;
  }

  subscribe = this.#emitter.subscribe;

  ask(what: AskedField | AskedSection): void {
    this.#asked = { what, until: this.#now() + LASTS };
    this.#emitter.emit();
  }

  isAsked(clip: string, path: string): boolean {
    const what = this.#what(clip);
    return what !== undefined && "path" in what && what.path === path;
  }

  isSectionAsked(clip: string, section: string): boolean {
    const what = this.#what(clip);
    return what !== undefined && "section" in what && what.section === section;
  }

  #what(clip: string): AskedField | AskedSection | undefined {
    const asked = this.#asked;
    return asked?.what.clip === clip && this.#now() < asked.until ? asked.what : undefined;
  }

  /** The keyboard is there, or the group is in view. */
  done(): void {
    this.#asked = undefined;
    this.#emitter.emit();
  }
}
