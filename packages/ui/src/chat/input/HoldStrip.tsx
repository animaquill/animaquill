import { TriangleAlert } from "lucide-react";
import { useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { useWorkbench } from "../../app/context.ts";
import type { ChatHold } from "../session.ts";
import { useChatUi } from "../ui.ts";
import styles from "./input.module.css";
import { useNudged } from "./nudge.ts";

/** What each hold offers to do about it: where to go, or nothing. */
const ACTION: Readonly<
  Record<Exclude<ChatHold, "noPictures">, "setup" | "settings" | "model" | undefined>
> = {
  noProject: undefined,
  noService: "setup",
  noModel: "settings",
  badUrl: "settings",
  modelGone: "model",
  modelOff: "model",
};

/**
 * Why a message cannot go now, in one thin line over the box: a few words and the one thing to do
 * about it. The line shakes when people press send meanwhile.
 */
export function HoldStrip(props: {
  readonly hold: ChatHold | undefined;
  readonly onModel: () => void;
  /** Changes each time people try to send while held. */
  readonly nudge: number;
}) {
  const workbench = useWorkbench();
  const ui = useChatUi();
  const { t } = useTranslation();
  const { services } = useSyncExternalStore(workbench.ai.subscribe, workbench.ai.getSnapshot);
  const shaking = useNudged(props.nudge);
  const { hold } = props;
  // The pictures say so themselves, over the box; and what was put right meanwhile holds no more.
  if (!hold || hold === "noPictures") return null;
  if (hold === "noService" && services.length > 0) return null;
  if (hold === "noModel" && workbench.chat.modelNow()) return null;
  const action = ACTION[hold];
  return (
    <div className={styles.strips}>
      <p
        className={styles.strip}
        role="alert"
        data-testid="chat-hold"
        data-why={hold}
        data-shake={shaking ? "" : undefined}
      >
        <TriangleAlert size={12} aria-hidden className={styles.stripIcon} />
        <span className={styles.stripText}>{t(`chat.hold.${hold}`)}</span>
        {action === "setup" && (
          <button type="button" className={styles.textButton} onClick={ui.openSetup}>
            {t("chat.hold.toSetup")}
          </button>
        )}
        {action === "settings" && (
          <button
            type="button"
            className={styles.textButton}
            onClick={() => workbench.openSettings({ group: "models", depth: 1 })}
          >
            {t("chat.hold.toSettings")}
          </button>
        )}
        {action === "model" && (
          <button type="button" className={styles.textButton} onClick={props.onModel}>
            {t("chat.hold.otherModel")}
          </button>
        )}
      </p>
    </div>
  );
}
