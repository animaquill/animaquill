import type { Workbench } from "../../workbench/workbench.ts";
import { RULER_HEIGHT, type TimelineEditor } from "../../timeline/editor.ts";
import type { AnchorOf } from "./asks.ts";
import { around, insideOf, type Anchor, type Box } from "./place.ts";
import type { AskSubject } from "./targets.ts";

/**
 * Where the things people ask AI about are in the window, for the box and the line beside them: what
 * the canvas of the timeline draws by the timeline, the rest by its element. Asked again whenever
 * something moves.
 */

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** The stage of the timeline that shows, see `useStageMenu`. */
let stage: HTMLElement | undefined;

export function noteStage(element: HTMLElement): () => void {
  stage = element;
  return () => {
    if (stage === element) stage = undefined;
  };
}

export const stageBox = (): DOMRect | undefined => {
  const box = stage?.getBoundingClientRect();
  return box && box.width > 0 && box.height > 0 ? box : undefined;
};

/** Where an element shows in its tab; nothing where it is scrolled away or its tab is behind. */
function shownBox(element: Element | null | undefined): Box | undefined {
  if (!element) return undefined;
  const box = element.getBoundingClientRect();
  if (box.width === 0 && box.height === 0) return undefined;
  const panel = element.closest("[data-panel]")?.getBoundingClientRect();
  const inside = panel ? insideOf(box, panel) : box;
  return inside && inside.height > 0 ? inside : undefined;
}

/** The first of the elements a selector finds that shows, one under `near` before the others. */
function find(selector: string, near: Point | undefined): Box | undefined {
  const boxes = [...document.querySelectorAll(selector)].flatMap(
    (element) => shownBox(element) ?? [],
  );
  return boxes.find((box) => near && holds(box, near)) ?? boxes[0];
}

/** A row of a list, and what is empty in it after its words. */
function rowBox(selector: string): Anchor | undefined {
  const box = find(selector, undefined);
  const row = document.querySelector(`${selector} > button`);
  const words = row?.lastElementChild?.getBoundingClientRect();
  if (!box || !row || !words) return box;
  return { ...box, free: { left: words.right, right: row.getBoundingClientRect().right } };
}

/** The button for all problems, and what is empty in the bar after the last button. */
function allBox(): Anchor | undefined {
  const button = document.querySelector("[data-fix-all]");
  const box = shownBox(button);
  const bar = button?.parentElement;
  const last = bar?.lastElementChild?.getBoundingClientRect();
  if (!box || !bar || !last) return box;
  const { right } = bar.getBoundingClientRect();
  return { ...box, free: { left: last.right, right, atStart: true } };
}

const holds = (box: Box, { x, y }: Point) =>
  x >= box.left && x <= box.left + box.width && y >= box.top && y <= box.top + box.height;

const quoted = (text: string) => `"${CSS.escape(text)}"`;

/**
 * A stretch of time on rows of the timeline, as far as the stage shows it; scrolled out sideways, at
 * the edge it went past, as `away`. `top` and `height` are from the top of the first row; without
 * them it is on the ruler.
 */
function onStage(
  editor: TimelineEditor,
  from: number,
  to: number,
  row?: { readonly top: number; readonly height: number },
): Anchor | undefined {
  const box = stageBox();
  if (!box) return undefined;
  const clamped = (x: number) => Math.max(0, Math.min(x, box.width));
  const [start, end] = [editor.xAt(from), editor.xAt(to)];
  const [left, right] = [clamped(start), clamped(end)];
  // A pixel more: a moment right at the edge shows.
  const away = end < -1 || start > box.width + 1;
  let top = 0;
  let bottom = RULER_HEIGHT;
  if (row) {
    top = Math.max(RULER_HEIGHT, RULER_HEIGHT - editor.scrollY + row.top);
    bottom = Math.min(box.height, RULER_HEIGHT - editor.scrollY + row.top + row.height);
    if (bottom <= top) return undefined;
  }
  return {
    left: box.left + left,
    top: box.top + top,
    width: right - left,
    height: bottom - top,
    ...(away && { away }),
  };
}

/** Clips as one box: those of them that show, or the edge they went past. */
function clipsBox(editor: TimelineEditor, ids: readonly string[]): Anchor | undefined {
  const { model } = editor;
  if (!model) return undefined;
  const boxes = ids.flatMap((id) => {
    const box = model.boxes.get(id);
    const row = model.rowOfClip.get(id);
    return box && row ? (onStage(editor, box.start, box.end, row) ?? []) : [];
  });
  const shown = boxes.filter(({ away }) => !away);
  const box = around(shown.length > 0 ? shown : boxes);
  return box && shown.length === 0 ? { ...box, away: true } : box;
}

/**
 * Where a subject is, asked when it is needed. `pointed` is where people pressed the mouse on it:
 * what is wide, such as a long clip, has the box around there.
 */
export function anchorFor(
  workbench: Workbench,
  subject: AskSubject,
  pointed: Point | undefined,
): AnchorOf {
  const { timeline: editor, code } = workbench;
  const of = editor.model?.id;
  /** Another timeline has something else there, or nothing. */
  const onThis = (where: AnchorOf): AnchorOf => {
    return () => (editor.model?.id === of ? where() : undefined);
  };
  /** Along the time: the moment people pointed at, else the playhead where it is on it. */
  const stageAt = stageBox();
  const time =
    pointed && stageAt && holds(stageAt, pointed)
      ? editor.timeAt(pointed.x - stageAt.left)
      : undefined;
  const alongTime = (box: Anchor | undefined): Anchor | undefined => {
    const now = stageBox();
    if (!box || !now || !editor.model) return box;
    const at = now.left + editor.xAt(time ?? editor.frame / editor.model.rate.fps);
    return at >= box.left && at <= box.left + box.width ? { ...box, at } : box;
  };

  switch (subject.kind) {
    case "clips":
      return onThis(() => alongTime(clipsBox(editor, subject.ids)));
    case "marker":
      return onThis(() => {
        const box = editor.model?.markers.find(({ id }) => id === subject.id);
        return box && onStage(editor, box.time, box.end ?? box.time);
      });
    case "section":
      return onThis(() => {
        const section = editor.model?.sections.find(({ id }) => id === subject.id);
        return section && alongTime(onStage(editor, section.start, section.end));
      });
    case "range":
      return onThis(() => alongTime(onStage(editor, subject.from, subject.to)));
    case "place":
      return onThis(() => {
        const row = editor.model?.rows.find(({ id }) => id === subject.track);
        const box = onStage(editor, subject.seconds, subject.seconds, row);
        // Below the tracks: as high as people pointed.
        const now = stageBox();
        return box && !row && pointed && now && pointed.y > now.top + RULER_HEIGHT
          ? { ...box, top: pointed.y, height: 0 }
          : box;
      });
    case "track":
      return onThis(() => {
        const row = editor.model?.rows.find(({ id }) => id === subject.id);
        // Its header is there wherever the time is scrolled to.
        const at = editor.timeAt(0);
        const box = row && onStage(editor, at, at, row);
        const now = stageBox();
        const { headerWidth } = editor.getSnapshot();
        return box && now && { ...box, left: now.left - headerWidth, width: headerWidth };
      });
    case "property": {
      const row = `[data-ask-property=${quoted(`${subject.clip} ${subject.path}`)}]`;
      return onThis(() => find(row, pointed) ?? clipsBox(editor, [subject.clip]));
    }
    case "keys": {
      const panel = pointed
        ? document.elementFromPoint(pointed.x, pointed.y)?.closest("[data-panel]")
        : undefined;
      const name = panel?.getAttribute("data-panel");
      const keys = `${name ? `[data-panel=${quoted(name)}] ` : ""}[data-mark][aria-selected="true"]`;
      const clips = subject.keys.map(({ clip }) => clip);
      return onThis(
        () =>
          around([...document.querySelectorAll(keys)].flatMap((key) => shownBox(key) ?? [])) ??
          clipsBox(editor, clips),
      );
    }
    case "asset":
    case "scene":
    case "sound":
      return () => find(`[data-resource$=${quoted(`:${subject.kind}:${subject.id}`)}]`, pointed);
    case "problems": {
      const [first, ...others] = subject.problems;
      const one = first && others.length === 0 ? `[data-problem=${quoted(first.id)}]` : undefined;
      // Fixed, it is out of the list: what AI said stays at the top of the tab.
      return () => (one === undefined ? allBox() : rowBox(one)) ?? topOf(`[data-panel="problems"]`);
    }
    case "file": {
      if (subject.from === undefined) {
        const row = `[role="treeitem"][title=${quoted(subject.path)}]`;
        // In the code itself, beside the caret.
        const caret = () =>
          code.getSnapshot().active === subject.path
            ? find('[data-panel="code"] .cursor', undefined)
            : undefined;
        return () => (pointed ? (find(row, pointed) ?? caret()) : (caret() ?? find(row, pointed)));
      }
      const panel = '[data-panel="code"]';
      return () => {
        if (code.getSnapshot().active !== subject.path) return undefined;
        const lines = [...document.querySelectorAll(`${panel} .selected-text`)].flatMap(
          (line) => shownBox(line) ?? [],
        );
        return (
          around(lines) ?? find(`${panel} .cursor`, undefined) ?? topOf(`${panel} .monaco-editor`)
        );
      };
    }
    case "refs":
      return () => undefined;
  }
}

/** The top of an element, as a line: where what was in it is gone. */
function topOf(selector: string): Box | undefined {
  const box = find(selector, undefined);
  return box && { ...box, height: 0 };
}
