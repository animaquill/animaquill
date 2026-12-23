import { Check, TriangleAlert, Upload } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { useWorkbench } from "../app/context.ts";
import { Bubble } from "../parts/Bubble.tsx";
import { Button } from "../parts/Button.tsx";
import { Progress } from "../parts/Progress.tsx";
import { ExportResultView } from "./ExportResultView.tsx";
import { percentOf, waitText } from "./job-text.ts";
import type { QueueEntry } from "./queue.ts";
import { duration } from "./window.ts";
import styles from "./ExportButton.module.css";

const RADIUS = 6.5;
const AROUND = 2 * Math.PI * RADIUS;

/** How far an export is, as a ring that fills. */
function Ring({ share }: { readonly share: number }) {
  return (
    <svg className={styles.ring} width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r={RADIUS} />
      <circle
        cx="8"
        cy="8"
        r={RADIUS}
        strokeDasharray={`${AROUND * Math.min(Math.max(share, 0), 1)} ${AROUND}`}
        transform="rotate(-90 8 8)"
      />
    </svg>
  );
}

/** The export that goes now: how far it is, what it waits for, and what to do with it. */
function Running({ onList }: { readonly onList: () => void }) {
  const { videos } = useWorkbench();
  const { t } = useTranslation();
  const job = useSyncExternalStore(videos.subscribe, videos.getSnapshot);
  if (!job) return null;
  const { name, done, total, remainingMs, stopping, writing, paused, pausing } = job;
  const more = videos.queue.waiting();
  return (
    <div className={styles.running}>
      <p className={styles.file}>{name}</p>
      <Progress label={name} value={total > 0 ? done / total : 0} />
      <p className={styles.status} role="status">
        {waitText(t, job) ??
          [
            t("export.queue.frames", { done, total }),
            ...(remainingMs === undefined
              ? []
              : [t("export.video.remaining", { time: duration(remainingMs) })]),
          ].join(" · ")}
      </p>
      <div className={styles.buttons}>
        {paused && !stopping && (
          <Button kind="primary" onClick={() => videos.resume()}>
            {t("export.window.resume")}
          </Button>
        )}
        {!stopping && !writing && !pausing && !paused && (
          <Button onClick={() => videos.pause()}>{t("export.queue.pause")}</Button>
        )}
        {!stopping && <Button onClick={() => videos.cancel()}>{t("export.video.cancel")}</Button>}
        {more > 0 && (
          <Button kind="bare" className={styles.link} onClick={onList}>
            {t("export.queue.more", { count: more })}
          </Button>
        )}
      </div>
    </div>
  );
}

/** What came of the last export: the file, or why there is none. */
function Over({ entry, onDone }: { readonly entry: QueueEntry; readonly onDone: () => void }) {
  const workbench = useWorkbench();
  const { videos } = workbench;
  const { t } = useTranslation();
  return (
    <div className={styles.running}>
      <p className={styles.file}>{entry.name}</p>
      {entry.result && <ExportResultView result={entry.result} />}
      {entry.status === "failed" && <p className={styles.status}>{entry.failure}</p>}
      <div className={styles.buttons}>
        {entry.status === "failed" && (
          <Button
            kind="primary"
            onClick={() => {
              onDone();
              videos.retry(entry.id);
            }}
          >
            {t("export.queue.retry")}
          </Button>
        )}
        <Button
          onClick={() => {
            onDone();
            void workbench.exportVideo();
          }}
        >
          {t("export.done.another")}
        </Button>
      </div>
    </div>
  );
}

/**
 * Exporting, where people look for it: a button that opens the dialog, and while an export goes, how
 * far it is. Once it is over it says so until people looked.
 */
export function ExportButton({ shortcut }: { readonly shortcut: string | undefined }) {
  const workbench = useWorkbench();
  const { videos, layout } = workbench;
  const { t } = useTranslation();
  const job = useSyncExternalStore(videos.subscribe, videos.getSnapshot);
  const entries = useSyncExternalStore(videos.queue.subscribe, videos.queue.getSnapshot);
  const [anchor, setAnchor] = useState<DOMRect>();
  /** The export of this page that went last, and whether people saw what came of it. */
  const [last, setLast] = useState<{ readonly id: string; readonly seen: boolean }>();
  const running = job?.id;
  // The same one again when it is retried.
  if (running !== undefined && (last?.id !== running || last.seen)) {
    setLast({ id: running, seen: false });
  }
  const entry = entries.find(({ id }) => id === last?.id);
  const isOver = !job && last?.seen === false;
  const over =
    isOver && (entry?.status === "done" || entry?.status === "failed") ? entry : undefined;
  const close = () => {
    setAnchor(undefined);
    if (over && last) setLast({ ...last, seen: true });
  };
  const percent = job ? percentOf(job) : 0;
  const label = job
    ? t("export.button.running", { percent })
    : over
      ? t(over.status === "done" ? "export.button.done" : "export.button.failed")
      : t("export.button.idle");
  const isIdle = !job && !over;
  return (
    <>
      <Button
        kind={isIdle ? "primary" : "secondary"}
        className={styles.button}
        data-state={job ? "running" : (over?.status ?? "idle")}
        aria-label={label}
        title={isIdle && shortcut ? `${label} (${shortcut})` : label}
        {...(isIdle
          ? shortcut && { "aria-keyshortcuts": shortcut }
          : { "aria-haspopup": "dialog", "aria-expanded": anchor !== undefined })}
        data-testid="title-export"
        onClick={(event) => {
          if (isIdle) void workbench.exportVideo();
          else setAnchor(event.currentTarget.getBoundingClientRect());
        }}
      >
        {job ? (
          <Ring share={job.total > 0 ? job.done / job.total : 0} />
        ) : over?.status === "done" ? (
          <Check size={14} />
        ) : over ? (
          <TriangleAlert size={14} />
        ) : (
          <Upload size={14} />
        )}
        <span className={styles.word}>{job ? `${percent}%` : label}</span>
      </Button>
      {anchor && (job || over) && (
        <Bubble anchor={anchor} title={label} onClose={close} className={styles.bubble}>
          {job ? (
            <Running
              onList={() => {
                close();
                layout.openPanel("exports");
              }}
            />
          ) : (
            over && <Over entry={over} onDone={close} />
          )}
        </Bubble>
      )}
    </>
  );
}
