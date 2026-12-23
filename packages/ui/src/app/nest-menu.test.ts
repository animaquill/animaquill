import type { TFunction } from "i18next";
import { describe, expect, it } from "vitest";
import { ActionRegistry, type Action, type ActionMenu } from "../workbench/actions.ts";
import { nestMenu } from "./nest-menu.ts";

const t = ((key: string) => key) as unknown as TFunction;

function nested(entries: readonly (readonly [string, Partial<ActionMenu>, boolean?])[]) {
  const actions = new ActionRegistry();
  for (const [id, menu, enabled = true] of entries) {
    const action: Action = {
      id,
      title: () => id,
      run: () => {},
      enabled: () => enabled,
      menu: { name: "m", group: "one", ...menu },
    };
    actions.register(action);
  }
  return nestMenu(
    actions.menu("m"),
    ({ id, enabled }) => ({ id, label: id, run: () => {}, disabled: enabled?.() === false }),
    t,
  );
}

const inside = (id: string, part?: string): Partial<ActionMenu> => ({
  group: "more",
  submenu: { id, title: () => id, ...(part !== undefined && { part }) },
});

describe("menus inside a menu", () => {
  it("are where the first of their actions would be, with their parts apart", () => {
    const menu = nested([
      ["cut", {}],
      ["a1", inside("a", "x")],
      ["b1", inside("b")],
      ["a2", inside("a", "y")],
      ["a3", inside("a", "x")],
    ]);
    expect(menu.map((group) => group.map(({ id }) => id))).toEqual([
      ["cut"],
      ["submenu.a", "submenu.b"],
    ]);
    expect(menu[1]?.[0]?.items?.map((part) => part.map(({ id }) => id))).toEqual([
      ["a1", "a3"],
      ["a2"],
    ]);
  });

  it("open also with nothing to choose in them", () => {
    const menu = nested([
      ["a1", inside("a"), false],
      ["b1", inside("b"), false],
      ["b2", inside("b")],
    ]);
    expect(menu[0]?.map(({ disabled }) => disabled ?? false)).toEqual([false, false]);
    expect(menu[0]?.[0]?.items?.[0]?.[0]?.disabled).toBe(true);
  });
});
