import { ChevronRight } from "lucide-react";
import { useId, type ReactNode } from "react";
import styles from "./Section.module.css";

interface SectionProps {
  readonly title: string;
  readonly open: boolean;
  /** `all` with Alt: the caller folds up or opens every group next to it, as in After Effects. */
  readonly onToggle: (open: boolean, all: boolean) => void;
  /** After the title, such as how many there are in it. */
  readonly note?: ReactNode;
  /** At the end of its line: a switch, buttons that are icons. They work folded up as well. */
  readonly actions?: ReactNode;
  readonly children: ReactNode;
}

/** A group of a panel with a title that folds it up. */
export function Section({ title, open, onToggle, note, actions, children }: SectionProps) {
  const body = useId();
  return (
    <section className={styles.section} aria-label={title}>
      <div className={styles.head}>
        <button
          type="button"
          className={styles.toggle}
          aria-expanded={open}
          {...(open && { "aria-controls": body })}
          onClick={(event) => onToggle(!open, event.altKey)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || !event.altKey) return;
            event.preventDefault();
            onToggle(!open, true);
          }}
        >
          <ChevronRight size={12} className={styles.chevron} aria-hidden />
          <span className={styles.title}>{title}</span>
          {note !== undefined && <span className={styles.note}>{note}</span>}
        </button>
        {actions}
      </div>
      {open && (
        <div id={body} className={styles.body}>
          {children}
        </div>
      )}
    </section>
  );
}
