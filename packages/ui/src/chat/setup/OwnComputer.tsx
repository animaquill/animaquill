import { Trans, useTranslation } from "react-i18next";
import { useWorkbench } from "../../app/context.ts";
import { Copyable } from "../../local-ai/Copyable.tsx";
import { systemHere } from "../../local-ai/guide.ts";
import type { FailureReason } from "../failure.ts";
import { RUN_HERE, allowCommand } from "./own-computer.ts";
import styles from "./setup.module.css";

/** Where Node.js is to be had, which the editor needs on people's own computer. */
const NODE_URL = "https://nodejs.org/zh-cn/download";

/** How to run the editor on people's own computer, for those who never typed a command. */
export function RunHere() {
  const { t } = useTranslation();
  return (
    <div className={styles.command} data-testid="ai-run-here">
      <span className={styles.note}>
        <Trans
          t={t}
          i18nKey="ai.setup.runHere"
          components={{
            node: <a className={styles.link} href={NODE_URL} target="_blank" rel="noreferrer" />,
          }}
        />
      </span>
      <Copyable text={RUN_HERE} />
    </div>
  );
}

/**
 * What to run on this computer against a failure that a command helps with: one that lets this page
 * talk to the program with the models, or the editor itself where only that can reach the service.
 * Nothing for any other failure.
 */
export function CommandFor(props: { readonly reason: FailureReason; readonly kind: string }) {
  const { ai } = useWorkbench();
  const { t } = useTranslation();
  const { reason, kind } = props;
  if (reason === "blocked") return <RunHere />;
  // It ran before: people know how.
  if (reason === "stopped") return <Copyable text={RUN_HERE} />;
  // From this computer's own editor every program on it can be reached, as long as it runs.
  if (reason !== "local" || ai.reaches) return null;
  const system = systemHere();
  const command = allowCommand(kind, system, location.origin);
  if (command === undefined) return null;
  return (
    <div className={styles.command}>
      <Copyable text={command} />
      <span className={styles.note}>
        {t(kind === "ollama" ? `ai.setup.ollamaAgain.${system}` : "ai.setup.inTerminal")}
      </span>
    </div>
  );
}
