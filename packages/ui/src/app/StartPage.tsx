import type { FolderStatus } from "@animaquill/host";
import {
  ChevronDown,
  Clock,
  Ellipsis,
  FolderOpen,
  Layers,
  LayoutGrid,
  List,
  Plus,
  Search,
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
import { SCRIPT_ACCEPT, isScript } from "../start/ask.ts";
import { wallOf } from "../start/wall.ts";
import { chooseFiles } from "../media/choose-files.ts";
import { useWorkbench } from "./context.ts";
import { IconButton } from "../parts/Button.tsx";
import { Menu, PopupMenu, type MenuItem } from "../parts/Menu.tsx";
import { TextField } from "../parts/TextField.tsx";
import { PlaceIcon } from "./PlaceIcon.tsx";
import { AskBox, type AskBoxHandle } from "./start/AskBox.tsx";
import { Examples } from "./start/Examples.tsx";
import { useWidth } from "./start/useWidth.ts";
import { Ways, type Way } from "./start/Ways.tsx";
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

// ---- the views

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

/** The views and the groups in a row over the projects, which cards are dragged onto. */
function Views({
  sections,
  view,
  onView,
  onDropCard,
}: {
  sections: readonly StartSection[];
  view: ViewId;
  onView: (view: ViewId) => void;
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
      <div className={styles.block} role="group" aria-label={t("start.block.projects")}>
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
      <div className={styles.block} role="group" aria-label={t("start.block.groups")}>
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
    </nav>
  );
}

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
  /** The first card is large, where there is room for that: the one people were in last. */
  readonly firstLarge: boolean;
}

/** Between two covers of the wall, how high its rows are, how wide a place is, and the words under. */
const WALL = { gap: 3, row: 148, least: 140, words: 26, largeWords: 52 } as const;
/** The shape of a cover that is a colour and a letter. */
const PLAIN_RATIO = 16 / 9;

/** What the page does for a card. */
interface CardActions {
  open(card: ProjectCard): void;
  run(card: ProjectCard, action: CardAction, at: HTMLElement | null): void;
  rename(card: ProjectCard, name: string): Promise<RenameOutcome>;
  renaming: string | undefined;
  stopRenaming(): void;
  star(card: ProjectCard): void;
}

/** The projects as a wall of their covers, each in its own shape, see `wallOf`. */
function CardWall(props: CardsProps) {
  const { cards, label, covers, firstLarge } = props;
  const [list, width] = useWidth<HTMLUListElement>();
  const { tiles, height, hasLarge } = wallOf(
    cards.map(({ id }) => covers.get(id)?.ratio ?? PLAIN_RATIO),
    {
      width,
      gap: WALL.gap,
      row: WALL.row,
      least: WALL.least,
      words: WALL.words,
      ...(firstLarge && { largeWords: WALL.largeWords }),
    },
  );
  return (
    <ul ref={list} className={styles.wall} aria-label={label} style={{ height }}>
      {cards.map((card, index) => {
        const tile = tiles[index];
        if (!tile) return null;
        const large = hasLarge && index === 0;
        const { left, top, picture } = tile;
        const place = {
          left,
          top,
          width: tile.width,
          height: picture + (large ? WALL.largeWords : WALL.words),
        };
        const ratio = covers.get(card.id)?.ratio;
        return (
          <CardItem
            key={card.id}
            card={card}
            {...props}
            place={place}
            large={large}
            hasSides={ratio !== undefined && ratio * picture < tile.width - 1}
          />
        );
      })}
    </ul>
  );
}

const CardList = (props: CardsProps) =>
  props.display === "cards" ? <CardWall {...props} /> : <CardRows {...props} />;

function CardRows(props: CardsProps) {
  const { t } = useTranslation();
  const { cards, label, covers } = props;
  // A column that would be empty everywhere is left out.
  const hasDuration = cards.some((card) => covers.get(card.id)?.durationMs !== undefined);
  return (
    <ul className={styles.rows} aria-label={label} data-duration={hasDuration || undefined}>
      <li className={styles.rowHead} aria-hidden="true">
        <span>{t("start.list.name")}</span>
        <span>{t("start.list.place")}</span>
        {hasDuration && <span>{t("start.list.duration")}</span>}
        <span>{t(props.time === "opened" ? "start.list.opened" : "start.list.changed")}</span>
      </li>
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
  place,
  large = false,
  hasSides = false,
}: CardsProps & {
  card: ProjectCard;
  place?: CSSProperties;
  large?: boolean;
  /** The picture leaves room at its sides, where a blur of it goes. */
  hasSides?: boolean;
}) {
  const workbench = useWorkbench();
  const { t } = useTranslation();
  const more = useRef<HTMLDivElement>(null);
  const [popup, setPopup] = useState<{ x: number; y: number }>();
  const [problem, setProblem] = useState<string | undefined>();
  const folder = statuses.get(card.id);
  const status = cardStatus(card, folder, t);
  const at = time === "opened" ? card.openedAt : card.updatedAt;
  const when = at === undefined ? undefined : agoText(at, now, t);
  const words = { name: card.name, ...plain };
  const href = workbench.linkTo(card.id);
  const isRenaming = actions.renaming === card.id;
  const isLost = card.record !== undefined && status.tone === "warning";
  const groups = cardActions(card, {
    folder,
    copies: copies.get(card.id) ?? 0,
    folders: workbench.canFolders,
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
        <>
          {hasSides && <img className={styles.sides} src={picture} alt="" draggable={false} />}
          <img className={styles.picture} src={picture} alt="" draggable={false} />
        </>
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
  // The small cards have it before the name, and the words after the name say it.
  const saysPlace = large || display !== "cards";
  const placeIcon = isLost ? (
    <TriangleAlert size={13} aria-hidden="true" className={styles.placeIcon} />
  ) : (
    <PlaceIcon
      place={card.kind}
      size={13}
      className={styles.placeIcon}
      {...(saysPlace && { label: t(`start.place.${card.kind}`) })}
    />
  );
  const statusLine = (
    <span className={styles.status} data-tone={status.tone} title={status.hint ?? status.text}>
      {saysPlace && placeIcon}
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
          {!large && placeIcon}
          <span className={styles.line}>
            {name}
            {statusLine}
          </span>
          {durationMs !== undefined && !isLost && (
            <span className={styles.duration}>{durationText(durationMs)}</span>
          )}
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
      style={place}
      data-large={large || undefined}
      data-lost={isLost || undefined}
      onContextMenu={(event) => {
        // The menu of the browser stays for a name people type.
        if (isRenaming) return;
        event.preventDefault();
        setPopup({ x: event.clientX, y: event.clientY });
      }}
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
      {popup && (
        <PopupMenu
          label={t("start.more", words)}
          groups={menu()}
          x={popup.x}
          y={popup.y}
          onClose={() => setPopup(undefined)}
        />
      )}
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
        case "moveToFolder":
          // Right in the click: the browser asks for a folder only then.
          run(() => workbench.moveToFolder(card.id));
          return;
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
 * What people see before a project is open: every panel needs a project to show anything. First where
 * they say what video they want, see `AskBox`, and the other ways to begin; then their projects as a
 * wall of covers, by views and groups; and what comes with the editor to start from. What each card
 * says and offers is in `start/cards.ts`, which views list what in `start/views.ts`.
 */
export function StartPage() {
  const workbench = useWorkbench();
  const { projectFolders, start, organizer, startHabits, startCovers, videos } = workbench;
  const { ask, examples } = workbench;
  const { t } = useTranslation();
  const box = useRef<AskBoxHandle>(null);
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

  // A folder that people let the editor at again is listed as it is now, and so is a project that
  // moved into a folder.
  useEffect(refresh, [refresh, folders.waiting, folders.moves]);
  useEffect(readExports, [readExports]);
  useEffect(() => void examples.load(), [examples]);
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
  const covers = useSyncExternalStore(startCovers.subscribe, startCovers.getSnapshot);
  const { actions, busy } = useCardActions(workbench, refresh, setRenaming, renaming, setPicking);
  // After every render: it only works out what changed.
  useEffect(() => startCovers.show(listed));

  /** A script or a voice people have already goes into the box, with what to make of it. */
  const startFromScript = async () => {
    const files = await chooseFiles(SCRIPT_ACCEPT, true);
    if (files.length === 0) return;
    ask.addFiles(files);
    if (ask.getSnapshot().text.trim() === "")
      ask.write(t(files.some(isScript) ? "start.ask.script" : "start.ask.voice"));
    box.current?.focus();
  };
  const begin = (way: Way) => {
    if (way === "script") return void startFromScript();
    // Made from a group, it goes into that group.
    const into = group;
    const before = workbench.session.key;
    const work =
      way === "openFolder"
        ? workbench.openFolder()
        : way === "import"
          ? workbench.importProject()
          : way === "backup"
            ? workbench.importBackup()
            : workbench.newProject();
    void work.then(async () => {
      const key = workbench.session.key;
      if (into !== undefined && key !== undefined && key !== before && way !== "openFolder") {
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

  /** Files that people let go of on the page go into the box; a folder opens, see `mountEditor`. */
  const onDrop = (event: DragEvent) => {
    const items = [...event.dataTransfer.items].filter(({ kind }) => kind === "file");
    const files = [...event.dataTransfer.files];
    if (items.length === 0 || items.some((item) => item.webkitGetAsEntry()?.isDirectory)) return;
    event.preventDefault();
    ask.addFiles(files);
    box.current?.focus();
  };

  /** What the view says where it lists nothing. */
  const emptyText = (): string => {
    if (search.trim() !== "") return t("start.empty.search", { search: search.trim(), ...plain });
    if (current === "starred") return t("start.empty.starred");
    if (group !== undefined) return t("start.empty.group");
    return t("start.empty.view");
  };

  return (
    <div className={styles.page} onDrop={onDrop}>
      <main className={styles.main} ref={main} tabIndex={-1} data-view={current}>
        {folders.waiting && <Waiting waiting={folders.waiting} />}
        {/* Nothing until what this computer has is read: the page does not jump from one to
            the other as it comes, which people would see, and what they drop would miss. */}
        {!loading && (
          <>
            <h1 className={styles.unseen}>{t("start.ask.title")}</h1>
            <div className={styles.launch} data-compact={!welcome || undefined}>
              <AskBox ref={box} compact={!welcome} />
              <Ways compact={!welcome} onWay={begin} />
            </div>
          </>
        )}
        {welcome && <Tries onPick={() => box.current?.focus()} />}

        {!loading && !welcome && (
          <div className={styles.head}>
            <Views
              sections={sections}
              view={current}
              onView={(next) => {
                setView(next);
                setRenaming(undefined);
              }}
              onDropCard={dropOnGroup}
            />
            {current !== "exports" && (
              <div className={styles.tools}>
                <TextField
                  type="search"
                  className={styles.search}
                  icon={<Search size={14} aria-hidden="true" />}
                  label={t("start.search")}
                  placeholder={t("start.search")}
                  value={search}
                  onChange={setSearch}
                  clearable
                />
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
                  <IconButton
                    pressed={habit.display === "cards"}
                    label={t("start.display.cards")}
                    onClick={() => startHabits.set(current, { display: "cards" })}
                  >
                    <LayoutGrid size={16} aria-hidden="true" />
                  </IconButton>
                  <IconButton
                    pressed={habit.display === "list"}
                    label={t("start.display.list")}
                    onClick={() => startHabits.set(current, { display: "list" })}
                  >
                    <List size={16} aria-hidden="true" />
                  </IconButton>
                </div>
              </div>
            )}
          </div>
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
            firstLarge={current === "recent" && search.trim() === ""}
            {...cardsProps}
          />
        ) : (
          !loading && !failed && <p className={styles.empty}>{emptyText()}</p>
        )}
        {!loading && (
          <>
            <Examples kind="example" />
            <Examples kind="template" />
          </>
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
      <DropHint />
    </div>
  );
}

/** A few things people could ask for, which go into the box as words of theirs, not out. */
function Tries({ onPick }: { onPick: () => void }) {
  const { ask } = useWorkbench();
  const { t } = useTranslation();
  const tries = t("start.ask.tries", { returnObjects: true });
  return (
    <p className={styles.tries}>
      <span>{t("start.ask.try")}</span>
      {tries.map((text) => (
        <button
          key={text}
          type="button"
          onClick={() => {
            ask.write(text);
            onPick();
          }}
        >
          {text}
        </button>
      ))}
    </p>
  );
}

/** How long a drag over the page counts as there without a word from it, see `DropHint`. */
const DRAG_GONE_MS = 1000;

/**
 * While files are dragged over the page: letting go opens a folder, see `mountEditor`, and puts
 * files into the box. Nothing that the pointer can land on, so that the page under it stays as it
 * is.
 */
function DropHint() {
  const { dialogs, canFolders } = useWorkbench();
  const { t } = useTranslation();
  const asking = useSyncExternalStore(dialogs.subscribe, dialogs.getSnapshot) !== undefined;
  const [over, setOver] = useState<"folder" | "files">();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const gone = () => {
      clearTimeout(timer);
      setOver(undefined);
    };
    const here = (event: globalThis.DragEvent) => {
      if (!event.dataTransfer?.types.includes("Files")) return;
      // A folder has no type, as far as a page is told before it is let go.
      const isTyped = [...event.dataTransfer.items].some(({ type }) => type !== "");
      setOver(isTyped || !canFolders ? "files" : "folder");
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
  }, [canFolders]);
  if (!over || asking) return null;
  return (
    <div className={styles.dropHint} role="status">
      <FolderOpen size={32} aria-hidden="true" />
      <p className={styles.dropHintTitle}>
        {t(over === "files" ? "start.ask.drop" : "start.dropHint")}
      </p>
      {over === "folder" && <p>{t("start.dropHintAbout")}</p>}
    </div>
  );
}
