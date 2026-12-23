import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import styles from "./Dialog.module.css";

interface DialogProps {
  readonly title: string;
  /** `wide` for a form or lists. */
  readonly wide?: boolean;
  /** Escape, or a click beside it. Without it only its buttons answer. */
  readonly onDismiss?: (() => void) | undefined;
  /** Off where a click beside it, easily made by accident, would lose something: only Escape then. */
  readonly outside?: boolean;
  /** Where the keyboard is when it opens. The first thing in it that takes the focus, unless given. */
  readonly focus?: RefObject<HTMLElement | null> | undefined;
  /** At the end of its foot, the main one last. */
  readonly buttons?: ReactNode;
  /** At the start of its foot, such as how much is done. */
  readonly foot?: ReactNode;
  readonly onKeyDown?: (event: KeyboardEvent) => void;
  readonly children?: ReactNode;
}

/**
 * Something people answer before they go on. The browser's own dialog: it keeps the focus inside and
 * hands it back afterwards, and nothing behind it can be reached.
 */
export function Dialog(props: DialogProps) {
  const {
    title,
    wide,
    onDismiss,
    outside = true,
    focus,
    buttons,
    foot,
    onKeyDown,
    children,
  } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const first = useRef(focus);

  // A layout effect, because the dialog has to close while it is still on the page to hand the
  // focus back. A normal effect runs after React has removed it.
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    const target = first.current?.current;
    target?.focus();
    if (target instanceof HTMLInputElement) target.select();
    return () => element?.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      data-wide={wide ? "" : undefined}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        onDismiss?.();
      }}
      // The browser closes it by itself on an Escape it does not let the page stop (pressed again
      // without anything else in between). That counts as any Escape, and one that only its buttons
      // close comes back at once.
      onClose={(event) => {
        const element = event.currentTarget;
        if (!element.isConnected || element.open) return;
        if (onDismiss) onDismiss();
        else element.showModal();
      }}
      // The inner element fills the dialog, so what reaches the dialog itself is the backdrop.
      onPointerDown={(event) => {
        if (outside && event.target === event.currentTarget) onDismiss?.();
      }}
    >
      <div className={styles.content} onKeyDown={onKeyDown}>
        <h2>{title}</h2>
        {children}
        {(buttons || foot) && (
          <div className={styles.foot}>
            {foot !== undefined && <span className={styles.note}>{foot}</span>}
            {buttons}
          </div>
        )}
      </div>
    </dialog>
  );
}
