import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { copyText } from "../app/copy-text.ts";
import styles from "./LocalAi.module.css";
import { IconButton } from "../parts/Button.tsx";
import { Check, Copy } from "lucide-react";

/** What a copy came to, said for a moment after it. */
export function useCopy(text: string) {
  const [said, setSaid] = useState<"copied" | "copyFailed">();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async () => {
    const done = await copyText(text);
    setSaid(done ? "copied" : "copyFailed");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setSaid(undefined), 2000);
    return done;
  };
  return { said, copy };
}

/** One command, or a piece of a configuration, in a line of its own. */
export function Copyable({ text, label }: { readonly text: string; readonly label?: string }) {
  const { t } = useTranslation();
  const { said, copy } = useCopy(text);
  return (
    <div className={styles.code} data-testid="local-ai-copyable">
      {text.includes("\n") ? <pre>{text}</pre> : <code>{text}</code>}
      <IconButton
        label={said ? t(`localAi.guide.${said}`) : `${t("localAi.guide.copy")} ${label ?? text}`}
        size="small"
        className={styles.copy}
        onClick={() => void copy()}
      >
        {said === "copied" ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}
      </IconButton>
    </div>
  );
}
