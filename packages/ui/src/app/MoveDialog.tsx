import { AlertTriangle, ExternalLink } from "lucide-react";
import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import type { MoveBlocker } from "@animaquill/host";
import { blockerText } from "../cloud/move-text.ts";
import { GITHUB_BILLING } from "../storage/links.ts";
import { formatSize } from "../transfer/transfer.ts";
import type { DialogRequest } from "../workbench/dialogs.ts";
import host from "./DialogHost.module.css";
import styles from "./MoveDialog.module.css";
import repositoryStyles from "./RepositoryDialog.module.css";
import { RepositoryFields } from "./RepositoryFields.tsx";
import { useWorkbench } from "./context.ts";

type MoveRequest = Extract<DialogRequest, { kind: "move" }>;

const plain = { interpolation: { escapeValue: false } } as const;

/**
 * "搬到 GitHub" (the design of moving to GitHub, 2.2): where on GitHub, what goes (the archives, the
 * repository, the large files, as counting found them, with what the large files cost), what stays
 * behind, and what keeps it from moving where something does, all of it, each with what helps. The move
 * goes on in the background once people start it: the dialog closes, and editing goes on.
 */
export function MoveDialog({ request }: { request: MoveRequest }) {
  const { t } = useTranslation();
  const { dialogs } = useWorkbench();
  const { flow, installApp } = request;
  const snapshot = useSyncExternalStore(flow.subscribe, flow.getSnapshot);
  const picked = useSyncExternalStore(flow.picker.subscribe, flow.picker.getSnapshot);
  const dialog = useRef<HTMLDialogElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    nameInput.current?.focus();
    nameInput.current?.select();
    return () => element?.close();
  }, []);

  const { stage, status, blockers, knows, asksKnows, failure } = snapshot;
  const plan = status?.plan;
  const working = stage === "starting";
  const counting = stage === "counting";
  // Everything that keeps it back at once, each with what helps: not one after another.
  const blocked = blockers.length > 0;
  const { notInstalled } = picked;
  const answer = (started: boolean) => dialogs.answer(started);
  const dismiss = () => {
    if (!working) answer(false);
  };
  const start = async () => {
    if (await flow.start()) answer(true);
  };
  const lfs = plan?.lfs;
  // What goes, all of it: the history and the large files.
  const total = plan === undefined ? 0 : plan.gitBytes + plan.lfs.bytes;
  const hasArchives = plan === undefined || plan.head !== undefined;
  const historyOnly = lfs?.tooLargeHistory ?? [];

  return (
    <dialog
      ref={dialog}
      className={host.wide}
      aria-label={request.title}
      data-move-stage={stage}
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
        <p>{t("move.dialog.intro")}</p>
        {request.replacing && (
          <p className={styles.replacing}>
            {t("move.dialog.replacing", { repo: request.replacing, ...plain })}
          </p>
        )}

        {blocked ? (
          <div className={styles.blockers} role="alert">
            {blockers.map((each) => (
              <Blocked
                key={each.code}
                blocker={each}
                file={request.file}
                {...(request.reveal && { reveal: request.reveal })}
                {...(request.showArchive && { showArchive: request.showArchive })}
                close={() => answer(false)}
              />
            ))}
          </div>
        ) : notInstalled ? (
          <div className={repositoryStyles.install} role="status">
            <p className={repositoryStyles.strong}>{t("repository.notInstalled")}</p>
            <p>{t("repository.installAdvice")}</p>
            {installApp && (
              <button type="button" className={repositoryStyles.installButton} onClick={installApp}>
                {t("repository.install")}
              </button>
            )}
          </div>
        ) : (
          <>
            <RepositoryFields picker={flow.picker} nameInput={nameInput} purpose="move" />

            <dl className={styles.facts} aria-busy={counting} data-move-facts="">
              {stage === "failed" ? (
                <div className={styles.fact}>
                  <dt />
                  <dd className={styles.problem} role="alert">
                    {t("move.dialog.countFailed", {
                      why: t(
                        failure === "signedOut"
                          ? "move.dialog.whySignedOut"
                          : failure === "localBroken"
                            ? "move.dialog.whyBroken"
                            : "move.dialog.whyUnavailable",
                      ),
                    })}{" "}
                    <button type="button" className={styles.link} onClick={() => void flow.count()}>
                      {t("move.dialog.countAgain")}
                    </button>
                  </dd>
                </div>
              ) : !hasArchives ? (
                <div className={styles.fact}>
                  <dt>{t("move.dialog.history")}</dt>
                  <dd>{t("move.dialog.noArchive")}</dd>
                </div>
              ) : (
                <>
                  <div className={styles.fact}>
                    <dt>{t("move.dialog.history")}</dt>
                    <dd data-move-fact="history">
                      {plan
                        ? t("move.dialog.historyValue", { count: plan.commits })
                        : t("move.dialog.counting")}
                    </dd>
                  </div>
                  <div className={styles.fact}>
                    <dt>{t("move.dialog.git")}</dt>
                    <dd data-move-fact="git">
                      {plan
                        ? t("move.dialog.gitValue", { size: formatSize(plan.gitBytes) })
                        : t("move.dialog.counting")}
                    </dd>
                  </div>
                  <div className={styles.fact}>
                    <dt>{t("move.dialog.lfs")}</dt>
                    <dd data-move-fact="lfs">
                      {!lfs
                        ? t("move.dialog.counting")
                        : lfs.count === 0
                          ? t("move.dialog.lfsNone")
                          : t("move.dialog.lfsValue", {
                              count: lfs.count,
                              size: formatSize(lfs.bytes),
                            })}
                      {lfs && lfs.count > 0 && (
                        <>
                          <span className={styles.cost}>
                            {t("storage.uploads.dialog.cost")}{" "}
                            <a href={GITHUB_BILLING} target="_blank" rel="noopener noreferrer">
                              {t("storage.uploads.dialog.seeQuota")}
                              <ExternalLink size={10} aria-hidden="true" />
                            </a>
                          </span>
                          <span className={styles.cost}>{t("storage.uploads.notice.cost")}</span>
                        </>
                      )}
                      {lfs && lfs.missing > 0 && (
                        <span className={styles.cost}>
                          {t("move.dialog.missing", { count: lfs.missing })}
                        </span>
                      )}
                    </dd>
                  </div>
                </>
              )}
            </dl>

            {historyOnly.length > 0 && (
              <p className={styles.warning} role="note" data-move-warning="tooLargeHistory">
                <AlertTriangle size={13} aria-hidden="true" />
                <span>
                  {t("move.dialog.tooLargeHistory", {
                    count: historyOnly.length,
                    size: formatSize(historyOnly.reduce((sum, each) => sum + each.size, 0)),
                  })}
                </span>
              </p>
            )}

            {asksKnows && (
              <label className={styles.knows}>
                <input
                  type="checkbox"
                  checked={knows}
                  disabled={working}
                  onChange={(event) => flow.setKnows(event.target.checked)}
                />
                {t("storage.uploads.dialog.acknowledge")}
              </label>
            )}

            {(failure !== undefined && stage !== "failed") || picked.failure ? (
              <p className={repositoryStyles.problem} role="alert">
                {t(failureKey(failure ?? picked.failure), {
                  code: failure ?? picked.failure ?? "",
                })}
              </p>
            ) : null}
          </>
        )}

        <div className={styles.footer}>
          {!blocked && !notInstalled && <span>{t("move.dialog.footer")}</span>}
          <div className={host.buttons}>
            <button type="button" onClick={dismiss} disabled={working}>
              {t(blocked ? "dialog.close" : "dialog.cancel")}
            </button>
            {!blocked && !notInstalled && (
              <button type="submit" className={host.primary} disabled={!flow.canStart}>
                {working
                  ? t("move.dialog.starting")
                  : total > 0
                    ? t("move.dialog.startSize", { size: formatSize(total) })
                    : t("move.dialog.start")}
              </button>
            )}
          </div>
        </div>
      </form>
    </dialog>
  );
}

/** One thing that keeps the project from moving now, with what helps. */
function Blocked({
  blocker,
  file,
  reveal,
  showArchive,
  close,
}: {
  readonly blocker: MoveBlocker;
  readonly file: (path: string) => { readonly name: string; readonly asset?: string };
  readonly reveal?: (asset: string) => void;
  readonly showArchive?: () => void;
  readonly close: () => void;
}) {
  const { t } = useTranslation();
  const paths = blocker.paths ?? [];
  // A file the project uses: its name goes to it in the project.
  const inUse =
    blocker.code === "lfsTooLarge"
      ? paths.flatMap((path) => {
          const shown = file(path);
          return shown.asset === undefined ? [] : [{ ...shown, asset: shown.asset }];
        })
      : [];
  return (
    <div className={styles.blocked} data-move-blocker={blocker.code}>
      <AlertTriangle size={14} aria-hidden="true" />
      <div>
        <p className={styles.blockedText}>{blockerText(blocker, file, t)}</p>
        <p className={styles.blockedFix}>{t(`move.blockedFix.${fixKey(blocker.code)}`)}</p>
        {inUse.length > 0 && reveal && (
          <div className={styles.blockedWays}>
            {inUse.map((each) => (
              <button
                key={each.asset}
                type="button"
                className={styles.link}
                onClick={() => {
                  close();
                  reveal(each.asset);
                }}
              >
                {t("move.dialog.showFile", { name: each.name, ...plain })}
              </button>
            ))}
          </div>
        )}
        {(blocker.code === "archivePaused" || blocker.code === "merging") && showArchive && (
          <div className={styles.blockedWays}>
            <button
              type="button"
              className={styles.link}
              onClick={() => {
                close();
                showArchive();
              }}
            >
              {t("move.dialog.showArchive")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

const FIXES = new Set([
  "archivePaused",
  "merging",
  "moving",
  "largeFile",
  "workflows",
  "lfsTooLarge",
]);
const fixKey = (code: string) => (FIXES.has(code) ? code : "other") as "other";

/** The words of a refusal that is not about the repository chosen. */
const KNOWN_FAILURES = new Set([
  "unavailable",
  "busy",
  "signedOut",
  "notLocal",
  "localBroken",
  "linkedElsewhere",
  "alreadyLinked",
]);
const failureKey = (code: string | undefined) =>
  `move.failure.${code !== undefined && KNOWN_FAILURES.has(code) ? code : "other"}` as "move.failure.other";
