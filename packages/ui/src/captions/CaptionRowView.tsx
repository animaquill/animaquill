import {
  memo,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { Paintbrush } from "lucide-react";
import { useTranslation } from "react-i18next";
import { IconButton } from "../parts/Button.tsx";
import { NumberField } from "../parts/NumberField.tsx";
import { formatTimecode, type FrameRate } from "../timeline/frames.ts";
import { holds } from "../workbench/hands.ts";
import { isOnEdge } from "./caret.ts";
import styles from "./CaptionsPanel.module.css";
import type { CaptionEditor } from "./editor.ts";
import type { CaptionRow, Field, Match } from "./rows.ts";
import { firstFrameOf } from "./rows.ts";
import { momentScale } from "./time-scale.ts";

/** The place in a text that is under the pointer. */
function placeAt(element: HTMLElement, x: number, y: number): number {
  const caret = document.caretPositionFromPoint?.(x, y);
  if (!caret || !element.contains(caret.offsetNode)) return element.textContent.length;
  const before = document.createRange();
  before.setStart(element, 0);
  before.setEnd(caret.offsetNode, caret.offset);
  return before.toString().length;
}

interface CaptionRowProps {
  readonly editor: CaptionEditor;
  readonly row: CaptionRow;
  readonly rate: FrameRate;
  readonly bilingual: boolean;
  readonly locked: boolean;
  readonly active: boolean;
  /** Tab goes to it, as the one of the list. */
  readonly stop: boolean;
  /** The keyboard is about to go there. */
  readonly wanted: boolean;
  readonly selected: boolean;
  /** It shows where the playhead is. */
  readonly current: boolean;
  /** Where it has what people look for, and which of those they are at. */
  readonly matches: readonly Match[] | undefined;
  readonly match: Match | undefined;
  readonly onUndo: (direction: "undo" | "redo") => void;
  readonly onMenu: (event: MouseEvent, row: CaptionRow) => void;
  /** Shows the looks for it, next to a place. */
  readonly onLooks: (row: CaptionRow, anchor: DOMRect) => void;
}

const isPlain = (event: KeyboardEvent) =>
  !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;

/** One caption: its number, when it is there, and what it says, all of it to change in place. */
export const CaptionRowView = memo(function CaptionRowView(props: CaptionRowProps) {
  const { editor, row, bilingual, active, selected, current, onMenu } = props;
  const { t } = useTranslation();
  const number = String(row.number);
  const { text } = useSyncExternalStore(editor.subscribeTyped, () => editor.textsOf(row));
  /** Fields cost much more to lay out than words: only the row at hand has them. */
  const [near, setNear] = useState(false);
  const live = near || active || props.wanted;
  /** The mouse says itself what it selects, and the focus that comes with it does not. */
  const pressing = useRef(false);
  const press = (element: HTMLElement, how: "only" | "toggle" | "range") => {
    pressing.current = true;
    element.focus({ preventScroll: true });
    pressing.current = false;
    editor.select(row.id, how);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.target !== event.currentTarget) return;
    const { key } = event;
    const by = key === "ArrowUp" ? -1 : key === "ArrowDown" ? 1 : 0;
    if (by !== 0 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      if (event.shiftKey) {
        const { rows } = editor.getSnapshot();
        const next = rows[rows.findIndex(({ id }) => id === row.id) + by];
        if (next) editor.extend(next.id);
      } else editor.step(row.id, by, "row");
    } else if ((key === "Enter" || key === "F2") && isPlain(event)) {
      event.preventDefault();
      editor.open(row.id, "end");
    } else if ((key === "Delete" || key === "Backspace") && isPlain(event)) {
      event.preventDefault();
      editor.removeSelected();
    } else if (key.toLowerCase() === "a" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      editor.selectAll();
    }
  };

  return (
    <div
      role="listitem"
      className={styles.row}
      data-row={row.id}
      data-active={active || undefined}
      data-selected={selected || undefined}
      data-current={current || undefined}
      data-fresh={row.fresh || undefined}
      aria-current={current || undefined}
      aria-label={t("captions.row", {
        number,
        text: text.replaceAll("\n", " "),
        interpolation: { escapeValue: false },
      })}
      tabIndex={props.stop ? 0 : -1}
      {...(!row.fresh && holds("clip", row.id))}
      onKeyDown={onKeyDown}
      // Before the field under the pointer takes it: with these keys a click selects the row.
      onMouseDownCapture={(event) => {
        if (event.button !== 0 || !(event.shiftKey || event.ctrlKey || event.metaKey)) return;
        if (event.shiftKey && document.activeElement === event.target) return;
        event.preventDefault();
        event.stopPropagation();
        press(event.currentTarget, event.shiftKey ? "range" : "toggle");
      }}
      onMouseDown={(event) => {
        if (event.button !== 0 || event.target instanceof HTMLTextAreaElement) return;
        if (event.target instanceof Element && event.target.closest("input, button")) return;
        event.preventDefault();
        press(event.currentTarget, "only");
      }}
      onFocus={(event) => {
        if (event.target !== event.currentTarget || pressing.current) return;
        if (!editor.getSnapshot().selection.has(row.id)) editor.enter(row.id, false);
      }}
      onBlur={({ currentTarget, relatedTarget }) => {
        if (currentTarget.contains(relatedTarget)) return;
        // Another window is in front now, and people come back to where they were.
        editor.commit({ leaving: document.hasFocus(), row: row.id });
      }}
      onContextMenu={(event) => onMenu(event, row)}
      onPointerEnter={() => setNear(true)}
      onPointerLeave={() => setNear(false)}
    >
      <span className={styles.number}>{number}</span>
      <Times {...props} live={live} />
      <span className={styles.texts}>
        <TextLine {...props} live={live} field="text" />
        {bilingual && <TextLine {...props} live={live} field="second" />}
      </span>
      {row.styled && (
        <IconButton
          size="small"
          className={styles.own}
          label={t("captions.style.own")}
          tabIndex={active ? 0 : -1}
          onClick={(event) => props.onLooks(row, event.currentTarget.getBoundingClientRect())}
        >
          <Paintbrush size={12} />
        </IconButton>
      )}
    </div>
  );
});

/** When it comes and when it goes. Only where the mouse or the keyboard is are there real fields. */
function Times({ editor, row, rate, live, locked }: CaptionRowProps & { readonly live: boolean }) {
  const { t } = useTranslation();
  const [moved, setMoved] = useState<{ start?: number; end?: number }>();
  const start = firstFrameOf(row.start, rate);
  const end = firstFrameOf(row.end, rate);
  const shown = { start: moved?.start ?? start, end: moved?.end ?? end };
  const isLive = (live || moved !== undefined) && !locked;
  const room = isLive ? editor.roomOf(row.id) : undefined;

  const field = (edge: "start" | "end", value: number, from: number, to: number) => (
    <NumberField
      className={styles.moment}
      label={t(`captions.${edge}`)}
      scale={momentScale(rate, from, to)}
      value={value}
      onPreview={(frame) => setMoved({ [edge]: frame })}
      onCancel={() => setMoved(undefined)}
      onCommit={(frame) => {
        setMoved(undefined);
        if (frame !== value) editor.setTimes(row.id, { [edge]: frame });
      }}
    />
  );
  return (
    <span
      className={styles.times}
      data-fast={row.fast || undefined}
      {...(row.fast && { title: t("captions.fast") })}
    >
      {room ? (
        <>
          {field("start", start, room.from, end - 1)}
          <i aria-hidden>–</i>
          {field("end", end, start + 1, room.to)}
        </>
      ) : (
        <>
          <span className={styles.still}>{formatTimecode(shown.start, rate)}</span>
          <i aria-hidden>–</i>
          <span className={styles.still}>{formatTimecode(shown.end, rate)}</span>
        </>
      )}
    </span>
  );
}

/** What it says, with what people look for marked in it. */
function marked(
  text: string,
  matches: readonly Match[] | undefined,
  match: Match | undefined,
): ReactNode {
  if (!matches || matches.length === 0) return text;
  const parts: ReactNode[] = [];
  let at = 0;
  for (const one of matches) {
    parts.push(text.slice(at, one.from));
    parts.push(
      <mark key={one.from} data-at={one === match || undefined}>
        {text.slice(one.from, one.to)}
      </mark>,
    );
    at = one.to;
  }
  parts.push(text.slice(at));
  return parts;
}

function TextLine({
  editor,
  row,
  field,
  locked,
  matches,
  match,
  bilingual,
  onUndo,
  live,
}: CaptionRowProps & { readonly live: boolean; readonly field: Field }) {
  const { t } = useTranslation();
  const texts = useSyncExternalStore(editor.subscribeTyped, () => editor.textsOf(row));
  const behind = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const caret = useRef<number>(undefined);
  const value = texts[field];
  const own = value === row[field] ? matches?.filter((one) => one.field === field) : undefined;
  const hint = field === "second" ? t("captions.secondHint") : undefined;
  const isStill = locked || row.linked || editor.isGoing(row.id);

  // A text that changed without people typing it puts the caret at its end: back to where it was.
  useLayoutEffect(() => {
    const element = area.current;
    if (!element || document.activeElement !== element || caret.current === undefined) return;
    if (element.selectionStart !== value.length || caret.current >= value.length) return;
    element.setSelectionRange(caret.current, caret.current);
  }, [value]);

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // During composition the keys belong to the input method.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    const { currentTarget: element, key } = event;
    const { selectionStart: from, selectionEnd: to } = element;
    const isMod = (event.ctrlKey || event.metaKey) && !event.altKey;
    const stop = () => {
      event.preventDefault();
      event.stopPropagation();
    };
    if (isMod && /^[yz]$/i.test(key)) {
      const direction = key.toLowerCase() === "y" || event.shiftKey ? "redo" : "undo";
      event.stopPropagation();
      if (editor.takesBackTyping(direction)) return;
      event.preventDefault();
      onUndo(direction);
      return;
    }
    if (key === "Escape") {
      stop();
      editor.commit({ leaving: false });
      element.closest<HTMLElement>("[data-row]")?.focus({ preventScroll: true });
      return;
    }
    if (key === "Enter" && !event.shiftKey && !event.altKey) {
      stop();
      if (!event.repeat) editor.next(row.id, field, to);
      return;
    }
    if (!isPlain(event)) return;
    if (key === "ArrowUp" || key === "ArrowDown") {
      const by = key === "ArrowUp" ? -1 : 1;
      if (from !== to || !behind.current) return;
      if (!isOnEdge(behind.current, from, by < 0 ? "first" : "last")) return;
      const inRow = bilingual && (by > 0 ? field === "text" : field === "second");
      if (inRow) editor.goTo(row.id, field === "text" ? "second" : "text", from);
      else if (!editor.step(row.id, by, bilingual && by < 0 ? "second" : "text", from)) return;
      stop();
      return;
    }
    if (from !== to) return;
    if (key === "Backspace" && from === 0) {
      if (field === "second") {
        if (value === "") {
          stop();
          editor.goTo(row.id, "text", "end");
        }
      } else if (editor.mergeWith(row.id, -1)) stop();
    } else if (key === "Delete" && field === "text" && to === value.length) {
      if (editor.mergeWith(row.id, 1)) stop();
    }
  };

  return (
    <span className={styles.line} data-field={field} data-live={live || undefined}>
      <span
        ref={behind}
        className={styles.behind}
        aria-hidden
        data-hint={(hint !== undefined && value === "" && !live) || undefined}
        // The field came too late for this press, as when a row scrolls in under the pointer.
        onMouseDown={(event) => {
          if (live || event.button !== 0) return;
          event.preventDefault();
          event.stopPropagation();
          const { clientX, clientY, currentTarget } = event;
          const at = Math.min(placeAt(currentTarget, clientX, clientY), value.length);
          editor.enter(row.id, true);
          editor.goTo(row.id, field, at);
        }}
      >
        {value === "" && !live ? hint : marked(value, own, match)}
        {"\u200b"}
      </span>
      {live && (
        <textarea
          ref={area}
          rows={1}
          value={value}
          aria-label={t(`captions.${field}`, { number: row.number })}
          placeholder={hint}
          readOnly={isStill}
          spellCheck={false}
          autoComplete="off"
          tabIndex={0}
          onChange={(event) => {
            const { inputType = "" } = event.nativeEvent as InputEvent;
            caret.current = event.currentTarget.selectionStart;
            editor.type(row.id, field, event.currentTarget.value, inputType === "historyUndo");
          }}
          onSelect={(event) => {
            caret.current = event.currentTarget.selectionStart;
          }}
          onMouseDown={(event) => {
            if (event.button === 0) editor.enter(row.id, true);
          }}
          onFocus={() => {
            if (editor.getSnapshot().active !== row.id) editor.enter(row.id, false);
          }}
          onKeyDown={onKeyDown}
        />
      )}
    </span>
  );
}
