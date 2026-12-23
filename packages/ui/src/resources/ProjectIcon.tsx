import { CATALOG } from "@animaquill/fonts";
import { isSameHash, parseTime, toSeconds, type Asset } from "@animaquill/schema";
import {
  AudioWaveform,
  CodeXml,
  File,
  FileAudio,
  FileVideo,
  Image as ImageIcon,
  Type,
} from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useWorkbench } from "../app/context.ts";
import type { FilmStrip } from "../media/library.ts";
import { NO_PROXIES, type ProxySnapshot, type ProxyState } from "../proxy/proxies.ts";
import { FontName } from "../text/FontName.tsx";
import { onAppearanceChange } from "../theme/watch.ts";
import type { ResourceIconProps } from "./ResourceBrowser.tsx";
import type { ProjectItem } from "./project-resources.ts";
import styles from "./ProjectIcon.module.css";

/**
 * Follows the pointer across what an element is in, the picture of a card, as a share of its width;
 * undefined once it leaves.
 */
function followPointer(element: Element, follow: (share: number | undefined) => void): () => void {
  const picture = element.parentElement;
  if (!picture) return () => {};
  const move = (event: PointerEvent) => {
    if (event.pointerType === "touch") return;
    const box = picture.getBoundingClientRect();
    follow(Math.min(Math.max((event.clientX - box.left) / box.width, 0), 1));
  };
  const leave = () => follow(undefined);
  picture.addEventListener("pointermove", move);
  picture.addEventListener("pointerleave", leave);
  return () => {
    picture.removeEventListener("pointermove", move);
    picture.removeEventListener("pointerleave", leave);
  };
}

const reducedMotion = () =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Where something is as it plays, as a share of its length: what a card shows it by. */
export interface Progress {
  readonly subscribe: (listener: () => void) => () => void;
  readonly share: () => number;
}

/** How long a file plays, as people read it. */
export function lengthOf(asset: Asset): string | undefined {
  const duration = asset.info?.duration;
  if (duration === undefined) return undefined;
  try {
    return lengthText(toSeconds(parseTime(duration)));
  } catch {
    return undefined;
  }
}

/** Seconds as people read a length: 1:05. */
export function lengthText(exact: number): string {
  // Never as if it took no time, as many a GIF nearly does.
  const seconds = Math.max(Math.round(exact), 1);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/**
 * The frames of a video: the one from about a quarter in, which says more than a first frame that
 * is often black, and under the pointer the one from where that is, with a line that says so. They
 * come from its strip, so nothing gets decoded for this: video is only decoded in the sandbox of
 * the compositor.
 */
function Frames({ strip, follows = true }: { strip: FilmStrip; follows?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context) return;
    const frameWidth = strip.image.width / strip.count;
    const draw = (slot: number) =>
      context.drawImage(
        strip.image,
        slot * frameWidth,
        0,
        frameWidth,
        strip.image.height,
        0,
        0,
        element.width,
        element.height,
      );
    const still = Math.floor(strip.count / 4);
    draw(still);
    if (!follows) return undefined;
    const line = getComputedStyle(element).getPropertyValue("--line").trim();
    return followPointer(element, (share) => {
      if (share === undefined) {
        draw(still);
        return;
      }
      draw(Math.min(Math.floor(share * strip.count), strip.count - 1));
      context.fillStyle = line;
      context.fillRect(Math.round(share * (element.width - 2)), 0, 2, element.height);
    });
  }, [strip, follows]);

  return <canvas ref={canvas} className={styles.image} width={192} height={108} aria-hidden />;
}

/** The waveform of a sound, and where it is while it plays. */
export function Waveform({
  peaks,
  progress,
  kind,
}: {
  peaks: Uint8Array;
  progress?: Progress | undefined;
  /** For the colour it has on the timeline too, where it is not a voice. */
  kind?: "music" | "sfx";
}) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context) return;
    const colors = () => {
      const style = getComputedStyle(element);
      return {
        wave: style.getPropertyValue("--wave").trim(),
        line: style.getPropertyValue("--line").trim(),
      };
    };
    const look = colors();
    const { width, height } = element;
    const draw = (at: number | undefined) => {
      context.clearRect(0, 0, width, height);
      context.fillStyle = look.wave;
      const per = peaks.length / width;
      for (let x = 0; x < width; x += 1) {
        let top = 0;
        const end = Math.min(peaks.length, Math.ceil((x + 1) * per));
        for (let index = Math.floor(x * per); index < end; index += 1) {
          top = Math.max(top, peaks[index] ?? 0);
        }
        const bar = Math.max(1, (top / 255) * (height - 8));
        context.fillRect(x, (height - bar) / 2, 1, bar);
      }
      if (at !== undefined) {
        context.fillStyle = look.line;
        context.fillRect(Math.round(at * (width - 2)), 0, 2, height);
      }
    };
    const show = () => draw(progress?.share());
    show();
    // In the colours of the other theme once it changes; while it plays, the next frame does it.
    const stopRestyle = onAppearanceChange(() => {
      Object.assign(look, colors());
      show();
    });
    const stopProgress = progress?.subscribe(show);
    return () => {
      stopRestyle();
      stopProgress?.();
    };
  }, [peaks, progress]);

  return (
    <canvas
      ref={canvas}
      className={styles.wave}
      data-kind={kind}
      width={192}
      height={108}
      aria-hidden
    />
  );
}

/**
 * What a scene looks like by itself, a while in, as what comes in first is often still on its way at
 * the start. Rendered once people see the card and leave the project alone, see `ClipPictures`.
 */
function ScenePicture({ id }: { id: string }) {
  const { clipPictures, session } = useWorkbench();
  const place = useRef<HTMLSpanElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [seen, setSeen] = useState(() => typeof IntersectionObserver !== "function");
  const strip = useSyncExternalStore(
    (listener) => {
      // Another look for other files: asking for it again is what makes it.
      const stops = [clipPictures.subscribe(listener), session.store?.subscribe(listener)];
      return () => stops.forEach((stop) => stop?.());
    },
    () => (seen ? clipPictures.stripOfScene(id) : undefined),
  );

  useEffect(() => {
    const element = place.current;
    if (seen || !element) return undefined;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some(({ isIntersecting }) => isIntersecting)) setSeen(true);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [seen]);

  useEffect(() => {
    const element = canvas.current;
    if (!element || !strip) return;
    const { image, count, gap = 0 } = strip;
    const width = (image.width - gap * (count - 1)) / count;
    element.width = Math.max(Math.round(width), 1);
    element.height = image.height;
    const at = Math.floor(count / 2) * (width + gap);
    element
      .getContext("2d")
      ?.drawImage(image, at, 0, width, image.height, 0, 0, element.width, element.height);
  }, [strip]);

  return (
    <span ref={place} className={styles.scene} data-ready={strip ? "" : undefined}>
      {strip && <canvas ref={canvas} aria-hidden />}
      <CodeXml size={strip ? 12 : 28} aria-hidden />
    </span>
  );
}

const noProxies = () => NO_PROXIES;
const noSubscription = () => () => {};

/** What a proxy is doing, in a word or two on its video and in a sentence over it. */
function ProxyBadge({ state, snapshot }: { state: ProxyState; snapshot: ProxySnapshot }) {
  const { t } = useTranslation();
  const paused = snapshot.paused && state.kind === "making";
  const percent = state.kind === "making" ? state.percent : 0;
  const badge = paused ? t("proxy.badge.paused") : t(`proxy.badge.${state.kind}`, { percent });
  const about =
    state.kind === "failed"
      ? t(`proxy.state.failed.${state.reason}`)
      : paused
        ? t("proxy.state.paused", { percent })
        : state.kind === "waiting" && snapshot.elsewhere
          ? t("proxy.state.elsewhere")
          : t(`proxy.state.${state.kind}`, { percent });
  return (
    <span className={styles.proxy} data-state={state.kind} title={about}>
      {badge}
    </span>
  );
}

export function AssetPicture({
  id,
  asset,
  playing = false,
  progress,
}: {
  id: string;
  asset: Asset;
  /** An image that moves does so now. */
  playing?: boolean;
  progress?: Progress | undefined;
}) {
  const { media } = useWorkbench();
  const [url, setUrl] = useState<string>();
  const strip = useSyncExternalStore(media.subscribe, () => media.stripOf(id));
  const peaks = useSyncExternalStore(media.subscribe, () =>
    asset.kind === "audio" ? media.peaksOfAsset(id) : undefined,
  );

  useEffect(() => {
    let current = true;
    if (asset.kind === "image") {
      void media.urlOf(id).then((value) => {
        if (current) setUrl(value);
      });
    }
    return () => {
      current = false;
    };
    // Another file under the same id is another picture, also when undo brings back the old one.
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- as `urlOf` goes by them
  }, [asset.kind, asset.hash, asset.path, id, media]);

  if (strip) {
    const isImage = asset.kind === "image";
    // An image that moves plays as it is, over its frame.
    return (
      <>
        <Frames strip={strip} follows={!isImage} />
        {isImage && url && playing && !reducedMotion() && (
          <img className={styles.over} src={url} alt="" draggable={false} />
        )}
      </>
    );
  }
  if (url) return <img className={styles.image} src={url} alt="" draggable={false} />;
  if (peaks) return <Waveform peaks={peaks} progress={progress} />;
  if (asset.font) {
    return (
      <span className={styles.font}>
        <FontName
          label={asset.font.family}
          hash={asset.hash}
          builtIn={CATALOG.find(
            ({ hash }) => asset.hash !== undefined && isSameHash(hash, asset.hash),
          )}
        />
      </span>
    );
  }
  const Icon =
    asset.kind === "video"
      ? FileVideo
      : asset.kind === "audio"
        ? FileAudio
        : asset.kind === "image"
          ? ImageIcon
          : asset.kind === "font"
            ? Type
            : File;
  return <Icon size={28} aria-hidden />;
}

/**
 * The picture of a resource of the project, with how long it plays, how its proxy is and whether
 * its file is missing. A video shows what is where the pointer is along it, and a sound where it is
 * as it plays.
 */
export function ProjectIcon({
  resource,
  playing = false,
  progress,
  children,
}: Pick<ResourceIconProps<ProjectItem>, "resource"> & {
  readonly playing?: boolean;
  readonly progress?: Progress | undefined;
  /** What plays over the picture. */
  readonly children?: ReactNode;
}) {
  const { t } = useTranslation();
  const workbench = useWorkbench();
  const { media, proxies, missingFiles } = workbench;
  const item = resource.data;
  // A thumbnail gave up on a file that was not there, and starts over when one came back.
  const restored = useSyncExternalStore(media.subscribe, media.getRestored);
  const missing = useSyncExternalStore(missingFiles.subscribe, missingFiles.getSnapshot);
  const proxySnapshot = useSyncExternalStore(
    proxies?.subscribe ?? noSubscription,
    proxies?.getSnapshot ?? noProxies,
  );
  if (item.kind === "scene")
    return (
      <>
        <ScenePicture id={item.id} />
        {children}
      </>
    );
  if (item.kind === "sound") return <AudioWaveform size={28} aria-hidden />;
  const { asset, id } = item;
  const proxy = asset.hash === undefined ? undefined : proxySnapshot.states.get(asset.hash);
  const length = lengthOf(asset);
  return (
    <>
      <AssetPicture key={restored} id={id} asset={asset} playing={playing} progress={progress} />
      {children}
      {proxy && proxy.kind !== "checking" && proxy.kind !== "none" && (
        <ProxyBadge state={proxy} snapshot={proxySnapshot} />
      )}
      {missing.has(id) && <span className={styles.missing}>{t("assetPanel.missing")}</span>}
      {length && (
        <span className={styles.length} data-part="length">
          {length}
        </span>
      )}
    </>
  );
}
