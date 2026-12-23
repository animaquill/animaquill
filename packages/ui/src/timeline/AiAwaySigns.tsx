import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp } from "lucide-react";
import { useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { whoOf } from "../workbench/ai-words.ts";
import { RULER_HEIGHT, type AiAway, type TimelineEditor } from "./editor.ts";
import styles from "./AiAwaySigns.module.css";

const ARROWS = { left: ArrowLeft, right: ArrowRight, up: ArrowUp, down: ArrowDown } as const;
/** How much room one takes, so that those at the same edge do not cover each other. */
const STEP = 26;
const MARGIN = 6;

/** Minutes and seconds, as people say where something is: "1:20". */
function moment(seconds: number): string {
  const whole = Math.floor(seconds + 1e-6);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/**
 * Where they go: in the corners at the bottom, on top of each other, and in the middle above those.
 * That is where there is mostly nothing, and where the names of clips never are; next to its own row
 * one would cover what people look at there. They stay put while the view moves. What is further up
 * is said at the top.
 */
function placed(away: readonly AiAway[]) {
  const levels = { left: 0, right: 0, up: 0, down: 0 };
  const beside = away.filter(({ side }) => side === "left" || side === "right");
  const others = away.filter((each) => !beside.includes(each));
  const sides = beside.map((each) => ({ ...each, level: levels[each.side]++ }));
  // The panel can be too narrow for three next to each other.
  levels.down = Math.max(levels.left, levels.right);
  return [...sides, ...others.map((each) => ({ ...each, level: levels[each.side]++ }))];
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
  return placed(away).map((each) => {
    const { worker, side, seconds, clip, level } = each;
    const Arrow = ARROWS[side];
    const from = MARGIN + level * STEP;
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
        style={side === "up" ? { top: RULER_HEIGHT + from } : { bottom: from }}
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
