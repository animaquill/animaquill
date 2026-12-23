import { useEffect, useRef, useSyncExternalStore, type CSSProperties } from "react";
import { onSignalFrame } from "./signal-clock.ts";
import { BURST_HEIGHT, BURST_WIDTH, burstPath, wandering } from "./signal-wave.ts";
import styles from "./Signal.module.css";

/** Flat, a wave that runs, a line that stops at a dot, a line that is broken. */
export type SignalState = "idle" | "working" | "waiting" | "failed";

interface SignalProps {
  readonly state: SignalState;
  /** How far it is, from 0 to 1. Unknown, the wave runs from end to end. */
  readonly at?: number | undefined;
  /** `ai` for what AI is at, and `plain` for what the editor does, such as an export. */
  readonly tone?: "ai" | "plain";
  readonly className?: string | undefined;
}

const less = () => matchMedia("(prefers-reduced-motion: reduce)");
const watchLess = (listener: () => void) => {
  const query = less();
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
};
/** Whether people asked for less motion: the shapes stay, and nothing runs. */
export const useLessMotion = () => useSyncExternalStore(watchLess, () => less().matches);

/** Where the head is when it is unknown and nothing may move. */
const RESTING = 0.62;

/**
 * One line that says how something is getting on. It only shows: whoever puts it somewhere says the
 * same to screen readers, as `Progress` does.
 */
export function Signal({ state, at, tone = "ai", className }: SignalProps) {
  const root = useRef<HTMLSpanElement>(null);
  const wave = useRef<SVGPathElement>(null);
  const still = useLessMotion();
  const runs = state === "working";
  const wanders = runs && at === undefined;

  useEffect(() => {
    if (!runs || still) return;
    return onSignalFrame((seconds) => {
      wave.current?.setAttribute("d", burstPath(seconds));
      if (wanders) root.current?.style.setProperty("--at", `${wandering(seconds) * 100}%`);
    });
  }, [runs, still, wanders]);

  const share = Math.min(Math.max(at ?? (runs ? RESTING : 1), 0), 1);
  return (
    <span
      ref={root}
      className={className ? `${styles.signal} ${className}` : styles.signal}
      data-state={state}
      data-tone={tone}
      data-wanders={wanders ? "" : undefined}
      aria-hidden="true"
      style={{ "--at": `${share * 100}%`, "--burst": `${BURST_WIDTH}px` } as CSSProperties}
    >
      <i className={styles.rest} />
      {state !== "idle" && <i className={styles.done} />}
      {runs && (
        <svg
          className={styles.burst}
          width={BURST_WIDTH}
          height={BURST_HEIGHT}
          viewBox={`0 0 ${BURST_WIDTH} ${BURST_HEIGHT}`}
        >
          <path ref={wave} d={burstPath(0)} />
        </svg>
      )}
      {state === "failed" && (
        <svg className={styles.break} width="24" height="16" viewBox="0 0 24 16">
          <path d="M0 8h2l5-5 5 11 5-9 4 5" />
        </svg>
      )}
      {(runs || state === "waiting") && <i className={styles.head} />}
    </span>
  );
}
