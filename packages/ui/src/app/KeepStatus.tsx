import { useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { useSession, useWorkbench } from "./context.ts";
import styles from "./KeepStatus.module.css";
import { PlaceIcon } from "./PlaceIcon.tsx";
import { Tip } from "./Tip.tsx";

/**
 * That the open project is only in this browser, for as long as it is so, with the way out right
 * there: into a folder, or where the browser cannot write folders, a copy to download.
 */
export function KeepStatus() {
  const workbench = useWorkbench();
  const { store } = useSession();
  const { t } = useTranslation();
  const { projectFolders, persistence } = workbench;
  // The project can become a folder while it is open.
  useSyncExternalStore(
    projectFolders?.subscribe ?? noSubscription,
    projectFolders?.getSnapshot ?? nothing,
  );
  if (!store || !workbench.isOnlyHere) return null;
  const way = t(projectFolders ? "keep.toFolder" : "keep.download");
  const about = projectFolders
    ? t("keep.about")
    : t(persistence?.clearsWhenIdle ? "keep.aboutSafari" : "keep.aboutNoFolders");
  return (
    <Tip name={t("keep.onlyHere")} usage={about}>
      <button
        type="button"
        className={styles.keep}
        data-testid="keep-status"
        data-keep=""
        aria-label={t("keep.label", { way })}
        // Right in the click: the browser asks for a folder only then.
        onClick={() => void workbench.keepOpenProject()}
      >
        <PlaceIcon place="browser" size={13} />
        <span className={styles.where}>{t("keep.onlyHere")}</span>
        <span className={styles.way}>{way}</span>
      </button>
    </Tip>
  );
}

const noSubscription = () => () => {};
const nothing = () => undefined;
