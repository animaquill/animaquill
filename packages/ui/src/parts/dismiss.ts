import { useEffect, useRef, type RefObject } from "react";

/** Whether what people did last was a key rather than a press of the mouse or a finger. */
let keysLast = false;
if (typeof window !== "undefined") {
  addEventListener("keydown", () => (keysLast = true), true);
  addEventListener("pointerdown", () => (keysLast = false), true);
}

/**
 * What a menu that opens gives the focus to: its first item from the keyboard, and the menu itself
 * from the mouse, where nothing lights up before the pointer is on it and the arrows start at the
 * first item all the same.
 */
export const opensOnFirst = (): boolean => keysLast;

/** The button whose menu is open: what it does with a click is up to it, such as closing it. */
const TRIGGER = '[aria-haspopup="menu"][aria-expanded="true"]';

/** Whether something is the button of a menu that is open, or in it. */
export const isOpenTrigger = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest(TRIGGER) !== null;

/**
 * Closes a menu as the menus of a desktop do, wherever the keyboard is: a press or the mouse wheel
 * outside of it, Escape, and another window or a frame inside this one taking over. Escape in the
 * menu itself is the menu's own, which may only leave the menu of an item. Nothing here goes by
 * what scrolls by itself, such as an answer of AI that comes in.
 */
export function useDismiss(
  open: boolean,
  inside: RefObject<HTMLElement | null>,
  onDismiss: () => void,
): void {
  const dismiss = useRef(onDismiss);
  useEffect(() => {
    dismiss.current = onDismiss;
  });
  useEffect(() => {
    if (!open) return;
    const isInside = (target: EventTarget | null) =>
      target instanceof Node && inside.current?.contains(target) === true;
    const away = (event: Event) => {
      if (isInside(event.target) || isOpenTrigger(event.target)) return;
      dismiss.current();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || isInside(document.activeElement)) return;
      event.preventDefault();
      event.stopPropagation();
      dismiss.current();
    };
    const elsewhere = () => dismiss.current();
    addEventListener("pointerdown", away, true);
    addEventListener("wheel", away, { capture: true, passive: true });
    addEventListener("keydown", escape, true);
    addEventListener("blur", elsewhere);
    return () => {
      removeEventListener("pointerdown", away, true);
      removeEventListener("wheel", away, true);
      removeEventListener("keydown", escape, true);
      removeEventListener("blur", elsewhere);
    };
  }, [open, inside]);
}
