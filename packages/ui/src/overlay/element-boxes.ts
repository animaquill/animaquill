import type { SceneElementBox } from "@animaquill/scene";
import { Emitter } from "../workbench/emitter.ts";

/** At most this many scenes are asked at once, the ones in front first. */
export const MOST_ASKED = 8;

const NONE: ReadonlyMap<string, readonly string[]> = new Map();

/**
 * Where elements of the pages of scenes are, as the scenes say it, for marking them over the
 * picture. Scenes only say it for the elements asked for, while nothing plays, see `want`. The last
 * answer of a scene stays until the next: an element is about where it was a frame ago.
 */
export class ElementBoxes {
  readonly #emitter = new Emitter();
  readonly #wantedEmitter = new Emitter();
  readonly #answers = new Map<
    string,
    { readonly revision: string; readonly boxes: readonly SceneElementBox[] }
  >();
  #wanted = NONE;
  #key = "";
  #version = 0;

  /** For what draws them. */
  subscribe = this.#emitter.subscribe;
  /** For what asks scenes for them. */
  subscribeWanted = this.#wantedEmitter.subscribe;

  getVersion = (): number => this.#version;

  /** The elements asked for, by the clip whose scene they are in. */
  get wanted(): ReadonlyMap<string, readonly string[]> {
    return this.#wanted;
  }

  want(wanted: ReadonlyMap<string, readonly string[]>): void {
    const asked = [...wanted].slice(0, MOST_ASKED);
    const key = JSON.stringify(asked);
    if (key === this.#key || (asked.length === 0 && this.#wanted.size === 0)) return;
    this.#key = key;
    this.#wanted = asked.length === 0 ? NONE : new Map(asked);
    for (const clip of this.#answers.keys()) if (!wanted.has(clip)) this.#answers.delete(clip);
    this.#wantedEmitter.emit();
  }

  /** What a scene said. Only what was asked for counts. */
  note(clip: string, revision: string, boxes: readonly SceneElementBox[]): void {
    if (!this.#wanted.has(clip)) return;
    this.#answers.set(clip, { revision, boxes });
    this.#version += 1;
    this.#emitter.emit();
  }

  /** Where the elements of a clip are, in the coordinates of its scene; nothing until it says so. */
  of(clip: string, revision: string): readonly SceneElementBox[] {
    const answer = this.#answers.get(clip);
    return answer?.revision === revision ? answer.boxes : [];
  }
}
