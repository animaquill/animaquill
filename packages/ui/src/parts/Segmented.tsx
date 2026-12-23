import type { ReactNode } from "react";
import { moveInRow } from "./roving.ts";
import styles from "./Segmented.module.css";
import { Tip } from "./Tip.tsx";

export interface Segment<T extends string> {
  readonly id: T;
  readonly label: string;
  /** Instead of the words, which then name it in a bubble. */
  readonly icon?: ReactNode;
  readonly disabled?: boolean;
}

interface SegmentedProps<T extends string> {
  readonly label: string;
  /** Undefined when what it is about has none of them, or several. */
  readonly value: T | undefined;
  readonly options: readonly Segment<T>[];
  readonly onChange: (id: T) => void;
  readonly disabled?: boolean;
  /** Without the sunk ground, where the row is a bar of its own, as the layouts in the title bar. */
  readonly bare?: boolean;
  /**
   * A click leaves no focus here, so that the arrows go on meaning the editor, as over the timeline.
   * For rows in a bar of the editor; in a form people go on from where they clicked.
   */
  readonly passing?: boolean;
  readonly className?: string | undefined;
}

/**
 * One of a few, side by side: two to five short words or icons. More, or longer, are a `Select`.
 * Arrows move and choose, as in every radio group; Tab goes past it as one.
 */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled = false,
  bare,
  passing = false,
  className,
}: SegmentedProps<T>) {
  const off = options.map((option) => disabled || option.disabled === true);
  const chosen = options.findIndex(({ id }) => id === value);
  const reachable = chosen >= 0 && !off[chosen] ? chosen : off.indexOf(false);
  return (
    <div
      className={className ? `${styles.row} ${className}` : styles.row}
      role="radiogroup"
      aria-label={label}
      data-bare={bare ? "" : undefined}
      onKeyDown={(event) =>
        moveInRow(event, off, (index) => {
          const next = options[index];
          if (next) onChange(next.id);
        })
      }
    >
      {options.map((option, index) => {
        const button = (
          <button
            key={option.id}
            type="button"
            role="radio"
            className={styles.option}
            aria-checked={index === chosen}
            disabled={off[index]}
            tabIndex={index === reachable ? 0 : -1}
            data-roving=""
            {...(option.icon !== undefined && { "aria-label": option.label })}
            onClick={(event) => {
              // Enter and Space click too, with no clicks counted: then the focus stays.
              if (passing && event.detail > 0) event.currentTarget.blur();
              onChange(option.id);
            }}
          >
            {option.icon ?? option.label}
          </button>
        );
        return option.icon === undefined ? (
          button
        ) : (
          <Tip key={option.id} name={option.label} usage="">
            {button}
          </Tip>
        );
      })}
    </div>
  );
}
