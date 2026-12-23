import { X } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import styles from "./Chip.module.css";

/** The seven kinds of clips, which each have a colour. */
export type ClipKind = "video" | "scene" | "image" | "text" | "voice" | "music" | "sfx";

interface ChipProps {
  /** A clip: the bar of its kind in front of the name. */
  readonly clip?: ClipKind;
  /** Or an icon or a small picture in front of it. */
  readonly icon?: ReactNode;
  /** A moment or another number: in the digits of timecodes. */
  readonly numeric?: boolean;
  /** What it stands for is not there any more: crossed out, and still there to read. */
  readonly gone?: boolean;
  /** The whole name, where the chip cuts it off. */
  readonly title?: string;
  readonly onClick?: () => void;
  /** With a button at its end that takes it away. */
  readonly onRemove?: () => void;
  readonly children: string;
}

/**
 * Something of the project, small and among words: a clip, a moment, a place in the picture, a file.
 * A click goes there.
 */
export function Chip(props: ChipProps) {
  const { clip, icon, numeric, gone, title, onClick, onRemove, children } = props;
  const { t } = useTranslation();
  const inside = (
    <>
      {clip && <i className={styles.bar} data-clip={clip} aria-hidden="true" />}
      {icon}
      <span className={numeric ? styles.number : styles.name}>{children}</span>
    </>
  );
  return (
    <span className={styles.chip} data-gone={gone ? "" : undefined} title={title}>
      {onClick ? (
        <button type="button" className={styles.body} onClick={onClick}>
          {inside}
        </button>
      ) : (
        <span className={styles.body}>{inside}</span>
      )}
      {onRemove && (
        <button
          type="button"
          className={styles.remove}
          aria-label={t("parts.remove", { name: children })}
          onClick={onRemove}
        >
          <X size={12} aria-hidden />
        </button>
      )}
    </span>
  );
}
