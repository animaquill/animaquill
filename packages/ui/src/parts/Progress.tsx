import type { ReactNode } from "react";
import styles from "./Progress.module.css";
import { Signal } from "./Signal.tsx";

interface ProgressProps {
  /** What is on its way, for screen readers. */
  readonly label: string;
  /** From 0 to 1, or undefined while nobody knows. */
  readonly value: number | undefined;
  readonly state?: "working" | "waiting" | "failed";
  /** `ai` only where it is AI that works. */
  readonly tone?: "ai" | "plain";
  /** After the line, such as `62%` or how long it still takes. */
  readonly amount?: ReactNode;
  readonly className?: string | undefined;
}

/** How far something is that takes a while: the same line as the signal of AI, in white. */
export function Progress(props: ProgressProps) {
  const { label, value, state = "working", tone = "plain", amount, className } = props;
  return (
    <span className={className ? `${styles.root} ${className}` : styles.root}>
      <span
        className={styles.line}
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        {...(value !== undefined && { "aria-valuenow": Math.round(value * 100) })}
      >
        <Signal state={state} at={value} tone={tone} />
      </span>
      {amount !== undefined && <span className={styles.amount}>{amount}</span>}
    </span>
  );
}
