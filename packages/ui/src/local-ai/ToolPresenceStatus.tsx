import { useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { useWorkbench } from "../app/context.ts";
import { Signal } from "../parts/Signal.tsx";
import { Tip } from "../parts/Tip.tsx";
import { toolName } from "../workbench/tool-activity.ts";
import styles from "./LocalAi.module.css";

/**
 * The AI tools on this computer in the status bar, once one is there: who is connected, what it is
 * at, that it waits for people, or that it went away. A press opens the guide, which has the rest.
 */
export function ToolPresenceStatus() {
  const workbench = useWorkbench();
  const { toolPresence } = workbench;
  const { t } = useTranslation();
  const now = useSyncExternalStore(toolPresence.subscribe, toolPresence.getSnapshot);
  if (now.state === "none") return null;
  const named = (tool: string) => ({ tool, interpolation: { escapeValue: false } });
  const words = (() => {
    switch (now.state) {
      case "here":
        return (
          [...new Set(now.clients.map((client) => toolName(t, client)))].join("、") ||
          t("localAi.tools.unknown")
        );
      case "working":
        return t(`localAi.presence.${now.doing}`, named(toolName(t, now.client)));
      case "waiting":
        return t(`localAi.presence.${now.for}`, named(toolName(t, now.client)));
      case "gone":
        return t("localAi.presence.gone", named(toolName(t, now.client)));
      case "outdated":
        return t("localAi.presence.outdated");
    }
  })();
  const name = now.state === "here" ? t("localAi.presence.here", named(words)) : words;
  return (
    <Tip name={name} usage={t("localAi.presence.usage")}>
      <button
        type="button"
        className={styles.presence}
        data-state={now.state}
        data-testid="status-local-ai"
        aria-haspopup="dialog"
        aria-label={name}
        onClick={() => workbench.openLocalAiGuide()}
      >
        {now.state === "working" ? (
          <Signal state="working" className={styles.signal} />
        ) : (
          <span className={styles.dot} aria-hidden />
        )}
        <span className={styles.presenceWords}>{words}</span>
      </button>
    </Tip>
  );
}
