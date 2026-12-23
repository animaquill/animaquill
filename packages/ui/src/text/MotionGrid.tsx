import {
  compare,
  formatTime,
  parseTime,
  rational,
  toSeconds,
  type Transition,
} from "@animaquill/schema";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { NumberField } from "../parts/NumberField.tsx";
import { plainScale } from "../parts/number-entry.ts";
import { Segmented } from "../parts/Segmented.tsx";
import { transitionName } from "../timeline/transition-names.ts";
import type { Sample } from "./samples.ts";
import { TileGrid } from "./StyleGrid.tsx";
import styles from "./TextControls.module.css";

/** The ways for a text to come and go, in the order of the grid. */
const MOTIONS = [
  "none",
  "typewriter",
  "text-fade",
  "text-rise",
  "text-pop",
  "text-blur",
  "text-reveal",
  "text-spread",
] as const;
type Motion = (typeof MOTIONS)[number];

export type MotionEdge = "enter" | "exit";

interface MotionGridProps {
  /** How it comes and goes now; `mixed` where several texts do not agree. */
  readonly motions: Readonly<Record<MotionEdge, Transition | "mixed" | undefined>>;
  readonly disabled: boolean;
  /** Another way, or none. */
  readonly onChoose: (edge: MotionEdge, type: string | undefined) => void;
  readonly onLast: (edge: MotionEdge, duration: string) => void;
}

const SECONDS = plainScale({ step: 0.1, perPixel: 0.01, min: 0.05, max: 20, unit: " s" });

/**
 * How a text comes and goes: tiles that show it, one side at a time. The one people point at plays
 * round and round, so they see it before they take it.
 */
export function MotionGrid({ motions, disabled, onChoose, onLast }: MotionGridProps) {
  const { t } = useTranslation();
  const [edge, setEdge] = useState<MotionEdge>("enter");
  const samples = useMemo(
    () =>
      new Map<Motion, Sample>(
        MOTIONS.map((type) => [
          type,
          { text: t("text.words.none"), ...(type !== "none" && { [edge]: type }) },
        ]),
      ),
    [edge, t],
  );
  const now = motions[edge];
  const moves = now !== undefined && now !== "mixed";
  const current =
    now === "mixed" ? undefined : MOTIONS.find((type) => type === (now?.type ?? "none"));
  const nameOf = (type: Motion) =>
    type === "none" ? t("text.motion.none") : transitionName(t, { type }, edge, "picture");
  return (
    <div className={styles.motions}>
      <div className={styles.motionHead}>
        <Segmented
          label={t("text.motion.title")}
          value={edge}
          options={(["enter", "exit"] as const).map((id) => ({
            id,
            label: t(`text.motion.${id}`),
          }))}
          onChange={setEdge}
        />
        {moves && (
          <NumberField
            label={t("transition.duration")}
            scale={SECONDS}
            value={toSeconds(parseTime(now.duration))}
            disabled={disabled}
            onCommit={(seconds) => onLast(edge, secondsOf(seconds, now.duration))}
          />
        )}
      </div>
      <TileGrid
        label={t(`text.motion.${edge}`)}
        items={MOTIONS}
        nameOf={nameOf}
        sampleOf={(type) => samples.get(type) as Sample}
        current={current}
        disabled={disabled}
        named="below"
        halfway
        onChoose={(type) => onChoose(edge, type === "none" ? undefined : type)}
      />
    </div>
  );
}

/** Seconds that people set, exactly to the hundredth, or as they were where that is the same. */
function secondsOf(seconds: number, before: string): string {
  const time = formatTime(rational(BigInt(Math.round(seconds * 100)), 100n));
  return compare(parseTime(time), parseTime(before)) === 0 ? before : time;
}
