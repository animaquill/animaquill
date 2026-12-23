import type { ClipState } from "@animaquill/core";
import { useLayoutEffect, useRef, useState, type CSSProperties, type SyntheticEvent } from "react";
import { useTranslation } from "react-i18next";
import { useSession, useWorkbench } from "../app/context.ts";
import { clipName } from "../properties/names.ts";

/** What happens in the field is not about what is under it. */
const keep = (event: SyntheticEvent) => event.stopPropagation();

/**
 * The name of a clip while people type one, on the clip or on top of its properties. Enter or
 * leaving the field gives it that name, and Escape does not. Left as it was, it writes nothing: AI
 * or an undo can have named the clip meanwhile, and nobody said anything against that.
 */
export function ClipNameField({
  clip,
  className,
  style,
  onDone,
}: {
  clip: ClipState;
  className: string | undefined;
  style?: CSSProperties;
  /** Closes it, before the name is written. */
  onDone: (field: HTMLInputElement, byKey: boolean) => void;
}) {
  const { timeline } = useWorkbench();
  const { t } = useTranslation();
  const { store } = useSession();
  const field = useRef<HTMLInputElement>(null);
  // As it opened, also when somebody else gives the clip a name meanwhile.
  const [before] = useState(clip.name ?? "");
  const done = useRef(false);

  useLayoutEffect(() => {
    field.current?.focus({ preventScroll: true });
    field.current?.select();
  }, []);

  const finish = (input: HTMLInputElement, byKey: boolean, name: string) => {
    if (done.current) return;
    done.current = true;
    onDone(input, byKey);
    if (name !== before) timeline.nameClip(clip.id, name);
  };

  return (
    <input
      ref={field}
      className={className}
      style={style}
      aria-label={t("timeline.clipName")}
      defaultValue={before}
      // What it is called without a name of its own, as emptying the field makes it again.
      placeholder={clipName(t, store?.getState(), { source: clip.source })}
      spellCheck={false}
      autoComplete="off"
      onPointerDown={keep}
      onPointerMove={keep}
      onPointerUp={keep}
      onDoubleClick={keep}
      onContextMenu={keep}
      onBlur={(event) => finish(event.currentTarget, false, event.currentTarget.value)}
      onKeyDown={(event) => {
        // During composition Enter belongs to the input method.
        if (event.nativeEvent.isComposing) return;
        const { currentTarget } = event;
        if (event.key === "Enter") {
          event.preventDefault();
          finish(currentTarget, true, currentTarget.value);
        }
        if (event.key === "Escape") {
          event.stopPropagation();
          finish(currentTarget, true, before);
        }
      }}
    />
  );
}
