import type { Bond, Step } from "./draft.ts";
import type { ProjectState } from "./model.ts";
import { objectKey, objectOfPath } from "./object-of-path.ts";
import type { Path } from "./structure.ts";

/**
 * What of one call of a command can go back without the rest:
 * - `paths`: each place it wrote, as properties of clips are.
 * - `objects`: each clip, track or other object it wrote.
 * - ids: each of these clips or joins it was asked about, as long as the call did nothing to anything
 *   else on the way. When it did, as by moving a clip over another one, which got cut, nobody can
 *   say which of them did that, so all of it goes back together.
 */
export type Separable = "paths" | "objects" | readonly string[];

/** One call of a command in a batch: where its steps end, and how they come apart. */
export interface RanCommand {
  readonly end: number;
  readonly separable: Separable | undefined;
}

/**
 * The unit of a step that only made room for others, see `Draft.follow`. Each such step is on its
 * own: it goes back when nothing needs the room any more.
 */
export const FOLLOWS = -1;

/** Joins what belongs together, whatever order that turns up in. */
export class Together {
  readonly #parent: number[];

  constructor(size: number) {
    this.#parent = Array.from({ length: size }, (_, index) => index);
  }

  of(item: number): number {
    let root = item;
    while (this.#parent[root] !== root) root = this.#parent[root] as number;
    let at = item;
    while (this.#parent[at] !== root) {
      const next = this.#parent[at] as number;
      this.#parent[at] = root;
      at = next;
    }
    return root;
  }

  join(a: number, b: number): void {
    const [one, other] = [this.of(a), this.of(b)];
    // The first one stands for all, so what comes out goes in the order it was written.
    if (one < other) this.#parent[other] = one;
    else this.#parent[one] = other;
  }
}

/** What a step says about a field of an object, before or after it. */
function fieldOf(step: Step, depth: number, field: string): unknown {
  const { path } = step.patch;
  for (const patch of [step.patch, step.inverse]) {
    if (patch.op === "delete") continue;
    if (path.length === depth + 1 && path[depth] === field) return patch.value;
    if (path.length === depth && typeof patch.value === "object" && patch.value !== null) {
      const value = (patch.value as Record<string, unknown>)[field];
      if (value !== undefined) return value;
    }
  }
  return undefined;
}

/**
 * The parts of a call that was asked about these ids: the key of each step's part. Undefined when it
 * also wrote something else. A join belongs to the clips it is between, and clips that are linked,
 * a picture and its sound, stay in step.
 */
function askedParts(
  steps: readonly Step[],
  ids: readonly string[],
  after: ProjectState,
): readonly number[] | undefined {
  const asked = new Set(ids);
  const numbers = new Map<string, number>();
  const stepsOf: Step[][] = [];
  const objects = steps.map((step) => {
    const object = objectOfPath(step.patch.path);
    const key = objectKey(object);
    let number = numbers.get(key);
    if (number === undefined) {
      number = numbers.size;
      numbers.set(key, number);
      stepsOf.push([]);
    }
    (stepsOf[number] as Step[]).push(step);
    return { ...object, number };
  });
  const together = new Together(numbers.size);
  const links = new Map<string, number>();
  const seen = new Set<number>();
  for (const { kind, id, timeline = "", number } of objects) {
    if (seen.has(number)) continue;
    seen.add(number);
    const own = stepsOf[number] as Step[];
    const say = (field: string, now: unknown): unknown =>
      now ?? own.map((step) => fieldOf(step, 4, field)).find((value) => value !== undefined);
    if (kind === "clip" && asked.has(id)) {
      const link = say("link", after.timelines[timeline]?.clips[id]?.link);
      if (typeof link !== "string") continue;
      const linked = links.get(link);
      if (linked === undefined) links.set(link, number);
      else together.join(linked, number);
      continue;
    }
    if (kind !== "join") return undefined;
    const join = after.timelines[timeline]?.joins?.[id];
    let isBetween = asked.has(id);
    for (const side of ["from", "to"] as const) {
      const clip = say(side, join?.[side]);
      if (typeof clip !== "string" || !asked.has(clip)) continue;
      isBetween = true;
      const other = numbers.get(objectKey({ kind: "clip", id: clip, timeline }));
      if (other !== undefined) together.join(other, number);
    }
    if (!isBetween) return undefined;
  }
  return objects.map(({ number }) => together.of(number));
}

/** What was bonded goes back only together, however a command comes apart: see `Draft.together`. */
function withBonds(units: readonly number[], steps: readonly Step[]): readonly number[] {
  if (!steps.some(({ bond }) => bond)) return units;
  const together = new Together(steps.length + 1);
  const first = new Map<Bond, number>();
  steps.forEach(({ bond }, index) => {
    if (!bond) return;
    const unit = units[index] as number;
    const known = first.get(bond);
    if (known === undefined) first.set(bond, unit);
    else together.join(known, unit);
  });
  return units.map((unit) => together.of(unit));
}

/**
 * For each step of a batch, which others it goes back with when only a part of the batch does: those
 * with the same number. Each call of a command counts on its own, and comes apart as the command
 * says, see `Separable`. After the steps of the commands come those that cleaned up after them, each
 * track that went on its own. A part here is only what must not come apart, whatever happened
 * since; what else a part needs to go back is for `UndoParts` to find out.
 */
export function unitsOf(
  steps: readonly Step[],
  commands: readonly RanCommand[],
  followers: ReadonlySet<Step>,
  after: ProjectState,
): readonly number[] {
  const units: number[] = [];
  let next = 0;
  let from = 0;
  const byKey = (keys: readonly unknown[]) => {
    const known = new Map<unknown, number>();
    for (const key of keys) {
      let unit = known.get(key);
      if (unit === undefined) known.set(key, (unit = next++));
      units.push(unit);
    }
  };
  for (const { end, separable } of commands) {
    const own = steps.slice(from, end);
    from = end;
    if (own.length === 0) continue;
    const paths = (each: Step) => each.patch.path.join("\n");
    if (separable === "paths") byKey(own.map(paths));
    else if (separable === "objects") {
      byKey(own.map(({ patch }) => objectKey(objectOfPath(patch.path))));
    } else {
      const counted = own.filter((step) => !followers.has(step));
      const parts = separable && askedParts(counted, separable, after);
      let index = 0;
      byKey(own.map((step) => (followers.has(step) ? 0 : (parts?.[index++] ?? 0))));
    }
  }
  const isTrack = (path: Path) => path.length === 4 && path[2] === "tracks";
  let hasOpen = false;
  for (const { patch } of steps.slice(from)) {
    units.push(next);
    hasOpen = !isTrack(patch.path);
    if (!hasOpen) next += 1;
  }
  return withBonds(units, steps).map((unit, index) =>
    followers.has(steps[index] as Step) ? FOLLOWS : unit,
  );
}
