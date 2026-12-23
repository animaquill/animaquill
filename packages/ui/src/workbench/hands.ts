import { objectKey, type ObjectKind, type ObjectRef } from "@animaquill/core";
import { ownerOf } from "../mixer/track-clip.ts";

/**
 * What people hold in this window right now: what they drag on the timeline or the picture, what
 * they turn in a panel, what they type and have not written yet. AI waits for them to let go of it
 * (`ToolHost.held`), and of nothing else.
 *
 * Drags on canvases say themselves what they hold (`HandSource`). A panel only says which objects
 * its controls are about, with `holds` on an element around them: a control pressed and moved in
 * there, or text typed in there and not written yet, holds them, whichever control it is.
 */

/** Says what it holds now; asked often while AI waits, so it is cheap where it holds nothing. */
export type HandSource = () => readonly ObjectRef[];

const NONE: readonly ObjectRef[] = [];
const ATTRIBUTE = "data-holds";
/** Moving less than this is a click. */
const DRAGS_FROM = 4;

/** For an element around controls: which objects of the timeline shown, or the project, they are about. */
export const holds = (kind: ObjectKind, ids: string | Iterable<string>) => ({
  [ATTRIBUTE]: [kind, ...(typeof ids === "string" ? [ids] : ids)].join(" "),
});

/** The same for what has properties, by the clip that stands for it: see `ownerOf`. */
export function holdsProperties(clip: string | readonly string[]): ReturnType<typeof holds> {
  if (typeof clip !== "string") {
    const [first, ...others] = clip;
    // Several are always clips of the timeline: a track or the master is by itself.
    return first === undefined || others.length > 0 ? holds("clip", clip) : holdsProperties(first);
  }
  const owner = ownerOf(clip);
  if ("clip" in owner) return holds("clip", owner.clip);
  return "track" in owner ? holds("track", owner.track) : holds("timeline", SHOWN);
}

/** The timeline the window shows, whatever its id. */
const SHOWN = "~shown";

const ON_TIMELINE: ReadonlySet<string> = new Set(["clip", "track", "join", "marker", "section"]);

/** The objects an element is about, read as they are when people take hold of it. */
function heldBy(target: EventTarget | null, timeline: string | undefined): readonly ObjectRef[] {
  const element = target instanceof Element ? target.closest(`[${ATTRIBUTE}]`) : null;
  const [kind, ...ids] = element?.getAttribute(ATTRIBUTE)?.split(" ") ?? [];
  if (!kind) return NONE;
  const onTimeline = ON_TIMELINE.has(kind);
  if (onTimeline && timeline === undefined) return NONE;
  return ids.map((id) => ({
    kind: kind as ObjectKind,
    id: id === SHOWN ? (timeline ?? id) : id,
    ...(onTimeline && timeline !== undefined && { timeline }),
  }));
}

/** Whether something is written in, letter by letter: not a slider, a switch or a colour. */
function isText(target: EventTarget | null): target is HTMLElement {
  if (target instanceof HTMLTextAreaElement) return true;
  if (target instanceof HTMLInputElement) {
    return ["text", "search", "number", "url", "email", "tel"].includes(target.type);
  }
  return target instanceof HTMLElement && target.isContentEditable;
}

export class Hands {
  readonly #sources: readonly HandSource[];
  readonly #timeline: () => string | undefined;
  #pressed:
    | { readonly x: number; readonly y: number; moved: boolean; objects: readonly ObjectRef[] }
    | undefined;
  #typed: { readonly element: HTMLElement; readonly objects: readonly ObjectRef[] } | undefined;

  /** `timeline` is the one the window shows, which the ids of `holds` are on. */
  constructor(sources: readonly HandSource[], timeline: () => string | undefined) {
    this.#sources = sources;
    this.#timeline = timeline;
    // Without a page, as in tests, there are no hands to follow.
    if (typeof document === "undefined") return;
    const { signal } = this.#ending;
    const on = { capture: true, passive: true, signal } as const;
    addEventListener("pointerdown", this.#press, on);
    addEventListener("pointermove", this.#move, on);
    // Letting go, losing the pointer and leaving the window all end a drag.
    for (const type of ["pointerup", "pointercancel"] as const) {
      addEventListener(type, this.#release, on);
    }
    addEventListener("blur", this.#away, on);
    addEventListener("input", this.#type, on);
    addEventListener("focusout", this.#leave, on);
    addEventListener("keydown", this.#key, on);
  }

  readonly #ending = new AbortController();

  /** The window lets go of the project for good, as in tests. */
  dispose(): void {
    this.#ending.abort();
  }

  /**
   * What people hold now, each object once. Nothing where the window has not got the focus or is
   * out of sight: a hand that is not here holds nothing, whatever it left half done.
   */
  held = (): readonly ObjectRef[] => {
    const found = this.#sources.flatMap((source) => [...source()]);
    if (this.#pressed?.moved) found.push(...this.#pressed.objects);
    // A field that went away with what was in it, as when its panel shows something else.
    if (this.#typed?.element.isConnected) found.push(...this.#typed.objects);
    if (found.length === 0 || document.hidden || !document.hasFocus()) return NONE;
    return [...new Map(found.map((ref) => [objectKey(ref), ref])).values()];
  };

  #press = (event: PointerEvent): void => {
    const objects = event.button === 0 ? heldBy(event.target, this.#timeline()) : NONE;
    // Text under the pointer is only selected, not changed.
    const selects = isText(event.target) && event.target === document.activeElement;
    this.#pressed =
      objects.length === 0 || selects
        ? undefined
        : { x: event.clientX, y: event.clientY, moved: false, objects };
  };

  #move = (event: PointerEvent): void => {
    const pressed = this.#pressed;
    if (!pressed || pressed.moved) return;
    pressed.moved = Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) >= DRAGS_FROM;
  };

  #release = (): void => {
    this.#pressed = undefined;
  };

  /** A field that loses the focus says so here too, as a press on something else makes it do. */
  #away = (event: FocusEvent): void => {
    if (event.target === window) this.#release();
  };

  #type = (event: Event): void => {
    const { target } = event;
    if (!isText(target)) return;
    const objects = heldBy(target, this.#timeline());
    this.#typed = objects.length === 0 ? undefined : { element: target, objects };
  };

  /** Leaving a field writes what is in it. */
  #leave = (event: FocusEvent): void => {
    if (event.target === this.#typed?.element) this.#typed = undefined;
  };

  /** Enter writes what is in a field, and Escape takes back; a new line comes as typing again. */
  #key = (event: KeyboardEvent): void => {
    if (event.isComposing) return;
    if (event.key === "Escape") this.#pressed = undefined;
    if (event.key === "Escape" || event.key === "Enter") this.#typed = undefined;
  };
}
