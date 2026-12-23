import { useLayoutEffect, useRef, useSyncExternalStore, type SyntheticEvent } from "react";
import { useTranslation } from "react-i18next";
import { RULER_HEIGHT, type TimelineEditor } from "./editor.ts";
import { holds } from "../workbench/hands.ts";
import styles from "./TimelinePanel.module.css";

const WIDTH = 180;
const HEIGHT = 22;
const EDGE = 4;

/** What happens in the box is not about the timeline under it. */
const keep = (event: SyntheticEvent) => event.stopPropagation();

/** The name of a clip, open to change on the clip itself, see `TimelineEditor.renameClip`. */
export function ClipNameBox({ editor }: { editor: TimelineEditor }) {
  const { t } = useTranslation();
  const { renaming, model } = useSyncExternalStore(editor.subscribe, editor.getSnapshot);
  const input = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  /** What it said when it opened. The name of the clip can change under it, as AI does. */
  const opened = useRef("");
  // Text, so that it stays the same while nothing moves. In view also where the clip is not.
  const place = useSyncExternalStore(editor.subscribeView, () => {
    const id = editor.getSnapshot().renaming;
    const box = id === undefined ? undefined : editor.model?.boxes.get(id);
    const row = id === undefined ? undefined : editor.model?.rowOfClip.get(id);
    if (!box || !row) return "";
    const left = Math.max(Math.min(editor.xAt(box.start), editor.width - WIDTH - EDGE), 0);
    const top = Math.min(RULER_HEIGHT - editor.scrollY + row.top, editor.height - HEIGHT - EDGE);
    return `${left + 2} ${Math.max(top, RULER_HEIGHT) + 1}`;
  });

  useLayoutEffect(() => {
    done.current = false;
    if (renaming === undefined) return;
    input.current?.focus({ preventScroll: true });
    input.current?.select();
    opened.current = input.current?.value ?? "";
  }, [renaming]);

  const box = renaming === undefined ? undefined : model?.boxes.get(renaming);
  if (!box || place === "") return null;
  const [left = 0, top = 0] = place.split(" ").map(Number);

  const finish = (name: string | undefined, byKey: boolean) => {
    if (done.current) return;
    done.current = true;
    // The shortcuts of the timeline go on, as after a click on the clip.
    if (byKey)
      input.current?.closest<HTMLElement>('[role="group"]')?.focus({ preventScroll: true });
    editor.renameClip(undefined);
    if (name !== undefined && name !== opened.current) editor.nameClip(box.id, name);
  };

  return (
    <input
      key={box.id}
      ref={input}
      className={styles.clipName}
      style={{ left, top, width: WIDTH }}
      aria-label={t("timeline.clipName")}
      {...holds("clip", box.id)}
      defaultValue={box.clip.name ?? ""}
      spellCheck={false}
      autoComplete="off"
      onPointerDown={keep}
      onPointerMove={keep}
      onPointerUp={keep}
      onDoubleClick={keep}
      onContextMenu={keep}
      onBlur={(event) => finish(event.target.value, false)}
      onKeyDown={(event) => {
        // During composition Enter belongs to the input method.
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Enter") {
          event.preventDefault();
          finish(event.currentTarget.value, true);
        }
        if (event.key === "Escape") {
          event.stopPropagation();
          finish(undefined, true);
        }
      }}
    />
  );
}
