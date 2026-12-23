import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

interface RenameFieldProps {
  readonly name: string;
  readonly className?: string | undefined;
  /** What people made of it, or undefined where they left it as it was. */
  readonly onDone: (name: string | undefined) => void;
}

/**
 * The name of something, to type over where it stands: Enter or going elsewhere takes it, Escape
 * leaves it as it was. What comes after the last dot of a file stays unless people go there.
 */
export function RenameField({ name, className, onDone }: RenameFieldProps) {
  const { t } = useTranslation();
  const field = useRef<HTMLInputElement>(null);
  const over = useRef(false);

  useEffect(() => {
    const input = field.current;
    if (!input) return;
    input.focus();
    const dot = name.lastIndexOf(".");
    input.setSelectionRange(0, dot > 0 ? dot : name.length);
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- once, as it opens
  }, []);

  const finish = (value: string | undefined) => {
    if (over.current) return;
    over.current = true;
    const next = value?.trim();
    onDone(next === "" || next === name ? undefined : next);
  };

  return (
    <input
      ref={field}
      className={className}
      defaultValue={name}
      aria-label={t("resources.rename", { name, interpolation: { escapeValue: false } })}
      draggable
      // What it lies in is dragged and clicked: not from here.
      onDragStart={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      onMouseDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Enter") finish(event.currentTarget.value);
        else if (event.key === "Escape") finish(undefined);
        else return;
        event.preventDefault();
      }}
      onFocus={(event) => event.stopPropagation()}
      onBlur={(event) => finish(event.currentTarget.value)}
    />
  );
}
