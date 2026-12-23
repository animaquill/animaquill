import { ChevronDown } from "lucide-react";
import type { ComponentType, MouseEvent } from "react";
import { Tip } from "../app/Tip.tsx";
import { useWorkbench } from "../app/context.ts";
import { formatCombo } from "../workbench/keys.ts";
import type { TimelineAction } from "./actions.ts";
import styles from "./TimelinePanel.module.css";

interface ToolButtonProps {
  readonly name: string;
  readonly usage: string;
  /** The action whose key to show. People can change it, so it is looked up. */
  readonly action?: TimelineAction;
  readonly icon: ComponentType<{ size?: number }>;
  /** Written next to the icon, where there is room. */
  readonly text?: string;
  readonly pressed?: boolean;
  /** Turns something on and off, as opposed to choosing what the mouse does. */
  readonly isSwitch?: boolean;
  readonly unavailable?: boolean;
  /** What a click does while it is not available, such as saying why. Nothing without this. */
  readonly onUnavailable?: () => void;
  /**
   * Where the toolbar is too narrow it goes into "更多", those with the lowest number first: see
   * `MoreTools`.
   */
  readonly fold?: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  /** It opens a menu, which is open or not. */
  readonly menu?: boolean;
  readonly onClick: (event: MouseEvent<HTMLButtonElement>) => void;
}

export function ToolButton(props: ToolButtonProps) {
  const { name, usage, action, icon: Icon, text, pressed, isSwitch, unavailable, onClick } = props;
  const { onUnavailable, menu, fold } = props;
  const { keybindings } = useWorkbench();
  const combo = action && keybindings.keysFor(`timeline.${action}`)[0];
  return (
    <Tip
      name={name}
      usage={usage}
      shortcut={combo ? formatCombo(combo, keybindings.platform) : undefined}
    >
      <button
        type="button"
        className={isSwitch ? styles.switch : styles.button}
        aria-label={name}
        aria-description={usage}
        {...(fold === undefined ? {} : { "data-fold": fold, "data-action": action })}
        // Not `disabled`: a disabled button gets no mouse events, and it still has to explain itself.
        {...(unavailable ? { "aria-disabled": true } : {})}
        {...(pressed === undefined ? {} : { "aria-pressed": pressed })}
        {...(menu === undefined ? {} : { "aria-haspopup": "menu", "aria-expanded": menu })}
        onClick={(event) => {
          if (!unavailable) onClick(event);
          else onUnavailable?.();
        }}
      >
        <Icon size={15} />
        {text && <span className={styles.buttonLabel}>{text}</span>}
        {menu !== undefined && <ChevronDown size={12} aria-hidden />}
      </button>
    </Tip>
  );
}
