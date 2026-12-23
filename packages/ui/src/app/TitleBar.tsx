import { ChevronDown, Menu as MenuIcon, Redo2, Search, Settings, Undo2 } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { IconButton } from "../parts/Button.tsx";
import { Logo } from "../parts/Logo.tsx";
import { Menu, PopupMenu, type MenuItem } from "../parts/Menu.tsx";
import { Segmented } from "../parts/Segmented.tsx";
import { TrialStatus } from "../properties/TrialStatus.tsx";
import { formatCombo } from "../workbench/keys.ts";
import { layouts as presets } from "../workbench/layouts.ts";
import { useLayout, useProject, useSession, useWorkbench } from "./context.ts";
import { KeepStatus } from "./KeepStatus.tsx";
import styles from "./TitleBar.module.css";
import type { MenuAction } from "../workbench/actions.ts";
import { nestMenu } from "./nest-menu.ts";
import type { TFunction } from "i18next";
import { ExportButton } from "../export/ExportButton.tsx";
import { percentOf } from "../export/job-text.ts";

const MENUS = ["file", "edit", "view", "timeline", "help"] as const;

/** A menu item with what it would do right now: "撤销：移动片段". */
const withDetail = (t: TFunction, title: string, detail: string | undefined) =>
  detail === undefined
    ? title
    : t("edit.next", { title, next: detail, interpolation: { escapeValue: false } });

/** Undo and redo, which say what they are for and go grey when there is nothing to take back. */
function History({ shortcutOf }: { readonly shortcutOf: (id: string) => string | undefined }) {
  const { actions, trials, operations, undo, latest, voice } = useWorkbench();
  const { t } = useTranslation();
  useSyncExternalStore(trials.subscribe, trials.getSnapshot);
  // What comes next is named after the list of what happened, which is a moment behind the project.
  useSyncExternalStore(operations.subscribe, operations.getSnapshot);
  useSyncExternalStore(undo.subscribe, undo.getSnapshot);
  useSyncExternalStore(latest.subscribe, latest.getSnapshot);
  useSyncExternalStore(voice.subscribe, () => voice.undoesFirst);
  return [
    { id: "edit.undo", Icon: Undo2 },
    { id: "edit.redo", Icon: Redo2 },
  ].map(({ id, Icon }) => {
    const action = actions.get(id);
    if (!action) return null;
    return (
      <IconButton
        key={id}
        label={action.title(t)}
        usage={action.detail?.(t) ?? ""}
        shortcut={shortcutOf(id)}
        disabled={action.enabled?.() === false}
        onClick={() => actions.perform(action, "menu")}
      >
        <Icon size={16} aria-hidden />
      </IconButton>
    );
  });
}

export function TitleBar() {
  const workbench = useWorkbench();
  const { keybindings, chat } = workbench;
  const { layout, layouts } = useLayout();
  const { store } = useSession();
  const project = useProject(store);
  const { t } = useTranslation();
  useSyncExternalStore(keybindings.subscribe, keybindings.getSnapshot);

  // The menus in one, where the window is too narrow for them side by side.
  const [compact, setCompact] = useState<{ readonly x: number; readonly y: number }>();
  const name = project?.manifest.name;
  // "●" while the chat has something people have not seen, such as an answer that came meanwhile.
  const attention = useSyncExternalStore(
    workbench.attention.subscribe,
    workbench.attention.getSnapshot,
  );
  const isAiAtWork = useSyncExternalStore(chat.subscribe, () => chat.runningCount > 0);
  // How far an export is, which people see in the tab while they work in another one.
  const job = useSyncExternalStore(workbench.videos.subscribe, workbench.videos.getSnapshot);
  const percent = job && percentOf(job);
  useEffect(() => {
    const title = name ? `${name} - AnimaQuill` : "AnimaQuill";
    const progress = percent === undefined ? "" : `${percent}% · `;
    document.title = `${attention ? "● " : ""}${progress}${title}`;
  }, [name, attention, percent]);

  const shortcutOf = (id: string) => {
    const combo = keybindings.keysFor(id)[0];
    return combo ? formatCombo(combo, keybindings.platform) : undefined;
  };

  const itemOf = (action: MenuAction): MenuItem => {
    const shortcut = shortcutOf(action.id);
    return {
      id: action.id,
      label: withDetail(t, (action.menu.title ?? action.title)(t), action.detail?.(t)),
      ...(action.ticked?.() && { ticked: t("menu.opened") }),
      run: () => workbench.actions.perform(action, "menu"),
      disabled: action.enabled?.() === false,
      ...(action.selected ? { selected: action.selected() } : {}),
      ...(shortcut ? { shortcut } : {}),
    };
  };
  const menuOf = (menu: string) => nestMenu(workbench.actions.menu(menu), itemOf, t);
  /** The same where the menu is in one already, which menus go no further than: all in a row. */
  const flatMenuOf = (menu: string) =>
    workbench.actions.menu(menu).map((group) => group.map(itemOf));
  const paletteShortcut = shortcutOf("view.commandPalette");
  const settingsShortcut = shortcutOf("settings.open");
  const layoutName = layouts.find((choice) => choice.id === layout)?.title(t) ?? "";
  const isPreset = presets.some(({ id }) => id === layout);

  return (
    <header className={styles.bar}>
      <div className={styles.brand} data-title-part="">
        <Logo lit={isAiAtWork} {...(store && { label: "AnimaQuill" })} />
        {!store && (
          <>
            <span className={styles.brandName}>AnimaQuill</span>
            <small className={styles.version}>{workbench.version}</small>
          </>
        )}
      </div>
      <div className={styles.menus}>
        {MENUS.map((menu) => (
          <Menu key={menu} label={t(`menu.${menu}`)} groups={() => menuOf(menu)} />
        ))}
      </div>
      <button
        type="button"
        className={styles.compact}
        aria-label={t("menu.all")}
        title={t("menu.all")}
        aria-haspopup="menu"
        aria-expanded={compact !== undefined}
        onClick={(event) => {
          if (compact) return setCompact(undefined);
          const box = event.currentTarget.getBoundingClientRect();
          setCompact({ x: box.left, y: box.bottom + 2 });
        }}
      >
        <MenuIcon size={16} />
      </button>
      {compact && (
        <PopupMenu
          label={t("menu.all")}
          x={compact.x}
          y={compact.y}
          groups={[
            MENUS.map((menu) => ({
              id: menu,
              label: t(`menu.${menu}`),
              run: () => {},
              items: flatMenuOf(menu),
            })),
          ]}
          onClose={() => setCompact(undefined)}
        />
      )}
      {store && (
        <div className={styles.history}>
          <History shortcutOf={shortcutOf} />
        </div>
      )}
      {store && (
        <div className={styles.middle} data-custom={isPreset ? undefined : ""}>
          <Segmented
            label={t("layout.choose")}
            bare
            passing
            className={styles.layouts}
            value={layout}
            options={presets.map((preset) => ({ id: preset.id, label: preset.title(t) }))}
            onChange={(id) => workbench.layout.switchLayout(id)}
          />
          {/* People's own layouts, and what can be done with the one that is there. */}
          <Menu
            label={t("layout.current", { name: layoutName })}
            triggerClassName={styles.layoutButton}
            trigger={
              <>
                <span className={styles.layoutName}>{layoutName}</span>
                <ChevronDown size={13} aria-hidden />
              </>
            }
            groups={() => menuOf("layout")}
          />
        </div>
      )}
      <div className={styles.end}>
        <KeepStatus />
        {store && <TrialStatus />}
        <IconButton
          label={t("palette.title")}
          shortcut={paletteShortcut}
          {...(paletteShortcut ? { "aria-keyshortcuts": paletteShortcut } : {})}
          onClick={() => workbench.palette.toggle()}
        >
          <Search size={16} aria-hidden />
        </IconButton>
        <IconButton
          label={t("settings.title")}
          shortcut={settingsShortcut}
          {...(settingsShortcut ? { "aria-keyshortcuts": settingsShortcut } : {})}
          data-testid="title-settings"
          onClick={() => workbench.openSettings()}
        >
          <Settings size={16} aria-hidden />
        </IconButton>
        {store && <ExportButton shortcut={shortcutOf("project.exportVideo")} />}
      </div>
    </header>
  );
}
