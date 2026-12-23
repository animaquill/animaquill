import {
  ZERO,
  divide,
  formatTime,
  isAnimation,
  parseTime,
  subtract,
  type Animation,
  type PropertyValue,
  type ClipTime,
} from "@animaquill/schema";
import { stretchOf } from "./clip-time.ts";
import { mergeKeys } from "./merge-keys.ts";
import type { ProjectState } from "./model.ts";
import { Mutator, deepEqual, diff, getIn, settled, settledPatch, type Patch } from "./patch.ts";
import { isFlat, isStanding, writePathOf, type Path, wholesAbove } from "./structure.ts";
import { UNWRITTEN, WriteTree, sameWrites, type WriteId, type Written } from "./write-tree.ts";

export { CommandError, fail } from "./failures.ts";

/**
 * What a change did to clips, beyond the fields it wrote. The document only has the outcome, and the
 * same outcome can have different reasons: a clip that starts earlier can have grown, with its keys
 * moving along, or it can have been given a new start. Whatever depends on the difference, like what
 * is tried on a clip, goes by this.
 */
export type ClipFact =
  /** Everything on the clock of a clip moved. A time, which is negative to go back. */
  | { readonly kind: "clock"; readonly clip: string; readonly by: string }
  /** A clip got cut, and `piece` is the part that is new. */
  | { readonly kind: "cut"; readonly clip: string; readonly piece: string }
  /** That was taken back. */
  | { readonly kind: "joined"; readonly clip: string; readonly piece: string }
  /** A clip became another one, which is how cutting it out and pasting it works. */
  | { readonly kind: "moved"; readonly from: string; readonly to: string }
  /**
   * A property of a clip went to another path, for code that renamed what it is about. Its values
   * became `value × scale + offset` on the way, when those are there.
   */
  | {
      readonly kind: "renamed";
      readonly clip: string;
      readonly from: string;
      readonly to: string;
      readonly scale?: number;
      readonly offset?: number;
    }
  /**
   * The clock of a clip goes along its media in another way: `from` and `to` are what the clip
   * said about that. Its keys went to where it shows what it did, or, with `keys`, those around
   * what it shows only moved by that much. When the clip turned around, those around it got slower
   * or faster, and then `around` later.
   */
  | {
      readonly kind: "retimed";
      readonly clip: string;
      readonly from?: ClipTime;
      readonly to?: ClipTime;
      readonly keys?: string;
      readonly around?: string;
    };

export function factTakenBack(fact: ClipFact): ClipFact {
  switch (fact.kind) {
    case "clock":
      return { ...fact, by: formatTime(subtract(ZERO, parseTime(fact.by))) };
    case "cut":
      return { ...fact, kind: "joined" };
    case "joined":
      return { ...fact, kind: "cut" };
    case "moved":
      return { kind: "moved", from: fact.to, to: fact.from };
    case "renamed": {
      const { clip, from, to, scale = 1, offset = 0 } = fact;
      const back = scale === 1 && offset === 0 ? {} : { scale: 1 / scale, offset: -offset / scale };
      return { kind: "renamed", clip, from: to, to: from, ...back };
    }
    case "retimed": {
      const { clip, from, to, keys, around } = fact;
      const ratio = around === undefined ? undefined : stretchOf(from, to);
      return {
        kind: "retimed",
        clip,
        ...(to && { from: to }),
        ...(from && { to: from }),
        ...(keys !== undefined && { keys: formatTime(subtract(ZERO, parseTime(keys))) }),
        ...(around !== undefined &&
          ratio && {
            around: formatTime(subtract(ZERO, divide(parseTime(around), ratio))),
          }),
      };
    }
  }
}

/** What taking changes back does, given what they did. */
export const factsTakenBack = (facts: readonly ClipFact[]): readonly ClipFact[] =>
  facts.toReversed().map(factTakenBack);

/** One change, and how to take it back. */
export interface Step {
  readonly patch: Patch;
  readonly inverse: Patch;
  /** What was written at its path until now. Taking the step back hands the path back to that. */
  readonly replaced: Written;
  /** What it left there. As long as that is still there, the step is free to go back. */
  readonly left: Written;
  /** Steps that only go back together, see `Draft.together`. */
  readonly bond?: Bond;
}

/** What steps that belong together left at each path that they wrote, by the path. */
export type Bond = Map<string, { readonly path: Path; readonly left: Written }>;

/** Adds what a step left to its bond. `writes` has that step on top, and all before it. */
function addToBond(bond: Bond, where: Path, left: Written, writes: WriteTree): void {
  bond.set(JSON.stringify(where), { path: where, left });
  // A write inside what another step wrote, or around it, is part of what is there now.
  for (const [key, { path: other }] of bond) {
    const [short, long] = other.length < where.length ? [other, where] : [where, other];
    if (short.every((part, index) => part === long[index])) {
      bond.set(key, { path: other, left: writes.at(other) });
    }
  }
}

/** The bond of steps that were saved, in the order they were made. */
export function bondOf(steps: readonly Pick<Step, "patch" | "left">[]): Bond {
  const bond: Bond = new Map();
  const writes = new WriteTree();
  for (const { patch, left } of steps) {
    const where = writePathOf(patch.path);
    writes.put(where, left);
    addToBond(bond, where, left, writes);
  }
  return bond;
}

const TIMES: ReadonlySet<string> = new Set(["start", "duration", "offset"]);

/** A path with the times of a clip as one: half of them going back would put it over its other part. */
const stayPathOf = (where: Path): Path =>
  where.at(-3) === "clips" && TIMES.has(where.at(-1) ?? "")
    ? [...where.slice(0, -1), "duration"]
    : where;

const prefixesOf = (path: Path): readonly string[] =>
  path.map((_, index) => JSON.stringify(path.slice(0, index + 1)));

/** Paths of which whatever was written at them, above them or below them before has to stay. */
class Staying {
  readonly #at = new Set<string>();
  readonly #above = new Set<string>();

  add(where: Path): void {
    const prefixes = prefixesOf(stayPathOf(where));
    this.#at.add(prefixes.at(-1) ?? "");
    for (const prefix of prefixes) this.#above.add(prefix);
  }

  has(where: Path): boolean {
    if (this.#at.size === 0) return false;
    const prefixes = prefixesOf(stayPathOf(where));
    return (
      this.#above.has(prefixes.at(-1) ?? "") || prefixes.some((prefix) => this.#at.has(prefix))
    );
  }
}

/**
 * A project while commands plan their changes. Yjs has no way to take a change back, so nothing is
 * written until every command of a batch has run here, and each one sees what the one before did.
 */
export class Draft {
  readonly #mutator: Mutator<ProjectState>;
  readonly #writes: WriteTree;
  readonly #start: Written;
  readonly #write: WriteId = Symbol("write");
  readonly #steps: Step[] = [];
  readonly #before: ProjectState;
  readonly #followers = new Set<Step>();
  readonly #carried = new Set<Step>();
  #isCarrying = false;
  #facts: ClipFact[] | undefined = [];
  #bond: Bond | undefined;
  /** For bonds that steps were taken back of here: whether they may, and the bond of doing them again. */
  readonly #bonds = new Map<Bond, Bond | undefined>();
  /** Where steps that belong together stay, see `leave`. */
  readonly #staying = new Staying();

  /** Who is asking. */
  readonly origin: string;

  constructor(state: ProjectState, origin: string, written: Written = UNWRITTEN) {
    this.#before = state;
    this.#mutator = new Mutator(state);
    this.#writes = new WriteTree(written);
    this.#start = written;
    this.origin = origin;
  }

  get state(): ProjectState {
    return this.#mutator.root;
  }

  /** The project as it was when this started. */
  get before(): ProjectState {
    return this.#before;
  }

  get steps(): readonly Step[] {
    return this.#steps;
  }

  get facts(): readonly ClipFact[] | undefined {
    return this.#facts;
  }

  /** The steps that only made room for the others, see `follow`. */
  get followers(): ReadonlySet<Step> {
    return this.#followers;
  }

  /**
   * Sets something only so that the rest of the change fits, as a timeline that gets longer for a
   * clip at its end. Going back on part of a change goes by this: many clips make the same timeline
   * longer, and that must not make all of them one thing, see `undo-parts.ts`.
   */
  follow(path: Path, value: unknown): void {
    const from = this.#steps.length;
    this.set(path, value);
    for (const step of this.#steps.slice(from)) this.#followers.add(step);
  }

  /** Says what this change does to a clip, in the order it does it. */
  note(fact: ClipFact): void {
    this.#facts?.push(fact);
  }

  /** This change comes from somewhere that says nothing about what happened, like a file. */
  knowsOnlyOutcome(): void {
    this.#facts = undefined;
  }

  /**
   * Writes what only keeps up with a change and is not what it says, such as notes that stay with
   * their clip. Whether somebody else changed the same thing meanwhile is not asked of it: a note
   * people just wrote must not stop AI from moving the clip it is on. Nor does it count as written
   * by this change: whoever wrote it before still did, and can take it back, see `Step`.
   */
  carry(write: () => void): void {
    const outer = this.#isCarrying;
    this.#isCarrying = true;
    try {
      write();
    } finally {
      this.#isCarrying = outer;
    }
  }

  /** Whether a step was written in `carry`. */
  isCarried(step: Step): boolean {
    return this.#carried.has(step);
  }

  /** Who wrote what is at a path now, and who had when this started. */
  writtenAt(path: Path): Written {
    return this.#writes.at(path);
  }

  writtenBefore(path: Path): Written {
    return new WriteTree(this.#start).at(path);
  }

  /** Whether what was at this path when this started is gone by now. */
  wentAway(path: Path): boolean {
    return getIn(this.#before, path) !== undefined && getIn(this.state, path) === undefined;
  }

  /** What was written where, with this draft on top of it. */
  get written(): Written {
    return this.#writes.root;
  }

  /** A flat level has nothing of its own to write, so this comes down to its entries. */
  apply(change: Patch): void {
    if (isFlat(change.path)) {
      this.replace(change.path, change.op === "delete" ? undefined : change.value);
      return;
    }
    const patch = settledPatch(change);
    if (patch.op === "delete" && getIn(this.state, patch.path) === undefined) return;
    this.#record(patch, { by: this.#write });
  }

  /**
   * Takes back a step of an earlier change. Only the write that the document holds now can go, also
   * when something else left the same value. Nor can a field of something that is not there: a task
   * that changed a clip and then removed it cannot bring back the field when the clip has to stay
   * away, or there would be a clip with nothing but that field. Returns whether it went. See
   * `Written`. With `byKey` what it did to keyframes also goes from under what was done to other
   * ones of the property since.
   *
   * Steps that belong together go back only while what all of them left is still there. When they
   * stay, so does what the same change wrote there before them: all of a change is one write, so
   * nothing else tells that it was written over. Without that, the half of a sentence that stays
   * would be next to the whole of it again.
   */
  takeBack(step: Step, byKey = false): boolean {
    const { patch, inverse, replaced, left, bond } = step;
    const where = writePathOf(patch.path);
    const stays =
      this.#staying.has(where) ||
      wholesAbove(patch.path).some((path) => getIn(this.state, path) === undefined);
    if (stays || !sameWrites(this.#writes.at(where), left)) {
      const keys = byKey && !stays && !bond ? this.#withoutKeysOf(patch, inverse) : undefined;
      if (keys) this.set(patch.path, keys);
      else this.leave(step);
      return keys !== undefined;
    }
    let again: Bond | undefined;
    if (bond) {
      if (!this.#bonds.has(bond)) {
        const free = [...bond.values()].every(
          (each) =>
            !this.#staying.has(each.path) && sameWrites(this.#writes.at(each.path), each.left),
        );
        this.#bonds.set(bond, free ? new Map() : undefined);
      }
      again = this.#bonds.get(bond);
      if (!again) {
        this.leave(step);
        return false;
      }
    }
    this.#record(inverse, replaced, again);
    return true;
  }

  /**
   * Says that a step stays, while steps are taken back from the last one on. What belongs together
   * with it does too, and what was written there before any of them.
   */
  leave({ patch, bond }: Step): void {
    const where = writePathOf(patch.path);
    if (this.#staying.has(where)) this.#staying.add(where);
    if (!bond) return;
    this.#bonds.set(bond, undefined);
    for (const { path } of bond.values()) this.#staying.add(path);
  }

  /**
   * The steps that `run` takes only go back together: somebody who changes a part of what they wrote
   * keeps all of it. Two halves of a sentence are like that. Taking back only one of them would
   * leave its words twice, or nowhere. Doing them again is the same.
   */
  together<T>(run: () => T): T {
    // Part of what goes together already.
    if (this.#bond) return run();
    this.#bond = new Map();
    try {
      return run();
    } finally {
      this.#bond = undefined;
    }
  }

  /** A property as it is, without what a step did to its keys, where nobody changed those since. */
  #withoutKeysOf({ path, ...patch }: Patch, inverse: Patch): Animation | undefined {
    if (path.at(-2) !== "properties" || patch.op !== "set" || inverse.op !== "set")
      return undefined;
    const now = getIn(this.state, path) as PropertyValue | undefined;
    const [after, before] = [patch.value, inverse.value] as [PropertyValue, PropertyValue];
    if (now === undefined || !isAnimation(now)) return undefined;
    if (!isAnimation(after) || !isAnimation(before)) return undefined;
    const merged = mergeKeys(after, before, now);
    if (!merged || merged.clashes.length > 0 || deepEqual(merged.value, now)) return undefined;
    return merged.value;
  }

  #record(patch: Patch, by: Written, bond = this.#bond): void {
    const { path } = patch;
    const standing = isStanding(path);
    const before = getIn(this.state, path);
    let inverse: Patch;
    // That a standing level is there is all such a step is about: see `#stand`.
    if (standing)
      inverse = before === undefined ? { op: "delete", path } : { op: "set", path, value: {} };
    else if (before === undefined) inverse = { op: "delete", path };
    else if (patch.op === "text") inverse = { op: "text", path, value: before as string };
    else inverse = { op: "set", path, value: before };
    const where = writePathOf(path);
    const replaced = this.#writes.at(where);
    if (standing) this.#stand(patch);
    else this.#mutator.apply(patch);
    const left = this.#isCarrying ? replaced : by;
    if (!this.#isCarrying) this.#writes.put(where, left);
    // What only keeps up with a change is not of it, so it is of no bond either.
    const own = this.#isCarrying ? undefined : bond;
    const step = { patch, inverse, replaced, left, ...(own && { bond: own }) };
    this.#steps.push(step);
    if (this.#isCarrying) this.#carried.add(step);
    if (own) addToBond(own, where, left, this.#writes);
  }

  /**
   * That a standing level is there makes it be there, without changing what is in it. When it is no
   * longer there, what is in it still keeps it, as it does in the document.
   */
  #stand({ op, path }: Patch): void {
    const current = getIn(this.state, path);
    if (op !== "delete") {
      if (current === undefined) this.#mutator.set(path, {});
    } else if (
      typeof current === "object" &&
      current !== null &&
      Object.keys(current).length === 0
    ) {
      this.#mutator.delete(path);
    }
  }

  set(path: Path, value: unknown): void {
    this.apply({ op: "set", path, value });
  }

  delete(path: Path): void {
    this.apply({ op: "delete", path });
  }

  setText(path: Path, value: string): void {
    this.apply({ op: "text", path, value });
  }

  /** Makes a path hold this value, changing no more than what is different. */
  replace(path: Path, value: unknown): void {
    const wanted = settled(path, value);
    if (isStanding(path)) {
      this.#replaceStanding(path, wanted);
      return;
    }
    for (const patch of diff(path, getIn(this.state, path), wanted)) this.apply(patch);
  }

  /**
   * A standing level comes before what is in it, and goes after it. One that stays without anything
   * in it says so too: it can be there only because of what was in it, after somebody else took it
   * away at the same time as something came in.
   */
  #replaceStanding(path: Path, wanted: unknown): void {
    const current = getIn(this.state, path);
    const entries = (value: unknown) => (typeof value === "object" && value !== null ? value : {});
    const isEmpty = Object.keys(entries(wanted)).length === 0;
    if (wanted !== undefined && (current === undefined || isEmpty))
      this.repeat({ op: "set", path, value: {} });
    for (const patch of diff(path, entries(current), entries(wanted))) this.apply(patch);
    if (current !== undefined && wanted === undefined) this.repeat({ op: "delete", path });
  }

  /**
   * Writes what another draft planned, as it planned it. The same as `apply`, apart from that a
   * standing level being there or not is a step of its own, see `#stand`.
   */
  repeat(patch: Patch): void {
    if (!isStanding(patch.path)) {
      this.apply(patch);
      return;
    }
    this.#record(patch, { by: this.#write });
  }
}
