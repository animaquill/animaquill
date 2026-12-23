import type { Conversation } from "@animaquill/agent";
import { aiTask } from "@animaquill/core";
import type { TFunction } from "i18next";
import { Redo2, Sparkles, Square, TriangleAlert, Undo2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useWorkbench } from "../../app/context.ts";
import { useNow } from "../clock.ts";
import { failureText } from "../failure.ts";
import { namesIn } from "../names.ts";
import type { Say } from "../toolSummary.ts";
import { phaseKey, phaseOf, STEADY_MS, type Phase } from "../turn/work.ts";
import { livePhase, useLive } from "../useLive.ts";
import { isFinished, lineId, type Ask, type AskStage } from "./asks.ts";
import { Signal } from "../../parts/Signal.tsx";
import styles from "./inline.module.css";

/**
 * What became of what people asked beside something: one line there, that says what AI does, then
 * the first thing it said, with taking it back and saying something more. A while after it is over
 * it is only a dot on the corner, which a click opens again; the words lead to the chat.
 */
export function AskLine(props: AskLineProps) {
  return props.ask.folded ? <Dot {...props} /> : <Line {...props} />;
}

interface AskLineProps {
  readonly ask: Ask;
  readonly hold: (element: HTMLElement | null) => void;
}

function Dot({ ask, hold }: AskLineProps) {
  const { asks } = useWorkbench();
  const { t } = useTranslation();
  const { stage, id } = ask;
  return (
    <button
      ref={hold}
      type="button"
      className={styles.dot}
      data-testid="ask-dot"
      data-kind={stage.kind}
      aria-label={t("chat.inline.open")}
      title={wordsOf(t, stage)}
      onClick={() => {
        asks.fold(id, false);
        // Opened with the keys, the focus goes on in the line.
        setTimeout(() => document.getElementById(lineId(id))?.querySelector("button")?.focus());
      }}
    >
      <Sparkles size={10} aria-hidden />
    </button>
  );
}

/** What the line says where nothing moves in it. */
function wordsOf(t: TFunction, stage: AskStage): string {
  switch (stage.kind) {
    case "starting":
      return t("chat.inline.starting");
    case "setup":
      return t("chat.inline.setup");
    case "queued":
      return stage.held ? t("chat.inline.held") : t("chat.inline.queued", { place: stage.place });
    case "waiting":
      return t("chat.inline.waiting");
    case "running":
      return "";
    case "stopped":
      return t("chat.inline.stopped");
    case "failed":
      return stage.failure ? failureText(t, stage.failure).advice : t("chat.inline.failed");
    case "done":
      return stage.words || t("chat.inline.done");
  }
}

function Line(props: AskLineProps) {
  const workbench = useWorkbench();
  const { asks, chat, undo } = workbench;
  const { t } = useTranslation();
  const { ask } = props;
  const { stage, id } = ask;
  useSyncExternalStore(undo.subscribe, undo.getSnapshot);
  const conversation = ask.chat === undefined ? undefined : chat.conversationOf(ask.chat);
  const line = useRef<HTMLDivElement | null>(null);
  /** Where the focus came from, which Esc gives it back to. */
  const before = useRef<EventTarget | null>(null);

  const task = "task" in stage ? stage.task : undefined;
  const over = isFinished(stage);
  const direction = over && task ? undo.stateOf(aiTask(task)).direction : undefined;
  const see = () => workbench.showChat(ask.chat);
  const button = (label: string, run: () => void, icon?: ReactNode, name = label) => (
    <button
      type="button"
      className={styles.act}
      aria-label={name}
      title={name === label ? undefined : name}
      onClick={run}
    >
      {icon}
      {name === label && label}
    </button>
  );
  const busy = stage.kind === "starting" || stage.kind === "running" || stage.kind === "queued";

  return (
    <div
      ref={(element) => {
        line.current = element;
        props.hold(element);
      }}
      id={lineId(id)}
      className={styles.line}
      role="status"
      aria-label={t("chat.inline.line", {
        about: ask.about.map(({ ref, note }) => ref?.label ?? note ?? "").join("、"),
        interpolation: { escapeValue: false },
      })}
      data-testid="ask-line"
      data-stage={stage.kind}
      onPointerEnter={() => asks.hold(id, true)}
      onPointerLeave={() => asks.hold(id, line.current?.contains(document.activeElement) ?? false)}
      onFocus={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget))
          before.current = event.relatedTarget;
        asks.hold(id, true);
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) asks.hold(id, false);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        const back = before.current;
        if (back instanceof HTMLElement && back.isConnected) back.focus({ preventScroll: true });
        if (over) asks.fold(id, true);
      }}
    >
      <span className={styles.lineIcon} aria-hidden>
        {stage.kind === "failed" || stage.kind === "setup" ? (
          <TriangleAlert size={12} />
        ) : busy ? (
          <Signal state="working" className={styles.signal} />
        ) : (
          <Sparkles size={12} />
        )}
      </span>
      {stage.kind === "running" && conversation ? (
        <button type="button" className={styles.said} data-testid="ask-words" onClick={see}>
          <RunningWords conversation={conversation} />
        </button>
      ) : ask.chat !== undefined ? (
        <button
          type="button"
          className={styles.said}
          data-testid="ask-words"
          title={wordsOf(t, stage)}
          onClick={see}
        >
          {wordsOf(t, stage)}
        </button>
      ) : (
        <span className={styles.said} data-testid="ask-words">
          {wordsOf(t, stage)}
        </span>
      )}
      {stage.kind === "setup" && button(t("chat.inline.toSetup"), () => asks.setUpAgain(id))}
      {stage.kind === "queued" &&
        stage.held &&
        button(t("chat.inline.sendNow"), () => asks.sendHeld(id))}
      {(stage.kind === "waiting" || stage.kind === "failed") && button(t("chat.inline.see"), see)}
      {(stage.kind === "queued" || stage.kind === "setup") &&
        button("", () => asks.cancel(id), <X size={12} aria-hidden />, t("chat.inline.cancel"))}
      {stage.kind === "running" &&
        button(
          "",
          () => chat.stop(ask.chat),
          <Square size={10} aria-hidden fill="currentColor" />,
          t("chat.inline.stop"),
        )}
      {direction !== undefined &&
        task !== undefined &&
        (direction === "undo"
          ? button(
              t("chat.inline.undo"),
              () => void chat.undoTask(task),
              <Undo2 size={12} aria-hidden />,
            )
          : button(
              t("chat.inline.redo"),
              () => void chat.redoTask(task),
              <Redo2 size={12} aria-hidden />,
            ))}
      {over &&
        button(
          t(stage.kind === "done" && stage.asks ? "chat.inline.answer" : "chat.inline.again"),
          stage.kind === "done" && stage.asks ? see : () => asks.again(id),
        )}
    </div>
  );
}

/** What AI does now, as the chat says it; each thing stays long enough to read. */
function RunningWords({ conversation }: { readonly conversation: Conversation }) {
  const { t } = useTranslation();
  const { looks, session } = useWorkbench();
  const { running } = useSyncExternalStore(conversation.subscribe, conversation.getSnapshot);
  const look = useSyncExternalStore(looks.subscribe, looks.getSnapshot);
  const live = useLive(conversation.live, livePhase);
  const now = useNow(true);
  const state = session.store?.getState();
  const names = useMemo(() => namesIn(state), [state]);
  const newest =
    running &&
    phaseOf(t as unknown as Say, {
      running,
      live,
      heardAt: conversation.live.getState().heardAt,
      look,
      approving: undefined,
      now,
      names,
    });
  const [held, setHeld] = useState<{ readonly phase: Phase; readonly since: number }>();
  const latest = useRef(newest);
  useEffect(() => {
    latest.current = newest;
  });
  const key = newest && phaseKey(newest);
  const heldKey = held && phaseKey(held.phase);
  useEffect(() => {
    if (key === undefined || heldKey === key) return;
    const left = held ? held.since + STEADY_MS - Date.now() : 0;
    const timer = setTimeout(
      () => {
        if (latest.current) setHeld({ phase: latest.current, since: Date.now() });
      },
      Math.max(0, left),
    );
    return () => clearTimeout(timer);
  }, [key, heldKey, held]);
  return <>{(held && heldKey !== key ? held.phase : newest)?.text}</>;
}
