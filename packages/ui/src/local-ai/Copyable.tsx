import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { copyText } from "../app/copy-text.ts";
import styles from "./LocalAi.module.css";

/** Something to copy: a command or a piece of a configuration, with its button. */
export function Copyable({ text, label }: { readonly text: string; readonly label?: string }) {
  const { t } = useTranslation();
  const [said, setSaid] = useState<string>();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async () => {
    const done = await copyText(text);
    setSaid(done ? t("localAi.guide.copied") : t("localAi.guide.copyFailed"));
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setSaid(undefined), 1500);
  };
  const isBlock = text.includes("\n");
  return (
    <div className={styles.code} data-testid="local-ai-copyable">
      {isBlock ? <pre>{text}</pre> : <code>{text}</code>}
      <button
        type="button"
        className={styles.copy}
        aria-label={`${t("localAi.guide.copy")} ${label ?? text}`}
        onClick={() => void copy()}
      >
        {said ?? t("localAi.guide.copy")}
      </button>
    </div>
  );
}
