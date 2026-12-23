import { Check, X } from "lucide-react";
import { useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { useSession, useWorkbench } from "../app/context.ts";
import { formatTimecode, frameAt } from "../timeline/frames.ts";
import styles from "./CheckupView.module.css";
import { IssueList } from "./IssueList.tsx";

/** What came of looking the video over before it is exported, or how far that is. */
export function CheckupView() {
  const { checkup, timeline } = useWorkbench();
  const { t } = useTranslation();
  const { store } = useSession();
  const { running, result, failed } = useSyncExternalStore(checkup.subscribe, checkup.getSnapshot);
  const { model } = useSyncExternalStore(timeline.subscribe, timeline.getSnapshot);
  if (running && running.only === undefined) {
    return (
      <section className={styles.checkup} aria-label={t("export.checkup.title")}>
        <div className={styles.running}>
          <progress className={styles.bar} max={1} value={running.done} />
          <span role="status">
            {t("export.checkup.running", { percent: Math.floor(running.done * 100) })}
          </span>
          <button type="button" aria-label={t("dialog.cancel")} onClick={() => checkup.stop()}>
            <X size={13} />
          </button>
        </div>
      </section>
    );
  }
  if (failed !== undefined) {
    return (
      <section className={styles.checkup} aria-label={t("export.checkup.title")}>
        <p role="status">
          {t("export.checkup.failed", {
            reason: failed,
            interpolation: { escapeValue: false },
          })}
        </p>
      </section>
    );
  }
  if (!result?.issues || !model) return null;
  const { range, loudness, issues } = result;
  const at = (seconds: number) => formatTimecode(frameAt(seconds, model.rate), model.rate);
  const isOld = store?.getState() !== result.state;
  return (
    <section className={styles.checkup} aria-label={t("export.checkup.title")}>
      <p className={styles.facts}>
        {[
          `${at(range.from)} – ${at(range.to)}`,
          ...(loudness === undefined
            ? []
            : [t("export.done.loudness", { lufs: loudness.toFixed(1) })]),
          ...(isOld ? [t("export.checkup.old")] : []),
        ].join(" · ")}
      </p>
      {issues.length > 0 ? (
        <IssueList issues={issues} timeline={result.timeline} />
      ) : (
        <p className={styles.fine}>
          <Check size={12} />
          {t("export.checkup.fine")}
        </p>
      )}
    </section>
  );
}
