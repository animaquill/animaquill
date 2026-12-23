import { ChevronRight, History } from "lucide-react";
import { useId, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { ChangeRows } from "../chat/ChangeRows.tsx";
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
  readonly run?: () => string | undefined | Promise<string | undefined>;
  readonly why?: string;
  /** It could be done before: the button is there, grey, and says why. */
  readonly off?: boolean;
}

/**
 * The last thing that changed the project, in a few words, and the way to what happened before:
 * a list of the latest operations, with who did them and when, where people take back what they
 * did here up to a step, an AI task or a batch of files as a whole, and do again what they took
 * back last. What AI changed opens to its places, each of which goes back on its own. Each window
 * lists what it can take back.
 */
export function OperationStatus() {
  const workbench = useWorkbench();
  const { operations } = workbench;
  const { t } = useTranslation();
  const list = useSyncExternalStore(operations.subscribe, operations.getSnapshot);
  const [anchor, setAnchor] = useState<DOMRect>();
  const [message, setMessage] = useState<string>();
  const [open, setOpen] = useState<number>();
  const openId = useId();
  const listElement = useRef<HTMLOListElement>(null);
  // Re-rendered as AI tools on this computer change the project, which names their operations.
  useSyncExternalStore(workbench.tools.subscribe, workbench.tools.getSnapshot);
  // And as what can be taken back changes, also in other windows.
  useSyncExternalStore(workbench.undo.subscribe, workbench.undo.getSnapshot);
  // One number for what AI changed, wherever it is said, which follows what went back of it.
  const countOf = ({ origin, count }: Operation) =>
    (origin === undefined ? undefined : workbench.changes.tallyOf(origin)?.count) ?? count;
  const isUndone = ({ origin, undone }: Operation) =>
    (origin === undefined ? undefined : workbench.changes.tallyOf(origin)?.undone) ?? undone;
  const toolOf = (operation: Operation) => {
    const batch = operation.source === "ai" ? workbench.tools.batchOf(operation.origin) : undefined;
    if (batch) {
      const { startedAt: from, updatedAt: to } = batch;
      return { from, to, name: toolName(t, batch.client), count: countOf(operation) };
    }
    // A batch from before the page was loaded, as it was kept.
    const { tool, from = operation.time, time: to } = operation;
    return tool === undefined ? undefined : { from, to, name: tool, count: countOf(operation) };
  };
  const nameOf = (operation: Operation) =>
    operationText(
      t,
      operation.source === "ai" ? { ...operation, count: countOf(operation) } : operation,
      toolOf(operation),
    );
  const say = (said: string | undefined) => {
    setMessage(said);
    // Its button goes with what it did: the keys stay in the list, for Escape.
    requestAnimationFrame(() => {
      if (!listElement.current?.contains(document.activeElement)) {
        listElement.current?.focus({ preventScroll: true });
      }
    });
  };
  const [last] = list;
  const text = !last
    ? t("operations.none")
    : isUndone(last)
      ? t("operations.lastUndone", { text: nameOf(last), interpolation: { escapeValue: false } })
      : nameOf(last);
  const redoable = operations.redoable;

  const choiceOf = (operation: Operation): Choice => {
    switch (operation.source) {
      case "other":
        return { why: t("operations.why.other") };
      case "ai":
      case "folder": {
        if (operation.origin === undefined) return { why: t("operations.why.originGone") };
        const { direction, whyNot } = workbench.undoStateOf(operation.origin);
        const label = direction === "redo" ? t("operations.redoThis") : t("operations.undoThis");
        if (whyNot) return { label, off: true, why: t(`operations.why.${whyNot}`) };
        if (direction) {
          const run = async () => {
            await workbench.undoOperation(operation, direction);
            return undefined;
          };
          return { label, run };
        }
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
          <span className={styles.text}>
            {last && !isUndone(last) && `${t("operations.label")} · `}
            {text}
          </span>
        </button>
      </Tip>
      {anchor && (
        <Bubble
          anchor={anchor}
          title={t("operations.title")}
          className={styles.bubble}
          onClose={() => setAnchor(undefined)}
        >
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
                const { origin } = operation;
                const rows =
                  operation.source === "ai" && origin !== undefined
                    ? workbench.changes.rowsOf(origin)
                    : [];
                const isOpen = open === operation.id && rows.length > 0;
                return (
                  <li
                    key={operation.id}
                    className={styles.item}
                    aria-label={name}
                    data-undone={isUndone(operation) || undefined}
                  >
                    {rows.length > 0 ? (
                      <button
                        type="button"
                        className={styles.opener}
                        aria-expanded={isOpen}
                        aria-controls={isOpen ? `${openId}-${operation.id}` : undefined}
                        aria-label={`${t("operations.details")}：${name}`}
                        title={name}
                        onClick={() => setOpen(isOpen ? undefined : operation.id)}
                      >
                        <ChevronRight size={12} className={styles.twisty} aria-hidden />
                        <span className={styles.name}>{name}</span>
                      </button>
                    ) : (
                      <span className={styles.name} title={name}>
                        {name}
                      </span>
                    )}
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
                      {isUndone(operation) && <span>{t("operations.undone")}</span>}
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
                          if (said instanceof Promise) void said.then(say);
                          else say(said);
                        }}
                      >
                        {choice.label}
                      </button>
                    ) : (
                      <span className={styles.why}>{choice.why}</span>
                    )}
                    {isOpen && origin !== undefined && (
                      <div className={styles.details} id={`${openId}-${operation.id}`}>
                        <ChangeRows origin={origin} rows={rows} />
                      </div>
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
