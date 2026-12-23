import type { TFunction } from "i18next";
import type { MenuAction } from "../workbench/actions.ts";
import type { MenuItem } from "../parts/Menu.tsx";

interface Nested {
  readonly item: MenuItem;
  /** What is in it, by the part it belongs to there, in the order they came. */
  readonly parts: Map<string, MenuItem[]>;
}

/**
 * A menu whose actions can be in menus of their own inside it, see `ActionMenu.submenu`: each of
 * those is where the first of its actions would be. It opens also with nothing to choose now, which
 * is how people find out what there is.
 */
export function nestMenu(
  actions: readonly (readonly MenuAction[])[],
  itemOf: (action: MenuAction) => MenuItem,
  t: TFunction,
): readonly (readonly MenuItem[])[] {
  const nested = new Map<string, Nested>();
  const groups = actions.map((group) =>
    group.flatMap((action): MenuItem[] => {
      const { submenu } = action.menu;
      const item = itemOf(action);
      if (!submenu) return [item];
      const known = nested.get(submenu.id);
      const inside: Nested = known ?? {
        item: { id: `submenu.${submenu.id}`, label: submenu.title(t), run: () => {} },
        parts: new Map(),
      };
      nested.set(submenu.id, inside);
      const part = submenu.part ?? "";
      const there = inside.parts.get(part);
      if (there) there.push(item);
      else inside.parts.set(part, [item]);
      return known ? [] : [inside.item];
    }),
  );
  const filled = new Map(
    [...nested.values()].map(({ item, parts }) => {
      return [item, { ...item, items: [...parts.values()] }];
    }),
  );
  return groups
    .map((group) => group.map((item) => filled.get(item) ?? item))
    .filter((group) => group.length > 0);
}
