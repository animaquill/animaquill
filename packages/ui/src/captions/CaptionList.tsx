import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type MouseEvent,
} from "react";
import { useTranslation } from "react-i18next";
import type { TimelineEditor } from "../timeline/editor.ts";
import type { FrameRate } from "../timeline/frames.ts";
import { CaptionRowView } from "./CaptionRowView.tsx";
import styles from "./CaptionsPanel.module.css";
import type { Caret, CaptionEditor } from "./editor.ts";
import { RowHeights, partsOf } from "./heights.ts";
import type { CaptionRow, Match } from "./rows.ts";

/** Rows beyond what shows that are there already, in pixels, so that scrolling meets no holes. */
const SPARE = 600;
/** The list draws again after scrolling this far. */
const STEP = 80;
/** What a row takes before it was on the page: its frame, a line, and characters in a line. */
const ROW = 14;
const LINE = 20;
const CHARACTER = 13;
/** What the number and the times take of its width, where they are beside the text. */
const BESIDE = 230;

function putCaret(area: HTMLTextAreaElement, caret: Caret): void {
  const { length } = area.value;
  if (typeof caret === "object") area.setSelectionRange(caret.from, caret.to);
  else {
    const at = caret === "start" ? 0 : typeof caret === "number" ? Math.min(caret, length) : length;
    area.setSelectionRange(caret === "all" ? 0 : at, at);
  }
}

/** Every caption of a track, of which only those that show are on the page. */
export function CaptionList({
  editor,
  timeline,
  rate,
  onMenu,
  onLooks,
  onUndo,
}: {
  readonly editor: CaptionEditor;
  readonly timeline: TimelineEditor;
  readonly rate: FrameRate;
  readonly onMenu: (event: MouseEvent, row: CaptionRow) => void;
  readonly onLooks: (row: CaptionRow, anchor: DOMRect) => void;
  readonly onUndo: (direction: "undo" | "redo") => void;
}) {
  const { t } = useTranslation();
  const snapshot = useSyncExternalStore(editor.subscribe, editor.getSnapshot);
  const current = useSyncExternalStore(timeline.subscribeView, () => editor.current);
  const { rows, active, selection, bilingual, locked, goal, finding } = snapshot;
  const list = useRef<HTMLDivElement>(null);
  const [heights] = useState(() => new RowHeights());
  const [view, setView] = useState({ top: 0, height: 600, width: 0 });
  /** Whether the keyboard was in the list when it was drawn last. */
  const hadFocus = useRef(false);
  /** The mouse is about to put the keyboard somewhere itself. */
  const pointing = useRef(false);

  const measure = () => {
    for (const element of list.current?.querySelectorAll<HTMLElement>("[data-row]") ?? [])
      heights.note(editor.keyOf(element.dataset["row"] ?? ""), element.offsetHeight);
  };

  useLayoutEffect(() => {
    const element = list.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      const { clientHeight: height, clientWidth: width } = element;
      if (height === 0) return;
      heights.setWidth(width);
      setView((before) =>
        before.height === height && before.width === width ? before : { ...before, height, width },
      );
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [heights]);

  const wide = Math.max(1, Math.floor((Math.max(view.width, 300) - BESIDE) / CHARACTER));
  const [keys, likely] = useMemo(() => {
    const linesOf = (text: string) =>
      text.split("\n").reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / wide)), 0);
    return [
      rows.map(({ id }) => editor.keyOf(id)),
      rows.map((row) => ROW + LINE * (linesOf(row.text) + (bilingual ? linesOf(row.second) : 0))),
    ];
  }, [editor, rows, bilingual, wide]);
  const offsets = heights.offsets(keys, (index) => likely[index] ?? ROW + LINE);
  const indexOf = (id: string | undefined) =>
    id === undefined ? -1 : rows.findIndex((row) => row.id === id);
  const parts = partsOf(offsets, { from: view.top, to: view.top + view.height, spare: SPARE }, [
    indexOf(active),
    indexOf(goal?.id),
    indexOf(current),
  ]);

  // Tab always gets into the list: to where people are, or where the playhead is, or its top.
  const first = parts.find((part) => part.kind !== "gap");
  const stop = [indexOf(active), indexOf(current)].find((index) => index >= 0) ?? first?.index;

  const rowElement = (id: string) =>
    list.current?.querySelector<HTMLElement>(`[data-row="${CSS.escape(id)}"]`);

  /** Brings a row into view: a little when it is near, and to the middle when it is far. */
  const reveal = (element: HTMLElement) => {
    const box = list.current?.getBoundingClientRect();
    if (!box) return;
    const { top, bottom, height } = element.getBoundingClientRect();
    if (top >= box.top && bottom <= box.bottom) return;
    const away = Math.max(box.top - top, bottom - box.bottom);
    element.scrollIntoView({ block: away > height * 2 ? "center" : "nearest" });
  };

  // Every time: a row is as high as what it says, which changes as people type.
  useLayoutEffect(measure);

  useLayoutEffect(() => {
    if (!goal) return;
    const element = rowElement(goal.id);
    if (!element) {
      if (indexOf(goal.id) < 0) editor.reached(goal);
      return;
    }
    if (goal.field === "row") element.focus({ preventScroll: true });
    else if (goal.field) {
      const area = element.querySelector<HTMLTextAreaElement>(
        `[data-field="${goal.field}"] textarea`,
      );
      (area ?? element).focus({ preventScroll: true });
      if (area) putCaret(area, goal.caret ?? "end");
    }
    reveal(element);
    editor.reached(goal);
    // oxlint-disable-next-line react/exhaustive-deps -- once for each place it is asked to go to
  }, [goal, rows]);

  // The row people were on went, as when a cut is taken back: they go on beside it.
  useLayoutEffect(() => {
    if (pointing.current || !hadFocus.current || document.activeElement !== document.body) return;
    const element = active === undefined ? undefined : rowElement(active);
    if (element) element.focus({ preventScroll: true });
    else hadFocus.current = false;
    // oxlint-disable-next-line react/exhaustive-deps -- only when a row can have gone
  }, [rows, active]);

  // Goes along with the playhead, unless people are typing somewhere in it.
  useLayoutEffect(() => {
    if (current === undefined || goal) return;
    if (list.current?.contains(document.activeElement)) return;
    const element = rowElement(current);
    if (element) reveal(element);
    // oxlint-disable-next-line react/exhaustive-deps -- when another one shows
  }, [current]);

  const byRow = new Map<string, Match[]>();
  for (const match of finding?.matches ?? []) {
    const there = byRow.get(match.id);
    if (there) there.push(match);
    else byRow.set(match.id, [match]);
  }
  const match = finding?.at === undefined ? undefined : finding.matches[finding.at];

  return (
    <div
      ref={list}
      className={styles.list}
      role="list"
      aria-label={t("panel.captions.title")}
      onScroll={(event) => {
        const { scrollTop } = event.currentTarget;
        const top = Math.floor(scrollTop / STEP) * STEP;
        if (top === view.top) return;
        measure();
        setView((before) => ({ ...before, top }));
      }}
      onMouseDownCapture={() => {
        pointing.current = true;
        requestAnimationFrame(() => {
          pointing.current = false;
        });
      }}
      onFocus={() => {
        hadFocus.current = true;
      }}
      onBlur={({ currentTarget, relatedTarget }) => {
        if (!currentTarget.contains(relatedTarget) && document.hasFocus()) hadFocus.current = false;
      }}
    >
      {parts.map((part) => {
        if (part.kind === "gap")
          return (
            <div
              key={`gap-${part.before}`}
              className={styles.gap}
              style={{ height: part.height }}
            />
          );
        const row = rows[part.index] as CaptionRow;
        return (
          <CaptionRowView
            key={editor.keyOf(row.id)}
            editor={editor}
            row={row}
            rate={rate}
            bilingual={bilingual}
            locked={locked}
            active={row.id === active}
            stop={part.index === stop}
            wanted={row.id === goal?.id}
            selected={selection.has(row.id)}
            current={row.id === current}
            matches={byRow.get(row.id)}
            match={match?.id === row.id ? match : undefined}
            onUndo={onUndo}
            onMenu={onMenu}
            onLooks={onLooks}
          />
        );
      })}
    </div>
  );
}
