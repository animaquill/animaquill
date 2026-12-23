import { ChevronDown, ChevronRight, Search, Layers } from "lucide-react";
import {
  Fragment,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentType,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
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
  type Sorting,
} from "./resources.ts";
import styles from "./ResourceBrowser.module.css";
import { IconButton } from "../parts/Button.tsx";
import type { ClipKind } from "../parts/Chip.tsx";
import { TextField } from "../parts/TextField.tsx";
import { ResourceCard, type CardHandlers } from "./ResourceCard.tsx";
import { useStable } from "./stable.ts";
import type { ObjectRef } from "@animaquill/core";

/** Why a resource cannot be used where people are now. */
export interface Unavailable {
  /** In a sentence, for people. */
  readonly reason: string;
  /** It can still be dragged somewhere: where it goes says itself whether it can go there. */
  readonly draggable: boolean;
}

/** How people chose something: with the mouse on their way to doing more, or to look at it. */
export type ChosenBy = "pointer" | "keys" | "click";

export interface ResourceIconProps<T> {
  readonly resource: Resource<T>;
  /** Under the pointer or the keyboard: a moving preview plays. */
  readonly playing: boolean;
  /** It is the one the keyboard is at. */
  readonly focused?: boolean;
}

/** What is chosen in a list, where whoever shows the list keeps that itself. */
export interface ChosenProps {
  readonly selected?: string | undefined;
  readonly revealed?: number;
  readonly onPick?: (
    ids: ReadonlySet<string>,
    last: Pick<Resource<unknown>, "id">,
    by: ChosenBy,
  ) => void;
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
  /** The orders people can choose, the first one at first. Without it, as they are given. */
  readonly sortings?: readonly Sorting[];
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
  /** The resource chosen last, by its id, where the tab keeps that itself. */
  readonly selected?: string | undefined;
  /** All that are chosen, `selected` among them: with it, several can be. */
  readonly picked?: ReadonlySet<string>;
  readonly onPick?: (ids: ReadonlySet<string>, last: Resource<T>, by: ChosenBy) => void;
  /** Goes up when the chosen resource was shown from elsewhere: the list goes to it. */
  readonly revealed?: number;
  /** A resource something else points at now, such as a block of the chat: it lights up. */
  readonly pointed?: string | undefined;
  /** The resource whose details show elsewhere, by its id. */
  readonly inspected?: string | undefined;
  /** What the menu of what is chosen has. Without it, the way to its details. */
  readonly menu?: (resources: readonly Resource<T>[]) => readonly (readonly MenuItem[])[];
  /** The space bar plays it, where a tab can do that. Without it, it does what Enter does. */
  readonly onAudition?: (resource: Resource<T>) => void;
  /** F2 on a resource, or `renaming` as its menu says, asks for its name right where it is. */
  readonly onRename?: (resource: Resource<T>, name: string) => void;
  readonly renaming?: string | undefined;
  readonly onRenaming?: (id: string | undefined) => void;
  /** Delete on what is chosen. */
  readonly onRemove?: (resources: readonly Resource<T>[]) => void;
  /** The resource under the pointer, or none any more. */
  readonly onHover?: (resource: Resource<T> | undefined) => void;
  /** Which kind of thing it is, for the bar in its colour beside the name. */
  readonly kind?: (resource: Resource<T>) => ClipKind | undefined;
  /** A few words on the right where the resources are in a list, such as how large a picture is. */
  readonly about?: (resource: Resource<T>) => string | undefined;
  /**
   * What shows on its picture while the pointer is on the resource or it has the keyboard, such
   * as handles to drag a part of it from. Nothing there takes the keyboard: its menu has the same.
   */
  readonly Tools?: ComponentType<{ readonly resource: Resource<T> }>;
  /** What of the project it is, for the dot that says AI is at it or changed it last. */
  readonly markOf?: (resource: Resource<T>) => Pick<ObjectRef, "kind" | "id"> | undefined;
  /** What it says when there is nothing at all. */
  readonly empty?: string;
  /** What can be dragged, of what can be used here. Nothing can without `onDragStart`. */
  readonly canDrag?: (resource: Resource<T>) => boolean;
  readonly onDragStart?: (
    resource: Resource<T>,
    event: DragEvent<HTMLElement>,
    /** All that go along, in the order of the list, with `resource` among them. */
    all: readonly Resource<T>[],
  ) => void;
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

const NONE: readonly string[] = [];

/** Where the keyboard stays although a resource is shown from elsewhere. */
const BUSY = '[role="menu"], [role="dialog"], input, textarea, [contenteditable="true"]';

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

/**
 * A list of resources to find and use, the same in every tab that has them: a search, a choice of
 * grouping, groups that close, what was used recently first, moving previews, and what cannot be
 * used here greyed out with the reason. What a click and a drag do is up to the tab.
 */
export function ResourceBrowser<T>(props: ResourceBrowserProps<T>) {
  const { tab, label, resources, types, firstType, defaultGrouping, typeName } = props;
  const { unavailable, isCurrent, Icon, onActivate, canDrag, onDragStart, onDragEnd } = props;
  const { selected, picked, onPick, revealed, empty, sortings, renaming } = props;
  const { sectionName, canFavorite = false } = props;
  // A click on what cannot be used here says why, as the tab says what its clicks did.
  const [refusal, refuse] = useNotice();
  const notice =
    props.notice && (!refusal || props.notice.at > refusal.at) ? props.notice : refusal;
  const { t } = useTranslation();
  const workbench = useWorkbench();
  const { resourceHabits: habits } = workbench;
  const saved = useSyncExternalStore(habits.subscribe, habits.getSnapshot);
  const grouping = saved.grouping[tab] ?? defaultGrouping;
  const sorting = sortings && (saved.sorting[tab] ?? sortings[0]);
  const view = saved.view[tab] ?? "grid";
  const closedIds = saved.collapsed[tab];
  const collapsed = useMemo(() => new Set(closedIds), [closedIds]);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState<string>();
  const [pointed, setPointed] = useState<string>();
  const [menu, setMenu] = useState<{ x: number; y: number; resource: Resource<T> }>();
  const list = useRef<HTMLElement>(null);
  const viewButton = useRef<HTMLButtonElement>(null);
  const [viewMenu, setViewMenu] = useState<{ readonly x: number; readonly y: number }>();
  /** The mouse went down on a resource, which gets the keyboard: a click is what chooses it. */
  const byPointer = useRef(false);
  const id = useId();

  // What was used goes first when the tab is opened again; until then a click on what shows as used
  // recently leaves it where it is, and only what was not there comes in at the front.
  const shownTimes = usePanelShown();
  const [steady, setSteady] = useState({
    times: shownTimes,
    saved: saved.recent,
    order: saved.recent,
    /** What was used by the time the tab opened, see `showsRecent`. */
    first: saved.recent,
  });
  let recent = steady.order;
  if (steady.times !== shownTimes) {
    recent = saved.recent;
    setSteady({ times: shownTimes, saved: saved.recent, order: recent, first: recent });
  } else if (steady.saved !== saved.recent) {
    const showing = new Set(recentShown(resources, { query, recent: steady.order }));
    recent = steadyRecent(steady.order, steady.saved, saved.recent, showing);
    setSteady({ ...steady, saved: saved.recent, order: recent });
  }
  // The row of what was used comes when the tab opens, never while people work in it: it would push
  // everything under the pointer down.
  const showsRecent = useMemo(
    () => recentShown(resources, { query: "", recent: steady.first }).length > 0,
    [resources, steady.first],
  );
  if (!showsRecent) recent = NONE;

  const favorites = canFavorite ? saved.favorites : undefined;
  const groups = useMemo(
    () =>
      browse(resources, {
        query,
        grouping,
        recent,
        types,
        firstType,
        sorting,
        added: saved.added,
        ...(favorites && { favorites }),
      }),
    [resources, query, grouping, recent, types, firstType, sorting, saved.added, favorites],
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
      case "tag":
        return key.tag ?? t("resources.untagged");
      case "type":
        return typeName(key.type);
      case "all":
        return t("resources.all");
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
      all = browse(resources, { query: "", grouping, recent, types, firstType, sorting });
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
    // Not away from a menu, a question or words on their way, which people are in meanwhile.
    if (!document.activeElement?.closest(BUSY)) option.focus({ preventScroll: true });
  });

  const isPicked = (resource: Resource<T>) => picked?.has(resource.id) === true;

  /** What people chose here by looking after it, as with Ctrl, which more of that adds to. */
  const looked = useRef<ReadonlySet<string>>(new Set());
  const pick = (ids: ReadonlySet<string>, last: Resource<T>, by: ChosenBy) => {
    looked.current = by === "pointer" ? new Set() : ids;
    onPick?.(ids, last, by);
  };

  /** Only this one. */
  const choose = (key: string, resource: Resource<T>, by: ChosenBy) => {
    setActive(key);
    pick(new Set([resource.id]), resource, by);
  };

  /**
   * This one too, or not any more where it was. What came to be chosen otherwise, as by coming in
   * or by a click that put it on the timeline, does not count: this one is the first then. The only one
   * comes on show again where something else took the place of its details.
   */
  const chooseToo = (key: string, resource: Resource<T>) => {
    setActive(key);
    const same = [...(picked ?? [])].every((each) => looked.current.has(each));
    const next = new Set(same ? picked : []);
    const again = next.size === 1 && props.inspected !== resource.id;
    if (again || !next.delete(resource.id)) next.add(resource.id);
    pick(next, resource, "click");
  };

  /** Everything from the one chosen last up to this one. */
  const from = useRef<string>(undefined);
  const chooseUpTo = (key: string, resource: Resource<T>) => {
    const keys = entries.map((entry) => entry.key);
    const start = keys.indexOf(from.current ?? activeKey ?? key);
    const end = keys.indexOf(key);
    from.current = keys[Math.max(start, 0)];
    const [low, high] = [Math.min(Math.max(start, 0), end), Math.max(start, end)];
    setActive(key);
    const between = entries.slice(low, high + 1).map((entry) => entry.resource.id);
    pick(new Set(between), resource, "click");
  };

  /** What something done with a resource is about: all that are chosen, or only that one. */
  const along = (resource: Resource<T>): readonly Resource<T>[] => {
    if (!isPicked(resource) || (picked?.size ?? 0) < 2) return [resource];
    const seen = new Set<string>();
    const listed = groups
      .flatMap(({ items }) => items)
      .filter((each) => isPicked(each) && !seen.has(each.id) && seen.add(each.id));
    return listed.length > 0 ? listed : [resource];
  };

  const optionsOnPage = () => [
    ...(list.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? []),
  ];

  const focusEntry = (index: number, extend = false) => {
    const entry = entries[index];
    if (!entry) return;
    if (extend && picked) chooseUpTo(entry.key, entry.resource);
    else {
      from.current = undefined;
      choose(entry.key, entry.resource, "keys");
    }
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
      focusEntry(move(), event.shiftKey);
      return;
    }
    const entry = entries[index];
    if (entry && event.key === " " && props.onAudition) {
      event.preventDefault();
      if (!event.repeat) props.onAudition(entry.resource);
    } else if ((event.key === "Enter" || event.key === " ") && entry) {
      event.preventDefault();
      activate(entry.resource, options[index] as HTMLElement);
    } else if (entry && event.key === "F2" && props.onRename) {
      event.preventDefault();
      props.onRenaming?.(entry.resource.id);
    } else if (entry && (event.key === "Delete" || event.key === "Backspace") && props.onRemove) {
      event.preventDefault();
      props.onRemove(along(entry.resource));
    } else if (entry && event.key === "a" && (event.ctrlKey || event.metaKey) && picked && onPick) {
      event.preventDefault();
      pick(new Set(entries.map(({ resource }) => resource.id)), entry.resource, "click");
    } else if (entry && event.key === "Escape" && (picked?.size ?? 0) > 1) {
      event.preventDefault();
      choose(entry.key, entry.resource, "keys");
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

  const on = useStable<CardHandlers<T>>({
    focus(key, resource) {
      // With the mouse, the click says what is chosen, or a drag does.
      if (byPointer.current || isPicked(resource)) setActive(key);
      else choose(key, resource, "pointer");
      byPointer.current = false;
    },
    enter(key, resource) {
      setPointed(key);
      props.onHover?.(resource);
    },
    leave(key) {
      setPointed((was) => (was === key ? undefined : was));
      props.onHover?.(undefined);
    },
    click(key, resource, event) {
      if (picked && event.shiftKey) {
        chooseUpTo(key, resource);
        return;
      }
      from.current = undefined;
      // One that only chooses.
      if (event.ctrlKey || event.metaKey) {
        if (event.detail > 1) return;
        if (picked) chooseToo(key, resource);
        else choose(key, resource, "click");
        return;
      }
      choose(key, resource, "pointer");
      // The second click of a double click.
      if (event.detail > 1) return;
      activate(resource, event.currentTarget);
    },
    // A right click focuses the option after the menu opened, which would close it again: the menu
    // focuses the option itself first.
    press(event) {
      if (event.button === 2) event.preventDefault();
      else byPointer.current = event.currentTarget !== document.activeElement;
    },
    contextMenu(key, resource, event) {
      if (isPicked(resource)) setActive(key);
      else choose(key, resource, "pointer");
      onContextMenu(event, resource);
    },
    dragStart(key, resource, event) {
      setPointed(undefined);
      props.onHover?.(undefined);
      if (!isPicked(resource)) choose(key, resource, "pointer");
      onDragStart?.(resource, event, along(resource));
    },
    dragEnd(resource, event) {
      onDragEnd?.(resource, event.dataTransfer.dropEffect !== "none");
    },
    favorite(resource, favorite) {
      habits.setFavorite(resource.id, favorite);
    },
    renamed(resource, name) {
      props.onRenaming?.(undefined);
      if (name !== undefined) props.onRename?.(resource, name);
      for (const option of optionsOnPage())
        if (option.tabIndex === 0) option.focus({ preventScroll: true });
    },
  });

  const menuGroups = (resource: Resource<T>): readonly (readonly MenuItem[])[] =>
    props.menu?.(along(resource)) ?? [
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
          id: "details",
          label: t("resources.details"),
          run: () => workbench.inspectResource(resource.id),
        },
      ],
    ];

  const viewGroups = (): readonly (readonly MenuItem[])[] => [
    GROUPINGS.map((by) => ({
      id: `group-${by}`,
      label: t(`resources.groupBy.${by}`),
      selected: grouping === by,
      run: () => habits.setGrouping(tab, by),
    })),
    ...(sortings
      ? [
          sortings.map((by) => ({
            id: `sort-${by}`,
            label: t(`resources.sortBy.${by}`),
            selected: sorting === by,
            run: () => habits.setSorting(tab, by),
          })),
        ]
      : []),
    (["grid", "list"] as const).map((each) => ({
      id: `view-${each}`,
      label: t(`resources.view.${each}`),
      selected: view === each,
      run: () => habits.setView(tab, each),
    })),
  ];

  return (
    <div className={styles.browser}>
      <div className={styles.toolbar}>
        <TextField
          type="search"
          icon={<Search size={14} aria-hidden />}
          clearable
          value={query}
          placeholder={t("resources.search")}
          label={props.searchLabel}
          onChange={setQuery}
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
        <IconButton
          ref={viewButton}
          label={t("resources.showAs")}
          aria-haspopup="menu"
          aria-expanded={viewMenu !== undefined}
          onClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            setViewMenu(viewMenu ? undefined : { x: box.left, y: box.bottom + 4 });
          }}
        >
          <Layers size={16} aria-hidden />
        </IconButton>
        {viewMenu && (
          <PopupMenu
            label={t("resources.showAs")}
            x={viewMenu.x}
            y={viewMenu.y}
            groups={viewGroups()}
            onClose={() => {
              setViewMenu(undefined);
              viewButton.current?.focus({ preventScroll: true });
            }}
          />
        )}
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
                  data-view={group.id === "recent" ? "row" : view}
                  role="listbox"
                  aria-labelledby={headingId}
                  aria-multiselectable={picked ? true : undefined}
                >
                  {group.items.map((resource, index) => {
                    const key = `${group.id}/${resource.id}`;
                    const off = unavailable(resource);
                    // Within a type, what is found is in the order of how well it fits.
                    const section =
                      sectionName && group.key.kind === "type" && !query.trim()
                        ? resource.section
                        : undefined;
                    const heading =
                      section !== undefined && section !== group.items[index - 1]?.section;
                    const item = (
                      <ResourceCard<T>
                        key={key}
                        entry={key}
                        resource={resource}
                        active={key === activeKey}
                        selected={picked ? isPicked(resource) : key === activeKey}
                        current={isCurrent?.(resource) === true}
                        under={key === pointed}
                        pointed={props.pointed === resource.id}
                        why={off?.reason}
                        whyId={`${id}-${key}-why`}
                        draggable={
                          onDragStart !== undefined &&
                          (canDrag?.(resource) ?? true) &&
                          (!off || off.draggable)
                        }
                        favorite={favorites?.includes(resource.id)}
                        renaming={renaming === resource.id && key === activeKey}
                        kind={props.kind?.(resource)}
                        about={
                          view === "list" && group.id !== "recent"
                            ? props.about?.(resource)
                            : undefined
                        }
                        notice={notice?.resource === resource.id ? notice : undefined}
                        Icon={Icon}
                        Tools={props.Tools}
                        markOf={props.markOf}
                        on={on}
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
