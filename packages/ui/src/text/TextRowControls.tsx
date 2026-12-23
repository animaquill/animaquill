import { AlignCenter, AlignLeft, AlignRight } from "lucide-react";
import type { KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { useProject, useSession } from "../app/context.ts";
import { Segmented } from "../parts/Segmented.tsx";
import type { ControlProps } from "../properties/controls.tsx";
import { optionNameOf } from "../properties/names.ts";
import styles from "./TextControls.module.css";

const ALIGNS = { left: AlignLeft, center: AlignCenter, right: AlignRight } as const;

export function AlignControl({ row, label, readOnly, mixed, onCommit }: ControlProps) {
  const { t } = useTranslation();
  return (
    <Segmented
      label={label}
      value={mixed ? undefined : (row.value as keyof typeof ALIGNS)}
      disabled={readOnly}
      options={Object.entries(ALIGNS).map(([id, Icon]) => ({
        id: id as keyof typeof ALIGNS,
        label: optionNameOf(t, row.spec, id),
        icon: <Icon size={14} />,
      }))}
      onChange={onCommit}
    />
  );
}

/** Nine places on a small picture, in the shape of the format. A click puts the text right there. */
export function PlaceControl({ row, label, readOnly, mixed, onCommit }: ControlProps) {
  const { t } = useTranslation();
  const { store } = useSession();
  const format = useProject(store)?.manifest.formats[0];
  const places = row.spec.options ?? [];
  const now = mixed ? -1 : places.indexOf(String(row.value));
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const next = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -3, ArrowDown: 3 }[event.key];
    const at = [...event.currentTarget.children].indexOf(event.target as Element);
    if (next === undefined || at < 0) return;
    event.preventDefault();
    event.stopPropagation();
    const to = at + next;
    if (to < 0 || to > 8 || (Math.abs(next) === 1 && Math.floor(to / 3) !== Math.floor(at / 3))) {
      return;
    }
    (event.currentTarget.children[to] as HTMLElement).focus();
    onCommit(places[to] as string);
  };
  return (
    <div
      className={styles.places}
      style={format && { aspectRatio: `${format.width} / ${format.height}` }}
      data-upright={(format && format.height > format.width) || undefined}
      role="radiogroup"
      aria-label={label}
      onKeyDown={onKeyDown}
    >
      {places.map((place, index) => (
        <button
          key={place}
          type="button"
          role="radio"
          className={styles.placeChoice}
          aria-checked={index === now}
          aria-label={optionNameOf(t, row.spec, place)}
          title={optionNameOf(t, row.spec, place)}
          tabIndex={index === Math.max(now, 0) ? 0 : -1}
          disabled={readOnly}
          onClick={() => onCommit(place)}
        />
      ))}
    </div>
  );
}
