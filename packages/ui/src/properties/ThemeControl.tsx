import { THEMES } from "@animaquill/scene-kit";
import type { PropertySpec } from "@animaquill/schema";
import { Check } from "lucide-react";
import type { CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { moveInRow } from "../parts/roving.ts";
import { Tip } from "../parts/Tip.tsx";
import type { ControlProps } from "./controls.tsx";
import { optionNameOf } from "./names.ts";
import styles from "./PropertiesPanel.module.css";

const byId = new Map(THEMES.map((theme) => [theme.id, theme]));

/** Whether a choice is between the themes of `aq/kit`, which people know by their colours. */
export const picksTheme = ({ type, path, options }: PropertySpec): boolean =>
  type === "choice" &&
  path === "param.theme" &&
  options !== undefined &&
  options.length > 1 &&
  options.every((option) => byId.has(option));

/** The themes side by side, each as it looks. */
export function ThemeControl({ row, label, readOnly, onCommit, mixed }: ControlProps) {
  const { t } = useTranslation();
  const { spec, value } = row;
  const options = spec.options ?? [];
  const chosen = mixed ? -1 : options.indexOf(String(value));
  return (
    <div
      className={styles.themes}
      role="radiogroup"
      aria-label={label}
      data-tried={row.tried || undefined}
      onKeyDown={(event) =>
        moveInRow(
          event,
          options.map(() => readOnly),
          (index) => onCommit(options[index] as string),
        )
      }
    >
      {options.map((option, index) => {
        const { bg, fg, accent } = byId.get(option) ?? {};
        const name = optionNameOf(t, spec, option);
        return (
          <Tip key={option} name={name} usage="">
            <button
              type="button"
              role="radio"
              data-roving
              className={styles.theme}
              style={
                { "--theme-bg": bg, "--theme-fg": fg, "--theme-accent": accent } as CSSProperties
              }
              aria-label={name}
              aria-checked={index === chosen}
              tabIndex={index === Math.max(chosen, 0) ? 0 : -1}
              disabled={readOnly}
              onClick={() => {
                if (index !== chosen) onCommit(option);
              }}
            >
              {index === chosen && <Check size={12} strokeWidth={3} aria-hidden />}
            </button>
          </Tip>
        );
      })}
    </div>
  );
}
