import {
  RepositoryRefused,
  type MoveChoice,
  type MovePlan,
  type MoveStatus,
  type MovedCopyCheck,
  type MovesOverview,
  type RepositoryAccess,
  type RepositoryCheck,
  type RepositoryLink,
  type RepositoryMoves,
} from "@animaquill/host";
import type { TFunction } from "i18next";
import { describe, expect, it, vi } from "vitest";
import { cardMoveStatus, type ProjectCard } from "../start/cards.ts";
import { TestTime } from "./cloud-support.ts";
import { MoveManyFlow } from "./move-many.ts";
import { MovedCopyFlow } from "./moved-copy.ts";
import { MovesOverviewWatch } from "./moves-overview.ts";
import { TestWindow } from "./repository-support.ts";

/**
 * Moving many projects saved here at once (move-many.ts), taking the copy of before a move away
 * (moved-copy.ts), and following every move for the start page (moves-overview.ts), against a
 * server a test sets up.
 */

const planOf = (lfs: number, bytes: number, blockers: MovePlan["blockers"] = []): MovePlan => ({
  head: "a".repeat(40),
  commits: 12,
  gitBytes: 1_000_000,
  lfs: { count: lfs, bytes, missing: 0, tooLargeHistory: [], tooLargeInUse: [] },
  blockers,
  stale: false,
});

class Server implements RepositoryMoves {
  overviewSaid: MovesOverview = { here: [], moves: [], copies: { count: 0, bytes: 0 } };
  plans = new Map<string, MovePlan | Error>();
  /** Names GitHub has already. */
  taken = new Set<string>();
  refuseStart = new Map<string, Error>();
  started: { project: string; choice: MoveChoice; acknowledged: boolean }[] = [];
  copySaid: MovedCopyCheck | Error | undefined;
  removeSaid: Error | undefined;
  overviews = 0;

  async status(): Promise<MoveStatus> {
    return { phase: "none" };
  }
  /** Counting waits for this, as a long history takes a while. */
  gate: Promise<void> = Promise.resolve();
  counted: string[] = [];
  removedWith: string[] = [];
  async plan(project: string): Promise<MoveStatus> {
    await this.gate;
    this.counted.push(project);
    const plan = this.plans.get(project);
    if (plan instanceof Error) throw plan;
    return { phase: "planned", ...(plan && { plan }) };
  }
  async start(project: string, choice: MoveChoice, options: { acknowledged?: boolean } = {}) {
    const refused = this.refuseStart.get(project);
    if (refused) {
      this.refuseStart.delete(project);
      throw refused;
    }
    if ("create" in choice && this.taken.has(choice.create.name))
      throw new RepositoryRefused("nameTaken");
    if ("create" in choice) this.taken.add(choice.create.name);
    this.started.push({ project, choice, acknowledged: options.acknowledged === true });
    return { phase: "pushing" } as MoveStatus;
  }
  async pause(): Promise<MoveStatus> {
    return { phase: "paused" };
  }
  async resume(): Promise<MoveStatus> {
    return { phase: "pushing" };
  }
  async cancel(): Promise<MoveStatus> {
    return { phase: "cancelled" };
  }
  async overview(): Promise<MovesOverview> {
    this.overviews += 1;
    return this.overviewSaid;
  }
  async copy(): Promise<MovedCopyCheck> {
    if (this.copySaid instanceof Error) throw this.copySaid;
    return this.copySaid!;
  }
  async removeCopy(_project: string, confirm: string) {
    this.removedWith.push(confirm);
    if (this.removeSaid) throw this.removeSaid;
    return { bytes: 6_000_000, removedAt: 1 };
  }
}

const accessOf = (server: Server): RepositoryAccess =>
  ({
    async check(choice: RepositoryLink): Promise<RepositoryCheck> {
      return "create" in choice && server.taken.has(choice.create.name)
        ? { ok: false, reason: "nameTaken" }
        : { ok: true };
    },
  }) as unknown as RepositoryAccess;

const project = (id: string, name: string, more: Partial<MovesOverview["here"][number]> = {}) => ({
  id,
  name,
  archives: 3,
  lfs: { count: 0, bytes: 0 },
  blockers: [],
  ...more,
});

const flowOf = (server: Server, acknowledged = false) =>
  new MoveManyFlow({
    moves: server,
    access: accessOf(server),
    acknowledged: () => acknowledged,
    now: () => new Date(2026, 10, 29).getTime(),
  });

describe("moving many at once", () => {
  it("lists every project, chosen unless kept back, named after it, a name twice or taken getting -2", async () => {
    const server = new Server();
    server.overviewSaid = {
      here: [
        project("a", "Trailer"),
        project("b", "Trailer"),
        project("c", "Teaser", { lfs: { count: 2, bytes: 5_000_000 } }),
        project("d", "Paused", { blockers: [{ code: "archivePaused" }] }),
        project("e", "Workflows"),
      ],
      moves: [],
      copies: { count: 0, bytes: 0 },
    };
    server.taken.add("teaser");
    server.plans.set("a", planOf(0, 0));
    server.plans.set("b", planOf(0, 0));
    server.plans.set("c", planOf(2, 5_000_000));
    server.plans.set(
      "e",
      planOf(0, 0, [{ code: "workflows", paths: [".github/workflows/ci.yml"] }]),
    );
    const flow = flowOf(server);
    await flow.open();
    const rows = flow.getSnapshot().rows;
    expect(rows.map((row) => [row.id, row.repo, row.selected])).toEqual([
      ["a", "trailer", true],
      ["b", "trailer-2", true],
      ["c", "teaser-2", true],
      ["d", "paused", false],
      ["e", "workflows", false],
    ]);
    expect(rows.find((row) => row.id === "e")?.blockers).toEqual([
      { code: "workflows", paths: [".github/workflows/ci.yml"] },
    ]);
    // Only what is chosen and not kept back is counted.
    expect(rows.map((row) => row.counting)).toEqual([
      "counted",
      "counted",
      "counted",
      "waiting",
      "counted",
    ]);
    // Large files that cost on GitHub: the account says it knows first.
    expect(flow.totals).toEqual({ count: 3, lfsBytes: 5_000_000, bytes: 8_000_000 });
    expect(flow.getSnapshot().asksKnows).toBe(true);
    expect(flow.canStart).toBe(false);
    flow.setKnows(true);
    expect(flow.canStart).toBe(true);
    // Kept back ones cannot be chosen, not even with all.
    flow.setAll(false);
    flow.setAll(true);
    expect(flow.chosen.map((row) => row.id)).toEqual(["a", "b", "c"]);
    flow.toggle("d", true);
    expect(flow.chosen.map((row) => row.id)).toEqual(["a", "b", "c"]);

    expect(await flow.start()).toBe(3);
    expect(server.started.map((each) => [each.project, each.choice, each.acknowledged])).toEqual([
      ["a", { create: { name: "trailer" } }, true],
      ["b", { create: { name: "trailer-2" } }, true],
      ["c", { create: { name: "teaser-2" } }, true],
    ]);
    expect(flow.getSnapshot().stage).toBe("done");
  });

  it("one turned away keeps none of the others back, and says why where it is", async () => {
    const server = new Server();
    server.overviewSaid = {
      here: [project("a", "One"), project("b", "Two"), project("c", "Three")],
      moves: [],
      copies: { count: 0, bytes: 0 },
    };
    for (const id of ["a", "b", "c"]) server.plans.set(id, planOf(0, 0));
    server.refuseStart.set(
      "b",
      new RepositoryRefused("blocked", { blockers: [{ code: "merging" }] }),
    );
    // Taken on GitHub only once it starts: the next name, without asking people.
    const flow = flowOf(server, true);
    await flow.open();
    server.taken.add("three");
    expect(await flow.start()).toBe(2);
    const rows = flow.getSnapshot().rows;
    expect(rows.map((row) => [row.id, row.outcome, row.repo])).toEqual([
      ["a", "started", "one"],
      ["b", "blocked", "two"],
      ["c", "started", "three-2"],
    ]);
    expect(rows[1]?.blockers).toEqual([{ code: "merging" }]);
    expect(flow.getSnapshot().stage).toBe("done");
  });

  it("a name people typed is theirs: taken, it says so and waits for them", async () => {
    const server = new Server();
    server.overviewSaid = {
      here: [project("a", "One"), project("b", "Two")],
      moves: [],
      copies: { count: 0, bytes: 0 },
    };
    server.plans.set("a", planOf(0, 0));
    server.plans.set("b", planOf(0, 0));
    const flow = flowOf(server, true);
    await flow.open();
    // A name people typed is theirs: the other row, named by the editor, takes the next one.
    flow.rename("b", "one");
    expect(flow.getSnapshot().rows.map((row) => [row.repo, row.nameProblem])).toEqual([
      ["one-2", undefined],
      ["one", undefined],
    ]);
    // Typed the same twice: the second says with which row.
    flow.rename("a", "same");
    flow.rename("b", "same");
    expect(flow.getSnapshot().rows[1]).toMatchObject({ nameProblem: "duplicate", sameAs: "One" });
    expect(flow.canStart).toBe(false);
    // Left out, it holds no name: the other one is fine then.
    flow.toggle("a", false);
    expect(flow.getSnapshot().rows[1]?.nameProblem).toBeUndefined();
    flow.toggle("a", true);
    flow.rename("a", "one");
    flow.rename("b", "my two");
    expect(flow.getSnapshot().rows[1]?.nameProblem).toBe("characters");
    flow.rename("b", "mine");
    server.taken.add("mine");
    expect(await flow.start()).toBe(1);
    expect(flow.getSnapshot().rows[1]).toMatchObject({
      outcome: "nameTaken",
      nameProblem: "nameTaken",
    });
    expect(flow.getSnapshot().stage).toBe("ready");
    flow.rename("b", "mine-two");
    expect(await flow.start()).toBe(1);
    expect(server.started.map((each) => each.project)).toEqual(["a", "b"]);
  });
});

describe("names and counting follow what is chosen", () => {
  it("one left out holds no name, and is counted only once chosen", async () => {
    const server = new Server();
    server.overviewSaid = {
      here: [project("a", "Trailer"), project("b", "Trailer"), project("c", "Trailer")],
      moves: [],
      copies: { count: 0, bytes: 0 },
    };
    for (const id of ["a", "b", "c"]) server.plans.set(id, planOf(0, 0));
    let release = () => {};
    server.gate = new Promise((done) => (release = done));
    const flow = flowOf(server, true);
    const opening = flow.open();
    await vi.waitFor(() => expect(flow.getSnapshot().stage).toBe("ready"));
    expect(flow.getSnapshot().rows.map((row) => row.repo)).toEqual([
      "trailer",
      "trailer-2",
      "trailer-3",
    ]);
    // The one counted now goes on; the last one, left out, is not counted, and holds no name.
    flow.toggle("c", false);
    flow.toggle("b", false);
    expect(flow.getSnapshot().rows.map((row) => row.repo)).toEqual([
      "trailer",
      "trailer",
      "trailer",
    ]);
    flow.toggle("b", true);
    expect(flow.getSnapshot().rows.map((row) => row.repo)).toEqual([
      "trailer",
      "trailer-2",
      "trailer",
    ]);
    expect(flow.counting).toEqual({ done: 0, of: 2 });
    expect(flow.canStart).toBe(false);
    release();
    await opening;
    expect(server.counted).toEqual(["a", "b"]);
    expect(flow.counting).toEqual({ done: 2, of: 2 });
    flow.toggle("c", true);
    await vi.waitFor(() => expect(server.counted).toEqual(["a", "b", "c"]));
    expect(flow.getSnapshot().rows.map((row) => row.repo)).toEqual([
      "trailer",
      "trailer-2",
      "trailer-3",
    ]);
  });
});

describe("the copy of before a move", () => {
  const check: MovedCopyCheck = {
    dir: "repos/p.git",
    path: "/data/repos/p.git",
    bytes: 6_000_000,
    checkedAt: 1,
    problems: [],
    files: [{ oid: "o".repeat(64), size: 3_000_000_000, path: "media/end.mov", state: "tooLarge" }],
    filesCount: 1,
    filesBytes: 3_000_000_000,
    refs: [],
    confirm: "c".repeat(64),
    target: { fullName: "ada/p", url: "https://github.com/ada/p" },
  };

  it("looks first, then takes it away", async () => {
    const server = new Server();
    server.copySaid = check;
    const flow = new MovedCopyFlow({ moves: server, project: "p" });
    expect(flow.canRemove).toBe(false);
    await flow.check();
    expect(flow.getSnapshot()).toMatchObject({ stage: "ready", check });
    expect(flow.canRemove).toBe(true);
    expect(await flow.remove()).toBe(6_000_000);
    expect(flow.getSnapshot().stage).toBe("removed");
    // With what people saw.
    expect(server.removedWith).toEqual(["c".repeat(64)]);
  });

  it("what the server finds as it takes it away keeps it, and says why", async () => {
    const server = new Server();
    server.copySaid = check;
    server.removeSaid = new RepositoryRefused("copyKept", {
      copy: {
        problems: [{ code: "pushedHere" }],
        files: [],
        filesCount: 0,
        filesBytes: 0,
        refs: [],
        confirm: "d".repeat(64),
      },
    });
    const flow = new MovedCopyFlow({ moves: server, project: "p" });
    await flow.check();
    expect(await flow.remove()).toBeUndefined();
    expect(flow.getSnapshot().check?.problems).toEqual([{ code: "pushedHere" }]);
    expect(flow.canRemove).toBe(false);
  });

  it("another list than people saw: shown again, to look at before it goes", async () => {
    const server = new Server();
    server.copySaid = check;
    const now = {
      problems: [],
      files: [...check.files, { oid: "n".repeat(64), size: 10, state: "notMoved" }],
      filesCount: 2,
      filesBytes: 3_000_000_010,
      refs: [{ name: "refs/heads/side", sha: "s".repeat(40) }],
      confirm: "e".repeat(64),
    };
    server.removeSaid = new RepositoryRefused("copyChanged", { copy: now });
    const flow = new MovedCopyFlow({ moves: server, project: "p" });
    await flow.check();
    expect(await flow.remove()).toBeUndefined();
    expect(flow.getSnapshot()).toMatchObject({
      stage: "ready",
      failure: "copyChanged",
      check: { filesCount: 2, confirm: "e".repeat(64), refs: now.refs },
    });
    // Taken away with the list it shows now.
    server.removeSaid = undefined;
    expect(await flow.remove()).toBe(6_000_000);
    expect(server.removedWith).toEqual(["c".repeat(64), "e".repeat(64)]);
  });

  it("found kept, there is nothing to take away", async () => {
    const server = new Server();
    server.copySaid = { ...check, problems: [{ code: "notOnGitHub" }] };
    const flow = new MovedCopyFlow({ moves: server, project: "p" });
    await flow.check();
    expect(flow.canRemove).toBe(false);
    expect(await flow.remove()).toBeUndefined();
    server.copySaid = new RepositoryRefused("unavailable");
    await flow.check();
    expect(flow.getSnapshot()).toMatchObject({ stage: "failed", failure: "unavailable" });
  });
});

describe("every move, for the start page", () => {
  it("asked often while one goes, seldom while they wait for people, not at all once none moves", async () => {
    const time = new TestTime();
    const window = new TestWindow(time);
    const server = new Server();
    server.overviewSaid = {
      here: [],
      moves: [{ id: "p", name: "P", phase: "uploading", percent: 37 }],
      copies: { count: 0, bytes: 0 },
    };
    const watch = new MovesOverviewWatch({ moves: server, environment: window });
    const stop = watch.look();
    await time.advance(0);
    expect(watch.getSnapshot().byProject.get("p")?.percent).toBe(37);
    await time.advance(4000);
    expect(server.overviews).toBe(2);
    server.overviewSaid = {
      ...server.overviewSaid,
      moves: [{ id: "p", name: "P", phase: "stopped", reason: "githubQuota" }],
    };
    await time.advance(4000);
    expect(server.overviews).toBe(3);
    await time.advance(30_000);
    expect(server.overviews).toBe(3);
    await time.advance(30_000);
    expect(server.overviews).toBe(4);
    server.overviewSaid = { ...server.overviewSaid, moves: [] };
    await time.advance(60_000);
    expect(server.overviews).toBe(5);
    await time.advance(600_000);
    expect(server.overviews).toBe(5);
    stop();
    watch.close();
  });

  it("a card says how far, or that it stopped and why", () => {
    const t = ((key: string, options?: Record<string, unknown>) =>
      `${key}${options ? JSON.stringify(options) : ""}`) as unknown as TFunction;
    const card = {
      id: "cloud:p",
      kind: "cloudRemote",
      name: "P",
      project: "p",
      source: { kind: "cloud", row: { id: "p", repository: { place: "local" } } },
    } as unknown as ProjectCard;
    const going = cardMoveStatus(card, { id: "p", name: "P", phase: "uploading", percent: 37 }, t);
    expect(going).toMatchObject({ tone: "plain", move: { percent: 37, state: "going" } });
    expect(going?.text).toContain("move.bar.going");
    const stopped = cardMoveStatus(
      card,
      { id: "p", name: "P", phase: "stopped", reason: "githubQuota", percent: 40 },
      t,
    );
    expect(stopped).toMatchObject({ tone: "warning", move: { state: "stopped" } });
    expect(stopped?.hint).toContain("move.stopped.githubQuota");
    expect(cardMoveStatus(card, undefined, t)).toBeUndefined();
    // Waiting its turn: not "0%".
    const queued = cardMoveStatus(card, { id: "p", name: "P", phase: "pushing", queued: 2 }, t);
    expect(queued).toMatchObject({
      text: 'move.card.queued{"count":2}',
      move: { state: "queued" },
    });
  });
});
