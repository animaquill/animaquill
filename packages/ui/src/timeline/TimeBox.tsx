import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { Tip } from "../app/Tip.tsx";
import type { TimelineEditor } from "./editor.ts";
import { formatTimecode, parseTimecode } from "./frames.ts";
import styles from "./TimelinePanel.module.css";

/**
 * Where the playhead is, in the corner over the tracks as in any editor: a click lets people type
 * where it goes. Enter goes there, Escape leaves it where it is.
 */
export function TimeBox({ editor }: { editor: TimelineEditor }) {
  const { t } = useTranslation();
  const { model } = useSyncExternalStore(editor.subscribe, editor.getSnapshot);
  const frame = useSyncExternalStore(editor.subscribeView, () => editor.frame);
  const [typing, setTyping] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  /** Back to the button only after a key: a click elsewhere took the focus where people want it. */
  const byKey = useRef(false);

  useLayoutEffect(() => {
    if (typing) input.current?.select();
    else if (byKey.current) button.current?.focus({ preventScroll: true });
    byKey.current = false;
  }, [typing]);

  if (!model) return null;
  const { rate } = model;
  const now = formatTimecode(frame, rate);
  const close = () => {
    setTyping(false);
    setInvalid(false);
  };

  if (typing) {
    return (
      <input
        ref={input}
        className={styles.timeInput}
        aria-label={t("timeline.goToTime")}
        aria-invalid={invalid || undefined}
        defaultValue={now}
        spellCheck={false}
        autoComplete="off"
        autoFocus
        onChange={() => setInvalid(false)}
        onBlur={close}
        onKeyDown={(event) => {
          // During composition Enter belongs to the input method.
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Escape") {
            // Only this box should react, not the panel around it.
            event.stopPropagation();
            byKey.current = true;
            close();
          }
          if (event.key !== "Enter") return;
          // Or the button, which gets the focus, takes the same press as a click.
          event.preventDefault();
          const wanted = parseTimecode(event.currentTarget.value, rate);
          if (wanted === undefined) {
            setInvalid(true);
            return;
          }
          byKey.current = true;
          editor.goTo(wanted);
          close();
        }}
      />
    );
  }
  return (
    <Tip name={t("timeline.goToTime")} usage={t("timeline.help.goToTime")}>
      <button
        ref={button}
        type="button"
        className={styles.time}
        aria-label={t("timeline.goToTime")}
        onClick={() => setTyping(true)}
      >
        <span aria-hidden>{now}</span>
      </button>
    </Tip>
  );
}
