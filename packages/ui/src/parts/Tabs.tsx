import type { ReactNode } from "react";
import { moveInRow } from "./roving.ts";
import styles from "./Tabs.module.css";

export interface Tab<T extends string> {
  readonly id: T;
  readonly label: string;
  readonly icon?: ReactNode;
  /** After the words, such as how many there are. */
  readonly note?: ReactNode;
}

interface TabsProps<T extends string> {
  readonly label: string;
  readonly value: T;
  readonly tabs: readonly Tab<T>[];
  readonly onChange: (id: T) => void;
  /** The id of what a tab shows, whose element has `role="tabpanel"`. */
  readonly panelOf?: (id: T) => string;
}

/** What one place shows, one page at a time. A setting of one thing is a `Segmented`. */
export function Tabs<T extends string>({ label, value, tabs, onChange, panelOf }: TabsProps<T>) {
  return (
    <div
      className={styles.tabs}
      role="tablist"
      aria-label={label}
      onKeyDown={(event) =>
        moveInRow(
          event,
          tabs.map(() => false),
          (index) => {
            const next = tabs[index];
            if (next) onChange(next.id);
          },
        )
      }
    >
      {tabs.map(({ id, label: name, icon, note }) => (
        <button
          key={id}
          type="button"
          role="tab"
          className={styles.tab}
          aria-selected={id === value}
          {...(panelOf && id === value && { "aria-controls": panelOf(id) })}
          tabIndex={id === value ? 0 : -1}
          data-roving=""
          onClick={() => onChange(id)}
        >
          {icon}
          {name}
          {note !== undefined && <span className={styles.note}>{note}</span>}
        </button>
      ))}
    </div>
  );
}
