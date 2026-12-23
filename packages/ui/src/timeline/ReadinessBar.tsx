import { entryOf } from "@animaquill/core";
import type { TFunction } from "i18next";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { useSession, useWorkbench } from "../app/context.ts";
import { changeName } from "../chat/objectName.ts";
import { Bubble } from "../parts/Bubble.tsx";
import { Button } from "../parts/Button.tsx";
import { describeStatus } from "../preview/problems.ts";
import type { QualityChoice, QualityScale } from "../preview/quality.ts";
import type { ReadinessCause, ReadinessStretch } from "../preview/readiness.ts";
import type { ProxyState } from "../proxy/proxies.ts";
import { fileName } from "../resources/project-resources.ts";
import type { Workbench } from "../workbench/workbench.ts";
import { RULER_HEIGHT, type TimelineEditor } from "./editor.ts";
import { READINESS_REACH, followStretches, keyOf, placeOf, stretchAt } from "./readiness-place.ts";
import styles from "./ReadinessBar.module.css";
import { pointerOf } from "./stage.ts";

/** Long enough that a mouse on its way over the ruler opens nothing. */
const OPEN_AFTER_MS = 250;
/** Long enough to get from the line to the bubble. */
const CLOSE_AFTER_MS = 250;

const clock = (seconds: number): string =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/** A stretch in whole seconds, which take all of it in. */
const spanOf = ({ from, to }: ReadinessStretch): string =>
  `${clock(Math.floor(from + 0.01))} – ${clock(Math.ceil(to - 0.01))}`;

const titleOf = (t: TFunction, stretch: ReadinessStretch): string =>
  t(`readiness.${stretch.kind}`, { span: spanOf(stretch) });

const noSubscription = () => () => {};
const RAW = { interpolation: { escapeValue: false } };

/** What a clip shows, by its name, or that of what is in it. */
function useNames(editor: TimelineEditor) {
  const { t } = useTranslation();
  const { store } = useSession();
  return {
    clip(id: string): string {
      const state = store?.getState();
      const timeline = editor.model?.id;
      const change = { kind: "clip" as const, id, ...(timeline !== undefined && { timeline }) };
      return changeName(t, change, state) ?? id;
    },
    scene(id: string): string {
      return entryOf(store?.getState().scenes, id)?.name ?? id;
    },
    asset(id: string): string {
      const asset = entryOf(store?.getState().assets, id);
      return asset ? (asset.name ?? fileName(asset.path)) : id;
    },
  };
}

type Names = ReturnType<typeof useNames>;

/** What is to blame and why, in one line. */
function wordsOf(t: TFunction, names: Names, cause: ReadinessCause): string {
  switch (cause.kind) {
    case "decode":
      return t("readiness.cause.decode", { name: names.asset(cause.asset), ...RAW });
    case "scene":
      return t("readiness.cause.scene", {
        name: names.scene(cause.scene),
        drawn: cause.drawn,
        ...RAW,
      });
    case "draw":
      return cause.clip === undefined
        ? t("readiness.cause.draw")
        : t("readiness.cause.drawClip", { name: names.clip(cause.clip), ...RAW });
    case "missing":
    case "undecodable":
      return t(`readiness.cause.${cause.kind}`, { name: names.asset(cause.asset), ...RAW });
    case "stopped":
      return describeStatus(t, names.scene(cause.scene), cause.status);
  }
}

/**
 * The stretches that do not play well, as a thin line along the bottom of the ruler: nothing where
 * nothing is wrong. Pointing at one tells what is to blame, and a click keeps that open.
 *
 * The line takes nothing from the ruler: a press there does what it does anywhere on it, and a drag
 * from there moves the playhead or what is marked. So the pointer is followed on the stage, and the
 * buttons are for the keyboard and screen readers.
 */
export function ReadinessBar({
  editor,
  stage,
}: {
  editor: TimelineEditor;
  stage: RefObject<HTMLDivElement | null>;
}) {
  const { t } = useTranslation();
  const { readiness } = useWorkbench();
  const names = useNames(editor);
  const { stretches } = useSyncExternalStore(readiness.subscribe, readiness.getSnapshot);
  const [open, setOpen] = useState<Opened>();
  /** The one under the pointer. */
  const [over, setOver] = useState<string>();
  // In the stage, over its canvas. The stage is there from the second look on, which React takes
  // right after the first render.
  const host = useSyncExternalStore(noSubscription, () => stage.current);
  // Text, so that it stays the same while nothing moves.
  const places = useSyncExternalStore(editor.subscribeView, () =>
    stretches
      .map((stretch) => {
        const place = placeOf(editor, stretch);
        return place ? `${place.left},${place.width}` : "";
      })
      .join(" "),
  );
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), [timer]);
  const close = () => {
    clearTimeout(timer.current);
    setOpen(undefined);
  };
  const leave = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(
      () => setOpen((now) => (now?.pinned === true ? now : undefined)),
      CLOSE_AFTER_MS,
    );
  }, []);

  useEffect(() => {
    if (!host) return;
    const show = (stretch: ReadinessStretch, x: number, pinned: boolean) => {
      clearTimeout(timer.current);
      const next = openedAt(host, stretch, x, pinned);
      // Passing by something else changes nothing about what people keep open.
      setOpen((now) => (now?.pinned === true && !pinned ? now : next));
    };
    return followStretches(
      host,
      (event) => stretchAt(editor, readiness.getSnapshot().stretches, pointerOf(event, host)),
      {
        over(stretch, x) {
          setOver(stretch && keyOf(stretch));
          if (!stretch) {
            leave();
            return;
          }
          clearTimeout(timer.current);
          timer.current = setTimeout(() => show(stretch, x, false), OPEN_AFTER_MS);
        },
        press: () => clearTimeout(timer.current),
        click: (stretch, x) => show(stretch, x, true),
      },
    );
  }, [editor, host, leave, readiness]);

  const shown =
    open &&
    stretches.find(({ kind, from, to }) => kind === open.kind && from <= open.at && to >= open.at);
  // What was wrong is over, and so is what the bubble says of it.
  if (open && !shown) setOpen(undefined);
  if (stretches.length === 0 || !host) return null;
  const xs = places.split(" ").map((place) => place.split(","));

  return (
    <>
      {createPortal(
        <div
          className={styles.bar}
          style={{ width: editor.width, top: RULER_HEIGHT - READINESS_REACH }}
          role="group"
          aria-label={t("readiness.name")}
        >
          {stretches.map((stretch, index) => {
            const [left = "", width = ""] = xs[index] ?? [];
            if (left === "") return null;
            return (
              <button
                key={keyOf(stretch)}
                type="button"
                className={styles.stretch}
                data-kind={stretch.kind}
                data-over={over === keyOf(stretch) || undefined}
                style={{ transform: `translateX(${left}px)`, width: Number(width) }}
                aria-label={titleOf(t, stretch)}
                aria-haspopup="dialog"
                aria-expanded={shown === stretch}
                onClick={(event) => {
                  const box = event.currentTarget.getBoundingClientRect();
                  clearTimeout(timer.current);
                  setOpen(openedAt(host, stretch, box.left + box.width / 2, true));
                }}
              />
            );
          })}
        </div>,
        host,
      )}
      {open && shown && (
        <Bubble
          key={open.pinned ? "pinned" : "passing"}
          anchor={open.anchor}
          title={titleOf(t, shown)}
          className={styles.bubble}
          passing={!open.pinned}
          onPointerEnter={() => clearTimeout(timer.current)}
          onPointerLeave={leave}
          onClose={close}
        >
          <Causes stretch={shown} names={names} onDone={close} />
        </Bubble>
      )}
    </>
  );
}

/** The bubble of a stretch, which points at the line there. */
function openedAt(
  stage: HTMLElement,
  { kind, from, to }: ReadinessStretch,
  x: number,
  pinned: boolean,
): Opened {
  const top = stage.getBoundingClientRect().top + RULER_HEIGHT;
  return { kind, at: (from + to) / 2, anchor: new DOMRect(x, top - 4, 0, 6), pinned };
}

interface Opened {
  readonly kind: ReadinessStretch["kind"];
  /** A moment in the stretch, which finds it again as it grows. */
  readonly at: number;
  readonly anchor: DOMRect;
  /** People clicked, so it stays until they close it. */
  readonly pinned: boolean;
}

const NO_STATES: ReadonlyMap<string, ProxyState> = new Map();

const canMake = (state: ProxyState | undefined): boolean =>
  state?.kind === "none" ||
  state?.kind === "stopped" ||
  // Another try may well work, but not where this browser cannot.
  (state?.kind === "failed" && !["unsupported", "unreadable"].includes(state.reason));

function Causes({
  stretch,
  names,
  onDone,
}: {
  stretch: ReadinessStretch;
  names: Names;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const workbench = useWorkbench();
  const { proxies, previewQuality } = workbench;
  const states = useSyncExternalStore(
    proxies?.subscribe ?? noSubscription,
    () => proxies?.getSnapshot().states ?? NO_STATES,
  );
  const quality = useSyncExternalStore(previewQuality.subscribe, previewQuality.getSnapshot);
  const missing = [
    ...new Set(
      stretch.causes.flatMap((cause) =>
        cause.kind === "decode" && canMake(states.get(cause.file)) ? [cause.file] : [],
      ),
    ),
  ];
  return (
    <>
      <ul className={styles.causes}>
        {stretch.causes.map((cause) => (
          <li key={`${cause.kind} ${cause.clip ?? ""}`} className={styles.cause}>
            <span className={styles.words}>{wordsOf(t, names, cause)}</span>
            <Remedy
              cause={cause}
              span={spanOf(stretch)}
              states={states}
              quality={quality}
              workbench={workbench}
              names={names}
              onDone={onDone}
            />
          </li>
        ))}
      </ul>
      {missing.length > 1 && (
        <Button
          size="small"
          className={styles.all}
          onClick={() => {
            for (const file of missing) proxies?.make(file);
          }}
        >
          {t("readiness.action.proxies", { count: missing.length })}
        </Button>
      )}
    </>
  );
}

const SMALLER: Readonly<Record<QualityScale, QualityChoice | undefined>> = {
  1: "half",
  0.5: "quarter",
  0.25: undefined,
};

/** What people can do about a cause right there, or how far that is. */
function Remedy({
  cause,
  span,
  states,
  quality,
  workbench,
  names,
  onDone,
}: {
  cause: ReadinessCause;
  span: string;
  states: ReadonlyMap<string, ProxyState>;
  quality: { readonly choice: QualityChoice; readonly scale: QualityScale };
  workbench: Workbench;
  names: Names;
  onDone: () => void;
}): ReactNode {
  const { t } = useTranslation();
  const button = (label: string, run: () => void, kind?: "ai") => (
    <Button size="small" {...(kind && { kind })} onClick={run}>
      {label}
    </Button>
  );
  // The bubble goes first: as it does, the focus goes back to where it was.
  const afterwards = (run: () => void) => () => {
    onDone();
    requestAnimationFrame(run);
  };
  const smaller = SMALLER[quality.scale];
  const lower =
    smaller &&
    button(t("readiness.action.quality"), () => workbench.previewQuality.choose(smaller));
  switch (cause.kind) {
    case "decode": {
      const state = states.get(cause.file);
      if (canMake(state)) {
        return button(t("proxy.offer.make"), () => workbench.proxies?.make(cause.file));
      }
      if (state?.kind === "making") {
        return (
          <span className={styles.state}>
            {t("readiness.making", { percent: Math.floor(state.percent) })}
          </span>
        );
      }
      if (state?.kind === "waiting") {
        return <span className={styles.state}>{t("readiness.waiting")}</span>;
      }
      return state?.kind === "ready" && quality.choice === "full"
        ? button(t("readiness.action.useProxy"), () => workbench.previewQuality.choose("auto"))
        : null;
    }
    case "draw":
      return lower;
    case "scene": {
      const { clip, drawn, wanted } = cause;
      // A large picture costs time by itself, which no change of the code takes away.
      return (
        <span className={styles.actions}>
          {lower}
          {button(
            t("readiness.action.optimize"),
            afterwards(() =>
              workbench.askAiAbout(clip, (link) =>
                t("readiness.ask.optimize", { clip: link, span, drawn, wanted, ...RAW }),
              ),
            ),
            "ai",
          )}
        </span>
      );
    }
    case "stopped": {
      const { clip, scene, status } = cause;
      const why = describeStatus(t, names.scene(scene), status);
      return button(
        t("readiness.action.repair"),
        afterwards(() =>
          workbench.askAiAbout(clip, (link) =>
            t("readiness.ask.repair", { clip: link, why, ...RAW }),
          ),
        ),
        "ai",
      );
    }
    case "missing":
    case "undecodable":
      return button(
        t("readiness.action.replace"),
        afterwards(() => void workbench.replaceAssetFile(cause.asset)),
      );
  }
}
