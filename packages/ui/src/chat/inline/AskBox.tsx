import { ArrowUp, AtSign, MessageSquareShare, Plus, X } from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from "react";
import { useTranslation } from "react-i18next";
import { useProject, useSession, useWorkbench } from "../../app/context.ts";
import { Tip } from "../../app/Tip.tsx";
import { selectedNow } from "../../workbench/ai-menu.ts";
import { formatCombo } from "../../workbench/keys.ts";
import { Attachments } from "../AttachmentsView.tsx";
import { ChatInput, type ChatInputHandle } from "../ChatInput.tsx";
import { Completion } from "../input/Completion.tsx";
import { commandOf, type SlashId } from "../input/slash.ts";
import { useCompletion } from "../input/useCompletion.ts";
import { RefIcon } from "../RefChip.tsx";
import { kindOfRef, type ChatRef } from "../refs.ts";
import { draftOf, type OpenBox } from "./asks.ts";
import styles from "./inline.module.css";
import { isAbout } from "./targets.ts";
import { useClipDrop, useRefDrop } from "./ref-drop.ts";

/** What `/` has here: what is about the conversation as a whole is in the chat. */
const COMMANDS: readonly SlashId[] = ["plan", "new", "frame"];

/**
 * The box to tell AI something beside what it is about, the same everywhere: on top what is meant,
 * each to take away, and what people selected since to add; under it the words, in the box of the
 * chat with its `/`, `@` and pictures. Enter sends and closes it, Shift+Enter is a new line, Esc
 * closes it and keeps the words for next time, Ctrl+Enter goes on in the chat. Where people chose
 * Ctrl+Enter to send, it sends here as well, and the button goes on in the chat.
 */
export function AskBox(props: {
  readonly box: OpenBox;
  readonly hold: (element: HTMLElement | null) => void;
}) {
  const workbench = useWorkbench();
  const { asks, chat, ai, keybindings, pointing, timeline } = workbench;
  const { t } = useTranslation();
  const { box } = props;
  const project = chat.projectKey;
  const draft = draftOf(box.target);
  const card = useRef<HTMLDivElement | null>(null);
  /** The same, for what is placed in it. */
  const [within, setWithin] = useState<HTMLDivElement | null>(null);
  const input = useRef<ChatInputHandle>(null);
  const settings = useSyncExternalStore(ai.subscribe, ai.getSnapshot);
  const withMod = settings.sendWith === "modEnter";
  const snapshot = useSyncExternalStore(chat.subscribe, chat.getSnapshot);
  const read = useCallback(() => asks.draft(box.target), [asks, box.target]);
  const text = useSyncExternalStore(chat.drafts.subscribe, read);
  const readPictures = useCallback(
    () => (project === undefined ? NONE : chat.attachments.list(project, draft)),
    [chat, project, draft],
  );
  const pictures = useSyncExternalStore(chat.attachments.subscribe, readPictures);
  const [why, setWhy] = useState<string>();
  /** People wanted to go on though a picture was not ready: why not shows until all of them are. */
  const [pressed, setPressed] = useState(false);
  // What it is about may go while it is open, by hand or by AI.
  useProject(useSession().store);
  const stranded = asks.isStranded;
  /** People wanted to send it though what it is about is gone. */
  const [tried, setTried] = useState(false);

  // What people select while it is open can go in too.
  useSyncExternalStore(pointing.subscribe, pointing.getSnapshot);
  useSyncExternalStore(timeline.subscribe, timeline.getSnapshot);
  useSyncExternalStore(workbench.library.subscribe, workbench.library.getSnapshot);
  const selected = selectedNow(workbench);
  const [first] = useState(selected?.key);
  const more =
    selected && selected.key !== first && selected.key !== box.target.key
      ? selected.about.filter(({ ref }) => ref && !isAbout(box.about, ref.href))
      : [];

  /** Where the focus was, which it goes back to. */
  const before = useRef<Element | null>(null);
  useLayoutEffect(() => {
    const take = () => {
      const element = input.current?.element;
      const active = document.activeElement;
      if (!element || active === element) return;
      before.current = active;
      element.focus({ preventScroll: true });
      const range = document.createRange();
      range.selectNodeContents(element);
      range.collapse(false);
      document.getSelection()?.removeAllRanges();
      document.getSelection()?.addRange(range);
    };
    // Right away, so that what people type next goes in. The menu it was opened from gives the
    // focus back to where it was as it closes: then once more.
    take();
    const timer = setTimeout(take);
    return () => clearTimeout(timer);
  }, []);
  const leave = () => {
    const back = before.current;
    const inside = card.current?.contains(document.activeElement);
    if (inside && back instanceof HTMLElement && back.isConnected) {
      back.focus({ preventScroll: true });
    }
  };

  const ready = pictures.filter((item) => item.state === "ready");
  const held =
    pictures.length > 0 && project !== undefined && chat.attachments.holdsBack(project, draft);
  if (pressed && !held) setPressed(false);
  const empty = text.trim() === "" && ready.length === 0;

  // A press elsewhere closes it while it has nothing; with Shift or Ctrl people select more for it.
  useEffect(() => {
    if (!empty) return;
    const away = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (event.button !== 0 || event.shiftKey || event.ctrlKey || event.metaKey) return;
      if (card.current?.contains(target)) return;
      if (target?.closest('[role="menu"], [role="dialog"]')) return;
      asks.close();
    };
    window.addEventListener("pointerdown", away, true);
    return () => window.removeEventListener("pointerdown", away, true);
  }, [asks, empty]);

  const run = (which: SlashId, rest: string) => {
    asks.write(box.target, rest);
    if (which === "plan") chat.setPlanFirst(!snapshot.planFirst);
    else if (which === "new") {
      chat.newConversation();
      asks.open({ ...box.target, about: box.about }, box.anchor);
    } else if (which === "frame" && project !== undefined) {
      void chat.attachments.shoot(project, draft, t("chat.pictures.frame")).then((refused) => {
        if (refused) setWhy(t(`chat.pictures.${refused}`));
      });
    }
  };
  const completion = useCompletion(input, {
    only: COMMANDS,
    planFirst: snapshot.planFirst,
    whyNot: (which) =>
      which === "frame" && !timeline.model ? t("chat.compose.noTimeline") : undefined,
    run,
    text: read,
  });
  const menu = completion.view;

  /** Whether all pictures can go along; without one of them, the words go nowhere. */
  const hasPictures = async (): Promise<boolean> => {
    if (held) {
      setPressed(true);
      return false;
    }
    if (project === undefined || ready.length === 0) return true;
    if (await chat.attachments.verify(project, draft)) return true;
    setWhy(t("chat.pictures.lost"));
    return false;
  };
  const send = async () => {
    if (held) {
      setPressed(true);
      return;
    }
    if (empty) return;
    const typed = commandOf(text);
    if (typed && COMMANDS.includes(typed.command.id)) {
      run(typed.command.id, typed.rest);
      return;
    }
    if (asks.isStranded) {
      setTried(true);
      return;
    }
    if (!(await hasPictures())) return;
    leave();
    asks.send();
  };
  const toChat = async () => {
    if (await hasPictures()) workbench.askInChat();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (completion.onKeyDown(event)) return;
    if (event.key !== "Enter" || event.shiftKey) return;
    const mod = keybindings.platform === "mac" ? event.metaKey : event.ctrlKey;
    event.preventDefault();
    if (mod === withMod) void send();
    else if (mod) void toChat();
    // Enter is a new line where Ctrl+Enter sends.
    else document.execCommand("insertLineBreak");
  };
  const takeIn = (refs: readonly ChatRef[]) => asks.add(refs.map((ref) => ({ ref })));
  const drop = useRefDrop(takeIn);
  const clipsOver = useClipDrop(card, takeIn);
  const waits = pressed && held ? t(`chat.pictures.${HELD[held]}`) : undefined;
  const problem = stranded && tried ? t("chat.inline.gone") : (waits ?? why);

  const talk = box.chat === undefined ? undefined : chat.conversationOf(box.chat);
  const running = (talk ?? snapshot.conversation)?.running === true;
  const place = running ? (talk ? 0 : snapshot.queued.length) + 2 : undefined;
  const combo = (keys: string) => formatCombo(keys, keybindings.platform);

  return (
    <div
      ref={(element) => {
        card.current = element;
        setWithin(element);
        props.hold(element);
      }}
      className={styles.box}
      role="group"
      aria-label={t("chat.inline.label")}
      data-testid="ask-box"
      data-ref-drop=""
      data-drop={drop.over || clipsOver || undefined}
      {...drop.events}
      onKeyDownCapture={(event) => {
        // The keys of asking, pressed in the box: what is selected goes in too.
        const mod = keybindings.platform === "mac" ? event.metaKey : event.ctrlKey;
        if (!mod || event.code !== "KeyI" || event.shiftKey || event.altKey) return;
        event.preventDefault();
        event.stopPropagation();
        asks.add(more);
      }}
      onKeyDown={(event) => {
        // An input method composes: Esc is about its words, not about the box.
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        if (event.key !== "Escape" || event.defaultPrevented) return;
        event.preventDefault();
        event.stopPropagation();
        leave();
        asks.close();
      }}
    >
      <div className={styles.top}>
        <div className={styles.about} role="list" aria-label={t("chat.inline.about")}>
          {box.about.map(({ ref, note }, index) => {
            const label = ref?.label ?? note ?? "";
            const gone = ref !== undefined && pointing.stateOf(ref.href) === "gone";
            return (
              <span
                key={ref?.href ?? note}
                role="listitem"
                className={styles.what}
                data-testid="ask-about"
                data-href={ref?.href}
                data-gone={gone || undefined}
                title={gone ? t("chat.refs.gone") : (note ?? label)}
                onPointerEnter={() => workbench.pointAt(ref?.href)}
                onPointerLeave={() => workbench.pointAt(undefined)}
              >
                {ref && <RefIcon kind={kindOfRef(ref.href)} />}
                <span className={styles.whatName}>{label}</span>
                {gone && <span className={styles.whatGone}>{t("chat.refs.goneMark")}</span>}
                <button
                  type="button"
                  className={styles.whatOff}
                  aria-label={t("chat.inline.remove", {
                    what: label,
                    interpolation: { escapeValue: false },
                  })}
                  onPointerDown={(event) => event.preventDefault()}
                  onClick={() => {
                    workbench.pointAt(undefined);
                    asks.remove(index);
                    input.current?.focus();
                  }}
                >
                  <X size={10} aria-hidden />
                </button>
              </span>
            );
          })}
          {more.length > 0 && (
            <button
              type="button"
              className={styles.more}
              data-testid="ask-more"
              aria-label={t("chat.inline.addThis", {
                what: more.map(({ ref }) => ref?.label).join("、"),
                interpolation: { escapeValue: false },
              })}
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => {
                asks.add(more);
                input.current?.focus();
              }}
            >
              <Plus size={11} aria-hidden />
              <span className={styles.whatName}>
                {more.length === 1
                  ? more[0]?.ref?.label
                  : t("chat.refs.more", { count: more.length })}
              </span>
            </button>
          )}
        </div>
        <Tip
          name={t("chat.inline.toChat")}
          usage=""
          shortcut={withMod ? undefined : combo("mod+enter")}
        >
          <button
            type="button"
            className={styles.quiet}
            aria-label={t("chat.inline.toChat")}
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => void toChat()}
          >
            <MessageSquareShare size={13} aria-hidden />
          </button>
        </Tip>
        <Tip name={t("chat.inline.close")} usage="" shortcut="Esc">
          <button
            type="button"
            className={styles.quiet}
            aria-label={t("chat.inline.close")}
            onClick={() => {
              leave();
              asks.close();
            }}
          >
            <X size={13} aria-hidden />
          </button>
        </Tip>
      </div>
      {project !== undefined && pictures.length > 0 && (
        <Attachments project={project} chat={draft} items={pictures} blind={undefined} />
      )}
      <div className={styles.words}>
        <div className={styles.field}>
          <ChatInput
            ref={input}
            testId="ask-input"
            value={text}
            onChange={(value) => {
              setWhy(undefined);
              asks.write(box.target, value);
            }}
            onKeyDown={onKeyDown}
            onFiles={(files) => {
              if (project === undefined) return;
              void chat.attachments.add(project, draft, files).then((refused) => {
                if (refused) setWhy(t(`chat.pictures.${refused}`));
              });
            }}
            label={t("chat.inline.label")}
            placeholder={t(
              `chat.inline.placeholder.${box.chat === undefined ? box.target.verb : "again"}`,
            )}
            gone={(href) => pointing.stateOf(href) === "gone"}
            onPoint={(href) => workbench.pointAt(href)}
            onOpen={(href) => workbench.goToRef(href)}
            onTrigger={completion.onTrigger}
            completes={completion.completes}
          />
        </div>
        <Tip name={t("chat.inline.mention")} usage="" shortcut="@">
          <button
            type="button"
            className={styles.quiet}
            aria-label={t("chat.inline.mention")}
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => input.current?.type("@")}
          >
            <AtSign size={13} aria-hidden />
          </button>
        </Tip>
        {place !== undefined && (
          <span className={styles.place} data-testid="ask-place">
            {t("chat.inline.place", { place })}
          </span>
        )}
        <Tip name={t("chat.send")} usage="" shortcut={combo(withMod ? "mod+enter" : "enter")}>
          <button
            type="button"
            className={styles.send}
            data-testid="ask-send"
            data-empty={empty || undefined}
            aria-label={t("chat.send")}
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => (empty ? input.current?.focus() : void send())}
          >
            <ArrowUp size={14} aria-hidden />
          </button>
        </Tip>
      </div>
      {problem !== undefined && (
        <p className={styles.why} role="alert">
          {problem}
        </p>
      )}
      {menu && (
        <Completion
          {...menu}
          label={t(menu.kind === "slash" ? "chat.complete.commands" : "chat.complete.refs")}
          empty={
            menu.query === ""
              ? t("chat.complete.nothing")
              : t("chat.complete.none", { query: menu.query })
          }
          within={within}
        />
      )}
    </div>
  );
}

const HELD = { working: "warnWorking", failed: "warnFailed" } as const;
const NONE: readonly never[] = [];
