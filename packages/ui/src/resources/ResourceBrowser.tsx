import { ChevronDown, ChevronRight, Search, Star } from "lucide-react";
import {
  Fragment,
  memo,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentType,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import { PopupMenu, type MenuItem } from "../parts/Menu.tsx";
import { usePanelShown, useWorkbench } from "../app/context.ts";
import { useNotice } from "./notice.ts";
import {
  GROUPINGS,
  browse,
  recentShown,
  steadyRecent,
  type GroupKey,
  type Grouping,
  type Resource,
} from "./resources.ts";
import styles from "./ResourceBrowser.module.css";

/** Why a resource cannot be used where people are now. */
export interface Unavailable {
  /** In a sentence, for people. */
  readonly reason: string;
  /** It can still be dragged somewhere: where it goes says itself whether it can go there. */
  readonly draggable: boolean;
}

export interface ResourceIconProps<T> {
  readonly resource: Resource<T>;
  /** Under the pointer or the keyboard: a moving preview plays. */
  readonly playing: boolean;
}

export interface ResourceBrowserProps<T> {
  /** The type of the tab, which its way of grouping is kept by. */
  readonly tab: string;
  /** What the list is called, for screen readers. */
  readonly label: string;
  readonly searchLabel: string;
  readonly resources: readonly Resource<T>[];
  /** Types in the order they show when grouped by type. */
  readonly types: readonly string[];
  /** A type that what is selected is about, which comes first. */
  readonly firstType?: string | undefined;
  readonly defaultGrouping: Grouping;
  readonly typeName: (type: string) => string;
  /** What a section within a type is called, see `Resource.section`. Without it, there are none. */
  readonly sectionName?: (section: string) => string;
  /** People can mark what they like here, which then comes first. */
  readonly canFavorite?: boolean;
  readonly unavailable: (resource: Resource<T>) => Unavailable | undefined;
  /** What is selected is this one. */
  readonly isCurrent?: (resource: Resource<T>) => boolean;
  readonly Icon: ComponentType<ResourceIconProps<T>>;
  /**
   * A click or Enter: `anchor` is where the resource is on the page, for a menu. A double click is
   * one click, and a click with Ctrl or ⌘ only chooses, as the arrow keys do.
   */
  readonly onActivate: (resource: Resource<T>, anchor: DOMRect) => void;
  /** The resource chosen, by its id, where the tab keeps that itself, as the explorer does. */
  readonly selected?: string | undefined;
  readonly onSelect?: (resource: Resource<T>) => void;
  /** Goes up when the chosen resource was shown from elsewhere: the list goes to it. */
  readonly revealed?: number;
  /** A resource something else points at now, such as a block of the chat: it lights up. */
  readonly pointed?: string | undefined;
  /** What the menu of a resource has. Without it, the way to it in the explorer. */
  readonly menu?: (resource: Resource<T>) => readonly (readonly MenuItem[])[];
  /**
   * What shows on its picture while the pointer is on the resource or it has the keyboard, such
   * as handles to drag a part of it from. Nothing there takes the keyboard: its menu has the same.
   */
  readonly onPicture?: (resource: Resource<T>) => ReactNode;
  /** What it says when there is nothing at all. */
  readonly empty?: string;
  /** What can be dragged, of what can be used here. Nothing can without `onDragStart`. */
  readonly canDrag?: (resource: Resource<T>) => boolean;
  readonly onDragStart?: (resource: Resource<T>, event: DragEvent<HTMLElement>) => void;
  /** Whether it was dropped somewhere that took it. */
  readonly onDragEnd?: (resource: Resource<T>, dropped: boolean) => void;
  /**
   * What a click just did, or why it did nothing, for a while: on the resource it is about, and in
   * the line under the list, where screen readers hear it. `at` tells two of the same apart.
   */
  readonly notice?: Notice | undefined;
}

/** Something that a tab says about a resource for a moment, see `ResourceBrowserProps.notice`. */
export interface Notice {
  readonly resource: string;
  readonly text: string;
  /** Short, on the resource itself, such as how many clips it went on. Without it, only below. */
  readonly badge?: string;
  /** It says why a click did nothing: the resource shakes a little. */
  readonly failed?: boolean;
  readonly at: number;
}

interface Entry<T> {
  /** Unique in the list: a resource can be in more than one group. */
  readonly key: string;
  readonly resource: Resource<T>;
}

/** The option nearest across in the row above or below, by where they are on the page. */
function verticalNeighbor(options: readonly HTMLElement[], from: number, down: boolean): number {
  const origin = options[from]?.getBoundingClientRect();
  if (!origin) return from;
  const middle = origin.left + origin.width / 2;
  let best = from;
  let bestRow = Infinity;
  let bestAcross = Infinity;
  options.forEach((option, index) => {
    const box = option.getBoundingClientRect();
    const rowDistance = down ? box.top - origin.top : origin.top - box.top;
    if (rowDistance < origin.height / 2) return;
    const across = Math.abs(box.left + box.width / 2 - middle);
    if (
      rowDistance < bestRow - 1 ||
      (Math.abs(rowDistance - bestRow) <= 1 && across < bestAcross)
    ) {
      best = index;
      bestRow = rowDistance;
      bestAcross = across;
    }
  });
  return best;
}

const SHAKE: Keyframe[] = [
  { transform: "translateX(0)" },
  { transform: "translateX(-4px)" },
  { transform: "translateX(4px)" },
  { transform: "translateX(-3px)" },
  { transform: "translateX(2px)" },
  { transform: "translateX(0)" },
];

const reducedMotion = () =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** What the options of a list do, always as the list is now. */
interface OptionActions<T> {
  readonly choose: (key: string, resource: Resource<T>) => void;
  readonly activate: (resource: Resource<T>, element: HTMLElement) => void;
  readonly onContextMenu: (event: MouseEvent<HTMLElement>, resource: Resource<T>) => void;
  readonly onPointer: (key: string, over: boolean) => void;
  readonly onDragStart: (resource: Resource<T>, event: DragEvent<HTMLElement>) => void;
  readonly onDragEnd: (resource: Resource<T>, dropped: boolean) => void;
  readonly setFavorite: (resource: Resource<T>, favorite: boolean) => void;
}

interface OptionProps<T> {
  /** Its place in the list, see `Entry.key`. */
  readonly id: string;
  readonly resource: Resource<T>;
  /** The keyboard is on it, or would go to it. */
  readonly active: boolean;
  readonly playing: boolean;
  /** Why it cannot be used here, if it cannot. */
  readonly reason: string | undefined;
  readonly reasonId: string;
  readonly current: boolean;
  readonly pointed: boolean;
  readonly shaking: boolean;
  readonly badge: string | undefined;
  readonly badgeAt: number | undefined;
  readonly draggable: boolean;
  /** Undefined where people cannot mark what they like. */
  readonly favorite: boolean | undefined;
  readonly Icon: ComponentType<ResourceIconProps<T>>;
  readonly over: ReactNode;
  readonly does: OptionActions<T>;
}

/**
 * One resource of a list. There are dozens, and the list changes with each click and each selection
 * on the timeline, so only those that change themselves render again.
 */
function ResourceOption<T>(props: OptionProps<T>) {
  const { id, resource, active, playing, reason, reasonId, favorite, badge, does, Icon } = props;
  const { t } = useTranslation();
  const mark = t(favorite ? "resources.unfavorite" : "resources.favorite");
  return (
    <div
      role="option"
      tabIndex={active ? 0 : -1}
      aria-label={resource.name}
      aria-selected={active}
      aria-disabled={reason !== undefined || undefined}
      aria-current={props.current || undefined}
      aria-describedby={reason === undefined ? undefined : reasonId}
      className={styles.item}
      data-shake={props.shaking ? "" : undefined}
      data-resource={resource.id}
      data-pointed={props.pointed ? "" : undefined}
      title={reason === undefined ? resource.name : `${resource.name}：${reason}`}
      draggable={props.draggable}
      onFocus={() => does.choose(id, resource)}
      onPointerEnter={() => does.onPointer(id, true)}
      onPointerLeave={() => does.onPointer(id, false)}
      onClick={(event) => {
        does.choose(id, resource);
        // The second click of a double click, or one that only chooses.
        if (event.detail > 1 || event.ctrlKey || event.metaKey) return;
        does.activate(resource, event.currentTarget);
      }}
      // A right click focuses the option after the menu opened, which would close it again: the
      // menu focuses the option itself first.
      onMouseDown={(event) => {
        if (event.button === 2) event.preventDefault();
      }}
      onContextMenu={(event) => {
        does.choose(id, resource);
        does.onContextMenu(event, resource);
      }}
      onDragStart={(event) => does.onDragStart(resource, event)}
      onDragEnd={(event) => does.onDragEnd(resource, event.dataTransfer.dropEffect !== "none")}
    >
      <div className={styles.picture}>
        <Icon resource={resource} playing={playing} />
        {favorite !== undefined && (
          // Its menu has the same for the keyboard.
          <button
            type="button"
            tabIndex={-1}
            className={styles.star}
            aria-pressed={favorite}
            aria-label={mark}
            title={mark}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              does.setFavorite(resource, !favorite);
            }}
          >
            <Star size={13} aria-hidden />
          </button>
        )}
        {props.over && <div className={styles.over}>{props.over}</div>}
      </div>
      <span className={styles.name}>{resource.name}</span>
      {badge !== undefined && (
        <span key={props.badgeAt} className={styles.badge} aria-hidden>
          {badge}
        </span>
      )}
      {reason !== undefined && (
        <span id={reasonId} className={styles.hidden}>
          {reason}
        </span>
      )}
    </div>
  );
}
const Option = memo(ResourceOption) as typeof ResourceOption;

/**
 * A list of resources to find and use, the same in every tab that has them: a search, a choice of
 * grouping, groups that close, what was used recently first, moving previews, and what cannot be
 * used here greyed out with the reason. What a click and a drag do is up to the tab.
 */
export function ResourceBrowser<T>(props: ResourceBrowserProps<T>) {
  const { tab, label, resources, types, firstType, defaultGrouping, typeName } = props;
  const { unavailable, isCurrent, Icon, onActivate, canDrag, onDragStart, onDragEnd } = props;
  const { selected, onSelect, revealed, empty, sectionName, canFavorite = false } = props;
  // A click on what cannot be used here says why, as the tab says what its clicks did.
  const [refusal, refuse] = useNotice();
  const notice =
    props.notice && (!refusal || props.notice.at > refusal.at) ? props.notice : refusal;
  const { t } = useTranslation();
  const workbench = useWorkbench();
  const { resourceHabits: habits } = workbench;
  const saved = useSyncExternalStore(habits.subscribe, habits.getSnapshot);
  const grouping = saved.grouping[tab] ?? defaultGrouping;
  const closedIds = saved.collapsed[tab];
  const collapsed = useMemo(() => new Set(closedIds), [closedIds]);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState<string>();
  const [pointed, setPointed] = useState<string>();
  const [menu, setMenu] = useState<{ x: number; y: number; resource: Resource<T> }>();
  const list = useRef<HTMLElement>(null);
  const id = useId();

  // What was used goes first when the tab is opened again; until then a click on what shows as used
  // recently leaves it where it is, and only what was not there comes in at the front.
  const shownTimes = usePanelShown();
  const [steady, setSteady] = useState({
    times: shownTimes,
    saved: saved.recent,
    order: saved.recent,
  });
  let recent = steady.order;
  if (steady.times !== shownTimes) {
    recent = saved.recent;
    setSteady({ times: shownTimes, saved: saved.recent, order: recent });
  } else if (steady.saved !== saved.recent) {
    const showing = new Set(recentShown(resources, { query, recent: steady.order }));
    recent = steadyRecent(steady.order, steady.saved, saved.recent, showing);
    setSteady({ times: shownTimes, saved: saved.recent, order: recent });
  }

  const favorites = canFavorite ? saved.favorites : undefined;
  const groups = useMemo(
    () =>
      browse(resources, {
        query,
        grouping,
        recent,
        types,
        firstType,
        ...(favorites && { favorites }),
      }),
    [resources, query, grouping, recent, types, firstType, favorites],
  );
  // What is in a closed group is not on the page, so the keys do not go there either.
  const entries: readonly Entry<T>[] = useMemo(
    () =>
      groups.flatMap((group) =>
        collapsed.has(group.id)
          ? []
          : group.items.map((resource) => ({ key: `${group.id}/${resource.id}`, resource })),
      ),
    [groups, collapsed],
  );
  // What the tab chose comes first, unless the keyboard is on another place of the same resource.
  const chosenKey =
    selected === undefined
      ? undefined
      : (entries.find(({ key, resource }) => resource.id === selected && key === active)?.key ??
        entries.find(({ resource }) => resource.id === selected)?.key);
  const activeKey =
    chosenKey ?? (entries.some(({ key }) => key === active) ? active : entries[0]?.key);
  const shown = entries.find(({ key }) => key === (pointed ?? activeKey));
  const why = shown && unavailable(shown.resource);

  const groupName = (key: GroupKey): string => {
    switch (key.kind) {
      case "favorites":
        return t("resources.favorites");
      case "recent":
        return t("resources.recent");
      case "source":
        return t(`resources.sources.${key.source.kind}`);
      case "tag":
        return key.tag ?? t("resources.untagged");
      case "type":
        return typeName(key.type);
    }
  };

  // A menu with nothing to do in it takes no keyboard, so it closes from here too.
  useEffect(() => {
    if (!menu) return;
    const close = (event: Event) => {
      if (event.type === "keydown" && (event as globalThis.KeyboardEvent).key !== "Escape") return;
      if (event.target instanceof Element && event.target.closest('[role="menu"]')) return;
      setMenu(undefined);
    };
    document.addEventListener("pointerdown", close, true);
    document.addEventListener("keydown", close, true);
    return () => {
      document.removeEventListener("pointerdown", close, true);
      document.removeEventListener("keydown", close, true);
    };
  }, [menu]);

  // A resource shown from elsewhere comes into view, out of a search that does not find it and out
  // of a closed group if it has to.
  const revealing = useRef(false);
  useEffect(() => {
    if (!revealed || selected === undefined) return;
    revealing.current = true;
    const holds = (group: (typeof groups)[number]) =>
      group.items.some((resource) => resource.id === selected);
    let all = groups;
    if (query !== "" && !groups.some(holds)) {
      all = browse(resources, { query: "", grouping, recent, types, firstType });
      if (all.some(holds)) setQuery("");
    }
    const closed = all.filter((group) => holds(group) && collapsed.has(group.id));
    if (closed.length > 0 && !all.some((group) => holds(group) && !collapsed.has(group.id))) {
      habits.setCollapsed(tab, (closed[0] as (typeof groups)[number]).id, false);
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- only when it is shown again
  }, [revealed]);
  useEffect(() => {
    if (!revealing.current || selected === undefined) return;
    const option = list.current?.querySelector<HTMLElement>(
      `[role="option"][data-resource="${CSS.escape(selected)}"]`,
    );
    if (!option) return;
    revealing.current = false;
    option.scrollIntoView?.({ block: "nearest" });
    option.focus({ preventScroll: true });
  });

  const choose = (key: string, resource: Resource<T>) => {
    setActive(key);
    if (resource.id !== selected) onSelect?.(resource);
  };

  const optionsOnPage = () => [
    ...(list.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? []),
  ];

  const focusEntry = (index: number) => {
    const entry = entries[index];
    if (!entry) return;
    choose(entry.key, entry.resource);
    optionsOnPage()[index]?.focus();
    optionsOnPage()[index]?.scrollIntoView?.({ block: "nearest" });
  };

  // What could not be used shakes a little, each time, where it is in the list.
  useEffect(() => {
    if (!notice?.failed || reducedMotion()) return;
    const items = list.current?.querySelectorAll<HTMLElement>(
      `[data-resource="${CSS.escape(notice.resource)}"]`,
    );
    for (const item of items ?? []) {
      item.animate(SHAKE, { duration: 320, easing: "ease-out" });
    }
  }, [notice]);

  const activate = (resource: Resource<T>, element: HTMLElement) => {
    const off = unavailable(resource);
    if (off) {
      refuse(resource.id, off.reason, undefined, true);
      return;
    }
    onActivate(resource, element.getBoundingClientRect());
  };

  const onListKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const options = optionsOnPage();
    const index = options.indexOf(document.activeElement as HTMLElement);
    if (index === -1) return;
    const moves: Record<string, () => number> = {
      ArrowRight: () => Math.min(index + 1, options.length - 1),
      ArrowLeft: () => Math.max(index - 1, 0),
      ArrowDown: () => verticalNeighbor(options, index, true),
      ArrowUp: () => verticalNeighbor(options, index, false),
      Home: () => 0,
      End: () => options.length - 1,
    };
    const move = moves[event.key];
    if (move) {
      event.preventDefault();
      focusEntry(move());
      return;
    }
    const entry = entries[index];
    if ((event.key === "Enter" || event.key === " ") && entry) {
      event.preventDefault();
      activate(entry.resource, options[index] as HTMLElement);
    } else if (entry && (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10"))) {
      event.preventDefault();
      const box = (options[index] as HTMLElement).getBoundingClientRect();
      setMenu({ x: box.left, y: box.bottom, resource: entry.resource });
    }
  };

  const onContextMenu = (event: MouseEvent<HTMLElement>, resource: Resource<T>) => {
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    setMenu({ x: event.clientX, y: event.clientY, resource });
  };

  const now: OptionActions<T> = {
    choose,
    activate,
    onContextMenu,
    onPointer: (key, over) => setPointed((was) => (over ? key : was === key ? undefined : was)),
    onDragStart: (resource, event) => {
      setPointed(undefined);
      onDragStart?.(resource, event);
    },
    onDragEnd: (resource, dropped) => onDragEnd?.(resource, dropped),
    setFavorite: (resource, favorite) => habits.setFavorite(resource.id, favorite),
  };
  const latest = useRef(now);
  useLayoutEffect(() => {
    latest.current = now;
  });
  // The same for as long as the list is there, so that an option only renders when it changes.
  const [does] = useState((): OptionActions<T> => ({
    choose: (...given) => latest.current.choose(...given),
    activate: (...given) => latest.current.activate(...given),
    onContextMenu: (...given) => latest.current.onContextMenu(...given),
    onPointer: (...given) => latest.current.onPointer(...given),
    onDragStart: (...given) => latest.current.onDragStart(...given),
    onDragEnd: (...given) => latest.current.onDragEnd(...given),
    setFavorite: (...given) => latest.current.setFavorite(...given),
  }));

  const menuGroups = (resource: Resource<T>): readonly (readonly MenuItem[])[] =>
    props.menu?.(resource) ?? [
      ...(favorites
        ? [
            [
              {
                id: "favorite",
                label: t(
                  favorites.includes(resource.id) ? "resources.unfavorite" : "resources.favorite",
                ),
                run: () => habits.setFavorite(resource.id, !favorites.includes(resource.id)),
              },
            ],
          ]
        : []),
      [
        {
          id: "reveal",
          label: t("resources.reveal"),
          disabled: !workbench.canRevealResource(resource.id),
          run: () => workbench.revealResource(resource.id),
        },
      ],
    ];

  return (
    <div className={styles.browser}>
      <div className={styles.toolbar}>
        <label className={styles.search}>
          <Search size={14} aria-hidden />
          <input
            type="search"
            value={query}
            placeholder={t("resources.search")}
            aria-label={props.searchLabel}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape" && query) {
                event.preventDefault();
                setQuery("");
              } else if (event.key === "ArrowDown") {
                event.preventDefault();
                focusEntry(
                  Math.max(
                    entries.findIndex(({ key }) => key === activeKey),
                    0,
                  ),
                );
              }
            }}
          />
        </label>
        <div className={styles.groupings} role="radiogroup" aria-label={t("resources.grouping")}>
          {GROUPINGS.map((by) => (
            <button
              key={by}
              type="button"
              role="radio"
              aria-checked={grouping === by}
              className={styles.grouping}
              onClick={() => habits.setGrouping(tab, by)}
            >
              {t(`resources.groupBy.${by}`)}
            </button>
          ))}
        </div>
      </div>
      {/* Each group is a list of its own under a heading that opens and closes it. The keys go
          through all of them as through one list. */}
      <section ref={list} className={styles.list} aria-label={label} onKeyDown={onListKeyDown}>
        {groups.map((group) => {
          const closed = collapsed.has(group.id);
          const headingId = `${id}-${group.id}`;
          const Chevron = closed ? ChevronRight : ChevronDown;
          return (
            <div
              key={group.id}
              role="group"
              aria-labelledby={headingId}
              className={styles.group}
              data-group={group.id}
              data-first={
                group.key.kind === "type" && group.key.type === firstType ? "" : undefined
              }
            >
              <button
                type="button"
                className={styles.heading}
                aria-expanded={!closed}
                aria-controls={closed ? undefined : `${headingId}-items`}
                onClick={() => habits.setCollapsed(tab, group.id, !closed)}
              >
                <Chevron size={14} aria-hidden />
                <span id={headingId}>{groupName(group.key)}</span>
                <span className={styles.count} aria-hidden>
                  {group.items.length}
                </span>
              </button>
              {!closed && (
                <div
                  id={`${headingId}-items`}
                  className={styles.grid}
                  role="listbox"
                  aria-labelledby={headingId}
                >
                  {group.items.map((resource, index) => {
                    const key = `${group.id}/${resource.id}`;
                    const off = unavailable(resource);
                    const reasonId = `${id}-${key}-why`;
                    // Within a type, what is found is in the order of how well it fits.
                    const section =
                      sectionName && group.key.kind === "type" && !query.trim()
                        ? resource.section
                        : undefined;
                    const heading =
                      section !== undefined && section !== group.items[index - 1]?.section;
                    const item = (
                      <Option
                        key={key}
                        id={key}
                        resource={resource}
                        active={key === activeKey}
                        playing={key === pointed}
                        reason={off?.reason}
                        reasonId={reasonId}
                        current={isCurrent?.(resource) ?? false}
                        pointed={props.pointed === resource.id}
                        shaking={notice?.failed === true && notice.resource === resource.id}
                        badge={notice?.resource === resource.id ? notice.badge : undefined}
                        badgeAt={notice?.resource === resource.id ? notice.at : undefined}
                        draggable={
                          onDragStart !== undefined &&
                          (canDrag?.(resource) ?? true) &&
                          (!off || off.draggable)
                        }
                        favorite={favorites?.includes(resource.id)}
                        Icon={Icon}
                        over={props.onPicture?.(resource)}
                        does={does}
                      />
                    );
                    return heading ? (
                      <Fragment key={key}>
                        <span className={styles.section} role="presentation">
                          {sectionName?.(section)}
                        </span>
                        {item}
                      </Fragment>
                    ) : (
                      item
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
        {groups.length === 0 && (
          <p className={styles.empty}>
            {query.trim()
              ? t("resources.notFound", { query: query.trim() })
              : (empty ?? t("resources.none"))}
          </p>
        )}
      </section>
      <p
        className={styles.status}
        role="status"
        data-notice={notice ? "" : undefined}
        data-failed={notice?.failed ? "" : undefined}
      >
        {notice ? notice.text : why ? why.reason : ""}
      </p>
      {menu && (
        <PopupMenu
          x={menu.x}
          y={menu.y}
          label={menu.resource.name}
          groups={menuGroups(menu.resource)}
          onClose={() => setMenu(undefined)}
        />
      )}
    </div>
  );
}
