import { Mic, Square } from "lucide-react";
import { useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { useWorkbench } from "../app/context.ts";
import { ToolButton } from "../timeline/ToolButton.tsx";
import styles from "./VoiceButton.module.css";

/** On the buttons for playing: opens the bar for recording, and stops what is being recorded. */
export function VoiceButton() {
  const { voice } = useWorkbench();
  const { t } = useTranslation();
  const { open, phase } = useSyncExternalStore(voice.subscribe, voice.getSnapshot);
  if (!voice.isAvailable) return null;
  const recording = phase === "recording";
  return (
    <span className={styles.button} data-recording={recording || undefined}>
      <ToolButton
        name={recording ? t("voice.stop") : t("timeline.action.recordVoice")}
        usage={recording ? "" : t("timeline.help.recordVoice")}
        action="recordVoice"
        icon={recording ? Square : Mic}
        {...(!recording && { pressed: open, isSwitch: true })}
        onClick={() => {
          if (open && !recording) voice.close();
          else voice.toggle();
        }}
      />
    </span>
  );
}

/** Three, two, one, over the picture, where people look while they get ready. */
export function VoiceCountdown() {
  const { voice } = useWorkbench();
  const { phase, count } = useSyncExternalStore(voice.subscribe, voice.getSnapshot);
  if (phase !== "countdown") return null;
  return (
    <div className={styles.countdown} role="status">
      <span key={count}>{count}</span>
    </div>
  );
}
