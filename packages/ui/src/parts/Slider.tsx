import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import styles from "./Slider.module.css";

/** How far a press goes before it is a drag rather than a click, in pixels. */
const CLICK_REACH = 2;
/** How long a click waits for a second one, which takes the slider back instead: one step to undo. */
const DOUBLE_CLICK_MS = 350;
/** How close to its mark a drag sticks to it, in pixels. */
const HOME_REACH = 4;

interface SliderProps {
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly value: number;
  /** Goes smoothly without one. */
  readonly step?: number;
  /** Where it is when nobody changed it: a mark, which a drag sticks to and a double click goes to. */
  readonly home?: number | undefined;
  /** Where what is filled starts, such as the middle of the pan. The left end, unless given. */
  readonly origin?: number;
  /** The value in words, for screen readers. */
  readonly text?: string;
  readonly disabled?: boolean;
  /**
   * Tab and screen readers go past it, because a field next to it, of the same name, does all it
   * does.
   */
  readonly pointerOnly?: boolean;
  /** While it moves. `onCommit` or `onCancel` always comes after. */
  readonly onPreview?: (value: number) => void;
  /** Once per change, for one step to undo. */
  readonly onCommit: (value: number) => void;
  readonly onCancel?: () => void;
  readonly className?: string | undefined;
}

/**
 * A fader: a needle on a line with ticks, for what people set by eye or by ear. A number that has to
 * be exact is a `NumberField`, which can have a slider beside it.
 */
export function Slider(props: SliderProps) {
  const { label, min, max, value, step, home, origin = min, text, disabled, className } = props;
  const input = useRef<HTMLInputElement>(null);
  const [held, setHeld] = useState<number>();
  const latest = useRef(props);
  useLayoutEffect(() => {
    latest.current = props;
  });
  const press = useRef<{ x: number; clicked: boolean; taken: boolean }>(undefined);
  const byKey = useRef(false);
  /** A click that is written once it is not the first of a double click. */
  const waiting = useRef<{ timer: ReturnType<typeof setTimeout>; value: number }>(undefined);
  const heldNow = useRef<number>(undefined);
  /** Where it was before it was held, which `value` can go on from meanwhile. */
  const start = useRef(value);

  const hold = (next: number | undefined) => {
    if (heldNow.current === undefined) start.current = latest.current.value;
    heldNow.current = next;
    setHeld(next);
  };
  const flush = () => {
    const pending = waiting.current;
    if (!pending) return;
    clearTimeout(pending.timer);
    waiting.current = undefined;
    hold(undefined);
    latest.current.onCommit(pending.value);
  };
  const flushRef = useRef(flush);
  useEffect(() => () => flushRef.current(), []);

  /** What was held becomes one change, or nothing where it ended where it was. */
  const letGo = () => {
    const at = heldNow.current;
    if (at === undefined || waiting.current) return;
    if (press.current?.clicked) {
      const timer = setTimeout(() => flushRef.current(), DOUBLE_CLICK_MS);
      waiting.current = { timer, value: at };
      return;
    }
    hold(undefined);
    if (at === start.current) latest.current.onCancel?.();
    else latest.current.onCommit(at);
  };
  const letGoRef = useRef(letGo);
  useLayoutEffect(() => {
    letGoRef.current = letGo;
    flushRef.current = flush;
  });

  // The browser says `change` once, when a drag ends, wherever that is. React only has `input`.
  useEffect(() => {
    const element = input.current;
    if (!element) return;
    const done = () => {
      if (!byKey.current) letGoRef.current();
    };
    element.addEventListener("change", done);
    return () => element.removeEventListener("change", done);
  }, []);

  const shown = held ?? value;
  const shareOf = (at: number) =>
    max > min ? Math.min(Math.max((at - min) / (max - min), 0), 1) : 0;
  const [low, high] = [shareOf(origin), shareOf(shown)].toSorted((a, b) => a - b);

  const cancel = () => {
    if (press.current) press.current.taken = true;
    hold(undefined);
    latest.current.onCancel?.();
  };

  return (
    <span
      className={className ? `${styles.root} ${className}` : styles.root}
      data-off={disabled ? "" : undefined}
      style={
        {
          "--low": low,
          "--high": high,
          ...(home !== undefined && { "--home": shareOf(home) }),
        } as CSSProperties
      }
    >
      <span className={styles.ticks} aria-hidden="true" />
      {home !== undefined && <span className={styles.home} aria-hidden="true" />}
      <input
        ref={input}
        type="range"
        aria-label={label}
        {...(text !== undefined && { "aria-valuetext": text })}
        min={min}
        max={max}
        step={step ?? "any"}
        value={shown}
        disabled={disabled}
        tabIndex={props.pointerOnly ? -1 : 0}
        aria-hidden={props.pointerOnly ? true : undefined}
        onPointerDown={(event) => {
          byKey.current = false;
          const before = press.current;
          press.current = { x: event.clientX, clicked: true, taken: false };
          // The second of a double click, which goes back instead of writing the first.
          if (waiting.current && before && Math.abs(event.clientX - before.x) <= CLICK_REACH)
            return;
          flush();
        }}
        onPointerMove={(event) => {
          const pressed = press.current;
          if (!pressed || event.buttons === 0) return;
          if (Math.abs(event.clientX - pressed.x) <= CLICK_REACH) return;
          pressed.clicked = false;
          // It went on as a drag, which writes all of it once it ends.
          if (waiting.current) clearTimeout(waiting.current.timer);
          waiting.current = undefined;
        }}
        onPointerCancel={cancel}
        onChange={(event) => {
          const pressed = press.current;
          if (!byKey.current && pressed?.taken) return;
          let next = Number(event.target.value);
          const wide = event.target.clientWidth;
          const near = home !== undefined && Math.abs(shareOf(next) - shareOf(home)) * wide;
          if (!byKey.current && home !== undefined && near !== false && near <= HOME_REACH)
            next = home;
          hold(next);
          props.onPreview?.(next);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape" && heldNow.current !== undefined) {
            event.preventDefault();
            event.stopPropagation();
            cancel();
            return;
          }
          if (event.key === "Tab" || event.key === "Shift") return;
          flush();
          byKey.current = true;
          press.current = undefined;
        }}
        onKeyUp={letGo}
        onBlur={() => {
          flush();
          letGo();
        }}
        onDoubleClick={() => {
          if (home === undefined) return;
          if (waiting.current) clearTimeout(waiting.current.timer);
          waiting.current = undefined;
          const from = heldNow.current === undefined ? value : start.current;
          hold(undefined);
          if (home === from) props.onCancel?.();
          else props.onCommit(home);
        }}
      />
    </span>
  );
}
