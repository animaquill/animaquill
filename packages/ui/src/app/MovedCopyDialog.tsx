import type { MovedCopyFile, MovedCopyProblem } from "@animaquill/host";
import { AlertTriangle, Copy } from "lucide-react";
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
import { copyText } from "./copy-text.ts";

type MovedCopyRequest = Extract<DialogRequest, { kind: "movedCopy" }>;

const plain = { interpolation: { escapeValue: false } } as const;

/** The problems this editor knows the words of; any other says its code. */
const PROBLEMS = new Set([
  "copyUnreadable",
  "changedNow",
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
  "copyChanged",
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
  const refs = check?.refs ?? [];
  const more = check ? check.filesCount - files.length : 0;
  // Two kinds: what only this copy has, which goes with it; what is nowhere already.
  const lost = files.filter((file) => file.state !== "missing" && file.state !== "bad");
  const nowhere = files.filter((file) => file.state === "missing" || file.state === "bad");
  const sizeOf = (list: readonly { readonly size: number }[]) =>
    formatSize(list.reduce((sum, each) => sum + each.size, 0));
  const pushTo = `${check?.target.url ?? ""}.git`;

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
              : t(
                  lost.length + refs.length > 0
                    ? "move.copy.dialog.messageSome"
                    : "move.copy.dialog.message",
                  {
                    dir: check.dir,
                    size: formatSize(check.bytes),
                    repo,
                    // Looked just now, as the dialog opened or people asked again.
                    when: momentText(check.checkedAt, check.checkedAt, t),
                    ...plain,
                  },
                )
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
                      { repo, reason: problem.reason ?? "", ...plain },
                    )}
                  </p>
                  {problem.code === "pushedHere" && check && (
                    <Command text={`git -C "${check.path}" push ${pushTo} main:from-local-copy`} />
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {!kept && lost.length + refs.length > 0 && (
          <div className={styles.lost} role="note" data-copy-files={lost.length + refs.length}>
            <p className={styles.lostText}>
              <AlertTriangle size={14} aria-hidden="true" />
              <span>
                {t(
                  lost.length > 0 ? "move.copy.dialog.onlyHere" : "move.copy.dialog.onlyHereRefs",
                  { count: lost.length, size: sizeOf(lost), refs: refs.length },
                )}
              </span>
            </p>
            <ul className={styles.files}>
              {lost.map((file) => (
                <FileRow key={file.oid} file={file} name={request.file(file).name} />
              ))}
              {refs.map((ref) => (
                <li key={ref.name} className={styles.file} data-copy-ref={ref.name} title={ref.sha}>
                  <span className={styles.fileName}>{refName(ref.name)}</span>
                  <span className={styles.fileSize}>{ref.sha.slice(0, 7)}</span>
                  <span className={styles.fileWhy}>
                    {t(
                      ref.name.startsWith("refs/tags/")
                        ? "move.copy.state.tag"
                        : "move.copy.state.branch",
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {!kept && nowhere.length > 0 && (
          <div className={styles.nowhere} role="note" data-copy-nowhere={nowhere.length}>
            <p className={styles.nowhereText}>
              {t("move.copy.dialog.nowhere", { count: nowhere.length, size: sizeOf(nowhere) })}
            </p>
            <ul className={styles.files}>
              {nowhere.map((file) => (
                <FileRow key={file.oid} file={file} name={request.file(file).name} />
              ))}
            </ul>
          </div>
        )}

        {!kept && more > 0 && (
          <p className={styles.more}>{t("move.copy.dialog.more", { count: more })}</p>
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

/** A branch or a tag as people name it: without `refs/heads/` or `refs/tags/`. */
const refName = (name: string) => name.replace(/^refs\/(heads|tags)\//, "");

/** A command to copy, as the clone command is. */
function Command({ text }: { readonly text: string }) {
  const { t } = useTranslation();
  const { notifications } = useWorkbench();
  return (
    <span className={styles.command} data-copy-command="">
      <code>{text}</code>
      <button
        type="button"
        className={styles.copy}
        aria-label={t("move.copy.dialog.copyCommand")}
        title={t("move.copy.dialog.copyCommand")}
        onClick={() =>
          void copyText(text).then((done) =>
            notifications.push(
              t(done ? "settings.localServer.copied" : "settings.localServer.copyFailed"),
            ),
          )
        }
      >
        <Copy size={13} aria-hidden="true" />
      </button>
    </span>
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
    case "copyUnreadable":
      return t("move.copy.problem.copyUnreadable", { reason: problem.reason ?? "", ...plain });
    case "changedNow":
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
