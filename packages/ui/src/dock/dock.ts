import type {
  AddPanelOptions,
  DockviewApi,
  DockviewGroupPanel,
  IDockviewPanel,
  SerializedDockview,
} from "dockview-react";
import type { TFunction } from "i18next";
import type { Dock, LayoutNode, PanelNeighbours, PanelOpening } from "../workbench/layout.ts";
import {
  RETIRED_PANELS,
  sizesOf,
  type PanelArea,
  type PanelDefinition,
  type PanelRegistry,
} from "../workbench/panels.ts";
import { keyboardInUse } from "../parts/in-use.ts";
import { placePanel, type Placement, type PlacementGroup } from "./placement.ts";
import { SIDE_WIDTH, parseLooks, type TabStrips } from "./strips.ts";
import {
  PANEL_COMPONENT,
  toDockviewState,
  type DockState,
  type PanelParams,
} from "./toDockview.ts";

const BOTTOM_HEIGHT = 260;

/** A panel shared by two layouts stays as it is, so switching does not restart a preview. */
const REUSE_PANELS = { reuseExistingPanels: true };

const typeOf = (panel: IDockviewPanel): string => (panel.params as unknown as PanelParams).type;

function assertUsable(state: unknown): asserts state is DockState {
  const { dockview, strips } = (state ?? {}) as Partial<DockState>;
  if (typeof dockview !== "object" || dockview === null) throw new Error("No dock in saved layout");
  if (!parseLooks(strips)) throw new Error("No strips in saved layout");
  const { panels } = dockview as Partial<SerializedDockview>;
  if (typeof panels !== "object" || panels === null) throw new Error("No panels in saved layout");
  for (const panel of Object.values(panels)) {
    const type = (panel.params as Partial<PanelParams> | undefined)?.type;
    if (panel.contentComponent !== PANEL_COMPONENT || typeof type !== "string") {
      throw new Error(`Not one of our panels: ${panel.id}`);
    }
  }
}

/** Connects the workbench to dockview. Nothing outside this folder uses dockview's model. */
export function createDock(
  api: DockviewApi,
  panels: PanelRegistry,
  strips: TabStrips,
  t: TFunction,
): Dock {
  // Only tabs can be dragged. Dockview would also move a whole group by the rest of its tab strip.
  api.onWillDragGroup((event) => event.nativeEvent.preventDefault());
  // A group that comes later may get the id of one that went.
  api.onDidRemoveGroup((group) => strips.forget(group.id));
  /** The panel that has a group to itself, where it is one that wants that. */
  const aloneIn = (group: DockviewGroupPanel) =>
    group.panels.length === 1 ? panels.get(typeOf(group.panels[0]!))?.alone : undefined;
  strips.attach(api, (group, narrow) => {
    const alone = aloneIn(group);
    return (narrow ? alone?.narrowMinWidth : alone?.minWidth) ?? 0;
  });
  /** While a whole layout comes in: what it says about folded groups comes after it. */
  let arranging = false;
  // Whatever shows another panel of a group that is folded up opens it: a click on another of its
  // icons, the keys, a command, AI. A click on the icon that shows already does not change it.
  const followGroup = (group: DockviewGroupPanel) =>
    group.api.onDidActivePanelChange(() => {
      if (!arranging && strips.isCollapsed(group)) strips.expand(group);
    });
  for (const group of api.groups) followGroup(group);
  api.onDidAddGroup(followGroup);
  /** Puts a whole layout in place, and then the folded groups as narrow as their strips. */
  const arrange = (work: () => void) => {
    arranging = true;
    try {
      work();
    } finally {
      arranging = false;
    }
    strips.fitCollapsed();
    strips.fitWindow(window.innerWidth);
  };
  // Tabs come, go and move: a group that has one to itself now, or not any more.
  const refit = () => {
    if (!arranging) strips.refit();
  };
  api.onDidAddPanel(refit);
  api.onDidRemovePanel(refit);
  api.onDidMovePanel(refit);

  const facts = {
    title: (type: string) => panels.get(type)?.title(t) ?? t("panel.unknown.title"),
    keepAlive: (type: string) => panels.get(type)?.keepAlive === true,
  };

  const groupOf = (area: PanelArea): DockviewGroupPanel | undefined =>
    api.panels.find((panel) => panels.get(typeOf(panel))?.area === area)?.group;

  /** Where an area is in a new layout, in a group of its own. */
  const areaPlace = (area: PanelArea): Partial<AddPanelOptions> => {
    switch (area) {
      case "left":
        return { position: { direction: "left" }, initialWidth: SIDE_WIDTH };
      case "right":
        return { position: { direction: "right" }, initialWidth: SIDE_WIDTH };
      case "bottom":
        return { position: { direction: "below" }, initialHeight: BOTTOM_HEIGHT };
      case "center": {
        // The right column first: a left one may have taken panels of the right by now, as tall
        // panels go to any tall group.
        const right = groupOf("right");
        if (right) return { position: { referenceGroup: right, direction: "left" } };
        const left = groupOf("left");
        if (left) return { position: { referenceGroup: left, direction: "right" } };
        const bottom = groupOf("bottom");
        if (bottom) return { position: { referenceGroup: bottom, direction: "above" } };
        return {};
      }
    }
  };

  /** The groups as `placePanel` sees them, in the order of the layout: by rows, then columns. */
  const groupsFor = (used: (type: string) => number | undefined): PlacementGroup[] => {
    const boxes = api.groups
      .filter((group) => !aloneIn(group))
      .map((group) => ({ group, box: group.element.getBoundingClientRect() }));
    boxes.sort((a, b) => a.box.top - b.box.top || a.box.left - b.box.left);
    return boxes.map(({ group }, order) => {
      const types = group.panels.map(typeOf);
      const times = types.flatMap((type) => used(type) ?? []);
      return {
        id: group.id,
        panels: types,
        used: times.length > 0 ? Math.max(...times) : undefined,
        width: group.width,
        height: group.height,
        order,
      };
    });
  };

  /** At the end of the tabs of a group, in a column of its own next to it, or in its area. */
  const optionsFor = (where: Placement, area: PanelArea): Partial<AddPanelOptions> => {
    const group =
      where.kind === "new" ? undefined : api.groups.find(({ id }) => id === where.group);
    if (!group) return areaPlace(area);
    return where.kind === "beside"
      ? { position: { referenceGroup: group, direction: "right" } }
      : { position: { referenceGroup: group } };
  };

  /**
   * Puts the keyboard in a panel: in what it marks with `data-panel-focus`, such as the box of the
   * chat, or else in the panel itself. A new panel is on the page a frame or two later, and on a busy
   * page those take long enough to open a menu: with `yielding`, for what nobody asked for just now,
   * the keyboard stays where people are using it by then.
   */
  const focus = (type: string, yielding: boolean, tries = 10) => {
    requestAnimationFrame(() => {
      const content = document.querySelector<HTMLElement>(`[data-panel="${type}"]`);
      if (!content) {
        if (tries > 0) focus(type, yielding, tries - 1);
        return;
      }
      if (yielding && keyboardInUse()) return;
      const target = content.querySelector<HTMLElement>("[data-panel-focus]") ?? content;
      target.focus({ preventScroll: true });
    });
  };

  /** Between the nearest neighbour that is there, in its group. */
  const between = ({ before, after }: PanelNeighbours): Partial<AddPanelOptions> | undefined => {
    for (const [types, offset] of [
      [before, 1],
      [after, 0],
    ] as const) {
      for (const type of types) {
        const panel = api.getPanel(type);
        if (!panel) continue;
        const index = panel.group.panels.indexOf(panel) + offset;
        return { position: { referenceGroup: panel.group, index } };
      }
    }
    return undefined;
  };

  const addPanel = (
    definition: PanelDefinition,
    where: Partial<AddPanelOptions>,
    quiet = false,
  ) => {
    api.addPanel({
      id: definition.type,
      title: facts.title(definition.type),
      component: PANEL_COMPONENT,
      params: { type: definition.type } satisfies PanelParams,
      ...(definition.keepAlive ? { renderer: "always" as const } : {}),
      ...(quiet && { inactive: true }),
      ...where,
    });
  };

  return {
    arrange(layout: LayoutNode | undefined) {
      if (!layout) {
        api.clear();
        strips.reset({});
        return;
      }
      const state = toDockviewState(layout, api.width, api.height, facts);
      arrange(() => {
        api.fromJSON(state.dockview, REUSE_PANELS);
        strips.reset(state.strips);
      });
    },
    restore(state) {
      assertUsable(state);
      arrange(() => {
        api.fromJSON(state.dockview, REUSE_PANELS);
        // Panels that went: out of the layout, and their group with them where it is left empty.
        for (const type of RETIRED_PANELS) {
          const retired = api.getPanel(type);
          if (retired) api.removePanel(retired);
        }
        strips.reset(parseLooks(state.strips) ?? {});
      });
      // The saved titles may come from another language.
      for (const panel of api.panels) panel.api.setTitle(facts.title(typeOf(panel)));
    },
    serialize: (): DockState => ({
      dockview: api.toJSON(),
      strips: strips.looksOf(api.groups),
    }),
    open(type, { used, focus: focusing }: PanelOpening) {
      const existing = api.getPanel(type);
      const definition = panels.get(type);
      // In front of that one it would hide what the two are for: it gets a column beside it.
      const shown = definition?.uncovers ? api.getPanel(definition.uncovers) : undefined;
      const uncover = (panel: IDockviewPanel | undefined) => {
        if (shown && panel?.group === shown.group)
          panel.api.moveTo({ group: shown.group, position: "right" });
      };
      const isShown = shown !== undefined && shown.group.activePanel === shown;
      if (existing) {
        if (isShown) uncover(existing);
        existing.api.setActive();
        // Asked for, it shows, also where it was the one of its folded group already.
        strips.expand(existing.group);
      } else if (definition) {
        const { area, beside, among } = definition;
        const where = placePanel(
          { type, sizes: sizesOf(definition), area, beside, among },
          groupsFor(used),
          (other) => {
            const known = panels.get(other);
            return known ? sizesOf(known) : [];
          },
        );
        addPanel(definition, optionsFor(where, area));
        if (isShown) uncover(api.getPanel(type));
        // Asked for, it shows, also where the group it goes into was folded up.
        const group = api.getPanel(type)?.group;
        if (group) strips.expand(group);
      } else return;
      if (focusing) focus(type, focusing === "unlessInUse");
    },
    swap(type, beside) {
      const panel = api.getPanel(type);
      const group = panel?.group;
      const shown = group?.activePanel;
      if (!panel || !group || !shown || shown === panel) return undefined;
      if (api.getPanel(beside)?.group !== group || strips.isCollapsed(group)) return undefined;
      // The group shows it, and people go on working where they are.
      group.model.openPanel(panel, { skipSetGroupActive: true });
      return typeOf(shown);
    },
    focus(type) {
      const panel = api.getPanel(type);
      if (!panel?.api.isVisible) return;
      // Now, not once the keyboard is there: see `LayoutController.focusPanel`.
      panel.api.setActive();
      focus(type, true);
    },
    add(type, neighbours) {
      const definition = panels.get(type);
      if (!definition || api.getPanel(type)) return;
      addPanel(definition, between(neighbours) ?? areaPlace(definition.area), true);
    },
    items: () => api.panels.map((panel) => ({ type: typeOf(panel), visible: panel.api.isVisible })),
    active: () => (api.activePanel ? typeOf(api.activePanel) : undefined),
    onChange(listener) {
      const subscriptions = [api.onDidLayoutChange(listener), api.onDidActivePanelChange(listener)];
      // Dockview does not count the side of the tabs as a change of the layout.
      const stopStrips = strips.subscribe(listener);
      return () => {
        subscriptions.forEach((subscription) => subscription.dispose());
        stopStrips();
      };
    },
  };
}
