import type { AccountWaiting, SignInOutcome, TryAgainOutcome } from "@animaquill/host";
import type { TFunction } from "i18next";
import { Check, Copy, Feather, LogIn, MonitorOff, RotateCw } from "lucide-react";
import { useRef, useState } from "react";
import { copyText, selectWords } from "../app/copy-text.ts";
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
  signInOther,
  offList,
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
  readonly tryAgain?: (() => Promise<TryAgainOutcome>) | undefined;
  readonly stopWaiting?: (() => Promise<void>) | undefined;
  /** Signs in again, GitHub asking which of its accounts. */
  readonly signInOther?: (() => void) | undefined;
  /**
   * The session of this browser ended as they were taken off the list of who may: said first, with
   * who lets people in (`ask`).
   */
  readonly offList?: { readonly ask?: string } | undefined;
}) {
  const [asked, setAsked] = useState(false);
  if (waitingFor && tryAgain)
    return (
      <Waiting
        t={t}
        who={waitingFor}
        tryAgain={tryAgain}
        stopWaiting={stopWaiting}
        signInOther={signInOther}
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
        {offList && problem !== "connecting" && (
          <p className={styles["problem"]} role="alert" data-testid="entry-off-list">
            {offList.ask === undefined
              ? t("entry.offListNobody")
              : t("entry.offList", { name: offList.ask })}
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

/** The keys that copy, as this computer has them. */
const copyKeys = () => (/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘C" : "Ctrl+C");

/**
 * Someone signed in on GitHub whom the server does not let in yet (not on its list): who they are
 * there, the name to give whoever runs it (to copy), and the way in once they are on it. Nothing
 * else of the editor is behind this but the offline mode, and signing in as another account of
 * GitHub.
 */
function Waiting({
  t,
  who,
  tryAgain,
  stopWaiting,
  signInOther,
  offline,
}: {
  readonly t: TFunction;
  readonly who: AccountWaiting;
  readonly tryAgain: () => Promise<TryAgainOutcome>;
  readonly stopWaiting: (() => Promise<void>) | undefined;
  readonly signInOther: (() => void) | undefined;
  readonly offline: (() => void) | undefined;
}) {
  const [state, setState] = useState<
    "idle" | "trying" | "notYet" | "busy" | "failed" | "unreachable" | "leaving"
  >("idle");
  /** How long the server asked to wait, where it was asked too often: in minutes. */
  const [waitMinutes, setWaitMinutes] = useState<number>();
  const [copied, setCopied] = useState<boolean>();
  // A picture that does not come shows the initial, as where there is none.
  const [pictureFailed, setPictureFailed] = useState(false);
  const login = useRef<HTMLElement>(null);
  const copy = async () => {
    setCopied(undefined);
    const done = await copyText(who.name);
    // Not copied: the name is selected, for people to copy it themselves.
    if (!done && login.current) selectWords(login.current);
    setCopied(done);
  };
  const again = async () => {
    setState("trying");
    try {
      const outcome = await tryAgain();
      // Signed in: the page goes on by itself. Too old: as anybody who is not signed in.
      if (outcome === "expired") location.reload();
      else if (typeof outcome === "object") {
        setWaitMinutes(
          outcome.retryAfterMs === undefined
            ? undefined
            : Math.max(1, Math.ceil(outcome.retryAfterMs / 60_000)),
        );
        setState("busy");
      } else if (outcome !== "signedIn") setState(outcome);
    } catch (error) {
      console.warn("Whether this account is let in now is not known", error);
      setState("unreachable");
    }
  };
  const other = async () => {
    setState("leaving");
    await stopWaiting?.().catch((error: unknown) => {
      console.warn("The sign-in that waits could not be given up", error);
    });
    // GitHub asks which account: one signed in there, or another one to sign in with.
    if (signInOther) signInOther();
    else location.reload();
  };
  const problem =
    state === "notYet" || state === "busy" || state === "failed" || state === "unreachable"
      ? state
      : undefined;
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
            <code ref={login} className={styles["login"]} data-testid="entry-waiting-login">
              {who.name}
            </code>
          </span>
          <button
            type="button"
            className={styles["copy"]}
            onClick={() => void copy()}
            aria-label={t("entry.waiting.copy")}
            title={t("entry.waiting.copy")}
            data-testid="entry-waiting-copy"
          >
            {copied ? <Check size={15} aria-hidden /> : <Copy size={15} aria-hidden />}
          </button>
        </div>
        {/* Always there, so that what it comes to say is read out. */}
        <p
          className={`${styles["note"]} ${styles["said"]}`}
          role="status"
          data-testid="entry-waiting-copied"
          data-copied={copied === undefined ? undefined : String(copied)}
        >
          {copied === true
            ? t("entry.waiting.copied")
            : copied === false
              ? t("entry.waiting.selected", { keys: copyKeys() })
              : ""}
        </p>
        {problem && (
          <p className={styles["problem"]} role="alert" data-testid="entry-waiting-not-yet">
            {problem === "busy" && waitMinutes !== undefined
              ? t("entry.waiting.busyFor", { count: waitMinutes })
              : t(`entry.waiting.${problem}`)}
          </p>
        )}
        <div className={styles["ways"]}>
          <button
            type="button"
            className={styles["primary"]}
            disabled={state === "trying" || state === "leaving"}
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
            <button
              type="button"
              className={styles["inlineCenter"]}
              disabled={state === "leaving"}
              onClick={() => void other()}
            >
              {t("entry.waiting.other")}
            </button>
          )}
        </div>
      </div>
    </main>
  );
}
