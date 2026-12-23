import type { TaskOutcome } from "@animaquill/agent";
import { ChevronRight, CircleAlert } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useWorkbench } from "../../app/context.ts";
import { failureText, isAbroad } from "../failure.ts";
import { useChatUi } from "../ui.ts";
import styles from "./turn.module.css";
import { CommandFor } from "../setup/OwnComputer.tsx";

/**
 * A turn that failed: a card with a red mark, one sentence of what went wrong and the way out of that very
 * kind on buttons, what the service said folded away. Only the newest turn has buttons. Tried again
 * after it changed something, the buttons become, in their place, taking that back first or going
 * on from it.
 */
export function FailureCard({
  outcome,
  task,
  latest,
  changed,
  pictures,
}: {
  readonly outcome: TaskOutcome & { readonly end: "failed" };
  readonly task: string;
  readonly latest: boolean;
  /** How many places the task changed so far, which trying again goes on from. */
  readonly changed: number;
  /** The message had pictures, which the service may not have taken. */
  readonly pictures: boolean;
}) {
  const workbench = useWorkbench();
  const { ai, chat } = workbench;
  const ui = useChatUi();
  const { t } = useTranslation();
  useSyncExternalStore(ai.subscribe, ai.getSnapshot);
  // Another tab has the conversation: here it is only to read.
  const elsewhere = useSyncExternalStore(chat.subscribe, () => chat.getSnapshot().elsewhere);
  // Trying again after the task changed something asks first: take that back, or keep it.
  const [asking, setAsking] = useState(false);
  const first = useRef<HTMLButtonElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const backToRetry = useRef(false);
  useEffect(() => {
    if (asking) first.current?.focus();
    else if (backToRetry.current) {
      backToRetry.current = false;
      card.current?.querySelector<HTMLElement>('[data-testid="chat-failure-retry"]')?.focus();
    }
  }, [asking]);
  const service = useSyncExternalStore(chat.subscribe, () => chat.modelNow()?.service);
  const { advice, detail, reason } = failureText(t, outcome.failure, service);
  const retry = () => {
    if (changed > 0 && chat.undoState(task) === "undo") setAsking(true);
    else void chat.retry();
  };
  const settings = () =>
    workbench.openSettings({ group: "models", depth: 2, service: service?.id });
  const button = (id: string, label: string, run: () => void, main?: "primary" | "start") => (
    <button key={id} type="button" className={main && styles[main]} data-testid={id} onClick={run}>
      {label}
    </button>
  );
  const retryButton = (main: boolean) =>
    button("chat-failure-retry", t("chat.failure.retry"), retry, main ? "start" : undefined);
  /** The same, once a command people run has put things right. */
  const againButton = () => button("chat-failure-retry", t("chat.failure.again"), retry, "start");
  const otherModel = (main: boolean) =>
    button(
      "chat-failure-model",
      t("chat.failure.otherModel"),
      () => ui.openModels(),
      main ? "primary" : undefined,
    );
  const actions = (): readonly ReactNode[] => {
    switch (reason) {
      case "contextFull":
        // Too long for its model even with room made: a new conversation goes on from its summary.
        return [button("chat-fresh", t("chat.failure.fresh"), () => chat.continueFresh(), "start")];
      case "key":
        return [
          button("chat-failure-key", t("chat.failure.key"), settings, "primary"),
          retryButton(false),
        ];
      case "unseen":
        // It could not be read, and most often that is the key: seeing to it comes first, but where
        // the service may be out of reach as such.
        if (isAbroad(service))
          return [
            retryButton(true),
            button("chat-failure-key", t("chat.failure.checkKey"), settings),
          ];
        return [
          button("chat-failure-key", t("chat.failure.checkKey"), settings, "primary"),
          retryButton(false),
        ];
      case "offline":
        return [retryButton(true)];
      case "stopped":
      case "proxy":
        return [againButton()];
      case "local":
        return [againButton(), otherModel(false)];
      case "blocked":
        return [
          otherModel(true),
          button("chat-failure-address", t("chat.failure.checkAddress"), settings),
        ];
      case "notApi":
        return [
          button("chat-failure-address", t("chat.failure.checkAddress"), settings, "primary"),
          retryButton(false),
        ];
      case "notFound":
      case "quota":
        return [otherModel(true), retryButton(false)];
      case "rate":
      case "server":
      case "network":
      case "cut":
        return [retryButton(true), otherModel(false)];
      default:
        return [
          retryButton(true),
          otherModel(false),
          // What a service says of pictures it does not take is no failure of its own kind.
          ...(pictures
            ? [
                button(
                  "chat-resend-without-pictures",
                  t("chat.failure.withoutPictures"),
                  () => void chat.resendWithoutPictures(),
                ),
              ]
            : []),
        ];
    }
  };
  return (
    <div
      className={styles.failure}
      role="alert"
      data-testid="chat-failure"
      ref={card}
      data-kind={reason}
    >
      <p className={styles.failureText}>
        <CircleAlert size={14} aria-hidden className={styles.failureIcon} />
        <span>{advice}</span>
      </p>
      {latest && service && <CommandFor reason={reason} kind={service.kind} />}
      {latest &&
        !elsewhere &&
        (asking ? (
          <div className={styles.failureActions} role="group" data-testid="chat-retry-confirm">
            <button
              ref={first}
              type="button"
              className={styles.start}
              onClick={() => {
                setAsking(false);
                void chat.undoTask(task).then(() => chat.retry());
              }}
            >
              {t("chat.failure.undoThenRetry", { count: changed })}
            </button>
            <button
              type="button"
              onClick={() => {
                setAsking(false);
                void chat.retry();
              }}
            >
              {t("chat.failure.retryOn")}
            </button>
            <button
              type="button"
              className={styles.ghost}
              onClick={() => {
                backToRetry.current = true;
                setAsking(false);
              }}
            >
              {t("chat.failure.cancel")}
            </button>
          </div>
        ) : (
          <div className={styles.failureActions}>{actions()}</div>
        ))}
      {detail && (
        <details className={styles.failureDetail}>
          <summary>
            {t("chat.failure.details")}
            <ChevronRight size={11} aria-hidden className={styles.failureChevron} />
          </summary>
          <p>{detail}</p>
        </details>
      )}
    </div>
  );
}
