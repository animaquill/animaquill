import { invert, transformPoint, type Matrix, type Point, type TextLook } from "@animaquill/core";
import { Highlighter } from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ClipboardEvent,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
} from "react";
import { useTranslation } from "react-i18next";
import { useWorkbench } from "../app/context.ts";
import { ColorBubble } from "../color/ColorPicker.tsx";
import { Button, IconButton } from "../parts/Button.tsx";
import {
  caretAt,
  lineEnd,
  spotAt,
  spotBeside,
  stretchesOf,
  wordAround,
  type TextSpot,
} from "../text/caret.ts";
import { chosenIn, type TextTyping, type TypingState } from "../text/typing.ts";
import { boundsOf } from "./pick.ts";
import type { TextOnPicture } from "./scene-of.ts";
import styles from "./TextTypingLayer.module.css";

/** Opening from a menu gives the focus back to where the menu came from: that is not leaving. */
const SETTLING_MS = 400;
const BAR_GAP = 10;
/** About how high the bubble with colors is, with its distance. */
const BUBBLE_ROOM = 290;
const EDGE = 6;

const spotOf = ({ field, head, upstream }: TypingState): TextSpot => ({
  second: field === "second",
  at: head,
  upstream,
});

/** The colors of a text as it shows, by their property. */
const colorsOf = (look: TextLook): Readonly<Record<string, string>> => ({
  "text.color": look.color,
  "text.second.color": look.secondColor,
  "text.emphasis.color": look.emphasisColor,
});

const svgMatrix = (matrix: Matrix) => `matrix(${matrix.join(" ")})`;

interface LayerProps {
  /** The canvas of the overlay, which says itself what a press on it does. */
  readonly canvas: RefObject<HTMLCanvasElement | null>;
}

/** Typing right on the picture: see `TextTyping`. Nothing while nobody types. */
export function TextTypingLayer({ canvas }: LayerProps) {
  const { typing, overlay } = useWorkbench();
  const state = useSyncExternalStore(typing.subscribe, typing.getSnapshot);
  const { scene } = useSyncExternalStore(overlay.subscribe, overlay.getSnapshot);
  // The field they type in has all of this when it is beside the picture.
  if (!state || state.beside) return null;
  const on = scene.typing?.clip === state.clip ? scene.typing : undefined;
  return <Typing key={state.clip} typing={typing} state={state} on={on} canvas={canvas} />;
}

interface TypingProps extends LayerProps {
  readonly typing: TextTyping;
  readonly state: TypingState;
  /** Where the text is; not known for a moment while its font comes. */
  readonly on: TextOnPicture | undefined;
}

/**
 * The keyboard and the input method go to a field that nobody sees, right where the caret is, so
 * that the candidates of the input method come up there. The text itself is only drawn once, by
 * the compositor, as in the video: here is only the caret and what is chosen.
 */
function Typing({ typing, state, on, canvas }: TypingProps) {
  const { t } = useTranslation();
  const root = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  /** Where what the input method puts together starts, and how long it is. */
  const composing = useRef<{ from: number; length: number }>(undefined);
  /** Where the caret goes back to when it goes through a short line. */
  const goal = useRef<number>(undefined);
  const [isChoosing, setChoosing] = useState(false);
  const [isPicking, setPicking] = useState(false);
  const picking = useRef(false);
  const text = state[state.field];

  // The field follows, except while the input method has it: writing there would end what it does.
  useLayoutEffect(() => {
    const element = field.current;
    if (!element || composing.current) return;
    if (element.value !== text) element.value = text;
    const [from, to] = chosenIn(state);
    const direction = state.head < state.anchor ? "backward" : "forward";
    if (element.selectionStart !== from || element.selectionEnd !== to) {
      element.setSelectionRange(from, to, direction);
    }
  });

  useEffect(() => {
    const element = field.current;
    const page = element?.ownerDocument;
    if (!element || !page) return;
    const opener = page.activeElement;
    const began = performance.now();
    element.focus({ preventScroll: true });
    const isInside = (target: EventTarget | null) => {
      if (!(target instanceof Element)) return true;
      if (root.current?.contains(target) || target === canvas.current) return true;
      return picking.current && target.closest("[data-bubble]") !== null;
    };
    const onPointerDown = ({ target }: Event) => {
      if (isInside(target)) return;
      // The input method takes over what it has first, as it does in any field.
      if (composing.current) element.blur();
      typing.leave();
    };
    const onFocusIn = ({ target }: Event) => {
      // A press on the picture that did not end it, as people have to choose first.
      if (target === canvas.current && typing.getSnapshot()) {
        element.focus({ preventScroll: true });
        return;
      }
      // Code of a scene can take the focus, which `KeyboardKeeper` takes back.
      if (isInside(target) || (target as Element).tagName === "IFRAME") return;
      if (performance.now() - began < SETTLING_MS) element.focus({ preventScroll: true });
      // Into another field they go to type there, which nothing here may keep them from.
      else if ((target as Element).matches("input, textarea, [contenteditable]")) typing.leaveNow();
      else typing.finish();
    };
    page.addEventListener("pointerdown", onPointerDown, true);
    page.addEventListener("focusin", onFocusIn);
    return () => {
      page.removeEventListener("pointerdown", onPointerDown, true);
      page.removeEventListener("focusin", onFocusIn);
      const now = page.activeElement;
      const isLost = now === null || now === page.body || now === element;
      if (isLost && opener instanceof HTMLElement) opener.focus({ preventScroll: true });
    };
  }, [typing, canvas]);

  const read = () => {
    const element = field.current;
    if (!element) return;
    const { selectionStart: from, selectionEnd: to, selectionDirection } = element;
    const [anchor, head] = selectionDirection === "backward" ? [to, from] : [from, to];
    const range = composing.current;
    if (element.value !== text || range) {
      const put = range && { from: range.from, to: range.from + range.length };
      typing.write(element.value, anchor, head, put);
    } else if (anchor !== state.anchor || head !== state.head) {
      typing.select(state.field, anchor, head);
    }
  };

  const onPicking = useCallback((isOpen: boolean) => {
    // At once as well, as the bubble takes the focus before this shows again.
    picking.current = isOpen;
    setPicking(isOpen);
  }, []);

  const move = (spot: TextSpot, extend: boolean) => {
    typing.moveTo(spot, extend);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // The input method has these: Enter takes a candidate, and Escape gives up on it.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    const { key, shiftKey } = event;
    const mod = event.ctrlKey || event.metaKey;
    const done = () => {
      event.preventDefault();
      event.stopPropagation();
    };
    if (key !== "ArrowUp" && key !== "ArrowDown") goal.current = undefined;
    if (key === "Escape" || (key === "Enter" && (mod || (state.caption && !shiftKey)))) {
      done();
      typing.finish();
      return;
    }
    if (mod && !event.altKey && (key === "z" || key === "Z" || key === "y")) {
      done();
      if (shiftKey || key === "y") typing.redo();
      else typing.undo();
      return;
    }
    if (!on || mod || event.altKey) return;
    const spot = spotOf(state);
    if (key === "ArrowUp" || key === "ArrowDown") {
      done();
      goal.current ??= caretAt(on.layout, spot).x;
      const by = key === "ArrowUp" ? -1 : 1;
      move(spotBeside(on.layout, spot, by, goal.current, !shiftKey), shiftKey);
    } else if (key === "Home" || key === "End") {
      done();
      move(lineEnd(on.layout, spot, key === "Home" ? "start" : "end"), shiftKey);
    }
  };

  /** Text from elsewhere comes as text, with new lines as they are. */
  const onPaste = (event: ClipboardEvent) => event.stopPropagation();

  const caret = on && caretAt(on.layout, spotOf(state));
  const start = on && state.composing ? { ...spotOf(state), at: state.composing.from } : undefined;
  const at = on && (start ? caretAt(on.layout, start) : caret);
  return (
    <div ref={root} className={styles.layer} data-text-typing="">
      <textarea
        ref={field}
        className={styles.field}
        style={at && on ? fieldAt(on.toScreen, at) : undefined}
        aria-label={t(state.field === "second" ? "typing.second" : "typing.text")}
        wrap="off"
        spellCheck={false}
        autoComplete="off"
        autoCapitalize="off"
        onInput={read}
        onSelect={read}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        onCompositionStart={({ currentTarget }) => {
          composing.current = { from: currentTarget.selectionStart, length: 0 };
          typing.composeStart();
        }}
        onCompositionUpdate={({ data }) => {
          if (composing.current) composing.current.length = data.length;
        }}
        onCompositionEnd={() => {
          composing.current = undefined;
          read();
          typing.composeEnd();
        }}
      />
      {on && caret && (
        <OnText
          typing={typing}
          state={state}
          on={on}
          caret={caret}
          field={field}
          isPicking={isPicking}
          onChoosing={setChoosing}
        />
      )}
      {on && state.clash === undefined && state.anchor !== state.head && !isChoosing && (
        <ChosenBar typing={typing} state={state} on={on} onPicking={onPicking} field={field} />
      )}
      {on && state.clash !== undefined && <Clash typing={typing} state={state} on={on} />}
    </div>
  );
}

/** The field is as high as the line and starts at the caret, wherever the box of the text turns. */
function fieldAt(
  toScreen: Matrix,
  { x, top, bottom }: { readonly x: number; readonly top: number; readonly bottom: number },
): CSSProperties {
  const from = transformPoint(toScreen, { x, y: top });
  const to = transformPoint(toScreen, { x, y: bottom });
  const height = Math.min(Math.max(Math.hypot(to.x - from.x, to.y - from.y), 12), 200);
  return {
    left: `clamp(0px, ${from.x}px, calc(100% - 2px))`,
    top: `clamp(0px, ${Math.min(from.y, to.y)}px, calc(100% - ${height}px))`,
    height,
    fontSize: height * 0.8,
    lineHeight: `${height}px`,
  };
}

const inBox = ({ width, height }: { readonly width: number; readonly height: number }) => [
  { x: 0, y: 0 },
  { x: width, y: 0 },
  { x: width, y: height },
  { x: 0, y: height },
];

/** What is chosen, what the input method has, and the caret; the pointer goes to the character it is on. */
function OnText({
  typing,
  state,
  on,
  caret,
  field,
  isPicking,
  onChoosing,
}: {
  readonly typing: TextTyping;
  readonly state: TypingState;
  readonly on: TextOnPicture;
  readonly caret: { readonly x: number; readonly top: number; readonly bottom: number };
  readonly field: RefObject<HTMLTextAreaElement | null>;
  /** People look for a color, which shows on what is chosen: nothing may lie over it. */
  readonly isPicking: boolean;
  readonly onChoosing: (on: boolean) => void;
}) {
  const { layout, toScreen } = on;
  const second = state.field === "second";
  const [from, to] = chosenIn(state);
  const chosen = stretchesOf(layout, { second, from, to });
  const put = state.composing ? stretchesOf(layout, { second, ...state.composing }) : [];
  const picture = useRef<SVGSVGElement>(null);

  const spotUnder = (event: MouseEvent, within?: boolean): TextSpot | undefined => {
    const box = picture.current?.getBoundingClientRect();
    const back = invert(toScreen);
    if (!box || !back) return undefined;
    const point: Point = { x: event.clientX - box.left, y: event.clientY - box.top };
    return spotAt(layout, transformPoint(back, point), within);
  };
  const onMouseDown = (event: MouseEvent) => {
    // The field keeps the focus, and with it the input method.
    event.preventDefault();
    if (event.button !== 0) return;
    if (state.composing) {
      field.current?.blur();
      field.current?.focus({ preventScroll: true });
    }
    const spot = spotUnder(event);
    if (!spot) return;
    onChoosing(true);
    const of = spot.second ? "second" : "text";
    if (event.detail >= 3) typing.select(of, 0, state[of].length);
    else if (event.detail === 2) {
      const word = wordAround(state[of], spot.at);
      typing.select(of, word.from, word.to);
    } else typing.moveTo(spot, event.shiftKey);
  };
  const onPointerMove = (event: PointerEvent) => {
    if ((event.buttons & 1) === 0 || event.detail > 1) return;
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const spot = spotUnder(event, second);
    if (spot && spot.at !== state.head) typing.moveTo(spot, true);
  };
  const letGo = () => onChoosing(false);
  const line = { x1: caret.x, x2: caret.x, y1: caret.top, y2: caret.bottom };
  const corners = inBox(layout).map(({ x, y }) => `${x},${y}`);
  return (
    <svg ref={picture} className={styles.picture} aria-hidden="true">
      <g transform={svgMatrix(toScreen)}>
        {chosen.map(({ left, right, top, bottom }) => (
          <rect
            key={`${top} ${left}`}
            className={styles.chosen}
            data-chosen=""
            data-picking={isPicking || undefined}
            x={left}
            y={top}
            width={right - left}
            height={bottom - top}
          />
        ))}
        {put.map(({ left, right, bottom }) => (
          <line
            key={`${bottom} ${left}`}
            className={styles.composing}
            data-composing=""
            x1={left}
            x2={right}
            y1={bottom}
            y2={bottom}
          />
        ))}
        {from === to && (
          <g
            key={`${state.field} ${state.head} ${state[state.field].length}`}
            className={styles.caret}
          >
            <line className={styles.caretHalo} {...line} />
            <line className={styles.caretLine} data-caret="" {...line} />
          </g>
        )}
        {/* oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- the field has the keys */}
        <polygon
          className={styles.grab}
          points={corners.join(" ")}
          onPointerDown={(event) => {
            if (event.button === 0) event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onMouseDown={onMouseDown}
          onPointerMove={onPointerMove}
          onPointerUp={letGo}
          onPointerCancel={letGo}
        />
      </g>
    </svg>
  );
}

/** Puts something over a part of the picture, or under it where there is no room, inside of it. */
function useBeside(corners: readonly Point[]) {
  const bar = useRef<HTMLDivElement>(null);
  const { x, y, width, height } = boundsOf(corners);
  useLayoutEffect(() => {
    const element = bar.current;
    const area = element?.offsetParent;
    if (!element || !area) return;
    const own = { width: element.offsetWidth, height: element.offsetHeight };
    const left = Math.min(x + width / 2 - own.width / 2, area.clientWidth - own.width - EDGE);
    const above = y - BAR_GAP - own.height;
    const below = Math.min(y + height + BAR_GAP, area.clientHeight - own.height - EDGE);
    element.style.left = `${Math.max(left, EDGE)}px`;
    element.style.top = `${above >= EDGE ? above : Math.max(below, EDGE)}px`;
  }, [x, y, width, height]);
  return bar;
}

/**
 * What a bubble of a button points at so that it leaves the chosen characters in sight as well:
 * people look at them while they pick a color. The button alone, where there is no room for that.
 */
function clearOf(
  button: Element,
  area: Element | null | undefined,
  corners: readonly Point[],
): DOMRect {
  const own = button.getBoundingClientRect();
  if (!area || corners.length === 0) return own;
  const chosen = boundsOf(corners);
  const from = area.getBoundingClientRect().top + chosen.y;
  const top = Math.min(own.top, from);
  const bottom = Math.max(own.bottom, from + chosen.height);
  const hasRoom = top > BUBBLE_ROOM || bottom + BUBBLE_ROOM < innerHeight;
  return hasRoom ? new DOMRect(own.left, top, own.width, bottom - top) : own;
}

/** What can be done with the characters that are chosen: make them stand out, and color them. */
function ChosenBar({
  typing,
  state,
  on,
  onPicking,
  field,
}: {
  readonly typing: TextTyping;
  readonly state: TypingState;
  readonly on: TextOnPicture;
  /** While the bubble with colors is open, which is not in here. */
  readonly onPicking: (isPicking: boolean) => void;
  readonly field: RefObject<HTMLTextAreaElement | null>;
}) {
  const { t } = useTranslation();
  const [anchor, setAnchor] = useState<DOMRect>();
  const [from, to] = chosenIn(state);
  const stretches = stretchesOf(on.layout, { second: state.field === "second", from, to });
  const corners = stretches.flatMap(({ left, right, top, bottom }) =>
    [
      { x: left, y: top },
      { x: right, y: top },
      { x: right, y: bottom },
      { x: left, y: bottom },
    ].map((point) => transformPoint(on.toScreen, point)),
  );
  const bar = useBeside(
    corners.length > 0 ? corners : [transformPoint(on.toScreen, { x: 0, y: 0 })],
  );
  useEffect(() => () => onPicking(false), [onPicking]);
  const close = () => {
    setAnchor(undefined);
    onPicking(false);
    typing.cancelColor();
  };
  if (state[state.field].slice(from, to).trim() === "") return null;
  const color = colorsOf(on.look)[typing.colorPath];
  return (
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- its buttons take the keys
    <div
      ref={bar}
      className={styles.bar}
      role="toolbar"
      aria-label={t("typing.bar")}
      // What is chosen stays chosen, and the keyboard with the text.
      onMouseDown={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.defaultPrevented) return;
        event.preventDefault();
        field.current?.focus({ preventScroll: true });
      }}
    >
      <IconButton
        label={t("typing.standOut")}
        pressed={typing.standsOut}
        onClick={() => typing.toggleStandsOut()}
      >
        <Highlighter aria-hidden="true" />
      </IconButton>
      <IconButton
        label={t("typing.color")}
        aria-haspopup="dialog"
        aria-expanded={anchor !== undefined}
        onClick={(event) => {
          // Before the bubble takes the focus, which is outside of all this.
          onPicking(true);
          setAnchor(clearOf(event.currentTarget, bar.current?.offsetParent, corners));
        }}
      >
        <span className={styles.swatch} style={{ "--chip": color } as CSSProperties} />
      </IconButton>
      {anchor && (
        <ColorBubble
          anchor={anchor}
          label={t("typing.color")}
          value={color}
          onPreview={(next) => typing.previewColor(next)}
          onCommit={(next) => typing.commitColor(next)}
          onCancel={() => typing.cancelColor()}
          onClose={close}
        />
      )}
    </div>
  );
}

/** Somebody else changed the same words meanwhile: which ones stay is up to people. */
function Clash({
  typing,
  state,
  on,
}: {
  readonly typing: TextTyping;
  readonly state: TypingState;
  readonly on: TextOnPicture;
}) {
  const { t } = useTranslation();
  const box = useBeside(inBox(on.layout).map((point) => transformPoint(on.toScreen, point)));
  return (
    <div ref={box} className={styles.clash} role="alert">
      <p>{t("typing.clash")}</p>
      <blockquote>{state.clash}</blockquote>
      <div>
        <Button size="small" onClick={() => typing.finish("mine")}>
          {t("typing.mine")}
        </Button>
        <Button size="small" onClick={() => typing.finish("theirs")}>
          {t("typing.theirs")}
        </Button>
      </div>
    </div>
  );
}
