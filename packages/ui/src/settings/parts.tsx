import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { SettingId } from "./registry.ts";
import styles from "./Settings.module.css";

/** A group of rows, under its title. */
export function GroupPage(props: {
  readonly title: string;
  readonly intro?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <div className={styles.scroll}>
      <h2 className={styles.groupTitle}>{props.title}</h2>
      {props.intro && <p className={styles.intro}>{props.intro}</p>}
      <div className={styles.rows}>{props.children}</div>
    </div>
  );
}

/**
 * One setting: its name on the left, and what it does under it where that needs saying; how it is
 * set on the right. The name and the words come from the texts of the setting
 * (`settings.items.<id>`), unless given: an empty `help` there says nothing. Whatever names the
 * control is the name.
 */
export function SettingRow(props: {
  readonly id: SettingId;
  readonly name?: ReactNode;
  readonly help?: ReactNode;
  readonly children?: ReactNode;
  /** What is under the words, such as how it stands now. */
  readonly below?: ReactNode;
  /** Laid out under the words rather than beside them, for what needs the width. */
  readonly wide?: boolean;
}) {
  const { t } = useTranslation();
  const label = useId();
  const help = props.help ?? t(`settings.items.${props.id}.help`, { defaultValue: "" });
  return (
    <div
      className={styles.row}
      data-setting={props.id}
      data-wide={props.wide ? "" : undefined}
      role="group"
      aria-labelledby={label}
    >
      <div className={styles.words}>
        <span className={styles.name} id={label}>
          {props.name ?? t(`settings.items.${props.id}.name`)}
        </span>
        {help !== "" && <span className={styles.help}>{help}</span>}
        {props.below}
      </div>
      <div className={styles.control}>{props.children}</div>
    </div>
  );
}

export interface Option<T extends string> {
  readonly value: T;
  readonly label: string;
}

/** A choice of a few, side by side. */
export function Segmented<T extends string>(props: {
  readonly label: string;
  readonly value: T;
  readonly options: readonly Option<T>[];
  readonly onChange: (value: T) => void;
  readonly disabled?: boolean;
}) {
  return (
    <span className={styles.segmented} role="radiogroup" aria-label={props.label}>
      {props.options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === props.value}
          disabled={props.disabled}
          onClick={() => props.onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </span>
  );
}

/** A choice of more, as a list to drop down. */
export function Choice<T extends string>(props: {
  readonly label: string;
  readonly value: T;
  readonly options: readonly Option<T>[];
  readonly onChange: (value: T) => void;
  readonly disabled?: boolean;
}) {
  return (
    <select
      className={styles.select}
      aria-label={props.label}
      value={props.value}
      disabled={props.disabled}
      onChange={(event) => props.onChange(event.target.value as T)}
    >
      {props.options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

/** On or off. */
export function Toggle(props: {
  readonly label: string;
  readonly checked: boolean;
  readonly onChange: (on: boolean) => void;
  readonly disabled?: boolean;
}) {
  return (
    <input
      type="checkbox"
      role="switch"
      className={styles.switch}
      aria-label={props.label}
      checked={props.checked}
      disabled={props.disabled}
      onChange={(event) => props.onChange(event.target.checked)}
    />
  );
}

export function Button(props: {
  readonly children: ReactNode;
  readonly onClick: () => void;
  readonly disabled?: boolean;
  readonly danger?: boolean;
  readonly testId?: string;
}) {
  return (
    <button
      type="button"
      className={styles.button}
      data-testid={props.testId}
      data-danger={props.danger ? "" : undefined}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  );
}
