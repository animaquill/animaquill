import type { ReactNode } from "react";
import styles from "./AiMark.module.css";
import { Signal } from "./Signal.tsx";

interface AiMarkProps {
  /** What AI is at and to what, such as “散射强度 0.45 → 0.72”. */
  readonly children: ReactNode;
  /** How far it is, from 0 to 1, where that is known. */
  readonly at?: number | undefined;
  readonly state?: "working" | "waiting" | "failed";
  /** Only the plate, where the place is not exact or fills most of what is behind it. */
  readonly plateOnly?: boolean;
  /** Where the plate goes: over the place, or inside it where there is no room above. */
  readonly plate?: "above" | "inside";
}

/**
 * Where AI is at work: four corners around the place and a plate with what it is changing there. It
 * fills whatever holds it, which has to be positioned, and never takes the pointer.
 */
export function AiMark({
  children,
  at,
  state = "working",
  plateOnly,
  plate = "above",
}: AiMarkProps) {
  return (
    <span className={styles.mark} data-state={state}>
      {!plateOnly && (
        <span className={styles.corners} aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
        </span>
      )}
      <span className={styles.plate} data-at={plate}>
        <span className={styles.words}>{children}</span>
        {at !== undefined && <span className={styles.number}>{Math.round(at * 100)}%</span>}
        <Signal state={state} at={at} className={styles.signal} />
      </span>
    </span>
  );
}

/**
 * The small sign on what AI changed and nobody looked at yet, the same on a clip, a property, a card
 * of an asset and a card of a project. `label` says so to screen readers; without it, whatever holds
 * the sign has to.
 */
export function AiNew({ label }: { readonly label?: string }) {
  return (
    <span
      className={styles.new}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    />
  );
}
