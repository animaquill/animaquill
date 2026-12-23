/**
 * Going back in time through what people, AI and the folder did (`undoLatest`), and taking back
 * AI tasks one part at a time (`undoOriginPart`), at random.
 */
import { ZERO, add, compare, parseTime } from "@animaquill/schema";
import { afterAll, describe, expect, it } from "vitest";
import {
  FUZZ,
  openUnlocked,
  randomCommand,
  randomFrom,
  seedIds,
  type Random,
} from "./fuzz-support.ts";
import { clipEnd, clipStart, stateToProject, timelineLength, type ProjectState } from "./model.ts";
import {
  ProjectStore,
  USER,
  aiTask,
  folderBatch,
  type Origin,
  type PartUndoResult,
} from "./store.ts";
import type { UndoPart } from "./undo-parts.ts";

const A = aiTask("a");
const B = aiTask("b");

const counts = {
  back: 0,
  again: 0,
  tooLate: 0,
  taken: 0,
  along: 0,
  changed: 0,
  inUse: 0,
  returned: 0,
  alone: 0,
};
const AT_LEAST: Readonly<Record<keyof typeof counts, number>> = {
  back: 900,
  again: 300,
  tooLate: 100,
  taken: 600,
  along: 25,
  changed: 60,
  inUse: 20,
  returned: 200,
  alone: 200,
};

afterAll(() => {
  for (const [what, count] of Object.entries(counts)) {
    expect(count, what).toBeGreaterThanOrEqual(AT_LEAST[what as keyof typeof counts]);
  }
});

const seeds = (count: number) => Array.from({ length: count }, (_, index) => index + 1);

/** Some work of one origin: a batch of up to three commands. Whether it changed anything. */
function work(store: ProjectStore, random: Random, origin: Origin): boolean {
  const calls = Array.from({ length: 1 + random.int(3) }, () => randomCommand(store, random));
  const result = store.executeBatch(calls, { origin });
  if (result.ok) return result.patches.length > 0;
  // One of them did not fit: the first on its own then.
  const [first] = calls;
  const alone = first && store.execute(first, { origin });
  return alone?.ok === true && alone.patches.length > 0;
}

function folder(store: ProjectStore, random: Random, origin: Origin): boolean {
  const path = random.pick(Object.keys(store.getState().files));
  if (path === undefined) return false;
  const base = store.getState().files[path] as string;
  const changes = [{ path, base, text: `${base}// ${random.int(1000)}\n` }];
  const result = store.mergeFiles(changes, { origin, baseOf: () => undefined });
  return result.ok && result.patches.length > 0;
}

describe.each(seeds(12))("back in time and forward again, seed %i", FUZZ, (seed) => {
  it("comes to the project as it was after each change, whoever made it", () => {
    seedIds(seed);
    const random = randomFrom(seed);
    const store = openUnlocked();
    if (random.chance(0.5)) store.setTidying({ emptyTracks: true });
    const origins: Origin[] = [USER, A, B];
    /** The changes that are done, each with the project before it. */
    const done: { origin: Origin; before: ProjectState }[] = [];
    /** Those taken back, each with the project before that, as this test says they count. */
    let undone: { origin: Origin; before: ProjectState; isNext: boolean }[] = [];
    const began = new Set<Origin>();
    for (let step = 0; step < 300; step++) {
      const where = `seed ${seed} step ${step}`;
      const roll = random.int(100);
      if (roll < 40) {
        const origin = roll < 16 ? USER : roll < 27 ? A : roll < 36 ? B : folderBatch(`f${step}`);
        const before = store.getState();
        const isBatch = origin.startsWith("folder:");
        if (!(isBatch ? folder : work)(store, random, origin)) continue;
        if (isBatch) origins.push(origin);
        done.push({ origin, before });
        const isStart = !isBatch && origin !== USER && !began.has(origin);
        began.add(origin);
        const were = undone.length;
        if (origin === USER) undone = [];
        else
          undone = undone.filter(
            (each) => each.origin === USER || (!isStart && each.origin !== origin),
          );
        if (undone.length < were) counts.tooLate += 1;
        // What can still be done again now comes on top of something new.
        undone = undone.map((each) => ({ ...each, isNext: false }));
      } else if (roll < 70) {
        const last = done.pop();
        expect(store.latestToUndo(origins)?.origin, where).toBe(last?.origin);
        const before = store.getState();
        const result = store.undoLatest(origins);
        expect(result.ok, where).toBe(last !== undefined);
        if (!last) continue;
        expect(result, where).toMatchObject({ kept: [], origin: last.origin });
        expect(store.getState(), where).toEqual(last.before);
        undone.push({ origin: last.origin, before, isNext: true });
        counts.back += 1;
      } else {
        const next = undone.pop();
        expect(store.latestToRedo(origins)?.origin, where).toBe(next?.origin);
        if (!next) {
          expect(store.redoLatest(origins).ok, where).toBe(false);
          continue;
        }
        const before = store.getState();
        const result = store.redoLatest(origins);
        if (next.isNext) {
          expect(result, where).toMatchObject({ ok: true, kept: [], origin: next.origin });
          expect(store.getState(), where).toEqual(next.before);
          counts.again += 1;
        }
        // Something new since can be where it was: then it stays away, and is out of the way.
        if (result.ok) done.push({ origin: next.origin, before });
      }
    }
  });
});

/** The pairs of clips that share a moment of a track. */
function overlapsIn(state: ProjectState): ReadonlySet<string> {
  const found = new Set<string>();
  for (const [name, { clips }] of Object.entries(state.timelines)) {
    const all = Object.values(clips).toSorted((a, b) => (a.id < b.id ? -1 : 1));
    all.forEach((one, index) => {
      for (const other of all.slice(index + 1)) {
        if (one.track !== other.track) continue;
        if (compare(clipStart(one), clipEnd(other)) >= 0) continue;
        if (compare(clipStart(other), clipEnd(one)) >= 0) continue;
        found.add(`${name} ${one.id} ${other.id}`);
      }
    });
  }
  return found;
}

const isShort = (state: ProjectState) =>
  Object.values(state.timelines).some((timeline) =>
    Object.values(timeline.clips).some(
      (clip) => compare(clipEnd(clip), timelineLength(timeline)) > 0,
    ),
  );

/** Clips that point at a track or a source that is not there, and documents that cannot be read. */
const broken = (state: ProjectState): ReadonlySet<string> =>
  new Set([
    ...stateToProject(state).problems.map(({ file }) => file),
    ...Object.entries(state.timelines).flatMap(([name, { clips, tracks, joins }]) => [
      ...Object.values(clips)
        .filter(({ track }) => !tracks[track])
        .map(({ id }) => `${name} ${id} has no track`),
      ...Object.values(clips)
        .filter(({ source }) => "scene" in source && !state.scenes[String(source.scene)])
        .map(({ id }) => `${name} ${id} has no scene`),
      ...Object.entries(joins ?? {})
        .filter(([, { from, to }]) => !clips[from ?? ""] || !clips[to ?? ""])
        .map(([id]) => `${name} ${id} joins nothing`),
    ]),
  ]);

/** Clips that are there, but not all of them: a field that came back without its clip. */
const partialClips = (state: ProjectState) =>
  Object.entries(state.timelines).flatMap(([name, { clips }]) =>
    Object.entries(clips)
      .filter(([, clip]) => !clip.id || !clip.source || !clip.track || !clip.duration)
      .map(([id]) => `${name} ${id}`),
  );

/** Clips whose transitions take more than there is of them, of those that were there before. */
const overfull = (state: ProjectState, before: ProjectState): ReadonlySet<string> =>
  new Set(
    Object.entries(state.timelines).flatMap(([name, { clips }]) =>
      Object.values(clips)
        .filter(({ id }) => before.timelines[name]?.clips[id])
        .filter(({ enter, exit, duration }) => {
          const taken = [enter, exit].reduce(
            (sum, edge) => (edge ? add(sum, parseTime(edge.duration)) : sum),
            ZERO,
          );
          return compare(taken, parseTime(duration)) > 0;
        })
        .map(({ id }) => `${name} ${id}`),
    ),
  );

const noneMore = (after: ReadonlySet<string>, before: ReadonlySet<string>) =>
  [...after].filter((each) => !before.has(each));

const startsWith = (path: readonly string[], above: readonly string[]) =>
  above.every((key, index) => path[index] === key);

/** What the parts are and how they are, whatever order they are in. */
const summary = (parts: readonly UndoPart[]) =>
  parts
    .map(({ paths, state, blocked }) =>
      JSON.stringify([paths.map((path) => path.join("/")).toSorted(), state, blocked ?? ""]),
    )
    .toSorted();

describe.each([...seeds(36), 60, 93])("one part at a time, seed %i", FUZZ, (seed) => {
  it("does what the list of parts says, leaves nothing broken, and comes back", () => {
    seedIds(seed);
    const random = randomFrom(seed);
    let store = openUnlocked();
    if (random.chance(0.5)) store.setTidying({ emptyTracks: true });
    for (let step = 0; step < 140; step++) {
      const where = `seed ${seed} step ${step}`;
      expect(partialClips(store.getState()), where).toEqual([]);
      const roll = random.int(100);
      if (roll < 50) {
        work(store, random, roll < 12 ? USER : roll < 32 ? A : B);
        continue;
      }
      if (roll < 54) {
        folder(store, random, folderBatch(`f${step}`));
        continue;
      }
      if (roll < 58) {
        store.undoLatest([USER, A, B]);
        continue;
      }
      if (roll < 61) {
        const origin = random.pick([A, B]) as Origin;
        if (random.chance(0.5)) store.undoOrigin(origin);
        else store.redoOrigin(origin);
        continue;
      }
      if (roll < 65) {
        const before = [A, B].map((origin) => summary(store.partsOf(origin)));
        const records = store.loggedOrigins.map((origin) => store.saveUndo(origin));
        const { store: again } = ProjectStore.fromUpdates([store.encodeState()]);
        if (!again) throw new Error("did not open again");
        again.setTidying(store.tidying);
        again.restoreUndo(JSON.parse(JSON.stringify(records)) as unknown[]);
        store = again;
        expect(
          [A, B].map((origin) => summary(store.partsOf(origin))),
          where,
        ).toEqual(before);
        continue;
      }
      const origin = random.pick([A, B]) as Origin;
      const parts = store.partsOf(origin);
      const part = random.pick(parts);
      if (!part) continue;
      const about = `${where} ${origin} ${part.state} ${JSON.stringify(part)}`;
      const before = store.getState();
      const go = (undo: boolean, which: readonly (readonly string[])[]): PartUndoResult =>
        undo ? store.undoOriginPart(origin, which) : store.redoOriginPart(origin, which);
      const isUndo = part.state === "done";
      // Exactly these places: a path also stands for what is below it, which are other parts.
      const result = go(isUndo, part.paths);
      if (part.blocked) {
        // What is below its paths can go while it stays.
        if (!result.ok) {
          expect(store.getState(), about).toBe(before);
          expect(summary(store.partsOf(origin)), about).toEqual(summary(parts));
          counts[part.blocked] += 1;
        } else if (result.kept.length === 0) {
          // Or another part wrote at the very same place, and it can go together with that one.
          const shares = (other: UndoPart) =>
            other !== part &&
            other.state === part.state &&
            other.paths.some((path) => part.paths.some((mine) => startsWith(path, mine)));
          expect(parts.some(shares), about).toBe(true);
        }
        if (!result.ok) continue;
      } else {
        expect(result.ok, `${about} ${JSON.stringify(result)}`).toBe(true);
      }
      if (!result.ok) continue;
      counts.taken += 1;
      if (result.along.length > 0) counts.along += 1;
      expect(noneMore(overlapsIn(store.getState()), overlapsIn(before)), about).toEqual([]);
      const long = noneMore(overfull(store.getState(), before), overfull(before, before));
      expect(long, about).toEqual([]);
      expect(noneMore(broken(store.getState()), broken(before)), about).toEqual([]);
      if (result.kept.length > 0 || random.chance(0.4)) continue;
      const back = isUndo ? store.redoLatest([origin]) : store.undoLatest([origin]);
      // Only a project that had clips in each other's way or past its end has no way back to that.
      const isSound = overlapsIn(before).size === 0 && !isShort(before);
      if (isSound) expect(back.ok, `${about} back ${JSON.stringify(back)}`).toBe(true);
      if (back.ok) {
        expect(store.getState(), about).toEqual(before);
        counts.returned += 1;
      }
    }
  });

  it("comes to where the task began, in whatever order its parts go", () => {
    seedIds(seed + 100);
    const random = randomFrom(seed + 100);
    const store = openUnlocked();
    if (random.chance(0.5)) store.setTidying({ emptyTracks: true });
    const start = store.getState();
    for (let step = 0; step < 14; step++) work(store, random, A);
    const end = store.getState();
    for (const [undo, target] of [
      [true, start],
      [false, end],
      [true, start],
    ] as const) {
      for (;;) {
        const open = store
          .partsOf(A)
          .filter(({ state, blocked }) => state === (undo ? "done" : "undone") && !blocked);
        const part = random.pick(open);
        if (!part) break;
        const which = part.paths;
        const result = undo ? store.undoOriginPart(A, which) : store.redoOriginPart(A, which);
        expect(result.ok, `seed ${seed} ${JSON.stringify([which, result])}`).toBe(true);
        counts.alone += 1;
      }
      const left = store.partsOf(A).filter(({ state }) => state === (undo ? "done" : "undone"));
      expect(left, `seed ${seed}`).toEqual([]);
      expect(store.getState(), `seed ${seed}`).toEqual(target);
    }
  });
});
