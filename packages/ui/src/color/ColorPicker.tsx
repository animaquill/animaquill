import { TRANSPARENT } from "@animaquill/schema";
import { Pipette } from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { useTranslation } from "react-i18next";
import { Bubble } from "../app/Bubble.tsx";
import { Tip } from "../app/Tip.tsx";
import { useWorkbench } from "../app/context.ts";
import { colorOf, parseColor, pickedOf, type PickedColor } from "./color.ts";
import styles from "./ColorPicker.module.css";

/** How far an arrow key goes, as a share; Shift goes ten times as far. */
const KEY_STEP = 0.01;
/** Where picking starts without a color. */
const START = "#ffffff";

/** What Chromium has for taking a color from anywhere on the screen. */
interface EyeDropper {
  open(): Promise<{ readonly sRGBHex: string }>;
}
const eyeDropper = () => (globalThis as { EyeDropper?: new () => EyeDropper }).EyeDropper;

export interface ColorPickerProps {
  /** What it is about, such as "颜色". */
  readonly label: string;
  /** The color now; nothing when there is none of its own, or several that differ. */
  readonly value: string | undefined;
  readonly readOnly?: boolean | undefined;
  /** Whether a color can show through. */
  readonly alpha?: boolean | undefined;
  /** While a hand is on something: only shows. */
  readonly onPreview: (color: string) => void;
  /** One step. */
  readonly onCommit: (color: string) => void;
  readonly onCancel: () => void;
  /**
   * Called when people start to take a color from the screen, for what hides the colors that they
   * look for. What it gives is called once they are done.
   */
  readonly onPick?: (() => () => void) | undefined;
}

interface DropperProps extends Pick<ColorPickerProps, "readOnly" | "onPick"> {
  /** Which row it is in, where it is not in the picker. */
  readonly of?: string;
  readonly onTake: (color: string) => void;
}

/** Takes a color from anywhere on the screen. Not every browser can. */
function DropperButton({ of, readOnly, onPick, onTake }: DropperProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const Dropper = eyeDropper();
  if (!Dropper) return null;
  const name = t("color.eyedropper");
  const take = async () => {
    const done = onPick?.();
    setOpen(true);
    // Escape there is no color, which is all that its error says.
    const got = await new Dropper().open().catch(() => undefined);
    done?.();
    setOpen(false);
    const color = got && parseColor(got.sRGBHex);
    if (color !== undefined) onTake(color);
  };
  return (
    <Tip name={name} usage={t("color.eyedropperHelp")}>
      <button
        type="button"
        className={styles.dropper}
        aria-label={of === undefined ? name : `${of} ${name}`}
        aria-pressed={open}
        disabled={readOnly || open}
        onClick={() => void take()}
      >
        <Pipette size={14} />
      </button>
    </Tip>
  );
}

/** A place in a box as two shares from 0 to 1, from the left and from the top. */
const shareIn = (event: PointerEvent<HTMLElement>) => {
  const box = event.currentTarget.getBoundingClientRect();
  const share = (at: number, size: number) => (size > 0 ? Math.min(Math.max(at / size, 0), 1) : 0);
  return {
    x: share(event.clientX - box.left, box.width),
    y: share(event.clientY - box.top, box.height),
  };
};

/** What the arrow keys do on an area or a slider: how far to the right and how far up. */
function stepOf(event: KeyboardEvent): { readonly x: number; readonly y: number } | undefined {
  const step = KEY_STEP * (event.shiftKey ? 10 : 1);
  switch (event.key) {
    case "ArrowLeft":
      return { x: -step, y: 0 };
    case "ArrowRight":
      return { x: step, y: 0 };
    case "ArrowUp":
      return { x: 0, y: step };
    case "ArrowDown":
      return { x: 0, y: -step };
    default:
      return undefined;
  }
}

/** The keys that take a slider to one of its ends. */
const ENDS: ReadonlyMap<string, number> = new Map([
  ["Home", 0],
  ["End", 1],
]);

/**
 * All there is to picking a color: an area for how much and how bright, the hue, how much shows, the
 * digits, a color from the screen and the ones used last. Dragging shows it, letting go is one step,
 * and Escape during a drag goes back.
 */
export function ColorPicker(props: ColorPickerProps) {
  const { label, value, readOnly = false, alpha = true, onPreview, onCommit, onCancel } = props;
  const { recentColors } = useWorkbench();
  const { t } = useTranslation();
  const recent = useSyncExternalStore(recentColors.subscribe, recentColors.getColors);
  // A gray has no hue and black nothing else either, so what people picked stays here meanwhile.
  const [picked, setPicked] = useState<PickedColor>(() => pickedOf(value ?? START));
  const [known, setKnown] = useState(value);
  const [held, setHeld] = useState(false);
  const [typed, setTyped] = useState<string>();
  if (value !== known && !held) {
    setKnown(value);
    if (value !== undefined && value.toLowerCase() !== colorOf(picked)) setPicked(pickedOf(value));
  }
  const color = colorOf(picked);
  /** What a hand holds, ahead of what is drawn, and what was there before it. */
  const hold = useRef<{ now: PickedColor; readonly before: PickedColor } | undefined>(undefined);

  const show = (next: PickedColor) => {
    if (hold.current) hold.current.now = next;
    else hold.current = { now: next, before: picked };
    setHeld(true);
    setPicked(next);
    onPreview(colorOf(next));
  };
  const take = (next: string) => {
    hold.current = undefined;
    setHeld(false);
    recentColors.note(next);
    onCommit(next);
  };
  const letGo = () => {
    if (hold.current) take(colorOf(hold.current.now));
  };
  const goBack = () => {
    if (!hold.current) return;
    setPicked(hold.current.before);
    hold.current = undefined;
    setHeld(false);
    onCancel();
  };
  const goBackNow = useRef(goBack);
  useLayoutEffect(() => {
    goBackNow.current = goBack;
  });
  useEffect(() => {
    if (!held) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      event.preventDefault();
      goBackNow.current();
    };
    addEventListener("keydown", onKey, true);
    return () => removeEventListener("keydown", onKey, true);
  }, [held]);
  // Gone in the middle of a drag: nothing was let go, so nothing is written.
  useEffect(() => () => goBackNow.current(), []);

  /**
   * A color from the area or the hues. From one that does not show at all, as where there is none
   * yet, it shows all the way: otherwise people pick colors and nothing happens.
   */
  const toned = (next: Partial<PickedColor>): PickedColor => ({
    ...picked,
    alpha: picked.alpha || 1,
    ...next,
  });

  const choose = (next: string) => {
    setPicked(pickedOf(next));
    take(next);
  };
  const pointing = (pick: (place: { readonly x: number; readonly y: number }) => PickedColor) => ({
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (readOnly || event.button !== 0) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      show(pick(shareIn(event)));
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      if (hold.current && event.currentTarget.hasPointerCapture(event.pointerId)) {
        show(pick(shareIn(event)));
      }
    },
    onPointerUp: letGo,
    onPointerCancel: goBack,
    onKeyUp: (event: KeyboardEvent) => {
      if (event.key.startsWith("Arrow") || ENDS.has(event.key)) letGo();
    },
    onBlur: letGo,
  });
  const share = (at: number) => Math.min(Math.max(at, 0), 1);
  const percent = (at: number) => `${Math.round(at * 100)}%`;
  const slider = (
    name: "hue" | "alpha",
    at: number,
    text: string,
    pick: (at: number) => PickedColor,
  ) => (
    <div
      className={styles.slider}
      data-kind={name}
      role="slider"
      tabIndex={readOnly ? -1 : 0}
      aria-label={t(`color.${name}`)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(at * 100)}
      aria-valuetext={text}
      {...pointing(({ x }) => pick(x))}
      onKeyDown={(event) => {
        const step = stepOf(event);
        const to = step ? share(at + step.x + step.y) : ENDS.get(event.key);
        if (readOnly || to === undefined) return;
        event.preventDefault();
        event.stopPropagation();
        show(pick(to));
      }}
    >
      <span className={styles.knob} style={{ left: percent(at) }} />
    </div>
  );
  const look = {
    "--picked": colorOf({ ...picked, alpha: 1 }),
    "--hue": colorOf({ hue: picked.hue, saturation: 1, brightness: 1, alpha: 1 }),
  } as CSSProperties;
  const finishTyping = () => {
    if (typed === undefined) return;
    const next = parseColor(typed);
    setTyped(undefined);
    if (next === undefined || next === value?.toLowerCase()) return;
    choose(alpha ? next : next.slice(0, 7));
  };

  return (
    <div className={styles.picker} style={look} role="group" aria-label={label}>
      <div
        className={styles.area}
        role="slider"
        tabIndex={readOnly ? -1 : 0}
        data-autofocus=""
        aria-label={t("color.area")}
        aria-valuenow={Math.round(picked.saturation * 100)}
        aria-valuetext={t("color.areaValue", {
          saturation: percent(picked.saturation),
          brightness: percent(picked.brightness),
        })}
        {...pointing(({ x, y }) => toned({ saturation: x, brightness: 1 - y }))}
        onKeyDown={(event) => {
          const step = readOnly ? undefined : stepOf(event);
          if (!step) return;
          event.preventDefault();
          event.stopPropagation();
          show(
            toned({
              saturation: share(picked.saturation + step.x),
              brightness: share(picked.brightness + step.y),
            }),
          );
        }}
      >
        <span
          className={styles.knob}
          style={{ left: percent(picked.saturation), top: percent(1 - picked.brightness) }}
        />
      </div>
      <div className={styles.tools}>
        <DropperButton readOnly={readOnly} onPick={props.onPick} onTake={choose} />
        <div className={styles.sliders}>
          {slider("hue", picked.hue / 360, `${Math.round(picked.hue)}°`, (at) =>
            toned({
              // The end is where it starts, and would jump there.
              hue: Math.min(at * 360, 359.9),
              // No color has none of any hue: the first one people pick is full.
              ...(color === TRANSPARENT && { saturation: 1, brightness: 1 }),
            }),
          )}
          {alpha &&
            slider("alpha", picked.alpha, percent(picked.alpha), (at) => ({
              ...picked,
              alpha: at,
            }))}
        </div>
      </div>
      <div className={styles.digits}>
        <input
          type="text"
          className={styles.hex}
          aria-label={t("color.hex")}
          aria-invalid={(typed !== undefined && parseColor(typed) === undefined) || undefined}
          spellCheck={false}
          readOnly={readOnly}
          value={
            typed ?? (!held && (value ?? TRANSPARENT) === TRANSPARENT ? "" : color.slice(0, 7))
          }
          placeholder="#"
          onChange={(event) => setTyped(event.target.value)}
          onFocus={(event) => event.target.select()}
          onBlur={finishTyping}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || typed === undefined) return;
            if (event.key === "Enter") finishTyping();
            else if (event.key === "Escape") {
              // Only what was typed goes, and the picker stays.
              event.stopPropagation();
              setTyped(undefined);
            }
          }}
        />
        {alpha && <span className={styles.percent}>{percent(picked.alpha)}</span>}
      </div>
      {recent.length > 0 && (
        <div className={styles.recent} role="group" aria-label={t("color.recent")}>
          {recent.map((one) => (
            <button
              key={one}
              type="button"
              className={styles.chip}
              style={{ "--chip": alpha ? one : one.slice(0, 7) } as CSSProperties}
              aria-label={one}
              title={one}
              disabled={readOnly}
              onClick={() => choose(alpha ? one : one.slice(0, 7))}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/** The picker, pointing at what opened it. */
export function ColorBubble({
  anchor,
  onClose,
  ...props
}: ColorPickerProps & { readonly anchor: DOMRect; readonly onClose: () => void }) {
  return (
    <Bubble anchor={anchor} title={props.label} onClose={onClose}>
      <ColorPicker {...props} />
    </Bubble>
  );
}

export interface ColorFieldProps extends ColorPickerProps {
  /** Said where there is no color to show: that there is none of its own, or several. */
  readonly placeholder?: string | undefined;
  readonly tried?: boolean | undefined;
  /** Only the color, where there is no room for its digits. */
  readonly compact?: boolean | undefined;
}

/** A color in a row: a swatch that opens the picker, and its digits, which people can type over. */
export function ColorField(props: ColorFieldProps) {
  const { label, value, readOnly = false, alpha = true, placeholder = "", tried, compact } = props;
  const { recentColors } = useWorkbench();
  const { t } = useTranslation();
  const [anchor, setAnchor] = useState<DOMRect>();
  const [shown, setShown] = useState<string>();
  const [typed, setTyped] = useState<string>();
  const color = shown ?? value?.toLowerCase();
  const none = color === TRANSPARENT;
  const finish = () => {
    if (typed === undefined) return;
    setTyped(undefined);
    const parsed = parseColor(typed);
    const next = alpha ? parsed : parsed?.slice(0, 7);
    if (next === undefined || next === value?.toLowerCase()) return;
    recentColors.note(next);
    props.onCommit(next);
  };
  return (
    <span className={styles.field} data-tried={tried || undefined}>
      <button
        type="button"
        className={styles.swatch}
        style={{ "--chip": color ?? "transparent" } as CSSProperties}
        aria-label={compact ? label : t("color.pick", { name: label })}
        aria-haspopup="dialog"
        aria-expanded={anchor !== undefined}
        disabled={readOnly}
        data-none={color === undefined || undefined}
        onClick={(event) => setAnchor(event.currentTarget.getBoundingClientRect())}
      />
      {!compact && (
        <input
          type="text"
          className={styles.fieldHex}
          aria-label={label}
          aria-invalid={(typed !== undefined && parseColor(typed) === undefined) || undefined}
          spellCheck={false}
          readOnly={readOnly}
          placeholder={none ? t("color.none") : placeholder}
          value={typed ?? (none ? "" : (color ?? ""))}
          onChange={(event) => setTyped(event.target.value)}
          onFocus={(event) => event.target.select()}
          onBlur={finish}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Enter") event.currentTarget.blur();
            else if (event.key === "Escape" && typed !== undefined) {
              event.stopPropagation();
              setTyped(undefined);
            }
          }}
        />
      )}
      {/* Here too where the color is to be found in the picture, such as the one to key out. */}
      {props.onPick && (
        <DropperButton
          of={label}
          readOnly={readOnly}
          onPick={props.onPick}
          onTake={(next) => {
            recentColors.note(next);
            props.onCommit(next);
          }}
        />
      )}
      {anchor && (
        <ColorBubble
          onPick={props.onPick}
          anchor={anchor}
          label={label}
          value={value}
          alpha={alpha}
          onPreview={(next) => {
            setShown(next);
            props.onPreview(next);
          }}
          onCommit={(next) => {
            setShown(undefined);
            props.onCommit(next);
          }}
          onCancel={() => {
            setShown(undefined);
            props.onCancel();
          }}
          onClose={() => setAnchor(undefined)}
        />
      )}
    </span>
  );
}
