import {
  CircleCheck,
  CircleX,
  FileCode,
  LoaderCircle,
  Sparkles,
  TriangleAlert,
} from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { useWorkbench } from "../app/context.ts";
import { fileTitle } from "../code/file-title.ts";
import { fixing } from "../chat/inline/asks.ts";
import { PopupMenu } from "../parts/Menu.tsx";
import { fixProblems, withAi } from "../workbench/ai-menu.ts";
import { canGoTo, type ListedProblem } from "./list.ts";
import styles from "./ProblemsPanel.module.css";

/**
 * Goes by file, like the list is sorted, those with errors first: what stops something is not to be
 * looked for under what is only worth a look. What is about no file is a group of its own.
 */
function byFile(problems: readonly ListedProblem[]) {
  const groups = new Map<string | undefined, ListedProblem[]>();
  for (const problem of problems) {
    const group = groups.get(problem.file);
    if (group) group.push(problem);
    else groups.set(problem.file, [problem]);
  }
  const hasError = (listed: readonly ListedProblem[]) =>
    listed.some(({ severity }) => severity === "error");
  return [...groups].toSorted(([, a], [, b]) => Number(hasError(b)) - Number(hasError(a)));
}

interface RowMenu {
  readonly x: number;
  readonly y: number;
  readonly problem: ListedProblem;
}

/** Asks AI to fix problems, or says that it is at it. */
function Fix({ problems, all }: { problems: readonly ListedProblem[]; all?: boolean }) {
  const workbench = useWorkbench();
  const { t } = useTranslation();
  const { asks } = useSyncExternalStore(workbench.asks.subscribe, workbench.asks.getSnapshot);
  const going = fixing(asks);
  const busy = problems.every(({ id }) => going.has(id));
  return (
    <button
      type="button"
      className={all ? undefined : `${styles.action} ${styles.fix}`}
      data-fix-all={all ? "" : undefined}
      aria-disabled={busy || undefined}
      onClick={() => fixProblems(workbench, problems)}
    >
      {busy ? (
        <LoaderCircle size={12} aria-hidden className={styles.spin} />
      ) : (
        <Sparkles size={12} aria-hidden />
      )}
      {t(busy ? "chat.inline.fixing" : all ? "chat.inline.fixAll" : "chat.inline.fix")}
    </button>
  );
}

function Row({
  problem,
  group,
  onMenu,
}: {
  problem: ListedProblem;
  /** What it stands under: not said once more in the row. */
  group: string | undefined;
  onMenu: (menu: RowMenu) => void;
}) {
  const workbench = useWorkbench();
  const { t } = useTranslation();
  const { severity, text, line, column, place, origin, action } = problem;
  const Icon = severity === "error" ? CircleX : TriangleAlert;
  const where = line === undefined ? place : t("problems.position", { line, column: column ?? 1 });
  return (
    <li
      className={styles.item}
      data-problem={problem.id}
      onContextMenu={(event) => {
        event.preventDefault();
        onMenu({ x: event.clientX, y: event.clientY, problem });
      }}
    >
      <button
        type="button"
        className={styles.row}
        disabled={!canGoTo(problem)}
        data-severity={severity}
        onClick={() => workbench.goToProblem(problem)}
      >
        <Icon size={14} className={styles.icon} />
        <span className={styles.text}>{text}</span>
        {problem.problem?.affectsOutput && (
          <span className={styles.output} title={t("problems.affectsOutputHint")}>
            {t("problems.affectsOutput")}
          </span>
        )}
        {origin !== group && <span className={styles.origin}>{origin}</span>}
        {where !== undefined && <span className={styles.where}>{where}</span>}
      </button>
      {action && (
        <button type="button" className={styles.action} onClick={action.run}>
          {action.label}
        </button>
      )}
      <Fix problems={[problem]} />
    </li>
  );
}

export function ProblemsPanel() {
  const workbench = useWorkbench();
  const { problems } = workbench;
  const { t } = useTranslation();
  const [menu, setMenu] = useState<RowMenu>();
  const snapshot = useSyncExternalStore(problems.subscribe, problems.getSnapshot);
  const { imported } = snapshot;

  if (snapshot.problems.length === 0) {
    return (
      <div className={styles.none}>
        <CircleCheck size={16} />
        {t("problems.none")}
      </div>
    );
  }

  return (
    <div className={styles.panel}>
      {(imported || snapshot.problems.length > 1) && (
        <div className={styles.toolbar}>
          {snapshot.problems.length > 1 && <Fix problems={snapshot.problems} all />}
          {imported && (
            <button type="button" onClick={() => problems.clearImport()}>
              {t("problems.clearImport")}
            </button>
          )}
        </div>
      )}
      <ul className={styles.groups} aria-label={t("panel.problems.title")}>
        {byFile(snapshot.problems).map(([file, listed]) => {
          const title =
            file === undefined ? undefined : fileTitle(workbench.session.store?.getState(), file);
          return (
            <li key={file ?? ""}>
              <div className={styles.file} title={file}>
                <FileCode size={14} />
                <span>{title?.name ?? t("problems.noFile")}</span>
                {title?.file !== undefined && <span className={styles.part}>{title.file}</span>}
                <span className={styles.count}>{listed.length}</span>
              </div>
              <ul>
                {listed.map((problem) => (
                  <Row key={problem.id} problem={problem} group={title?.name} onMenu={setMenu} />
                ))}
              </ul>
            </li>
          );
        })}
      </ul>
      {menu && (
        <PopupMenu
          label={menu.problem.text}
          x={menu.x}
          y={menu.y}
          groups={withAi(workbench, { kind: "problems", problems: [menu.problem] }, [])}
          onClose={() => setMenu(undefined)}
        />
      )}
    </div>
  );
}
