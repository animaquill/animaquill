import { useTranslation } from "react-i18next";
import { NumberControl, useSliderMoves, type ControlProps } from "./controls.tsx";
import type { ValueChange } from "./lines.ts";
import styles from "./PropertiesPanel.module.css";
import { Slider } from "./Slider.tsx";
import {
  formatPan,
  formatVolume,
  heightOfVolume,
  roundedVolume,
  UNITY_HEIGHT,
  volumeOfHeight,
} from "./sound-scale.ts";

const volumeOf = (row: ControlProps["row"]) => (typeof row.value === "number" ? row.value : 0);

/** The volume: a slider from −∞ to +24 dB, with 0 dB a third from the right, and its number. */
export function VolumeControl(props: ControlProps) {
  const { row, label, readOnly, several, mixed } = props;
  const { t } = useTranslation();
  const volume = volumeOf(row);
  const valueAt = (at: number) => roundedVolume(volumeOfHeight(at));
  const { moving, moves } = useSliderMoves(props, (at, from) => {
    const next = valueAt(at);
    return [next, several ? { by: next - (mixed ? valueAt(from) : volume) } : {}];
  });
  return (
    <div className={styles.soundControl}>
      <Slider
        label={label}
        at={heightOfVolume(volume)}
        text={mixed ? t("property.mixed") : formatVolume(volume)}
        mixed={mixed}
        readOnly={readOnly}
        animated={row.animated}
        tried={row.tried}
        mark={UNITY_HEIGHT}
        {...moves}
        onReset={() => moves.onReset(0)}
      />
      <div className={styles.soundNumber}>
        <NumberControl {...props} moving={moving} />
      </div>
    </div>
  );
}

/** Where a sound sits: a slider from left to right with its middle marked, and "L 50", "C", "R 30". */
export function PanControl(props: ControlProps) {
  const { row, label, readOnly, onPreview, onCommit, onCancel, several, mixed } = props;
  const { t } = useTranslation();
  const pan = typeof row.value === "number" ? row.value : 0;
  const valueAt = (at: number) => Math.round((at * 2 - 1) * 100) / 100;
  const to = (at: number, from: number): [number, ValueChange] => {
    const next = valueAt(at);
    return [next, several ? { by: next - (mixed ? valueAt(from) : pan) } : {}];
  };
  const text = mixed ? t("property.mixed") : formatPan(pan);
  return (
    <div className={styles.soundControl}>
      <Slider
        label={label}
        at={(Math.min(Math.max(pan, -1), 1) + 1) / 2}
        text={text}
        mixed={mixed}
        readOnly={readOnly}
        animated={row.animated}
        tried={row.tried}
        mark={0.5}
        onMove={(at, from) => onPreview(...to(at, from))}
        onLetGo={(at, from) => onCommit(...to(at, from))}
        onCancel={onCancel}
        onReset={() => onCommit(0)}
      />
      <span
        className={styles.panText}
        data-animated={row.animated || undefined}
        data-tried={row.tried || undefined}
        aria-hidden="true"
      >
        {text}
      </span>
    </div>
  );
}
