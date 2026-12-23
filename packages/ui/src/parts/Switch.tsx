import { type ReactNode, useLayoutEffect, useRef } from "react";
import styles from "./Switch.module.css";

interface SwitchProps {
  readonly label: string;
  readonly checked: boolean;
  readonly onChange: (on: boolean) => void;
  readonly disabled?: boolean;
  readonly testId?: string;
}

/** On or off, at once. What only counts once a form is sent is a `Checkbox`. */
export function Switch({ label, checked, onChange, disabled, testId }: SwitchProps) {
  return (
    <input
      type="checkbox"
      role="switch"
      className={styles.switch}
      aria-label={label}
      checked={checked}
      disabled={disabled}
      data-testid={testId}
      onChange={(event) => onChange(event.target.checked)}
    />
  );
}

interface CheckboxProps {
  /** `mixed` when only some of what it is about are. */
  readonly checked: boolean | "mixed";
  readonly onChange: (on: boolean) => void;
  readonly disabled?: boolean;
  /** The words after it, which a click on takes as well. */
  readonly children: ReactNode;
}

/** A box to tick with its words, one of a list or in a form. */
export function Checkbox({ checked, onChange, disabled, children }: CheckboxProps) {
  const input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    if (input.current) input.current.indeterminate = checked === "mixed";
  }, [checked]);
  return (
    <label className={styles.line} data-off={disabled ? "" : undefined}>
      <input
        ref={input}
        type="checkbox"
        className={styles.box}
        checked={checked === true}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>{children}</span>
    </label>
  );
}
