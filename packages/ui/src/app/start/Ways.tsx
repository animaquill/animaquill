import { Captions, Download, File, FolderInput, FolderOpen, type LucideIcon } from "lucide-react";
import { useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { formatCombo } from "../../workbench/keys.ts";
import { useWorkbench } from "../context.ts";
import styles from "./Ways.module.css";

/**
 * The other ways to begin: a new project, one opened from a folder, or where the browser cannot
 * write folders, a copy of one brought into it; a script or a voice; or a zip file kept before.
 */
export type Way = "new" | "openFolder" | "import" | "script" | "backup";

export function Ways({ compact, onWay }: { compact: boolean; onWay: (way: Way) => void }) {
  const { canFolders, keybindings } = useWorkbench();
  const { t } = useTranslation();
  useSyncExternalStore(keybindings.subscribe, keybindings.getSnapshot);
  const opens = keybindings.keysFor("project.openFolder")[0];
  const way = (kind: Way, Icon: LucideIcon, title: string, combo?: string) => (
    <button type="button" data-new={kind} onClick={() => onWay(kind)}>
      <Icon size={17} aria-hidden="true" />
      <span>{title}</span>
      {combo && <kbd aria-hidden="true">{formatCombo(combo, keybindings.platform)}</kbd>}
    </button>
  );
  return (
    <section
      className={styles.ways}
      data-compact={compact || undefined}
      aria-label={t("start.ways.label")}
    >
      {way("new", File, t("start.ways.new"))}
      {canFolders
        ? way("openFolder", FolderOpen, t("start.ways.open"), opens)
        : way("import", FolderInput, t("start.ways.importHere"))}
      {way("script", Captions, t("start.ways.script"))}
      {way("backup", Download, t("start.ways.backup"))}
    </section>
  );
}
