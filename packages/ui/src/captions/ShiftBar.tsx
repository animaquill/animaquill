import { fromSeconds, toSeconds, type Rational } from "@animaquill/schema";
import { X } from "lucide-react";
import { useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { Button, IconButton } from "../parts/Button.tsx";
import { NumberField } from "../parts/NumberField.tsx";
import { plainScale } from "../parts/number-entry.ts";
import { Segmented } from "../parts/Segmented.tsx";
import styles from "./CaptionsPanel.module.css";
import type { CaptionEditor, ShiftScope } from "./editor.ts";

/** Moves many captions in time at once, when all of them come too soon or too late. */
export function ShiftBar({
  editor,
  onClose,
}: {
  readonly editor: CaptionEditor;
  readonly onClose: () => void;
}) {
  const { t } = useTranslation();
  const { selection, locked } = useSyncExternalStore(editor.subscribe, editor.getSnapshot);
  const several = selection.size > 1;
  const [chosen, setChosen] = useState<ShiftScope>(several ? "selected" : "all");
  const [seconds, setSeconds] = useState(0.5);
  const scope = chosen === "selected" && !several ? "all" : chosen;
  const scale = plainScale({
    step: 0.1,
    perPixel: 0.02,
    digits: 3,
    unit: t("captions.shift.unit"),
  });
  const move = (by: Rational | undefined) => {
    if (by && toSeconds(by) !== 0) editor.shift(by, scope);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    onClose();
  };
  return (
    <div
      className={`${styles.bar} ${styles.shift}`}
      role="group"
      aria-label={t("captions.shift.title")}
      onKeyDown={onKeyDown}
    >
      <div className={styles.pair}>
        <Segmented<ShiftScope>
          label={t("captions.shift.which")}
          value={scope}
          options={[
            { id: "all", label: t("captions.shift.all") },
            { id: "after", label: t("captions.shift.after") },
            ...(several ? [{ id: "selected" as const, label: t("captions.shift.selected") }] : []),
          ]}
          onChange={setChosen}
        />
      </div>
      <div className={styles.pair}>
        <Button size="small" disabled={locked} onClick={() => move(fromSeconds(-seconds))}>
          {t("captions.shift.earlier")}
        </Button>
        <NumberField
          className={styles.by}
          label={t("captions.shift.by")}
          scale={{ ...scale, min: 0 }}
          value={seconds}
          onPreview={setSeconds}
          onCommit={(value) => setSeconds(Math.max(0, value))}
        />
        <Button size="small" disabled={locked} onClick={() => move(fromSeconds(seconds))}>
          {t("captions.shift.later")}
        </Button>
        <Button
          size="small"
          disabled={locked}
          title={t("captions.shift.toPlayheadHelp")}
          onClick={() => move(editor.distanceToPlayhead(scope))}
        >
          {t("captions.shift.toPlayhead")}
        </Button>
        <IconButton size="small" label={t("captions.shift.close")} onClick={onClose}>
          <X size={13} />
        </IconButton>
      </div>
    </div>
  );
}
