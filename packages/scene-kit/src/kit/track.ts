import { createTimeline, type Timeline as AnimeTimeline } from "animejs";
import type { PerTarget } from "aq/kit";
import { complain } from "./complain.ts";
import { addPart, currentScope } from "./runtime.ts";

/**
 * What all the timelines of a scene are made of: one of anime.js. On that one it works out from the
 * time alone which move has an element at a moment. Between two of them the later one would take the
 * element for good, and what moves it in at the start would be gone without a word.
 */

/** What anime keeps about a move, in milliseconds. */
interface Move {
  readonly _offset: number;
  readonly _delay: number;
  readonly _duration: number;
  readonly _prev?: Move | null;
  readonly _head?: Tween | null;
}
interface Tween {
  readonly target: Element;
  readonly property: string;
  readonly _startTime: number;
  readonly _next?: Tween | null;
}

interface Added {
  readonly elements: readonly Element[];
  readonly options: Readonly<Record<string, unknown>>;
  readonly at: number | PerTarget<number>;
  /** When it starts for each of the elements, in seconds. */
  readonly starts: ReadonlyMap<Element, number>;
}

interface Last {
  readonly track: Track;
  readonly start: number;
}

/** What starts last, by element and property. */
const lasts = new WeakMap<Element, Map<string, Last>>();

/** Whether something on a timeline moves this of an element. */
export function isMoved(element: Element, property: string): boolean {
  return lasts.get(element)?.get(property)?.track.gone === false;
}

function readOpacity(element: Element): number {
  const { style } = element as HTMLElement | SVGElement;
  // What somebody set in the editor is not of the page, and something with none was moved by code.
  const isOwn = style.getPropertyPriority("opacity") === "";
  return (isOwn && Number(getComputedStyle(element).opacity)) || 1;
}

/** From before the first timeline that moves it, which writes where it starts from at once. */
const opacities = new WeakMap<Element, { readonly track: Track; readonly value: number }>();

/** The opacity an element has where nothing moves it. */
export function ownOpacity(element: Element): number {
  const noted = opacities.get(element);
  return noted && !noted.track.gone ? noted.value : readOpacity(element);
}

/** In seconds. What is set at a moment is a trace before it for anime, and at it for anybody else. */
const seconds = (milliseconds: number) => Math.round(milliseconds * 1000) / 1e6;

function* tweensOf(head: Tween | null | undefined): Generator<Tween> {
  let tween = head;
  while (tween) {
    yield tween;
    ({ _next: tween } = tween);
  }
}

const startOf = ({ starts }: Added) => Math.min(...starts.values());

class Track {
  #timer = Track.#newTimer();
  #added: Added[] = [];
  #ready = false;
  /** Elements with something that was added after something else that only starts later. */
  readonly #mixed = new Set<Element>();
  gone = false;

  static #newTimer(): AnimeTimeline {
    // From a thousand elements on, anime would no longer look at what else moves them.
    return createTimeline({ autoplay: false, defaults: { composition: "replace" } });
  }

  add(
    elements: readonly Element[],
    options: Readonly<Record<string, unknown>>,
    at: number | PerTarget<number>,
  ): { start: number; end: number } {
    if (options["opacity"] !== undefined) {
      for (const element of elements) {
        opacities.set(element, { track: this, value: ownOpacity(element) });
      }
    }
    const { _tail: before } = this.#timer as unknown as { _tail?: Move | null };
    this.#put(elements, options, at);
    const { _tail: tail } = this.#timer as unknown as { _tail: Move };
    const starts = new Map<Element, number>();
    let move: Move | null | undefined = tail;
    while (move && move !== before) {
      this.#note(move, starts);
      ({ _prev: move } = move);
    }
    this.#added.push({ elements, options, at, starts });
    this.#ready = false;
    const { _offset: offset, _delay: delay, _duration: duration } = tail;
    return { start: seconds(offset + delay), end: seconds(offset + delay + duration) };
  }

  #put(elements: readonly Element[], options: object, at: number | PerTarget<number>): void {
    this.#timer.add(elements as never, { ...options } as never, at as never);
  }

  #note({ _offset: offset, _delay: delay, _head: head }: Move, starts: Map<Element, number>): void {
    let before: Pick<Tween, "target" | "property"> | undefined;
    let shared: string | undefined;
    for (const { target, property, _startTime: after } of tweensOf(head)) {
      // A step after the first one.
      if (before?.target === target && before.property === property) continue;
      before = { target, property };
      const start = seconds(offset + delay + after);
      starts.set(target, Math.min(start, starts.get(target) ?? start));
      let properties = lasts.get(target);
      if (!properties) lasts.set(target, (properties = new Map()));
      const last = properties.get(property);
      if (last && !last.track.gone) {
        if (last.track !== this) shared ??= property;
        else if (start < last.start) {
          this.#mixed.add(target);
          continue;
        }
      }
      properties.set(property, { track: this, start });
    }
    if (shared !== undefined) {
      complain(
        `two scene() move the "${shared}" of the same element, and only the last one does it: put both in one scene()`,
      );
    }
  }

  /** Adds everything again in the order of time, which is the order anime wants it in. */
  #sort(): void {
    this.#timer.revert();
    this.#timer = Track.#newTimer();
    const parts = this.#added.flatMap((added) => {
      const { elements, starts } = added;
      if (elements.length === 1 || !elements.some((element) => this.#mixed.has(element))) {
        return [added];
      }
      // One after the other, some may start before what else moves them and some after it.
      return elements.map((element) => ({
        ...added,
        elements: [element],
        starts: new Map([[element, starts.get(element) ?? 0]]),
      }));
    });
    for (const { elements, options, at } of parts.toSorted((a, b) => startOf(a) - startOf(b))) {
      this.#put(elements, options, at);
    }
    this.#mixed.clear();
  }

  seek(at: number): void {
    if (this.#mixed.size > 0) this.#sort();
    if (!this.#ready) {
      // What only has a goal, such as `{ color: "red" }`, takes its start from the page and writes
      // that down once it went there and back. So it always does, to not depend on where one was.
      this.#timer.seek(this.#timer.duration, true);
      this.#timer.seek(0, true);
      this.#ready = true;
    }
    this.#timer.seek(at, true);
  }

  dispose(): void {
    this.gone = true;
    this.#timer.revert();
  }
}

const tracks = new WeakMap<object, Track>();

/** The one of the scene that is being built. */
export function currentTrack(): Track {
  const scope = currentScope();
  const there = tracks.get(scope);
  if (there) return there;
  const track = new Track();
  tracks.set(scope, track);
  addPart({
    seek: (at) => track.seek(at),
    dispose: () => {
      tracks.delete(scope);
      track.dispose();
    },
  });
  return track;
}
