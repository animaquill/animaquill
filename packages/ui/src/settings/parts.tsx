import { useId, type ReactNode, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { Button as ButtonPart } from "../parts/Button.tsx";
import { Segmented as SegmentedPart } from "../parts/Segmented.tsx";
import { Select } from "../parts/Select.tsx";
import { Switch } from "../parts/Switch.tsx";
import type { SettingId } from "./registry.ts";
import styles from "./Settings.module.css";
import { useWorkbench } from "../app/context.ts";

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

/** Settings few people need, folded at the end of a group; searching for one of them opens it. */
export function Fold(props: {
  readonly name: string;
  readonly ids: readonly SettingId[];
  readonly children: ReactNode;
}) {
  const { settingsNav } = useWorkbench();
  const { item } = useSyncExternalStore(settingsNav.subscribe, settingsNav.getSnapshot);
  const sought = props.ids.some((id) => id === item);
  const [open, setOpen] = useState(sought);
  // Before it is scrolled to, see `SettingsDialog`.
  if (sought && !open) setOpen(true);
  return (
    <details
      className={styles.fold}
      open={open}
      data-testid="settings-advanced"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>{props.name}</summary>
      <div className={styles.rows}>{props.children}</div>
    </details>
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

interface OptionsProps<T extends string> {
  readonly label: string;
  readonly value: T;
  readonly options: readonly Option<T>[];
  readonly onChange: (value: T) => void;
  readonly disabled?: boolean;
}

const named = <T extends string>(options: readonly Option<T>[]) =>
  options.map(({ value, label }) => ({ id: value, label }));

/** A choice of a few, side by side. */
export function Segmented<T extends string>(props: OptionsProps<T>) {
  return <SegmentedPart {...props} options={named(props.options)} />;
}

/** A choice of more, as a list to drop down. */
export function Choice<T extends string>(props: OptionsProps<T>) {
  return <Select {...props} options={named(props.options)} className={styles.select} />;
}

/** On or off. */
export const Toggle = Switch;

export function Button(props: {
  readonly children: ReactNode;
  readonly onClick: () => void;
  readonly disabled?: boolean;
  readonly danger?: boolean;
  readonly testId?: string;
}) {
  return (
    <ButtonPart
      kind={props.danger ? "danger" : "secondary"}
      data-testid={props.testId}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      {props.children}
    </ButtonPart>
  );
}
