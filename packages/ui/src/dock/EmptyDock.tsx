import { useTranslation } from "react-i18next";
import { useWorkbench } from "../app/context.ts";
import { Button } from "../parts/Button.tsx";
import { Empty } from "../parts/Empty.tsx";
import styles from "./EmptyDock.module.css";

/** Closing every tab is allowed, so the way back has to be right there. */
export function EmptyDock() {
  const workbench = useWorkbench();
  const { t } = useTranslation();
  return (
    <div className={styles.empty}>
      <Empty
        actions={
          <Button kind="primary" onClick={() => workbench.layout.resetLayout()}>
            {t("dock.restore")}
          </Button>
        }
      >
        {t("dock.empty")}
      </Empty>
    </div>
  );
}
