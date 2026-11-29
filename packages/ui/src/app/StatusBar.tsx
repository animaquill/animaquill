import type { ProjectStore } from "@animaquill/core";
import {
  Circle,
  CircleAlert,
  CircleX,
  Cloud,
  CloudOff,
  Download,
  GitBranch,
  Server,
  Pause,
  RefreshCw,
  TriangleAlert,
  X,
} from "lucide-react";
import { placedT } from "../i18n/i18n.ts";
import type { TFunction } from "i18next";
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from "react";
import { useTranslation } from "react-i18next";
import { githubAbout, githubText } from "../cloud/github-status.ts";
import { fileNamerOf, moveLiveText } from "../cloud/move-text.ts";
import {
  cloudPanel,
  panelInputOf,
  type CloudPanel,
  type PanelInput,
  type PanelSection,
} from "../cloud/panel.ts";
import type { CloudProjectsSnapshot } from "../cloud/projects.ts";
import type { FolderTrouble } from "../folder/session.ts";
import type { OpenFolder, ProjectFoldersSnapshot } from "../workbench/project-folders.ts";
import type { InputChoice } from "../workbench/input-mode.ts";
import { NO_PROXIES } from "../proxy/proxies.ts";
import { PreviewStatus } from "../preview/Quality.tsx";
import { FrameRateStatus, TimeStatus } from "../timeline/StatusItems.tsx";
import { duration } from "../export/window.ts";
import { useProject, useSession, useWorkbench } from "./context.ts";
import { Bubble } from "./Bubble.tsx";
import { ChatRunsStatus } from "./ChatRunsStatus.tsx";
import { CloudPanelBody } from "./CloudPanel.tsx";
import { isOver } from "../storage/platform-space.ts";
import { UploadsSection, uploadTotals } from "../storage/UploadsSection.tsx";
import { downloadTotals } from "../storage/downloads.ts";
import panelStyles from "./CloudPanel.module.css";
import { OperationStatus } from "./OperationStatus.tsx";
import { PlaceIcon, type Place } from "./PlaceIcon.tsx";
import styles from "./StatusBar.module.css";
import { Tip } from "./Tip.tsx";
import { toolName } from "../workbench/tool-activity.ts";
import { whenText } from "../local-ai/LocalAiSettings.tsx";

const CHOICES = ["auto", "mouse", "trackpad", "touch"] as const;

/** Shows what the editor takes the input for, and lets people put it right. */
function InputSwitch() {
  const { input } = useWorkbench();
  const { t } = useTranslation();
  const { choice, device } = useSyncExternalStore(input.subscribe, input.getSnapshot);
  const [anchor, setAnchor] = useState<DOMRect>();
  const close = () => setAnchor(undefined);

  return (
    <>
      <Tip name={t("input.label")} usage={t("input.usage")}>
        <button
          type="button"
          className={styles.name}
          aria-haspopup="dialog"
          aria-label={`${t("input.label")}：${t(`input.${device}`)}`}
          onClick={(event) => setAnchor(event.currentTarget.getBoundingClientRect())}
        >
          {t(`input.${device}`)}
        </button>
      </Tip>
      {anchor && (
        <Bubble anchor={anchor} title={t("input.label")} onClose={close}>
          <div className={styles.choices} role="radiogroup" aria-label={t("input.label")}>
            {CHOICES.map((id: InputChoice) => (
              <button
                key={id}
                type="button"
                role="radio"
                className={styles.choice}
                aria-checked={choice === id}
                {...(choice === id ? { "data-autofocus": true } : {})}
                onClick={() => {
                  input.choose(id);
                  close();
                }}
              >
                <strong>
                  {id === "auto"
                    ? t("input.autoNow", { device: t(`input.${device}`) })
                    : t(`input.${id}`)}
                </strong>
                <span>{t(`input.about.${id}`)}</span>
              </button>
            ))}
          </div>
        </Bubble>
      )}
    </>
  );
}

/**
 * An export goes on while people work, so this is where they see it, and can pause or stop it. It
 * says what it waits for, and how many more are in line; the list of them is a press away.
 */
function VideoExportStatus() {
  const { videos, layout } = useWorkbench();
  const { t } = useTranslation();
  const job = useSyncExternalStore(videos.subscribe, videos.getSnapshot);
  const entries = useSyncExternalStore(videos.queue.subscribe, videos.queue.getSnapshot);
  const openList = () => layout.openPanel("exports");
  if (!job) {
    const unfinished = entries.filter(({ status }) => status !== "done").length;
    if (unfinished === 0) return null;
    return (
      <Tip name={t("panel.exports.title")} usage={t("export.queue.idleUsage")}>
        <button type="button" className={styles.name} onClick={openList}>
          <Download size={12} />
          {t("export.queue.idle", { count: unfinished })}
        </button>
      </Tip>
    );
  }
  const { name, done, total, remainingMs, stopping, paused, catchingUp, writing, makingSound } =
    job;
  const percent = total > 0 ? Math.floor((done / total) * 100) : 0;
  const more = videos.queue.waiting();
  const about = t("export.video.runningAbout", {
    file: name,
    done,
    total,
    interpolation: { escapeValue: false },
  });
  const canPause = !stopping && !writing && !job.pausing && !paused;
  return (
    <span className={styles.export} role="status" aria-label={about}>
      <progress className={styles.exportBar} value={done} max={Math.max(total, 1)} />
      <button type="button" className={styles.exportText} onClick={openList}>
        {stopping
          ? t("export.video.stopping")
          : writing
            ? t("export.video.writing")
            : job.pausing
              ? t("export.queue.status.pausing")
              : makingSound
                ? t("export.video.makingSound")
                : catchingUp !== undefined
                  ? t("export.resume.catchingUp", { percent: Math.floor(catchingUp * 100) })
                  : paused
                    ? t("export.window.pausedStatus", { percent })
                    : job.readingMedia
                      ? t("export.queue.status.readingMedia")
                      : job.hidden
                        ? t("export.queue.status.hidden")
                        : t("export.video.running", { percent }) +
                          (remainingMs === undefined
                            ? ""
                            : ` · ${t("export.video.remaining", { time: duration(remainingMs) })}`)}
        {more > 0 && ` · ${t("export.queue.more", { count: more })}`}
      </button>
      {paused && !stopping && (
        // The browser only opens the window of the export for a press of a button.
        <button type="button" className={styles.exportResume} onClick={() => videos.resume()}>
          {t("export.window.resume")}
        </button>
      )}
      {canPause && (
        <Tip name={t("export.queue.pause")} usage={t("export.queue.status.pausing")}>
          <button
            type="button"
            className={styles.exportCancel}
            aria-label={t("export.queue.pause")}
            onClick={() => videos.pause()}
          >
            <Pause size={12} />
          </button>
        </Tip>
      )}
      {!stopping && (
        <Tip name={t("export.video.cancel")} usage={about}>
          <button
            type="button"
            className={styles.exportCancel}
            aria-label={t("export.video.cancel")}
            onClick={() => videos.cancel()}
          >
            <X size={12} />
          </button>
        </Tip>
      )}
    </span>
  );
}

/**
 * A proxy on its way, which goes on while people work, as an export does: how far, how many more,
 * and the way to stop it. It says so when it waits for something to stop playing.
 */
function ProxyStatus() {
  const { proxies, layout, session } = useWorkbench();
  const { t } = useTranslation();
  const snapshot = useSyncExternalStore(
    proxies?.subscribe ?? noSubscription,
    proxies?.getSnapshot ?? noProxies,
  );
  const { making, waiting, paused, elsewhere } = snapshot;
  if (!proxies) return null;
  if (!making) {
    if (!elsewhere || waiting === 0) return null;
    return (
      <Tip name={t("proxy.status.elsewhere")} usage={t("proxy.status.usage")}>
        <span className={styles.info} role="status">
          {t("proxy.status.elsewhere")}
        </span>
      </Tip>
    );
  }
  const { percent } = making;
  const asset = Object.values(session.store?.getState().assets ?? {}).find(
    ({ hash }) => hash === making.hash,
  );
  const about = t("proxy.status.about", {
    name: asset?.name ?? asset?.path ?? "",
    interpolation: { escapeValue: false },
  });
  const text =
    (paused ? t("proxy.status.paused", { percent }) : t("proxy.status.making", { percent })) +
    (waiting > 0 ? ` · ${t("proxy.status.more", { count: waiting })}` : "");
  return (
    <span className={styles.export} role="status" aria-label={about}>
      <progress className={styles.exportBar} value={percent} max={100} />
      <Tip name={about} usage={t("proxy.status.usage")}>
        <button
          type="button"
          className={styles.exportText}
          onClick={() => layout.openPanel("explorer")}
        >
          {text}
        </button>
      </Tip>
      <Tip name={t("proxy.stop")} usage={t("proxy.status.stopAll")}>
        <button
          type="button"
          className={styles.exportCancel}
          aria-label={t("proxy.stop")}
          onClick={() => proxies.stop()}
        >
          <X size={12} />
        </button>
      </Tip>
    </span>
  );
}

/** Nothing gets recorded without this being on the screen. */
function RecordingStatus() {
  const { diagnostics, layout } = useWorkbench();
  const { t } = useTranslation();
  const recording = useSyncExternalStore(diagnostics.subscribe, diagnostics.getRecording);
  if (!recording) return null;
  return (
    <Tip name={t("diagnostics.recording")} usage={t("diagnostics.recordingUsage")}>
      <button type="button" className={styles.name} onClick={() => layout.openPanel("performance")}>
        <Circle size={9} fill="currentColor" className={styles.recording} />
        {t("diagnostics.recording")}
      </button>
    </Tip>
  );
}

/**
 * Automatic keys are on: wherever the keyframes are, or with nothing selected, it shows and goes off
 * from here.
 */
function KeyRecordingStatus() {
  const { properties } = useWorkbench();
  const { t } = useTranslation();
  const recording = useSyncExternalStore(properties.subscribeRecording, properties.getRecording);
  if (!recording) return null;
  const name = t("keyframes.recordOff");
  return (
    <Tip name={name} usage="">
      <button
        type="button"
        className={styles.name}
        aria-label={name}
        data-testid="key-recording-status"
        onClick={() => properties.setRecording(false)}
      >
        <Circle size={9} fill="currentColor" className={styles.keyRecording} />
        {t("keyframes.record")}
      </button>
    </Tip>
  );
}

/** How many problems there are, and the way to them. */
function ProblemsStatus() {
  const { layout, problems } = useWorkbench();
  const { t } = useTranslation();
  const { errors, warnings } = useSyncExternalStore(problems.subscribe, problems.getSnapshot);
  return (
    <button
      type="button"
      className={styles.name}
      aria-label={t("problems.status", { errors, warnings })}
      onClick={() => layout.openPanel("problems")}
    >
      <span className={styles.counts}>
        <CircleX size={12} />
        {errors}
        <TriangleAlert size={12} />
        {warnings}
      </span>
    </button>
  );
}

const noSubscription = () => () => {};
const noProxies = () => NO_PROXIES;
const NO_FOLDERS: ProjectFoldersSnapshot = { open: undefined, waiting: undefined };
const noFolders = () => NO_FOLDERS;
const writtenWhen = new Intl.DateTimeFormat("zh-CN", { timeStyle: "medium" });

/** What keeps changes from a project folder, in words. */
function troubleText(trouble: FolderTrouble, t: TFunction): string {
  switch (trouble.reason) {
    case "gone":
    case "replaced":
    case "manifest-gone":
    case "outdated":
    case "too-new":
    case "denied":
    case "full":
    case "held":
      return t(`folder.trouble.${trouble.reason}`);
    case "busy":
    case "too-long":
    case "clash":
      return t(`folder.trouble.${trouble.reason}`, {
        path: trouble.path,
        interpolation: { escapeValue: false },
      });
    default:
      return t("folder.trouble.other", {
        path: trouble.path,
        interpolation: { escapeValue: false },
      });
  }
}

/**
 * Whether the project folder has everything, as the save status of a project that is a folder:
 * what keeps changes from it, and the one thing that helps, right there.
 */
function FolderSaveStatus({ open }: { open: OpenFolder }) {
  const { projectFolders, layout, tools } = useWorkbench();
  const { t } = useTranslation();
  const { connections } = useSyncExternalStore(tools.subscribe, tools.getSnapshot);
  const { record, snapshot } = open;
  const { role, status, trouble, blocked, writtenAt, unrecorded } = snapshot;
  if (!projectFolders) return null;
  const where =
    writtenAt === undefined
      ? t("folder.folderName", { folder: record.folder.name })
      : t("folder.writtenAt", { folder: record.folder.name, time: writtenWhen.format(writtenAt) });
  // Who is connected through the local MCP, see `ToolActivity`.
  const about = [
    where,
    ...connections.map((connection) =>
      t("localAi.connected", {
        tool: toolName(t, connection.client),
        since: whenText(connection.startedAt),
        interpolation: { escapeValue: false },
      }),
    ),
  ].join("\n");
  const text =
    role === "starting"
      ? t("folder.status.starting")
      : status === "unsaved" && trouble
        ? troubleText(trouble, t)
        : t(`folder.status.${status}`);
  const fix =
    trouble?.reason === "gone" || trouble?.reason === "replaced"
      ? { label: t("folder.findAgain"), run: () => void projectFolders.findAgain(record) }
      : trouble?.reason === "denied"
        ? { label: t("folder.allowAgain"), run: () => void projectFolders.allowAgain() }
        : trouble?.reason === "manifest-gone"
          ? { label: t("folder.restore"), run: () => void projectFolders.writeEditorContent() }
          : trouble?.reason === "outdated" || trouble?.reason === "too-new"
            ? { label: t("folder.reload"), run: () => location.reload() }
            : undefined;
  const isTrouble = status === "unsaved";
  return (
    <>
      <Tip name={text} usage={isTrouble ? t("folder.troubleAbout") : about}>
        <span className={isTrouble ? styles.failed : undefined} role="status">
          {isTrouble && <CircleAlert size={12} />}
          {text}
        </span>
      </Tip>
      {fix && (
        <button type="button" className={styles.name} onClick={fix.run}>
          {fix.label}
        </button>
      )}
      {trouble?.reason === "gone" && (
        // Deleted, not moved: what the browser has goes to a new place.
        <button
          type="button"
          className={styles.name}
          onClick={() => void projectFolders.saveElsewhere(record)}
        >
          {t("folder.saveElsewhere")}
        </button>
      )}
      {blocked.length > 0 && (
        <button
          type="button"
          className={`${styles.name} ${styles.failed}`}
          onClick={() => layout.openPanel("problems")}
        >
          {t("folder.blockedCount", { count: blocked.length })}
        </button>
      )}
      {unrecorded && (
        <span className={styles.failed} role="status">
          <TriangleAlert size={12} />
          {t("folder.unrecorded")}
        </span>
      )}
    </>
  );
}

const NO_CLOUD: CloudProjectsSnapshot = { kind: "none" };

/** Whether the browser keeps what it stores, for the panel, see `PanelInput.persisted`. */
export const storedOf = (workbench: {
  cloud: { persisted: boolean | undefined } | undefined;
  persistence: { clearsWhenIdle: boolean } | undefined;
}) => {
  const persisted = workbench.cloud?.persisted;
  return {
    ...(persisted !== undefined && { persisted }),
    ...(workbench.persistence?.clearsWhenIdle && { clearsWhenIdle: true }),
  };
};
const noCloud = () => NO_CLOUD;
/** Whether the open project can be edited and taken away, for the panel, see `PanelInput`. */
export const cloudOf = (workbench: {
  cloud:
    | {
        unusable: PanelInput["unusable"];
        canDelete: boolean;
        takeBack: PanelInput["takeBack"];
        copyProblem: PanelInput["copyProblem"];
        move: { getSnapshot(): NonNullable<PanelInput["move"]> } | undefined;
        canMove: boolean;
      }
    | undefined;
  session: { readonly store: ProjectStore | undefined };
}) => {
  const unusable = workbench.cloud?.unusable;
  const takeBack = workbench.cloud?.takeBack;
  const copyProblem = workbench.cloud?.copyProblem;
  const move = workbench.cloud?.move?.getSnapshot();
  return {
    ...(unusable && { unusable }),
    ...(workbench.cloud?.canDelete && { canDelete: true }),
    ...(takeBack && { takeBack }),
    ...(copyProblem && { copyProblem }),
    ...(move && { move }),
    ...(workbench.cloud?.canMove && { canMove: true }),
    moveFile: fileNamerOf(workbench.session.store?.getState()?.assets),
  };
};
const noSnapshot = () => undefined;
/** How often whether archiving fails for long is looked at again. */
const MINUTE_MS = 60_000;
/** How often the times in the panel move on while it is open. */
const TICK_MS = 15_000;
const SECOND_MS = 1000;
/** An answer older than this is asked again as the panel opens: people look for what is new. */
const FRESH_MS = 3000;

/**
 * The panel of the platform, while it is open: what it says moves on with the time, and the
 * platform is asked once more about the repository as it opens.
 */
function CloudPanelBubble({
  snapshot,
  name,
  place,
  button,
  focus,
}: {
  snapshot: CloudProjectsSnapshot;
  name: string;
  place: Place;
  /** What it points at. */
  button: RefObject<HTMLElement | null>;
  /** The part of the panel that the status people clicked is about. */
  focus: PanelSection | "assets" | undefined;
}) {
  const workbench = useWorkbench();
  const { t } = useTranslation();
  const [anchor] = useState(() => button.current?.getBoundingClientRect());
  const [now, setNow] = useState(() => Date.now());
  const repository = snapshot.kind === "linked" ? snapshot.repository : undefined;
  // What the panel says is worked out from the time it is given: a count of seconds, as until
  // the next archive may go, needs it every second.
  const isCounting = repository?.getSnapshot().archiveAt !== undefined;

  const session = snapshot.kind === "linked" ? snapshot.session : undefined;
  const moving = snapshot.kind === "linked" ? snapshot.move : undefined;
  // The time moves on with the clock, and with every word from the platform: what it says
  // happened just now must not look as if it were still to come.
  useEffect(() => {
    const move = () => setNow(Date.now());
    const timer = setInterval(move, isCounting ? SECOND_MS : TICK_MS);
    const stops = [repository?.subscribe(move), session?.subscribe(move), moving?.subscribe(move)];
    return () => {
      clearInterval(timer);
      for (const stop of stops) stop?.();
    };
  }, [isCounting, repository, session, moving]);
  // A move to GitHub that people look at is asked about every few seconds.
  useEffect(() => moving?.look(), [moving]);
  // Only as it opens.
  useEffect(() => {
    if (!repository) return;
    const { checkedAt } = repository.getSnapshot();
    if (checkedAt === undefined || Date.now() - checkedAt > FRESH_MS) void repository.refresh();
  }, [repository]);

  if (!anchor) return null;
  const panel = cloudPanel(
    panelInputOf(snapshot, {
      name,
      ...storedOf(workbench),
      ...cloudOf(workbench),
      now,
    }),
    t,
  );
  return (
    <Bubble
      anchor={anchor}
      title={panel.title}
      className={panelStyles.bubble}
      onClose={() => workbench.cloudPanel.set(false)}
    >
      <CloudPanelBody
        panel={panel}
        run={(id) => workbench.runCloudAction(id)}
        {...(focus && focus !== "assets" && { focus })}
        place={place}
      />
      {snapshot.kind === "linked" && <UploadsSection focused={focus === "assets"} />}
    </Bubble>
  );
}

/** A project only in this browser, without the platform, for its panel offline. */
const ONLY_HERE: CloudProjectsSnapshot = { kind: "none", local: "browser" };

/** The icon of the status of syncing, by how it goes. */
const SyncIcon = ({ panel }: { panel: CloudPanel }) =>
  panel.sync === "offline" || panel.sync === "reconnecting" ? (
    <CloudOff size={12} aria-hidden="true" />
  ) : panel.level === "busy" ? (
    <RefreshCw size={12} aria-hidden="true" />
  ) : panel.level === "attention" ? (
    <CircleAlert size={12} aria-hidden="true" />
  ) : (
    <Cloud size={12} aria-hidden="true" data-cloud-icon="" />
  );

/**
 * How the open project is saved, see `cloudPanel` (docs/design/online-offline.md of AnimaQuill
 * Cloud, 1.2 and 1.3). Online, "同步", whether the platform has the changes, and "GitHub 仓库",
 * whether its repository has them, which stands out only where something is wrong; what this
 * browser keeps says something only where it cannot keep it. Offline, "本地": whether its folder
 * has them, or for a project only in this browser, that it is, which stands out and opens what
 * that means.
 */
function SaveStatuses({
  name,
  place,
  saveFailed,
  children,
}: {
  name: string;
  /** Where the project is, see `PlaceIcon`. */
  place: Place;
  /** What this computer keeps of it could not be kept. */
  saveFailed: boolean;
  /** What says whether this computer has the changes. */
  children: ReactNode;
}) {
  const workbench = useWorkbench();
  const { cloud, cloudPanel: shown } = workbench;
  const { t } = useTranslation();
  const outer = useSyncExternalStore(
    cloud?.subscribe ?? noSubscription,
    cloud?.getSnapshot ?? noCloud,
  );
  // What the statuses say comes from these two as well: they follow each of them.
  const session = outer.kind === "linked" ? outer.session : undefined;
  useSyncExternalStore(session?.subscribe ?? noSubscription, session?.getSnapshot ?? noSnapshot);
  const repository = outer.kind === "linked" ? outer.repository : undefined;
  useSyncExternalStore(
    repository?.subscribe ?? noSubscription,
    repository?.getSnapshot ?? noSnapshot,
  );
  // ...and how taking it back onto a copy made again goes, which is no part of the snapshot.
  useSyncExternalStore(cloud?.subscribe ?? noSubscription, () => cloud?.takeBack);
  // ...and how moving its repository to GitHub goes.
  const moving = outer.kind === "linked" ? outer.move : undefined;
  useSyncExternalStore(moving?.subscribe ?? noSubscription, moving?.getSnapshot ?? noSnapshot);
  const open = useSyncExternalStore(shown.subscribe, shown.getSnapshot);
  // Until the project was looked at, nothing says how it stands.
  const known = useSyncExternalStore(
    workbench.cloudKnown.subscribe,
    workbench.cloudKnown.getSnapshot,
  );
  const group = useRef<HTMLSpanElement>(null);
  const wasOpen = useRef(false);
  const [focus, setFocus] = useState<PanelSection | "assets">();
  // The files of assets on their way say so on the status of the repository.
  const uploadsNow = useSyncExternalStore(
    workbench.uploads.subscribe,
    workbench.uploads.getSnapshot,
  );
  const uploading = uploadTotals(uploadsNow);
  const downloadsNow = useSyncExternalStore(
    workbench.downloads.subscribe,
    workbench.downloads.getSnapshot,
  );
  const downloading = downloadTotals(downloadsNow);
  // More kept on the platform than may be: editing goes on, but a new project waits (3.6).
  const { platformSpace } = workbench;
  const kept = useSyncExternalStore(platformSpace.subscribe, platformSpace.getSnapshot).space;
  const linkedNow = outer.kind === "linked";
  useEffect(() => {
    if (!linkedNow) return;
    void platformSpace.refresh({ fresh: true });
    // ...and as people come back to the window: another one may have made or let go of projects.
    const onVisible = () => {
      if (document.visibilityState === "visible") void platformSpace.refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [platformSpace, linkedNow]);
  const overLine = isOver(kept) ? t("storage.platform.over") : undefined;
  // Failing for long is looked at again every minute, and whenever the platform says something.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), MINUTE_MS);
    return () => clearInterval(timer);
  }, []);
  // A press outside the panel closes it, also one on a status: the click that follows must not
  // open it again. This hears the press before the panel does, as it listens since before.
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      wasOpen.current =
        shown.getSnapshot() && group.current?.contains(event.target as Node) === true;
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    return () => window.removeEventListener("pointerdown", onPointerDown, true);
  }, [shown]);

  // Offline, only a project that is only in this browser has a panel: what that means.
  const onlyHere = !cloud && place === "browser";
  const snapshot: CloudProjectsSnapshot = onlyHere ? ONLY_HERE : outer;
  const panel =
    (cloud && known) || onlyHere
      ? cloudPanel(
          panelInputOf(snapshot, {
            name,
            ...storedOf(workbench),
            ...cloudOf(workbench),
            now,
          }),
          t,
        )
      : undefined;
  const openAt = (section: PanelSection | "assets") => {
    if (wasOpen.current && focus === section) shown.set(false);
    else {
      setFocus(section);
      shown.set(true);
    }
    wasOpen.current = false;
  };
  // A repository of the server's own is said so, with a disk for its sign.
  const repoT = placedT(t, panel?.local ? "local" : undefined);
  const label = (what: "local" | "sync" | "github", state: string) =>
    t("saveStatus.label", {
      what: repoT(`saveStatus.${what}`),
      state,
      interpolation: { escapeValue: false },
    });
  const github = panel?.github;
  // Only what people have to do something about stands out; files on their way do not.
  const isError = github?.kind === "error" || uploading.needsPeople || downloading.needsPeople;
  const isDownloading = downloading.count > 0 && !downloadsNow.paused;
  const uploadWord =
    outer.kind !== "linked"
      ? undefined
      : uploading.needsPeople
        ? t("storage.uploads.panel.barFailed")
        : downloading.needsPeople
          ? t("storage.downloads.panel.barFailed")
          : uploading.going.length > 0 && isDownloading
            ? t("storage.downloads.panel.both", {
                up: uploading.percent,
                down: downloading.percent,
              })
            : uploading.going.length > 0
              ? t("storage.uploads.panel.bar", { percent: uploading.percent })
              : isDownloading
                ? t("storage.downloads.panel.bar", { percent: downloading.percent })
                : undefined;
  const githubWord = github && (uploadWord ?? githubText(github, t));
  // Online, what this browser keeps is no status of its own unless it could not keep it.
  const showsLocal = workbench.mode === "offline" || saveFailed || outer.kind !== "linked";
  return (
    <span ref={group} className={styles.saves}>
      {showsLocal && (!onlyHere || saveFailed) && (
        <LocalStatus place={place}>{children}</LocalStatus>
      )}
      {panel && snapshot.kind === "none" && (
        // Only in this browser, without the platform: one status, which stands out.
        <Tip name={panel.bar} usage={panel.barAbout}>
          <button
            type="button"
            className={`${styles.name} ${styles.cloud} ${styles.failed}`}
            aria-haspopup="dialog"
            aria-label={cloud ? `${t("cloud.statusLabel")}：${panel.bar}` : panel.bar}
            data-cloud-level={panel.level}
            onClick={() => openAt("local")}
          >
            {panel.bar}
          </button>
        </Tip>
      )}
      {panel && outer.kind === "linked" && (
        <>
          <Tip
            name={label("sync", panel.bar)}
            usage={overLine ? [panel.barAbout, overLine].filter(Boolean).join("") : panel.barAbout}
          >
            <button
              type="button"
              className={`${styles.name} ${styles.save} ${panel.level === "attention" ? styles.failed : ""}`}
              aria-haspopup="dialog"
              aria-label={label("sync", panel.bar)}
              {...(overLine && { "aria-description": overLine })}
              data-save-status="sync"
              onClick={() => openAt("sync")}
            >
              <SyncIcon panel={panel} />
              <span className={styles.saveLabel}>{t("saveStatus.sync")}</span>
              <span
                className={styles.saveWord}
                data-cloud-level={panel.level}
                {...(panel.sync && { "data-cloud": panel.sync })}
                {...(panel.archive && { "data-archive": panel.archive })}
              >
                {panel.bar}
              </span>
              {overLine && (
                <span className={styles.overDot} data-storage-dot="over" aria-hidden="true" />
              )}
            </button>
          </Tip>
          {github && githubWord && (
            <Tip name={label("github", githubWord)} usage={githubAbout(github, t)}>
              <button
                type="button"
                className={`${styles.name} ${styles.save} ${isError ? styles.alert : ""}`}
                aria-haspopup="dialog"
                aria-label={label("github", githubWord)}
                aria-description={githubAbout(github, t)}
                data-save-status="github"
                data-github={github.kind}
                data-github-cause={github.cause}
                data-uploads={
                  uploading.needsPeople
                    ? "failed"
                    : uploading.going.length > 0 && uploadWord !== undefined
                      ? "going"
                      : undefined
                }
                data-downloads={
                  downloading.needsPeople ? "failed" : isDownloading ? "going" : undefined
                }
                onClick={() => openAt(uploadWord === undefined ? "github" : "assets")}
              >
                {isError ? (
                  <CircleAlert size={12} aria-hidden="true" />
                ) : panel.local ? (
                  <Server size={12} aria-hidden="true" />
                ) : (
                  <GitBranch size={12} aria-hidden="true" />
                )}
                <span className={styles.saveLabel}>{repoT("saveStatus.github")}</span>
                <span className={styles.saveWord}>{githubWord}</span>
              </button>
            </Tip>
          )}
        </>
      )}
      {/* How a move to GitHub goes, as it changes, to whoever reads the page aloud. */}
      {moving && (
        <span className={styles.srOnly} role="status" aria-live="polite">
          {moveLiveText(moving.getSnapshot().status, t)}
        </span>
      )}
      {open && panel && (
        <CloudPanelBubble
          snapshot={snapshot}
          name={name}
          place={place}
          button={group}
          focus={focus}
        />
      )}
    </span>
  );
}

/**
 * Whether this computer has the changes, as the first of the statuses: where the project is, the
 * word "本地", and how its folder or the log in this browser is.
 */
function LocalStatus({ place, children }: { place: Place; children: ReactNode }) {
  const { t } = useTranslation();
  const sign = (
    <>
      <PlaceIcon
        place={place}
        size={13}
        className={styles.placeIcon}
        label={t(`saveStatus.place.${place}`)}
      />
      <span className={styles.saveLabel}>{t("saveStatus.local")}</span>
    </>
  );
  return (
    <span className={styles.local} data-save-status="local">
      <span className={styles.save}>{sign}</span>
      {children}
    </span>
  );
}

/** The size the project is made at, which is what an export gets. */
function SizeStatus({ width, height }: { width: number; height: number }) {
  const { t } = useTranslation();
  return (
    <Tip name={t("project.size")} usage={t("project.sizeUsage")}>
      <span className={styles.info} aria-label={t("project.sizeLabel", { width, height })}>
        {t("project.sizeValue", { width, height })}
      </span>
    </Tip>
  );
}

/**
 * As in VS Code, the left is about the project and stays much the same: its name, size, frame rate,
 * whether it is saved and how many problems it has. The right is about what goes on right now.
 */
export function StatusBar() {
  const workbench = useWorkbench();
  const { store, save } = useSession();
  const project = useProject(store);
  const { t } = useTranslation();
  const { projectFolders } = workbench;
  const { open } = useSyncExternalStore(
    projectFolders?.subscribe ?? noSubscription,
    projectFolders?.getSnapshot ?? noFolders,
  );
  // A project folder says what it has; the log only when it cannot keep changes.
  const folder = open && open.snapshot && store ? open : undefined;
  // While a project opens, what it takes in from the platform is no saving of people's.
  const opening = useSyncExternalStore(workbench.opening.subscribe, workbench.opening.getSnapshot);
  const isOpening = opening.step !== undefined && opening.step !== "live";

  const saveText = {
    saved: t("project.saved"),
    saving: t("project.saving"),
    failed: t("project.saveFailed"),
  }[save];
  const format = project?.manifest.formats[0];
  // Where the project is, for the sign in front of "本地".
  const cloudSnapshot = useSyncExternalStore(
    workbench.cloud?.subscribe ?? noSubscription,
    workbench.cloud?.getSnapshot ?? noCloud,
  );
  const place: Place = cloudSnapshot.kind === "linked" ? "cloud" : folder ? "folder" : "browser";

  return (
    <footer className={styles.bar}>
      {project ? (
        <Tip name={t("projectProps.title")} usage={t("projectProps.statusUsage")}>
          <button
            type="button"
            className={styles.name}
            aria-haspopup="dialog"
            onClick={() => workbench.openProjectProperties()}
          >
            {project.manifest.name}
          </button>
        </Tip>
      ) : (
        <span>{t("app.noProject")}</span>
      )}
      {format && <SizeStatus width={format.width} height={format.height} />}
      {project && <FrameRateStatus />}
      {project && (
        <SaveStatuses name={project.manifest.name} place={place} saveFailed={save === "failed"}>
          {folder && <FolderSaveStatus open={folder} />}
          {(!folder || save === "failed") && !(isOpening && save === "saving") && (
            <span className={save === "failed" ? styles.failed : undefined} role="status">
              {save === "failed" && <CircleAlert size={12} />}
              {saveText}
            </span>
          )}
        </SaveStatuses>
      )}
      {project && <ProblemsStatus />}
      <span className={styles.spacer} />
      {project && <ChatRunsStatus />}
      {project && <OperationStatus />}
      {project && <ProxyStatus />}
      <VideoExportStatus />
      <RecordingStatus />
      {project && <KeyRecordingStatus />}
      {project && <TimeStatus />}
      {project && <PreviewStatus />}
      <InputSwitch />
    </footer>
  );
}
