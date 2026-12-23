import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp } from "lucide-react";
import { useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { whoOf } from "../workbench/ai-words.ts";
import type { AiAway, TimelineEditor } from "./editor.ts";
import styles from "./AiAwaySigns.module.css";

const ARROWS = { left: ArrowLeft, right: ArrowRight, up: ArrowUp, down: ArrowDown } as const;
/** How much room one takes, so that those at the same edge do not cover each other. */
const STEP = 26;

/** Minutes and seconds, as people say where something is: "1:20". */
function moment(seconds: number): string {
  const whole = Math.floor(seconds + 1e-6);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/** Where they go from the top, each as near to its own row as those before it let it. */
function placed(away: readonly AiAway[], height: number) {
  const next = new Map<string, number>();
  return away
    .toSorted((a, b) => a.y - b.y)
    .map((each) => {
      const lane = each.side === "left" || each.side === "right" ? each.side : "middle";
      const wanted = each.side === "up" ? 0 : each.y;
      const y = Math.min(Math.max(wanted, next.get(lane) ?? STEP * 1.75), height - STEP);
      next.set(lane, y + STEP);
      return { ...each, y };
    });
}

/**
 * Signs at the edges of the timeline that say where AI changes something out of sight. The view
 * never goes there by itself: people work somewhere else on it.
 */
export function AiAwaySigns({ editor }: { readonly editor: TimelineEditor }) {
  const { t } = useTranslation();
  // As text, which is the same for as long as it says the same.
  const said = useSyncExternalStore(editor.subscribeView, () => JSON.stringify(editor.aiAway));
  const away = JSON.parse(said) as readonly AiAway[];
  if (away.length === 0) return null;
  return placed(away, editor.height).map((each) => {
    const { worker, side, seconds, clip, y } = each;
    const Arrow = ARROWS[side];
    const words = { who: whoOf(t, each), time: moment(seconds) };
    const options = { ...words, interpolation: { escapeValue: false } };
    return (
      <button
        key={worker}
        type="button"
        className={styles.sign}
        data-side={side}
        data-testid="timeline-ai-away"
        aria-label={t("ai.presence.awayName", options)}
        style={{ top: y }}
        // The stage under it would take a press for one on the timeline.
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation();
          editor.goToAi(clip);
        }}
      >
        {side !== "right" && <Arrow size={12} aria-hidden="true" />}
        <span className={styles.words}>{t("ai.presence.away", options)}</span>
        {side === "right" && <Arrow size={12} aria-hidden="true" />}
      </button>
    );
  });
}
