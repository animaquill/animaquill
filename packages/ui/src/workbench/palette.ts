import type { SettingsStore } from "@animaquill/host";
import type { TFunction } from "i18next";
import type { Action, ActionRegistry } from "./actions.ts";
import { Emitter } from "./emitter.ts";
import { fuzzyMatch } from "./fuzzy.ts";
import { readSetting } from "./settings.ts";

export interface PaletteEntry {
  readonly action: Action;
  readonly title: string;
  readonly positions: readonly number[];
  /** What it is under while nothing is typed. */
  readonly group: PaletteGroup | undefined;
}

export type PaletteGroup = "recent" | "common" | "others";

/** What people open the palette for most, in the order it shows them, until they have their own. */
export const COMMON_COMMANDS: readonly string[] = [
  "project.importMedia",
  "chat.askHere",
  "timeline.split",
  "timeline.addMarker",
  "project.exportVideo",
  "project.exportFrame",
  "project.new",
  "project.openFolder",
  "project.properties",
  "settings.open",
  "help.guide",
];

interface SavedPalette {
  readonly version: typeof FORMAT_VERSION;
  readonly recent: readonly string[];
}

const SETTINGS_KEY = "palette";
const FORMAT_VERSION = 1;
const RECENT_LIMIT = 6;
/** The internal name helps people who type English, but a match in the title counts more. */
const ID_MATCH_WEIGHT = 0.5;

function parseSaved(value: unknown): SavedPalette | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { version, recent } = value as Partial<SavedPalette>;
  if (version !== FORMAT_VERSION || !Array.isArray(recent)) return undefined;
  return { version, recent: recent.filter((id) => typeof id === "string") };
}

/** Finds and runs actions by name. */
export class CommandPalette {
  readonly #settings: SettingsStore;
  readonly #actions: ActionRegistry;
  readonly #emitter = new Emitter();
  #open = false;
  #recent: readonly string[] = [];

  constructor(settings: SettingsStore, actions: ActionRegistry) {
    this.#settings = settings;
    this.#actions = actions;
  }

  subscribe = this.#emitter.subscribe;
  isOpen = (): boolean => this.#open;

  /** Forgetting what was used recently costs little, so nobody is told about a failure here. */
  async load(): Promise<void> {
    const reading = await readSetting(this.#settings, SETTINGS_KEY, parseSaved);
    if (reading.kind === "ok") this.#recent = reading.value.recent;
    // What another window used, or cleared, so that saving here does not bring the old list back.
    this.#settings.listen(SETTINGS_KEY, (value) => {
      const saved = parseSaved(value);
      if (saved) this.#recent = saved.recent;
    });
  }

  /** Forgets which commands were used lately, in every window. */
  clearRecent(): void {
    this.#recent = [];
    this.#save();
  }

  toggle(): void {
    this.#setOpen(!this.#open);
  }

  close(): void {
    this.#setOpen(false);
  }

  run(action: Action): void {
    this.#setOpen(false);
    this.#recent = [action.id, ...this.#recent.filter((id) => id !== action.id)].slice(
      0,
      RECENT_LIMIT,
    );
    this.#save();
    this.#actions.perform(action, "palette");
  }

  #save(): void {
    this.#settings
      .save(SETTINGS_KEY, { version: FORMAT_VERSION, recent: this.#recent })
      .catch((error: unknown) => console.warn("Recent commands could not be saved", error));
  }

  #setOpen(open: boolean): void {
    if (open === this.#open) return;
    this.#open = open;
    this.#emitter.emit();
  }

  /**
   * Without a query: what was used recently, what is used most, then the rest. With one: the best
   * matches, also of what only shows up for one.
   */
  search(query: string, t: TFunction): readonly PaletteEntry[] {
    const rank = (action: Action) => {
      const index = this.#recent.indexOf(action.id);
      return index === -1 ? this.#recent.length : index;
    };
    const candidates = this.#actions
      .list()
      .filter(
        (action) =>
          action.palette !== false && action.enabled?.() !== false && action.visible?.() !== false,
      );

    if (!query.trim()) {
      const groupOf = ({ id }: Action): PaletteGroup =>
        this.#recent.includes(id) ? "recent" : COMMON_COMMANDS.includes(id) ? "common" : "others";
      const entries = candidates
        .filter((action) => action.palette !== "search" || groupOf(action) === "recent")
        .map((action) => ({
          action,
          title: action.title(t),
          positions: [],
          group: groupOf(action),
        }));
      const inOrder = (group: PaletteGroup, order: readonly string[]) =>
        entries
          .filter((entry) => entry.group === group)
          .toSorted((a, b) => order.indexOf(a.action.id) - order.indexOf(b.action.id));
      return [
        ...inOrder("recent", this.#recent),
        ...inOrder("common", COMMON_COMMANDS),
        ...entries.filter(({ group }) => group === "others"),
      ];
    }

    const found: (PaletteEntry & { readonly score: number })[] = [];
    for (const action of candidates) {
      const title = action.title(t);
      const byTitle = fuzzyMatch(query, title);
      const byId = fuzzyMatch(query, action.id);
      const idScore = byId ? byId.score * ID_MATCH_WEIGHT : undefined;
      if (byTitle === undefined && idScore === undefined) continue;
      const useTitle = byTitle !== undefined && (idScore === undefined || byTitle.score >= idScore);
      found.push({
        action,
        title,
        positions: useTitle ? byTitle.positions : [],
        group: undefined,
        score: useTitle ? byTitle.score : (idScore as number),
      });
    }
    return found.toSorted((a, b) => b.score - a.score || rank(a.action) - rank(b.action));
  }
}
