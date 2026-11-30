import type {
  AccountSpace,
  ChatImageUsage,
  LeftOverContents,
  LocalGitHubOutcome,
  LocalGitHubState,
  LocalServerState,
  MemberServerState,
  UndoUsage,
  WorkspacePerson,
  WorkspaceState,
} from "@animaquill/host";
import { TOOL_CALL_LIMITS } from "@animaquill/agent";
import type { VideoCodecName } from "@animaquill/media";
import type { TFunction } from "i18next";
import { Check, Copy, ExternalLink, Loader, Lock, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useSession, useWorkbench } from "../app/context.ts";
import { GitHubRow, useAccount } from "../cloud/CloudParts.tsx";
import { fileNameOf, moveLine } from "../cloud/move-text.ts";
import { GITHUB_BILLING } from "../storage/links.ts";
import { FONT_SIZES, THEME_CHOICES } from "../workbench/appearance.ts";

import { Button, Choice, GroupPage, RowsHeading, Segmented, SettingRow, Toggle } from "./parts.tsx";
import { usageOfChats, clearLocalChats, type ChatsUsage } from "./storage.ts";
import { bytesText } from "../chat/shots.ts";
import cloudStyles from "../cloud/CloudSync.module.css";
import styles from "./Settings.module.css";
import { copyText } from "../app/copy-text.ts";

/** Where the code of the editor is, with its licence and its issues. */
export const REPOSITORY = "https://github.com/animaquill/animaquill";

// ---- 常规

export function GeneralGroup() {
  const { appearance } = useWorkbench();
  const { t } = useTranslation();
  const { theme, fontSize } = useSyncExternalStore(appearance.subscribe, appearance.getSnapshot);
  return (
    <GroupPage title={t("settings.groups.general")}>
      <SettingRow id="general.language">
        <Choice
          label={t("settings.items.general.language.name")}
          value="zh-CN"
          options={[{ value: "zh-CN", label: "简体中文" }]}
          onChange={() => {}}
        />
      </SettingRow>
      <SettingRow id="general.theme">
        <Segmented
          label={t("settings.items.general.theme.name")}
          value={theme}
          options={THEME_CHOICES.map((value) => ({ value, label: t(`settings.theme.${value}`) }))}
          onChange={(value) => appearance.set({ theme: value })}
        />
      </SettingRow>
      <SettingRow id="general.fontSize">
        <Segmented
          label={t("settings.items.general.fontSize.name")}
          value={fontSize}
          options={FONT_SIZES.map((value) => ({ value, label: t(`settings.fontSize.${value}`) }))}
          onChange={(value) => appearance.set({ fontSize: value })}
        />
      </SettingRow>
    </GroupPage>
  );
}

// ---- 编辑

export function EditingGroup() {
  const { trials, emptyTracks } = useWorkbench();
  const { t } = useTranslation();
  const { enabled, count } = useSyncExternalStore(trials.subscribe, trials.getSnapshot);
  const removesEmpty = useSyncExternalStore(emptyTracks.subscribe, emptyTracks.getSnapshot);
  return (
    <GroupPage title={t("settings.groups.editing")}>
      <SettingRow
        id="editing.trial"
        below={
          !enabled &&
          count > 0 && (
            <span className={styles.pending}>{t("settings.trialPending", { count })}</span>
          )
        }
      >
        <Toggle
          label={t("settings.items.editing.trial.name")}
          checked={enabled}
          onChange={(on) => trials.setEnabled(on)}
        />
      </SettingRow>
      <SettingRow id="editing.removeEmptyTracks">
        <Toggle
          label={t("settings.items.editing.removeEmptyTracks.name")}
          checked={removesEmpty}
          onChange={(on) => emptyTracks.set(on)}
        />
      </SettingRow>
    </GroupPage>
  );
}

// ---- 预览和播放

export function PlaybackGroup() {
  const { proxyOffer } = useWorkbench();
  const { t } = useTranslation();
  const offer = useSyncExternalStore(proxyOffer.subscribe, proxyOffer.getSnapshot);
  return (
    <GroupPage title={t("settings.groups.playback")}>
      <SettingRow id="playback.proxyOffer">
        <Toggle
          label={t("settings.items.playback.proxyOffer.name")}
          checked={offer}
          onChange={(on) => proxyOffer.set(on)}
        />
      </SettingRow>
    </GroupPage>
  );
}

// ---- 导出

export function ExportGroup() {
  const { videos } = useWorkbench();
  const { t } = useTranslation();
  const [failed, setFailed] = useState<ReadonlyMap<VideoCodecName, number>>();
  const read = useCallback(() => {
    void videos.hardwareFailed().then(setFailed);
  }, [videos]);
  useEffect(read, [read]);

  const failures = failed ? [...failed.keys()] : [];
  return (
    <GroupPage title={t("settings.groups.export")}>
      <SettingRow
        id="export.hardware"
        // How it stands says it all: one line, and a way to try again only where it failed.
        help=""
        below={
          failed && (
            <span className={styles.status} data-testid="settings-hardware">
              {failures.length === 0
                ? t("settings.hardware.fine")
                : t("settings.hardware.failed", {
                    codecs: failures
                      .map((codec) => t(`export.video.codecName.${codec}`))
                      .join("、"),
                  })}
            </span>
          )
        }
      >
        {failures.length > 0 && (
          <Button onClick={() => void videos.retryHardware().then(read)}>
            {t("settings.hardware.retry")}
          </Button>
        )}
      </SettingRow>
    </GroupPage>
  );
}

// ---- AI 聊天

/**
 * A whole number in a range, taken as it loses the focus or on Enter; what is out of the range or
 * not a whole number is marked and not taken.
 */
function NumberField(props: {
  readonly label: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly disabled?: boolean;
  readonly onChange: (value: number) => void;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<string>();
  const text = draft ?? String(props.value);
  const parsed = Number(text);
  const valid = /^\s*\d+\s*$/.test(text) && parsed >= props.min && parsed <= props.max;
  const commit = () => {
    if (draft === undefined) return;
    if (valid) {
      props.onChange(parsed);
      setDraft(undefined);
    }
  };
  return (
    <span className={styles.number}>
      <input
        className={styles.input}
        inputMode="numeric"
        aria-label={props.label}
        aria-invalid={!valid}
        disabled={props.disabled}
        value={text}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") commit();
        }}
      />
      {!valid && (
        <span className={styles.invalid} role="alert">
          {t("settings.numberRange", { min: props.min, max: props.max })}
        </span>
      )}
    </span>
  );
}

export function ChatGroup() {
  const { ai } = useWorkbench();
  const { t } = useTranslation();
  const settings = useSyncExternalStore(ai.subscribe, ai.getSnapshot);
  const held = settings.held !== undefined;
  return (
    <GroupPage
      title={t("settings.groups.chat")}
      intro={
        settings.held === "offline" && (
          <span role="alert" data-testid="ai-held">
            {t("ai.held.offline")}
          </span>
        )
      }
    >
      <SettingRow id="chat.maxToolCalls">
        <NumberField
          label={t("settings.items.chat.maxToolCalls.name")}
          value={settings.maxToolCalls}
          min={TOOL_CALL_LIMITS.min}
          max={TOOL_CALL_LIMITS.max}
          disabled={held}
          onChange={(value) => ai.setMaxToolCalls(value)}
        />
        <span className={styles.unit}>{t("ai.times")}</span>
      </SettingRow>
      <SettingRow id="chat.askBeforeEdit">
        <Toggle
          label={t("settings.items.chat.askBeforeEdit.name")}
          checked={settings.askBeforeEdit === true}
          disabled={held}
          onChange={(on) => ai.setAskBeforeEdit(on)}
        />
      </SettingRow>
      <SettingRow id="chat.fromAgents">
        <Segmented
          label={t("settings.items.chat.fromAgents.name")}
          value={settings.fromAgents ?? "yes"}
          options={[
            { value: "yes", label: t("settings.fromAgents.yes") },
            { value: "ask", label: t("settings.fromAgents.ask") },
            { value: "no", label: t("settings.fromAgents.no") },
          ]}
          disabled={held}
          onChange={(how) => ai.setFromAgents(how)}
        />
      </SettingRow>
      <SettingRow id="chat.autoTitle">
        <Toggle
          label={t("settings.items.chat.autoTitle.name")}
          checked={settings.autoTitle}
          disabled={held}
          onChange={(on) => ai.setAutoTitle(on)}
        />
      </SettingRow>
      <SettingRow id="chat.expandThinking">
        <Toggle
          label={t("settings.items.chat.expandThinking.name")}
          checked={settings.expandThinking}
          disabled={held}
          onChange={(on) => ai.setExpandThinking(on)}
        />
      </SettingRow>
      <SettingRow id="chat.sendWith">
        <Segmented
          label={t("settings.items.chat.sendWith.name")}
          value={settings.sendWith ?? "enter"}
          options={[
            { value: "enter", label: t("settings.sendWith.enter") },
            { value: "modEnter", label: t("settings.sendWith.modEnter") },
          ]}
          disabled={held}
          onChange={(value) => ai.setSendWith(value)}
        />
      </SettingRow>
      <SettingRow id="chat.shotSize">
        <Segmented
          label={t("settings.items.chat.shotSize.name")}
          value={String(settings.shotSize ?? 1568)}
          options={[
            { value: "1024", label: t("settings.shotSize.1024") },
            { value: "1568", label: t("settings.shotSize.1568") },
            { value: "original", label: t("settings.shotSize.original") },
          ]}
          disabled={held}
          onChange={(value) =>
            ai.setShotSize(value === "original" ? "original" : value === "1024" ? 1024 : 1568)
          }
        />
      </SettingRow>
      <SettingRow id="chat.lookSize">
        <Segmented
          label={t("settings.items.chat.lookSize.name")}
          value={settings.lookSize ?? "medium"}
          options={[
            { value: "small", label: t("settings.lookSize.small") },
            { value: "medium", label: t("settings.lookSize.medium") },
            { value: "large", label: t("settings.lookSize.large") },
          ]}
          disabled={held}
          onChange={(value) => ai.setLookSize(value)}
        />
      </SettingRow>
      <SettingRow id="chat.lookWaits">
        <Toggle
          label={t("settings.items.chat.lookWaits.name")}
          checked={settings.lookWhilePlaying !== true}
          disabled={held}
          onChange={(on) => ai.setLookWaits(on)}
        />
      </SettingRow>
      <SettingRow id="chat.autoCompact">
        <Toggle
          label={t("settings.items.chat.autoCompact.name")}
          checked={settings.autoCompact !== false}
          disabled={held}
          onChange={(on) => ai.setAutoCompact(on)}
        />
      </SettingRow>
    </GroupPage>
  );
}

// ---- 账号

const formatBytes = (t: TFunction, bytes: number): string => {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const shown = unit === 0 || value >= 100 ? Math.round(value) : Number(value.toFixed(1));
  return t("settings.bytes", { value: shown, unit: units[unit] });
};

export function AccountGroup() {
  const workbench = useWorkbench();
  const { account } = workbench;
  const { t } = useTranslation();
  const who = useAccount(account);
  if (who.status !== "signedIn") {
    return (
      <GroupPage title={t("settings.groups.account")}>
        <div className={styles.signIn} data-testid="settings-sign-in">
          <p>{t("settings.account.signedOut")}</p>
          {who.status === "signedOut" ? (
            <button
              type="button"
              className={`${styles.button} ${styles.primary}`}
              onClick={() => void workbench.signIn()}
            >
              {t("account.signIn")}
            </button>
          ) : (
            <span className={styles.note}>{t("start.account.unknown")}</span>
          )}
        </div>
      </GroupPage>
    );
  }
  return (
    <GroupPage title={t("settings.groups.account")}>
      <SettingRow
        id="account.who"
        name={
          <span className={styles.who}>
            {who.picture === undefined ? (
              <span className={styles.initial} aria-hidden="true">
                {[...who.name][0]?.toUpperCase() ?? "?"}
              </span>
            ) : (
              <img
                className={styles.picture}
                src={who.picture}
                alt=""
                referrerPolicy="no-referrer"
              />
            )}
            {who.name}
          </span>
        }
      >
        <Button onClick={() => void workbench.signOut()}>{t("account.signOut")}</Button>
      </SettingRow>
      <div
        className={`${cloudStyles.rows} ${cloudStyles.plain} ${styles.embedded}`}
        data-setting="account.github"
      >
        <GitHubRow />
      </div>
      <SpaceRow />
      <ServerRow />
      {workbench.chatSync && <ChatImagesRow />}
    </GroupPage>
  );
}

/**
 * What of the editor the backend has, as it is (docs/decisions.md of AnimaQuill Cloud,
 * 2026-11-22): the AI settings with their keys, which it seals and can open again, and the
 * conversations. One line; and how it stands where it is not as the backend has it.
 */
function ServerRow() {
  const { accountAi } = useWorkbench();
  const { t } = useTranslation();
  const snapshot = useSyncExternalStore(
    accountAi?.subscribe ?? noSubscribe,
    accountAi?.getSnapshot ?? noAccountAi,
  );
  if (!accountAi) return null;
  const status =
    snapshot.status === "offline"
      ? t("settings.server.offline")
      : snapshot.pending > 0
        ? t("settings.server.pending")
        : undefined;
  return (
    <SettingRow
      id="account.server"
      below={
        status && (
          <span
            className={styles.status}
            data-testid="settings-server"
            data-status={snapshot.status}
          >
            {status}
          </span>
        )
      }
    />
  );
}

const noSubscribe = () => () => {};
const NO_ACCOUNT_AI = { status: "ready", keysRead: false, pending: 0 } as const;
const noAccountAi = () => NO_ACCOUNT_AI;

/** A size of the room of pictures: 500 MB, 12.5 MB, 9 KB. */
const roomText = (bytes: number) => bytesText(bytes).replace(/\.0 MB$/, " MB");

/**
 * How much of their room the pictures of the person's conversations take on the backend, and, to
 * manage it, which conversations have them, each of which can go.
 */
function ChatImagesRow() {
  const { chatSync, dialogs, notifications, chat } = useWorkbench();
  const { t } = useTranslation();
  const [usage, setUsage] = useState<ChatImageUsage | "failed">();
  const [open, setOpen] = useState(false);
  const read = useCallback(() => {
    if (!chatSync) return;
    void chatSync.imageUsage().then(
      (found) => setUsage(found ?? "failed"),
      () => setUsage("failed"),
    );
  }, [chatSync]);
  useEffect(read, [read]);
  if (!chatSync || usage === undefined) return null;
  const remove = async (each: ChatImageUsage["chats"][number]) => {
    const title = each.title || t("cloudSync.chatImages.untitled");
    const sure = await dialogs.confirm({
      title: t("cloudSync.chatImages.deleteTitle", { title }),
      message: t("cloudSync.chatImages.deleteMessage"),
      confirm: t("cloudSync.chatImages.deleteConfirm"),
      danger: true,
    });
    if (!sure) return;
    try {
      await chatSync.removeOnAccount(each.project, each.chat);
      void chat.reloadList();
    } catch (error) {
      console.warn("A conversation could not be taken away", error);
      notifications.push(t("cloudSync.chatImages.deleteFailed"));
    }
    read();
  };
  return (
    <SettingRow
      id="account.chatImages"
      name={
        <span data-testid="chat-images-usage">
          {usage === "failed"
            ? t("cloudSync.chatImages.failed")
            : usage.limit === null
              ? t("cloudSync.chatImages.usageNoLimit", { used: roomText(usage.used) })
              : t("cloudSync.chatImages.usage", {
                  used: roomText(usage.used),
                  limit: roomText(usage.limit),
                })}
        </span>
      }
      wide={open}
      below={
        open &&
        usage !== "failed" && (
          <div className={cloudStyles.imageList} data-testid="chat-images-list">
            {usage.chats.length === 0 && (
              <p className={cloudStyles.help}>{t("cloudSync.chatImages.none")}</p>
            )}
            {usage.chats.map((each) => (
              <div
                key={`${each.project}/${each.chat}`}
                className={cloudStyles.imageRow}
                data-testid="chat-images-row"
              >
                <span>
                  <span className={cloudStyles.name}>
                    {each.title || t("cloudSync.chatImages.untitled")}
                  </span>
                  <span className={cloudStyles.help}>
                    {t("cloudSync.chatImages.row", {
                      project: each.projectName,
                      count: each.images,
                      size: bytesText(each.bytes),
                    })}
                  </span>
                </span>
                <button
                  type="button"
                  className={cloudStyles.button}
                  onClick={() => void remove(each)}
                >
                  {t("cloudSync.chatImages.delete")}
                </button>
              </div>
            ))}
          </div>
        )
      }
    >
      {usage === "failed" ? (
        <Button onClick={read}>{t("cloudSync.retry")}</Button>
      ) : (
        <Button testId="chat-images-manage" onClick={() => setOpen(!open)}>
          {t(open ? "cloudSync.chatImages.hide" : "cloudSync.chatImages.manage")}
        </Button>
      )}
    </SettingRow>
  );
}

// ---- 服务器

/** The commands of a backup, as people type them in the terminal. */
const EXPORT_COMMAND = "npx animaquill server export <文件夹>";
const IMPORT_COMMAND = "npx animaquill server import <文件夹> --master-key <主密钥文件>";

/**
 * The server on this computer (`npx animaquill`, design O4 of AnimaQuill Cloud, 3): the master key
 * first, as long as no copy of it was saved (once saved, a line of how it stands); the database;
 * where the data is, with what a backup and a move take; and what an upgrade of the database left
 * behind, to take away.
 */
export function ServerGroup() {
  const { localServer, notifications } = useWorkbench();
  const { t } = useTranslation();
  const [state, setState] = useState<LocalServerState | MemberServerState | "failed">();
  const read = useCallback(
    async () =>
      localServer?.read().then(setState, (error: unknown) => {
        console.warn("The server on this computer could not be read", error);
        // Gone while it started again with a GitHub App (or without one): it did not come back,
        // which is said where that began, with what to do.
        setState((before) => {
          if (before === undefined || before === "failed" || "member" in before || !before.github)
            return "failed";
          const { problem, ...github } = before.github;
          if (github.running !== "starting" && github.running !== "failed") return "failed";
          return {
            ...before,
            github: {
              ...github,
              running: "failed",
              ...(github.running === "failed" && problem !== undefined && { problem }),
            },
          };
        });
      }),
    [localServer],
  );
  useEffect(() => {
    void read();
  }, [read]);
  if (!localServer) return null;
  const copy = (text: string) =>
    void copyText(text).then((done) =>
      notifications.push(
        t(done ? "settings.localServer.copied" : "settings.localServer.copyFailed"),
      ),
    );
  if (state === undefined) return <GroupPage title={t("settings.groups.server")}>{null}</GroupPage>;
  if (state === "failed")
    return (
      <GroupPage title={t("settings.groups.server")}>
        <div className={styles.signIn} data-testid="server-unreadable">
          <p>{t("settings.localServer.failed")}</p>
          <Button onClick={() => void read()}>{t("cloudSync.retry")}</Button>
        </div>
      </GroupPage>
    );
  // Someone on the list of a team's server who does not run it: the list, and nothing else.
  if ("member" in state)
    return (
      <GroupPage title={t("settings.groups.server")}>
        <WorkspaceRows workspace={state.workspace} onChange={read} />
      </GroupPage>
    );
  return (
    <GroupPage title={t("settings.groups.server")}>
      {state.workspace && <WorkspaceRows workspace={state.workspace} onChange={read} />}
      <MasterKeyRow state={state} onChange={read} />
      {state.github && <GitHubSetup github={state.github} onChange={read} />}
      <RowsHeading>{t("settings.localServer.data")}</RowsHeading>
      <SettingRow
        id="server.dataDir"
        below={
          <code className={styles.path} data-testid="server-data-dir">
            {state.dataDir}
          </code>
        }
      >
        <Button onClick={() => copy(state.dataDir)}>
          <Copy size={13} aria-hidden /> {t("settings.localServer.copyPath")}
        </Button>
      </SettingRow>
      <SettingRow
        id="server.database"
        below={
          <>
            <span className={styles.value} data-testid="server-database">
              {state.database.kind === "own"
                ? t("settings.localServer.databaseOwn", { major: state.database.major })
                : t("settings.localServer.databaseGiven")}
            </span>
            {state.upgradeFailed && (
              <span className={styles.warning} data-testid="server-upgrade-failed">
                <TriangleAlert size={13} aria-hidden />
                {t("settings.localServer.upgradeFailed", state.upgradeFailed)}
              </span>
            )}
          </>
        }
      />
      <OldDatabasesRow state={state} onChange={read} />
      <SettingRow
        id="server.backup"
        wide
        below={
          <>
            <CopiesNote />
            <span className={styles.commands}>
              {[EXPORT_COMMAND, IMPORT_COMMAND].map((command) => (
                <span key={command} className={styles.command}>
                  <code>{command}</code>
                  <button
                    type="button"
                    className={styles.iconButton}
                    aria-label={t("settings.localServer.copyCommand")}
                    title={t("settings.localServer.copyCommand")}
                    onClick={() => copy(command)}
                  >
                    <Copy size={13} aria-hidden />
                  </button>
                </span>
              ))}
            </span>
          </>
        }
      />
    </GroupPage>
  );
}

/**
 * What an export takes along of the repositories here a project moved to GitHub from, which stay
 * until people take them away in the properties of each project (the design of moving, 3.7).
 */
function CopiesNote() {
  const { movesOverview } = useWorkbench();
  const { t } = useTranslation();
  const snapshot = useSyncExternalStore(
    movesOverview?.subscribe ?? noSubscription,
    movesOverview?.getSnapshot ?? nothing,
  );
  useEffect(() => movesOverview?.look(), [movesOverview]);
  const copies = snapshot?.overview?.copies;
  if (!copies || copies.count === 0) return null;
  return (
    <span className={styles.status} data-testid="server-moved-copies">
      {t("settings.localServer.copies", { count: copies.count, size: bytesText(copies.bytes) })}
    </span>
  );
}

/** What GitHub's logins look like, as the server takes them: letters, digits and hyphens. */
const GITHUB_LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

/** What is said of a name given to add, but where it went on the list as asked. */
type AddedSaid = "unchecked" | "there" | "missing" | "notPerson" | "invalid" | "failed";

/**
 * Who may, on a team's server (`npx animaquill --listen`): plain HTTP said first, where it is; then
 * everyone on the list, with what of each matters (whoever runs it, given as it started and so
 * fixed, not signed in yet), and, for whoever runs it, a name to add and each to take off. Everyone
 * else reads the list, and who changes it.
 */
function WorkspaceRows(props: {
  readonly workspace: WorkspaceState;
  readonly onChange: () => void;
}) {
  const { localServer, dialogs, notifications, account } = useWorkbench();
  const { t } = useTranslation();
  const who = useAccount(account);
  const me = who.status === "signedIn" ? who.name.toLowerCase() : undefined;
  const [login, setLogin] = useState("");
  const [busy, setBusy] = useState(false);
  /** How adding the name last given went, under the box, until another is typed. */
  const [added, setAdded] = useState<{ readonly said: AddedSaid; readonly login: string }>();
  const { people, manage, http, machine, sameSite, callback } = props.workspace;
  if (!localServer) return null;
  const copy = (text: string) =>
    void copyText(text).then((done) =>
      notifications.push(
        t(done ? "settings.localServer.copied" : "settings.localServer.copyFailed"),
      ),
    );
  const given = login.trim().replace(/^@/, "");
  const invalid = given !== "" && !GITHUB_LOGIN.test(given);
  const deployer = people.find((each) => each.deployer);
  const add = async () => {
    if (given === "" || invalid) return;
    setBusy(true);
    setAdded(undefined);
    try {
      const done = await localServer.addPerson(given);
      // What is not on the list stays in the box, to be put right.
      if (done === "added" || done === "unchecked" || done === "there") setLogin("");
      if (done !== "added") setAdded({ said: done, login: given });
      props.onChange();
    } catch (error) {
      console.warn("Someone could not be put on the list", error);
      setAdded({ said: "failed", login: given });
    } finally {
      setBusy(false);
    }
  };
  const addedProblem =
    added?.said === "missing" || added?.said === "notPerson" || added?.said === "failed";
  const remove = async (person: WorkspacePerson) => {
    const sure = await dialogs.confirm({
      title: t("settings.localServer.workspace.removeTitle", { login: person.login }),
      message: t("settings.localServer.workspace.removeMessage", { login: person.login }),
      confirm: t("settings.localServer.workspace.remove"),
      danger: true,
    });
    if (!sure) return;
    await localServer.removePerson(person.key).then(props.onChange, (error: unknown) => {
      console.warn("Someone could not be taken off the list", error);
      notifications.push(t("settings.localServer.workspace.removeFailed"));
    });
  };
  return (
    <>
      {(http || sameSite) && (
        <SettingRow
          id="server.http"
          below={
            <>
              {http && (
                <span className={styles.attention} data-testid="server-http">
                  <TriangleAlert size={13} aria-hidden />
                  {t("settings.localServer.workspace.http")}
                </span>
              )}
              {sameSite && (
                <span className={styles.attention} data-testid="server-same-site">
                  <TriangleAlert size={13} aria-hidden />
                  {t("settings.localServer.workspace.sameSite", { site: sameSite.site })}
                </span>
              )}
            </>
          }
        />
      )}
      {callback !== undefined && (
        <SettingRow
          id="server.callback"
          below={
            <code className={styles.path} data-testid="server-callback">
              {callback}
            </code>
          }
        >
          <Button onClick={() => copy(callback)}>
            <Copy size={13} aria-hidden /> {t("settings.localServer.copyAddress")}
          </Button>
        </SettingRow>
      )}
      <SettingRow
        id="server.people"
        wide
        help={
          manage
            ? undefined
            : t("settings.localServer.workspace.onlyDeployer", {
                login: deployer?.login ?? "",
              })
        }
        below={
          <>
            <ul className={styles.people} data-testid="server-people">
              {machine && (
                // The person of the computer it runs on: of it whatever the list says.
                <li className={styles.person} data-testid="server-machine">
                  <span className={styles.personName}>
                    {machine.login ?? t("settings.localServer.workspace.machineName")}
                  </span>
                  {machine.login !== null && machine.login.toLowerCase() === me && (
                    <span className={styles.you}>{t("settings.localServer.workspace.you")}</span>
                  )}
                  {machine.login !== null && (
                    <span className={styles.tag}>
                      {t("settings.localServer.workspace.machine")}
                    </span>
                  )}
                  <span className={styles.notSeen}>
                    {t(
                      machine.login === null
                        ? "settings.localServer.workspace.machineNoGitHub"
                        : "settings.localServer.workspace.machineHelp",
                    )}
                  </span>
                </li>
              )}
              {people.map((person) => (
                <li key={person.key} className={styles.person} data-testid="server-person">
                  <span className={styles.personName}>{person.login}</span>
                  {person.login.toLowerCase() === me && (
                    <span className={styles.you}>{t("settings.localServer.workspace.you")}</span>
                  )}
                  {person.deployer && (
                    <span className={styles.tag}>
                      {t("settings.localServer.workspace.deployer")}
                    </span>
                  )}
                  {!person.seen && (
                    <span className={styles.notSeen}>
                      {t("settings.localServer.workspace.notSeen")}
                    </span>
                  )}
                  {person.fixed && !person.deployer && (
                    // Why there is no way to take them off here, where the way to take them off is.
                    <span className={styles.fixed} data-testid="server-person-fixed">
                      <Lock size={11} aria-hidden />
                      {t("settings.localServer.workspace.fixed")}
                    </span>
                  )}
                  {manage && !person.fixed && (
                    <button
                      type="button"
                      className={styles.personRemove}
                      aria-label={t("settings.localServer.workspace.removeOf", {
                        login: person.login,
                      })}
                      onClick={() => void remove(person)}
                    >
                      {t("settings.localServer.workspace.remove")}
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {manage && (
              <form
                className={styles.addPerson}
                onSubmit={(event) => {
                  event.preventDefault();
                  void add();
                }}
              >
                <input
                  className={`${styles.input} ${styles.loginInput}`}
                  value={login}
                  placeholder={t("settings.localServer.workspace.loginHint")}
                  aria-label={t("settings.localServer.workspace.login")}
                  aria-invalid={invalid || addedProblem}
                  aria-describedby={
                    invalid
                      ? "workspace-login-invalid"
                      : added
                        ? "workspace-login-added"
                        : undefined
                  }
                  spellCheck={false}
                  autoComplete="off"
                  data-testid="server-person-login"
                  onChange={(event) => {
                    setLogin(event.target.value);
                    setAdded(undefined);
                  }}
                />
                <button
                  type="submit"
                  className={styles.button}
                  disabled={busy || given === "" || invalid}
                  data-testid="server-person-add"
                >
                  {t("settings.localServer.workspace.add")}
                </button>
                {invalid && (
                  <span className={styles.invalid} id="workspace-login-invalid">
                    {t("settings.localServer.workspace.loginInvalid")}
                  </span>
                )}
                {/* Always there, so that what it comes to say is read out. */}
                <span
                  className={
                    added === undefined
                      ? styles.addedNone
                      : addedProblem
                        ? styles.invalid
                        : added.said === "unchecked"
                          ? styles.addedCheck
                          : styles.addedNote
                  }
                  id="workspace-login-added"
                  role="status"
                  data-testid="server-person-added"
                  data-said={added?.said}
                >
                  {added &&
                    t(`settings.localServer.workspace.added.${added.said}`, {
                      login: added.login,
                    })}
                </span>
              </form>
            )}
          </>
        }
      />
    </>
  );
}

/**
 * The master key, which seals the keys of AI services kept on the server: until a copy was saved,
 * what it is for and a way to save one; then how it stands, and another copy if wanted. Where it
 * was made again as the server started, the keys sealed before are lost, and that is said.
 */
function MasterKeyRow(props: { readonly state: LocalServerState; readonly onChange: () => void }) {
  const { localServer, notifications } = useWorkbench();
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const key = props.state.masterKey;
  if (!localServer || !key) return null;
  const save = async () => {
    setBusy(true);
    try {
      const text = await localServer.masterKey();
      const url = URL.createObjectURL(new Blob([text], { type: "application/octet-stream" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `animaquill-master-${key.fingerprint.slice(0, 8)}.key`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      await localServer.keySaved(key.fingerprint);
      props.onChange();
    } catch (error) {
      console.warn("The master key could not be saved", error);
      notifications.push(t("settings.localServer.keySaveFailed"));
    } finally {
      setBusy(false);
    }
  };
  const already = async () => {
    await localServer.keySaved(key.fingerprint).then(props.onChange, (error: unknown) => {
      console.warn("The master key could not be noted as saved", error);
      notifications.push(t("settings.localServer.keySaveFailed"));
    });
  };
  return (
    <SettingRow
      id="server.masterKey"
      help={key.saved ? t("settings.localServer.keySavedHelp") : undefined}
      below={
        <>
          {key.madeAgain && (
            <span className={styles.warning} data-testid="server-key-made-again">
              <TriangleAlert size={13} aria-hidden />
              {t("settings.localServer.keyMadeAgain")}
            </span>
          )}
          {!key.saved && (
            <span className={styles.attention} data-testid="server-key-unsaved">
              {t("settings.localServer.keyUnsaved")}
            </span>
          )}
          <code className={styles.path} data-testid="server-key-path">
            {key.path}
          </code>
        </>
      }
    >
      <span className={styles.buttons}>
        {!key.saved && (
          <button type="button" className={styles.link} onClick={() => void already()}>
            {t("settings.localServer.keyAlready")}
          </button>
        )}
        <Button testId="server-key-save" disabled={busy} onClick={() => void save()}>
          {t(key.saved ? "settings.localServer.keySaveAgain" : "settings.localServer.keySave")}
        </Button>
      </span>
    </SettingRow>
  );
}

/** The steps of saving to GitHub with an App of people's own, in their order. */
type GitHubStep = "app" | "install" | "connect";
const GITHUB_STEPS: readonly GitHubStep[] = ["app", "install", "connect"];

/** A name of an organization on GitHub, as GitHub allows it. */
const ORGANIZATION = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;

/** What people type in a terminal to start the server on this computer again. */
const START_COMMAND = "npx animaquill";

/** Which step is next: undefined once all are done. */
const nextStepOf = (github: LocalGitHubState): GitHubStep | undefined =>
  !github.app || github.running !== "on" || github.missing || (github.clock && !github.clock.known)
    ? "app"
    : github.installations.length === 0
      ? "install"
      : !github.connected
        ? "connect"
        : undefined;

/** An address without what people need not read: `127.0.0.1:7651` of `http://127.0.0.1:7651/…`. */
const hostOf = (address: string) => {
  try {
    return new URL(address).host;
  } catch {
    return address;
  }
};

/**
 * Saving projects to GitHub on the server on this computer:
 * three steps, one after the other, each with how it stands: making a GitHub App of one's own
 * (on GitHub, by its manifest; the server starts again with it), installing it on the accounts
 * where the repositories are to be, and connecting one's account of GitHub. The step that is next
 * has its button; what came back from GitHub, and what went wrong, is said at the step it is of.
 * Each step done can be gone back on: another App in place of this one (its files kept), the
 * account disconnected; and what keeps GitHub from coming back here (the App gone on GitHub, the
 * server on another port than the App has) is said where it stops people, with the way out.
 */
function GitHubSetup(props: {
  readonly github: LocalGitHubState;
  readonly onChange: () => Promise<void>;
}) {
  const workbench = useWorkbench();
  const { localServer, dialogs, notifications } = workbench;
  const { t } = useTranslation();
  const { github, onChange } = props;
  const next = nextStepOf(github);
  // What brought this page back, once: said at the step that is next now.
  const [outcome, setOutcome] = useState<LocalGitHubOutcome | undefined>(() =>
    workbench.takeGitHubOutcome(),
  );
  const [busy, setBusy] = useState(false);
  /** The step whose button left for GitHub: the page goes in a moment. */
  const [leaving, setLeaving] = useState<GitHubStep>();
  const [problem, setProblem] = useState<string>();
  const [organization, setOrganization] = useState<string>();
  /** People went to change the App's addresses on GitHub: the addresses to give it, shown. */
  const [fixing, setFixing] = useState(false);
  // Back from GitHub without an answer (its page left with Back): the buttons work again.
  useEffect(() => {
    const again = () => {
      setBusy(false);
      setLeaving(undefined);
    };
    window.addEventListener("pageshow", again);
    return () => window.removeEventListener("pageshow", again);
  }, []);
  // While the server starts again, how it stands is asked again.
  useEffect(() => {
    if (github.running !== "starting") return;
    const timer = setTimeout(() => void onChange(), 1500);
    return () => clearTimeout(timer);
  }, [github, onChange]);
  if (!localServer) return null;

  const run = async (step: () => Promise<void> | void, failed: string) => {
    setBusy(true);
    setProblem(undefined);
    setOutcome(undefined);
    try {
      await step();
      setBusy(false);
    } catch (error) {
      console.warn("A step of setting up GitHub did not go", error);
      setProblem(failed);
      setBusy(false);
      setLeaving(undefined);
    }
  };
  /** Leaves for GitHub from the button of `step`: it says so until the page goes. */
  const leave = async (step: GitHubStep, go: () => Promise<void> | void, failed: string) => {
    setLeaving(step);
    setBusy(true);
    setProblem(undefined);
    setOutcome(undefined);
    try {
      // The page goes once this is done: the button says so until then.
      await go();
    } catch (error) {
      console.warn("A step of setting up GitHub did not go", error);
      setProblem(failed);
      setBusy(false);
      setLeaving(undefined);
    }
  };
  const orgInvalid =
    organization !== undefined && organization !== "" && !ORGANIZATION.test(organization);
  const copy = (text: string) =>
    void copyText(text).then((done) =>
      notifications.push(
        t(done ? "settings.localServer.copied" : "settings.localServer.copyFailed"),
      ),
    );

  const checkInstalled = () =>
    run(async () => {
      await localServer.checkInstallations();
      await onChange();
    }, t("settings.localServer.github.checkFailed"));
  /** Asks again how it stands: GitHub about the App, then the server, which may be back by now. */
  const checkApp = () =>
    run(async () => {
      await localServer.checkGitHubApp().catch((error: unknown) => {
        console.warn("GitHub was not asked about the App", error);
      });
      await onChange();
    }, t("settings.localServer.failed"));
  const disconnect = async () => {
    const login = github.connected?.login ?? "";
    const sure = await dialogs.confirm({
      title: t("settings.localServer.github.disconnectTitle", { login }),
      message: t("settings.localServer.github.disconnectMessage"),
      confirm: t("settings.localServer.github.disconnect"),
    });
    if (!sure) return;
    await run(async () => {
      await localServer.disconnectGitHub();
      // Where new projects go follows the account at once: here, not GitHub.
      await workbench.account?.refresh(true);
      await onChange();
    }, t("settings.localServer.github.disconnectFailed"));
  };
  const replace = async () => {
    const sure = await dialogs.confirm({
      title: t("settings.localServer.github.replaceTitle"),
      message: github.app
        ? t("settings.localServer.github.replaceMessage", { slug: github.app.slug })
        : t("settings.localServer.github.replaceUnreadable"),
      confirm: t("settings.localServer.github.replace"),
    });
    if (!sure) return;
    await run(async () => {
      const folder = await localServer.replaceGitHubApp();
      setFixing(false);
      notifications.push(t("settings.localServer.github.replaced", { folder }));
      await onChange();
    }, t("settings.localServer.github.replaceFailed"));
  };
  const addressChanged = () =>
    run(async () => {
      await localServer.gitHubAddressChanged();
      setFixing(false);
      await onChange();
    }, t("settings.localServer.github.addressFailed"));

  /** A line that something went wrong, for screen readers too, as it comes. */
  const alert = (text: string, testId = "github-step-problem") => (
    <span className={styles.warning} role="alert" data-testid={testId}>
      <TriangleAlert size={13} aria-hidden />
      {text}
    </span>
  );
  /** A short grey line of what a step is for, under its name, while it is the one to do. */
  const why = (text: string) => <span className={styles.stepWhy}>{text}</span>;

  /** What came back, or went wrong, at the step it is of: the one that is next. */
  const said = (step: GitHubStep) => {
    if (step !== next) return null;
    const text =
      problem ??
      (outcome && outcome !== "created" && outcome !== "installed" && outcome !== "connected"
        ? t(`settings.localServer.github.outcome.${step}.${outcome}`, {
            defaultValue: t(`settings.localServer.github.outcome.${outcome}`),
          })
        : undefined);
    return text ? alert(text) : null;
  };

  /** A button that leaves for GitHub: while it does, it says so. */
  const leaveButton = (
    step: GitHubStep,
    label: string,
    onClick: () => void,
    testId: string,
    disabled = false,
  ) => (
    <button
      type="button"
      className={`${styles.button} ${styles.primary}`}
      data-testid={testId}
      disabled={busy || disabled}
      aria-busy={leaving === step}
      onClick={onClick}
    >
      {leaving === step ? (
        <>
          <Loader size={13} className={styles.spin} aria-hidden />{" "}
          {t("settings.localServer.github.leaving")}
        </>
      ) : (
        label
      )}
    </button>
  );

  /**
   * The App on GitHub sends people back to the address of another port: said where it stops them,
   * with the two ways out, and the addresses to give it there, each to copy.
   */
  const moved = github.moved && github.app && github.running === "on" && !github.missing && (
    <span className={styles.moved} data-testid="github-moved">
      <span className={styles.warning}>
        <TriangleAlert size={13} aria-hidden />
        {t("settings.localServer.github.moved", {
          registered: hostOf(github.moved.registered),
          current: hostOf(github.moved.current),
        })}
      </span>
      <span className={styles.stepLinks}>
        <a
          className={styles.link}
          href={github.app.settingsUrl}
          target="_blank"
          rel="noreferrer"
          onClick={() => setFixing(true)}
        >
          {t("settings.localServer.github.fixAddress")}
          <ExternalLink size={12} aria-hidden />
        </a>
        <button
          type="button"
          className={styles.link}
          disabled={busy}
          onClick={() => void replace()}
        >
          {t("settings.localServer.github.replace")}
        </button>
      </span>
      {fixing && (
        <span className={styles.addresses} data-testid="github-addresses">
          {(["callbackUrl", "setupUrl"] as const).map((field) => (
            <span key={field} className={styles.address}>
              <span className={styles.addressName}>
                {t(`settings.localServer.github.${field}`)}
              </span>
              <span className={styles.command}>
                <code>{github.moved!.current}</code>
                <button
                  type="button"
                  className={styles.iconButton}
                  aria-label={t("settings.localServer.github.copyAddress", {
                    field: t(`settings.localServer.github.${field}`),
                  })}
                  title={t("settings.localServer.github.copyAddress", {
                    field: t(`settings.localServer.github.${field}`),
                  })}
                  onClick={() => copy(github.moved!.current)}
                >
                  <Copy size={13} aria-hidden />
                </button>
              </span>
            </span>
          ))}
          <span>
            <button
              type="button"
              className={`${styles.button} ${styles.primary}`}
              data-testid="github-address-changed"
              disabled={busy}
              onClick={() => void addressChanged()}
            >
              {t("settings.localServer.github.addressChanged")}
            </button>
          </span>
        </span>
      )}
    </span>
  );

  /**
   * This computer's clock is off GitHub's, which the server makes up for for now: said where it is
   * seen, with the way to ask again once it is right.
   */
  const clockNote = github.clock?.known && github.app && github.running === "on" && (
    <span className={styles.moved} data-testid="github-clock">
      <span className={styles.warning}>
        <TriangleAlert size={13} aria-hidden />
        {t("settings.localServer.github.clockMadeUp", { minutes: github.clock.minutes })}
      </span>
      <span className={styles.stepLinks}>
        <button
          type="button"
          className={styles.link}
          data-testid="github-clock-recheck"
          disabled={busy}
          onClick={() => void checkApp()}
        >
          {t("settings.localServer.github.recheck")}
        </button>
      </span>
    </span>
  );

  const recheck = (testId: string, asLink = false) => (
    <button
      type="button"
      className={asLink ? styles.link : styles.button}
      data-testid={testId}
      disabled={busy}
      onClick={() => void checkApp()}
    >
      {t("settings.localServer.github.recheck")}
    </button>
  );

  /** What the first step says while it is the one to do, besides its button. */
  const appNow = (): ReactNode => {
    if (github.running === "starting") return null;
    if (github.unreadable && !github.app)
      return alert(t("settings.localServer.github.unreadable"), "github-unreadable");
    if (github.running === "failed")
      return (
        <>
          {alert(
            github.app
              ? t("settings.localServer.github.restartFailed")
              : t("settings.localServer.github.restartFailedBare"),
            "github-restart-failed",
          )}
          {github.problem && <span className={styles.stepWhy}>{github.problem}</span>}
          <span className={styles.stepWhy}>{t("settings.localServer.github.startAgain")}</span>
          <span className={styles.command}>
            <code>{START_COMMAND}</code>
            <button
              type="button"
              className={styles.iconButton}
              aria-label={t("settings.localServer.copyCommand")}
              title={t("settings.localServer.copyCommand")}
              onClick={() => copy(START_COMMAND)}
            >
              <Copy size={13} aria-hidden />
            </button>
          </span>
        </>
      );
    if (github.clock && !github.clock.known)
      return alert(
        t("settings.localServer.github.clockOff", { minutes: github.clock.minutes }),
        "github-clock",
      );
    if (github.missing) return alert(t("settings.localServer.github.missing"), "github-missing");
    return (
      <>
        {why(t("settings.localServer.github.appWhy"))}
        {orgInvalid && (
          <span className={styles.invalid} id="github-org-invalid">
            {t("settings.localServer.github.organizationInvalid")}
          </span>
        )}
      </>
    );
  };

  const summary: Record<GitHubStep, ReactNode> = {
    app: github.app ? (
      <>
        {t(
          github.app.owner.type === "Organization"
            ? "settings.localServer.github.appOfOrg"
            : "settings.localServer.github.appMade",
          { slug: github.app.slug, owner: github.app.owner.login },
        )}
        <a className={styles.link} href={github.app.settingsUrl} target="_blank" rel="noreferrer">
          {t("settings.localServer.github.onGitHub")}
          <ExternalLink size={12} aria-hidden />
        </a>
        <button
          type="button"
          className={styles.link}
          data-testid="github-replace"
          disabled={busy}
          onClick={() => void replace()}
        >
          {t("settings.localServer.github.replace")}
        </button>
      </>
    ) : null,
    install:
      github.installations.length > 0 ? (
        <>
          {t("settings.localServer.github.installedOn", {
            accounts: github.installations.map((each) => each.account).join("、"),
          })}
          {github.installUrl && (
            <a className={styles.link} href={github.installUrl} target="_blank" rel="noreferrer">
              {t("settings.localServer.github.manage")}
              <ExternalLink size={12} aria-hidden />
            </a>
          )}
          <button
            type="button"
            className={styles.link}
            disabled={busy}
            onClick={() => void checkInstalled()}
          >
            {t("settings.localServer.github.recheck")}
          </button>
        </>
      ) : null,
    connect: github.connected ? (
      <>
        {t("settings.localServer.github.connectedAs", { login: github.connected.login })}
        <button
          type="button"
          className={styles.link}
          data-testid="github-disconnect"
          disabled={busy}
          onClick={() => void disconnect()}
        >
          {t("settings.localServer.github.disconnect")}
        </button>
      </>
    ) : null,
  };

  const appAction = (): ReactNode => {
    if (github.running === "starting")
      return (
        <span className={styles.status} role="status" data-testid="github-starting">
          <Loader size={13} className={styles.spin} aria-hidden />
          {t(
            github.app
              ? "settings.localServer.github.starting"
              : "settings.localServer.github.restarting",
          )}
        </span>
      );
    if (github.unreadable && !github.app)
      return (
        <button
          type="button"
          className={`${styles.button} ${styles.primary}`}
          data-testid="github-replace"
          disabled={busy}
          onClick={() => void replace()}
        >
          {t("settings.localServer.github.replace")}
        </button>
      );
    if (github.running === "failed")
      return (
        <span className={styles.stepAction}>
          {github.app && (
            <button
              type="button"
              className={styles.link}
              data-testid="github-replace"
              disabled={busy}
              onClick={() => void replace()}
            >
              {t("settings.localServer.github.replace")}
            </button>
          )}
          {recheck("github-recheck")}
        </span>
      );
    if (github.clock && !github.clock.known)
      return (
        <button
          type="button"
          className={`${styles.button} ${styles.primary}`}
          data-testid="github-recheck"
          disabled={busy}
          onClick={() => void checkApp()}
        >
          {t("settings.localServer.github.recheck")}
        </button>
      );
    if (github.missing)
      return (
        <span className={styles.stepAction}>
          {recheck("github-recheck", true)}
          <button
            type="button"
            className={`${styles.button} ${styles.primary}`}
            data-testid="github-replace"
            disabled={busy}
            onClick={() => void replace()}
          >
            {t("settings.localServer.github.replace")}
          </button>
        </span>
      );
    return (
      <span className={styles.stepAction}>
        {organization === undefined ? (
          <button type="button" className={styles.link} onClick={() => setOrganization("")}>
            {t("settings.localServer.github.inOrganization")}
          </button>
        ) : (
          <input
            className={`${styles.input} ${styles.organization}`}
            value={organization}
            placeholder={t("settings.localServer.github.organizationHint")}
            aria-label={t("settings.localServer.github.organization")}
            aria-invalid={orgInvalid}
            aria-describedby={orgInvalid ? "github-org-invalid" : undefined}
            spellCheck={false}
            autoFocus
            onChange={(event) => setOrganization(event.target.value.trim())}
            onKeyDown={(event) => {
              if (event.key === "Escape") setOrganization(undefined);
            }}
          />
        )}
        {leaveButton(
          "app",
          t("settings.localServer.github.make"),
          () =>
            void leave(
              "app",
              () => localServer.makeGitHubApp(organization || undefined),
              t("settings.localServer.github.makeFailed"),
            ),
          "github-make-app",
          orgInvalid,
        )}
      </span>
    );
  };

  /** The buttons of the step that is next. */
  const actionOf = (step: GitHubStep): ReactNode => {
    if (step === "app") return appAction();
    if (step === "connect")
      return leaveButton(
        "connect",
        t(
          outcome === "taken"
            ? "settings.localServer.github.connectAgain"
            : "settings.localServer.github.connect",
        ),
        () =>
          void leave(
            "connect",
            () => localServer.connectGitHub(),
            t("settings.localServer.github.connectFailed"),
          ),
        "github-connect",
      );
    return (
      <span className={styles.stepAction}>
        {github.app && (
          <button
            type="button"
            className={styles.link}
            data-testid="github-check-installed"
            disabled={busy}
            onClick={() => void checkInstalled()}
          >
            {t("settings.localServer.github.recheck")}
          </button>
        )}
        {leaveButton(
          "install",
          t("settings.localServer.github.install"),
          () =>
            void leave(
              "install",
              () => localServer.installGitHubApp(),
              t("settings.localServer.github.leaveFailed"),
            ),
          "github-install",
        )}
      </span>
    );
  };

  return (
    <>
      <RowsHeading>GitHub</RowsHeading>
      <SettingRow
        id="server.github"
        wide
        help={
          next === undefined
            ? t("settings.localServer.github.doneHelp")
            : t("settings.localServer.github.help")
        }
        below={
          <>
            <ol className={styles.steps} data-testid="github-steps">
              {GITHUB_STEPS.map((step, index) => {
                const done = next === undefined || GITHUB_STEPS.indexOf(next) > index;
                const current = step === next;
                return (
                  <li
                    key={step}
                    className={styles.step}
                    data-step={step}
                    data-state={done ? "done" : current ? "current" : "later"}
                    aria-current={current ? "step" : undefined}
                  >
                    <span className={styles.stepMark} aria-hidden>
                      {done ? <Check size={12} strokeWidth={3} /> : index + 1}
                    </span>
                    <span className={styles.stepWords}>
                      <span className={styles.stepName}>
                        {t(`settings.localServer.github.step.${step}`)}
                        {done && (
                          <span className={styles.srOnly}>
                            {t("settings.localServer.github.stepDone")}
                          </span>
                        )}
                      </span>
                      {done && summary[step] && (
                        <span className={styles.status} data-testid={`github-${step}-done`}>
                          {summary[step]}
                        </span>
                      )}
                      {current && step === "app" && appNow()}
                      {current &&
                        step === "connect" &&
                        !problem &&
                        !outcome &&
                        why(t("settings.localServer.github.connectWhy"))}
                      {said(step)}
                      {current && step !== "app" && clockNote}
                      {current && step !== "app" && moved}
                    </span>
                    {current && <span className={styles.stepControl}>{actionOf(step)}</span>}
                  </li>
                );
              })}
            </ol>
            {next === undefined && (clockNote || moved) && (
              <div className={styles.stepsNote}>
                {clockNote}
                {moved}
              </div>
            )}
          </>
        }
      />
      {next === undefined && <MoveHereRow />}
    </>
  );
}

/**
 * Once the server saves to GitHub: the projects still saved to its own repositories, with the way
 * to move them all at once (the design of moving, 2.4), and how the moves on their way go: the one
 * in hand and how many wait their turn; each that stopped by its name, with why and the way to it,
 * or, where several stopped, in one line that opens to them (said once where GitHub's large file
 * storage is full for all of them, with where to see it).
 */
function MoveHereRow() {
  const workbench = useWorkbench();
  const { movesOverview } = workbench;
  const { t } = useTranslation();
  const snapshot = useSyncExternalStore(
    movesOverview?.subscribe ?? noSubscription,
    movesOverview?.getSnapshot ?? nothing,
  );
  useEffect(() => movesOverview?.look(), [movesOverview]);
  const [now] = useState(() => Date.now());
  const overview = snapshot?.overview;
  if (!movesOverview || !overview) return null;
  const here = overview.here.length;
  const moves = overview.moves;
  const stopped = moves.filter((move) => move.phase === "stopped");
  const queued = moves.filter((move) => move.phase !== "stopped" && move.queued !== undefined);
  const inHand = moves.filter((move) => move.phase !== "stopped" && move.queued === undefined);
  if (here === 0 && moves.length === 0) return null;
  const words = { interpolation: { escapeValue: false } } as const;
  /** The first few by name, and "等" where there are more. */
  const namesOf = (list: readonly (typeof moves)[number][], percent: boolean) =>
    `${list
      .slice(0, 3)
      .map((move) => `「${move.name}」${percent ? `${move.percent ?? 0}%` : ""}`)
      .join("、")}${list.length > 3 ? t("settings.localServer.moveHere.andMore") : ""}`;
  const show = async (move: (typeof moves)[number]) => {
    workbench.settingsNav.close();
    if (await workbench.cloud?.openCloudProject(move.id, { name: move.name }))
      workbench.cloudPanel.set(true);
  };
  const lineOf = (move: (typeof moves)[number]) =>
    moveLine(
      {
        phase: move.phase,
        ...(move.reason !== undefined && { reason: move.reason }),
        ...(move.target !== undefined && { target: { fullName: move.target, url: "" } }),
      },
      { now, file: (file) => ({ name: fileNameOf(file) }) },
      t,
    );
  const stoppedRow = (move: (typeof moves)[number]) => (
    <span key={move.id} className={styles.warning} data-testid="server-move-stopped">
      <TriangleAlert size={13} aria-hidden />
      <span>
        {t("settings.localServer.moveHere.stopped", {
          name: move.name,
          line: lineOf(move)?.text ?? "",
          ...words,
        })}{" "}
        <button type="button" className={styles.link} onClick={() => void show(move)}>
          {t("settings.localServer.moveHere.show")}
        </button>
      </span>
    </span>
  );
  // GitHub's storage full for more than one: said once, with where to see it.
  const quota = stopped.filter((move) => move.reason === "githubQuota");
  const others = stopped.filter((move) => move.reason !== "githubQuota");
  const together = stopped.length > 3;
  return (
    <SettingRow
      id="server.moveHere"
      help={
        here > 0
          ? t("settings.localServer.moveHere.left", { count: here })
          : t("settings.localServer.moveHere.none")
      }
      below={
        moves.length > 0 && (
          <span className={styles.moveList} data-testid="server-moves">
            {inHand.length + queued.length > 0 && (
              <span className={styles.status} data-testid="server-moves-going">
                {inHand.length > 0 && queued.length > 0
                  ? t("settings.localServer.moveHere.goingQueued", {
                      names: namesOf(inHand, true),
                      queued: queued.length,
                      ...words,
                    })
                  : inHand.length > 0
                    ? t("settings.localServer.moveHere.going", {
                        count: inHand.length,
                        names: namesOf(inHand, true),
                        ...words,
                      })
                    : t("settings.localServer.moveHere.queued", {
                        count: queued.length,
                        names: namesOf(queued, false),
                        ...words,
                      })}
              </span>
            )}
            {quota.length > 1 && (
              <span className={styles.warning} data-testid="server-moves-quota">
                <TriangleAlert size={13} aria-hidden />
                <span>
                  {t("settings.localServer.moveHere.quota", {
                    count: quota.length,
                    names: namesOf(quota, false),
                    ...words,
                  })}{" "}
                  <a
                    className={styles.link}
                    href={GITHUB_BILLING}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {t("storage.uploads.dialog.seeQuota")}
                  </a>
                </span>
              </span>
            )}
            {together ? (
              <details className={styles.moveGroup} data-testid="server-moves-stopped">
                <summary className={styles.warning}>
                  <TriangleAlert size={13} aria-hidden />
                  {t("settings.localServer.moveHere.stoppedMany", { count: stopped.length })}
                </summary>
                {stopped.map(stoppedRow)}
              </details>
            ) : (
              [...(quota.length > 1 ? [] : quota), ...others].map(stoppedRow)
            )}
          </span>
        )
      }
    >
      {here > 0 && (
        <Button onClick={() => void workbench.moveMany().then(() => movesOverview.refresh())}>
          {t("move.action")}
        </Button>
      )}
    </SettingRow>
  );
}

const noSubscription = () => () => {};
const nothing = () => undefined;

/** What an upgrade of the database left of the version before, each with a way to take it away. */
function OldDatabasesRow(props: {
  readonly state: LocalServerState;
  readonly onChange: () => void;
}) {
  const { localServer, dialogs, notifications } = useWorkbench();
  const { t } = useTranslation();
  if (!localServer || props.state.old.length === 0) return null;
  const remove = async (name: string, major: number) => {
    const sure = await dialogs.confirm({
      title: t("settings.localServer.oldDeleteTitle", { major }),
      message: t("settings.localServer.oldDeleteMessage", { name }),
      confirm: t("settings.localServer.oldDelete"),
      danger: true,
    });
    if (!sure) return;
    await localServer.removeOld(name).then(props.onChange, (error: unknown) => {
      console.warn("The database of the version before could not be taken away", error);
      notifications.push(t("settings.localServer.oldDeleteFailed"));
    });
  };
  return (
    <>
      {props.state.old.map((each) => (
        <SettingRow
          key={each.name}
          id="server.old"
          name={t("settings.localServer.oldName", { major: each.major })}
          below={
            <span className={styles.status} data-testid="server-old">
              <code className={styles.path}>{each.name}</code>
              {bytesText(each.bytes)}
            </span>
          }
        >
          <Button danger onClick={() => void remove(each.name, each.major)}>
            {t("settings.localServer.oldDelete")}
          </Button>
        </SettingRow>
      ))}
    </>
  );
}

/** How much of the cloud space the account has used, of what it was given, read-only. */
function SpaceRow() {
  const { account } = useWorkbench();
  const { t } = useTranslation();
  const [space, setSpace] = useState<AccountSpace | "failed">();
  const read = useCallback(() => {
    account?.space?.().then(setSpace, (error: unknown) => {
      console.warn("The cloud space of the account could not be read", error);
      setSpace("failed");
    });
  }, [account]);
  useEffect(read, [read]);
  if (!account?.space) return null;
  // Where there is none, nothing to say: only what there is.
  if (space !== undefined && space !== "failed" && (space.mode === "off" || space.limit === 0))
    return null;
  const text =
    space === undefined
      ? t("settings.space.reading")
      : space === "failed"
        ? t("settings.space.failed")
        : space.mode === "off"
          ? t("settings.space.off")
          : space.limit === 0
            ? t("settings.space.none")
            : space.limit === null
              ? t("settings.space.usedOnly", { used: formatBytes(t, space.used) })
              : t(space.mode === "readonly" ? "settings.space.readonly" : "settings.space.used", {
                  used: formatBytes(t, space.used),
                  limit: formatBytes(t, space.limit),
                });
  return (
    <SettingRow
      id="account.space"
      below={
        <span className={styles.status} data-testid="settings-space">
          {text}
          {space === "failed" && (
            <button
              type="button"
              className={styles.link}
              onClick={() => {
                setSpace(undefined);
                read();
              }}
            >
              {t("cloudSync.retry")}
            </button>
          )}
        </span>
      }
    />
  );
}

// ---- 存储和数据

export function StorageGroup() {
  const workbench = useWorkbench();
  const { t } = useTranslation();
  // Online, keys and conversations are the backend's: what this computer keeps of them goes with
  // everything else of the account here (2.1).
  const online = workbench.mode === "online";
  return (
    <GroupPage title={t("settings.groups.storage")}>
      {workbench.persistence && <PersistRow />}
      {!online && <KeysRow />}
      {!online && workbench.chatStore?.usage && <ChatsRow />}
      <UndoRow />
      <UsageRow />
      {workbench.leftOver && <LeftOverRow />}
      {workbench.canClearHere && <ClearHereRow />}
    </GroupPage>
  );
}

/**
 * What an editor of before the modes left here, as it may have had changes no backend has (O1):
 * only where there is any, with how much it takes, and a way to take it away, once people know
 * what goes with it.
 */
function LeftOverRow() {
  const { leftOver, dialogs, notifications } = useWorkbench();
  const { t } = useTranslation();
  const [found, setFound] = useState<
    { bytes: number; contents: LeftOverContents | undefined } | "none"
  >();
  const [busy, setBusy] = useState(false);
  const read = useCallback(() => {
    if (!leftOver) return;
    void (async () => {
      try {
        if ((await leftOver.databases()).length === 0) {
          setFound("none");
          return;
        }
        const bytes = await leftOver.bytes().catch(() => 0);
        // What cannot be read could have anything in it: said so.
        const contents = await leftOver.contents().catch((error: unknown) => {
          console.warn("What the editor kept before could not be read", error);
          return undefined;
        });
        setFound({ bytes, contents });
      } catch (error) {
        console.warn("What the editor kept before could not be read", error);
        setFound("none");
      }
    })();
  }, [leftOver]);
  useEffect(read, [read]);
  if (!leftOver || found === undefined || found === "none") return null;
  const remove = async () => {
    const { contents } = found;
    // What goes with it that is nowhere else, each with how many.
    const lost = contents
      ? (["changes", "projects", "keys", "chats"] as const)
          .filter((what) => contents[what] > 0)
          .map((what) => t(`settings.leftOver.lost.${what}`, { count: contents[what] }))
      : [];
    const sure = await dialogs.confirm({
      title: t("settings.leftOver.title"),
      message: !contents
        ? t("settings.leftOver.unreadable")
        : lost.length > 0
          ? t("settings.leftOver.lostMessage", { list: lost.join("、") })
          : t("settings.leftOver.message"),
      confirm: t("settings.leftOver.confirm"),
      danger: true,
    });
    if (!sure) return;
    setBusy(true);
    try {
      const left = await leftOver.drop();
      notifications.push(t(left.length > 0 ? "settings.leftOver.held" : "settings.leftOver.done"));
    } catch (error) {
      console.warn("What the editor kept before could not be taken away", error);
      notifications.push(t("settings.leftOver.failed"));
    } finally {
      setBusy(false);
      read();
    }
  };
  return (
    <SettingRow
      id="storage.leftOver"
      name={
        <span data-testid="settings-left-over">
          {t("settings.leftOver.line", { size: formatBytes(t, found.bytes) })}
        </span>
      }
    >
      <Button danger disabled={busy} onClick={() => void remove()}>
        {t("settings.leftOver.remove")}
      </Button>
    </SettingRow>
  );
}

/** Online: everything this computer keeps of the account goes, see `Workbench.clearThisComputer`. */
function ClearHereRow() {
  const workbench = useWorkbench();
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  return (
    <SettingRow id="storage.clear">
      <Button
        danger
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void workbench.clearThisComputer().finally(() => setBusy(false));
        }}
      >
        {t("settings.clear.button")}
      </Button>
    </SettingRow>
  );
}

/**
 * Whether the browser keeps what is stored here until people clear it: the editor asks for it on
 * its own once something was saved (`Workbench`); only where the browser said no does anything
 * show here, to ask again.
 */
function PersistRow() {
  const { persistence, notifications } = useWorkbench();
  const { t } = useTranslation();
  const [kept, setKept] = useState<boolean>();
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (!persistence) return;
    let gone = false;
    void (async () => {
      const now = (await persistence.persisted()) || !persistence.wasAsked();
      if (!gone) setKept(now);
    })();
    return () => {
      gone = true;
    };
  }, [persistence]);
  if (!persistence || kept !== false) return null;
  const ask = async () => {
    setAsking(true);
    const now = await (persistence.askAgain ?? persistence.persist)();
    setKept(now);
    setAsking(false);
    if (!now) notifications.push(t("settings.persist.refused"));
  };
  return (
    <SettingRow id="storage.persist" name={t("settings.persist.notKept")}>
      <Button disabled={asking} onClick={() => void ask()}>
        {t("settings.persist.ask")}
      </Button>
    </SettingRow>
  );
}

function KeysRow() {
  const { ai, dialogs } = useWorkbench();
  const { t } = useTranslation();
  const snapshot = useSyncExternalStore(ai.subscribe, ai.getSnapshot);
  const removeAll = async () => {
    const sure = await dialogs.confirm({
      title: t("ai.removeAllKeys"),
      message: t("ai.removeAllKeysConfirm"),
      confirm: t("ai.removeAllKeys"),
      danger: true,
    });
    if (sure) await ai.removeAllKeys();
  };
  // None kept: nothing to say, nothing to take away.
  if (snapshot.keyed.size === 0) return null;
  return (
    <SettingRow
      id="storage.keys"
      name={
        <span data-testid="ai-keys-where" data-where={snapshot.keysWhere}>
          {t("settings.keys.line", { count: snapshot.keyed.size })}
        </span>
      }
      below={
        snapshot.keysWhere === undefined && (
          <span className={styles.status}>{t("ai.keysNowhere")}</span>
        )
      }
    >
      <Button danger disabled={snapshot.keyed.size === 0} onClick={() => void removeAll()}>
        {t("settings.keys.removeAll")}
      </Button>
    </SettingRow>
  );
}

function ChatsRow() {
  const workbench = useWorkbench();
  const { dialogs, notifications } = workbench;
  const { t } = useTranslation();
  const [usage, setUsage] = useState<ChatsUsage | "failed">();
  const [busy, setBusy] = useState(false);
  const read = useCallback(() => {
    usageOfChats(workbench).then(setUsage, (error: unknown) => {
      console.warn("How much the conversations take could not be read", error);
      setUsage("failed");
    });
  }, [workbench]);
  useEffect(read, [read]);

  const clear = async () => {
    if (usage === undefined || usage === "failed") return;
    const sure = await dialogs.confirm({
      title: t("settings.chats.clearTitle"),
      message: t("settings.chats.clearMessage", {
        count: usage.local.count,
        projects: usage.local.projects,
      }),
      confirm: t("settings.chats.clear"),
      danger: true,
    });
    if (!sure) return;
    setBusy(true);
    try {
      const { cleared, kept } = await clearLocalChats(workbench);
      notifications.push(
        kept > 0
          ? t("settings.chats.clearedButRunning", { count: cleared })
          : t("settings.chats.cleared", { count: cleared }),
      );
    } catch (error) {
      console.warn("The conversations could not be cleared", error);
      notifications.push(t("settings.chats.clearFailed"));
    } finally {
      setBusy(false);
      read();
    }
  };

  // None here, or not read yet: nothing to say.
  if (
    usage === undefined ||
    (usage !== "failed" && usage.all.count === 0 && usage.images.count === 0)
  )
    return null;
  return (
    <SettingRow
      id="storage.chats"
      name={
        <span data-testid="settings-chats">
          {usage === "failed"
            ? t("settings.chats.failed")
            : t("settings.chats.line", {
                size: formatBytes(t, usage.all.bytes + usage.images.bytes),
              })}
        </span>
      }
    >
      <Button
        danger
        disabled={busy || usage === "failed" || usage.local.count === 0}
        onClick={() => void clear()}
      >
        {t("settings.chats.clear")}
      </Button>
    </SettingRow>
  );
}

/** The undo logs of AI tasks and batches that last across reloads, see `UndoKeeper`. */
function UndoRow() {
  const workbench = useWorkbench();
  const { dialogs, notifications } = workbench;
  const { t } = useTranslation();
  const [usage, setUsage] = useState<UndoUsage | "failed">();
  const [busy, setBusy] = useState(false);
  const read = useCallback(() => {
    workbench.undo.usage().then(setUsage, (error: unknown) => {
      console.warn("How much the undo logs take could not be read", error);
      setUsage("failed");
    });
  }, [workbench]);
  useEffect(read, [read]);

  const clear = async () => {
    const sure = await dialogs.confirm({
      title: t("settings.undo.clearTitle"),
      message: t("settings.undo.clearMessage"),
      confirm: t("settings.undo.clear"),
      danger: true,
    });
    if (!sure) return;
    setBusy(true);
    try {
      await workbench.undo.clear();
      notifications.push(t("settings.undo.cleared"));
    } catch (error) {
      console.warn("The undo logs could not be cleared", error);
      notifications.push(t("settings.undo.clearFailed"));
    } finally {
      setBusy(false);
      read();
    }
  };

  // None kept, or not read yet: nothing to say.
  if (usage === undefined || (usage !== "failed" && usage.projects === 0)) return null;
  return (
    <SettingRow
      id="storage.undo"
      name={
        <span data-testid="settings-undo">
          {usage === "failed"
            ? t("settings.undo.failed")
            : t("settings.undo.line", {
                projects: usage.projects,
                size: formatBytes(t, usage.bytes),
              })}
        </span>
      }
    >
      <Button danger disabled={busy || usage === "failed"} onClick={() => void clear()}>
        {t("settings.undo.clear")}
      </Button>
    </SettingRow>
  );
}

function UsageRow() {
  const { palette, resourceHabits, notifications } = useWorkbench();
  const { t } = useTranslation();
  return (
    <SettingRow id="storage.usage">
      <Button
        onClick={() => {
          palette.clearRecent();
          resourceHabits.clearRecent();
          notifications.push(t("settings.usage.cleared"));
        }}
      >
        {t("settings.usage.clear")}
      </Button>
    </SettingRow>
  );
}

// ---- 关于

function Link({ href, children }: { readonly href: string; readonly children: string }) {
  return (
    <a className={styles.link} href={href} target="_blank" rel="noreferrer noopener">
      {children} <ExternalLink size={11} aria-hidden />
    </a>
  );
}

export function AboutGroup() {
  const workbench = useWorkbench();
  const { t } = useTranslation();
  const { store } = useSession();
  return (
    <GroupPage title={t("settings.groups.about")}>
      <SettingRow id="about.version">
        <span className={styles.value} data-testid="settings-version">
          {workbench.version}
        </span>
        <Link href={`${REPOSITORY}/releases`}>{t("settings.about.changelog")}</Link>
      </SettingRow>
      <SettingRow id="about.license">
        <Link href={`${REPOSITORY}/blob/main/LICENSE`}>AGPL-3.0</Link>
        <Link href={`${REPOSITORY}/blob/main/LICENSES/pi-web.txt`}>pi-web (MIT)</Link>
      </SettingRow>
      <SettingRow id="about.feedback">
        <Link href={`${REPOSITORY}/issues`}>{t("settings.about.issues")}</Link>
      </SettingRow>
      <SettingRow
        id="about.performance"
        below={
          !store && <span className={styles.note}>{t("settings.about.performanceClosed")}</span>
        }
      >
        <Button
          disabled={!store}
          onClick={() => {
            workbench.settingsNav.close();
            workbench.layout.openPanel("performance");
          }}
        >
          {t("settings.about.performanceOpen")}
        </Button>
      </SettingRow>
    </GroupPage>
  );
}
