import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { formatTimes } from "../timeline/speed.ts";
import { NumberEdit, type NumberEditProps } from "./number-edit.ts";
import { formatNumber } from "./scrub.ts";
import styles from "./PropertiesPanel.module.css";

interface NumberFieldProps extends NumberEditProps {
  readonly label: string;
  /** Shown instead of a number that is not its own. */
  readonly placeholder: string;
  /** What it is within its row, such as X, in front of the number. */
  readonly mark?: string | undefined;
  readonly animated: boolean;
  /** What it shows is not in the project yet. */
  readonly tried: boolean;
  /** Where a slider next to it is being dragged to, which it shows on the way. */
  readonly moving?: MovingNumber | undefined;
}

/** A number on its way, and how far, or how many times, it went where it stands for several. */
export interface MovingNumber {
  readonly value: number;
  readonly by: number | undefined;
}

/** Moves the keyboard back to the tab, where undo means the project again. */
const leave = (input: HTMLInputElement) =>
  input.closest<HTMLElement>("[tabindex]")?.focus({ preventScroll: true });

export function NumberField(props: NumberFieldProps) {
  const { label, spec, value, automatic, mixed, placeholder, animated, tried, readOnly } = props;
  const [field] = useState(() => new NumberEdit(props));
  const own = useSyncExternalStore(field.subscribe, field.getSnapshot);
  const { typed } = own;
  const dragged = own.dragged ?? props.moving?.value;
  const by = own.dragged === undefined ? props.moving?.by : own.by;
  const input = useRef<HTMLInputElement>(null);
  const isDragged = dragged !== undefined;
  // An arrow key moves the number too, in a field that is being typed in.
  const isScrubbed = own.dragged !== undefined && typed === undefined;

  useLayoutEffect(() => field.update(props));
  useEffect(() => () => field.dispose(), [field]);

  useEffect(() => {
    if (!isScrubbed) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      field.cancelDrag();
    };
    addEventListener("keydown", onKey, true);
    return () => removeEventListener("keydown", onKey, true);
  }, [field, isScrubbed]);

  const shown = dragged ?? value;
  // Of several values that differ, how far they all go says more than where the first one is.
  const moved =
    !mixed || by === undefined
      ? undefined
      : props.several === "times"
        ? formatTimes(by)
        : `${by > 0 ? "+" : ""}${formatNumber(by, spec)}`;
  const text = isDragged
    ? (moved ?? formatNumber(dragged, spec))
    : automatic || mixed
      ? placeholder
      : formatNumber(value, spec);

  const onPointerDown = (event: PointerEvent<HTMLInputElement>) => {
    if (event.button !== 0) return;
    const { activeElement } = document;
    if (activeElement !== event.currentTarget && activeElement instanceof HTMLInputElement) {
      activeElement.blur();
    }
    if (!field.press(event.pointerId, event.clientX)) return;
    leave(event.currentTarget);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || typed === undefined) return;
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      event.stopPropagation();
      const keys = { shift: event.shiftKey, alt: event.altKey };
      field.nudge(event.key === "ArrowUp" ? 1 : -1, keys);
      return;
    }
    if (event.key === "Escape") field.discardTyping();
    else if (event.key !== "Enter") return;
    event.preventDefault();
    event.stopPropagation();
    leave(event.currentTarget);
  };

  const box = (
    <input
      ref={input}
      className={styles.number}
      role="spinbutton"
      aria-label={label}
      aria-valuenow={shown}
      aria-valuetext={text}
      {...(spec.min === undefined ? {} : { "aria-valuemin": spec.min })}
      {...(spec.max === undefined ? {} : { "aria-valuemax": spec.max })}
      {...(field.isInvalid ? { "aria-invalid": true } : {})}
      data-animated={animated || undefined}
      data-tried={tried || undefined}
      data-typing={typed !== undefined || undefined}
      {...(mixed && typed !== undefined && !isDragged ? { placeholder } : {})}
      value={moved ?? typed ?? text}
      readOnly={readOnly || typed === undefined}
      spellCheck={false}
      autoComplete="off"
      inputMode="decimal"
      onChange={(event) => field.type(event.target.value)}
      onPointerDown={onPointerDown}
      onPointerMove={(event) => {
        const keys = { shift: event.shiftKey, alt: event.altKey };
        field.move(event.pointerId, event.clientX, keys);
      }}
      onPointerUp={(event) => {
        if (field.release(event.pointerId)) input.current?.focus();
      }}
      onPointerCancel={() => field.cancelDrag()}
      onLostPointerCapture={() => field.cancelDrag()}
      // The mouse would put the caret in and start selecting, and this is about to be a drag.
      onMouseDown={(event) => {
        if (!readOnly && typed === undefined) event.preventDefault();
      }}
      onFocus={() => {
        field.startTyping();
        // Selecting takes the focus as well, and people can have left by the next frame.
        requestAnimationFrame(() => {
          if (document.activeElement === input.current) input.current?.select();
        });
      }}
      onBlur={() => field.finishTyping()}
      onKeyDown={onKeyDown}
      onKeyUp={(event) => {
        if (event.key === "ArrowUp" || event.key === "ArrowDown") field.finishNudge();
      }}
    />
  );
  const { mark } = props;
  if (mark === undefined) return box;
  return (
    <span className={styles.marked}>
      <span className={styles.mark} aria-hidden="true">
        {mark}
      </span>
      {box}
    </span>
  );
}
