import { TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import styles from "./PreviewNotices.module.css";

/** One thing to know about the picture, on top of it, with what people can do about it. */
export function Notice({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <div className={styles.notice} role="status">
      <TriangleAlert size={14} className={styles.icon} />
      <span className={styles.text}>{children}</span>
      {actions}
    </div>
  );
}
