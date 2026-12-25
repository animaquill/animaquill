import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import styles from "./PropertiesPanel.module.css";

/** How far an arrow key moves a slider, as a share of it; Shift goes ten times as far. */
const KEY_STEP = 0.01;
/** How close to its mark a drag sticks to it, in pixels. */
const MARK_REACH = 4;
/** How far a press goes before it is a drag rather than a click, in pixels. */
const CLICK_REACH = 2;
/**
 * How long a click waits before it writes: a second click within this is a double click, which
 * goes back to the mark instead, as one step to undo.
 */
const DOUBLE_CLICK_MS = 350;

interface SliderProps {
  readonly label: string;
  /** Where it is, from 0 at the left to 1 at the right. */
  readonly at: number;
  readonly text: string;
  readonly readOnly: boolean;
  readonly animated: boolean;
  readonly tried: boolean;
  /**
   * What it stands for is at several places at once, so it has no knob, and only how far a drag
   * goes counts: a click does nothing, and there is no mark to stick to.
   */
  readonly mixed?: boolean | undefined;
  /** Where the mark is, as a share: the middle of the pan, 0 dB of the volume. A drag sticks to it. */
  readonly mark?: number | undefined;
  /** More than one of them, instead. */
  readonly marks?: readonly number[] | undefined;
  /**
   * The knob is where `at` says while it is dragged too, not under the pointer: for what can only
   * go so far.
   */
  readonly follows?: boolean;
  /** The keyboard goes past it, because a field next to it does all it does with keys. */
  readonly pointerOnly?: boolean;
  /** Where people drag it to and where from, as shares, which a control turns into a value. */
  readonly onMove: (at: number, from: number) => void;
  readonly onLetGo: (at: number, from: number) => void;
  readonly onCancel: () => void;
  /** A double click: back to where it starts. */
  readonly onReset: () => void;
}

/**
 * A small slider along a row: dragging it shows the value as it goes, letting go writes it as one
 * step. Arrow keys move it a little, and a key that comes up writes it.
 */
export function Slider(props: SliderProps) {
  const { label, at, text, readOnly, animated, tried, mixed, onMove, onLetGo, onCancel } = props;
  const { marks = props.mark === undefined ? [] : [props.mark] } = props;
  const track = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState<number>();
  /** A click that writes once it is not the first of a double click. */
  const waiting = useRef<{ timer: ReturnType<typeof setTimeout>; share: number }>(undefined);
  const press = useRef<{ x: number; from: number; moved: boolean }>(undefined);
  const shown = props.follows ? at : (held ?? at);
  const latest = useRef({ onLetGo, onCancel });
  useEffect(() => {
    latest.current = { onLetGo, onCancel };
  });
  /** Whether it is held, right away: what letting go of it does can take the control away. */
  const heldNow = useRef(false);
  const hold = (share: number | undefined) => {
    heldNow.current = share !== undefined;
    setHeld(share);
  };

  // The control goes, for example because its row does: a drag is taken back, and a click that is
  // still waiting is written.
  useEffect(
    () => () => {
      if (heldNow.current) latest.current.onCancel();
      const pending = waiting.current;
      if (!pending) return;
      clearTimeout(pending.timer);
      latest.current.onLetGo(pending.share, pending.share);
    },
    [],
  );

  const isHeld = held !== undefined;
  const takeBack = () => {
    hold(undefined);
    press.current = undefined;
    onCancel();
  };
  const cancel = useEffectEvent(takeBack);
  // The pointer has it and not the keyboard, so Escape can come from anywhere on the page.
  useEffect(() => {
    if (!isHeld) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      cancel();
    };
    addEventListener("keydown", onKey, true);
    return () => removeEventListener("keydown", onKey, true);
  }, [isHeld]);

  const shareAt = (clientX: number) => {
    const box = track.current?.getBoundingClientRect();
    if (!box || box.width <= 0) return shown;
    const share = Math.min(Math.max((clientX - box.left) / box.width, 0), 1);
    if (mixed) return share;
    return marks.find((mark) => Math.abs(share - mark) * box.width <= MARK_REACH) ?? share;
  };

  /** Writes a click that waited, now: something else is about to happen. */
  const flush = () => {
    const pending = waiting.current;
    if (!pending) return;
    clearTimeout(pending.timer);
    waiting.current = undefined;
    onLetGo(pending.share, pending.share);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (readOnly || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const share = shareAt(event.clientX);
    press.current = { x: event.clientX, from: share, moved: false };
    hold(share);
    if (!mixed) onMove(share, share);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (readOnly) return;
    const step = (event.shiftKey ? 10 : 1) * KEY_STEP;
    const by =
      event.key === "ArrowRight" || event.key === "ArrowUp"
        ? step
        : event.key === "ArrowLeft" || event.key === "ArrowDown"
          ? -step
          : 0;
    if (by === 0) return;
    event.preventDefault();
    flush();
    const share = Math.min(Math.max(shown + by, 0), 1);
    hold(share);
    onMove(share, at);
  };

  const letGo = () => {
    if (held === undefined) return;
    hold(undefined);
    const pressed = press.current;
    press.current = undefined;
    if (!pressed || pressed.moved) {
      flush();
      onLetGo(held, pressed?.from ?? at);
      return;
    }
    if (mixed) return;
    // A click shows where it goes at once, and writes it once it is no double click.
    if (waiting.current) clearTimeout(waiting.current.timer);
    const share = held;
    waiting.current = {
      share,
      timer: setTimeout(() => {
        waiting.current = undefined;
        latest.current.onLetGo(share, share);
      }, DOUBLE_CLICK_MS),
    };
  };

  return (
    <div
      ref={track}
      className={styles.slider}
      role="slider"
      tabIndex={readOnly || props.pointerOnly ? -1 : 0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      {...(mixed ? {} : { "aria-valuenow": Math.round(shown * 100) })}
      aria-valuetext={text}
      aria-readonly={readOnly || undefined}
      data-animated={animated || undefined}
      data-tried={tried || undefined}
      onPointerDown={onPointerDown}
      onPointerMove={(event) => {
        if (held === undefined || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
        const pressed = press.current;
        if (pressed && Math.abs(event.clientX - pressed.x) > CLICK_REACH) pressed.moved = true;
        const share = shareAt(event.clientX);
        hold(share);
        if (!mixed || pressed?.moved) onMove(share, pressed?.from ?? at);
      }}
      onPointerUp={letGo}
      onPointerCancel={takeBack}
      // Letting go comes first where that is what ended it.
      onLostPointerCapture={() => {
        if (press.current) takeBack();
      }}
      onKeyDown={onKeyDown}
      onKeyUp={(event) => {
        if (event.key.startsWith("Arrow")) letGo();
      }}
      onBlur={() => {
        letGo();
        flush();
      }}
      onDoubleClick={() => {
        if (readOnly) return;
        // The clicks of it wrote nothing yet: going back is the one step.
        if (waiting.current) clearTimeout(waiting.current.timer);
        waiting.current = undefined;
        props.onReset();
      }}
    >
      <div className={styles.sliderTrack} />
      {!mixed &&
        marks.map((mark) => (
          <div key={mark} className={styles.sliderMark} style={{ left: `${mark * 100}%` }} />
        ))}
      {!mixed && <div className={styles.sliderKnob} style={{ left: `${shown * 100}%` }} />}
    </div>
  );
}
