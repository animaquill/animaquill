import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  notInArray,
  or,
  sql,
} from "drizzle-orm";
import type { AccessPolicy } from "../access.ts";
import { describeError, retryOnDeadlock, type Db, type Logger, type Tx } from "../database.ts";
import type { ProjectHolds } from "../holds.ts";
import type { PersonLimits } from "../limits.ts";
import { aiCalls, aiTasks, aiWorkrooms, projects, users } from "../schema.ts";
import type {
  AiExecutor,
  ExecutorHooks,
  ExecutorTool,
  TaskLaunch,
  WorkroomLaunch,
} from "./executor.ts";
import { EVERYONE_MAY, type AiPolicy } from "./policy.ts";
import { newSecret, secretHash } from "./secrets.ts";
import {
  ACTIVE_TASK_STATES,
  OPEN_STATES,
  SHUT_STATES,
  STARTED_TASK_STATES,
  TASK_KINDS,
  TASK_TOOLS,
  WORKROOM_DEFAULTS,
  isShut,
  workroomTime,
  type TaskKind,
  type TaskReason,
  type TaskState,
  type TaskTool,
  type WorkroomReason,
  type WorkroomSettings,
  type WorkroomState,
  type WorkroomTime,
} from "./rules.ts";

/**
 * The workrooms of cloud AI and the tasks in them (see rules.ts for what they are): the server
 * decides what opens, what waits and what closes, and tells its executor (executor.ts), which says
 * through `hooks` what happened. PostgreSQL is the only judge: every decision about a person's
 * workrooms is made in a transaction that holds that person (`WORKROOM_LOCK`, everyone at once
 * where the limits are the whole server's), and what the executor is to do is told once that
 * transaction is over, never from inside it.
 *
 * - A task comes (`startTask`): to the workroom of its person's project that is not done with, or
 *   a new one. A new one opens where the person has fewer open than they may (`ai.workspaces`), and
 *   waits otherwise, saying for which other one, until one of theirs closes: the oldest that waits
 *   opens then. A task of a project whose workroom is open runs at once where the memory of the
 *   workroom's tools has room for it beside the others (`ai.memory` is the whole workroom's, page
 *   and tools), and waits in it otherwise, in the order they came, for one to end.
 * - A workroom whose last task ended stays open `idleMs` (10 minutes), for the next one, then
 *   closes. One open `maxAgeMs` (a day) takes no task any more: those that come wait, and once its
 *   tasks ended it closes and another opens for them at once.
 * - The sweep (`sweep`, every minute) closes what is idle or too old, gives up on what does not
 *   open, start, stop or close in time, closes the workrooms of projects and people that are gone,
 *   and tells the executor again what it should have done and did not.
 *
 * Of a person's time with cloud AI: a workroom's time is its own, however many tasks run in it,
 * counted as many times as its memory is 2 GB (`workroomTime`). A deployment that counts it (the
 * policy's `mayStart`) reads it from here.
 */

const MIB = 1024 ** 2;

/** The space of the advisory locks on a person's workrooms, see locks.ts. */
export const WORKROOM_LOCK = 0x61712d77; // "aq-w"

/** Why a task was not started, as the API says it. */
export type StartRefusal =
  /** The person is disabled, or not there. */
  | "disabled"
  /** No such project, or not one they may change. */
  | "notFound"
  /** No such tool here, or not of that kind. */
  | "tool"
  /** More memory than a workroom of theirs has for tools. */
  | "tooLarge"
  /** As many tasks waiting as anyone may. */
  | "tooMany"
  /** They may have no workroom at all (`ai.workspaces` is 0). */
  | "limit"
  /** What the deployment's policy said, such as "off", "access" or "quota". */
  | (string & {});

export interface TaskView {
  readonly id: string;
  readonly workroom: string;
  readonly project: string;
  readonly kind: TaskKind;
  readonly tool: TaskTool;
  readonly state: TaskState;
  readonly reason: TaskReason | null;
  readonly memoryMb: number;
  readonly turn: number;
  readonly createdAt: string;
  readonly startedAt: string | null;
  readonly endedAt: string | null;
}

export interface WorkroomView {
  readonly id: string;
  readonly project: string;
  readonly state: WorkroomState;
  readonly reason: WorkroomReason | null;
  readonly memoryMb: number;
  readonly toolsMemoryMb: number;
  readonly createdAt: string;
  readonly openedAt: string | null;
  readonly idleSince: string | null;
  readonly closedAt: string | null;
  readonly time: WorkroomTime;
}

type RoomRow = typeof aiWorkrooms.$inferSelect;
type TaskRow = typeof aiTasks.$inferSelect;

const iso = (at: Date | null) => (at === null ? null : at.toISOString());

export const taskView = (row: TaskRow): TaskView => ({
  id: row.id,
  workroom: row.workroomId,
  project: row.projectId,
  kind: row.kind as TaskKind,
  tool: row.tool as TaskTool,
  state: row.state as TaskState,
  reason: (row.reason ?? null) as TaskReason | null,
  memoryMb: row.memoryMb,
  turn: row.turn,
  createdAt: row.createdAt.toISOString(),
  startedAt: iso(row.startedAt),
  endedAt: iso(row.endedAt),
});

export const workroomView = (row: RoomRow, now: Date): WorkroomView => ({
  id: row.id,
  project: row.projectId,
  state: row.state as WorkroomState,
  reason: (row.reason ?? null) as WorkroomReason | null,
  memoryMb: row.memoryMb,
  toolsMemoryMb: row.toolsMemoryMb,
  createdAt: row.createdAt.toISOString(),
  openedAt: iso(row.openedAt),
  idleSince: iso(row.idleSince),
  closedAt: iso(row.closedAt),
  time: workroomTime(row, now),
});

/**
 * A project with a workroom that is not done with may be changed by AI yet: its working copy is
 * not let go of (sync/hub.ts, `release`). Asked in the transaction that holds the project's row.
 */
export const WORKROOM_HOLDS: ProjectHolds = {
  async busy(tx, projectId) {
    const [room] = await tx
      .select({ id: aiWorkrooms.id })
      .from(aiWorkrooms)
      .where(
        and(eq(aiWorkrooms.projectId, projectId), notInArray(aiWorkrooms.state, [...SHUT_STATES])),
      )
      .limit(1);
    return room !== undefined;
  },
};

export interface WorkroomsOptions {
  readonly db: Db;
  readonly executor: AiExecutor;
  /** Who may start a task, besides what is checked here: everyone unless said. */
  readonly policy?: AiPolicy | undefined;
  readonly limits: PersonLimits;
  readonly access: AccessPolicy;
  readonly settings?: Partial<WorkroomSettings> | undefined;
  readonly log: Logger;
  readonly now?: (() => Date) | undefined;
}

export interface NewTask {
  readonly projectId: string;
  readonly tool: TaskTool;
  readonly kind: TaskKind;
  /** Also a tool only for admins and tests (`ExecutorTool.internal`), as the probe. */
  readonly internal?: boolean;
}

/** A workroom as its grant finds it, see `Workrooms.granted`. */
export interface GrantedRoom {
  readonly workroom: string;
  /** Whose it is: the grant works as this person. */
  readonly userId: string;
  /** Its project. */
  readonly projectId: string;
  /** The hash of the grant it was found by: one that changed since no longer works. */
  readonly hash: Buffer;
}

/** A task as its token finds it, see `Workrooms.tokenOf`. */
export interface TokenTask {
  readonly task: string;
  readonly userId: string;
  readonly workroom: string;
  readonly projectId: string;
  readonly tool: TaskTool;
  readonly kind: TaskKind;
  readonly hash: Buffer;
}

/** What the executor is to be told once the transaction that decided it is over. */
type Command = () => void;

/** What the sweep did, for the log. */
export interface SweepCounts {
  closed: number;
  failed: number;
  told: number;
  calls: number;
  forgotten: number;
}

const isTaskKind = (value: unknown): value is TaskKind =>
  typeof value === "string" && (TASK_KINDS as readonly string[]).includes(value);
const isTaskTool = (value: unknown): value is TaskTool =>
  typeof value === "string" && (TASK_TOOLS as readonly string[]).includes(value);
export { isTaskKind, isTaskTool };

export class Workrooms {
  readonly #db: Db;
  readonly #executor: AiExecutor;
  readonly #policy: AiPolicy;
  readonly #limits: PersonLimits;
  readonly #access: AccessPolicy;
  readonly #settings: WorkroomSettings;
  readonly #log: Logger;
  readonly #now: () => Date;
  /** What the executor says, see executor.ts. */
  readonly hooks: ExecutorHooks;

  constructor(options: WorkroomsOptions) {
    this.#db = options.db;
    this.#executor = options.executor;
    this.#policy = options.policy ?? EVERYONE_MAY;
    this.#limits = options.limits;
    this.#access = options.access;
    this.#settings = { ...WORKROOM_DEFAULTS, ...options.settings };
    this.#log = options.log;
    this.#now = options.now ?? (() => new Date());
    this.hooks = {
      opened: (room) => this.#onRoom(room, (tx, row, now) => this.#opened(tx, row, now)),
      waiting: (room) =>
        this.#onRoom(room, async (tx, row, now) => {
          if (row.state !== "opening") return;
          await tx
            .update(aiWorkrooms)
            .set({ reason: { kind: "server-busy" } satisfies WorkroomReason, stateAt: now })
            .where(eq(aiWorkrooms.id, row.id));
        }),
      failed: (room, reason) =>
        this.#onRoom(room, async (tx, row, now, later) => {
          if (isShut(row.state)) return;
          await this.#shut(tx, row, "failed", reason, now, later);
        }),
      closed: (room) =>
        this.#onRoom(room, async (tx, row, now, later) => {
          if (isShut(row.state)) return;
          await this.#shut(
            tx,
            row,
            "closed",
            (row.reason ?? null) as WorkroomReason | null,
            now,
            later,
          );
        }),
      taskStarted: (task) =>
        this.#onTask(task, async (tx, row, now) => {
          if (row.state !== "starting") return;
          await tx
            .update(aiTasks)
            .set({ state: "running", stateAt: now, startedAt: now, reason: null })
            .where(eq(aiTasks.id, row.id));
        }),
      taskEnded: (task, reason) =>
        this.#onTask(task, async (tx, row, now) => {
          if (row.state === "ended") return;
          // Why it was told to stop is why it ended.
          const told = row.state === "ending" && row.reason !== null;
          await this.#endTask(tx, row.id, told ? (row.reason as TaskReason) : reason, now);
        }),
      turn: (task, phase) =>
        this.#onTask(task, async (tx, row, now) => {
          if (!(ACTIVE_TASK_STATES as readonly string[]).includes(row.state)) return;
          await tx
            .update(aiTasks)
            .set(
              phase === "began"
                ? {
                    state: "running",
                    stateAt: now,
                    startedAt: sql`coalesce(${aiTasks.startedAt}, ${now})`,
                    turn: sql`${aiTasks.turn} + 1`,
                  }
                : { state: "idle", stateAt: now },
            )
            .where(eq(aiTasks.id, row.id));
        }),
    };
    this.#executor.attach(this.hooks);
  }

  /** What hears that a person's workrooms or tasks may have changed, see `onSettled`. */
  readonly #settled = new Set<(userId: string | undefined) => void>();

  /**
   * Hears, once each transaction on a person's workrooms is over, whose they were: `undefined`
   * where the limits are the whole server's, and it may have been anyone's. What holds a connection
   * on a grant or a task's token looks again whether it still works (auth/grants.ts, ai/relay.ts),
   * so that one of a workroom that closed, or a task that ended, goes at once. Returns how to stop.
   */
  onSettled(listener: (userId: string | undefined) => void): () => void {
    this.#settled.add(listener);
    return () => this.#settled.delete(listener);
  }

  /**
   * The workroom a grant is of, while it works: the workroom is opening, open or closing and has
   * this grant now. Undefined otherwise, also for a grant of before (`WorkroomLaunch.grant`).
   */
  async granted(grant: string): Promise<GrantedRoom | undefined> {
    const hash = secretHash("grant", grant);
    const [row] = await this.#db
      .select({ id: aiWorkrooms.id, userId: aiWorkrooms.userId, projectId: aiWorkrooms.projectId })
      .from(aiWorkrooms)
      .where(and(eq(aiWorkrooms.grantHash, hash), inArray(aiWorkrooms.state, [...OPEN_STATES])));
    return row && { workroom: row.id, userId: row.userId, projectId: row.projectId, hash };
  }

  /**
   * The projects a grant reaches, as it is now: its workroom's project, and the drafts its tasks
   * write in its place. Empty where the grant no longer works. Asked again on every request, as
   * drafts come and the grant goes.
   */
  async grantedProjects(room: GrantedRoom): Promise<readonly string[]> {
    const [row] = await this.#db
      .select({ grantHash: aiWorkrooms.grantHash, state: aiWorkrooms.state })
      .from(aiWorkrooms)
      .where(eq(aiWorkrooms.id, room.workroom));
    if (
      !row?.grantHash ||
      !(OPEN_STATES as readonly string[]).includes(row.state) ||
      !row.grantHash.equals(room.hash)
    )
      return [];
    const drafts = await this.#db
      .selectDistinct({ draftId: aiTasks.draftId })
      .from(aiTasks)
      .where(and(eq(aiTasks.workroomId, room.workroom), isNotNull(aiTasks.draftId)));
    return [room.projectId, ...drafts.flatMap(({ draftId }) => (draftId ? [draftId] : []))];
  }

  /**
   * The task a token is of, while it works: the task has started and was not told to stop, and its
   * workroom is open. Undefined otherwise, also for a token of before (`TaskLaunch.token`).
   */
  async tokenOf(token: string): Promise<TokenTask | undefined> {
    const hash = secretHash("task", token);
    const [row] = await this.#db
      .select({
        id: aiTasks.id,
        userId: aiTasks.userId,
        workroom: aiTasks.workroomId,
        projectId: aiTasks.projectId,
        tool: aiTasks.tool,
        kind: aiTasks.kind,
      })
      .from(aiTasks)
      .innerJoin(aiWorkrooms, eq(aiWorkrooms.id, aiTasks.workroomId))
      .where(
        and(
          eq(aiTasks.tokenHash, hash),
          inArray(aiTasks.state, [...ACTIVE_TASK_STATES]),
          eq(aiWorkrooms.state, "open"),
        ),
      );
    return (
      row && {
        task: row.id,
        userId: row.userId,
        workroom: row.workroom,
        projectId: row.projectId,
        tool: row.tool as TaskTool,
        kind: row.kind as TaskKind,
        hash,
      }
    );
  }

  /** Whether the task still works with the token it was found by, as `tokenOf`. */
  async stillTask(task: TokenTask): Promise<boolean> {
    const [row] = await this.#db
      .select({ tokenHash: aiTasks.tokenHash, state: aiTasks.state, room: aiWorkrooms.state })
      .from(aiTasks)
      .innerJoin(aiWorkrooms, eq(aiWorkrooms.id, aiTasks.workroomId))
      .where(eq(aiTasks.id, task.task));
    return (
      row !== undefined &&
      row.tokenHash !== null &&
      row.tokenHash.equals(task.hash) &&
      (ACTIVE_TASK_STATES as readonly string[]).includes(row.state) &&
      row.room === "open"
    );
  }

  /** The tasks of a workroom that run, or are about to, as its page is told of them. */
  async activeTasks(room: string): Promise<readonly TaskView[]> {
    const rows = await this.#db
      .select()
      .from(aiTasks)
      .where(and(eq(aiTasks.workroomId, room), inArray(aiTasks.state, [...ACTIVE_TASK_STATES])))
      .orderBy(asc(aiTasks.createdAt), asc(aiTasks.id));
    return rows.map(taskView);
  }

  /** The tools people may start here, and what each takes. */
  tools(internal = false): readonly ExecutorTool[] {
    return this.#executor.tools().filter((tool) => internal || tool.internal !== true);
  }

  /**
   * Starts a task of a person on a project, in the workroom of that project, or says why not, as
   * the module's comment says. The task, and the workroom it is in, as they are now.
   */
  startTask(
    userId: string,
    task: NewTask,
  ): Promise<
    | { readonly refused: StartRefusal }
    | { readonly task: TaskView; readonly workroom: WorkroomView }
  > {
    const tool = this.tools(task.internal === true).find(
      (each) => each.tool === task.tool && each.kinds.includes(task.kind),
    );
    if (!tool) return Promise.resolve({ refused: "tool" });
    return this.#run(userId, async (tx, now, later) => {
      const [person] = await tx
        .select({ disabledAt: users.disabledAt })
        .from(users)
        .where(eq(users.id, userId));
      if (!person || person.disabledAt) return { refused: "disabled" };
      // Held against its release or deletion until this is over: they see the workroom after.
      const [project] = await tx
        .select({ id: projects.id, ownerId: projects.ownerId })
        .from(projects)
        .where(eq(projects.id, task.projectId))
        .for("share");
      if (!project || !(await this.#access.may(tx, userId, project, "edit")))
        return { refused: "notFound" };
      const policy = await this.#policy.mayStart(tx, userId);
      if (policy) return { refused: policy.refused };
      const workspaces = await this.#limits.of(tx, userId, "ai.workspaces");
      if (workspaces === 0) return { refused: "limit" };
      const [waiting] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(aiTasks)
        .where(and(eq(aiTasks.userId, userId), eq(aiTasks.state, "queued")));
      if ((waiting?.count ?? 0) >= this.#settings.mostQueued) return { refused: "tooMany" };

      let [room] = await tx
        .select()
        .from(aiWorkrooms)
        .where(
          and(
            eq(aiWorkrooms.userId, userId),
            eq(aiWorkrooms.projectId, project.id),
            notInArray(aiWorkrooms.state, [...SHUT_STATES]),
          ),
        );
      if (!room) {
        const sized = await this.#sizeOf(tx, userId);
        if (!sized || tool.memoryMb > sized.toolsMemoryMb) return { refused: "tooLarge" };
        [room] = await tx
          .insert(aiWorkrooms)
          .values({
            userId,
            projectId: project.id,
            state: "queued",
            executor: this.#executor.kind,
            memoryMb: sized.memoryMb,
            toolsMemoryMb: sized.toolsMemoryMb,
            stateAt: now,
            createdAt: now,
          })
          .returning();
      }
      if (tool.memoryMb > room!.toolsMemoryMb) return { refused: "tooLarge" };
      const reopens =
        room!.state === "closing" || (room!.state === "open" && this.#aged(room!, now));
      const [made] = await tx
        .insert(aiTasks)
        .values({
          workroomId: room!.id,
          userId,
          projectId: project.id,
          kind: task.kind,
          tool: task.tool,
          state: "queued",
          reason: (reopens ? { kind: "reopen" } : { kind: "workroom" }) satisfies TaskReason,
          memoryMb: tool.memoryMb,
          stateAt: now,
          createdAt: now,
        })
        .returning({ id: aiTasks.id });
      await this.#settle(tx, userId, now, later);
      const [made2] = await tx.select().from(aiTasks).where(eq(aiTasks.id, made!.id));
      const [room2] = await tx
        .select()
        .from(aiWorkrooms)
        .where(eq(aiWorkrooms.id, made2!.workroomId));
      return { task: taskView(made2!), workroom: workroomView(room2!, now) };
    });
  }

  /** Stops a task of the person's. False where they have no such task. */
  stopTask(userId: string, taskId: string): Promise<boolean> {
    return this.#run(userId, async (tx, now, later) => {
      const [task] = await tx
        .select()
        .from(aiTasks)
        .where(and(eq(aiTasks.id, taskId), eq(aiTasks.userId, userId)))
        .for("update");
      if (!task) return false;
      if (task.state === "queued")
        await this.#endTask(tx, task.id, { kind: "user" } satisfies TaskReason, now);
      else if ((ACTIVE_TASK_STATES as readonly string[]).includes(task.state)) {
        await tx
          .update(aiTasks)
          .set({ state: "ending", stateAt: now, reason: { kind: "user" } satisfies TaskReason })
          .where(eq(aiTasks.id, task.id));
        later.push(() => this.#executor.stopTask(task.workroomId, task.id));
      }
      await this.#settle(tx, userId, now, later);
      return true;
    });
  }

  /** Closes a workroom of the person's, with its tasks. False where they have no such workroom. */
  closeWorkroom(userId: string, roomId: string): Promise<boolean> {
    return this.#run(userId, async (tx, now, later) => {
      const [room] = await tx
        .select()
        .from(aiWorkrooms)
        .where(and(eq(aiWorkrooms.id, roomId), eq(aiWorkrooms.userId, userId)))
        .for("update");
      if (!room) return false;
      await this.#close(tx, room, { kind: "user" }, now, later);
      await this.#settle(tx, userId, now, later);
      return true;
    });
  }

  /**
   * The person's tasks: those that have not ended, and those that ended within the last day, of one
   * project or all, the newest first.
   */
  async tasksOf(userId: string, projectId?: string): Promise<readonly TaskView[]> {
    const since = new Date(this.#now().getTime() - 24 * 60 * 60_000);
    const rows = await this.#db
      .select()
      .from(aiTasks)
      .where(
        and(
          eq(aiTasks.userId, userId),
          projectId === undefined ? undefined : eq(aiTasks.projectId, projectId),
          or(isNull(aiTasks.endedAt), gte(aiTasks.endedAt, since)),
        ),
      )
      .orderBy(desc(aiTasks.createdAt))
      .limit(100);
    return rows.map(taskView);
  }

  /** The person's workrooms that are not done with, and those done with within the last day. */
  async workroomsOf(userId: string): Promise<readonly WorkroomView[]> {
    const now = this.#now();
    const since = new Date(now.getTime() - 24 * 60 * 60_000);
    const rows = await this.#db
      .select()
      .from(aiWorkrooms)
      .where(
        and(
          eq(aiWorkrooms.userId, userId),
          or(isNull(aiWorkrooms.closedAt), gte(aiWorkrooms.closedAt, since)),
        ),
      )
      .orderBy(desc(aiWorkrooms.createdAt))
      .limit(100);
    return rows.map((row) => workroomView(row, now));
  }

  /**
   * Looks after every workroom that is not done with, person by person, as the module's comment
   * says, and forgets what is past keeping. Each person's on their own: one that fails is logged and
   * waits for the next round.
   */
  async sweep(): Promise<SweepCounts> {
    const counts: SweepCounts = { closed: 0, failed: 0, told: 0, calls: 0, forgotten: 0 };
    const people = await this.#db
      .selectDistinct({ userId: aiWorkrooms.userId })
      .from(aiWorkrooms)
      .where(notInArray(aiWorkrooms.state, [...SHUT_STATES]));
    for (const { userId } of people)
      await this.#run(userId, (tx, now, later) =>
        this.#sweepPerson(tx, userId, now, later, counts),
      ).catch((error: unknown) => {
        this.#log.warn({ err: describeError(error), user: userId }, "cloud AI not looked after");
      });
    const now = this.#now();
    const calls = await this.#db
      .delete(aiCalls)
      .where(
        inArray(
          aiCalls.taskId,
          this.#db
            .select({ id: aiTasks.id })
            .from(aiTasks)
            .where(
              and(
                isNotNull(aiTasks.endedAt),
                lte(aiTasks.endedAt, new Date(now.getTime() - this.#settings.callsKeptMs)),
              ),
            ),
        ),
      )
      .returning({ task: aiCalls.taskId });
    counts.calls = calls.length;
    const forgotten = await this.#db
      .delete(aiWorkrooms)
      .where(
        and(
          inArray(aiWorkrooms.state, [...SHUT_STATES]),
          lte(aiWorkrooms.closedAt, new Date(now.getTime() - this.#settings.shutKeptMs)),
        ),
      )
      .returning({ id: aiWorkrooms.id });
    counts.forgotten = forgotten.length;
    return counts;
  }

  // What follows runs in a transaction that holds the person (`#run`).

  /**
   * In a transaction that holds the person (or everyone, where the limits are the whole server's),
   * then tells the executor what was decided, in order, once it is over.
   */
  async #run<T>(
    userId: string,
    work: (tx: Tx, now: Date, later: Command[]) => Promise<T>,
  ): Promise<T> {
    const later: Command[] = [];
    const value = await retryOnDeadlock(() => {
      later.length = 0;
      return this.#db.transaction(async (tx) => {
        const key = this.#limits.scope === "server" ? "*" : userId;
        await tx.execute(sql`select pg_advisory_xact_lock(${WORKROOM_LOCK}, hashtext(${key}))`);
        return work(tx, this.#now(), later);
      });
    });
    for (const command of later)
      try {
        command();
      } catch (error) {
        this.#log.warn({ err: describeError(error) }, "the executor of cloud AI was not told");
      }
    const whose = this.#limits.scope === "server" ? undefined : userId;
    for (const listener of this.#settled)
      try {
        listener(whose);
      } catch (error) {
        this.#log.warn({ err: describeError(error) }, "what follows cloud AI was not told");
      }
    return value;
  }

  /** What an executor said of a workroom, with its person held: nothing for one not known. */
  async #onRoom(
    roomId: string,
    work: (tx: Tx, row: RoomRow, now: Date, later: Command[]) => Promise<void>,
  ): Promise<void> {
    const [found] = await this.#db
      .select({ userId: aiWorkrooms.userId })
      .from(aiWorkrooms)
      .where(eq(aiWorkrooms.id, roomId));
    if (!found) return;
    await this.#run(found.userId, async (tx, now, later) => {
      const [row] = await tx
        .select()
        .from(aiWorkrooms)
        .where(eq(aiWorkrooms.id, roomId))
        .for("update");
      if (!row) return;
      await work(tx, row, now, later);
      await this.#settle(tx, row.userId, now, later);
    });
  }

  /** What an executor said of a task, as `#onRoom`. */
  async #onTask(
    taskId: string,
    work: (tx: Tx, row: TaskRow, now: Date, later: Command[]) => Promise<void>,
  ): Promise<void> {
    const [found] = await this.#db
      .select({ userId: aiTasks.userId })
      .from(aiTasks)
      .where(eq(aiTasks.id, taskId));
    if (!found) return;
    await this.#run(found.userId, async (tx, now, later) => {
      const [row] = await tx.select().from(aiTasks).where(eq(aiTasks.id, taskId)).for("update");
      if (!row) return;
      await work(tx, row, now, later);
      await this.#settle(tx, row.userId, now, later);
    });
  }

  /** The memory of a new workroom of the person's, or undefined where none leaves room for tools. */
  async #sizeOf(tx: Tx, userId: string) {
    const most = await this.#limits.of(tx, userId, "ai.memory");
    const memoryMb = Math.min(
      this.#settings.memoryMb,
      most === null ? Number.POSITIVE_INFINITY : Math.floor(most / MIB),
    );
    const toolsMemoryMb = memoryMb - this.#settings.pageMemoryMb;
    return toolsMemoryMb > 0 ? { memoryMb, toolsMemoryMb } : undefined;
  }

  #aged(room: RoomRow, now: Date) {
    return (
      room.openedAt !== null && now.getTime() - room.openedAt.getTime() >= this.#settings.maxAgeMs
    );
  }

  /**
   * What the executor is told to open a workroom with, with a new grant for its page: the one
   * before, where it was told before, no longer works.
   */
  async #launchOf(tx: Tx, room: RoomRow): Promise<WorkroomLaunch> {
    const grant = newSecret("grant");
    await tx
      .update(aiWorkrooms)
      .set({ grantHash: secretHash("grant", grant) })
      .where(eq(aiWorkrooms.id, room.id));
    return {
      room: room.id,
      userId: room.userId,
      projectId: room.projectId,
      memoryMb: room.memoryMb,
      pageMemoryMb: room.memoryMb - room.toolsMemoryMb,
      toolsMemoryMb: room.toolsMemoryMb,
      grant,
    };
  }

  /** What the executor is told to start a task with, with a new token, as `#launchOf`. */
  async #taskLaunchOf(tx: Tx, task: TaskRow): Promise<TaskLaunch> {
    const token = newSecret("task");
    await tx
      .update(aiTasks)
      .set({ tokenHash: secretHash("task", token) })
      .where(eq(aiTasks.id, task.id));
    return {
      task: task.id,
      tool: task.tool as TaskTool,
      kind: task.kind as TaskKind,
      memoryMb: task.memoryMb,
      token,
    };
  }

  async #opened(tx: Tx, row: RoomRow, now: Date) {
    if (row.state !== "opening") return;
    await tx
      .update(aiWorkrooms)
      .set({ state: "open", stateAt: now, openedAt: now, reason: null, idleSince: now })
      .where(eq(aiWorkrooms.id, row.id));
  }

  async #endTask(tx: Tx, taskId: string, reason: TaskReason, now: Date) {
    await tx
      .update(aiTasks)
      .set({ state: "ended", stateAt: now, endedAt: now, reason, tokenHash: null })
      .where(eq(aiTasks.id, taskId));
  }

  /**
   * Has a workroom close: at once where it never opened, through its executor otherwise, its tasks
   * told to end with it. Nothing for one that is closing or done with already.
   */
  async #close(tx: Tx, room: RoomRow, reason: WorkroomReason, now: Date, later: Command[]) {
    if (room.state === "queued") {
      await this.#shut(tx, room, "closed", reason, now, later);
      return;
    }
    if (room.state !== "opening" && room.state !== "open") return;
    await tx
      .update(aiWorkrooms)
      .set({ state: "closing", stateAt: now, reason })
      .where(eq(aiWorkrooms.id, room.id));
    await tx
      .update(aiTasks)
      .set({ state: "ending", stateAt: now })
      .where(and(eq(aiTasks.workroomId, room.id), inArray(aiTasks.state, [...ACTIVE_TASK_STATES])));
    // Where a user said so, the tasks that wait go with it; otherwise they wait for the next one.
    if (reason.kind === "user" || reason.kind === "gone" || reason.kind === "disabled")
      await this.#endWaiting(tx, room.id, reason, now);
    later.push(() => this.#executor.close(room.id));
  }

  async #endWaiting(tx: Tx, roomId: string, why: WorkroomReason | null, now: Date) {
    await tx
      .update(aiTasks)
      .set({
        state: "ended",
        stateAt: now,
        endedAt: now,
        tokenHash: null,
        reason: { kind: "workroom-closed", why } satisfies TaskReason,
      })
      .where(and(eq(aiTasks.workroomId, roomId), eq(aiTasks.state, "queued")));
  }

  /**
   * A workroom done with: its token goes, the tasks that ran in it end, and those that wait in it,
   * where it closed as it should (idle, or a day old), go to a new workroom of the same project.
   */
  async #shut(
    tx: Tx,
    room: RoomRow,
    state: "closed" | "failed",
    reason: WorkroomReason | null,
    now: Date,
    later: Command[],
  ) {
    await tx
      .update(aiWorkrooms)
      .set({ state, stateAt: now, closedAt: now, reason, grantHash: null, idleSince: null })
      .where(eq(aiWorkrooms.id, room.id));
    await tx
      .update(aiTasks)
      .set({
        state: "ended",
        stateAt: now,
        endedAt: now,
        tokenHash: null,
        reason: { kind: "workroom-closed", why: reason } satisfies TaskReason,
      })
      .where(
        and(eq(aiTasks.workroomId, room.id), inArray(aiTasks.state, [...STARTED_TASK_STATES])),
      );
    const carriesOn =
      state === "closed" && reason !== null && (reason.kind === "idle" || reason.kind === "age");
    if (!carriesOn) {
      await this.#endWaiting(tx, room.id, reason, now);
      // One that failed may have something of it left: its executor makes sure it is gone.
      if (state === "failed" && room.state !== "queued")
        later.push(() => this.#executor.close(room.id));
      return;
    }
    const waiting = await tx
      .select({ id: aiTasks.id })
      .from(aiTasks)
      .where(and(eq(aiTasks.workroomId, room.id), eq(aiTasks.state, "queued")));
    if (waiting.length === 0) return;
    const sized = (await this.#sizeOf(tx, room.userId)) ?? {
      memoryMb: room.memoryMb,
      toolsMemoryMb: room.toolsMemoryMb,
    };
    const [next] = await tx
      .insert(aiWorkrooms)
      .values({
        userId: room.userId,
        projectId: room.projectId,
        state: "queued",
        executor: this.#executor.kind,
        memoryMb: sized.memoryMb,
        toolsMemoryMb: sized.toolsMemoryMb,
        stateAt: now,
        createdAt: now,
      })
      .returning({ id: aiWorkrooms.id });
    await tx
      .update(aiTasks)
      .set({ workroomId: next!.id, reason: { kind: "workroom" } satisfies TaskReason })
      .where(
        inArray(
          aiTasks.id,
          waiting.map((task) => task.id),
        ),
      );
    // A task larger than the tools of the new one, as the person may have less now, ends here.
    await tx
      .update(aiTasks)
      .set({
        state: "ended",
        stateAt: now,
        endedAt: now,
        reason: { kind: "workroom-closed", why: reason } satisfies TaskReason,
      })
      .where(
        and(
          eq(aiTasks.workroomId, next!.id),
          eq(aiTasks.state, "queued"),
          sql`${aiTasks.memoryMb} > ${sized.toolsMemoryMb}`,
        ),
      );
  }

  /**
   * Brings the person's workrooms (everyone's, where the limits are the whole server's) to what
   * they should be now: open ones start the tasks that wait in them and fit, or close when they are
   * a day old and have none running; they note when they went idle; and workrooms that wait open
   * where there is room for them, the oldest first.
   */
  async #settle(tx: Tx, userId: string, now: Date, later: Command[]) {
    const whose = this.#limits.scope === "server" ? undefined : eq(aiWorkrooms.userId, userId);
    const live = await tx
      .select()
      .from(aiWorkrooms)
      .where(and(whose, notInArray(aiWorkrooms.state, [...SHUT_STATES])))
      .orderBy(asc(aiWorkrooms.createdAt), asc(aiWorkrooms.id));
    for (const room of live) {
      if (room.state !== "open") continue;
      const tasks = await tx
        .select()
        .from(aiTasks)
        .where(and(eq(aiTasks.workroomId, room.id), notInArray(aiTasks.state, ["ended"])))
        .orderBy(asc(aiTasks.createdAt), asc(aiTasks.id));
      const active = tasks.filter((task) =>
        (ACTIVE_TASK_STATES as readonly string[]).includes(task.state),
      );
      const waiting = tasks.filter((task) => task.state === "queued");
      if (this.#aged(room, now)) {
        // Takes nothing more: the tasks that wait go to the next one, once these ended.
        for (const task of waiting)
          if ((task.reason as TaskReason | null)?.kind !== "reopen")
            await tx
              .update(aiTasks)
              .set({ reason: { kind: "reopen" } satisfies TaskReason })
              .where(eq(aiTasks.id, task.id));
        if (active.length === 0 && waiting.length > 0) {
          await this.#close(tx, room, { kind: "age" }, now, later);
          room.state = "closing";
        }
        continue;
      }
      let used = tasks
        .filter((task) => (STARTED_TASK_STATES as readonly string[]).includes(task.state))
        .reduce((sum, task) => sum + task.memoryMb, 0);
      let started = 0;
      for (const task of waiting) {
        // In the order they came: a large one is not passed by smaller ones that come after it.
        if (used + task.memoryMb > room.toolsMemoryMb) {
          if ((task.reason as TaskReason | null)?.kind !== "memory")
            await tx
              .update(aiTasks)
              .set({ reason: { kind: "memory" } satisfies TaskReason })
              .where(eq(aiTasks.id, task.id));
          break;
        }
        used += task.memoryMb;
        started += 1;
        await tx
          .update(aiTasks)
          .set({ state: "starting", stateAt: now, reason: null })
          .where(eq(aiTasks.id, task.id));
        const launch = await this.#taskLaunchOf(tx, task);
        later.push(() => this.#executor.startTask(room.id, launch));
      }
      const busy = active.length + started > 0;
      if (busy && room.idleSince !== null)
        await tx.update(aiWorkrooms).set({ idleSince: null }).where(eq(aiWorkrooms.id, room.id));
      else if (!busy && room.idleSince === null)
        await tx.update(aiWorkrooms).set({ idleSince: now }).where(eq(aiWorkrooms.id, room.id));
    }
    await this.#admit(tx, userId, live, now, later);
  }

  /** Opens workrooms that wait, the oldest first, as far as `ai.workspaces` lets. */
  async #admit(tx: Tx, userId: string, live: RoomRow[], now: Date, later: Command[]) {
    const waiting = live.filter((room) => room.state === "queued");
    if (waiting.length === 0) return;
    const scope = this.#limits.scope;
    // Where limits are the whole server's, how many workrooms the server may have, whoever's.
    const most = await this.#limits.of(tx, userId, "ai.workspaces");
    const open = live.filter((room) => (OPEN_STATES as readonly string[]).includes(room.state));
    const openOf = (room: RoomRow) =>
      scope === "server" ? open : open.filter((each) => each.userId === room.userId);
    for (const room of waiting) {
      const mine = openOf(room);
      if (most !== null && mine.length >= most) {
        // Which of theirs it waits for; where the limit is the whole server's, nobody else's is
        // named, only that the server is full.
        const other = mine.find((each) => each.userId === room.userId);
        const reason: WorkroomReason = other
          ? { kind: "other-workroom", workroom: other.id, project: other.projectId }
          : { kind: "full" };
        if (JSON.stringify(room.reason) !== JSON.stringify(reason))
          await tx.update(aiWorkrooms).set({ reason }).where(eq(aiWorkrooms.id, room.id));
        continue;
      }
      await tx
        .update(aiWorkrooms)
        .set({ state: "opening", stateAt: now, reason: null })
        .where(eq(aiWorkrooms.id, room.id));
      room.state = "opening";
      open.push(room);
      const launch = await this.#launchOf(tx, room);
      later.push(() => this.#executor.open(launch));
    }
  }

  async #sweepPerson(tx: Tx, userId: string, now: Date, later: Command[], counts: SweepCounts) {
    const rooms = await tx
      .select()
      .from(aiWorkrooms)
      .where(and(eq(aiWorkrooms.userId, userId), notInArray(aiWorkrooms.state, [...SHUT_STATES])))
      .orderBy(asc(aiWorkrooms.createdAt), asc(aiWorkrooms.id))
      .for("update");
    const [person] = await tx
      .select({ disabledAt: users.disabledAt })
      .from(users)
      .where(eq(users.id, userId));
    const ids = [...new Set(rooms.map((room) => room.projectId))];
    const there = new Set(
      ids.length === 0
        ? []
        : (
            await tx.select({ id: projects.id }).from(projects).where(inArray(projects.id, ids))
          ).map((row) => row.id),
    );
    const since = (at: Date) => now.getTime() - at.getTime();
    const { startTimeoutMs, stopTimeoutMs, idleMs } = this.#settings;
    for (const room of rooms) {
      // Its person or project is gone, or the person was disabled.
      const gone: WorkroomReason | undefined =
        !person || !there.has(room.projectId)
          ? { kind: "gone" }
          : person.disabledAt
            ? { kind: "disabled" }
            : undefined;
      if (gone && room.state !== "closing") {
        await this.#close(tx, room, gone, now, later);
        counts.closed += 1;
        continue;
      }
      if (room.state === "opening") {
        const busy = (room.reason as WorkroomReason | null)?.kind === "server-busy";
        if (!busy && since(room.stateAt) >= startTimeoutMs) {
          await this.#shut(tx, room, "failed", { kind: "start-timeout" }, now, later);
          counts.failed += 1;
        } else {
          const launch = await this.#launchOf(tx, room);
          later.push(() => this.#executor.open(launch));
          counts.told += 1;
        }
        continue;
      }
      if (room.state === "closing") {
        if (since(room.stateAt) >= stopTimeoutMs) {
          // Its token goes now, whatever is left of it: nothing it does is taken any more.
          await this.#shut(tx, room, "failed", { kind: "stop-timeout" }, now, later);
          counts.failed += 1;
        } else {
          later.push(() => this.#executor.close(room.id));
          counts.told += 1;
        }
        continue;
      }
      if (room.state !== "open") continue;
      const tasks = await tx
        .select()
        .from(aiTasks)
        .where(
          and(eq(aiTasks.workroomId, room.id), inArray(aiTasks.state, [...STARTED_TASK_STATES])),
        )
        .for("update");
      for (const task of tasks) {
        if (task.state === "starting") {
          if (since(task.stateAt) >= startTimeoutMs) {
            await this.#endTask(tx, task.id, { kind: "start-timeout" }, now);
            later.push(() => this.#executor.stopTask(room.id, task.id));
          } else {
            const launch = await this.#taskLaunchOf(tx, task);
            later.push(() => this.#executor.startTask(room.id, launch));
          }
          counts.told += 1;
        } else if (task.state === "ending") {
          if (since(task.stateAt) >= stopTimeoutMs)
            await this.#endTask(tx, task.id, { kind: "stop-timeout" }, now);
          else later.push(() => this.#executor.stopTask(room.id, task.id));
          counts.told += 1;
        }
      }
      const active = tasks.some(
        (task) =>
          (ACTIVE_TASK_STATES as readonly string[]).includes(task.state) &&
          !(task.state === "starting" && since(task.stateAt) >= startTimeoutMs),
      );
      if (active) continue;
      if (this.#aged(room, now)) {
        await this.#close(tx, room, { kind: "age" }, now, later);
        counts.closed += 1;
      } else if (room.idleSince !== null && since(room.idleSince) >= idleMs) {
        await this.#close(tx, room, { kind: "idle" }, now, later);
        counts.closed += 1;
      }
    }
    await this.#settle(tx, userId, now, later);
  }
}
