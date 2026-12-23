import {
  BetweenVerticalStart,
  Ellipsis,
  Link,
  ListChecks,
  Replace,
  Rewind,
  Snowflake,
  Unlink,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useRef, useState, useSyncExternalStore, type ComponentType } from "react";
import { useTranslation } from "react-i18next";
import { useWorkbench } from "../app/context.ts";
import { PopupMenu, type MenuItem } from "../parts/Menu.tsx";
import { formatCombo } from "../workbench/keys.ts";
import type { TimelineAction } from "./actions.ts";
import type { TimelineEditor } from "./editor.ts";
import { ToolButton } from "./ToolButton.tsx";
import styles from "./TimelinePanel.module.css";

/**
 * The tools that a narrow toolbar has no room for. How wide the toolbar is decides alone which, in
 * its styles, and not what is selected: so nothing moves under the pointer as clips are chosen. The
 * menu has those that are out of sight when it opens.
 */
export function MoreTools({ editor }: { editor: TimelineEditor }) {
  const { t } = useTranslation();
  const { keybindings } = useWorkbench();
  const { overwriting, inserting, multiSelecting } = useSyncExternalStore(
    editor.subscribe,
    editor.getSnapshot,
  );
  const holder = useRef<HTMLSpanElement>(null);
  const [menu, setMenu] = useState<{
    readonly x: number;
    readonly y: number;
    readonly folded: ReadonlySet<string>;
  }>();

  const open = () => {
    const box = holder.current?.getBoundingClientRect();
    const all = holder.current?.closest('[role="toolbar"]')?.querySelectorAll("[data-fold]") ?? [];
    const folded = [...all].filter((tool) => getComputedStyle(tool).display === "none");
    if (!box) return;
    setMenu({
      x: box.left,
      y: box.bottom + 2,
      folded: new Set(folded.map((tool) => tool.getAttribute("data-action") ?? "")),
    });
  };
  const item = (
    action: TimelineAction,
    label: string,
    Icon: ComponentType<{ size?: number }>,
    run: () => void,
    how: Pick<MenuItem, "checked" | "disabled"> = {},
  ): MenuItem => {
    const combo = keybindings.keysFor(`timeline.${action}`)[0];
    return {
      id: action,
      label,
      icon: <Icon size={15} />,
      ...(combo && { shortcut: formatCombo(combo, keybindings.platform) }),
      ...how,
      run,
    };
  };
  const { speed, linkAction } = editor;
  const groups = [
    [
      item(
        "toggleOverwriting",
        t("timeline.overwriting"),
        Replace,
        () => editor.toggleOverwriting(),
        {
          checked: overwriting,
        },
      ),
      item(
        "toggleInserting",
        t("timeline.inserting"),
        BetweenVerticalStart,
        () => editor.toggleInserting(),
        {
          checked: inserting,
        },
      ),
      item(
        "toggleMultiSelecting",
        t("timeline.multiSelecting"),
        ListChecks,
        () => editor.toggleMultiSelecting(),
        {
          checked: multiSelecting,
        },
      ),
    ],
    [
      item(
        "toggleLink",
        t(linkAction ? `timeline.${linkAction}` : "timeline.action.toggleLink"),
        linkAction === "linkSound" || linkAction === "link" ? Unlink : Link,
        () => editor.toggleLink(),
        { disabled: linkAction === undefined },
      ),
      item("reverse", t("timeline.menu.reverse"), Rewind, () => speed.turnAround(), {
        checked: speed.reversed,
      }),
      item("freeze", t("timeline.menu.freeze"), Snowflake, () => speed.freeze("insert")),
    ],
    [
      item("zoomOut", t("timeline.action.zoomOut"), ZoomOut, () => editor.zoomOut()),
      item("zoomIn", t("timeline.action.zoomIn"), ZoomIn, () => editor.zoomIn()),
    ],
  ];

  return (
    <span
      ref={holder}
      className={styles.moreTools}
      // Keeps the focus where it is, or the open menu would close first and open again.
      onMouseDown={(event) => {
        if (menu) event.preventDefault();
      }}
    >
      <ToolButton
        name={t("timeline.moreTools")}
        usage={t("timeline.help.moreTools")}
        icon={Ellipsis}
        onClick={() => (menu ? setMenu(undefined) : open())}
      />
      {menu && (
        <PopupMenu
          label={t("timeline.moreTools")}
          x={menu.x}
          y={menu.y}
          groups={groups
            .map((group) => group.filter(({ id }) => menu.folded.has(id)))
            .filter((group) => group.length > 0)}
          onClose={() => {
            setMenu(undefined);
            holder.current?.querySelector("button")?.focus({ preventScroll: true });
          }}
        />
      )}
    </span>
  );
}
