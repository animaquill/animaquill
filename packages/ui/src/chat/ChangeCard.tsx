import type { ChatEntry, ToolEntry } from "@animaquill/agent";
import { aiTask } from "@animaquill/core";
import { Check, CircleAlert, TriangleAlert } from "lucide-react";
import { useState, useSyncExternalStore, useMemo } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { useWorkbench } from "../app/context.ts";
import styles from "./card.module.css";
import {
  checkWords,
  othersOfTurn,
  problemsLeft,
  problemsOfTurn,
  summaryOf,
  type OtherRow,
} from "./summary.ts";
import { fieldName, rowWords } from "./change-line.ts";
import { useDetails } from "./ChangeDetailView.tsx";
import type { Say } from "./toolSummary.ts";
import { Button } from "../parts/Button.tsx";
import { Tip } from "../parts/Tip.tsx";
import { ChangeRows, opens } from "./ChangeRows.tsx";
import { tallyOf } from "./change-rows.ts";

/** The tools before these, which read, for the count of changes of an earlier conversation. */
const OLD_READ_TOOLS = new Set([
  "project_overview",
  "timeline_read",
  "selection_read",
  "file_read",
]);
const SHOWN_SAID = 3;
const SHOWN_FIELDS = 3;
/** How many objects the line of what others changed names. */
const SHOWN_OTHERS = 3;

/**
 * What a task did to the project, in one card under its answer: how many places, "对比" that opens
 * every row to before and after, taking all of it back (or doing it again), the first thing AI said
 * of it, each object with where it is, what people or others changed meanwhile and whether AI kept
 * it, and how the problems changed.
 */
export function ChangeCard({
  task,
  entries,
  running,
}: {
  readonly task: string;
  readonly entries: readonly ChatEntry[];
  readonly running: boolean;
}) {
  const workbench = useWorkbench();
  const { chat } = workbench;
  const { t } = useTranslation();
  const [compare, setCompare] = useState(false);
  const summary = useMemo(() => summaryOf(entries), [entries]);
  // What can be taken back changes with the project, and with what other windows did.
  useSyncExternalStore(workbench.undo.subscribe, workbench.undo.getSnapshot);
  const origin = aiTask(task);
  const rows = workbench.changes.rowsOf(origin, summary.changes);
  const details = useDetails(origin, rows);
  const tally = tallyOf(rows);
  const results = entries.filter((entry): entry is ToolEntry => entry.role === "tool");
  // Earlier conversations had tools that said nothing of what they changed: those count calls.
  const count = summary.told
    ? tally.count
    : results.filter(
        (result) => result.ok && !result.name.startsWith("aq_") && !OLD_READ_TOOLS.has(result.name),
      ).length;
  const state = running ? undefined : workbench.undoStateOf(origin, rows);
  const undo = state?.direction;
  const whyNot = state?.whyNot;
  const others = othersOfTurn(entries);
  const problems = problemsOfTurn(entries);
  const checked = checkWords(problems.check);
  const moreProblems = problemsLeft(problems);
  const problemsChanged = moreProblems !== 0;
  const good = moreProblems <= 0 && (checked?.good ?? true);
  const hasOthers = others.mine.length > 0 || others.elsewhere.length > 0;
  if (running || (count === 0 && !undo && !hasOthers && !problemsChanged)) return null;
  const shown = undo !== undefined || (whyNot !== undefined && count > 0);
  const isUndone = summary.told ? tally.undone : undo === "redo";
  const comparable = rows.some((row) =>
    opens(row, rowWords(t, row, undefined), details.get(row.key)),
  );
  // What AI said each batch does: the first under the title, the rest in "对比"; where nothing
  // compares (no undo log here), up to three under the title as before, the rest below them.
  const head = summary.said.slice(0, comparable ? 1 : SHOWN_SAID);
  const moreSaid = summary.said.slice(head.length);
  const undoName = undo === "redo" ? t("chat.redoTask") : t("chat.undoTask");
  return (
    <div className={styles.card} data-testid="chat-card" data-undone={isUndone || undefined}>
      <div className={styles.head}>
        <span className={styles.title}>
          {count === 0
            ? t("chat.card.noChanges")
            : isUndone
              ? t("chat.card.undone", { count })
              : t("chat.changes", { count })}
        </span>
        {comparable && (
          <Button
            kind="bare"
            size="small"
            pressed={compare}
            className={styles.headButton}
            data-testid="chat-card-compare"
            onClick={() => setCompare(!compare)}
          >
            {t("chat.card.compare")}
          </Button>
        )}
        {shown && (
          <Tip name={undoName} usage={undo === "redo" || whyNot ? "" : t("chat.card.undoTitle")}>
            <Button
              kind="bare"
              size="small"
              className={styles.headButton}
              data-testid="chat-card-undo"
              // What cannot go back here stays in its place, grey, its reason on a line of the card.
              aria-disabled={whyNot ? "true" : undefined}
              aria-describedby={whyNot ? `${task}-why-not` : undefined}
              onClick={() => {
                if (!whyNot) void (undo === "redo" ? chat.redoTask(task) : chat.undoTask(task));
              }}
            >
              {undoName}
            </Button>
          </Tip>
        )}
      </div>
      {shown && whyNot && (
        <p className={styles.whyNot} id={`${task}-why-not`} data-testid="chat-card-why-not">
          {t(`chat.card.whyNot.${whyNot}`)}
        </p>
      )}
      {summary.told &&
        head.map((sentence, index) => (
          <p key={index} className={styles.said} data-testid="chat-card-said">
            {sentence}
          </p>
        ))}
      {summary.told && rows.length + moreSaid.length > 0 && (
        <ChangeRows
          origin={origin}
          rows={rows}
          said={compare || !comparable ? moreSaid : []}
          allOpen={compare}
        />
      )}
      {others.mine.length > 0 && <OthersLine rows={others.mine} mine />}
      {others.elsewhere.length > 0 && <OthersLine rows={others.elsewhere} mine={false} />}
      {(problemsChanged || checked) && (
        <div className={styles.foot} data-testid="chat-card-problems" data-good={good || undefined}>
          {good ? (
            <Check size={12} aria-hidden className={styles.ok} />
          ) : (
            <CircleAlert size={12} aria-hidden className={styles.attention} />
          )}
          <span className={styles.grow}>
            {[
              ...(problemsChanged
                ? [
                    moreProblems > 0
                      ? t("chat.card.problemsMore", { count: moreProblems })
                      : t("chat.card.problemsLess", { count: -moreProblems }),
                  ]
                : []),
              ...(checked ? [t(`chat.card.${checked.key}` as never, checked.values as never)] : []),
            ].join(" · ")}
          </span>
          <button
            type="button"
            className={styles.link}
            onClick={() => workbench.layout.openPanel("problems")}
          >
            {t("chat.card.openProblems")}
          </button>
        </div>
      )}
    </div>
  );
}

/** What people (or others) changed while the task ran, in one line that opens to the list. */
function OthersLine({
  rows,
  mine,
}: {
  readonly rows: readonly OtherRow[];
  readonly mine: boolean;
}) {
  const { t } = useTranslation();
  const say = t as unknown as Say;
  const [open, setOpen] = useState(false);
  const over = rows.filter((row) => row.overwritten);
  const listed = (over.length > 0 && mine ? over : rows).slice(0, SHOWN_OTHERS);
  const list = listed.map((row) => otherText(say, row)).join("、");
  const more = rows.length > SHOWN_OTHERS ? "…" : "";
  // All of it by one other conversation of the chat: that one, by its name.
  const by = rows[0]?.change.by;
  const oneBy = by !== undefined && rows.every((row) => row.change.by?.id === by.id);
  const line = !mine
    ? oneBy
      ? t("chat.card.elsewhereBy", {
          count: rows.length,
          list: list + more,
          name: by.name,
          interpolation: { escapeValue: false },
        })
      : t("chat.card.elsewhere", { count: rows.length, list: list + more })
    : over.length > 0
      ? t("chat.card.mineOverwritten", { count: rows.length, over: over.length, list: list + more })
      : t("chat.card.mine", { count: rows.length, list: list + more });
  return (
    <div className={styles.others} data-testid="chat-card-others">
      <button
        type="button"
        className={styles.othersHead}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <TriangleAlert size={12} aria-hidden="true" className={styles.warn} />
        <span>{line}</span>
      </button>
      {open && (
        <ul>
          {rows.map((row) => (
            <li key={row.key}>
              {otherText(say, row)}
              {row.change.removed && t("chat.card.removedMark")}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** An object others changed, and which of its fields: "片段「标题」 位置". */
function otherText(say: Say, row: OtherRow): string {
  const { kind, id, name, fields } = row.change;
  const what = `${say(`chat.kinds.${kind}`)}${name ? `「${name}」` : ` ${id}`}`;
  const named = fields
    .slice(0, SHOWN_FIELDS)
    .map((path) =>
      fieldName(say as unknown as TFunction, path, { change: { kind, id }, state: undefined }),
    );
  return named.length > 0 ? `${what} ${named.join("、")}` : what;
}
