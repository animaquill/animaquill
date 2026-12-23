import { Check, X } from "lucide-react";
import { useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { useSession, useWorkbench } from "../app/context.ts";
import { IconButton } from "../parts/Button.tsx";
import { Progress } from "../parts/Progress.tsx";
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
          <Progress
            className={styles.bar}
            label={t("export.checkup.title")}
            value={running.done}
            amount={
              <span role="status">
                {t("export.checkup.running", { percent: Math.floor(running.done * 100) })}
              </span>
            }
          />
          <IconButton size="small" label={t("dialog.cancel")} onClick={() => checkup.stop()}>
            <X size={13} aria-hidden />
          </IconButton>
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
  const { range, loudness, exported, issues } = result;
  const at = (seconds: number) => formatTimecode(frameAt(seconds, model.rate), model.rate);
  const isOld = store?.getState() !== result.state;
  return (
    <section className={styles.checkup} aria-label={t("export.checkup.title")}>
      <p className={styles.facts}>
        {`${at(range.from)} – ${at(range.to)}`}
        {loudness !== undefined && " · "}
        {loudness !== undefined &&
          (exported === undefined ? (
            t("export.done.loudness", { lufs: loudness.toFixed(1) })
          ) : (
            <span className={styles.loudness} title={t("export.checkup.loudnessTitle")}>
              {t("export.checkup.loudness", {
                from: loudness.toFixed(1),
                to: exported.toFixed(1),
              })}
            </span>
          ))}
        {isOld && ` · ${t("export.checkup.old")}`}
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
