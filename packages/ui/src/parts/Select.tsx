import type { ReactNode, Ref } from "react";
import styles from "./Select.module.css";

export interface SelectOption<T extends string> {
  readonly id: T;
  readonly label: string;
  readonly disabled?: boolean;
}

export interface SelectGroup<T extends string> {
  readonly label: string;
  readonly options: readonly SelectOption<T>[];
}

interface SelectProps<T extends string> {
  readonly label: string;
  readonly value: T;
  readonly options: readonly (SelectOption<T> | SelectGroup<T>)[];
  readonly onChange: (id: T) => void;
  readonly disabled?: boolean;
  readonly size?: "small";
  readonly className?: string | undefined;
  readonly ref?: Ref<HTMLSelectElement>;
}

const one = <T extends string>({ id, label, disabled }: SelectOption<T>): ReactNode => (
  <option key={id} value={id} disabled={disabled}>
    {label}
  </option>
);

/**
 * One of many, as a list that drops down.
 *
 * It is the browser's own `select`, dressed (`appearance: base-select`): the list is in our colours
 * where the browser can do that, over everything and never cut off, and typing the first letters,
 * the arrow keys, Escape and screen readers work the way they do everywhere. Where the browser
 * cannot, its plain list opens.
 */
export function Select<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
  size,
  className,
  ref,
}: SelectProps<T>) {
  return (
    <select
      ref={ref}
      className={className ? `${styles.select} ${className}` : styles.select}
      aria-label={label}
      value={value}
      disabled={disabled}
      data-size={size}
      onChange={(event) => onChange(event.target.value as T)}
    >
      {options.map((option) =>
        "options" in option ? (
          <optgroup key={option.label} label={option.label}>
            {option.options.map(one)}
          </optgroup>
        ) : (
          one(option)
        ),
      )}
    </select>
  );
}
