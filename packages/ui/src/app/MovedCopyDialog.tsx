import type { MovedCopyFile, MovedCopyProblem } from "@animaquill/host";
import { AlertTriangle } from "lucide-react";
import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { momentText, pathList } from "../cloud/repository-text.ts";
import { formatSize } from "../transfer/transfer.ts";
import type { DialogRequest } from "../workbench/dialogs.ts";
import host from "./DialogHost.module.css";
import moveStyles from "./MoveDialog.module.css";
import styles from "./MovedCopyDialog.module.css";
import { useWorkbench } from "./context.ts";

type MovedCopyRequest = Extract<DialogRequest, { kind: "movedCopy" }>;

const plain = { interpolation: { escapeValue: false } } as const;

/** The problems this editor knows the words of; any other says its code. */
const PROBLEMS = new Set([
  "pushedHere",
  "notOnGitHub",
  "objectsMissing",
  "inUseMissing",
  "unreadable",
  "githubUnusable",
]);
const FAILURES = new Set([
  "unavailable",
  "busy",
  "removed",
  "linkChanged",
  "notMoved",
  "signedOut",
]);

/**
 * "删掉搬之前的本机仓库？" (the design of moving, 3.7): the folder on the server and how large it is,
 * that the project is all on GitHub as the server just found, and what of the copy GitHub does not
 * have, each file by what the project calls it, with why, as it is lost with the copy. Where
 * anything of the project is not on GitHub, it says what, and what helps, and there is nothing to
 * take away: only to look again.
 */
export function MovedCopyDialog({ request }: { request: MovedCopyRequest }) {
  const { t } = useTranslation();
  const { dialogs } = useWorkbench();
  const { flow } = request;
  const snapshot = useSyncExternalStore(flow.subscribe, flow.getSnapshot);
  const dialog = useRef<HTMLDialogElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    // What cannot be undone is not the first thing a key does.
    cancelButton.current?.focus();
    return () => element?.close();
  }, []);

  const { stage, check, failure } = snapshot;
  const removing = stage === "removing";
  const checking = stage === "checking";
  const problems = check?.problems ?? [];
  const kept = problems.length > 0;
  const dismiss = () => {
    if (!removing) dialogs.answer(stage === "removed");
  };
  const remove = async () => {
    if ((await flow.remove()) !== undefined) dialogs.answer(true);
  };
  const repo = check?.target.fullName ?? "";
  const files = check?.files ?? [];
  const more = check ? check.filesCount - files.length : 0;

  return (
    <dialog
      ref={dialog}
      className={host.wide}
      aria-label={request.title}
      data-copy-stage={stage}
      data-copy-kept={kept || undefined}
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
          void remove();
        }}
      >
        <h2>{request.title}</h2>
        <p data-copy-message="">
          {check
            ? kept
              ? t("move.copy.dialog.messageKept", {
                  dir: check.dir,
                  size: formatSize(check.bytes),
                  ...plain,
                })
              : t("move.copy.dialog.message", {
                  dir: check.dir,
                  size: formatSize(check.bytes),
                  repo,
                  // Looked just now, as the dialog opened or people asked again.
                  when: momentText(check.checkedAt, check.checkedAt, t),
                  ...plain,
                })
            : checking
              ? t("move.copy.dialog.checking")
              : t("move.copy.dialog.checkFailed")}
        </p>

        {kept && (
          <div className={moveStyles.blockers} role="alert" data-copy-problems="">
            {problems.map((problem) => (
              <div
                key={problem.code}
                className={moveStyles.blocked}
                data-copy-problem={problem.code}
              >
                <AlertTriangle size={14} aria-hidden="true" />
                <div>
                  <p className={moveStyles.blockedText}>
                    {problemText(problem, repo, request.file, t)}
                  </p>
                  <p className={moveStyles.blockedFix}>
                    {t(
                      `move.copy.fix.${PROBLEMS.has(problem.code) ? problem.code : "other"}` as "move.copy.fix.other",
                      { repo, ...plain },
                    )}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}

        {!kept && files.length > 0 && (
          <div className={styles.lost} role="note" data-copy-files={check?.filesCount}>
            <p className={styles.lostText}>
              <AlertTriangle size={14} aria-hidden="true" />
              <span>
                {t("move.copy.dialog.onlyHere", {
                  count: check?.filesCount ?? files.length,
                  size: formatSize(check?.filesBytes ?? 0),
                })}
              </span>
            </p>
            <ul className={styles.files}>
              {files.map((file) => (
                <FileRow key={file.oid} file={file} name={request.file(file).name} />
              ))}
            </ul>
            {more > 0 && (
              <p className={styles.more}>{t("move.copy.dialog.more", { count: more })}</p>
            )}
          </div>
        )}

        {failure !== undefined && (
          <p className={moveStyles.problem} role="alert" data-copy-failure={failure}>
            {t(
              `move.copy.failure.${FAILURES.has(failure) ? failure : "other"}` as "move.copy.failure.other",
              { code: failure },
            )}
          </p>
        )}

        <div className={host.buttons}>
          {(kept || stage === "failed") && (
            <button type="button" onClick={() => void flow.check()} disabled={removing}>
              {t("move.copy.dialog.checkAgain")}
            </button>
          )}
          <button type="button" ref={cancelButton} onClick={dismiss} disabled={removing}>
            {t(kept || stage === "failed" ? "dialog.close" : "dialog.cancel")}
          </button>
          {!kept && stage !== "failed" && (
            <button type="submit" className={host.danger} disabled={!flow.canRemove}>
              {removing
                ? t("move.copy.dialog.removing")
                : check
                  ? t("move.copy.dialog.confirm", { size: formatSize(check.bytes) })
                  : t("move.copy.dialog.confirmBare")}
            </button>
          )}
        </div>
      </form>
    </dialog>
  );
}

function FileRow({ file, name }: { readonly file: MovedCopyFile; readonly name: string }) {
  const { t } = useTranslation();
  const state = ["tooLarge", "notMoved", "bad", "missing"].includes(file.state)
    ? file.state
    : "notMoved";
  return (
    <li className={styles.file} data-copy-file={file.state} title={file.path ?? file.oid}>
      <span className={styles.fileName}>{name}</span>
      <span className={styles.fileSize}>{formatSize(file.size)}</span>
      <span className={styles.fileWhy}>
        {t(`move.copy.state.${state}` as "move.copy.state.notMoved")}
      </span>
    </li>
  );
}

function problemText(
  problem: MovedCopyProblem,
  repo: string,
  file: MovedCopyRequest["file"],
  t: TFunction,
): string {
  const names = (problem.files ?? []).map((each) => `「${file(each).name}」`);
  switch (problem.code) {
    case "pushedHere":
    case "notOnGitHub":
    case "unreadable":
    case "githubUnusable":
      return t(`move.copy.problem.${problem.code as "pushedHere"}`, { repo, ...plain });
    case "objectsMissing":
    case "inUseMissing":
      return t(`move.copy.problem.${problem.code as "objectsMissing"}`, {
        files: pathList(names),
        count: names.length,
        repo,
        ...plain,
      });
    default:
      return t("move.copy.problem.other", { code: problem.code, ...plain });
  }
}
