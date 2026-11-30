import { AlertTriangle, Check, ExternalLink } from "lucide-react";
import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { MoveManyFlow, type MoveManyRow } from "../cloud/move-many.ts";
import { blockerText, fileNameOf } from "../cloud/move-text.ts";
import { GITHUB_BILLING } from "../storage/links.ts";
import { formatSize } from "../transfer/transfer.ts";
import type { DialogRequest } from "../workbench/dialogs.ts";
import host from "./DialogHost.module.css";
import moveStyles from "./MoveDialog.module.css";
import styles from "./MoveManyDialog.module.css";
import { useWorkbench } from "./context.ts";

type MoveManyRequest = Extract<DialogRequest, { kind: "moveMany" }>;

const plain = { interpolation: { escapeValue: false } } as const;

/** Projects from how many on the dialog has a box to find one by its name. */
const FILTER_FROM = 12;

/** The refusals of starting one that this editor has words of; any other says its code. */
const OUTCOMES = new Set([
  "unavailable",
  "busy",
  "signedOut",
  "notInstalled",
  "nameTaken",
  "invalidName",
  "moving",
  "notLocal",
  "localBroken",
  "notAcknowledged",
  "blocked",
]);

/**
 * "把本机仓库里的项目搬到 GitHub" (the design of moving, 2.4): every project saved to a repository
 * here, a row each, chosen unless something keeps it back (then grey, saying what), with how many
 * archives and how large its large files are as counting finds them, one after another, and the
 * private repository it goes to, named after it; under them what the chosen ones come to, what
 * large files cost on GitHub, and the account's "I know". Started, the server moves them one at a
 * time in this order, and the start page shows each on its card.
 */
export function MoveManyDialog({ request }: { request: MoveManyRequest }) {
  const { t } = useTranslation();
  const { dialogs } = useWorkbench();
  const { flow, owner } = request;
  const snapshot = useSyncExternalStore(flow.subscribe, flow.getSnapshot);
  const dialog = useRef<HTMLDialogElement>(null);
  const [filter, setFilter] = useState("");

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  const { stage, rows, knows, asksKnows, failure, startingId } = snapshot;
  const starting = stage === "starting";
  const choosable = rows.filter(MoveManyFlow.choosable);
  const chosen = choosable.filter((row) => row.selected);
  const all = choosable.length > 0 && chosen.length === choosable.length;
  const some = chosen.length > 0 && !all;
  const totals = flow.totals;
  const counting = flow.counting;
  // Many projects: a box to find one by its name.
  const filtering = rows.length > FILTER_FROM;
  const needle = filter.trim().toLowerCase();
  const shown =
    filtering && needle !== ""
      ? rows.filter(
          (row) =>
            row.name.toLowerCase().includes(needle) || row.repo.toLowerCase().includes(needle),
        )
      : rows;
  const anyStarted = rows.some((row) => row.outcome === "started");
  const dismiss = () => {
    if (!starting) dialogs.answer(anyStarted);
  };
  const start = async () => {
    await flow.start();
    if (flow.getSnapshot().stage === "done") dialogs.answer(true);
  };
  const done = rows.filter((row) => row.outcome === "started").length;

  return (
    <dialog
      ref={dialog}
      className={`${host.wide} ${styles.dialog}`}
      aria-label={request.title}
      data-move-many={stage}
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) dismiss();
      }}
    >
      <form
        className={host.content}
        onSubmit={(event) => {
          event.preventDefault();
          void start();
        }}
      >
        <h2>{request.title}</h2>
        <p>{t("move.many.intro", { owner, ...plain })}</p>

        {stage === "loading" ? (
          <p className={styles.empty}>{t("move.many.loading")}</p>
        ) : stage === "failed" ? (
          <p className={moveStyles.problem} role="alert">
            {t("move.many.loadFailed")}{" "}
            <button type="button" className={moveStyles.link} onClick={() => void flow.open()}>
              {t("move.dialog.countAgain")}
            </button>
          </p>
        ) : rows.length === 0 ? (
          <p className={styles.empty}>{t("move.many.none")}</p>
        ) : (
          <>
            {filtering && (
              <input
                type="search"
                className={styles.filter}
                value={filter}
                placeholder={t("move.many.filter")}
                aria-label={t("move.many.filter")}
                onChange={(event) => setFilter(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") event.preventDefault();
                }}
              />
            )}
            <div className={styles.table} role="group" aria-label={t("move.many.listLabel")}>
              <div className={styles.head}>
                <label className={styles.check}>
                  <input
                    type="checkbox"
                    checked={all}
                    ref={(input) => {
                      if (input) input.indeterminate = some;
                    }}
                    disabled={starting || choosable.length === 0}
                    onChange={(event) => flow.setAll(event.target.checked)}
                    aria-label={t("move.many.selectAll")}
                    data-move-many-all=""
                  />
                </label>
                <span>{t("move.many.project")}</span>
                <span className={styles.repoHead}>{t("move.many.repository")}</span>
              </div>
              <ul className={styles.rows}>
                {shown.map((row) => (
                  <Row
                    key={row.id}
                    row={row}
                    owner={owner}
                    flow={flow}
                    disabled={starting}
                    now={startingId === row.id}
                  />
                ))}
              </ul>
            </div>
          </>
        )}

        {stage !== "loading" && stage !== "failed" && rows.length > 0 && (
          <div className={styles.summary} data-move-many-total="">
            <span className={styles.total}>
              {chosen.length === 0 && !anyStarted
                ? t("move.many.totalNone")
                : t(totals.lfsBytes > 0 ? "move.many.total" : "move.many.totalNoLfs", {
                    count: totals.count,
                    size: formatSize(totals.lfsBytes),
                  })}
              {!flow.counted && (
                <span className={styles.muted} data-move-many-counting="">
                  {t("move.many.stillCounting", { done: counting.done, count: counting.of })}
                </span>
              )}
            </span>
            {totals.lfsBytes > 0 && (
              <>
                <span className={moveStyles.cost}>
                  {t("storage.uploads.dialog.cost")}{" "}
                  <a href={GITHUB_BILLING} target="_blank" rel="noopener noreferrer">
                    {t("storage.uploads.dialog.seeQuota")}
                    <ExternalLink size={10} aria-hidden="true" />
                  </a>
                </span>
                <span className={moveStyles.cost}>{t("storage.uploads.notice.cost")}</span>
              </>
            )}
          </div>
        )}

        {asksKnows && (
          <label className={moveStyles.knows}>
            <input
              type="checkbox"
              checked={knows}
              disabled={starting}
              onChange={(event) => flow.setKnows(event.target.checked)}
            />
            {t("storage.uploads.dialog.acknowledge")}
          </label>
        )}

        {failure !== undefined && stage !== "failed" && (
          <p className={moveStyles.problem} role="alert">
            {t("move.failure.other", { code: failure })}
          </p>
        )}

        <div className={moveStyles.footer}>
          <span>
            {!flow.counted && stage === "ready"
              ? t("move.many.waitCounting")
              : t("move.many.footer")}
          </span>
          <div className={host.buttons}>
            <button type="button" onClick={dismiss} disabled={starting}>
              {t(anyStarted ? "dialog.close" : "dialog.cancel")}
            </button>
            {rows.length > 0 && stage !== "failed" && (
              <button
                type="submit"
                className={host.primary}
                disabled={!flow.canStart}
                data-move-many-start=""
              >
                {starting
                  ? t("move.many.starting", { done, count: done + flow.chosen.length })
                  : totals.bytes > 0
                    ? t(anyStarted ? "move.many.startRest" : "move.many.start", {
                        count: totals.count,
                        size: formatSize(totals.bytes),
                      })
                    : t(anyStarted ? "move.many.startRestBare" : "move.many.startBare", {
                        count: totals.count,
                      })}
              </button>
            )}
          </div>
        </div>
      </form>
    </dialog>
  );
}

function Row({
  row,
  owner,
  flow,
  disabled,
  now,
}: {
  readonly row: MoveManyRow;
  readonly owner: string;
  readonly flow: MoveManyFlow;
  readonly disabled: boolean;
  /** Being started now. */
  readonly now: boolean;
}) {
  const { t } = useTranslation();
  const choosable = MoveManyFlow.choosable(row);
  const blocked = row.blockers.length > 0;
  const started = row.outcome === "started";
  const failed = row.outcome !== undefined && !started && row.outcome !== "blocked";
  const file = (path: string) => ({ name: fileNameOf({ oid: "", size: 0, path }) });
  const facts = blocked
    ? undefined
    : row.counting === "counting"
      ? t("move.dialog.counting")
      : [
          t("move.many.archives", { count: row.plan?.commits ?? row.archives }),
          row.lfsCount > 0
            ? t("move.many.lfs", { count: row.lfsCount, size: formatSize(row.lfsBytes) })
            : t("move.many.lfsNone"),
        ].join(" · ");
  const nameId = `move-many-${row.id}`;
  return (
    <li
      className={styles.row}
      data-move-many-row={row.id}
      data-blocked={blocked || undefined}
      data-outcome={row.outcome}
      data-counting={row.counting}
      aria-busy={now || undefined}
    >
      <label className={styles.check}>
        <input
          type="checkbox"
          checked={row.selected || started}
          disabled={disabled || !choosable}
          onChange={(event) => flow.toggle(row.id, event.target.checked)}
          aria-labelledby={nameId}
        />
      </label>
      <span className={styles.project}>
        <span className={styles.name} id={nameId} title={row.name}>
          {row.name}
        </span>
        {blocked ? (
          <span className={styles.why} data-move-many-why="">
            <AlertTriangle size={12} aria-hidden="true" />
            {row.blockers.map((blocker) => blockerText(blocker, file, t)).join(" ")}
          </span>
        ) : (
          <span className={styles.facts}>{facts}</span>
        )}
      </span>
      <span className={styles.repo}>
        {blocked ? null : started ? (
          <span className={styles.started} data-move-many-started="">
            <Check size={13} strokeWidth={2.5} aria-hidden="true" />
            {t("move.many.started", { repo: `${owner}/${row.repo}`, ...plain })}
          </span>
        ) : (
          <>
            <span className={styles.repoField} data-problem={row.nameProblem}>
              <span className={styles.owner}>{owner} /</span>
              <input
                value={row.repo}
                title={`${owner}/${row.repo}`}
                disabled={disabled}
                spellCheck={false}
                autoComplete="off"
                aria-label={t("move.many.repoLabel", { name: row.name, ...plain })}
                aria-invalid={row.nameProblem !== undefined || undefined}
                onChange={(event) => flow.rename(row.id, event.target.value)}
                // Enter takes the name, and nothing else: only the button starts the moves.
                onKeyDown={(event) => {
                  if (event.key !== "Enter") return;
                  event.preventDefault();
                  event.currentTarget.blur();
                }}
              />
            </span>
            {row.nameProblem !== undefined && (
              <span className={styles.rowProblem} role="alert">
                {t(`move.many.name.${row.nameProblem}` as "move.many.name.nameTaken", {
                  other: row.sameAs ?? "",
                  ...plain,
                })}
              </span>
            )}
            {failed && row.nameProblem === undefined && (
              <span className={styles.rowProblem} role="alert">
                {t(
                  `move.many.outcome.${OUTCOMES.has(row.outcome ?? "") ? row.outcome : "other"}` as "move.many.outcome.other",
                  { code: row.outcome ?? "" },
                )}
              </span>
            )}
          </>
        )}
      </span>
    </li>
  );
}
