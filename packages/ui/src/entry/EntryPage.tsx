import type { AccountWaiting, SignInOutcome } from "@animaquill/host";
import type { TFunction } from "i18next";
import { Check, Copy, Feather, LogIn, MonitorOff, RotateCw } from "lucide-react";
import { useState } from "react";
import styles from "./EntryPage.module.css";

/** Why the entry page has something to say: how a sign-in ended, or a backend out of reach. */
export type EntryProblem = Exclude<SignInOutcome, "signedIn"> | "unreachable" | "connecting";

/** Whether this browser can keep projects in folders on this computer. */
const canFolders = () =>
  typeof (globalThis as { showDirectoryPicker?: unknown }).showDirectoryPicker === "function";

/**
 * The page of a site with a backend for whoever is not signed in (docs/design/online-offline.md of
 * AnimaQuill Cloud, 1.1): what this is, and the two ways in, signing in for the online mode, or
 * the offline mode, which needs nobody. Nothing else: the editor is behind either.
 */
export function EntryPage({
  t,
  problem,
  waiting = false,
  offlineRefused,
  signIn,
  fromTerminal = false,
  offline,
  retry,
  waitingFor,
  tryAgain,
  stopWaiting,
}: {
  readonly t: TFunction;
  readonly problem: EntryProblem | undefined;
  /** The ways in cannot be pressed yet, as while the backend is asked who is signed in. */
  readonly waiting?: boolean;
  /** Safari: the offline mode is grey, and says why, see `startApp`. */
  readonly offlineRefused: boolean;
  readonly signIn: () => void;
  /**
   * Signing in starts from the terminal, as with the backend of `npx animaquill`: no way to sign in
   * here, and the page says where it is.
   */
  readonly fromTerminal?: boolean;
  readonly offline: () => void;
  readonly retry: () => void;
  /**
   * Someone came back from GitHub whom the server does not let in yet, as a team's server whose
   * list they are not on: who they are, who to ask, and the way in once they are on it.
   */
  readonly waitingFor?: AccountWaiting | undefined;
  readonly tryAgain?: (() => Promise<"signedIn" | "notYet" | "expired">) | undefined;
  readonly stopWaiting?: (() => Promise<void>) | undefined;
}) {
  const [asked, setAsked] = useState(false);
  if (waitingFor && tryAgain)
    return (
      <Waiting
        t={t}
        who={waitingFor}
        tryAgain={tryAgain}
        stopWaiting={stopWaiting}
        offline={offlineRefused ? undefined : offline}
      />
    );
  return (
    <main className={styles["page"]} data-testid="entry">
      <div className={styles["box"]}>
        <Feather className={styles["mark"]} size={40} aria-hidden />
        <h1 className={styles["name"]}>AnimaQuill</h1>
        <p className={styles["tagline"]}>{t("app.tagline")}</p>
        {problem === "connecting" && (
          <p className={styles["note"]} role="status">
            {t("entry.connecting")}
          </p>
        )}
        {problem && problem !== "connecting" && (
          <p className={styles["problem"]} role="alert">
            {problem === "unreachable" ? t("entry.unreachable") : t(`account.outcome.${problem}`)}
            {problem === "unreachable" && (
              <button type="button" className={styles["inline"]} onClick={retry}>
                {t("entry.retry")}
              </button>
            )}
          </p>
        )}
        {fromTerminal && problem !== "connecting" && (
          <p className={styles["note"]} role="status" data-testid="entry-terminal">
            {t("entry.fromTerminal")}
          </p>
        )}
        <div className={styles["ways"]}>
          {!fromTerminal && (
            <button
              type="button"
              className={styles["primary"]}
              disabled={waiting}
              onClick={signIn}
              // The first thing people do here.
              // oxlint-disable-next-line jsx-a11y/no-autofocus
              autoFocus
            >
              <LogIn size={18} aria-hidden />
              {t("entry.signIn")}
            </button>
          )}
          <button
            type="button"
            className={styles["secondary"]}
            disabled={waiting}
            {...(offlineRefused
              ? {
                  "aria-disabled": "true",
                  "data-refused": "",
                  title: t("entry.safari"),
                  onClick: () => setAsked(true),
                }
              : { onClick: offline })}
          >
            <MonitorOff size={18} aria-hidden />
            {t("entry.offline")}
          </button>
          {offlineRefused ? (
            asked && (
              <p className={styles["note"]} role="status">
                {t("entry.safari")}
                {!fromTerminal && (
                  <button type="button" className={styles["inline"]} onClick={signIn}>
                    {t("entry.safariSignIn")}
                  </button>
                )}
              </p>
            )
          ) : (
            <p className={styles["note"]}>
              {canFolders() ? t("entry.offlineAbout") : t("entry.offlineAboutBrowser")}
            </p>
          )}
        </div>
      </div>
    </main>
  );
}

/**
 * Someone signed in on GitHub whom the server does not let in yet (not on its list): who they are
 * there, the name to give whoever runs it (to copy), and the way in once they are on it. Nothing
 * else of the editor is behind this but the offline mode.
 */
function Waiting({
  t,
  who,
  tryAgain,
  stopWaiting,
  offline,
}: {
  readonly t: TFunction;
  readonly who: AccountWaiting;
  readonly tryAgain: () => Promise<"signedIn" | "notYet" | "expired">;
  readonly stopWaiting: (() => Promise<void>) | undefined;
  readonly offline: (() => void) | undefined;
}) {
  const [state, setState] = useState<"idle" | "trying" | "notYet" | "failed">("idle");
  const [copied, setCopied] = useState<boolean>();
  // A picture that does not come shows the initial, as where there is none.
  const [pictureFailed, setPictureFailed] = useState(false);
  const copy = () =>
    void navigator.clipboard?.writeText(who.name).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  const again = async () => {
    setState("trying");
    try {
      const outcome = await tryAgain();
      // Signed in: the page goes on by itself. Too old: as anybody who is not signed in.
      if (outcome === "expired") location.reload();
      else if (outcome === "notYet") setState("notYet");
    } catch (error) {
      console.warn("Whether this account is let in now is not known", error);
      setState("failed");
    }
  };
  const other = async () => {
    await stopWaiting?.().catch((error: unknown) => {
      console.warn("The sign-in that waits could not be given up", error);
    });
    location.reload();
  };
  return (
    <main className={styles["page"]} data-testid="entry">
      <div className={styles["box"]} data-testid="entry-waiting">
        <Feather className={styles["mark"]} size={40} aria-hidden />
        <h1 className={styles["name"]}>AnimaQuill</h1>
        <h2 className={styles["heading"]}>{t("entry.waiting.title")}</h2>
        <p className={styles["text"]}>
          {who.ask === undefined
            ? t("entry.waiting.askNobody")
            : t("entry.waiting.ask", { name: who.ask })}
        </p>
        <div className={styles["who"]}>
          {who.picture === undefined || pictureFailed ? (
            <span className={styles["initial"]} aria-hidden="true">
              {[...who.name][0]?.toUpperCase() ?? "?"}
            </span>
          ) : (
            <img
              className={styles["picture"]}
              src={who.picture}
              alt=""
              referrerPolicy="no-referrer"
              onError={() => setPictureFailed(true)}
            />
          )}
          <span className={styles["whoWords"]}>
            <span className={styles["whoLabel"]}>{t("entry.waiting.yourName")}</span>
            <code className={styles["login"]} data-testid="entry-waiting-login">
              {who.name}
            </code>
          </span>
          <button
            type="button"
            className={styles["copy"]}
            onClick={copy}
            aria-label={t("entry.waiting.copy")}
            title={t("entry.waiting.copy")}
          >
            {copied ? <Check size={15} aria-hidden /> : <Copy size={15} aria-hidden />}
          </button>
        </div>
        <p className={styles["note"]} role="status">
          {copied === true
            ? t("entry.waiting.copied")
            : copied === false
              ? t("entry.waiting.copyFailed")
              : ""}
        </p>
        {(state === "notYet" || state === "failed") && (
          <p className={styles["problem"]} role="alert" data-testid="entry-waiting-not-yet">
            {t(state === "notYet" ? "entry.waiting.notYet" : "entry.waiting.failed")}
          </p>
        )}
        <div className={styles["ways"]}>
          <button
            type="button"
            className={styles["primary"]}
            disabled={state === "trying"}
            onClick={() => void again()}
            // oxlint-disable-next-line jsx-a11y/no-autofocus -- what people do here once added
            autoFocus
          >
            <RotateCw size={18} aria-hidden />
            {t("entry.waiting.tryAgain")}
          </button>
          {offline && (
            <button type="button" className={styles["secondary"]} onClick={offline}>
              <MonitorOff size={18} aria-hidden />
              {t("entry.offline")}
            </button>
          )}
          {stopWaiting && (
            <button type="button" className={styles["inlineCenter"]} onClick={() => void other()}>
              {t("entry.waiting.other")}
            </button>
          )}
        </div>
      </div>
    </main>
  );
}
