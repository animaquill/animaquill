import type {
  AssistantEntry,
  ChatEntry,
  ConversationSnapshot,
  SummaryEntry,
} from "@animaquill/agent";
import { DEFAULT_PACK } from "@animaquill/tools";
import { ArrowDown, Quote } from "lucide-react";
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type DragEvent,
  type RefObject,
} from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { useProject, useSession, useWorkbench } from "../app/context.ts";
import styles from "./ChatPanel.module.css";
import { EmptyStart } from "./ChatStart.tsx";
import { AllConversations } from "./header/AllConversations.tsx";
import { PanelHeader, type Renaming } from "./header/PanelHeader.tsx";
import { bothDrops, useRefDrop } from "./inline/ref-drop.ts";
import { InputArea, type InputAreaHandle } from "./input/InputArea.tsx";
import { firstWords } from "./conversations.ts";
import { setOpened } from "./expanded.ts";
import type { ModelPacksSnapshot } from "./packs.ts";
import packStyles from "./ModelPacks.module.css";
import { OpenPackView, PackViewer, type PackViewRequest } from "./PackViews.tsx";
import { noteLabel, packLabel } from "./packText.ts";
import { followsAfterScroll, showsToLatest } from "./scroll.ts";
import { lightUp } from "./light.ts";
import { namesIn } from "./names.ts";
import { Setup } from "./setup/Setup.tsx";
import { groupsOf, turnKept, type Turn } from "./turns.ts";
import { TurnView } from "./TurnView.tsx";
import { AgentWaits } from "./wait/MailCard.tsx";
import { SummaryDivider } from "./SummaryDivider.tsx";
import { ChatUiContext, NamesContext, type ChatUi } from "./ui.ts";

const NO_CONVERSATION: ConversationSnapshot = { entries: [], running: undefined, last: undefined };
const noop = () => () => {};

/** The chat with AI in the browser, about the open project. */
export function ChatPanel() {
  const workbench = useWorkbench();
  const { chat, ai, packs } = workbench;
  const { t } = useTranslation();
  const snapshot = useSyncExternalStore(chat.subscribe, chat.getSnapshot);
  const settings = useSyncExternalStore(ai.subscribe, ai.getSnapshot);
  // Which pack a new conversation would get changes with the packs installed.
  useSyncExternalStore(packs.subscribe, packs.getSnapshot);
  const conversation = snapshot.conversation;
  const talk = useSyncExternalStore(
    conversation?.subscribe ?? noop,
    conversation?.getSnapshot ?? (() => NO_CONVERSATION),
  );
  const { store } = useSession();
  // What a task can take back changes with every change of the project.
  const state = useProject(store);
  const names = useMemo(() => namesIn(state), [state]);
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<InputAreaHandle>(null);
  /** Puts the cursor in the input box, after something went there. */
  const focusInput = useCallback(() => inputRef.current?.focus(), []);
  const [renaming, setRenaming] = useState<Renaming>();
  const ui = useMemo<ChatUi>(
    () => ({
      focusInput,
      openSetup: () => {
        const setup = panelRef.current?.querySelector<HTMLElement>(
          '[data-testid="ai-setup"], [data-testid="chat-missing"]',
        );
        if (!setup) return false;
        setup.scrollIntoView({ block: "nearest" });
        setup.querySelector<HTMLElement>("input, button")?.focus({ preventScroll: true });
        lightUp(setup);
        return true;
      },
      openModels: (request) => inputRef.current?.openModels(request?.pictures),
      scrollToWait: (task) => {
        const turn = panelRef.current?.querySelector<HTMLElement>(
          `[data-task="${CSS.escape(task)}"]`,
        );
        const wait = turn?.querySelector<HTMLElement>('[data-testid="chat-wait"]');
        if (!wait) return;
        wait.scrollIntoView({ block: "nearest" });
        wait.focus({ preventScroll: true });
      },
      rename: () => {
        const { id } = chat.getSnapshot();
        if (id !== undefined) setRenaming({ id, back: "input" });
      },
    }),
    [focusInput, chat],
  );
  // The page of all conversations, over this one and its box.
  const [allOpen, setAllOpen] = useState(false);
  // Pictures dragged over the chat: all of it takes them, and says so meanwhile.
  const [dropping, setDropping] = useState(false);
  const hasFiles = (event: DragEvent) =>
    [...event.dataTransfer.items].some((item) => item.kind === "file");
  const drop = {
    // Not while the page of all conversations hides the box the pictures would go to.
    onDragEnter: (event: DragEvent) => {
      if (hasFiles(event) && !allOpen) setDropping(true);
    },
    onDragOver: (event: DragEvent) => {
      if (!hasFiles(event) || allOpen) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
      setDropping(true);
    },
    onDragLeave: (event: DragEvent) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropping(false);
    },
    onDrop: (event: DragEvent) => {
      setDropping(false);
      const files = [...event.dataTransfer.files];
      if (files.length === 0 || allOpen) return;
      event.preventDefault();
      const id = snapshot.id;
      if (chat.projectKey === undefined || id === undefined) return;
      void chat.attachments.add(chat.projectKey, id, files).then((refused) => {
        if (refused) workbench.notifications.push(t(`chat.pictures.${refused}`));
      });
    },
  };
  // Assets and files of the editor dragged over it go in the box as blocks; clips only on the box.
  const refDrop = useRefDrop((refs) => workbench.addToChat(refs));
  // A view of model packs over the whole chat: details, all a model gets, or a comparison.
  const [packView, setPackView] = useState<PackViewRequest | undefined>();
  const modelName = useCallback(
    (id: string) => {
      for (const service of settings.services) {
        const name = ai.modelOf(service.id, id)?.name;
        if (name) return name;
      }
      return id;
    },
    [ai, settings],
  );

  // New words come in at the bottom, where people read, unless they scrolled up to read before.
  const listRef = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const lastTop = useRef(0);
  const [toLatest, setToLatest] = useState(false);
  // Before anything was said, and while AI is set up, people read from the top.
  const settingUp = talk.entries.length === 0 || settings.services.length === 0;
  const toBottom = useCallback(() => {
    const list = listRef.current;
    if (!list || settingUp) return;
    list.scrollTop = list.scrollHeight;
    lastTop.current = list.scrollTop;
  }, [settingUp]);
  useLayoutEffect(() => {
    if (following.current) toBottom();
  });
  // The words of an answer on their way grow the column without drawing the panel again.
  const columnRef = useCallback(
    (column: HTMLDivElement | null) => {
      if (!column) return;
      const observer = new ResizeObserver(() => {
        if (following.current) toBottom();
        const list = listRef.current;
        if (list) setToLatest(showsToLatest(list.scrollTop, list.clientHeight, list.scrollHeight));
      });
      observer.observe(column);
      return () => observer.disconnect();
    },
    [toBottom, setToLatest],
  );
  /**
   * Goes to the turn a search found, once the conversation it is in shows: the words found light
   * up in it for a while, and the turn too.
   */
  const showTurn = (task: string | undefined, query?: string) => {
    if (task === undefined) return;
    // A turn sent again edited is folded: what was found in it opens it.
    setOpened(`${task}/rewritten`, true);
    requestAnimationFrame(() => {
      const turn = listRef.current?.querySelector<HTMLElement>(`[data-task="${CSS.escape(task)}"]`);
      if (!turn) return;
      following.current = false;
      if (query) markFound(turn, query);
      const hit = turn.querySelector("[data-found]") ?? turn;
      hit.scrollIntoView({ block: "center" });
    });
  };

  const runningTask = talk.running?.task;
  const turns = useMemo(
    () =>
      groupsOf(talk.entries).map((group) =>
        turnKept(group.user, group.entries, group.user.task === runningTask),
      ),
    [talk.entries, runningTask],
  );
  const summed = useMemo(() => summariesByTurn(talk.entries), [talk.entries]);
  // Turns people edited and sent again, which fold under the new one.
  const rewritten = useMemo(
    () => new Set(turns.flatMap((turn) => (turn.user.rewrites ? [turn.user.rewrites] : []))),
    [turns],
  );
  const project = chat.projectKey;
  const putInBox = (text: string) => {
    if (project !== undefined && snapshot.id !== undefined) {
      chat.drafts.write(project, snapshot.id, text);
    }
    focusInput();
  };

  const switches = packSwitches(t, talk.entries, packs.getSnapshot());
  const title =
    snapshot.titleBy === undefined && snapshot.forkedFrom
      ? t("chat.list.forked", { ...snapshot.forkedFrom })
      : snapshot.title || firstWords(talk.entries, 40) || t("chat.list.newTitle");
  return (
    <ChatUiContext.Provider value={ui}>
      <NamesContext.Provider value={names}>
        <OpenPackView.Provider value={setPackView}>
          <div
            className={styles.panel}
            data-testid="chat"
            ref={panelRef}
            data-dropping={dropping ? "" : undefined}
            {...(allOpen ? drop : bothDrops(drop, refDrop.events))}
          >
            {(dropping || refDrop.over) && (
              <div className={styles.dropHint} data-testid="chat-drop-hint">
                <span>{t(dropping ? "chat.pictures.dropHere" : "chat.inline.dropHere")}</span>
              </div>
            )}
            <PanelHeader
              title={title}
              entries={talk.entries}
              onFound={showTurn}
              onAll={() => setAllOpen(true)}
              renaming={renaming}
              onRenaming={setRenaming}
              onNew={() => {
                chat.newConversation();
                setAllOpen(false);
                focusInput();
              }}
            />
            <div className={styles.main}>
              <div className={styles.listWrap}>
                <div
                  className={styles.list}
                  ref={listRef}
                  onScroll={(event) => {
                    const list = event.currentTarget;
                    following.current = followsAfterScroll(
                      following.current,
                      lastTop.current,
                      list.scrollTop,
                      list.clientHeight,
                      list.scrollHeight,
                    );
                    lastTop.current = list.scrollTop;
                    setToLatest(
                      showsToLatest(list.scrollTop, list.clientHeight, list.scrollHeight),
                    );
                  }}
                >
                  <div
                    className={styles.column}
                    ref={columnRef}
                    data-empty={turns.length === 0 || undefined}
                  >
                    {snapshot.forkedFrom && (
                      <p className={styles.muted} data-testid="chat-forked">
                        {t("chat.forked", { ...snapshot.forkedFrom })}
                      </p>
                    )}
                    {summed.get("")?.map((entry) => (
                      <SummaryDivider key={`${entry.at}/${entry.through}`} entry={entry} />
                    ))}
                    {turns.length === 0 && <EmptyStart onExample={putInBox} />}
                    {conversation &&
                      turns.map((turn, index) => {
                        const running = talk.running?.task === turn.task ? talk.running : undefined;
                        const latest = index === turns.length - 1;
                        return (
                          <Fragment key={turn.task}>
                            {summed.get(turn.task)?.map((entry) => (
                              <SummaryDivider key={`${entry.at}/${entry.through}`} entry={entry} />
                            ))}
                            <TurnView
                              turn={turn}
                              running={running}
                              busy={talk.running !== undefined}
                              conversation={conversation}
                              outcome={
                                latest && talk.last?.task === turn.task ? talk.last : undefined
                              }
                              latest={latest}
                              maxToolCalls={settings.maxToolCalls}
                              switches={switchesIn(turn, switches)}
                              modelName={modelName}
                              rewritten={rewritten.has(turn.task)}
                              onForked={focusInput}
                            />
                          </Fragment>
                        );
                      })}
                    {turns.length > 0 && settings.services.length === 0 && (
                      <Setup onDone={focusInput} />
                    )}
                    <AgentWaits />
                  </div>
                </div>
                <QuoteButton
                  list={listRef}
                  onQuote={(text) => {
                    if (project !== undefined && snapshot.id !== undefined) {
                      chat.drafts.quote(project, snapshot.id, text);
                    }
                    focusInput();
                  }}
                />
                {toLatest && !settingUp && (
                  <button
                    type="button"
                    className={styles.toLatest}
                    data-testid="chat-to-latest"
                    onClick={() => {
                      following.current = true;
                      toBottom();
                      setToLatest(false);
                    }}
                  >
                    <ArrowDown size={12} /> {t("chat.latest")}
                  </button>
                )}
              </div>

              <InputArea
                ref={inputRef}
                onSent={() => {
                  following.current = true;
                }}
              />
              {allOpen && (
                <AllConversations
                  onClose={() => {
                    setAllOpen(false);
                    focusInput();
                  }}
                  onFound={showTurn}
                />
              )}
            </div>
            {packView && (
              <div className={packStyles.overChat} data-over-chat="">
                <PackViewer
                  {...packView}
                  onClose={() => {
                    setPackView(undefined);
                    focusInput();
                  }}
                />
              </div>
            )}
          </div>
        </OpenPackView.Provider>
      </NamesContext.Provider>
    </ChatUiContext.Provider>
  );
}

/**
 * "Quote" over words selected in an answer of AI: they go to the input box as a Markdown quote,
 * pi-web's way.
 */
function QuoteButton(props: {
  readonly list: RefObject<HTMLDivElement | null>;
  readonly onQuote: (text: string) => void;
}) {
  const { t } = useTranslation();
  const [at, setAt] = useState<{ top: number; left: number; text: string } | undefined>();
  const { list } = props;
  useEffect(() => {
    const element = list.current;
    if (!element) return;
    const look = () => {
      const selection = document.getSelection();
      const text = selection?.toString().trim() ?? "";
      const node = selection?.anchorNode;
      const from = (node instanceof Element ? node : node?.parentElement)?.closest(
        '[data-testid="chat-answer"], [data-testid="chat-said"]',
      );
      if (!selection || selection.rangeCount === 0 || !text || !from || !element.contains(from)) {
        setAt(undefined);
        return;
      }
      const box = selection.getRangeAt(0).getBoundingClientRect();
      const wrap = element.getBoundingClientRect();
      setAt({
        top: Math.max(0, box.top - wrap.top - 28),
        left: Math.min(Math.max(0, box.left - wrap.left), wrap.width - 64),
        text,
      });
    };
    document.addEventListener("selectionchange", look);
    return () => document.removeEventListener("selectionchange", look);
  }, [list]);
  if (!at) return null;
  return (
    <button
      type="button"
      className={styles.quote}
      data-testid="chat-quote"
      style={{ top: at.top, left: at.left }}
      // Pressing it must not take the selection away first.
      onPointerDown={(event) => event.preventDefault()}
      onClick={() => {
        props.onQuote(at.text);
        document.getSelection()?.removeAllRanges();
        setAt(undefined);
      }}
    >
      <Quote size={12} aria-hidden /> {t("chat.compose.quote")}
    </button>
  );
}

/**
 * Where an answer had another model pack than the answer before it: the model changed and a pack
 * was chosen again, or the pack was gone. The line says which pack it is now.
 */
const NO_SWITCHES: readonly string[] = [];

/** The lines of a turn, the same nothing for the many that have none. */
function switchesIn(turn: Turn, lines: ReadonlyMap<ChatEntry, string>): readonly string[] {
  const own = turn.entries.flatMap((entry) => lines.get(entry) ?? []);
  return own.length > 0 ? own : NO_SWITCHES;
}

function packSwitches(
  t: TFunction,
  entries: readonly ChatEntry[],
  snapshot: ModelPacksSnapshot,
): ReadonlyMap<ChatEntry, string> {
  const packs = snapshot.packs;
  const lines = new Map<ChatEntry, string>();
  let before: AssistantEntry | undefined;
  for (const entry of entries) {
    if (entry.role !== "assistant" || !entry.pack || !entry.texts) continue;
    if (
      before?.texts &&
      before.pack &&
      before.texts.id === entry.texts.id &&
      before.texts.hash !== entry.texts.hash
    ) {
      // The version it began with is not kept any more: the one installed went on.
      lines.set(
        entry,
        t("chat.packUpdated", {
          name: noteLabel(t, entry.pack, entry.texts.id, snapshot),
          version: entry.texts.version,
        }),
      );
    } else if (before?.texts && before.pack && before.texts.id !== entry.texts.id) {
      const name = noteLabel(t, entry.pack, entry.texts.id, snapshot);
      const was = before.texts.id;
      lines.set(
        entry,
        before.model === entry.model
          ? // People chose another while the one before is still there; else it went.
            packs.some(({ id }) => id === was)
            ? t("chat.packChosen", { name })
            : t("chat.packChanged", { name })
          : entry.pack.by === "fallback"
            ? t("chat.packSwitchedNone", {
                model: entry.model,
                label: packLabel(t, DEFAULT_PACK, snapshot, true),
              })
            : t("chat.packSwitched", { model: entry.model, name }),
      );
    }
    before = entry;
  }
  return lines;
}

/** How long the words a search found stay lit up in the turn it went to. */
const FOUND_MS = 4000;

/**
 * Lights up the words a search found in a turn, where the browser can (`CSS.highlights`), and the
 * turn itself, for a while.
 */
function markFound(turn: HTMLElement, query: string): void {
  const needle = query.toLowerCase();
  const ranges: Range[] = [];
  const walker = document.createTreeWalker(turn, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent?.toLowerCase() ?? "";
    for (let at = text.indexOf(needle); at >= 0; at = text.indexOf(needle, at + needle.length)) {
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + needle.length);
      ranges.push(range);
      if (ranges.length === 1) node.parentElement?.setAttribute("data-found", "");
    }
  }
  turn.setAttribute("data-found-turn", "");
  const highlights = (CSS as unknown as { highlights?: Map<string, unknown> }).highlights;
  const Highlight = (globalThis as unknown as { Highlight?: new (...ranges: Range[]) => unknown })
    .Highlight;
  if (highlights && Highlight && ranges.length > 0)
    highlights.set("chat-found", new Highlight(...ranges));
  setTimeout(() => {
    turn.removeAttribute("data-found-turn");
    for (const each of turn.querySelectorAll("[data-found]")) each.removeAttribute("data-found");
    highlights?.delete("chat-found");
  }, FOUND_MS);
}

/**
 * The summaries of a conversation by the turn they show before: the one where the summed up part
 * ends, or the first one after it, as for a conversation that starts from the summary of another;
 * under "" where there is no turn yet.
 */
export function summariesByTurn(
  entries: readonly ChatEntry[],
): ReadonlyMap<string, SummaryEntry[]> {
  const users = entries.flatMap((entry, index) =>
    entry.role === "user" ? [{ index, task: entry.task }] : [],
  );
  const found = new Map<string, SummaryEntry[]>();
  for (const entry of entries) {
    if (entry.role !== "summary") continue;
    const turn =
      users.findLast(({ index }) => index <= entry.through) ??
      users.find(({ index }) => index > entry.through);
    // Before any turn, as of a new conversation that goes on from another: at the top.
    const task = turn?.task ?? "";
    found.set(task, [...(found.get(task) ?? []), entry]);
  }
  return found;
}
