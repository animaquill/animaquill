import { Import, Sparkles, SquarePlus } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "../parts/Button.tsx";
import { useProject, useSession, useWorkbench } from "../app/context.ts";
import styles from "./EmptyProject.module.css";

/**
 * What to do first, where the picture will be: there as long as the project has nothing in it, and
 * gone with the first thing that comes in, wherever it comes from.
 */
export function EmptyProject() {
  const workbench = useWorkbench();
  const { timeline, media, layout } = workbench;
  const { t } = useTranslation();
  const { store } = useSession();
  const state = useProject(store);
  const isEmpty =
    state !== undefined &&
    [state.assets, state.scenes, state.sounds].every(
      (things) => Object.keys(things ?? {}).length === 0,
    ) &&
    Object.values(state.timelines).every(({ clips }) => Object.keys(clips ?? {}).length === 0);
  if (!isEmpty) return null;
  const addFiles = async () => {
    // What people brought is what they want to see: on the timeline, one after the other.
    for (const asset of await media.pickFiles()) timeline.addAsset(asset);
  };
  return (
    <div className={styles.empty} role="group" aria-label={t("preview.empty.label")}>
      {/* It only goes to the box of the chat: what sets AI to work is there. */}
      <Button
        kind="primary"
        size="large"
        icon={<Sparkles size={16} aria-hidden="true" />}
        onClick={() => layout.openPanel("chat", { focus: true })}
      >
        {t("preview.empty.ai")}
      </Button>
      <Button
        size="large"
        icon={<Import size={16} aria-hidden="true" />}
        onClick={() => void addFiles()}
      >
        {t("preview.empty.import")}
      </Button>
      <Button
        size="large"
        icon={<SquarePlus size={16} aria-hidden="true" />}
        onClick={() => timeline.createScene()}
      >
        {t("preview.empty.scene")}
      </Button>
    </div>
  );
}
