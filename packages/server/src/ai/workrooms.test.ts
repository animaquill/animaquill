import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { OWNER_ONLY } from "../access.ts";
import { anyHolds, NO_HOLDS } from "../holds.ts";
import { fixedLimits, type LimitKey } from "../limits.ts";
import { aiCalls, aiTasks, aiWorkrooms, projects, users } from "../schema.ts";
import { clock, newProject, quiet, world } from "../test/archive-support.ts";
import { createTestDatabase, TEST_DATABASE, type TestDatabase } from "../test/database.ts";
import { FakeExecutor, type ExecutorCommand } from "../test/fake-executor.ts";
import { platform } from "../test/platform-support.ts";
import { usageFactor, workroomTime } from "./rules.ts";
import { WORKROOM_HOLDS, Workrooms, type TaskView, type WorkroomView } from "./workrooms.ts";

const GIB = 1024 ** 3;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/**
 * The workrooms of cloud AI and their tasks, as the server decides (workrooms.ts): with an executor
 * that only notes what it is told, and a clock of the test's. On a real PostgreSQL. Needs
 * AQ_TEST_DATABASE, see vitest.config.ts.
 */
describe.skipIf(!TEST_DATABASE)("workrooms of cloud AI, on a database", () => {
  let t: TestDatabase;
  beforeAll(async () => {
    t = await createTestDatabase();
  });
  afterAll(async () => {
    await t?.drop();
  });

  /** A person with two projects, and workrooms of theirs with a fake executor. */
  const setUp = async (
    limits: Partial<Record<LimitKey, number | null>> = {
      "ai.workspaces": 1,
      "ai.memory": 4 * GIB,
    },
    scope: "person" | "server" = "person",
  ) => {
    // The sweep, and limits of the whole server, are of every workroom there is: those of the
    // tests before go.
    await t.db.delete(aiWorkrooms);
    const time = clock();
    const w = await world(t.db, time);
    const a = await newProject(w);
    const b = await newProject(w);
    const executor = new FakeExecutor();
    const rooms = new Workrooms({
      db: t.db,
      executor,
      limits: fixedLimits(limits, scope),
      access: OWNER_ONLY,
      log: quiet,
      now: () => time.now,
    });
    const start = async (project: string, tool: "pi" | "claude-code" | "codex" = "pi") => {
      const done = await rooms.startTask(w.userId, { projectId: project, tool, kind: "chat" });
      if ("refused" in done) throw new Error(`refused: ${done.refused}`);
      return done;
    };
    const room = async (id: string) =>
      (await t.db.select().from(aiWorkrooms).where(eq(aiWorkrooms.id, id)))[0]!;
    const task = async (id: string) =>
      (await t.db.select().from(aiTasks).where(eq(aiTasks.id, id)))[0]!;
    const kinds = (commands: ExecutorCommand[]) => commands.map((command) => command.kind);
    return { time, w, a, b, executor, rooms, start, room, task, kinds };
  };

  test("two tasks of one project at the same moment: one workroom, opened once", async () => {
    const { a, executor, rooms, start, w } = await setUp();
    const [one, two] = await Promise.all([start(a.id), start(a.id, "claude-code")]);
    expect(one.workroom.id).toBe(two.workroom.id);
    const all = await t.db.select().from(aiWorkrooms).where(eq(aiWorkrooms.userId, w.userId));
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ state: "opening", memoryMb: 4096, toolsMemoryMb: 2048 });
    const told = executor.take();
    expect(told).toEqual([
      {
        kind: "open",
        room: one.workroom.id,
        launch: {
          room: one.workroom.id,
          userId: w.userId,
          projectId: a.id,
          memoryMb: 4096,
          pageMemoryMb: 2048,
          toolsMemoryMb: 2048,
          grant: expect.stringMatching(/^aqw_[A-Za-z0-9_-]{43}$/),
        },
      },
    ]);
    // Both wait for it, and start as it opens: 512 and 1024 of 2048.
    expect(one.task.state).toBe("queued");
    expect(one.task.reason).toEqual({ kind: "workroom" });
    await executor.hooks.opened(one.workroom.id);
    const started = executor.take();
    expect(started.map((command) => command.kind)).toEqual(["startTask", "startTask"]);
    expect(started.map((command) => (command as { task: string }).task).toSorted()).toEqual(
      [one.task.id, two.task.id].toSorted(),
    );
    const listed = await rooms.tasksOf(w.userId, a.id);
    expect(listed.map((each: TaskView) => each.state)).toEqual(["starting", "starting"]);
    // Said again, nothing happens again.
    await executor.hooks.opened(one.workroom.id);
    expect(executor.take()).toEqual([]);
  });

  test("tasks in a workroom take its memory for tools in turn: one that does not fit waits", async () => {
    const { a, executor, start, task, kinds } = await setUp();
    const first = await start(a.id, "claude-code");
    await executor.hooks.opened(first.workroom.id);
    const second = await start(a.id, "codex");
    expect(second.task.state).toBe("starting");
    // 1024 + 1024 of 2048: the third waits, in the project, not for another workroom.
    const third = await start(a.id, "pi");
    expect(third.task.state).toBe("queued");
    expect(third.task.reason).toEqual({ kind: "memory" });
    expect(third.workroom.id).toBe(first.workroom.id);
    expect(kinds(executor.take())).toEqual(["open", "startTask", "startTask"]);
    // One ends: the third starts.
    await executor.hooks.taskStarted(first.task.id);
    await executor.hooks.taskEnded(first.task.id, { kind: "executor", detail: "done" });
    expect(executor.take()).toEqual([
      expect.objectContaining({ kind: "startTask", task: third.task.id }),
    ]);
    expect((await task(third.task.id)).state).toBe("starting");
    expect((await task(first.task.id)).state).toBe("ended");
  });

  test("closes 10 minutes after its last task ended; a task meanwhile has it at once", async () => {
    const { a, executor, rooms, start, room, time, kinds, w } = await setUp();
    const first = await start(a.id);
    const id = first.workroom.id;
    await executor.hooks.opened(id);
    await executor.hooks.taskStarted(first.task.id);
    executor.take();
    time.later(30 * MINUTE);
    await executor.hooks.taskEnded(first.task.id, { kind: "executor", detail: "done" });
    expect((await room(id)).idleSince).toEqual(time.now);
    // Nine minutes on, still open; a new task takes it as it is.
    time.later(9 * MINUTE);
    await rooms.sweep();
    expect((await room(id)).state).toBe("open");
    const second = await start(a.id);
    expect(second.workroom.id).toBe(id);
    expect(second.task.state).toBe("starting");
    expect(kinds(executor.take())).toEqual(["startTask"]);
    expect((await room(id)).idleSince).toBeNull();
    // It waits for the person between turns: that counts as active, nothing closes.
    await executor.hooks.taskStarted(second.task.id);
    await executor.hooks.turn(second.task.id, "began");
    await executor.hooks.turn(second.task.id, "ended");
    time.later(60 * MINUTE);
    await rooms.sweep();
    expect((await room(id)).state).toBe("open");
    // It ends: 10 minutes later the workroom closes.
    await executor.hooks.taskEnded(second.task.id, { kind: "executor", detail: "done" });
    time.later(10 * MINUTE - 1000);
    await rooms.sweep();
    expect((await room(id)).state).toBe("open");
    expect(executor.take()).toEqual([]);
    time.later(1000);
    expect(await rooms.sweep()).toMatchObject({ closed: 1 });
    expect(await room(id)).toMatchObject({ state: "closing", reason: { kind: "idle" } });
    expect(executor.take()).toEqual([{ kind: "close", room: id }]);
    await executor.hooks.closed(id);
    expect(await room(id)).toMatchObject({ state: "closed", closedAt: time.now, grantHash: null });
    // Its time: 1 h 49 min open, counted twice for 4 GB.
    const [view] = (await rooms.workroomsOf(w.userId)) as WorkroomView[];
    expect(view!.time).toEqual({ seconds: 109 * 60, factor: 2, chargedSeconds: 2 * 109 * 60 });
    // The next task opens a new one.
    const third = await start(a.id);
    expect(third.workroom.id).not.toBe(id);
    expect(kinds(executor.take())).toEqual(["open"]);
  });

  test("open a day: new tasks wait, and once the tasks in it ended it closes and opens again for them", async () => {
    const { a, executor, rooms, start, room, task, time, kinds } = await setUp();
    const first = await start(a.id);
    const id = first.workroom.id;
    await executor.hooks.opened(id);
    await executor.hooks.taskStarted(first.task.id);
    executor.take();
    time.later(24 * HOUR);
    const later = await start(a.id);
    expect(later.task).toMatchObject({ state: "queued", reason: { kind: "reopen" } });
    expect(later.workroom.id).toBe(id);
    expect(executor.take()).toEqual([]);
    await rooms.sweep();
    expect((await room(id)).state).toBe("open");
    // The one in it ends: the workroom closes at once, and a new one opens for the one waiting.
    await executor.hooks.taskEnded(first.task.id, { kind: "executor", detail: "done" });
    expect(await room(id)).toMatchObject({ state: "closing", reason: { kind: "age" } });
    expect(executor.take()).toEqual([{ kind: "close", room: id }]);
    // Another that comes meanwhile waits for the next one too.
    const meanwhile = await start(a.id);
    expect(meanwhile.task).toMatchObject({ state: "queued", reason: { kind: "reopen" } });
    await executor.hooks.closed(id);
    expect((await room(id)).state).toBe("closed");
    const moved = await task(later.task.id);
    expect(moved.workroomId).not.toBe(id);
    expect((await task(meanwhile.task.id)).workroomId).toBe(moved.workroomId);
    expect(await room(moved.workroomId)).toMatchObject({ state: "opening" });
    expect(kinds(executor.take())).toEqual(["open"]);
    await executor.hooks.opened(moved.workroomId);
    expect(kinds(executor.take())).toEqual(["startTask", "startTask"]);
    expect((await task(later.task.id)).state).toBe("starting");
  });

  test("a day old and idle: the sweep closes it", async () => {
    const { a, executor, rooms, start, room, time } = await setUp();
    const first = await start(a.id);
    await executor.hooks.opened(first.workroom.id);
    await executor.hooks.taskEnded(first.task.id, { kind: "executor", detail: "done" });
    time.later(24 * HOUR);
    // The idle time is past as well; either way it closes.
    await rooms.sweep();
    expect((await room(first.workroom.id)).state).toBe("closing");
  });

  test("ai.workspaces = 1: another project's workroom waits for the open one, and opens as it closes; the same project's tasks do not wait for it", async () => {
    const { a, b, executor, rooms, start, room, time, kinds } = await setUp();
    const onA = await start(a.id);
    await executor.hooks.opened(onA.workroom.id);
    executor.take();
    const onB = await start(b.id);
    expect(onB.workroom).toMatchObject({
      state: "queued",
      reason: { kind: "other-workroom", workroom: onA.workroom.id, project: a.id },
    });
    expect(onB.task).toMatchObject({ state: "queued", reason: { kind: "workroom" } });
    expect(executor.take()).toEqual([]);
    // Another task of A goes in at once.
    const again = await start(a.id, "claude-code");
    expect(again.task.state).toBe("starting");
    expect(kinds(executor.take())).toEqual(["startTask"]);
    // A's tasks end, it closes after 10 minutes: B opens at once, and its task starts as it is there.
    await executor.hooks.taskEnded(onA.task.id, { kind: "executor", detail: "done" });
    await executor.hooks.taskEnded(again.task.id, { kind: "executor", detail: "done" });
    time.later(10 * MINUTE);
    await rooms.sweep();
    expect(executor.take()).toEqual([{ kind: "close", room: onA.workroom.id }]);
    // Closing still counts: B waits.
    expect((await room(onB.workroom.id)).state).toBe("queued");
    await executor.hooks.closed(onA.workroom.id);
    expect(await room(onB.workroom.id)).toMatchObject({ state: "opening", reason: null });
    expect(executor.take()).toEqual([
      expect.objectContaining({ kind: "open", room: onB.workroom.id }),
    ]);
    await executor.hooks.opened(onB.workroom.id);
    expect(executor.take()).toEqual([
      expect.objectContaining({ kind: "startTask", task: onB.task.id }),
    ]);
  });

  test("the person stops the other workroom: the one waiting opens", async () => {
    const { a, b, executor, rooms, start, room, w } = await setUp();
    const onA = await start(a.id);
    await executor.hooks.opened(onA.workroom.id);
    const onB = await start(b.id);
    executor.take();
    expect(await rooms.closeWorkroom(w.userId, onA.workroom.id)).toBe(true);
    expect(executor.take()).toEqual([{ kind: "close", room: onA.workroom.id }]);
    expect((await rooms.tasksOf(w.userId, a.id))[0]!.state).toBe("ending");
    await executor.hooks.closed(onA.workroom.id);
    expect(await room(onA.workroom.id)).toMatchObject({
      state: "closed",
      reason: { kind: "user" },
    });
    expect((await rooms.tasksOf(w.userId, a.id))[0]).toMatchObject({
      state: "ended",
      reason: { kind: "workroom-closed", why: { kind: "user" } },
    });
    expect((await room(onB.workroom.id)).state).toBe("opening");
  });

  test("with limits of the whole server, another person's workroom is not named", async () => {
    const { a, executor, rooms } = await setUp({ "ai.workspaces": 1 }, "server");
    const mine = await rooms.startTask((await world(t.db)).userId, {
      projectId: a.id,
      tool: "pi",
      kind: "chat",
    });
    // Not theirs.
    expect(mine).toEqual({ refused: "notFound" });
    const other = await world(t.db);
    const theirs = await newProject(other);
    const ownerOfA = (await t.db.select().from(projects).where(eq(projects.id, a.id)))[0]!.ownerId;
    const first = await rooms.startTask(ownerOfA, { projectId: a.id, tool: "pi", kind: "chat" });
    expect("task" in first && first.workroom.state).toBe("opening");
    const second = await rooms.startTask(other.userId, {
      projectId: theirs.id,
      tool: "pi",
      kind: "chat",
    });
    expect("task" in second && second.workroom).toMatchObject({
      state: "queued",
      reason: { kind: "full" },
    });
    expect(executor.take().map((command) => command.kind)).toEqual(["open"]);
  });

  test("the memory of a workroom is ai.memory, page and tools; its time counts as that is 2 GB", async () => {
    expect(usageFactor(4096)).toBe(2);
    expect(usageFactor(1024)).toBe(1);
    const { a, executor, rooms, start, time, w } = await setUp({
      "ai.workspaces": 2,
      "ai.memory": 3 * GIB,
    });
    const one = await start(a.id);
    expect(one.workroom).toMatchObject({ memoryMb: 3072, toolsMemoryMb: 1024 });
    await executor.hooks.opened(one.workroom.id);
    time.later(HOUR);
    const [view] = await rooms.workroomsOf(w.userId);
    expect(view!.time).toEqual({ seconds: 3600, factor: 1.5, chargedSeconds: 5400 });
    expect(
      workroomTime({ memoryMb: 4096, openedAt: new Date(0), closedAt: new Date(HOUR) }, new Date()),
    ).toEqual({ seconds: 3600, factor: 2, chargedSeconds: 7200 });
    // Never opened: no time.
    expect(workroomTime({ memoryMb: 4096, openedAt: null, closedAt: null }, new Date())).toEqual({
      seconds: 0,
      factor: 2,
      chargedSeconds: 0,
    });
  });

  test("what is refused: no room for tools, a task larger than them, no workrooms, too many waiting, a tool not here, a project not theirs, a disabled person", async () => {
    const small = await setUp({ "ai.memory": 2 * GIB });
    expect(
      await small.rooms.startTask(small.w.userId, {
        projectId: small.a.id,
        tool: "pi",
        kind: "chat",
      }),
    ).toEqual({ refused: "tooLarge" });
    const tight = await setUp({ "ai.memory": 2.5 * GIB });
    expect(
      await tight.rooms.startTask(tight.w.userId, {
        projectId: tight.a.id,
        tool: "claude-code",
        kind: "chat",
      }),
    ).toEqual({ refused: "tooLarge" });
    const none = await setUp({ "ai.workspaces": 0 });
    expect(
      await none.rooms.startTask(none.w.userId, { projectId: none.a.id, tool: "pi", kind: "chat" }),
    ).toEqual({ refused: "limit" });
    const { a, b, rooms, w, executor } = await setUp();
    // A tool of another kind, and the probe, which is only for admins and tests.
    expect(
      await rooms.startTask(w.userId, { projectId: a.id, tool: "pi", kind: "terminal" }),
    ).toEqual({ refused: "tool" });
    expect(
      await rooms.startTask(w.userId, { projectId: a.id, tool: "probe", kind: "probe" }),
    ).toEqual({ refused: "tool" });
    expect(
      await rooms.startTask(w.userId, {
        projectId: a.id,
        tool: "probe",
        kind: "probe",
        internal: true,
      }),
    ).toMatchObject({ task: { tool: "probe", memoryMb: 256 } });
    expect(
      await rooms.startTask(w.userId, { projectId: "nothere", tool: "pi", kind: "chat" }),
    ).toEqual({ refused: "notFound" });
    // Ten waiting at most: B's workroom waits, and its tasks with it.
    for (let n = 0; n < 9; n++)
      expect(
        await rooms.startTask(w.userId, { projectId: b.id, tool: "pi", kind: "chat" }),
      ).toHaveProperty("task");
    expect(await rooms.startTask(w.userId, { projectId: b.id, tool: "pi", kind: "chat" })).toEqual({
      refused: "tooMany",
    });
    await t.db.update(users).set({ disabledAt: new Date() }).where(eq(users.id, w.userId));
    expect(await rooms.startTask(w.userId, { projectId: a.id, tool: "pi", kind: "chat" })).toEqual({
      refused: "disabled",
    });
    // The policy of a deployment has its say.
    const policed = new Workrooms({
      db: t.db,
      executor: new FakeExecutor(),
      policy: { mayStart: async () => ({ refused: "quota" }) },
      limits: fixedLimits({}),
      access: OWNER_ONLY,
      log: quiet,
    });
    const other = await world(t.db);
    const theirs = await newProject(other);
    expect(
      await policed.startTask(other.userId, { projectId: theirs.id, tool: "pi", kind: "chat" }),
    ).toEqual({ refused: "quota" });
    expect(executor.take().map((command) => command.kind)).toEqual(["open"]);
  });

  test("stopping a task: one that waits ends at once, one that runs is told to stop", async () => {
    const { a, executor, rooms, start, task, w } = await setUp();
    const first = await start(a.id, "claude-code");
    const second = await start(a.id, "codex");
    const third = await start(a.id, "pi");
    await executor.hooks.opened(first.workroom.id);
    executor.take();
    expect((await task(third.task.id)).state).toBe("queued");
    expect(await rooms.stopTask(w.userId, third.task.id)).toBe(true);
    expect(await task(third.task.id)).toMatchObject({ state: "ended", reason: { kind: "user" } });
    expect(await rooms.stopTask(w.userId, first.task.id)).toBe(true);
    expect(await task(first.task.id)).toMatchObject({ state: "ending" });
    expect(executor.take()).toEqual([
      { kind: "stopTask", room: first.workroom.id, task: first.task.id },
    ]);
    // Why it was told is why it ended.
    await executor.hooks.taskEnded(first.task.id, { kind: "executor", detail: "killed" });
    expect(await task(first.task.id)).toMatchObject({ state: "ended", reason: { kind: "user" } });
    // Not someone else's.
    const other = await world(t.db);
    expect(await rooms.stopTask(other.userId, second.task.id)).toBe(false);
    expect(await rooms.closeWorkroom(other.userId, first.workroom.id)).toBe(false);
    expect((await task(second.task.id)).state).toBe("starting");
  });

  test("the sweep: what does not open, start or close in time; projects that are gone; told again", async () => {
    const { a, b, executor, rooms, start, room, task, time, kinds } = await setUp({
      "ai.workspaces": 2,
      "ai.memory": 4 * GIB,
    });
    const onA = await start(a.id);
    const onB = await start(b.id);
    executor.take();
    // Not open yet: told again.
    time.later(MINUTE);
    await rooms.sweep();
    expect(kinds(executor.take())).toEqual(["open", "open"]);
    // B waits for a server: that is no failure, it is told again.
    await executor.hooks.waiting(onB.workroom.id);
    expect((await room(onB.workroom.id)).reason).toEqual({ kind: "server-busy" });
    time.later(3 * MINUTE);
    await rooms.sweep();
    expect(await room(onA.workroom.id)).toMatchObject({
      state: "failed",
      reason: { kind: "start-timeout" },
    });
    expect(await task(onA.task.id)).toMatchObject({
      state: "ended",
      reason: { kind: "workroom-closed", why: { kind: "start-timeout" } },
    });
    expect(executor.take()).toEqual([
      { kind: "close", room: onA.workroom.id },
      expect.objectContaining({ kind: "open", room: onB.workroom.id }),
    ]);
    // B opens; its task is not there in time.
    await executor.hooks.opened(onB.workroom.id);
    expect(kinds(executor.take())).toEqual(["startTask"]);
    time.later(MINUTE);
    await rooms.sweep();
    expect(kinds(executor.take())).toEqual(["startTask"]);
    time.later(3 * MINUTE);
    await rooms.sweep();
    expect(await task(onB.task.id)).toMatchObject({
      state: "ended",
      reason: { kind: "start-timeout" },
    });
    expect(executor.take()).toEqual([
      { kind: "stopTask", room: onB.workroom.id, task: onB.task.id },
    ]);
    // Its project goes: the workroom closes; it does not say it closed, and is let go of after 10
    // minutes, told again meanwhile.
    await start(b.id);
    executor.take();
    await t.db.delete(projects).where(eq(projects.id, b.id));
    await rooms.sweep();
    expect(await room(onB.workroom.id)).toMatchObject({
      state: "closing",
      reason: { kind: "gone" },
    });
    expect(kinds(executor.take())).toEqual(["close"]);
    time.later(5 * MINUTE);
    await rooms.sweep();
    expect(kinds(executor.take())).toEqual(["close"]);
    time.later(5 * MINUTE);
    await rooms.sweep();
    expect(await room(onB.workroom.id)).toMatchObject({
      state: "failed",
      reason: { kind: "stop-timeout" },
    });
  });

  test("what calls did is kept a day after their task ended; workrooms done with, 30 days", async () => {
    const { a, executor, rooms, start, time, room } = await setUp();
    const first = await start(a.id);
    await executor.hooks.opened(first.workroom.id);
    await t.db.insert(aiCalls).values({
      taskId: first.task.id,
      call: "c1",
      requestId: "r1",
      projectId: a.id,
      seq: 2,
      at: time.now,
    });
    // The same request id again is refused by the database.
    await expect(
      t.db.insert(aiCalls).values({
        taskId: first.task.id,
        call: "c2",
        requestId: "r1",
        projectId: a.id,
        at: time.now,
      }),
    ).rejects.toThrow();
    await executor.hooks.taskEnded(first.task.id, { kind: "executor", detail: "done" });
    time.later(23 * HOUR);
    expect((await rooms.sweep()).calls).toBe(0);
    time.later(HOUR);
    expect((await rooms.sweep()).calls).toBe(1);
    await executor.hooks.closed(first.workroom.id);
    time.later(30 * 24 * HOUR);
    expect((await rooms.sweep()).forgotten).toBe(1);
    expect(await room(first.workroom.id)).toBeUndefined();
  });

  test("a project with a workroom that is not done with is held", async () => {
    const { a, b, executor, start } = await setUp();
    const busy = (id: string) => t.db.transaction((tx) => WORKROOM_HOLDS.busy(tx, id));
    expect(await busy(a.id)).toBe(false);
    const first = await start(a.id);
    expect(await busy(a.id)).toBe(true);
    expect(await busy(b.id)).toBe(false);
    expect(await t.db.transaction((tx) => anyHolds(NO_HOLDS, WORKROOM_HOLDS).busy(tx, a.id))).toBe(
      true,
    );
    expect(await t.db.transaction((tx) => anyHolds(NO_HOLDS).busy(tx, a.id))).toBe(false);
    await executor.hooks.failed(first.workroom.id, { kind: "executor", detail: "broke" });
    expect(await busy(a.id)).toBe(false);
  });

  test("the routes: unavailable without an executor; a person's own tasks and workrooms", async () => {
    const without = await platform(await world(t.db));
    expect((await without.send("GET", "/api/ai/tasks")).json).toEqual({ error: "unavailable" });
    const { a, w, rooms, executor } = await setUp();
    const p = await platform(w, { workrooms: rooms });
    const post = (body: unknown) =>
      p.send("POST", "/api/ai/tasks", {
        payload: JSON.stringify(body),
        headers: { "content-type": "application/json" },
      });
    expect((await post({ project: a.id, tool: "pi" })).status).toBe(400);
    expect(await post({ project: "nothere", tool: "pi", kind: "chat" })).toMatchObject({
      status: 404,
      json: { error: "notFound" },
    });
    expect(await post({ project: a.id, tool: "probe", kind: "probe" })).toMatchObject({
      status: 409,
      json: { error: "tool" },
    });
    const made = await post({ project: a.id, tool: "pi", kind: "chat" });
    expect(made.status).toBe(201);
    expect(made.json.task).toMatchObject({ project: a.id, tool: "pi", state: "queued" });
    expect(made.json.workroom).toMatchObject({ project: a.id, state: "opening" });
    expect((await p.send("GET", `/api/ai/tasks?project=${a.id}`)).json.tasks).toHaveLength(1);
    expect((await p.send("GET", "/api/ai/workrooms")).json.workrooms).toHaveLength(1);
    // Not from another site.
    expect(
      (await p.send("DELETE", `/api/ai/tasks/${made.json.task.id}`, { fromHere: false })).status,
    ).toBe(403);
    expect((await p.send("DELETE", `/api/ai/tasks/${made.json.task.id}`)).status).toBe(204);
    expect((await p.send("DELETE", `/api/ai/workrooms/${made.json.workroom.id}`)).status).toBe(204);
    expect((await p.send("DELETE", "/api/ai/workrooms/x")).status).toBe(404);
    expect(executor.take().map((command) => command.kind)).toEqual(["open", "close"]);
    // Someone else sees none of it.
    const other = await platform(await world(t.db), { workrooms: rooms });
    expect((await other.send("GET", "/api/ai/tasks")).json).toEqual({ tasks: [] });
    expect((await other.send("GET", "/api/ai/workrooms")).json).toEqual({ workrooms: [] });
  });
});
