import "../theme/tokens.css";
import {
  onlineScope,
  type AccountAccess,
  type AccountSnapshot,
  type AccountWaiting,
  type Host,
} from "@animaquill/host";
import {
  browserModeMemory,
  clearIfAsked,
  createOfflineHost,
  createOnlineHost,
  dropUnscopedData,
  isSafariAgent,
  modeOfPath,
  pathOf,
  projectOfPath,
  unscopedContents,
  type ModeMemory,
} from "@animaquill/host/browser";
import { StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createI18n } from "../i18n/i18n.ts";
import { mountEditor, type EditorOptions } from "../mount.tsx";
import type { Workbench } from "../workbench/workbench.ts";
import { EntryPage, type EntryProblem } from "./EntryPage.tsx";

/**
 * How a page of the editor starts (docs/design/online-offline.md of AnimaQuill Cloud, 1 and 2.2):
 * in the mode its address says, with the host of that mode. A site with a backend is online for
 * whoever is signed in there, and shows the entry page (signing in, or the offline mode) to
 * whoever is not; the offline mode connects to nothing of the backend, not once. A site without a
 * backend only has the offline mode.
 */

/** What a site with a backend has, for the online mode. */
export interface SiteBackend {
  /** The backend, as the site of the page: what the scope of what this browser keeps names. */
  readonly backend: string;
  /** The account on it. Asked once the page knows it is not offline. */
  readonly account: () => AccountAccess;
  /** What the online host gets of the backend besides the account, made once it is known whose. */
  readonly parts: () => Pick<Host, "cloud" | "aiRelay" | "diagnostics" | "localServer">;
}

export interface AppOptions extends Omit<EditorOptions, "host"> {
  /** The backend of the site. Without it there is only the offline mode. */
  readonly online?: SiteBackend;
  /** For the development page: what it adds to the host, in either mode. */
  readonly extend?: (host: Host) => Host;
  /** For tests: what this browser remembers of the modes. */
  readonly memory?: ModeMemory;
}

/** How long the page waits for the backend before it shows the entry page, saying it waits. */
const WAIT_SHOWN_MS = 800;
/** How long the entry waits to hear who is signed in before it goes by what it remembers. */
const ASK_MS = 15_000;

/** Starts the page of the editor in `element`, in its mode. */
export async function startApp(element: HTMLElement, options: AppOptions): Promise<void> {
  const { online, extend = (host) => host, memory = browserModeMemory(), ...editor } = options;
  const path = location.pathname;
  const goTo = (to: string) => {
    const url = new URL(to, location.href);
    // What else the address says, as the development page has it, stays.
    url.search = location.search;
    return url;
  };

  const offline = () => {
    // A site without a backend has only this, whatever the address said.
    if (modeOfPath(path) !== "offline")
      history.replaceState(history.state, "", goTo(pathOf("offline", projectOfPath(path))));
    const host = createOfflineHost(
      online
        ? {
            goOnline: () => {
              memory.setPrefersOffline(false);
              // Whoever is still signed in goes straight there; anybody else signs in first.
              if (memory.lastAccount(online.backend)) location.assign(goTo("/"));
              else online.account().signIn("/");
            },
          }
        : {},
    );
    void dropOld();
    return mountEditor(element, { ...editor, host: extend(host) });
  };

  // Safari clears what a site keeps after seven days without a visit: no offline mode there, where
  // there is an online one (the user, 2026-11-22).
  const offlineRefused = online !== undefined && isSafariAgent(navigator.userAgent);
  if (!online || (modeOfPath(path) === "offline" && !offlineRefused)) {
    await offline();
    return;
  }
  if (modeOfPath(path) === "offline") history.replaceState(history.state, "", goTo("/"));

  const account = online.account();
  const chooseOffline = () => {
    memory.setPrefersOffline(true);
    location.assign(goTo(pathOf("offline", undefined)));
  };
  // A backend that takes a while to answer gets the entry page meanwhile, saying so: nothing
  // blank, and both ways in work already.
  const entry = entryOn(element);
  const waiting = setTimeout(() => {
    void entry.show({
      account,
      problem: "connecting",
      // Whoever was signed in here before most likely goes on as that: nothing to press meanwhile,
      // which would note a mode they did not mean.
      waiting: memory.lastAccount(online.backend) !== undefined,
      offlineRefused,
      offline: chooseOffline,
      retry: () => location.reload(),
    });
  }, WAIT_SHOWN_MS);
  await Promise.race([
    account.refresh(),
    new Promise<void>((resolve) => setTimeout(resolve, ASK_MS)),
  ]);
  clearTimeout(waiting);
  const snapshot = account.getSnapshot();
  const known = memory.lastAccount(online.backend);
  if (snapshot.status === "signedOut") memory.setLastAccount(online.backend, undefined);
  const who =
    snapshot.status === "signedIn" && snapshot.id !== undefined
      ? { id: snapshot.id, name: snapshot.name }
      : snapshot.status === "unknown"
        ? known
        : undefined;
  if (!who) {
    // The offline mode people chose opens by itself, but not for a link to a project of the
    // online mode: that one asks to sign in, and comes back to it.
    if (
      snapshot.status === "signedOut" &&
      memory.prefersOffline() &&
      !offlineRefused &&
      !projectOfPath(path)
    ) {
      entry.close();
      await offline();
      return;
    }
    await entry.show({
      account,
      problem: snapshot.status === "unknown" ? "unreachable" : outcomeProblem(account),
      // Back from GitHub, and not let in (yet): who they are, and who to ask.
      ...(snapshot.status === "signedOut" && snapshot.waiting && { waitingFor: snapshot.waiting }),
      // Taken off the list of who may, as this browser was signed in: that first.
      ...(snapshot.status === "signedOut" && snapshot.offList && { offList: snapshot.offList }),
      offlineRefused,
      offline: chooseOffline,
      retry: () => location.reload(),
    });
    return;
  }
  entry.close();
  memory.setPrefersOffline(false);
  memory.setLastAccount(online.backend, who);
  // "清掉这台电脑上的数据" of a page of this account before, before anything opens it.
  const cleared = await clearIfAsked(onlineScope(online.backend, who.id)).catch(
    (error: unknown) => {
      console.warn("What this browser keeps of the account could not be cleared", error);
      return "none" as const;
    },
  );
  const made = createOnlineHost({
    backend: online.backend,
    account: who.id,
    parts: { ...online.parts(), account: signsOutToEntry(account, memory, online.backend) },
    ...(!offlineRefused && { offlineAddress: goTo(pathOf("offline", undefined)).href }),
  });
  const host: Host = cleared === "blocked" ? { ...made, clearBlocked: true } : made;
  let workbench: Workbench | undefined;
  followAccount(account, who.id, () => workbench);
  void dropOld();
  await mountEditor(element, {
    ...editor,
    host: extend(host),
    onWorkbench: (mounted) => {
      workbench = mounted;
      editor.onWorkbench?.(mounted);
    },
  });
}

/** Why the entry page shows, from how the sign-in that brought the page here ended. */
function outcomeProblem(account: AccountAccess): EntryProblem | undefined {
  const outcome = account.takeOutcome();
  return outcome === undefined || outcome === "signedIn" ? undefined : outcome;
}

/**
 * Signing out of the online mode ends it: the entry page comes, and what this browser keeps of the
 * account stays, unseen, for when it signs in again (2.1).
 */
function signsOutToEntry(
  account: AccountAccess,
  memory: ModeMemory,
  backend: string,
): AccountAccess {
  return {
    ...account,
    async signOut() {
      await account.signOut();
      memory.setLastAccount(backend, undefined);
      const url = new URL(pathOf("online", undefined), location.href);
      // What else the address says stays, as the development page has it.
      url.search = location.search;
      location.assign(url);
    },
  };
}

/**
 * The page is of one account for all its life: where another one signs in, in another window,
 * this one starts again as that one's, as nothing of the one before may go to it. Where nobody is
 * signed in any more, as another window signed out or the session ran out, it starts again too:
 * the keys this page has in its memory go with it (docs/design/online-offline.md of AnimaQuill
 * Cloud, 2.1).
 */
function followAccount(
  account: AccountAccess,
  id: string,
  workbench: () => Workbench | undefined,
): void {
  let saying = false;
  const look = () => {
    const now: AccountSnapshot = account.getSnapshot();
    if (now.status === "signedOut") {
      // Taken off the list of who may, while at work: why first, and what to take along, in place
      // of a page that starts again without a word. The entry page says it too.
      const shown = workbench();
      if (now.offList && shown) {
        if (!saying) void sayOffList(shown, account, now.offList);
        saying = true;
        return;
      }
      location.reload();
    } else if (now.status === "signedIn" && now.id !== undefined && now.id !== id)
      location.reload();
  };
  account.subscribe(look);
}

/**
 * Says that the session ended as its person was taken off the list of who may, and who lets people
 * in, over the editor as it is. Changes of the open project that the server does not have yet stay
 * in this browser (its log, see `CloudSession`), and go on syncing once the person is on the list
 * again and signs in; until then nothing here opens them, so the way to take them along is offered
 * first: a copy in a folder, and then only signing in again closes it. Signing in again leads to
 * the page that waits to be let in, or into the editor where they are on it again. Without such
 * changes, closing it is as a reload: the entry page, which says it as well.
 */
async function sayOffList(
  workbench: Workbench,
  account: AccountAccess,
  offList: { readonly ask?: string },
): Promise<void> {
  const { dialogs, t } = workbench;
  for (;;) {
    const waiting = (await workbench.cloud?.waitingOfOpen()) ?? 0;
    const unsynced = waiting === "unknown" || waiting > 0;
    const name = workbench.session.store?.getState().manifest.name ?? "";
    const answer = await dialogs.choose({
      title: t("entry.offListDialog.title"),
      message:
        offList.ask === undefined
          ? t("entry.offListDialog.askNobody")
          : t("entry.offListDialog.ask", { name: offList.ask }),
      ...(unsynced && {
        notes: [
          t(
            waiting === "unknown"
              ? "entry.offListDialog.maybeUnsynced"
              : "entry.offListDialog.unsynced",
            { name },
          ),
        ],
      }),
      choices: [
        ...(unsynced ? [{ id: "saveToFolder", label: t("saveToFolder.action") }] : []),
        { id: "signIn", label: t("entry.offListDialog.signIn"), kind: "primary" as const },
      ],
      done: true,
      // What only this computer has is not left behind by a key pressed by chance: only signing
      // in again goes, and taking it along is where the keys are.
      ...(unsynced && { staysOpen: true, focus: "saveToFolder" }),
    });
    if (answer === "saveToFolder") {
      await workbench.saveToFolder().catch((error: unknown) => {
        console.warn("The project could not be saved to a folder", error);
      });
      continue;
    }
    if (answer === "signIn") account.signIn();
    else if (unsynced) {
      // Another dialog took its place: it comes again once that one is answered.
      await untilNoDialog(dialogs);
      continue;
    } else location.reload();
    return;
  }
}

/** Resolves once no dialog is open. */
const untilNoDialog = (dialogs: Workbench["dialogs"]) =>
  new Promise<void>((done) => {
    if (!dialogs.getSnapshot()) return done();
    const stop = dialogs.subscribe(() => {
      if (dialogs.getSnapshot()) return;
      stop();
      done();
    });
  });

/**
 * What the editor kept before there were modes goes (docs/design/online-offline.md of AnimaQuill
 * Cloud, 6): it cannot be read any more. Only where nothing in it is anywhere else: no changes the
 * platform may not have, no project that was only in the browser, no key, no conversation. What
 * has any stays, for people to take away themselves in the settings ("旧版本留下的数据"), told
 * what goes with it.
 */
async function dropOld(): Promise<void> {
  try {
    const { changes, projects, keys, chats } = await unscopedContents();
    if (changes + projects + keys + chats > 0) {
      console.warn(
        `What this browser kept before 0.3.118 stays: ${changes} projects with changes, ${projects} of the browser only, ${keys} keys, ${chats} conversations`,
      );
      return;
    }
    await dropUnscopedData();
  } catch (error) {
    console.warn("What this browser kept before stays for now", error);
  }
}

interface EntryOptions {
  readonly account: AccountAccess;
  readonly problem: EntryProblem | undefined;
  /** The ways in cannot be pressed yet. */
  readonly waiting?: boolean;
  /** Someone the server does not let in yet, see `AccountSnapshot.waiting`. */
  readonly waitingFor?: AccountWaiting;
  /** Taken off the list of who may, see `AccountSnapshot.offList`. */
  readonly offList?: { readonly ask?: string };
  /** This browser gets no offline mode, see `startApp`. */
  readonly offlineRefused: boolean;
  readonly offline: () => void;
  readonly retry: () => void;
}

/** The entry page in `element`, shown as often as asked, and gone once the editor comes. */
function entryOn(element: HTMLElement) {
  let root: Root | undefined;
  let closed = false;
  return {
    async show(options: EntryOptions): Promise<void> {
      const i18n = await createI18n();
      if (closed) return;
      root ??= createRoot(element);
      root.render(
        <StrictMode>
          <EntryPage
            t={i18n.t}
            problem={options.problem}
            waiting={options.waiting === true}
            offlineRefused={options.offlineRefused}
            signIn={() => options.account.signIn()}
            fromTerminal={options.account.signInFrom === "terminal"}
            offline={options.offline}
            retry={options.retry}
            waitingFor={options.waitingFor}
            tryAgain={options.account.tryAgain && (() => options.account.tryAgain!())}
            stopWaiting={options.account.stopWaiting && (() => options.account.stopWaiting!())}
            signInOther={() => options.account.signIn(undefined, { chooseAccount: true })}
            offList={options.offList}
          />
        </StrictMode>,
      );
    },
    close(): void {
      closed = true;
      root?.unmount();
      root = undefined;
    },
  };
}
