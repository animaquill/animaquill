import { canLoop, isTimeless, type ProjectState } from "@animaquill/core";
import { useTranslation } from "react-i18next";
import { useProject, useSession, useWorkbench } from "../app/context.ts";
import { commandFailedText } from "../i18n/failures.ts";
import type { ClipBox } from "../timeline/model.ts";
import styles from "./PropertiesPanel.module.css";

/** One that loops already can be switched off, also while nobody knows how long it is. */
const loops = (state: ProjectState, clip: ClipBox["clip"]) =>
  canLoop(state, clip) || (clip.loop === true && !isTimeless(state, clip));

/**
 * Whether what a clip shows starts over when it ends, along with the sound linked to it, which would
 * end while the picture goes on otherwise. It is no property: it has no keys, and the playhead may
 * be anywhere. Not there for what has no end to start over at.
 */
export function LoopRow({
  clip,
  sound,
  readOnly,
}: {
  clip: ClipBox["clip"];
  sound: ClipBox["clip"] | undefined;
  readOnly: boolean;
}) {
  const { timeline, notifications } = useWorkbench();
  const { t } = useTranslation();
  const { store } = useSession();
  const state = useProject(store);
  const id = timeline.getSnapshot().model?.id;
  if (!state || !loops(state, clip)) return null;
  const on = clip.loop === true;
  const label = t("property.loop");
  const turn = () => {
    const change = on ? { changes: {}, clear: ["loop" as const] } : { changes: { loop: true } };
    const clips = sound && loops(state, sound) ? [clip, sound] : [clip];
    const result =
      id &&
      store?.executeBatch(
        clips.map((each) => ({
          type: "clip.update",
          params: { timeline: id, clip: each.id, ...change },
        })),
      );
    if (result && !result.ok) notifications.push(commandFailedText(t, result.error));
  };
  return (
    <div className={styles.row} role="group" aria-label={label}>
      <span className={styles.name}>{label}</span>
      <button
        type="button"
        role="switch"
        className={styles.switch}
        aria-label={label}
        aria-checked={on}
        disabled={readOnly}
        title={t("property.help.loop")}
        onClick={turn}
      >
        {t(on ? "property.on" : "property.off")}
      </button>
    </div>
  );
}
