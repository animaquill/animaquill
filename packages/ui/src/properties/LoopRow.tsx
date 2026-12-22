import { useTranslation } from "react-i18next";
import { useProject, useSession, useWorkbench } from "../app/context.ts";
import { commandFailedText } from "../i18n/failures.ts";
import type { ClipBox } from "../timeline/model.ts";
import styles from "./PropertiesPanel.module.css";

/**
 * Whether what a clip shows starts over when it ends. It is no property: it has no keys, and the
 * playhead may be anywhere.
 */
export function LoopRow({ clip, readOnly }: { clip: ClipBox["clip"]; readOnly: boolean }) {
  const { timeline, notifications } = useWorkbench();
  const { t } = useTranslation();
  const { store } = useSession();
  useProject(store);
  const id = timeline.getSnapshot().model?.id;
  const on = clip.loop === true;
  const label = t("property.loop");
  const turn = () => {
    const change = on ? { changes: {}, clear: ["loop" as const] } : { changes: { loop: true } };
    const result =
      id &&
      store?.execute({ type: "clip.update", params: { timeline: id, clip: clip.id, ...change } });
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
