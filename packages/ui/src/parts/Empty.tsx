import type { ReactNode } from "react";
import styles from "./Empty.module.css";

interface EmptyProps {
  /** A frame of film with this in it, as a panel for clips and assets has. */
  readonly icon?: ReactNode;
  /** What to do here, in one line. */
  readonly children: ReactNode;
  /** One or two buttons that do it. */
  readonly actions?: ReactNode;
}

/** A place with nothing in it yet: what goes there and the button for it, and no more words. */
export function Empty({ icon, children, actions }: EmptyProps) {
  return (
    <div className={styles.empty}>
      {icon && (
        <span className={styles.frames} aria-hidden="true">
          <i />
          <i>{icon}</i>
          <i />
        </span>
      )}
      <p>{children}</p>
      {actions && <div className={styles.actions}>{actions}</div>}
    </div>
  );
}
