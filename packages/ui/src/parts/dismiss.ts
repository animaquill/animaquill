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
 * Whether the focus that leaves a menu goes to something else on the page, for its `onBlur`. To
 * nothing, or to a frame, is not people going anywhere: a press goes through every frame of the
 * editor and Tab goes past it, so code of a scene took the keyboard. `KeyboardKeeper` gives it back
 * to the menu, which has to be there still. Another window, or the bar of the browser that Tab gets
 * to after the last thing on the page, is up to `useDismiss`.
 */
export const wentElsewhere = (menu: Element, to: EventTarget | null): boolean =>
  to instanceof Element && !(to instanceof HTMLIFrameElement) && !menu.contains(to);

/**
 * Closes a menu as the menus of a desktop do, wherever the keyboard is: a press or the mouse wheel
 * outside of it, Escape, and another window taking over. Escape in the menu itself is the menu's
 * own, which may only leave the menu of an item. Nothing here goes by what happens by itself, such
 * as an answer of AI that comes in and scrolls, or a scene that takes the keyboard.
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
    const elsewhere = () => {
      if (!(document.activeElement instanceof HTMLIFrameElement)) dismiss.current();
    };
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
