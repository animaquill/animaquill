import type { SettingsStore, WindowMemory } from "@animaquill/host";
import type { TFunction } from "i18next";
import { Emitter } from "./emitter.ts";
import { readSetting } from "./settings.ts";

/** A layout in terms of the editor, not of the docking library. */
export type LayoutNode = LayoutSplit | LayoutTabs;

export interface LayoutSplit {
  readonly kind: "split";
  readonly direction: "row" | "column";
  /** Each child with its share of the space. Shares are relative, so they need not add up to 100. */
  readonly children: readonly (readonly [share: number, node: LayoutNode])[];
}

/** Where the tabs of a group are: across the top, or down its left or right side. */
export type TabStrip = "top" | "left" | "right";

export interface LayoutTabs {
  readonly kind: "tabs";
  readonly panels: readonly string[];
  /** The tab that shows. The first one when left out, or when it is not there. */
  readonly active?: string;
  /** Across the top when left out. */
  readonly strip?: TabStrip;
  /** Only for tabs down a side: names next to the icons all the time. Only icons when left out. */
  readonly pinned?: boolean;
  /** Folds up to its strip where the window is narrow, and opens again where it is not. */
  readonly foldsNarrow?: boolean;
}

/** A layout that comes with the editor. */
export interface LayoutPreset {
  readonly id: string;
  readonly title: (t: TFunction) => string;
  /**
   * May name panels that do not exist yet, or are still placeholders. They are left out until they
   * are ready, and then take their place here, also in layouts that people have changed since.
   */
  readonly layout: LayoutNode;
}

/** A layout people can switch to: one of the presets, or one of their own. */
export interface LayoutChoice {
  readonly id: string;
  readonly title: (t: TFunction) => string;
  readonly custom: boolean;
}

export interface DockItem {
  readonly type: string;
  /** False when another tab of the same group covers this one. */
  readonly visible: boolean;
}

/** The tabs of a group that a panel goes between, the nearest first. */
export interface PanelNeighbours {
  readonly before: readonly string[];
  readonly after: readonly string[];
}

/**
 * Whether a panel that opens gets the keyboard: `true` when people ask for it right now, as from the
 * view menu, and `"unlessInUse"` when it comes later than what they did, as with a project that
 * opens, where they may be in a menu or typing by then.
 */
export type PanelFocus = boolean | "unlessInUse";

/** What opening a panel needs to know besides the panel. */
export interface PanelOpening {
  /** When people last switched to a panel in this window; undefined when they have not. */
  readonly used: (type: string) => number | undefined;
  readonly focus: PanelFocus;
}

/** All that the workbench asks of the docking library. */
export interface Dock {
  /** Nothing at all when there is no layout. */
  arrange(layout: LayoutNode | undefined): void;
  /** Throws when the state cannot be used. */
  restore(state: unknown): void;
  serialize(): unknown;
  /**
   * Shows a panel: switches to it where it is, or else puts it where it belongs, see
   * `dock/placement.ts`.
   */
  open(type: string, opening: PanelOpening): void;
  /**
   * Shows a panel in place of the one its group shows, without making it the one people work in:
   * only where it shares its group with `beside`, and that is not folded up. Returns the panel that
   * showed before; nothing where nothing changed.
   */
  swap(type: string, beside: string): string | undefined;
  /** Puts the keyboard in a panel that shows, unless people are using it somewhere by then. */
  focus(type: string): void;
  /** Adds a panel next to the first of its neighbours that is there, without showing it. */
  add(type: string, neighbours: PanelNeighbours): void;
  items(): readonly DockItem[];
  /** The panel people are working in. */
  active(): string | undefined;
  onChange(listener: () => void): () => void;
}

export interface LayoutSnapshot {
  /** The layout this window shows. */
  readonly layout: string;
  readonly layouts: readonly LayoutChoice[];
  readonly visible: ReadonlySet<string>;
  /** The panels in the layout, also those behind another tab. */
  readonly open: ReadonlySet<string>;
  readonly active: string | undefined;
}

export interface LayoutMessages {
  restoreFailed(): void;
  saveFailed(): void;
}

/** How a layout was arranged, and which panels there were to arrange at the time. */
interface Arrangement {
  readonly dock: unknown;
  readonly panels: readonly string[];
}

interface CustomLayout {
  readonly id: string;
  readonly name: string;
  /** The preset it came from, for the panels that come later. */
  readonly base: string;
  /** What it looked like when it was saved, for putting it back. */
  readonly design: Arrangement;
}

interface SavedLayouts {
  readonly version: typeof FORMAT_VERSION;
  /** Where a new window starts: the layout chosen last, in any window. */
  current: string;
  custom: CustomLayout[];
  /** Each layout remembers how the person arranged it. */
  states: Record<string, Arrangement>;
}

const SETTINGS_KEY = "layout";
const WINDOW_KEY = "layout";
/** When people last switched to each panel in this window, for where new panels go. */
const USED_KEY = "panels-used";
const FORMAT_VERSION = 3;
/**
 * Formats of before the launch, which are dropped without a word, and without a migration: 1 had
 * workspaces, as layouts were called before people could have their own, and 2 strips that showed
 * names unless they were told not to.
 */
const RETIRED_VERSIONS: readonly unknown[] = [1, 2];
const RETIRED = Symbol("retired");
/**
 * A layout that came with the editor once and does not any more. How people arranged it stays with
 * them, as a layout of their own.
 */
const RETIRED_PRESET = { id: "ai", name: "AI" } as const;
const SAVE_DELAY_MS = 500;
/** Long enough for any name worth giving, short enough for a menu. */
export const LAYOUT_NAME_MAX = 40;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isStrings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

function parseArrangement(value: unknown): Arrangement | undefined {
  if (!isObject(value) || !isObject(value["dock"]) || !isStrings(value["panels"])) return undefined;
  return { dock: value["dock"], panels: value["panels"] };
}

function parseCustom(value: unknown): CustomLayout | undefined {
  if (!isObject(value)) return undefined;
  const { id, name, base } = value;
  const design = parseArrangement(value["design"]);
  if (typeof id !== "string" || typeof name !== "string" || typeof base !== "string") {
    return undefined;
  }
  return design && { id, name, base, design };
}

function parseSaved(value: unknown): SavedLayouts | typeof RETIRED | undefined {
  if (!isObject(value)) return undefined;
  if (RETIRED_VERSIONS.includes(value["version"])) return RETIRED;
  const { version, current, custom, states } = value;
  if (version !== FORMAT_VERSION || typeof current !== "string") return undefined;
  if (!Array.isArray(custom) || !isObject(states)) return undefined;
  const layouts: CustomLayout[] = [];
  for (const item of custom) {
    const layout = parseCustom(item);
    if (!layout) return undefined;
    layouts.push(layout);
  }
  const arrangements: Record<string, Arrangement> = {};
  for (const [id, state] of Object.entries(states)) {
    const arrangement = parseArrangement(state);
    if (!arrangement) return undefined;
    arrangements[id] = arrangement;
  }
  return { version, current, custom: layouts, states: arrangements };
}

/** The panels of a layout, in order. */
export function panelsOf(node: LayoutNode): string[] {
  if (node.kind === "tabs") return [...node.panels];
  return node.children.flatMap(([, child]) => panelsOf(child));
}

/**
 * The layout with only the panels to keep. Groups left empty go, and so do splits with one part
 * left, so that nothing on screen is an empty box.
 */
export function pruneLayout(
  node: LayoutNode,
  keep: (type: string) => boolean,
): LayoutNode | undefined {
  if (node.kind === "tabs") {
    const panels = node.panels.filter(keep);
    if (panels.length === 0) return undefined;
    const { active, ...rest } = node;
    return active !== undefined && panels.includes(active)
      ? { ...rest, panels, active }
      : { ...rest, panels };
  }
  const children: (readonly [number, LayoutNode])[] = [];
  for (const [share, child] of node.children) {
    const kept = pruneLayout(child, keep);
    if (!kept) continue;
    if (kept.kind === "split" && kept.direction === node.direction) {
      // What is left of a part runs the same way as this split, so its parts become parts of this.
      const total = kept.children.reduce((sum, [part]) => sum + part, 0);
      for (const [part, grandchild] of kept.children) {
        children.push([(share * part) / total, grandchild]);
      }
    } else {
      children.push([share, kept]);
    }
  }
  const [only] = children;
  if (!only) return undefined;
  if (children.length === 1) return only[1];
  return { ...node, children };
}

/** The tabs a panel sits between in a layout, the nearest first. */
export function neighboursIn(node: LayoutNode, type: string): PanelNeighbours | undefined {
  if (node.kind === "tabs") {
    const index = node.panels.indexOf(type);
    if (index === -1) return undefined;
    return {
      before: node.panels.slice(0, index).toReversed(),
      after: node.panels.slice(index + 1),
    };
  }
  for (const [, child] of node.children) {
    const found = neighboursIn(child, type);
    if (found) return found;
  }
  return undefined;
}

/** When panels were last switched to, as this window kept it. Nothing when it is not that. */
function readUsed(text: string | undefined): Record<string, number> {
  if (text === undefined) return {};
  try {
    const value: unknown = JSON.parse(text);
    if (!isObject(value)) return {};
    return Object.fromEntries(
      Object.entries(value).filter(
        (entry): entry is [string, number] =>
          typeof entry[1] === "number" && Number.isFinite(entry[1]),
      ),
    );
  } catch {
    return {};
  }
}

/** The name as it will show, or nothing when there is nothing to show. */
function cleanName(name: string): string | undefined {
  const clean = name.replace(/\s+/g, " ").trim().slice(0, LAYOUT_NAME_MAX);
  return clean || undefined;
}

/** Decides which layout is on screen, keeps it across visits, and keeps people's own layouts. */
export class LayoutController {
  readonly #settings: SettingsStore;
  readonly #memory: WindowMemory;
  readonly #presets: readonly LayoutPreset[];
  readonly #first: LayoutPreset;
  /** The panels that can be shown. The others are still to come. */
  readonly #available: () => ReadonlySet<string>;
  readonly #messages: LayoutMessages;
  readonly #emitter = new Emitter();
  #dock: Dock | undefined;
  /** What this window shows. Other windows have their own. */
  #layout: string;
  #saved: SavedLayouts;
  #choices: readonly LayoutChoice[];
  #snapshot: LayoutSnapshot;
  #stopListening: (() => void) | undefined;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #saveFailed = false;
  /** What the store holds, so that only real changes are written. */
  #written = "";
  /** When people last switched to each panel in this window. */
  #used: Record<string, number> = {};
  /** The panel that was active when the dock last changed, to tell a switch from the rest. */
  #lastActive: string | undefined;
  /** While a layout is put on screen, which is not people switching panels. */
  #arranging = false;
  /** What a panel is wanted for as soon as there is a dock, see `focusPanel` and `openPanel`. */
  #next: (() => void) | undefined;
  /** People had layouts of their own when this window started, see `hadLayouts`. */
  #had = false;

  constructor(
    settings: SettingsStore,
    memory: WindowMemory,
    presets: readonly LayoutPreset[],
    available: () => ReadonlySet<string>,
    messages: LayoutMessages,
  ) {
    const first = presets[0];
    if (!first) throw new Error("At least one layout is required");
    this.#settings = settings;
    this.#memory = memory;
    this.#presets = presets;
    this.#first = first;
    this.#available = available;
    this.#messages = messages;
    this.#layout = first.id;
    this.#saved = { version: FORMAT_VERSION, current: first.id, custom: [], states: {} };
    this.#choices = this.#listChoices();
    this.#snapshot = {
      layout: first.id,
      layouts: this.#choices,
      visible: new Set(),
      open: new Set(),
      active: undefined,
    };
    this.#used = readUsed(memory.read(USED_KEY));
  }

  subscribe = this.#emitter.subscribe;
  getSnapshot = (): LayoutSnapshot => this.#snapshot;

  /** Reads what was saved. Whatever goes wrong, the editor still opens with a default layout. */
  async load(): Promise<void> {
    const reading = await readSetting(this.#settings, SETTINGS_KEY, parseSaved);
    if (reading.kind === "broken") this.#messages.restoreFailed();
    if (reading.kind === "ok" && reading.value !== RETIRED) {
      this.#had = true;
      this.#take(reading.value);
    }
    this.#layout = this.#startingLayout();
    this.#refresh();
    this.#settings.listen(SETTINGS_KEY, (value) => this.#adopt(value));
  }

  /** Hands over the docking library once it exists. */
  attach(dock: Dock): void {
    this.#stopListening?.();
    this.#dock = dock;
    // Only now, because a window on the start page has not chosen anything yet. From here on the
    // window stays where it is, whatever happens in other windows.
    this.#layout = this.#startingLayout();
    this.#memory.write(WINDOW_KEY, this.#layout);
    this.#apply();
    this.#capture();
    this.#written = JSON.stringify(this.#saved);
    this.#stopListening = dock.onChange(() => {
      this.#noteSwitch();
      this.#refresh();
      this.#scheduleSave();
    });
    this.#next?.();
    this.#next = undefined;
  }

  /** Whether people arranged layouts before this window started: what comes first now is new to them. */
  get hadLayouts(): boolean {
    return this.#had;
  }

  /** Lets go of the dock before it goes away, keeping how it was arranged. */
  async detach(): Promise<void> {
    this.#cancelSave();
    if (this.#dock) await this.#save();
    this.#stopListening?.();
    this.#stopListening = undefined;
    this.#dock = undefined;
  }

  switchLayout(id: string): void {
    if (id === this.#layout || !this.#find(id)) return;
    this.#capture();
    this.#show(id);
    // At once, unlike other changes: the arrangement just captured is no longer on screen, and news
    // from another window would replace it before a delayed save got to it.
    this.#saveNow();
  }

  /** Puts the current layout back as it was designed or saved. The others keep their arrangement. */
  resetLayout(): void {
    delete this.#saved.states[this.#layout];
    this.#apply();
    this.#scheduleSave();
  }

  /** Keeps what is on screen as a layout of its own, and switches to it. Returns its id. */
  saveAs(name: string): string | undefined {
    const title = cleanName(name);
    if (!title || !this.#dock) return undefined;
    this.#capture();
    const design = this.#saved.states[this.#layout];
    if (!design) return undefined;
    const id = `custom-${crypto.randomUUID()}`;
    const base = this.#presetOf(this.#layout).id;
    this.#saved.custom = [...this.#saved.custom, { id, name: title, base, design }];
    this.#saved.states[id] = design;
    this.#choices = this.#listChoices();
    this.#choose(id);
    this.#refresh();
    this.#saveNow();
    return id;
  }

  /** Only people's own layouts have a name to change. */
  rename(id: string, name: string): void {
    const title = cleanName(name);
    if (!title || !this.#custom(id)) return;
    this.#saved.custom = this.#saved.custom.map((layout) =>
      layout.id === id ? { ...layout, name: title } : layout,
    );
    this.#choices = this.#listChoices();
    this.#refresh();
    this.#saveNow();
  }

  /** Only people's own layouts can go. A window that shows one goes to the first preset. */
  remove(id: string): void {
    if (!this.#custom(id)) return;
    this.#saved.custom = this.#saved.custom.filter((layout) => layout.id !== id);
    delete this.#saved.states[id];
    if (this.#saved.current === id) this.#saved.current = this.#first.id;
    this.#choices = this.#listChoices();
    if (this.#layout === id) this.#show(this.#first.id);
    else this.#refresh();
    this.#saveNow();
  }

  isCustom(id: string): boolean {
    return this.#custom(id) !== undefined;
  }

  /**
   * Shows a panel and makes it the active one, wherever it is; one that is not open goes where it
   * belongs. With `focus`, the keyboard goes there too, as when people ask for it themselves.
   * Before the panels are there, as while a project opens, the last one asked for opens with them.
   */
  openPanel(type: string, how: { focus?: PanelFocus } = {}): void {
    const { focus = false } = how;
    if (this.#dock) {
      const used = (panel: string) => this.#used[panel];
      this.#dock.open(type, { used, focus });
    } else this.#next = () => this.openPanel(type, { focus: focus && "unlessInUse" });
  }

  /**
   * Puts the keyboard in a panel, where it shows: at once, or as soon as the panels are there. Not
   * away from a menu, a dialog or words being typed, as nobody asked for it. It is not people
   * arranging anything either: it saves nothing by itself.
   */
  focusPanel(type: string): void {
    if (!this.#dock) {
      this.#next = () => this.focusPanel(type);
      return;
    }
    this.#capture();
    const isSaved = JSON.stringify(this.#saved) === this.#written;
    this.#dock.focus(type);
    // What people changed and is still to be saved takes this with it.
    if (!isSaved) return;
    this.#capture();
    this.#written = JSON.stringify(this.#saved);
  }

  /** Puts a panel in the layout behind the one that shows there, next to the first of these. */
  addPanel(type: string, beside: readonly string[]): void {
    if (!this.#dock || this.#arranging || this.#snapshot.open.has(type)) return;
    this.#dock.add(type, { before: beside, after: [] });
    this.#refresh();
    this.#scheduleSave();
  }

  /** See `Dock.swap`. */
  swapPanel(type: string, beside: string): string | undefined {
    const shown = this.#dock?.swap(type, beside);
    // Dockview says nothing about a group that is not the one people work in.
    if (shown !== undefined) {
      this.#refresh();
      this.#scheduleSave();
    }
    return shown;
  }

  /**
   * Drops every saved arrangement: the way out when one of them keeps the editor from starting.
   * People's own layouts stay in the list, but the window goes back to the first preset.
   */
  async forget(): Promise<void> {
    this.#cancelSave();
    this.#saved = { ...this.#saved, current: this.#first.id, states: {} };
    this.#memory.write(WINDOW_KEY, this.#first.id);
    await this.#settings.save(SETTINGS_KEY, this.#saved);
  }

  /** Saves right away, for when the page is about to go. */
  async flush(): Promise<void> {
    if (this.#timer === undefined) return;
    this.#cancelSave();
    await this.#save();
  }

  #listChoices(): readonly LayoutChoice[] {
    return [
      ...this.#presets.map(({ id, title }) => ({ id, title, custom: false })),
      ...this.#saved.custom.map(({ id, name }) => ({ id, title: () => name, custom: true })),
    ];
  }

  #find(id: string): LayoutChoice | undefined {
    return this.#choices.find((choice) => choice.id === id);
  }

  #custom(id: string): CustomLayout | undefined {
    return this.#saved.custom.find((layout) => layout.id === id);
  }

  /** The preset a layout is, or came from. */
  #presetOf(id: string): LayoutPreset {
    const base = this.#custom(id)?.base ?? id;
    return this.#presets.find((preset) => preset.id === base) ?? this.#first;
  }

  #take(saved: SavedLayouts): void {
    this.#saved = saved;
    this.#keepRetired(saved);
    this.#choices = this.#listChoices();
    if (!this.#find(saved.current)) saved.current = this.#first.id;
  }

  /** See `RETIRED_PRESET`. */
  #keepRetired(saved: SavedLayouts): void {
    const { id, name } = RETIRED_PRESET;
    if (this.#presets.some((preset) => preset.id === id)) return;
    const base = this.#first.id;
    // Those made from it get the panels that come later as the first preset has them.
    saved.custom = saved.custom.map((each) => (each.base === id ? { ...each, base } : each));
    const design = saved.states[id];
    if (design && !saved.custom.some((each) => each.id === id))
      saved.custom = [...saved.custom, { id, name, base, design }];
  }

  /** A window stays in its layout through a reload. A new one starts where people left off. */
  #startingLayout(): string {
    const own = this.#memory.read(WINDOW_KEY);
    return own !== undefined && this.#find(own) ? own : this.#saved.current;
  }

  /** Makes a layout the one of this window, and the one new windows start with. */
  #choose(id: string): void {
    this.#layout = id;
    this.#saved.current = id;
    this.#memory.write(WINDOW_KEY, id);
  }

  #show(id: string): void {
    this.#choose(id);
    this.#apply();
  }

  /**
   * Takes over what another window saved, so that saving here does not bring old arrangements back.
   * What this window shows stays as it is, and counts again as soon as it changes, unless its
   * layout was deleted over there.
   */
  #adopt(value: unknown): void {
    const saved = parseSaved(value);
    if (!saved || saved === RETIRED) return;
    this.#take(saved);
    this.#written = JSON.stringify(saved);
    if (this.#find(this.#layout)) {
      this.#refresh();
    } else if (this.#dock) {
      this.#layout = this.#first.id;
      this.#memory.write(WINDOW_KEY, this.#layout);
      this.#apply();
    } else {
      this.#layout = this.#startingLayout();
      this.#refresh();
    }
  }

  #apply(): void {
    const dock = this.#dock;
    if (!dock) return;
    this.#arranging = true;
    try {
      this.#arrange(dock);
    } finally {
      this.#arranging = false;
      this.#lastActive = dock.active();
    }
  }

  /** Records when people switch to a panel; a layout going on screen does not count. */
  #noteSwitch(): void {
    const active = this.#dock?.active();
    if (this.#arranging || active === this.#lastActive) return;
    this.#lastActive = active;
    if (active === undefined) return;
    this.#used = { ...this.#used, [active]: Date.now() };
    this.#memory.write(USED_KEY, JSON.stringify(this.#used));
  }

  #arrange(dock: Dock): void {
    const id = this.#layout;
    const preset = this.#presetOf(id);
    const available = this.#available();
    let failed = false;
    let shown: Arrangement | undefined;
    for (const arrangement of [this.#saved.states[id], this.#custom(id)?.design]) {
      if (!arrangement) continue;
      try {
        dock.restore(arrangement.dock);
        shown = arrangement;
        break;
      } catch (error) {
        console.warn(`Saved layout of ${id} is unusable`, error);
        if (arrangement === this.#saved.states[id]) delete this.#saved.states[id];
        failed = true;
      }
    }
    if (shown) this.#addNewcomers(dock, shown, preset, available);
    else dock.arrange(pruneLayout(preset.layout, (type) => available.has(type)));
    if (failed) this.#messages.restoreFailed();
    this.#refresh();
  }

  /** Panels that are ready now, and were not when the layout was arranged, take their place. */
  #addNewcomers(
    dock: Dock,
    arrangement: Arrangement,
    preset: LayoutPreset,
    available: ReadonlySet<string>,
  ): void {
    const known = new Set(arrangement.panels);
    const there = new Set(dock.items().map((item) => item.type));
    for (const type of panelsOf(preset.layout)) {
      if (!available.has(type) || known.has(type) || there.has(type)) continue;
      const neighbours = neighboursIn(preset.layout, type);
      if (neighbours) dock.add(type, neighbours);
      there.add(type);
    }
  }

  #refresh(): void {
    const visible = new Set<string>();
    const open = new Set<string>();
    for (const item of this.#dock?.items() ?? []) {
      open.add(item.type);
      if (item.visible) visible.add(item.type);
    }
    this.#snapshot = {
      layout: this.#layout,
      layouts: this.#choices,
      visible,
      open,
      active: this.#dock?.active(),
    };
    this.#emitter.emit();
  }

  #capture(): void {
    // A layout that another window deleted does not come back this way.
    if (!this.#dock || !this.#find(this.#layout)) return;
    this.#saved.states[this.#layout] = {
      dock: this.#dock.serialize(),
      panels: [...this.#available()].toSorted(),
    };
  }

  #cancelSave(): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
  }

  #scheduleSave(): void {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      this.#timer = undefined;
      void this.#save();
    }, SAVE_DELAY_MS);
  }

  #saveNow(): void {
    this.#cancelSave();
    void this.#save();
  }

  async #save(): Promise<void> {
    this.#capture();
    const text = JSON.stringify(this.#saved);
    if (text === this.#written) return;
    try {
      await this.#settings.save(SETTINGS_KEY, this.#saved);
      this.#written = text;
      this.#saveFailed = false;
    } catch (error) {
      console.warn("Layout could not be saved", error);
      if (!this.#saveFailed) this.#messages.saveFailed();
      this.#saveFailed = true;
    }
  }
}
