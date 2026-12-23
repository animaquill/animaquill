import { ChevronDown } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore, type ComponentType } from "react";
import { useTranslation } from "react-i18next";
import { PopupMenu } from "../parts/Menu.tsx";
import { Tip } from "../app/Tip.tsx";
import { useWorkbench } from "../app/context.ts";
import { formatCombo } from "../workbench/keys.ts";
import { TRIM_TOOLS, type TimelineEditor, type TrimTool } from "./editor.ts";
import { ToolButton } from "./ToolButton.tsx";
import { RippleToolIcon, RollToolIcon, SlideToolIcon, SlipToolIcon } from "./ToolIcons.tsx";
import styles from "./TimelinePanel.module.css";

const TOOLS: Readonly<
  Record<
    TrimTool,
    {
      readonly action: "toolRipple" | "toolRoll" | "toolSlip" | "toolSlide";
      readonly icon: ComponentType<{ size?: number }>;
    }
  >
> = {
  ripple: { action: "toolRipple", icon: RippleToolIcon },
  roll: { action: "toolRoll", icon: RollToolIcon },
  slip: { action: "toolSlip", icon: SlipToolIcon },
  slide: { action: "toolSlide", icon: SlideToolIcon },
};

/** How long the button is held before the others show, as tools in one place do elsewhere. */
const HOLD_MS = 400;

/**
 * The tools that trim, in one place: the button has the one used last, and the arrow beside it, or
 * holding the button, shows all of them. Their keys choose them too, and the button follows.
 */
export function TrimTools({ editor }: { editor: TimelineEditor }) {
  const { t } = useTranslation();
  const { keybindings } = useWorkbench();
  const { tool, trimTool } = useSyncExternalStore(editor.subscribe, editor.getSnapshot);
  const holder = useRef<HTMLSpanElement>(null);
  const arrow = useRef<HTMLButtonElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** The button was held until the menu came: letting go of it is no click then. */
  const held = useRef(false);
  const [menu, setMenu] = useState<{ readonly x: number; readonly y: number }>();
  useEffect(() => () => clearTimeout(timer.current), []);

  const open = () => {
    const box = holder.current?.getBoundingClientRect();
    if (box) setMenu({ x: box.left, y: box.bottom + 2 });
  };
  const { action, icon } = TOOLS[trimTool];

  return (
    <span
      ref={holder}
      className={styles.split}
      onPointerDown={(event) => {
        held.current = false;
        clearTimeout(timer.current);
        if (event.button !== 0 || arrow.current?.contains(event.target as Node)) return;
        timer.current = setTimeout(() => {
          held.current = true;
          open();
        }, HOLD_MS);
      }}
      onPointerUp={() => clearTimeout(timer.current)}
      onPointerLeave={() => clearTimeout(timer.current)}
      onPointerCancel={() => clearTimeout(timer.current)}
      onClickCapture={(event) => {
        if (!held.current) return;
        held.current = false;
        event.stopPropagation();
      }}
    >
      <ToolButton
        name={t(`timeline.action.${action}`)}
        usage={t(`timeline.help.${action}`)}
        action={action}
        icon={icon}
        pressed={tool === trimTool}
        onClick={() => editor.setTool(trimTool)}
      />
      <Tip name={t("timeline.trimTools")} usage={t("timeline.help.trimTools")}>
        <button
          ref={arrow}
          type="button"
          className={styles.followArrow}
          aria-label={t("timeline.trimTools")}
          aria-haspopup="menu"
          aria-expanded={menu !== undefined}
          // Keeps the focus where it is, or the open menu would close first and open again.
          onMouseDown={(event) => {
            if (menu) event.preventDefault();
          }}
          onClick={() => (menu ? setMenu(undefined) : open())}
        >
          <ChevronDown size={12} aria-hidden />
        </button>
      </Tip>
      {menu && (
        <PopupMenu
          label={t("timeline.trimTools")}
          x={menu.x}
          y={menu.y}
          groups={[
            TRIM_TOOLS.map((each) => {
              const { action: id, icon: Icon } = TOOLS[each];
              const combo = keybindings.keysFor(`timeline.${id}`)[0];
              return {
                id,
                label: t(`timeline.action.${id}`),
                icon: <Icon size={16} />,
                selected: tool === each,
                ...(combo && { shortcut: formatCombo(combo, keybindings.platform) }),
                run: () => editor.setTool(each),
              };
            }),
          ]}
          onClose={() => {
            setMenu(undefined);
            arrow.current?.focus({ preventScroll: true });
          }}
        />
      )}
    </span>
  );
}
