import { Check, Circle, LoaderCircle } from "lucide-react";
import { useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { useProject, useSession, useWorkbench } from "./context.ts";
import styles from "./OpeningView.module.css";

/**
 * Opening a project, step by step: what this browser kept of it, then its folder; each ticked as it
 * is done. Over the editor until it is live; it shows only where that takes a moment (see the CSS),
 * as most openings are over at once.
 */
export function OpeningView() {
  const { opening, projectFolders } = useWorkbench();
  const { t } = useTranslation();
  const { store, key } = useSession();
  const project = useProject(store);
  const { key: opened, step } = useSyncExternalStore(opening.subscribe, opening.getSnapshot);
  if (key === undefined || opened !== key || step === undefined || step === "live" || !project)
    return null;
  const steps = projectFolders?.holds(key) ? (["log", "folder"] as const) : (["log"] as const);
  return (
    <div className={styles.page} role="status" aria-live="polite" data-opening={step}>
      <div className={styles.box}>
        <h2>{t("opening.title", { name: project.manifest.name })}</h2>
        <ol className={styles.steps}>
          {steps.map((id) => {
            const state = id === step ? "running" : id === "log" ? "done" : "waiting";
            const Icon = state === "done" ? Check : state === "running" ? LoaderCircle : Circle;
            return (
              <li key={id} data-step={id} data-state={state}>
                <Icon size={14} aria-hidden="true" className={styles[state]} />
                <span>{t(`opening.${id}`)}</span>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
