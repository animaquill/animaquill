import type { FolderStatus } from "@animaquill/host";
import {
  ChevronDown,
  Clock,
  Ellipsis,
  FolderInput,
  FolderOpen,
  Layers,
  LayoutGrid,
  List,
  Plus,
  Search,
  Settings,
  Star,
  TriangleAlert,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type DragEvent,
  type MouseEvent,
} from "react";
import { useTranslation } from "react-i18next";
import { sizeOf, type UnfinishedExport } from "../export/video.ts";
import {
  cardActions,
  cardStatus,
  composeCards,
  coverColorOf,
  DANGEROUS,
  initialOf,
  type CardAction,
  type ProjectCard,
} from "../start/cards.ts";
import {
  DEFAULT_HABITS,
  groupOfView,
  isWelcome,
  sectionsOf,
  SORTS,
  sortOfView,
  viewCards,
  viewThere,
  type Display,
  type StartSection,
  type ViewId,
} from "../start/views.ts";
import type { CardCover } from "../start/covers.ts";
import type { RenameOutcome } from "../start/rename.ts";
import type { ProjectFoldersSnapshot, WaitingFolder } from "../workbench/project-folders.ts";
import type { Workbench } from "../workbench/workbench.ts";
import { useWorkbench } from "./context.ts";
import { Menu, PopupMenu, type MenuItem } from "../parts/Menu.tsx";
import { PlaceIcon } from "./PlaceIcon.tsx";
import styles from "./StartPage.module.css";
import { agoText, durationText } from "./start-view.ts";

const noSubscription = () => () => {};
const NO_FOLDERS: ProjectFoldersSnapshot = { open: undefined, waiting: undefined, moves: 0 };
const noFolders = () => NO_FOLDERS;
/** How often the times on the page move on. */
const TICK_MS = 60_000;
/** What a card carries while it is dragged onto a group. */
const CARD_TYPE = "application/x-animaquill-card";

const plain = { interpolation: { escapeValue: false } } as const;

/** What exports that stopped halfway take on this device, which people can clear. */
function UnfinishedExports({
  found,
  nameOf,
  refresh,
}: {
  found: readonly UnfinishedExport[];
  nameOf: (project: string) => string;
  refresh: () => void;
}) {
  const { videos } = useWorkbench();
  const { t } = useTranslation();
  if (found.length === 0) return <p className={styles.muted}>{t("start.empty.view")}</p>;
  return (
    <section aria-label={t("export.unfinished.title")} className={styles.exports}>
      <p className={styles.muted}>{t("export.unfinished.about")}</p>
      <ul className={styles.exportList}>
        {found.map(({ id, project, name, bytes, status, done, total }) => (
          <li key={id}>
            <span className={styles.exportName}>
              {t("export.unfinished.item", {
                project: nameOf(project),
                file: name,
                status:
                  total > 0
                    ? t("export.unfinished.percent", {
                        status: t(`export.unfinished.status.${status}`),
                        percent: Math.floor((done / total) * 100),
                      })
                    : t(`export.unfinished.status.${status}`),
                size: sizeOf(bytes),
                ...plain,
              })}
            </span>
            <button
              type="button"
              className={styles.quiet}
              onClick={() => void videos.forget(id).then(refresh)}
            >
              {t("export.unfinished.clear")}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** A project folder that the address of this window asks for, which waits for people. */
function Waiting({ waiting }: { waiting: WaitingFolder }) {
  const { projectFolders } = useWorkbench();
  const { t } = useTranslation();
  const { record, status } = waiting;
  if (!projectFolders) return null;
  if (status === "ask") {
    return (
      <section className={styles.waiting} aria-label={t("folder.continue", { name: record.name })}>
        <button
          type="button"
          className={styles.primary}
          onClick={() => void projectFolders.openRecent(record)}
        >
          <FolderOpen size={16} />
          {t("folder.continue", { name: record.name })}
        </button>
        <p className={styles.muted}>{t("folder.continueHint")}</p>
      </section>
    );
  }
  return (
    <section className={styles.waiting} role="alert">
      <p>
        {status === "gone"
          ? t("folder.waitingGone", { name: record.name })
          : t("folder.waitingBlocked", { name: record.name })}
      </p>
      {status === "gone" && (
        <button
          type="button"
          className={styles.secondary}
          onClick={() => void projectFolders.findAgain(record)}
        >
          {t("folder.findAgain")}
        </button>
      )}
    </section>
  );
}

// ---- the side bar

function SectionLabel({ label }: { label: StartSection["label"] }) {
  const { t } = useTranslation();
  return <>{"key" in label ? t(label.key as "start.view.all") : label.text}</>;
}

const SECTION_ICONS: Partial<Record<string, typeof Clock>> = {
  recent: Clock,
  all: Layers,
  starred: Star,
  exports: TriangleAlert,
};

/** A group of the side bar: its view, a place to drop cards on, and what can be done to it. */
function GroupItem({
  section,
  current,
  onSelect,
  onDropCard,
}: {
  section: StartSection;
  current: boolean;
  onSelect: () => void;
  onDropCard: (card: string) => void;
}) {
  const { organizer, dialogs, notifications } = useWorkbench();
  const { t } = useTranslation();
  const [renaming, setRenaming] = useState(false);
  const [problem, setProblem] = useState<string | undefined>();
  const [isOver, setIsOver] = useState(false);
  const [popup, setPopup] = useState<{ x: number; y: number } | undefined>();
  const id = groupOfView(section.id) as string;
  const name = "text" in section.label ? section.label.text : "";
  const words = { name, ...plain };

  const remove = async () => {
    const go = await dialogs.confirm({
      title: t("start.group.deleteTitle", words),
      message: t("start.group.deleteMessage"),
      confirm: t("start.group.deleteConfirm"),
      danger: true,
    });
    if (go && (await organizer.deleteGroup(id)) === false)
      notifications.push(t("start.group.failed"));
  };
  const items = (): MenuItem[][] => [
    [
      { id: "rename", label: t("start.group.rename"), run: () => setRenaming(true) },
      { id: "delete", label: t("start.group.delete"), danger: true, run: () => void remove() },
    ],
  ];
  const isCard = (event: DragEvent) => event.dataTransfer.types.includes(CARD_TYPE);
  // On entering too: the browser goes by the last of the two.
  const takeCard = (event: DragEvent) => {
    if (!isCard(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    setIsOver(true);
  };

  if (renaming) {
    return (
      <div className={styles.navItem} data-group={id}>
        <NameInput
          label={t("start.group.nameLabel")}
          initial={name}
          problem={problem}
          onCancel={() => {
            setRenaming(false);
            setProblem(undefined);
          }}
          onCommit={async (next) => {
            const outcome = await organizer.renameGroup(id, next);
            if (outcome === true) {
              setRenaming(false);
              setProblem(undefined);
              return true;
            }
            if (outcome === undefined) {
              notifications.push(t("start.group.failed"));
              setRenaming(false);
              return true;
            }
            setProblem(t(`start.group.problem.${outcome}`));
            return false;
          }}
        />
      </div>
    );
  }
  return (
    <div
      className={styles.navItem}
      data-group={id}
      data-drop={isOver || undefined}
      onDragEnter={takeCard}
      onDragOver={takeCard}
      onDragLeave={() => setIsOver(false)}
      onDrop={(event) => {
        setIsOver(false);
        if (!isCard(event)) return;
        event.preventDefault();
        onDropCard(event.dataTransfer.getData(CARD_TYPE));
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        setPopup({ x: event.clientX, y: event.clientY });
      }}
    >
      <button
        type="button"
        className={styles.navButton}
        aria-current={current ? "page" : undefined}
        onClick={onSelect}
      >
        <span className={styles.navName}>
          <SectionLabel label={section.label} />
        </span>
        <span className={styles.count}>{section.count}</span>
      </button>
      <Menu
        label={t("start.group.more", words)}
        trigger={<Ellipsis size={14} />}
        triggerClassName={styles.navMore}
        align="end"
        groups={items}
      />
      {popup && (
        <PopupMenu
          label={t("start.group.more", words)}
          groups={items()}
          x={popup.x}
          y={popup.y}
          onClose={() => setPopup(undefined)}
        />
      )}
    </div>
  );
}

/** A name typed where it shows: Enter keeps it, Escape goes back, leaving keeps it too. */
function NameInput({
  label,
  initial,
  problem,
  onCommit,
  onCancel,
  className,
}: {
  label: string;
  initial: string;
  problem: string | undefined;
  /** Resolves to whether it is over: where not, people can change the name and try again. */
  onCommit: (name: string) => Promise<boolean>;
  onCancel: () => void;
  className?: string | undefined;
}) {
  const [value, setValue] = useState(initial);
  const input = useRef<HTMLInputElement>(null);
  const isDone = useRef(false);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  const commit = () => {
    if (isDone.current) return;
    if (value.trim() === "" || value.trim() === initial.trim()) {
      isDone.current = true;
      onCancel();
      return;
    }
    // Once: Enter, and then leaving the field while it is being kept, would do it twice.
    isDone.current = true;
    void onCommit(value).then((isOver) => {
      if (!isOver) isDone.current = false;
    });
  };
  return (
    <span className={`${styles.nameInput} ${className ?? ""}`}>
      <input
        ref={input}
        aria-label={label}
        aria-invalid={problem !== undefined}
        spellCheck={false}
        autoComplete="off"
        maxLength={200}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            commit();
          } else if (event.key === "Escape") {
            event.preventDefault();
            isDone.current = true;
            onCancel();
          }
        }}
        onBlur={() => {
          // A name that cannot be is not kept by leaving: people see why, and go back.
          if (problem === undefined) commit();
          else {
            isDone.current = true;
            onCancel();
          }
        }}
      />
      {problem && (
        <span className={styles.problem} role="alert">
          {problem}
        </span>
      )}
    </span>
  );
}

function Sidebar({
  sections,
  view,
  onView,
  onNew,
  onDropCard,
}: {
  sections: readonly StartSection[];
  view: ViewId;
  onView: (view: ViewId) => void;
  onNew: () => void;
  onDropCard: (card: string, group: string) => void;
}) {
  const { organizer, notifications } = useWorkbench();
  const { t } = useTranslation();
  const [creating, setCreating] = useState(false);
  const [problem, setProblem] = useState<string | undefined>();
  const mine = sections.filter((section) => section.block === "projects");
  const groups = sections.filter((section) => section.block === "groups");
  return (
    <nav className={styles.nav} aria-label={t("start.sidebar")}>
      <button type="button" className={styles.newProject} onClick={onNew}>
        <Plus size={16} />
        {t("project.new")}
      </button>
      <div className={styles.block} role="group" aria-labelledby="start-block-projects">
        <span className={styles.blockLabel} id="start-block-projects">
          {t("start.block.projects")}
        </span>
        {mine.map((section) => {
          const Icon = SECTION_ICONS[section.id] ?? Layers;
          return (
            <button
              key={section.id}
              type="button"
              className={styles.navButton}
              aria-current={view === section.id ? "page" : undefined}
              data-view={section.id}
              onClick={() => onView(section.id)}
            >
              <Icon size={15} className={styles.navIcon} aria-hidden="true" />
              <span className={styles.navName}>
                <SectionLabel label={section.label} />
              </span>
              {section.count !== undefined && <span className={styles.count}>{section.count}</span>}
            </button>
          );
        })}
      </div>
      <div className={styles.block} role="group" aria-labelledby="start-block-groups">
        <span className={styles.blockLabel} id="start-block-groups">
          {t("start.block.groups")}
        </span>
        {groups.map((section) => (
          <GroupItem
            key={section.id}
            section={section}
            current={view === section.id}
            onSelect={() => onView(section.id)}
            onDropCard={(card) => onDropCard(card, groupOfView(section.id) as string)}
          />
        ))}
        {creating ? (
          <div className={styles.navItem}>
            <NameInput
              label={t("start.group.nameLabel")}
              initial=""
              problem={problem}
              onCancel={() => {
                setCreating(false);
                setProblem(undefined);
              }}
              onCommit={async (name) => {
                const made = await organizer.createGroup(name);
                if (made !== undefined && "problem" in made) {
                  setProblem(t(`start.group.problem.${made.problem}`));
                  return false;
                }
                if (made === undefined) notifications.push(t("start.group.failed"));
                setCreating(false);
                setProblem(undefined);
                return true;
              }}
            />
          </div>
        ) : (
          <button
            type="button"
            className={`${styles.navButton} ${styles.newGroup}`}
            onClick={() => setCreating(true)}
          >
            <Plus size={14} className={styles.navIcon} aria-hidden="true" />
            <span className={styles.navName}>{t("start.group.new")}</span>
          </button>
        )}
      </div>
      <div className={styles.foot}>
        <SettingsButton />
      </div>
    </nav>
  );
}

/** The settings, at the very bottom of the side bar: there is no title bar menu to look in here. */
function SettingsButton() {
  const workbench = useWorkbench();
  const { t } = useTranslation();
  return (
    <button
      type="button"
      className={styles.navButton}
      data-testid="start-settings"
      onClick={() => workbench.openSettings()}
    >
      <Settings size={15} className={styles.navIcon} aria-hidden="true" />
      <span className={styles.navName}>{t("settings.title")}</span>
    </button>
  );
}

// ---- making projects

function NewCards({ large, onNew }: { large: boolean; onNew: (kind: NewKind) => void }) {
  const { canFolders } = useWorkbench();
  const { t } = useTranslation();
  const card = (kind: NewKind, Icon: typeof Clock, title: string, about: string) => (
    <button type="button" className={styles.newCard} data-new={kind} onClick={() => onNew(kind)}>
      <Icon size={large ? 32 : 26} className={styles.newIcon} aria-hidden="true" />
      <span className={styles.newWords}>
        <span className={styles.newTitle}>{title}</span>
        <span className={styles.newAbout}>{about}</span>
      </span>
    </button>
  );
  return (
    <section
      className={styles.newCards}
      data-large={large || undefined}
      aria-label={t("start.new.label")}
    >
      {canFolders ? (
        <>
          {card("new", Plus, t("start.new.project"), t("start.new.localAbout"))}
          {card("openFolder", FolderOpen, t("start.new.open"), t("start.new.openAbout"))}
        </>
      ) : (
        <>
          {card("new", Plus, t("start.new.project"), t("start.new.browserAbout"))}
          {card("import", FolderInput, t("start.new.importHere"), t("start.new.importHereAbout"))}
        </>
      )}
    </section>
  );
}

/**
 * What a card of the new ones does: a new project, one opened from a folder, or where the browser
 * cannot write folders, a copy of one brought into it.
 */
type NewKind = "new" | "openFolder" | "import";

// ---- the projects

interface CardsProps {
  readonly cards: readonly ProjectCard[];
  readonly display: Display;
  /** Which time the cards say: when each was opened, or when it changed. */
  readonly time: "opened" | "updated";
  readonly now: number;
  readonly label: string;
  readonly actions: CardActions;
  readonly statuses: ReadonlyMap<string, FolderStatus>;
  readonly copies: ReadonlyMap<string, number>;
  readonly busy: boolean;
  /** The cover of each card, by its id, see `StartCovers`. */
  readonly covers: ReadonlyMap<string, CardCover>;
}

/** What the page does for a card. */
interface CardActions {
  open(card: ProjectCard): void;
  run(card: ProjectCard, action: CardAction, at: HTMLElement | null): void;
  rename(card: ProjectCard, name: string): Promise<RenameOutcome>;
  renaming: string | undefined;
  stopRenaming(): void;
  star(card: ProjectCard): void;
}

function CardList(props: CardsProps) {
  const { t } = useTranslation();
  const { cards, display, label, covers } = props;
  // A column that would be empty everywhere is left out.
  const hasDuration = cards.some((card) => covers.get(card.id)?.durationMs !== undefined);
  return (
    <ul
      className={display === "list" ? styles.rows : styles.grid}
      aria-label={label}
      data-duration={hasDuration || undefined}
    >
      {display === "list" && (
        <li className={styles.rowHead} aria-hidden="true">
          <span>{t("start.list.name")}</span>
          <span>{t("start.list.place")}</span>
          {hasDuration && <span>{t("start.list.duration")}</span>}
          <span>{t(props.time === "opened" ? "start.list.opened" : "start.list.changed")}</span>
        </li>
      )}
      {cards.map((card) => (
        <CardItem key={card.id} card={card} {...props} />
      ))}
    </ul>
  );
}

function CardItem({
  card,
  cards,
  display,
  time,
  now,
  actions,
  statuses,
  copies,
  busy,
  covers,
}: CardsProps & { card: ProjectCard }) {
  const workbench = useWorkbench();
  const { t } = useTranslation();
  const more = useRef<HTMLDivElement>(null);
  const [problem, setProblem] = useState<string | undefined>();
  const folder = statuses.get(card.id);
  const status = cardStatus(card, folder, t);
  const at = time === "opened" ? card.openedAt : card.updatedAt;
  const when = at === undefined ? undefined : agoText(at, now, t);
  const words = { name: card.name, ...plain };
  const href = workbench.linkTo(card.id);
  const isRenaming = actions.renaming === card.id;
  const groups = cardActions(card, {
    folder,
    copies: copies.get(card.id) ?? 0,
    covers: workbench.canChooseCovers,
    coverChosen: covers.get(card.id)?.chosen === true,
  });
  const menu = (): MenuItem[][] =>
    groups.map((group) =>
      group.map((action): MenuItem => ({
        id: action,
        label: t(`start.menu.${action}`),
        ...(DANGEROUS.has(action) && { danger: true }),
        ...(busy && { disabled: true }),
        run: () => actions.run(card, action, more.current),
      })),
    );
  const onClick = (event: MouseEvent) => {
    // With Ctrl, Command or Shift the browser opens the link in a new tab or window, as people
    // expect, and so it does with the middle button, which is no click.
    if (href && (event.ctrlKey || event.metaKey || event.shiftKey)) return;
    event.preventDefault();
    actions.open(card);
  };
  const picture = covers.get(card.id)?.url;
  const durationMs = covers.get(card.id)?.durationMs;
  const cover = (
    <span
      className={styles.cover}
      style={{ "--cover": `var(--aq-cover-${coverColorOf(card)})` } as CSSProperties}
      data-picture={picture !== undefined || undefined}
      aria-hidden="true"
    >
      {picture === undefined ? (
        <span className={styles.initial}>{initialOf(card.name)}</span>
      ) : (
        <img className={styles.picture} src={picture} alt="" draggable={false} />
      )}
      {durationMs !== undefined && display === "cards" && (
        <span className={styles.duration}>{durationText(durationMs)}</span>
      )}
      {card.description !== undefined && display === "cards" && (
        // What the project says about itself, over its cover while the pointer is on the card.
        <span className={styles.description} data-card-description="">
          {card.description}
        </span>
      )}
    </span>
  );
  const name = isRenaming ? (
    <NameInput
      className={styles.renameInput}
      label={t("start.card.renameLabel", words)}
      initial={card.name}
      problem={problem}
      onCancel={() => {
        setProblem(undefined);
        actions.stopRenaming();
      }}
      onCommit={async (next) => {
        const outcome = await actions.rename(card, next);
        if (outcome === "renamed" || outcome === "unchanged") {
          actions.stopRenaming();
          return true;
        }
        // Said once, where people typed it.
        setProblem(t(`start.rename.${outcome}`));
        return false;
      }}
    />
  ) : (
    <span className={styles.name} data-card-name="">
      {card.name}
    </span>
  );
  const statusLine = (
    <span className={styles.status} data-tone={status.tone} title={status.hint}>
      <PlaceIcon
        place={card.kind}
        className={styles.placeIcon}
        label={t(`start.place.${card.kind}`)}
      />
      <span className={styles.statusText}>{status.text}</span>
      {display === "cards" && when !== undefined && (
        <>
          <span aria-hidden="true">·</span>
          <span className={styles.when}>{when}</span>
        </>
      )}
    </span>
  );
  const inside =
    display === "cards" ? (
      <>
        {cover}
        <span className={styles.words}>
          {name}
          {statusLine}
        </span>
      </>
    ) : (
      <>
        <span className={styles.cellName}>
          <span
            className={styles.swatch}
            style={{ "--cover": `var(--aq-cover-${coverColorOf(card)})` } as CSSProperties}
            data-picture={picture !== undefined || undefined}
            aria-hidden="true"
          >
            {picture === undefined ? (
              initialOf(card.name)
            ) : (
              <img className={styles.picture} src={picture} alt="" draggable={false} />
            )}
          </span>
          {name}
        </span>
        <span className={styles.cell}>{statusLine}</span>
        {cards.some((each) => covers.get(each.id)?.durationMs !== undefined) && (
          <span className={styles.cell}>
            {durationMs === undefined ? "" : durationText(durationMs)}
          </span>
        )}
        <span className={styles.cell}>{when ?? ""}</span>
      </>
    );
  const linkProps = {
    className: styles.cardLink,
    // The cover is a picture to the screen reader: the description is said with the card.
    ...(card.description !== undefined && { "aria-description": card.description }),
    // In the list there is no cover to show it on.
    ...(card.description !== undefined && display !== "cards" && { title: card.description }),
    draggable: !isRenaming,
    onDragStart: (event: DragEvent) => {
      event.dataTransfer.setData(CARD_TYPE, card.id);
      event.dataTransfer.effectAllowed = "copyMove";
    },
    "aria-disabled": busy || undefined,
    onClick,
  };
  return (
    <li
      className={display === "cards" ? styles.card : styles.row}
      data-project={card.id}
      data-kind={card.kind}
      data-starred={card.starred || undefined}
    >
      {isRenaming ? (
        // No link around a field people type in.
        <div className={styles.cardLink}>{inside}</div>
      ) : href ? (
        <a {...linkProps} href={href}>
          {inside}
        </a>
      ) : (
        <button type="button" {...linkProps}>
          {inside}
        </button>
      )}
      <button
        type="button"
        className={styles.star}
        aria-pressed={card.starred}
        aria-label={t(card.starred ? "start.card.unstar" : "start.card.star", words)}
        title={t(card.starred ? "start.menu.unstar" : "start.menu.star")}
        onClick={() => actions.star(card)}
      >
        <Star size={15} aria-hidden="true" />
      </button>
      <div className={styles.more} ref={more}>
        <Menu
          label={t("start.more", words)}
          trigger={<Ellipsis size={16} />}
          triggerClassName={styles.moreButton}
          align="end"
          groups={menu}
        />
      </div>
    </li>
  );
}

// ---- the page

/** What the start page does with the projects, as one place for every card and menu. */
function useCardActions(
  workbench: Workbench,
  refresh: () => void,
  setRenaming: (card: string | undefined) => void,
  renaming: string | undefined,
  setPicking: (picking: { card: ProjectCard; x: number; y: number } | undefined) => void,
): { actions: CardActions; busy: boolean } {
  const { t } = useTranslation();
  /** One thing at a time: a project that opens must not be asked for twice. */
  const [busy, setBusy] = useState(false);
  const run = (work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    void work().finally(() => {
      setBusy(false);
      refresh();
    });
  };
  const open = async (card: ProjectCard): Promise<void> => {
    if (card.record) await workbench.projectFolders?.openRecent(card.record);
    else await workbench.openProject(card.id);
  };
  const actions: CardActions = {
    open: (card) => run(() => open(card)),
    renaming,
    stopRenaming: () => setRenaming(undefined),
    rename: (card, name) => workbench.renameUnopened(card.id, name),
    star: (card) => {
      void workbench.organizer.star(card.id, !card.starred).then((done) => {
        if (done === false) workbench.notifications.push(t("start.group.markFailed"));
      });
    },
    run: (card, action, at) => {
      const { projectFolders } = workbench;
      const { record } = card;
      switch (action) {
        case "open":
          actions.open(card);
          return;
        case "openWithoutScenes":
          run(() => workbench.withoutScenes(() => open(card)));
          return;
        case "rename":
          setRenaming(card.id);
          return;
        case "star":
        case "unstar":
          actions.star(card);
          return;
        case "moveToGroup": {
          const box = at?.getBoundingClientRect();
          setPicking({ card, x: box ? box.right - 220 : 0, y: box ? box.bottom + 4 : 0 });
          return;
        }
        case "saveCopy":
          run(async () => {
            await open(card);
            if (workbench.session.key === card.id) await workbench.exportProject();
          });
          return;
        case "findAgain":
          if (record && projectFolders) run(() => projectFolders.findAgain(record));
          return;
        case "saveElsewhere":
          if (record && projectFolders) run(() => projectFolders.saveElsewhere(record));
          return;
        case "releaseCopies":
          if (record && projectFolders) run(() => projectFolders.releaseCopies(record));
          return;
        case "removeFromList":
          if (record && projectFolders) run(() => projectFolders.remove(record));
          return;
        case "delete":
          run(() => workbench.removeProject(card));
          return;
        case "setCover":
          // Right in the click: the browser lets a page ask for a file only then.
          void workbench.chooseCover(card.id).finally(refresh);
          return;
        case "autoCover":
          run(() => workbench.restoreAutoCover(card.id));
          return;
      }
    },
  };
  return { actions, busy };
}

/**
 * What people see before a project is open: every panel needs a project to show anything. A side bar
 * of views and groups, and on the right the view, with ways to make a project and a card for every
 * project in it. What each card says and offers is in `start/cards.ts`, which views list what in
 * `start/views.ts`.
 */
export function StartPage() {
  const workbench = useWorkbench();
  const { projectFolders, start, organizer, startHabits, startCovers, videos } = workbench;
  const { t } = useTranslation();
  const lists = useSyncExternalStore(start.subscribe, start.getSnapshot);
  const organized = useSyncExternalStore(organizer.subscribe, organizer.getSnapshot);
  const habits = useSyncExternalStore(startHabits.subscribe, startHabits.getSnapshot);
  const folders = useSyncExternalStore(
    projectFolders?.subscribe ?? noSubscription,
    projectFolders?.getSnapshot ?? noFolders,
  );
  const [now, setNow] = useState(() => Date.now());
  const [view, setView] = useState<ViewId>("recent");
  const [search, setSearch] = useState("");
  const [renaming, setRenaming] = useState<string | undefined>();
  const [picking, setPicking] = useState<{ card: ProjectCard; x: number; y: number }>();
  const [exports, setExports] = useState<readonly UnfinishedExport[]>([]);
  const [statuses, setStatuses] = useState<ReadonlyMap<string, FolderStatus>>(new Map());
  const [copies, setCopies] = useState<ReadonlyMap<string, number>>(new Map());
  const main = useRef<HTMLElement>(null);
  const refresh = useCallback(() => void start.refresh(), [start]);
  const readExports = useCallback(() => void videos.unfinished().then(setExports), [videos]);

  // A folder that people let the editor at again is listed as it is now.
  useEffect(refresh, [refresh, folders.waiting]);
  useEffect(readExports, [readExports]);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, []);
  // People come back to the window: what another window did meanwhile shows.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh]);
  // Looking at a folder can take a while, as on a network: the page does not wait for it.
  useEffect(() => {
    if (!projectFolders) return;
    let isCurrent = true;
    for (const { record } of lists.folders) {
      void projectFolders.projects.statusOf(record).then((status) => {
        if (isCurrent) setStatuses((before) => new Map(before).set(record.id, status));
      });
      void projectFolders.copiesOf(record).then((size) => {
        if (isCurrent) setCopies((before) => new Map(before).set(record.id, size));
      });
    }
    return () => {
      isCurrent = false;
    };
  }, [projectFolders, lists.folders]);

  const cards = useMemo(() => composeCards(lists, organized), [lists, organized]);
  const sections = sectionsOf({
    cards,
    groups: organized.groups,
    unfinishedExports: exports.length,
  });
  const current = viewThere(view, sections);
  const habit = habits.get(current) ?? DEFAULT_HABITS;
  const sort = sortOfView(current, habit.sort);
  const listed = viewCards(cards, { view: current, search, sort });
  const { loading, failed } = lists;
  const welcome = !loading && !failed && isWelcome(cards, current);
  const group = groupOfView(current);
  const title =
    sections.find((section) => section.id === current)?.label ??
    ({ key: "start.view.recent" } as const);
  const covers = useSyncExternalStore(startCovers.subscribe, startCovers.getSnapshot);
  const { actions, busy } = useCardActions(workbench, refresh, setRenaming, renaming, setPicking);
  // After every render: it only works out what changed.
  useEffect(() => startCovers.show(listed));

  const newProject = (kind: NewKind = "new") => {
    // Made from a group, it goes into that group.
    const into = group;
    const before = workbench.session.key;
    const work =
      kind === "openFolder"
        ? workbench.openFolder()
        : kind === "import"
          ? workbench.importProject()
          : workbench.newProject();
    void work.then(async () => {
      const key = workbench.session.key;
      if (into !== undefined && key !== undefined && key !== before && kind !== "openFolder") {
        await organizer.moveToGroup(key, into);
      }
      refresh();
    });
  };
  const dropOnGroup = (cardId: string, into: string) => {
    void organizer.moveToGroup(cardId, into).then((done) => {
      if (done === false) workbench.notifications.push(t("start.group.markFailed"));
    });
  };
  const pickGroup = (card: ProjectCard): MenuItem[][] => {
    const move = (into: string | undefined) =>
      void organizer.moveToGroup(card.id, into).then((done) => {
        if (done === false) workbench.notifications.push(t("start.group.markFailed"));
      });
    return [
      organized.groups.map((each) => ({
        id: each.id,
        label: each.name,
        selected: card.group === each.id,
        run: () => move(each.id),
      })),
      [
        {
          id: "none",
          label: t("start.group.none"),
          selected: card.group === undefined,
          run: () => move(undefined),
        },
        {
          id: "new",
          label: t("start.group.newEntry"),
          run: () =>
            void (async () => {
              const name = await workbench.dialogs.prompt({
                title: t("start.group.new"),
                confirm: t("project.create"),
              });
              if (!name) return;
              const made = await organizer.createGroup(name);
              if (made === undefined) workbench.notifications.push(t("start.group.failed"));
              else if ("problem" in made)
                workbench.notifications.push(t(`start.group.problem.${made.problem}`));
              else move(made.id);
            })(),
        },
      ],
    ].filter((items) => items.length > 0);
  };

  const nameOf = (project: string) => cards.find((card) => card.id === project)?.name ?? "";
  const cardsProps = {
    now,
    actions,
    statuses,
    copies,
    busy,
    covers,
  } as const;
  const time = sort === "opened" ? "opened" : "updated";

  /** What the view says where it lists nothing. */
  const emptyText = (): string => {
    if (search.trim() !== "") return t("start.empty.search", { search: search.trim(), ...plain });
    if (current === "starred") return t("start.empty.starred");
    if (group !== undefined) return t("start.empty.group");
    return t("start.empty.view");
  };

  return (
    <div className={styles.page}>
      <Sidebar
        sections={sections}
        view={current}
        onView={(next) => {
          setView(next);
          setRenaming(undefined);
        }}
        onNew={() => newProject()}
        onDropCard={dropOnGroup}
      />
      <main className={styles.main} ref={main} tabIndex={-1} data-view={current}>
        {folders.waiting && <Waiting waiting={folders.waiting} />}
        <div className={styles.head}>
          <h1>
            <SectionLabel label={title} />
          </h1>
          {!loading && !welcome && current !== "exports" && (
            <div className={styles.tools}>
              <label className={styles.search}>
                <Search size={15} aria-hidden="true" />
                <input
                  type="search"
                  placeholder={t("start.search")}
                  aria-label={t("start.search")}
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </label>
              {current !== "recent" && (
                <Menu
                  label={t("start.sort.label", { sort: t(`start.sort.${sort}`) })}
                  trigger={
                    <>
                      {t(`start.sort.${sort}`)}
                      <ChevronDown size={14} aria-hidden="true" />
                    </>
                  }
                  triggerClassName={styles.sort}
                  align="end"
                  groups={() => [
                    SORTS.map((each) => ({
                      id: each,
                      label: t(`start.sort.${each}`),
                      selected: each === sort,
                      run: () => startHabits.set(current, { sort: each }),
                    })),
                  ]}
                />
              )}
              <div className={styles.display} role="group" aria-label={t("start.display.label")}>
                <button
                  type="button"
                  aria-pressed={habit.display === "cards"}
                  aria-label={t("start.display.cards")}
                  title={t("start.display.cards")}
                  onClick={() => startHabits.set(current, { display: "cards" })}
                >
                  <LayoutGrid size={16} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-pressed={habit.display === "list"}
                  aria-label={t("start.display.list")}
                  title={t("start.display.list")}
                  onClick={() => startHabits.set(current, { display: "list" })}
                >
                  <List size={16} aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Nothing until what this computer has is read: the page does not jump from one to
            the other as it comes, which people would see, and what they drop would miss. */}
        {loading ? null : welcome ? (
          <section className={styles.welcome} aria-label={t("start.welcome")}>
            <h2>{t("start.welcome")}</h2>
            <p className={styles.muted}>
              {t(projectFolders ? "start.welcomeAbout" : "start.welcomeBrowser")}
            </p>
            <NewCards large onNew={newProject} />
          </section>
        ) : (
          current !== "exports" && <NewCards large={false} onNew={newProject} />
        )}

        {failed && (
          <p className={styles.note} role="alert">
            <TriangleAlert size={14} aria-hidden="true" className={styles.warningText} />
            <span>{t("project.listFailed")}</span>
          </p>
        )}

        {current === "exports" ? (
          <UnfinishedExports found={exports} nameOf={nameOf} refresh={readExports} />
        ) : welcome ? null : listed.length > 0 ? (
          <CardList
            cards={listed}
            display={habit.display}
            time={time}
            label={t("start.projects")}
            {...cardsProps}
          />
        ) : (
          !loading && !failed && <p className={styles.empty}>{emptyText()}</p>
        )}
      </main>
      {picking && (
        <PopupMenu
          label={t("start.group.moveTitle", { name: picking.card.name, ...plain })}
          groups={pickGroup(picking.card)}
          x={picking.x}
          y={picking.y}
          onClose={() => setPicking(undefined)}
        />
      )}
      {projectFolders && <DropHint />}
    </div>
  );
}

/** How long a drag over the page counts as there without a word from it, see `DropHint`. */
const DRAG_GONE_MS = 1000;

/**
 * While files are dragged over the page: letting go opens a folder, see `mountEditor`. Nothing that
 * the pointer can land on, so that the page under it stays as it is.
 */
function DropHint() {
  const { dialogs } = useWorkbench();
  const { t } = useTranslation();
  const asking = useSyncExternalStore(dialogs.subscribe, dialogs.getSnapshot) !== undefined;
  const [over, setOver] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const gone = () => {
      clearTimeout(timer);
      setOver(false);
    };
    const here = (event: globalThis.DragEvent) => {
      if (!event.dataTransfer?.types.includes("Files")) return;
      setOver(true);
      // The browser says when a drag leaves the window, but not always when it ends elsewhere.
      clearTimeout(timer);
      timer = setTimeout(gone, DRAG_GONE_MS);
    };
    const left = (event: globalThis.DragEvent) => {
      if (event.relatedTarget === null) gone();
    };
    window.addEventListener("dragenter", here);
    window.addEventListener("dragover", here);
    window.addEventListener("dragleave", left);
    window.addEventListener("drop", gone);
    window.addEventListener("dragend", gone);
    return () => {
      gone();
      window.removeEventListener("dragenter", here);
      window.removeEventListener("dragover", here);
      window.removeEventListener("dragleave", left);
      window.removeEventListener("drop", gone);
      window.removeEventListener("dragend", gone);
    };
  }, []);
  if (!over || asking) return null;
  return (
    <div className={styles.dropHint} role="status">
      <FolderOpen size={32} aria-hidden="true" />
      <p className={styles.dropHintTitle}>{t("start.dropHint")}</p>
      <p>{t("start.dropHintAbout")}</p>
    </div>
  );
}
