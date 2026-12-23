import { useSyncExternalStore } from "react";
import { ClipNameField } from "./ClipNameField.tsx";
import { RULER_HEIGHT, type TimelineEditor } from "./editor.ts";
import styles from "./TimelinePanel.module.css";

const WIDTH = 180;
const HEIGHT = 22;
const EDGE = 4;

/** The name of a clip, open to change on the clip itself, see `TimelineEditor.renameClip`. */
export function ClipNameBox({ editor }: { editor: TimelineEditor }) {
  const { renaming, model } = useSyncExternalStore(editor.subscribe, editor.getSnapshot);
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

  const box = renaming === undefined ? undefined : model?.boxes.get(renaming);
  if (!box || place === "") return null;
  const [left = 0, top = 0] = place.split(" ").map(Number);

  return (
    <ClipNameField
      key={box.id}
      clip={box.clip}
      className={styles.clipName}
      style={{ left, top, width: WIDTH }}
      onDone={(field, byKey) => {
        // The shortcuts of the timeline go on, as after a click on the clip.
        if (byKey) field.closest<HTMLElement>('[role="group"]')?.focus({ preventScroll: true });
        editor.renameClip(undefined);
      }}
    />
  );
}
