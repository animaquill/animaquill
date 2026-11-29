import {
  RepositoryRefused,
  type MoveChoice,
  type MovePlan,
  type MoveStatus,
  type RepositoryMoves,
  type RepositoryStatus,
} from "@animaquill/host";
import { afterEach, describe, expect, it } from "vitest";
import { TestTime } from "./cloud-support.ts";
import { MoveFlow, MoveWatch, archiveBlockers, moveBytes } from "./move.ts";
import type { TFunction } from "i18next";
import { fileNamerOf, leftText, moveLiveText, movePercent } from "./move-text.ts";
import { RepositoryPicker } from "./repository-picker.ts";
import { FakeRepositories, TestWindow } from "./repository-support.ts";

const SECOND = 1000;

const PLAN: MovePlan = {
  head: "a".repeat(40),
  commits: 326,
  gitBytes: 48_000_000,
  lfs: { count: 37, bytes: 6_200_000_000, missing: 0, tooLargeHistory: [], tooLargeInUse: [] },
  blockers: [],
  stale: false,
};

const going = (more: Partial<MoveStatus> = {}): MoveStatus => ({
  phase: "uploading",
  plan: PLAN,
  progress: {
    pushed: true,
    gitBytes: PLAN.gitBytes,
    lfs: {
      count: 37,
      bytes: PLAN.lfs.bytes,
      done: 12,
      doneBytes: 2_100_000_000,
      missing: 0,
      bad: 0,
    },
  },
  percent: 37,
  target: { fullName: "ada/my-trailer", url: "https://github.com/ada/my-trailer" },
  ...more,
});

/** The server's side of moves, as a test sets it: what it says, and what it was asked. */
class FakeMoves implements RepositoryMoves {
  now: MoveStatus = { phase: "none" };
  planned: MoveStatus = { phase: "planned", plan: PLAN };
  readonly calls: string[] = [];
  readonly started: { choice: MoveChoice; acknowledged: boolean }[] = [];
  refuse: { start?: Error | undefined; plan?: Error | undefined; cancel?: Error | undefined } = {};
  /** `plan` waits for this, as counting a long history takes a while. */
  counted: Promise<void> = Promise.resolve();

  async status(project: string) {
    this.calls.push(`status ${project}`);
    return this.now;
  }
  async plan(project: string) {
    this.calls.push(`plan ${project}`);
    await this.counted;
    const refused = this.refuse.plan;
    this.refuse.plan = undefined;
    if (refused) throw refused;
    return this.planned;
  }
  async start(project: string, choice: MoveChoice, options: { acknowledged?: boolean } = {}) {
    this.calls.push(`start ${project}`);
    const refused = this.refuse.start;
    this.refuse.start = undefined;
    if (refused) throw refused;
    this.started.push({ choice, acknowledged: options.acknowledged === true });
    this.now = going({ phase: "pushing", percent: 0 });
    return this.now;
  }
  async pause(project: string) {
    this.calls.push(`pause ${project}`);
    this.now = { ...this.now, phase: "paused" };
    return this.now;
  }
  async resume(project: string) {
    this.calls.push(`resume ${project}`);
    this.now = { ...this.now, phase: "pushing" };
    return this.now;
  }
  async cancel(project: string) {
    this.calls.push(`cancel ${project}`);
    const refused = this.refuse.cancel;
    this.refuse.cancel = undefined;
    if (refused) throw refused;
    this.now = { ...this.now, phase: "cancelled" };
    return this.now;
  }
}

const flows: MoveFlow[] = [];
const watches: MoveWatch[] = [];
afterEach(() => {
  for (const flow of flows.splice(0)) flow.close();
  for (const watch of watches.splice(0)) watch.close();
});

function flowOf(
  more: { archive?: RepositoryStatus; acknowledged?: boolean; replacing?: boolean } = {},
) {
  const repositories = new FakeRepositories();
  const moves = new FakeMoves();
  const picker = new RepositoryPicker({
    access: repositories,
    project: "p1",
    name: "my-trailer",
    owner: "ada",
  });
  const flow = new MoveFlow({
    moves,
    project: "p1",
    picker,
    acknowledged: () => more.acknowledged === true,
    ...(more.archive && { archive: more.archive }),
    ...(more.replacing && { replacing: true }),
  });
  flows.push(flow);
  return { flow, moves, picker, repositories };
}

describe("MoveFlow", () => {
  it("counts as it opens: nothing to start until the numbers are there", async () => {
    const { flow, moves } = flowOf({ acknowledged: true });
    let counted = () => {};
    moves.counted = new Promise((done) => (counted = done));
    const counting = flow.count();
    expect(flow.getSnapshot()).toMatchObject({ stage: "counting", blockers: [] });
    expect(flow.canStart).toBe(false);
    counted();
    await counting;
    expect(flow.getSnapshot().stage).toBe("ready");
    expect(flow.getSnapshot().status?.plan).toMatchObject({ commits: 326, gitBytes: 48_000_000 });
    expect(flow.canStart).toBe(true);
    expect(moves.calls).toEqual(["plan p1"]);
  });

  it("asks people to say they know what large files cost, once for the account", async () => {
    const { flow, moves } = flowOf();
    await flow.count();
    expect(flow.getSnapshot().asksKnows).toBe(true);
    expect(flow.canStart).toBe(false);
    flow.setKnows(true);
    expect(flow.canStart).toBe(true);
    expect(await flow.start()).toMatchObject({ phase: "pushing" });
    expect(moves.started).toEqual([
      { choice: { create: { name: "my-trailer" } }, acknowledged: true },
    ]);

    // Said before: nothing to tick; and nothing to know of without large files.
    const known = flowOf({ acknowledged: true });
    await known.flow.count();
    expect(known.flow.getSnapshot().asksKnows).toBe(false);
    const none = flowOf();
    none.moves.planned = {
      phase: "planned",
      plan: { ...PLAN, lfs: { ...PLAN.lfs, count: 0, bytes: 0 } },
    };
    await none.flow.count();
    expect(none.flow.getSnapshot().asksKnows).toBe(false);
    expect(await none.flow.start()).toBeDefined();
    expect(none.moves.started[0]?.acknowledged).toBe(false);
  });

  it("says what keeps the project back, before anything is tried, and starts nothing", async () => {
    // Archiving paused, as the panel says it.
    const paused = flowOf({
      acknowledged: true,
      archive: { state: "paused", reason: "manifest", archiving: false, head: 3, archivedSeq: 2 },
    });
    expect(paused.flow.getSnapshot().blockers).toEqual([
      { code: "archivePaused", paths: ["manifest"] },
    ]);
    await paused.flow.count();
    expect(paused.flow.canStart).toBe(false);
    expect(await paused.flow.start()).toBeUndefined();
    expect(paused.moves.calls).toEqual(["plan p1"]);

    // What counting found: a file the project uses that GitHub does not take.
    const large = flowOf({ acknowledged: true });
    large.moves.planned = {
      phase: "planned",
      plan: { ...PLAN, blockers: [{ code: "lfsTooLarge", paths: ["assets/片尾.mov"] }] },
    };
    await large.flow.count();
    expect(large.flow.getSnapshot().blockers).toEqual([
      { code: "lfsTooLarge", paths: ["assets/片尾.mov"] },
    ]);
    expect(large.flow.canStart).toBe(false);

    // On its way already, as another window started it.
    const moving = flowOf({ acknowledged: true });
    moving.moves.planned = going();
    await moving.flow.count();
    expect(moving.flow.getSnapshot().blockers).toEqual([{ code: "moving" }]);
  });

  it("merges that wait keep it back, whatever archiving says of them", () => {
    expect(
      archiveBlockers({
        state: "paused",
        reason: "conflicts",
        archiving: false,
        head: 1,
        archivedSeq: 1,
      }),
    ).toEqual([{ code: "merging" }]);
    expect(
      archiveBlockers({ state: "ready", conflicts: 2, archiving: false, head: 1, archivedSeq: 1 }),
    ).toEqual([{ code: "merging" }]);
    expect(archiveBlockers({ state: "ready", archiving: false, head: 1, archivedSeq: 1 })).toEqual(
      [],
    );
  });

  it("shows what the server turned it away for where it is about", async () => {
    const { flow, moves, picker, repositories } = flowOf({ acknowledged: true });
    await flow.count();
    // What counting could not see: the server says as people try.
    moves.refuse.start = new RepositoryRefused("blocked", {
      blockers: [{ code: "workflows", paths: [".github/workflows/ci.yml"] }],
    });
    expect(await flow.start()).toBeUndefined();
    expect(flow.getSnapshot()).toMatchObject({
      stage: "ready",
      blockers: [{ code: "workflows", paths: [".github/workflows/ci.yml"] }],
    });

    // A repository of theirs that has commits: greyed out in the list, with why.
    const second = flowOf({ acknowledged: true });
    second.repositories.repositories = [
      {
        id: 5,
        owner: "ada",
        name: "old",
        fullName: "ada/old",
        private: true,
        pushable: true,
        empty: false,
        archived: false,
        linked: false,
      },
    ];
    second.picker.setMode("existing");
    await second.picker.refresh();
    second.picker.select(5);
    await second.flow.count();
    second.moves.refuse.start = new RepositoryRefused("notEmpty");
    expect(await second.flow.start()).toBeUndefined();
    const [old] = second.picker.getSnapshot().list.repositories;
    expect(second.picker.unusable(old!)).toBe("notEmpty");
    expect(second.picker.getSnapshot().selected).toBeUndefined();
    expect(second.flow.getSnapshot().failure).toBeUndefined();

    // A name that is taken by now is the picker's to say, at the name.
    void repositories;
    void picker;
    const third = flowOf({ acknowledged: true });
    await third.flow.count();
    third.moves.refuse.start = new RepositoryRefused("nameTaken");
    expect(await third.flow.start()).toBeUndefined();
    expect(third.picker.getSnapshot().failure).toBe("nameTaken");

    // Without large files people said they know of, as another window took that back.
    const fourth = flowOf({ acknowledged: true });
    await fourth.flow.count();
    fourth.moves.refuse.start = new RepositoryRefused("notAcknowledged");
    expect(await fourth.flow.start()).toBeUndefined();
    expect(fourth.flow.getSnapshot()).toMatchObject({ asksKnows: true, knows: false });
    expect(fourth.flow.canStart).toBe(false);
  });

  it("says counting failed, and counts again", async () => {
    const { flow, moves } = flowOf({ acknowledged: true });
    moves.refuse.plan = new RepositoryRefused("localBroken");
    await flow.count();
    expect(flow.getSnapshot()).toMatchObject({ stage: "failed", failure: "localBroken" });
    expect(flow.canStart).toBe(false);
    await flow.count();
    expect(flow.getSnapshot().stage).toBe("ready");
  });

  it("in place of a move that stopped: that one goes first, the new one starts", async () => {
    const { flow, moves } = flowOf({ acknowledged: true, replacing: true });
    moves.planned = going({ phase: "stopped", reason: "repoTouched" });
    await flow.count();
    expect(flow.getSnapshot().blockers).toEqual([]);
    expect(await flow.start()).toBeDefined();
    expect(moves.calls).toEqual(["plan p1", "cancel p1", "start p1"]);

    // One that ended meanwhile is no reason not to go on.
    const again = flowOf({ acknowledged: true, replacing: true });
    again.moves.refuse.cancel = new RepositoryRefused("notMoving");
    await again.flow.count();
    expect(await again.flow.start()).toBeDefined();
  });
});

function watchOf(onDone?: (status: MoveStatus) => void) {
  const time = new TestTime();
  const window = new TestWindow(time);
  const moves = new FakeMoves();
  const watch = new MoveWatch({
    moves,
    project: "p1",
    environment: window,
    ...(onDone && { onDone }),
  });
  watches.push(watch);
  const asked = () => moves.calls.filter((call) => call.startsWith("status")).length;
  return { time, window, moves, watch, asked };
}

describe("MoveWatch", () => {
  it("asks nothing until something says a move goes, then every 15 seconds, every 3 while people look", async () => {
    const { time, moves, watch, asked } = watchOf();
    await time.advance(60 * SECOND);
    expect(asked()).toBe(0);
    // Archiving says it moves.
    moves.now = going();
    watch.heard({ phase: "uploading", percent: 37 });
    await time.advance(0);
    expect(asked()).toBe(1);
    await time.advance(14 * SECOND);
    expect(asked()).toBe(1);
    await time.advance(SECOND);
    expect(asked()).toBe(2);

    const stop = watch.look();
    await time.advance(0);
    expect(asked()).toBe(3);
    await time.advance(3 * SECOND);
    expect(asked()).toBe(4);
    stop();
    await time.advance(3 * SECOND);
    expect(asked()).toBe(4);

    // Over: nothing more.
    moves.now = { ...going(), phase: "cancelled" };
    await time.advance(15 * SECOND);
    const after = asked();
    await time.advance(60 * SECOND);
    expect(asked()).toBe(after);
  });

  it("asks nothing in the back, and once as the window comes back", async () => {
    const { time, window, moves, watch, asked } = watchOf();
    moves.now = going();
    watch.heard({ phase: "uploading" });
    await time.advance(0);
    window.show(false);
    await time.advance(5 * 60 * SECOND);
    expect(asked()).toBe(1);
    window.show(true);
    await time.advance(0);
    expect(asked()).toBe(2);
  });

  it("says how long it still takes once it went for half a minute, and not while it waits", async () => {
    const { time, moves, watch } = watchOf();
    const at = (doneBytes: number, phase = "uploading") =>
      going({
        phase,
        progress: {
          pushed: true,
          gitBytes: PLAN.gitBytes,
          lfs: { count: 37, bytes: 6_200_000_000, done: 1, doneBytes, missing: 0, bad: 0 },
        },
      });
    // What it says as it is asked, every 15 seconds, follows the bytes.
    moves.now = at(1_000_000_000);
    watch.take(moves.now);
    expect(watch.getSnapshot().leftMs).toBeUndefined();
    moves.now = at(1_150_000_000);
    await time.advance(15 * SECOND);
    expect(watch.status).toBe(moves.now);
    expect(watch.getSnapshot().leftMs).toBeUndefined();
    await time.advance(15 * SECOND);
    // As it was asked at half a minute: 150 MB in 30 seconds, 5 MB a second. Then 300 MB in 30
    // seconds, 10 MB a second, which moves the guess only part of the way: 6.5 MB a second.
    moves.now = at(1_300_000_000);
    watch.take(moves.now);
    const total = moveBytes(moves.now)!;
    expect(watch.getSnapshot().leftMs).toBeCloseTo(
      ((total.total - total.done) / 6_500_000) * 1000,
      -3,
    );
    // GitHub away: no guess.
    watch.take(at(1_300_000_000, "waiting"));
    expect(watch.getSnapshot().leftMs).toBeUndefined();
  });

  it("hears once that it is done, only where it saw it go", async () => {
    const done: MoveStatus[] = [];
    const { watch } = watchOf((status) => done.push(status));
    // Done long ago, as a page opens: no news.
    watch.take({ phase: "done", target: { fullName: "ada/x", url: "" } });
    expect(done).toEqual([]);
    watch.take(going());
    watch.take({ phase: "done", percent: 100, target: { fullName: "ada/x", url: "" } });
    watch.take({ phase: "done", percent: 100, target: { fullName: "ada/x", url: "" } });
    expect(done.map((each) => each.phase)).toEqual(["done"]);
  });

  it("pauses, goes on and cancels as people ask, one at a time", async () => {
    const { moves, watch } = watchOf();
    moves.now = going();
    const pausing = watch.pause();
    expect(watch.getSnapshot().asking).toBe("pause");
    expect(await pausing).toEqual({ kind: "done" });
    expect(watch.getSnapshot()).toMatchObject({ asking: undefined, status: { phase: "paused" } });
    await watch.resume();
    expect(watch.status?.phase).toBe("pushing");
    moves.refuse.cancel = new RepositoryRefused("switched");
    expect(await watch.cancel()).toEqual({ kind: "refused", code: "switched" });
    expect(await watch.cancel()).toEqual({ kind: "done" });
    expect(watch.status?.phase).toBe("cancelled");
  });
});

describe("what the project calls a large file of a move", () => {
  it("is the asset whose file it is, by its name; else its name in the history", () => {
    const oid = "ab".repeat(32);
    const namer = fileNamerOf({
      a1: { name: "片尾", path: "media/end.mov", hash: `sha256-${oid}` },
      a2: { path: "media/other.mov", hash: `sha256-${"cd".repeat(32)}` },
    });
    expect(namer({ oid, size: 1, path: "media/end.mov" })).toEqual({ name: "片尾", asset: "a1" });
    expect(namer({ oid: "ef".repeat(32), size: 1, path: "media/旧.mov" })).toEqual({
      name: "旧.mov",
    });
  });
});

describe("how a move is said", () => {
  const t = ((key: string, options?: { count?: number }) =>
    options?.count === undefined ? key : `${key}:${options.count}`) as unknown as TFunction;
  it("says how long it still takes coarsely: by the minute under ten, by five under the hour", () => {
    const minute = 60_000;
    expect(leftText(30_000, t)).toBe("move.left.underMinute");
    expect(leftText(7 * minute, t)).toBe("move.left.minutes:7");
    expect(leftText(18 * minute, t)).toBe("move.left.minutes:20");
    expect(leftText(52 * minute, t)).toBe("move.left.minutes:50");
    expect(leftText(58 * minute, t)).toBe("move.left.hours:1");
    expect(leftText(170 * minute, t)).toBe("move.left.hours:3");
  });

  it("goes by the bytes sent of all it sends, and is 100 only once done", () => {
    expect(movePercent({ ...going(), phase: "uploading" })).toBe(34);
    expect(movePercent({ phase: "done" })).toBe(100);
    const all = going({
      progress: {
        ...going().progress!,
        lfs: { ...going().progress!.lfs, doneBytes: PLAN.lfs.bytes },
      },
    });
    expect(movePercent({ ...all, phase: "switching" })).toBe(99);
  });

  it("tells a reader of the page where it is, never how far", () => {
    expect(moveLiveText(going(), t)).toBe("move.live.going");
    expect(moveLiveText(going({ phase: "paused" }), t)).toBe("move.live.paused");
    expect(moveLiveText(going({ phase: "stopped", reason: "githubQuota" }), t)).toBe(
      "move.live.stopped",
    );
    expect(moveLiveText(going({ phase: "waiting", reason: "archivePaused:manifest" }), t)).toBe(
      "move.live.waits",
    );
    expect(moveLiveText({ phase: "done" }, t)).toBe("move.live.done");
    expect(moveLiveText({ phase: "none" }, t)).toBe("");
  });
});
