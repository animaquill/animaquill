import type { ProjectStore } from "@animaquill/core";
import type { SettingsStore } from "@animaquill/host";
import { readSetting } from "../workbench/settings.ts";

/**
 * When people hear that a project is only in this browser, which can lose it: once there is
 * something worth keeping, and not before. The first time AI finished something, the first asset,
 * and ten minutes of work, each once for a project, and never one while another still shows. The
 * title bar says it all the time, see `KeepStatus`; nothing here is in people's way.
 */
export type KeepMoment = "ai" | "asset" | "time";

const MOMENTS: readonly KeepMoment[] = ["ai", "asset", "time"];
/** Work on a project from its first change here, until it is worth a word. */
export const WORKED_MS = 10 * 60_000;
const SETTING = "start.keepReminded";
const VERSION = 1;
/** Projects it is kept for, the latest: one from long ago that comes back hears it again. */
const MAX_KEPT = 200;

type Told = Readonly<Record<string, readonly KeepMoment[]>>;

export interface KeepRemindersOptions {
  readonly settings: SettingsStore;
  readonly session: {
    subscribe(listener: () => void): () => void;
    readonly store: ProjectStore | undefined;
    readonly key: string | undefined;
  };
  /** Whether the open project is in this browser and nowhere else. */
  readonly isOnlyHere: () => boolean;
  /** Says it, and returns how to take it off the screen again. */
  readonly remind: (moment: KeepMoment) => () => void;
  /** Whether what was said last still shows. */
  readonly isShowing: () => boolean;
  readonly now?: () => number;
}

function parse(value: unknown): Told | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { version, projects } = value as { version?: unknown; projects?: unknown };
  if (version !== VERSION || typeof projects !== "object" || projects === null) return undefined;
  return Object.fromEntries(
    Object.entries(projects).flatMap(([key, moments]) =>
      Array.isArray(moments)
        ? [[key, moments.filter((each): each is KeepMoment => MOMENTS.includes(each))]]
        : [],
    ),
  );
}

export class KeepReminders {
  readonly #options: KeepRemindersOptions;
  readonly #now: () => number;
  #told: Told = {};
  #store: ProjectStore | undefined;
  #key: string | undefined;
  #stop = () => {};
  #dismiss: (() => void) | undefined;

  constructor(options: KeepRemindersOptions) {
    this.#options = options;
    this.#now = options.now ?? Date.now;
    options.session.subscribe(() => this.#follow());
  }

  async load(): Promise<void> {
    const reading = await readSetting(this.#options.settings, SETTING, parse);
    if (reading.kind === "ok") this.#told = reading.value;
    this.#options.settings.listen(SETTING, (value) => {
      this.#told = parse(value) ?? this.#told;
    });
    this.#follow();
  }

  #follow(): void {
    const { store, key } = this.#options.session;
    if (store === this.#store) return;
    this.#stop();
    this.settled();
    this.#store = store;
    this.#key = key;
    if (!store) {
      this.#stop = () => {};
      return;
    }
    // Not fonts: those come by themselves with what uses them, and anybody can have them again.
    const own = () =>
      Object.values(store.getState().assets ?? {}).filter(({ kind }) => kind !== "font").length;
    let assets = own();
    let since: number | undefined;
    // Changes made here: those another window made are for that one to speak up about.
    this.#stop = store.onLocalUpdate(() => {
      const count = own();
      const isFirst = assets === 0 && count > 0;
      assets = count;
      since ??= this.#now();
      if (isFirst) this.note("asset");
      else if (this.#now() - since >= WORKED_MS) this.note("time");
    });
  }

  /** One of the moments came for the open project. */
  note(moment: KeepMoment): void {
    const key = this.#key;
    if (key === undefined || !this.#options.isOnlyHere()) return;
    const told = this.#told[key] ?? [];
    if (told.includes(moment)) return;
    const others = Object.entries(this.#told).filter(([each]) => each !== key);
    this.#told = Object.fromEntries([
      ...others.slice(-(MAX_KEPT - 1)),
      [key, [...told, moment]] as const,
    ]);
    this.#options.settings
      .save(SETTING, { version: VERSION, projects: this.#told })
      .catch((error: unknown) => console.warn("What people heard could not be saved", error));
    // One at a time: what still shows says the same.
    if (this.#dismiss && this.#options.isShowing()) return;
    this.#dismiss = this.#options.remind(moment);
  }

  /** The project is somewhere safe now, or closed: what was said about it goes. */
  settled(): void {
    this.#dismiss?.();
    this.#dismiss = undefined;
  }
}
