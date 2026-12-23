import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { useWorkbench } from "../app/context.ts";
import { Slider } from "../parts/Slider.tsx";
import { Tip } from "../parts/Tip.tsx";
import { scrollAlong } from "./script.ts";
import { SCRIPT_SPEEDS } from "./settings.ts";
import styles from "./VoiceBar.module.css";

/**
 * What people read out: they paste it, and it goes by while they record, with the line to read
 * where the mark is. Scrolling by hand goes on from there. It starts over with every take.
 */
export function ScriptView() {
  const { t } = useTranslation();
  const { voice, voicePreferences, voiceScript } = useWorkbench();
  const { phase } = useSyncExternalStore(voice.subscribe, voice.getSnapshot);
  const { scriptSpeed } = useSyncExternalStore(
    voicePreferences.subscribe,
    voicePreferences.getSnapshot,
  );
  const text = useSyncExternalStore(voiceScript.subscribe, voiceScript.getSnapshot);
  const area = useRef<HTMLTextAreaElement>(null);
  const [sliding, setSliding] = useState<number>();
  const speed = sliding ?? scriptSpeed;
  const pace = useRef(speed);
  useEffect(() => {
    pace.current = speed;
  }, [speed]);

  const isGoing = phase === "recording";
  const isReading = isGoing || phase === "countdown";
  useEffect(() => {
    const element = area.current;
    if (!element || !isReading) return;
    element.scrollTop = 0;
  }, [isReading]);
  useEffect(() => {
    const element = area.current;
    if (!element || !isGoing) return;
    return scrollAlong(element, () => pace.current);
  }, [isGoing]);

  return (
    <div className={styles.script} data-reading={isReading || undefined}>
      <textarea
        ref={area}
        className={styles.words}
        aria-label={t("voice.script")}
        placeholder={t("voice.scriptPlaceholder")}
        value={text}
        readOnly={isReading}
        // The keys are for stopping then, and not for the text. The wheel still moves it.
        onFocus={(event) => {
          if (isReading) event.currentTarget.blur();
        }}
        spellCheck={false}
        onChange={(event) => voiceScript.write(event.target.value)}
      />
      <Tip name={t("voice.scriptSpeed")} usage="">
        <div className={styles.speed}>
          <Slider
            label={t("voice.scriptSpeed")}
            text={t("voice.scriptSpeedValue", { count: speed })}
            {...SCRIPT_SPEEDS}
            value={scriptSpeed}
            className={styles.slider}
            // The words go by at the new speed at once.
            onPreview={setSliding}
            onCommit={(value) => {
              setSliding(undefined);
              voicePreferences.change({ scriptSpeed: value });
            }}
            onCancel={() => setSliding(undefined)}
          />
          <span>{t("voice.scriptSpeedValue", { count: speed })}</span>
        </div>
      </Tip>
    </div>
  );
}
