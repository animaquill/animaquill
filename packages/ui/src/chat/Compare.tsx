import type { ProjectState } from "@animaquill/core";
import { TriangleAlert } from "lucide-react";
import { useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { Progress } from "../parts/Progress.tsx";
import type { ShownPictures } from "./change-pictures.ts";
import styles from "./Compare.module.css";

/**
 * The picture before and after in one frame, with a line between them that people drag, or move with
 * the arrow keys. The frame has its size from the start, so that nothing moves once the pictures
 * are there.
 */
export function Compare({
  pictures,
  format,
  why,
}: {
  /** Undefined while they are being made. */
  readonly pictures: ShownPictures | undefined;
  readonly format: ProjectState["manifest"]["formats"][number] | undefined;
  /** What to say of a picture that could not be made. */
  readonly why: (side: "before" | "after") => string | undefined;
}) {
  const { t } = useTranslation();
  const [at, setAt] = useState(50);
  const isReady = pictures?.before.ok === true && pictures.after.ok;
  const share = pictures && !isReady ? 50 : at;
  const state = !pictures ? "rendering" : isReady ? "ready" : "failed";
  return (
    <div
      className={styles.frame}
      data-testid="chat-change-pictures"
      data-state={state}
      aria-busy={!pictures}
      style={
        {
          aspectRatio: format ? `${format.width} / ${format.height}` : "16 / 9",
          "--at": `${share}%`,
        } as CSSProperties
      }
    >
      {!pictures && (
        <span className={styles.loading}>
          <Progress label={t("chat.beforeAfter.loading")} value={undefined} />
        </span>
      )}
      {pictures &&
        (["after", "before"] as const).map((side) => {
          const picture = pictures[side];
          return (
            <span key={side} className={styles.side} data-side={side}>
              {picture.ok ? (
                <img src={picture.url} alt="" draggable={false} />
              ) : (
                <span className={styles.failed}>
                  <TriangleAlert size={14} aria-hidden="true" />
                  <span>{why(side)}</span>
                </span>
              )}
            </span>
          );
        })}
      {pictures && (
        <>
          <span className={styles.tag} data-side="before">
            {t("chat.beforeAfter.before")}
          </span>
          <span className={styles.tag} data-side="after">
            {t("chat.beforeAfter.after")}
          </span>
          <span className={styles.edge} aria-hidden="true" />
        </>
      )}
      {isReady && (
        <input
          type="range"
          className={styles.range}
          min={0}
          max={100}
          value={at}
          aria-label={t("chat.beforeAfter.drag")}
          aria-valuetext={t("chat.beforeAfter.share", { share: at })}
          onChange={(event) => setAt(Number(event.currentTarget.value))}
        />
      )}
    </div>
  );
}
