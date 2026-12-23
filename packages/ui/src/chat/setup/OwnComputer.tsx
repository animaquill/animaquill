import { useTranslation } from "react-i18next";
import { useWorkbench } from "../../app/context.ts";
import { Copyable } from "../../local-ai/Copyable.tsx";
import { systemHere } from "../../local-ai/guide.ts";
import type { FailureReason } from "../failure.ts";
import { RUN_HERE, allowCommand } from "./own-computer.ts";
import styles from "./setup.module.css";

/**
 * What to run on this computer against a failure that a command helps with: one that lets this page
 * talk to the program with the models, or the editor itself where only that can reach the service.
 * Nothing for any other failure.
 */
export function CommandFor(props: { readonly reason: FailureReason; readonly kind: string }) {
  const { ai } = useWorkbench();
  const { t } = useTranslation();
  const { reason, kind } = props;
  if (reason === "blocked" || reason === "stopped") return <Copyable text={RUN_HERE} />;
  // From this computer's own editor every program on it can be reached, as long as it runs.
  if (reason !== "local" || ai.reaches) return null;
  const command = allowCommand(kind, systemHere(), location.origin);
  if (command === undefined) return null;
  return (
    <div className={styles.command}>
      <Copyable text={command} />
      {kind === "ollama" && <span className={styles.note}>{t("ai.setup.ollamaAgain")}</span>}
    </div>
  );
}
