import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import styles from "./Button.module.css";
import { Tip } from "./Tip.tsx";

/**
 * `primary` is the one thing people came to do here, and there is one of it in a view at most; `ai`
 * the same where it sets AI to work, and never for anything else; `secondary` everything beside it;
 * `bare` what stays quiet, such as in a row; `danger` what takes something away.
 */
export type ButtonKind = "primary" | "ai" | "secondary" | "bare" | "danger";

type Native = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type" | "className">;

interface ButtonProps extends Native {
  readonly kind?: ButtonKind;
  /** `small` in a row or a bar, `large` where it is alone on a page. */
  readonly size?: "small" | "large";
  /** An icon before the words. */
  readonly icon?: ReactNode;
  /** One that stays down, such as to show a comparison. */
  readonly pressed?: boolean;
  readonly submit?: boolean;
  readonly className?: string | undefined;
  readonly ref?: Ref<HTMLButtonElement>;
  readonly children: ReactNode;
}

const join = (...names: readonly (string | false | undefined)[]) => names.filter(Boolean).join(" ");

/** A button with words. */
export function Button({
  kind = "secondary",
  size,
  icon,
  pressed,
  submit,
  className,
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      {...rest}
      type={submit ? "submit" : "button"}
      className={join(styles.button, className)}
      data-kind={kind}
      data-size={size}
      {...(pressed !== undefined && { "aria-pressed": pressed })}
    >
      {icon}
      {children}
    </button>
  );
}

interface IconButtonProps extends Native {
  /** What it is called, for the bubble over it and for screen readers. */
  readonly label: string;
  /** One short sentence more in the bubble, where the name does not say all of it. */
  readonly usage?: string;
  readonly shortcut?: string | undefined;
  /** A tool that is on, or a panel that is open. */
  readonly pressed?: boolean;
  readonly size?: "small" | "large";
  readonly className?: string | undefined;
  readonly ref?: Ref<HTMLButtonElement>;
  readonly children: ReactNode;
}

/** A button that is only an icon: its name is in a bubble when the pointer rests on it. */
export function IconButton({
  label,
  usage = "",
  shortcut,
  pressed,
  size,
  className,
  children,
  ...rest
}: IconButtonProps) {
  return (
    <Tip name={label} usage={usage} shortcut={shortcut}>
      <button
        aria-label={label}
        {...rest}
        type="button"
        className={join(styles.icon, className)}
        data-size={size}
        {...(pressed !== undefined && { "aria-pressed": pressed })}
      >
        {children}
      </button>
    </Tip>
  );
}
