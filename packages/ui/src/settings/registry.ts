import type { TFunction } from "i18next";
import type zhCN from "../i18n/zh-CN.json";
import type { SettingsGroup } from "../workbench/settings-nav.ts";

type Items = (typeof zhCN)["settings"]["items"];

/** What a setting is known by: its group in the texts, and its own name there. */
export type SettingId = {
  [G in keyof Items]: `${G & string}.${keyof Items[G] & string}`;
}[keyof Items];

/**
 * One setting, as searching finds it and as the settings go to it. What it is called and other
 * words people may look for it by are in the texts, under `settings.items.<id>`: `name` and
 * `keywords`, and `help` where what it does needs saying under its name (most do not: a setting
 * should be clear without it).
 */
export interface SettingItem {
  readonly id: SettingId;
  readonly group: SettingsGroup;
}

/**
 * Every setting there is, in the order of the groups and of each group. The groups that show a page
 * of their own (AI models, model packs) have theirs here too, so that searching finds them.
 */
export const SETTING_ITEMS: readonly SettingItem[] = [
  { id: "general.language", group: "general" },
  { id: "general.theme", group: "general" },
  { id: "general.fontSize", group: "general" },
  { id: "editing.trial", group: "editing" },
  { id: "editing.removeEmptyTracks", group: "editing" },
  { id: "playback.proxyOffer", group: "playback" },
  { id: "export.hardware", group: "export" },
  { id: "keys.bindings", group: "keys" },
  { id: "models.services", group: "models" },
  { id: "models.default", group: "models" },
  { id: "models.reasoning", group: "models" },
  { id: "models.headers", group: "models" },
  { id: "models.list", group: "models" },
  { id: "models.details", group: "models" },
  { id: "packs.installed", group: "packs" },
  { id: "packs.hidden", group: "packs" },
  { id: "chat.maxToolCalls", group: "chat" },
  { id: "chat.askBeforeEdit", group: "chat" },
  { id: "chat.fromAgents", group: "chat" },
  { id: "chat.autoTitle", group: "chat" },
  { id: "chat.expandThinking", group: "chat" },
  { id: "chat.sendWith", group: "chat" },
  { id: "chat.shotSize", group: "chat" },
  { id: "chat.lookSize", group: "chat" },
  { id: "chat.lookWaits", group: "chat" },
  { id: "chat.autoCompact", group: "chat" },
  { id: "localAi.connect", group: "localAi" },
  { id: "localAi.recent", group: "localAi" },
  { id: "localAi.autoConnect", group: "localAi" },
  { id: "localAi.agentsFile", group: "localAi" },
  { id: "storage.persist", group: "storage" },
  { id: "storage.keys", group: "storage" },
  { id: "storage.chats", group: "storage" },
  { id: "storage.undo", group: "storage" },
  { id: "storage.usage", group: "storage" },
  { id: "about.version", group: "about" },
  { id: "about.license", group: "about" },
  { id: "about.feedback", group: "about" },
  { id: "about.performance", group: "about" },
];

/** What searching found: a setting, and how well, the best first. */
export interface SettingMatch {
  readonly item: SettingItem;
  readonly name: string;
  readonly group: string;
}

const fold = (text: string) => text.toLowerCase().normalize("NFKC");

/**
 * The settings that every word of `query` is found in: in its name, what it does, the words it is
 * also known by, or the name of its group. Those whose name has it come first.
 */
export function searchSettings(t: TFunction, query: string): readonly SettingMatch[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const found: (SettingMatch & { readonly rank: number })[] = [];
  for (const item of SETTING_ITEMS) {
    const name = t(`settings.items.${item.id}.name`);
    const group = t(`settings.groups.${item.group}`);
    const named = fold(`${name} ${group}`);
    const all = fold(
      `${named} ${t(`settings.items.${item.id}.help`, { defaultValue: "" })} ${t(`settings.items.${item.id}.keywords`)}`,
    );
    if (!words.every((word) => all.includes(word))) continue;
    const rank = words.every((word) => fold(name).includes(word))
      ? 0
      : words.every((word) => named.includes(word))
        ? 1
        : 2;
    found.push({ item, name, group, rank });
  }
  return found
    .toSorted((a, b) => a.rank - b.rank)
    .map(({ item, name, group }) => ({ item, name, group }));
}
