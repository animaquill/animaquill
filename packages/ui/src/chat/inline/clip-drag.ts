import { Emitter } from "../../workbench/emitter.ts";
import type { TimelineEditor } from "../../timeline/editor.ts";

/**
 * Clips dragged off the timeline onto a box people write to AI in: they go in as blocks there, and
 * stay where they are on the timeline. The timeline is a canvas that has the pointer while it drags,
 * so this looks at where the pointer is before the timeline does. A box says it takes them with
 * `data-ref-drop`. Only clips on the move go, not an edge being trimmed; and as long as the pointer is
 * over the timeline itself the drag is about the timeline, whatever lies over it there.
 */
const emitter = new Emitter();
let over: Element | undefined;

export const clipDrag = {
  subscribe: emitter.subscribe,
  /** The box the clips are over now. */
  over: (): Element | undefined => over,
};

function setOver(next: Element | undefined): void {
  if (next === over) return;
  over = next;
  emitter.emit();
}

/** What a box does with the clips dropped on it. */
const takers = new WeakMap<Element, () => void>();

export function takeClips(element: Element, take: () => void): () => void {
  takers.set(element, take);
  return () => takers.delete(element);
}

/** The box over the timeline that a drag goes on under: it lets people see what is there. */
let passed: Element | undefined;

function setPassed(next: Element | undefined): void {
  if (next === passed) return;
  passed?.removeAttribute("data-passed");
  next?.setAttribute("data-passed", "");
  passed = next;
}

/** Watches the drags of the timeline whose stage this is. */
export function followClipDrags(editor: TimelineEditor, stage: HTMLElement): () => void {
  let start: PointerEvent | undefined;
  /** What the timeline shows as the drag begins: it scrolls on the way out to the box. */
  let view = { scrollX: 0, scrollY: 0 };
  const pointerOf = (event: PointerEvent) => {
    const box = stage.getBoundingClientRect();
    const [x, y] = [event.clientX - box.left, event.clientY - box.top];
    return { x, y, shift: false, alt: false, mod: false };
  };
  const down = (event: PointerEvent) => {
    const mouse = event.button === 0 && event.pointerType === "mouse";
    start = mouse && stage.contains(event.target as Node) ? event : undefined;
    view = { scrollX: editor.scrollX, scrollY: editor.scrollY };
  };
  const move = (event: PointerEvent) => {
    if (!start || !editor.isDragging) return setOver(undefined);
    const found = document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest("[data-ref-drop]");
    const box = stage.getBoundingClientRect();
    const onStage =
      event.clientX >= box.left &&
      event.clientX <= box.right &&
      event.clientY >= box.top &&
      event.clientY <= box.bottom;
    setPassed(onStage ? (found ?? undefined) : undefined);
    const element = onStage || !editor.isMovingClips ? undefined : found;
    if (!element) return setOver(undefined);
    // They lie where they were: letting go here moves nothing.
    if (!over) editor.dragBackTo(pointerOf(start), view);
    stage.style.cursor = "copy";
    setOver(element);
    event.stopImmediatePropagation();
  };
  const up = () => {
    const taker = over && takers.get(over);
    start = undefined;
    setPassed(undefined);
    if (!over) return;
    editor.cancelDrag();
    setOver(undefined);
    taker?.();
  };
  const stop = () => {
    start = undefined;
    setPassed(undefined);
    setOver(undefined);
  };
  window.addEventListener("pointerdown", down, true);
  window.addEventListener("pointermove", move, true);
  window.addEventListener("pointerup", up, true);
  window.addEventListener("pointercancel", stop, true);
  return () => {
    stop();
    window.removeEventListener("pointerdown", down, true);
    window.removeEventListener("pointermove", move, true);
    window.removeEventListener("pointerup", up, true);
    window.removeEventListener("pointercancel", stop, true);
  };
}
