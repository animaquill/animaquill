import { X } from "lucide-react";
import { useId, type InputHTMLAttributes, type ReactNode, type Ref } from "react";
import { useTranslation } from "react-i18next";
import styles from "./TextField.module.css";

type Native = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "className" | "value" | "onChange" | "size" | "type" | "aria-label"
>;

interface TextFieldProps extends Native {
  readonly label: string;
  readonly value: string;
  readonly onChange: (text: string) => void;
  readonly type?: "text" | "search" | "password" | "url";
  readonly size?: "small" | "large";
  /** In front of the words, such as a glass where it searches. */
  readonly icon?: ReactNode;
  /** What is wrong with it, under it: one short sentence. */
  readonly problem?: string | undefined;
  /** A button at its end that empties it, while there is something in it. */
  readonly clearable?: boolean;
  readonly className?: string | undefined;
  readonly ref?: Ref<HTMLInputElement>;
}

/** A line of text to type: a well sunk into the panel. */
export function TextField({
  label,
  value,
  onChange,
  type = "text",
  size,
  icon,
  problem,
  clearable,
  className,
  ref,
  ...rest
}: TextFieldProps) {
  const { t } = useTranslation();
  const said = useId();
  return (
    <span className={className ? `${styles.root} ${className}` : styles.root}>
      <span
        className={styles.well}
        data-size={size}
        data-off={rest.disabled ? "" : undefined}
        data-bad={problem ? "" : undefined}
      >
        {icon}
        <input
          spellCheck={false}
          autoComplete="off"
          {...rest}
          ref={ref}
          type={type === "search" ? "text" : type}
          {...(type === "search" && { role: rest.role ?? "searchbox" })}
          aria-label={label}
          {...(problem && { "aria-invalid": true, "aria-describedby": said })}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
        {clearable && value !== "" && !rest.disabled && (
          <button
            type="button"
            className={styles.clear}
            aria-label={t("parts.clear")}
            // The keyboard stays in the field, and Escape there does the same.
            tabIndex={-1}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onChange("")}
          >
            <X size={12} aria-hidden />
          </button>
        )}
      </span>
      {problem && (
        <span id={said} className={styles.problem}>
          {problem}
        </span>
      )}
    </span>
  );
}
