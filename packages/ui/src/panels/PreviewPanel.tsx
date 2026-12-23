import { Camera, Pause, Play, SkipBack, SkipForward } from "lucide-react";
import { useCallback, useEffect, useRef, useSyncExternalStore, useState } from "react";
import { useTranslation } from "react-i18next";
import { Tip } from "../app/Tip.tsx";
import { useSession, useWorkbench } from "../app/context.ts";
import { lazyPart } from "../app/lazy-part.tsx";
import { PreviewLink } from "../preview/link.ts";
import { PreviewNotices } from "../preview/PreviewNotices.tsx";
import { QualityButton } from "../preview/Quality.tsx";
import { RecordingFrame } from "../keyframes/RecordButton.tsx";
import { PreviewOverlay } from "../overlay/PreviewOverlay.tsx";
import { formatTimecode, frameAt } from "../timeline/frames.ts";
import { rateText } from "../timeline/shuttle.ts";
import { ToolButton } from "../timeline/ToolButton.tsx";
import styles from "./PreviewPanel.module.css";
import { NO_PROGRESS } from "../folder/assets.ts";
import { offerProxy } from "../proxy/offer.ts";
import { EmptyProject } from "./EmptyProject.tsx";
import { VoiceButton, VoiceCountdown } from "../voice/VoiceButton.tsx";
import { usePictureDrop } from "../text/picture-drop.ts";
import { PopupMenu } from "../parts/Menu.tsx";

/** Only for whoever records: the page opens without it. */
const VoiceBar = lazyPart(() => import("../voice/VoiceBar.tsx"));

/**
 * The compositor. A new one of these is the only way out of one that hangs: going to another address
 * would have to wait for it. Everything it knows comes from the link when it says hello.
 */
function Compositor({ onLink }: { onLink: (link: PreviewLink | undefined) => void }) {
  const workbench = useWorkbench();
  const { timeline, properties, projects, media, compositorUrl, notifications, diagnostics } =
    workbench;
  const { preview, sceneOrigins, sceneStage, frameRate, previewQuality, registrations } = workbench;
  const { sceneHandles, elementBoxes, proxies, proxyOffer, readiness, typing } = workbench;
  const { t } = useTranslation();
  const { store } = useSession();
  const { runScenes } = useSyncExternalStore(preview.subscribe, preview.getSnapshot);
  const picture = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    const element = picture.current;
    if (!element || !store) return;
    const warned = new Set<string>();
    const onProblem = (file: string) => {
      if (!warned.has(file)) notifications.push(t("notice.previewCannotDecode"));
      warned.add(file);
    };
    const compositor = new URL(compositorUrl, location.href).origin;
    const onSlowVideo = (hash: string) =>
      offerProxy(
        {
          proxies,
          store,
          quality: () => previewQuality.getSnapshot().choice,
          wanted: () => proxyOffer.getSnapshot(),
          notify: (message, actions) => notifications.push(message, { stays: true, actions }),
          words: {
            text: (name) => t("proxy.offer.text", { name, interpolation: { escapeValue: false } }),
            make: t("proxy.offer.make"),
          },
        },
        hash,
      );
    const link = new PreviewLink(
      element,
      timeline,
      properties,
      store,
      projects,
      onProblem,
      diagnostics,
      media,
      preview,
      {
        origins: sceneOrigins,
        compositor,
        run: runScenes,
        ...(sceneStage && { stage: sceneStage }),
      },
      frameRate,
      previewQuality,
      registrations,
      sceneHandles,
      proxies,
      onSlowVideo,
      elementBoxes,
      readiness,
      typing,
    );
    onLink(link);
    // The compositor says hello once it has loaded, so the link has to listen first.
    element.src = compositorUrl;
    const measure = () => link.setViewport(element.clientWidth, element.clientHeight);
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => {
      observer.disconnect();
      link.dispose();
      onLink(undefined);
    };
  }, [
    compositorUrl,
    diagnostics,
    elementBoxes,
    frameRate,
    media,
    notifications,
    onLink,
    preview,
    previewQuality,
    projects,
    properties,
    proxies,
    proxyOffer,
    readiness,
    registrations,
    runScenes,
    sceneHandles,
    sceneOrigins,
    sceneStage,
    store,
    t,
    timeline,
    typing,
  ]);

  return (
    <iframe
      ref={picture}
      className={styles.picture}
      title={t("panel.preview.title")}
      // Thumbnails and sounds have compositors of their own, at the same address: this is the one.
      data-compositor="preview"
      // No same-origin: what runs there has no way into the editor.
      sandbox="allow-scripts"
      tabIndex={-1}
    />
  );
}

/** Files of a project folder that the picture waits for while they are read for their hashes. */
function WaitingForFiles() {
  const { projectFolders } = useWorkbench();
  const { t } = useTranslation();
  const progress = useSyncExternalStore(
    projectFolders?.subscribeProgress ?? noSubscription,
    projectFolders?.getProgress ?? noProgress,
  );
  if (progress.waiting.length === 0) return null;
  return (
    <div className={styles.waiting} role="status">
      {t("folder.checking.waiting", {
        paths: progress.waiting.join("、"),
        interpolation: { escapeValue: false },
      })}
    </div>
  );
}

const noSubscription = () => () => {};
const noProgress = () => NO_PROGRESS;

export function PreviewPanel() {
  const workbench = useWorkbench();
  const { timeline, preview, trials, voice } = workbench;
  const { t } = useTranslation();
  const { playing, model, rate } = useSyncExternalStore(timeline.subscribe, timeline.getSnapshot);
  const frame = useSyncExternalStore(timeline.subscribeView, () => timeline.frame);
  const { compositor, generation } = useSyncExternalStore(preview.subscribe, preview.getSnapshot);
  const { count, comparing } = useSyncExternalStore(trials.subscribe, trials.getSnapshot);
  const recording = useSyncExternalStore(voice.subscribe, () => voice.getSnapshot().open);
  const link = useRef<PreviewLink>(undefined);
  const onLink = useCallback((current: PreviewLink | undefined) => {
    link.current = current;
  }, []);
  const drop = usePictureDrop();
  const [menu, setMenu] = useState<{ readonly x: number; readonly y: number }>();

  return (
    <div className={styles.panel}>
      {/* oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- all of it is in the menus of the window too */}
      <div
        className={styles.stage}
        data-dropping={drop.dropping || undefined}
        {...drop.events}
        onContextMenu={(event) => {
          if (!model || event.defaultPrevented) return;
          event.preventDefault();
          setMenu({ x: event.clientX, y: event.clientY });
        }}
      >
        {/* One that hangs goes on taking a whole core, for as long as its frame is there. */}
        {compositor !== "stopped" && compositor !== "unreachable" && (
          <>
            <Compositor key={generation} onLink={onLink} />
            <PreviewOverlay />
          </>
        )}
        <PreviewNotices onRetry={(layer) => link.current?.retryScene(layer)} />
        <WaitingForFiles />
        <RecordingFrame />
        {/* Whoever records looks at the picture, and began already. */}
        {!recording && <EmptyProject />}
        <VoiceCountdown />
        {count > 0 && (
          <div className={styles.showing} data-comparing={comparing || undefined} role="status">
            {comparing ? t("trial.showingSaved") : t("trial.showingTrial")}
          </div>
        )}
      </div>
      {recording && (
        <VoiceBar
          onMissing={() => {
            voice.close();
            workbench.sayPartMissing();
          }}
        />
      )}
      {menu && (
        <PopupMenu
          label={t("panel.preview.title")}
          x={menu.x}
          y={menu.y}
          groups={[
            [
              {
                id: "png",
                label: t("export.frameAction"),
                run: () => void workbench.exportFrame("png"),
              },
              {
                id: "jpg",
                label: t("export.frameActionJpg"),
                run: () => void workbench.exportFrame("jpg"),
              },
            ],
          ]}
          onClose={() => setMenu(undefined)}
        />
      )}
      <div className={styles.transport} role="toolbar" aria-label={t("timeline.transport")}>
        <div className={styles.buttons}>
          <ToolButton
            name={t("timeline.action.previousFrame")}
            usage={t("timeline.help.previousFrame")}
            action="previousFrame"
            icon={SkipBack}
            onClick={() => timeline.stepFrames(-1)}
          />
          <ToolButton
            name={playing ? t("timeline.pause") : t("timeline.play")}
            usage={t("timeline.help.play")}
            action="play"
            icon={playing ? Pause : Play}
            onClick={() => timeline.togglePlayback()}
          />
          <ToolButton
            name={t("timeline.action.nextFrame")}
            usage={t("timeline.help.nextFrame")}
            action="nextFrame"
            icon={SkipForward}
            onClick={() => timeline.stepFrames(1)}
          />
          <VoiceButton />
        </div>
        {model && (
          <Tip name={t("timeline.time")} usage={t("timeline.timeFormat")}>
            <span className={styles.time}>
              <output aria-live="off">{formatTimecode(frame, model.rate)}</output>
              <span>| {formatTimecode(frameAt(model.duration, model.rate), model.rate)}</span>
              {playing && rate !== 1 && (
                <span className={styles.rate} data-testid="play-rate">
                  {rateText(rate)}
                </span>
              )}
            </span>
          </Tip>
        )}
        <ToolButton
          name={t("chat.action.sendFrameShort")}
          usage={t("chat.action.sendFrameHelp")}
          icon={Camera}
          unavailable={!model}
          onClick={() => workbench.sendFrameToChat()}
        />
        <QualityButton />
      </div>
    </div>
  );
}
