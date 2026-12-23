import { Gauge, Rewind, Snowflake } from "lucide-react";
import { useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { useWorkbench } from "../app/context.ts";
import { PopupMenu } from "../parts/Menu.tsx";
import { formatCombo } from "../workbench/keys.ts";
import type { TimelineEditor } from "./editor.ts";
import { speedItems } from "./menus.ts";
import { formatSpeed } from "./speed.ts";
import { ToolButton } from "./ToolButton.tsx";
import styles from "./TimelinePanel.module.css";

/**
 * What the selected clips can do with their time, in the toolbar for as long as it can be done: how
 * fast they go, which way, and standing still at the playhead. The last comes and goes with the
 * playhead, so it is at the end, where nothing moves for it.
 */
export function SpeedTools({ editor }: { editor: TimelineEditor }) {
  const { t } = useTranslation();
  const { keybindings } = useWorkbench();
  const { speed } = editor;
  // Text, so that it stays the same while nothing of it changes, as playing comes by here.
  const now = useSyncExternalStore(editor.subscribeView, () => {
    if (speed.targets.length === 0) return "";
    const { shared } = speed;
    return [shared ?? "mixed", speed.reversed, speed.canFreezeAt()].join(" ");
  });
  const holder = useRef<HTMLSpanElement>(null);
  const [menu, setMenu] = useState<{ readonly x: number; readonly y: number }>();
  if (now === "") return null;
  const [shared, reversed, freezes] = now.split(" ");

  const open = () => {
    const box = holder.current?.getBoundingClientRect();
    if (box) setMenu({ x: box.left, y: box.bottom + 2 });
  };
  const close = () => {
    setMenu(undefined);
    // The box of the properties has the keyboard when that is where the menu went.
    if (!speed.isAsking()) holder.current?.querySelector("button")?.focus({ preventScroll: true });
  };
  return (
    <div className={styles.zone} role="group" aria-label={t("timeline.zone.speed")}>
      <span
        ref={holder}
        className={styles.menuTool}
        // Keeps the focus where it is, or the open menu would close first and open again.
        onMouseDown={(event) => {
          if (menu) event.preventDefault();
        }}
      >
        <ToolButton
          name={t("timeline.menu.speed")}
          usage={t("timeline.help.speed")}
          action="changeSpeed"
          icon={Gauge}
          menu={menu !== undefined}
          {...(shared !== "1" && {
            text: shared === "mixed" ? t("property.mixed") : formatSpeed(Number(shared)),
          })}
          onClick={() => (menu ? setMenu(undefined) : open())}
        />
      </span>
      <ToolButton
        name={t("timeline.menu.reverse")}
        usage={t("timeline.help.reverse")}
        action="reverse"
        fold={3}
        icon={Rewind}
        pressed={reversed === "true"}
        isSwitch
        onClick={() => speed.turnAround()}
      />
      {freezes === "true" && (
        <ToolButton
          name={t("timeline.menu.freeze")}
          usage={t("timeline.help.freeze")}
          action="freeze"
          fold={2}
          icon={Snowflake}
          onClick={() => speed.freeze("insert")}
        />
      )}
      {menu && (
        <PopupMenu
          label={t("timeline.menu.speed")}
          x={menu.x}
          y={menu.y}
          groups={speedItems({
            editor,
            t,
            keyOf: (action) => {
              const combo = keybindings.keysFor(`timeline.${action}`)[0];
              return combo && formatCombo(combo, keybindings.platform);
            },
          })}
          onClose={close}
        />
      )}
    </div>
  );
}
