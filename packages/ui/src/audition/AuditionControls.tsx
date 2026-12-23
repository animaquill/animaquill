import { LoaderCircle, Pause, Play } from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useSyncExternalStore,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { useTranslation } from "react-i18next";
import { useWorkbench } from "../app/context.ts";
import type { AuditionPlayer } from "./player.ts";
import styles from "./AuditionControls.module.css";

/** Playing or not, in a round button: on a card, or under the picture in the details. */
export function PlayButton({
  player,
  inBar = false,
  onToggle,
}: {
  readonly player: AuditionPlayer | undefined;
  /** Beside the bar, where the keyboard gets to it; on a card the space bar does the same. */
  readonly inBar?: boolean;
  readonly onToggle: () => void;
}) {
  const { t } = useTranslation();
  const { playing, waiting } = useSyncExternalStore(
    player?.subscribe ?? NO_SUBSCRIPTION,
    player?.getSnapshot ?? still,
  );
  const Icon = waiting ? LoaderCircle : playing ? Pause : Play;
  const label = t(playing ? "audition.pause" : "audition.play");
  return (
    <button
      type="button"
      tabIndex={inBar ? 0 : -1}
      className={inBar ? `${styles.play} ${styles.inBar}` : styles.play}
      aria-label={label}
      title={label}
      data-waiting={waiting ? "" : undefined}
      onClick={(event) => {
        event.stopPropagation();
        onToggle();
      }}
      onMouseDown={(event) => {
        if (!inBar) event.preventDefault();
      }}
    >
      <Icon size={14} aria-hidden />
    </button>
  );
}

const NO_SUBSCRIPTION = () => () => {};
const STILL = { playing: false, waiting: false, failed: false };
const still = () => STILL;

/** 1:05.2, with tenths, as a moment inside something short needs them. */
function momentText(seconds: number): string {
  const tenths = Math.floor(seconds * 10 + 0.0001);
  const minutes = Math.floor(tenths / 600);
  return `${minutes}:${String(Math.floor(tenths / 10) % 60).padStart(2, "0")}.${tenths % 10}`;
}

/** How far the arrow keys go, in seconds: a frame or so, and with Shift a second. */
const STEP = 1 / 30;

/**
 * Where something is as it plays on its own, to drag through it, and for a file the part of it
 * that is marked to use, with a handle at each end.
 */
export function AuditionBar({
  player,
  asset,
}: {
  readonly player: AuditionPlayer;
  readonly asset?: string | undefined;
}) {
  const { t } = useTranslation();
  const { sourceMarks } = useWorkbench();
  const bar = useRef<HTMLDivElement>(null);
  const time = useRef<HTMLSpanElement>(null);
  const snapshot = useSyncExternalStore(player.subscribe, player.getSnapshot);
  const marks = useSyncExternalStore(sourceMarks.subscribe, () => sourceMarks.of(asset ?? ""));
  const length = player.plan.seconds;

  // It moves with every frame while it plays, which is no work for React.
  const show = useCallback(() => {
    const element = bar.current;
    if (!element) return;
    const at = player.seconds;
    element.style.setProperty("--at", `${(at / length) * 100}%`);
    element.setAttribute("aria-valuenow", at.toFixed(2));
    element.setAttribute("aria-valuetext", momentText(at));
    if (time.current) time.current.textContent = momentText(at);
  }, [length, player]);
  useEffect(() => {
    show();
    return player.subscribeTime(show);
  }, [player, show]);

  const secondsAt = (event: PointerEvent) => {
    const box = (bar.current as HTMLElement).getBoundingClientRect();
    return Math.min(Math.max((event.clientX - box.left) / box.width, 0), 1) * length;
  };
  const drag = (set: (seconds: number) => void) => ({
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (event.button !== 0) return;
      event.stopPropagation();
      event.currentTarget.setPointerCapture(event.pointerId);
      set(secondsAt(event));
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) set(secondsAt(event));
    },
  });
  /** A mark and the picture at it: that is what people look for. */
  const mark = (which: "in" | "out", seconds: number) => {
    if (asset === undefined) return;
    if (which === "in") sourceMarks.setIn(asset, seconds);
    else sourceMarks.setOut(asset, seconds);
    player.seek(seconds);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const step = event.shiftKey ? 1 : STEP;
    const moves: Record<string, () => void> = {
      ArrowLeft: () => player.seek(player.seconds - step),
      ArrowRight: () => player.seek(player.seconds + step),
      Home: () => player.seek(0),
      End: () => player.seek(length),
      " ": () => player.toggle(),
      ...(asset !== undefined && {
        i: () => mark("in", player.seconds),
        o: () => mark("out", player.seconds),
        x: () => sourceMarks.clear(asset),
      }),
    };
    const move = moves[event.key];
    if (!move || event.ctrlKey || event.metaKey || event.altKey) return;
    // Its own keys, before those of the timeline, which mean the same there.
    event.preventDefault();
    move();
  };

  const from = marks.in ?? 0;
  const to = marks.out ?? length;
  const marked = marks.in !== undefined || marks.out !== undefined;
  return (
    <div className={styles.controls}>
      <PlayButton player={player} inBar onToggle={() => player.toggle()} />
      <div
        ref={bar}
        className={styles.bar}
        role="slider"
        tabIndex={0}
        aria-label={t("audition.position")}
        aria-valuemin={0}
        aria-valuemax={Number(length.toFixed(2))}
        aria-valuenow={0}
        onKeyDown={onKeyDown}
        {...drag((seconds) => player.seek(seconds))}
      >
        <span className={styles.track} />
        {marked && (
          <span
            className={styles.marked}
            data-testid="source-range"
            style={{ left: `${(from / length) * 100}%`, width: `${((to - from) / length) * 100}%` }}
          />
        )}
        {marked &&
          (["in", "out"] as const).map((which) => (
            <span
              key={which}
              className={styles.handle}
              data-which={which}
              title={t(`audition.mark.${which}`)}
              style={{ left: `${((which === "in" ? from : to) / length) * 100}%` }}
              {...drag((seconds) => mark(which, seconds))}
            />
          ))}
        <span className={styles.at} />
      </div>
      <span className={styles.time}>
        <span ref={time} />
        <span className={styles.length}> / {momentText(length)}</span>
      </span>
      {asset !== undefined && (
        <span className={styles.marks}>
          {(["in", "out"] as const).map((which) => (
            <button
              key={which}
              type="button"
              className={styles.mark}
              title={t(`audition.set.${which}`)}
              aria-label={t(`audition.set.${which}`)}
              aria-pressed={marks[which] !== undefined}
              onClick={() => mark(which, player.seconds)}
            >
              {which === "in" ? "[" : "]"}
            </button>
          ))}
          {marked && (
            <button type="button" className={styles.words} onClick={() => sourceMarks.clear(asset)}>
              {t("audition.clearMarks")}
            </button>
          )}
        </span>
      )}
      {snapshot.failed && (
        <span className={styles.failed} role="status">
          {t("audition.failed")}
        </span>
      )}
    </div>
  );
}
