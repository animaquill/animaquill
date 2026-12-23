import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { NumberEntry, type NumberScale } from "./number-entry.ts";
import styles from "./NumberField.module.css";
import { Slider } from "./Slider.tsx";

interface NumberFieldProps {
  readonly label: string;
  /** What it is within its row, such as X, in front of the number: dragging it changes the number. */
  readonly name?: string;
  readonly scale: NumberScale;
  /** Undefined where there is none to show, such as of several that differ, or one that is automatic. */
  readonly value: number | undefined;
  /** Shown instead of a number there is none of. */
  readonly placeholder?: string;
  /** What dragging and the arrow keys start from then. */
  readonly from?: number;
  readonly disabled?: boolean;
  /** While it is dragged, or an arrow key is held. `onCommit` or `onCancel` always comes after. */
  readonly onPreview?: (value: number) => void;
  /** Once per change, for one step to undo. */
  readonly onCommit: (value: number) => void;
  readonly onCancel?: () => void;
  /** A slider next to it, from one end to the other, and where a double click takes it back to. */
  readonly slider?: { readonly from: number; readonly to: number; readonly home?: number };
  readonly className?: string | undefined;
}

/** Off the field, to what holds it, where shortcuts mean the editor again. */
const leave = (input: HTMLInputElement | null) => {
  const around = input?.parentElement?.closest<HTMLElement>("[tabindex]");
  if (around) around.focus({ preventScroll: true });
  else input?.blur();
};

/**
 * A number: drag it or its name, or click and type, also a sum such as `1920/2`. The arrow keys go
 * by a step, ten with Shift and a tenth with Alt. Enter writes, Escape takes back.
 */
export function NumberField(props: NumberFieldProps) {
  const { label, name, scale, value, placeholder = "", from = 0, disabled = false } = props;
  const { onPreview, onCommit, onCancel, slider } = props;
  const entryProps = { scale, value, from, readOnly: disabled, onPreview, onCommit, onCancel };
  const [entry] = useState(() => new NumberEntry(entryProps));
  const { typed, moved } = useSyncExternalStore(entry.subscribe, entry.getSnapshot);
  const [slid, setSlid] = useState<number>();
  const input = useRef<HTMLInputElement>(null);
  const isDragged = moved !== undefined && typed === undefined;

  useLayoutEffect(() => entry.update(entryProps));
  useEffect(() => () => entry.dispose(), [entry]);

  useEffect(() => {
    if (!isDragged) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      entry.cancelDrag();
    };
    addEventListener("keydown", onKey, true);
    return () => removeEventListener("keydown", onKey, true);
  }, [entry, isDragged]);

  const shown = moved ?? slid ?? value;
  const text = shown === undefined ? placeholder : scale.format(shown);

  const press = (event: PointerEvent<HTMLElement>, overName: boolean) => {
    if (event.button !== 0) return;
    if (document.activeElement !== input.current || overName) {
      if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
    }
    if (!entry.press(event.pointerId, event.clientX, overName)) return;
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const drag = {
    onPointerMove: (event: PointerEvent<HTMLElement>) =>
      entry.move(event.pointerId, event.clientX, { shift: event.shiftKey, alt: event.altKey }),
    onPointerUp: (event: PointerEvent<HTMLElement>) => {
      if (entry.release(event.pointerId)) input.current?.focus();
    },
    onPointerCancel: () => entry.cancelDrag(),
    onLostPointerCapture: () => entry.cancelDrag(),
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || typed === undefined) return;
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      event.stopPropagation();
      const keys = { shift: event.shiftKey, alt: event.altKey };
      entry.nudge(event.key === "ArrowUp" ? 1 : -1, keys);
      return;
    }
    if (event.key === "Escape") entry.discardTyping();
    else if (event.key !== "Enter") return;
    event.preventDefault();
    event.stopPropagation();
    leave(input.current);
  };

  return (
    <span
      className={props.className ? `${styles.root} ${props.className}` : styles.root}
      data-off={disabled ? "" : undefined}
    >
      {slider && (
        <Slider
          label={label}
          min={slider.from}
          max={slider.to}
          value={shown ?? from}
          home={slider.home}
          text={text}
          disabled={disabled}
          // The number next to it does with the keys all it could.
          pointerOnly
          onPreview={(next) => {
            setSlid(next);
            onPreview?.(next);
          }}
          onCommit={(next) => {
            setSlid(undefined);
            onCommit(next);
          }}
          onCancel={() => {
            setSlid(undefined);
            onCancel?.();
          }}
        />
      )}
      <span className={styles.well} data-dragged={isDragged ? "" : undefined}>
        {name !== undefined && (
          <span
            className={styles.name}
            aria-hidden="true"
            onPointerDown={(event) => press(event, true)}
            // The field keeps what is selected in it while its name is dragged.
            onMouseDown={(event) => event.preventDefault()}
            {...drag}
          >
            {name}
          </span>
        )}
        <input
          ref={input}
          className={styles.number}
          role="spinbutton"
          aria-label={label}
          {...(shown !== undefined && { "aria-valuenow": shown })}
          aria-valuetext={text}
          {...(scale.min !== undefined && { "aria-valuemin": scale.min })}
          {...(scale.max !== undefined && { "aria-valuemax": scale.max })}
          {...(entry.isInvalid && { "aria-invalid": true })}
          data-typing={typed === undefined ? undefined : ""}
          data-none={shown === undefined ? "" : undefined}
          value={typed ?? text}
          placeholder={placeholder}
          disabled={disabled}
          readOnly={typed === undefined}
          spellCheck={false}
          autoComplete="off"
          inputMode="decimal"
          onChange={(event) => entry.type(event.target.value)}
          onPointerDown={(event) => press(event, false)}
          {...drag}
          // The mouse would put the caret in and start selecting, and this is about to be a drag.
          onMouseDown={(event) => {
            if (typed === undefined) event.preventDefault();
          }}
          onFocus={() => {
            entry.startTyping();
            // Selecting takes the focus as well, and people can have left by the next frame.
            requestAnimationFrame(() => {
              if (document.activeElement === input.current) input.current?.select();
            });
          }}
          onBlur={() => entry.finishTyping()}
          onKeyDown={onKeyDown}
          onKeyUp={(event) => {
            if (event.key === "ArrowUp" || event.key === "ArrowDown") entry.letGo();
          }}
        />
      </span>
    </span>
  );
}
