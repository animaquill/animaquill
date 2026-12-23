import { BUILT_IN_EFFECTS } from "@animaquill/schema";
import { Emitter } from "../workbench/emitter.ts";
import { parseProjectResourceId } from "./project-resources.ts";
import { isBuiltInSoundId } from "./transitions.ts";

/**
 * Where people are in the assets tab: which side of it, and which resources. This is the state of
 * the window, not of the project.
 */

/** What the project has itself, or what comes with the editor. */
export type LibrarySide = "project" | "built-in";

/**
 * The kinds of things that come with the editor, in the order they show, see
 * `BUILT_IN_CATEGORIES` in the panel: a kind without anything in it does not show.
 */
export type BuiltInCategory =
  "transitions" | "effects" | "soundEffects" | "fades" | "templates" | "sounds" | "textStyles";

export interface LibrarySnapshot {
  readonly side: LibrarySide;
  readonly category: BuiltInCategory;
  /** The resource people chose last, by its id. */
  readonly selected: string | undefined;
  /** All that are chosen, with `selected` among them where there is one. */
  readonly picked: ReadonlySet<string>;
  /** Goes up each time something is shown from elsewhere, which the list then scrolls to. */
  readonly revealed: number;
  /** A resource something else points at now, by its id, which lights up. */
  readonly pointed: string | undefined;
  /**
   * The resource whose details show in the properties, by its id: what people did last was to
   * choose it, and not something on the timeline.
   */
  readonly inspected: string | undefined;
}

/** What the ids of templates of scenes start with in the lists. */
export const TEMPLATE_RESOURCE = "template:built-in:";

/** What the ids of music and sound effects start with, before the template and the one of its sounds. */
export const SOUND_TEMPLATE_RESOURCE = "sound-template:built-in:";

/** Where a resource is listed, by its id. */
export function placeOfResource(
  id: string,
): { readonly side: LibrarySide; readonly category?: BuiltInCategory } | undefined {
  if (isBuiltInSoundId(id)) return { side: "built-in", category: "fades" };
  if (id.startsWith("transition:built-in:")) return { side: "built-in", category: "transitions" };
  if (id.startsWith("effect:built-in:")) {
    const type = id.slice("effect:built-in:".length);
    const spec = Object.hasOwn(BUILT_IN_EFFECTS, type) ? BUILT_IN_EFFECTS[type] : undefined;
    const category = spec?.media.includes("sound") ? "soundEffects" : "effects";
    return { side: "built-in", category };
  }
  if (id.startsWith(TEMPLATE_RESOURCE)) return { side: "built-in", category: "templates" };
  if (id.startsWith(SOUND_TEMPLATE_RESOURCE)) return { side: "built-in", category: "sounds" };
  return parseProjectResourceId(id) ? { side: "project" } : undefined;
}

const NONE: ReadonlySet<string> = new Set();

export class LibraryState {
  readonly #emitter = new Emitter();
  #snapshot: LibrarySnapshot = {
    side: "project",
    category: "transitions",
    selected: undefined,
    picked: NONE,
    revealed: 0,
    pointed: undefined,
    inspected: undefined,
  };

  subscribe = this.#emitter.subscribe;
  getSnapshot = (): LibrarySnapshot => this.#snapshot;

  show(side: LibrarySide, category = this.#snapshot.category): void {
    this.#set({ side, category });
  }

  /** One resource, or none: whatever else was chosen is not any more. */
  select(id: string | undefined): void {
    this.pick(id === undefined ? NONE : new Set([id]), id);
  }

  /** Several at once, of which `last` is the one people chose last. */
  pick(ids: ReadonlySet<string>, last: string | undefined): void {
    const { picked } = this.#snapshot;
    const same = ids.size === picked.size && [...ids].every((id) => picked.has(id));
    this.#set({ selected: last, ...(!same && { picked: ids }) });
  }

  /** Shows the details of a resource in the properties, or stops doing so. */
  inspect(id: string | undefined): void {
    this.#set({ inspected: id });
  }

  /** Lights a resource up while something else points at it; nothing for none. */
  point(id: string | undefined): void {
    this.#set({ pointed: id });
  }

  /** Shows a resource where it is listed. Resolves to whether it is anywhere. */
  reveal(id: string): boolean {
    const place = placeOfResource(id);
    if (!place) return false;
    this.#set({
      ...place,
      selected: id,
      picked: new Set([id]),
      revealed: this.#snapshot.revealed + 1,
    });
    return true;
  }

  /** Another project opened: nothing of the one before is chosen. */
  forget(): void {
    this.#set({ selected: undefined, picked: NONE, pointed: undefined, inspected: undefined });
  }

  #set(changes: Partial<LibrarySnapshot>): void {
    const next = { ...this.#snapshot, ...changes };
    const keys = Object.keys(changes) as (keyof LibrarySnapshot)[];
    if (keys.every((key) => next[key] === this.#snapshot[key])) return;
    this.#snapshot = next;
    this.#emitter.emit();
  }
}
