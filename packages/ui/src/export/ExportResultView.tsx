import { Check, Copy, Play } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { copyText } from "../app/copy-text.ts";
import { Button } from "../parts/Button.tsx";
import { lengthText, sizeText } from "./choice.ts";
import { IssueList } from "./IssueList.tsx";
import type { ExportResult } from "./request.ts";
import styles from "./ExportResultView.module.css";

/** Plays the finished file right here: a page cannot open the folder it is in. */
function Player({ read }: { readonly read: () => Promise<Blob> }) {
  const [url, setUrl] = useState<string>();
  const { t } = useTranslation();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let made: string | undefined;
    let isOver = false;
    read().then(
      (file) => {
        if (isOver) return;
        made = URL.createObjectURL(file);
        setUrl(made);
      },
      () => setFailed(true),
    );
    return () => {
      isOver = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [read]);
  if (failed) return <p className={styles.gone}>{t("export.done.gone")}</p>;
  // oxlint-disable-next-line jsx-a11y/media-has-caption -- people's own video, as it is
  return url ? <video className={styles.player} src={url} controls autoPlay /> : null;
}

/** What came of an export: the file, what is in it, and what to look at, each a press away. */
export function ExportResultView({ result }: { readonly result: ExportResult }) {
  const { t } = useTranslation();
  const [playing, setPlaying] = useState(false);
  const [copied, setCopied] = useState(false);
  const { path, kind, bytes, seconds, width, height, loudness, issues, read } = result;
  // Where people pick the place themselves the page learns only the name, which is above already.
  const hasPlace = kind === "file" && path !== result.file;
  const canPlay = read !== undefined && !playing;
  const facts = [
    `${width}×${height}`,
    lengthText(seconds),
    sizeText(bytes),
    ...(loudness === undefined ? [] : [t("export.done.loudness", { lufs: loudness.toFixed(1) })]),
  ];
  return (
    <div className={styles.result}>
      <p className={styles.facts}>{facts.join(" · ")}</p>
      {kind === "download" && <p className={styles.path}>{t("export.done.inDownloads")}</p>}
      {hasPlace && <p className={styles.path}>{path}</p>}
      {issues.length > 0 && <IssueList issues={issues} timeline={result.timeline} />}
      {issues.length === 0 && (
        <p className={styles.fine}>
          <Check size={12} />
          {t("export.done.fine")}
        </p>
      )}
      {playing && read && <Player read={read} />}
      {(canPlay || hasPlace) && (
        <div className={styles.actions}>
          {canPlay && (
            <Button
              size="small"
              icon={<Play size={12} aria-hidden />}
              onClick={() => setPlaying(true)}
            >
              {t("export.done.play")}
            </Button>
          )}
          {hasPlace && (
            <Button
              size="small"
              icon={copied ? <Check size={12} aria-hidden /> : <Copy size={12} aria-hidden />}
              onClick={() => void copyText(path).then((went) => setCopied(went))}
            >
              {t(copied ? "export.done.copied" : "export.done.copy")}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
