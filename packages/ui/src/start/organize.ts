import {
  cleanGroupName,
  groupNameKey,
  MAX_GROUP_NAME,
  type ProjectGroup,
  type ProjectMarksChange,
  type ProjectOrganizer,
} from "@animaquill/host";
import { Emitter } from "../workbench/emitter.ts";
import { NOTHING_ORGANIZED, shownGroups, type Organized } from "./cards.ts";

export { MAX_GROUP_NAME };

/**
 * How people organise their projects on the start page: stars, groups of one level with a project
 * in one at most, and when each project was last opened. This browser keeps it, for all its
 * windows, see `Host.organizer`.
 */

export type GroupNameProblem = "empty" | "tooLong" | "taken";

/**
 * What is wrong with a name for a group, or undefined: none can be empty, longer than 60, or what
 * another group that is there is called, whatever the case.
 */
export function groupNameProblem(
  name: string,
  groups: readonly ProjectGroup[],
  except?: string,
): GroupNameProblem | undefined {
  const wanted = cleanGroupName(name);
  if (wanted === "") return "empty";
  if ([...wanted].length > MAX_GROUP_NAME) return "tooLong";
  const key = groupNameKey(wanted);
  const isTaken = groups.some(
    (group) => !group.deleted && group.id !== except && groupNameKey(group.name) === key,
  );
  return isTaken ? "taken" : undefined;
}

export interface OrganizeSnapshot extends Organized {
  /** It could not be read: projects show without stars or groups. */
  readonly failed: boolean;
}

export interface StartOrganizerOptions {
  readonly organizer: ProjectOrganizer;
  readonly now?: () => number;
  /** A new id for a group. */
  readonly newId?: () => string;
}

const NOTHING: OrganizeSnapshot = { ...NOTHING_ORGANIZED, failed: false };

export class StartOrganizer {
  readonly #organizer: ProjectOrganizer;
  readonly #now: () => number;
  readonly #newId: () => string;
  readonly #emitter = new Emitter();
  #snapshot: OrganizeSnapshot = NOTHING;
  #turn = 0;
  #stop: (() => void) | undefined;

  constructor({
    organizer,
    now = Date.now,
    newId = () => crypto.randomUUID(),
  }: StartOrganizerOptions) {
    this.#organizer = organizer;
    this.#now = now;
    this.#newId = newId;
  }

  getSnapshot = (): OrganizeSnapshot => this.#snapshot;

  /** Reads what is kept the first time somebody listens, and keeps up with every window from then. */
  subscribe = (listener: () => void): (() => void) => {
    if (!this.#stop) this.#stop = this.#organizer.listen(() => void this.refresh());
    // The start page came: what changed elsewhere comes too.
    if (this.#listening === 0) void this.refresh();
    this.#listening += 1;
    const stop = this.#emitter.subscribe(listener);
    return () => {
      this.#listening -= 1;
      stop();
    };
  };
  #listening = 0;

  close(): void {
    this.#stop?.();
    this.#stop = undefined;
    this.#turn += 1;
  }

  /** Reads everything again. Never rejects: what cannot be read is "failed". */
  async refresh(): Promise<void> {
    const turn = ++this.#turn;
    try {
      const content = await this.#organizer.read();
      if (turn !== this.#turn) return;
      this.#snapshot = {
        marks: content.marks,
        groups: shownGroups(content.groups),
        failed: false,
      };
    } catch (error) {
      if (turn !== this.#turn) return;
      console.warn("How projects are organised could not be read", error);
      this.#snapshot = { ...this.#snapshot, failed: true };
    }
    this.#emitter.emit();
  }

  /** A project was opened in this window. */
  async noteOpened(key: string): Promise<boolean> {
    try {
      await this.#organizer.mark(key, { openedAt: this.#now(), at: this.#now() });
      return true;
    } catch (error) {
      // Nobody needs to hear of it: the start page goes by when it last changed then.
      console.warn("When a project was opened could not be kept", error);
      return false;
    }
  }

  /** Forgets how a project that is gone was organised. */
  forget(key: string): Promise<boolean> {
    return this.#organizer.forget(key).then(
      () => true,
      (error: unknown) => {
        console.warn("How a project that is gone was organised stays for now", error);
        return false;
      },
    );
  }

  async #mark(
    key: string,
    change: Pick<ProjectMarksChange, "starredAt" | "group">,
  ): Promise<boolean> {
    try {
      await this.#organizer.mark(key, { ...change, at: this.#now() });
      return true;
    } catch (error) {
      console.warn("How a project is organised could not be kept", error);
      return false;
    }
  }

  /** Stars the project kept by `key`, or takes the star. Resolves to whether that is kept. */
  star(key: string, starred: boolean): Promise<boolean> {
    return this.#mark(key, { starredAt: starred ? this.#now() : null });
  }

  /** Into a group by its id, or out of any with undefined. */
  moveToGroup(key: string, group: string | undefined): Promise<boolean> {
    return this.#mark(key, { group: group ?? null });
  }

  /** What is wrong with a name for a new group, or for `group` as it is renamed. */
  nameProblem(name: string, group?: string): GroupNameProblem | undefined {
    return groupNameProblem(name, this.#snapshot.groups, group);
  }

  /**
   * Makes a group. Resolves to its id, or to what is wrong with the name; to undefined where it
   * could not be kept.
   */
  async createGroup(
    name: string,
  ): Promise<{ readonly id: string } | { readonly problem: GroupNameProblem } | undefined> {
    const problem = this.nameProblem(name);
    if (problem) return { problem };
    const group: ProjectGroup = { id: this.#newId(), name: cleanGroupName(name), at: this.#now() };
    let outcome;
    try {
      outcome = await this.#organizer.putGroup(group);
    } catch (error) {
      console.warn("A group could not be kept", error);
      return undefined;
    }
    // Another window made one of that name a moment ago.
    if (typeof outcome === "object") return { problem: "taken" };
    if (outcome !== "kept") return undefined;
    // Shown at once, before every window hears of it.
    this.#snapshot = {
      ...this.#snapshot,
      groups: shownGroups([...this.#snapshot.groups.filter(({ id }) => id !== group.id), group]),
    };
    this.#emitter.emit();
    return { id: group.id };
  }

  /** Resolves to true once it is kept, or to what is wrong with the name. */
  async renameGroup(id: string, name: string): Promise<true | GroupNameProblem | undefined> {
    const group = this.#snapshot.groups.find((each) => each.id === id);
    if (!group) return undefined;
    const problem = this.nameProblem(name, id);
    if (problem) return problem;
    return this.#putGroup({ ...group, name: cleanGroupName(name), at: this.#after(group) });
  }

  /**
   * Takes a group away: only the group. Its projects show as in none from then on: they
   * keep its id, which leads nowhere.
   */
  async deleteGroup(id: string): Promise<boolean> {
    const group = this.#snapshot.groups.find((each) => each.id === id);
    if (!group) return false;
    return (await this.#putGroup({ ...group, deleted: true, at: this.#after(group) })) === true;
  }

  /** When people change `group` here: now, after whatever is kept of it. */
  #after(group: ProjectGroup): number {
    return Math.max(this.#now(), group.at + 1);
  }

  /**
   * Resolves to true once it is kept; to "taken" where another window gave a group that name a
   * moment ago, and to undefined where it could not be kept, or another window changed it later.
   */
  async #putGroup(group: ProjectGroup): Promise<true | "taken" | undefined> {
    try {
      const outcome = await this.#organizer.putGroup(group);
      if (typeof outcome === "object") return "taken";
      if (outcome !== "kept") return undefined;
      return true;
    } catch (error) {
      console.warn("A group could not be kept", error);
      return undefined;
    }
  }
}
