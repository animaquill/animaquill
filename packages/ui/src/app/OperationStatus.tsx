import { History } from "lucide-react";
import { useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import type { Operation } from "../workbench/operations.ts";
import { useWorkbench } from "./context.ts";
import { Bubble } from "./Bubble.tsx";
import { operationText } from "./operation-text.ts";
import { toolName } from "../workbench/tool-activity.ts";
import styles from "./OperationStatus.module.css";
import { Tip } from "./Tip.tsx";

const when = new Intl.DateTimeFormat("zh-CN", { timeStyle: "medium" });
const clock = new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit" });

/** What can be done with one operation from the list, or why nothing can. */
interface Choice {
  readonly label?: string;
  /** What it says at once comes in the list; what takes a moment says so itself. */
  readonly run?: () => string | undefined | Promise<void>;
  readonly why?: string;
  /** It could be done before: the button is there, grey, and says why. */
  readonly off?: boolean;
}

/**
 * The last thing that changed the project, in a few words, and the way to what happened before:
 * a list of the latest operations, with who did them and when, where people take back what they
 * did here up to a step, an AI task or a batch of files as a whole, and do again what they took
 * back last. Each window lists what it can take back.
 */
export function OperationStatus() {
  const workbench = useWorkbench();
  const { operations } = workbench;
  const { t } = useTranslation();
  const list = useSyncExternalStore(operations.subscribe, operations.getSnapshot);
  const [anchor, setAnchor] = useState<DOMRect>();
  const [message, setMessage] = useState<string>();
  const listElement = useRef<HTMLOListElement>(null);
  // Re-rendered as AI tools on this computer change the project, which names their operations.
  useSyncExternalStore(workbench.tools.subscribe, workbench.tools.getSnapshot);
  // And as what can be taken back changes, also in other windows.
  useSyncExternalStore(workbench.undo.subscribe, workbench.undo.getSnapshot);
  const toolOf = (operation: Operation) => {
    const batch = operation.source === "ai" ? workbench.tools.batchOf(operation.origin) : undefined;
    if (batch) {
      const { startedAt: from, updatedAt: to } = batch;
      return { from, to, name: toolName(t, batch.client), count: batch.changes.length };
    }
    // A batch from before the page was loaded, as it was kept.
    const { tool, from = operation.time, time: to, count } = operation;
    return tool === undefined ? undefined : { from, to, name: tool, count };
  };
  const nameOf = (operation: Operation) => operationText(t, operation, toolOf(operation));
  const [last] = list;
  const text = last ? nameOf(last) : t("operations.none");
  const redoable = operations.redoable;

  const choiceOf = (operation: Operation): Choice => {
    switch (operation.source) {
      case "other":
        return { why: t("operations.why.other") };
      case "ai":
      case "folder": {
        if (operation.origin === undefined) return { why: t("operations.why.originGone") };
        const { direction, whyNot } = workbench.undo.stateOf(operation.origin);
        const label = direction === "redo" ? t("operations.redoThis") : t("operations.undoThis");
        if (whyNot) return { label, off: true, why: t(`operations.why.${whyNot}`) };
        if (direction) return { label, run: () => workbench.undoOperation(operation, direction) };
        return { why: t("operations.why.originGone") };
      }
      case "you":
        if (operation.undone) {
          return operation === redoable
            ? { label: t("operations.redo"), run: () => workbench.redoLast() }
            : { why: t("operations.why.redoFirst") };
        }
        return operations.canUndoTo(operation)
          ? { label: t("operations.undoTo"), run: () => workbench.undoTo(operation) }
          : { why: t("operations.why.gone") };
    }
  };

  return (
    <>
      <Tip name={t("operations.label")} usage={t("operations.usage")}>
        <button
          type="button"
          className={styles.status}
          aria-haspopup="dialog"
          aria-label={`${t("operations.label")}：${text}`}
          onClick={(event) => {
            setMessage(undefined);
            setAnchor(event.currentTarget.getBoundingClientRect());
          }}
        >
          <History size={12} />
          <span className={styles.text}>{text}</span>
        </button>
      </Tip>
      {anchor && (
        <Bubble anchor={anchor} title={t("operations.title")} onClose={() => setAnchor(undefined)}>
          {list.length === 0 ? (
            <p className={styles.empty}>{t("operations.none")}</p>
          ) : (
            <ol
              ref={listElement}
              className={styles.list}
              aria-label={t("operations.listLabel")}
              tabIndex={-1}
            >
              {list.map((operation) => {
                const choice = choiceOf(operation);
                const name = nameOf(operation);
                const tool = toolOf(operation);
                return (
                  <li
                    key={operation.id}
                    className={styles.item}
                    aria-label={name}
                    data-undone={operation.undone || undefined}
                  >
                    <span className={styles.name}>{name}</span>
                    <span className={styles.about}>
                      <span className={styles.source} data-source={operation.source}>
                        {tool ? t("localAi.source") : t(`operations.source.${operation.source}`)}
                      </span>
                      {tool ? (
                        <time dateTime={new Date(tool.from).toISOString()}>
                          {clock.format(tool.from) === clock.format(tool.to)
                            ? clock.format(tool.from)
                            : `${clock.format(tool.from)}–${clock.format(tool.to)}`}
                        </time>
                      ) : (
                        <time dateTime={new Date(operation.time).toISOString()}>
                          {when.format(operation.time)}
                        </time>
                      )}
                      {operation.undone && <span>{t("operations.undone")}</span>}
                    </span>
                    {choice.off ? (
                      <Tip name={choice.why ?? ""} usage="">
                        <button type="button" className={styles.action} aria-disabled="true">
                          {choice.label}
                        </button>
                      </Tip>
                    ) : choice.run ? (
                      <button
                        type="button"
                        className={styles.action}
                        onClick={() => {
                          const said = choice.run?.();
                          setMessage(typeof said === "string" ? said : undefined);
                          // Its button goes with what it did: the keys stay in the list, for Escape.
                          requestAnimationFrame(() => {
                            if (!listElement.current?.contains(document.activeElement)) {
                              listElement.current?.focus({ preventScroll: true });
                            }
                          });
                        }}
                      >
                        {choice.label}
                      </button>
                    ) : (
                      <span className={styles.why}>{choice.why}</span>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
          {message !== undefined && (
            <p className={styles.message} role="status">
              {message}
            </p>
          )}
        </Bubble>
      )}
    </>
  );
}
