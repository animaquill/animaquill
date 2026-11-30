import {
  AI_CLOSE,
  AI_PAGE_PROTOCOL,
  AI_RELAY_PROTOCOL,
  aiFailed,
  type AiPageTask,
  type FromAiPage,
  type FromAiRelay,
  type ToAiPage,
  type ToAiRelay,
} from "@animaquill/tools/ai-page";
import type { Logger } from "../database.ts";
import type { TaskView } from "./workrooms.ts";

/**
 * The backend as the relay of cloud AI: the AI tool of a task calls the tools through
 * `animaquill mcp --task`, which connects here with the task's token (`/api/ai/relay`); the call
 * goes to the page of the task's workroom (`/api/ai/page`, with the workroom's grant), which runs
 * it with the same tools as the assistant in the browser, and the result comes back the same way.
 * Nothing here runs a tool or reads a project: it only knows which call is whose, and where it is.
 *
 * - **Whose:** a tool's connection is of one task, found by its token; its calls go only to the
 *   page of that task's workroom, as calls of that task (`task`), and the page runs them on the
 *   document that task writes. A page's connection is of one workroom, by its grant; one at a time,
 *   a new one takes the place of the one before.
 * - **The calls of several tasks** go to the one page, which runs them one after the other.
 * - **The page is away** (it starts, or starts again): calls wait for it up to `pageWaitMs` (a
 *   minute), and are answered `editor-restarting` after, which the tool may send again. What the
 *   page had of them when it went is answered so at once: whether it ran is not known here, and the
 *   page that comes answers a change sent again (`again`) once, by its record of it.
 * - **The same call again** (the tool's connection went, and it sends what had no answer again,
 *   under the same id): one still on its way waits for the same answer; one answered lately gets
 *   that answer again; any other goes to the page as one that comes again.
 * - **A workroom that closed, a task that ended:** what waits is answered `workroom-closed` or
 *   `task-ended`, and the connections close (`AI_CLOSE.ended`).
 * - **Limits of a task:** at most `perTask` calls at once (8), and `perMinute` a minute (600), so
 *   that a tool that runs away does not hold up the others of the workroom.
 *
 * One API process has every connection of a workroom: as the hub has every connection of a
 * project. Where there are more, a workroom's go to one of them, by its id, before this changes.
 */

/** What the relay needs of a connection of a page, or of a tool. */
export interface AiLink<T> {
  send(message: T): void;
  close(code: number, reason: string): void;
}

export interface AiRelayOptions {
  readonly log: Logger;
  readonly now?: () => number;
  /** How long a call waits for the page of its workroom: a minute unless said. */
  readonly pageWaitMs?: number;
  /** Calls of a task at once, and a minute. */
  readonly perTask?: number;
  readonly perMinute?: number;
}

/** What a page is, as the relay knows it. */
interface Page {
  readonly room: string;
  readonly link: AiLink<ToAiPage>;
  /** Its hello: until then nothing goes to it. */
  hello: Extract<FromAiPage, { t: "hello" }> | undefined;
  /** Calls it has, by the id it has them by. */
  readonly calls: Map<string, Call>;
  /** What it was told of the tasks last, to tell only what changed. */
  told: string;
}

interface Tool {
  readonly task: string;
  readonly room: string;
  readonly link: AiLink<FromAiRelay>;
  hello: Extract<ToAiRelay, { t: "hello" }> | undefined;
}

interface Call {
  /** `<task>.<the tool's id>`: what the page has it by, the same when it comes again. */
  readonly key: string;
  readonly id: string;
  readonly task: string;
  readonly room: string;
  readonly answer: string;
  readonly tool: string;
  readonly args: unknown;
  again: boolean;
  /** The connections of the tool that wait for it: it may come again on another. */
  readonly waiting: Set<Tool>;
  /** The page it went to, where it did. */
  sentTo: Page | undefined;
  timer: ReturnType<typeof setTimeout> | undefined;
}

/**
 * How many answers are kept to give again, for how long, how large each at most, and all of them
 * together: past that the oldest go.
 */
const KEPT = 500;
const KEPT_MS = 10 * 60_000;
const KEPT_BYTES = 256 * 1024;
const KEPT_TOTAL = 32 * 1024 * 1024;
/** Connections of the tool of one task at once, as for the agents of an AI tool. */
const TOOLS_PER_TASK = 4;

export const EDITOR_RESTARTING =
  "error editor-restarting: the editor that runs the tools on the server is restarting, so this call did not run (or did not finish); call it again in about 15 seconds. A change sent again with the same request_id is made once.";
const WORKROOM_CLOSED =
  "error workroom-closed: the editor on the server that ran the tools of this task has closed, so nothing was done, and nothing more can be: this task is over.";
const TASK_ENDED =
  "error task-ended: this task has ended, so nothing was done, and nothing more can be.";
const BUSY = (most: number) =>
  `error busy: this task has ${most} calls waiting for the editor already, so this one was not sent; send it again once some of them have answered.`;
const TOO_MANY = (most: number) =>
  `error busy: this task sent more than ${most} calls within a minute, so this one was not sent; wait a little, and send it again.`;
const OTHER_TOOLS =
  "error editor-outdated: the editor on the server has other tools than this animaquill mcp lists, as one of them was updated, so nothing was done. Starting the task again brings both to the same version.";

export class AiRelay {
  readonly #log: Logger;
  readonly #now: () => number;
  readonly #pageWaitMs: number;
  readonly #perTask: number;
  readonly #perMinute: number;
  /** The page of each workroom, where one is connected. */
  readonly #pages = new Map<string, Page>();
  /** The connections of the tools of each task. */
  readonly #tools = new Map<string, Set<Tool>>();
  /** Calls without an answer, by their key. */
  readonly #calls = new Map<string, Call>();
  /** Answers given lately, by the key of their call, to give again: see `KEPT`. */
  readonly #answers = new Map<
    string,
    { readonly at: number; readonly result: AnswerResult; readonly bytes: number }
  >();
  #answerBytes = 0;
  /** When each task's calls of the last minute came. */
  readonly #sent = new Map<string, number[]>();
  /** The tasks each workroom has now, as its page is told. */
  readonly #tasks = new Map<string, readonly AiPageTask[]>();

  constructor(options: AiRelayOptions) {
    this.#log = options.log;
    this.#now = options.now ?? Date.now;
    this.#pageWaitMs = options.pageWaitMs ?? 60_000;
    this.#perTask = options.perTask ?? 8;
    this.#perMinute = options.perMinute ?? 600;
  }

  /** How many are connected, and how many calls wait: for whoever looks after the server. */
  get size(): { readonly pages: number; readonly tools: number; readonly calls: number } {
    let tools = 0;
    for (const set of this.#tools.values()) tools += set.size;
    return { pages: this.#pages.size, tools, calls: this.#calls.size };
  }

  // ---- pages

  /**
   * The page of a workroom connected, with the tasks of the workroom now: one before it goes, and
   * what it had of calls is answered as of a page that went.
   */
  pageConnected(
    room: { readonly workroom: string; readonly projectId: string },
    link: AiLink<ToAiPage>,
    tasks: readonly TaskView[],
  ): { receive(message: FromAiPage): void; closed(): void } {
    const before = this.#pages.get(room.workroom);
    if (before) {
      this.#pageGone(before);
      before.link.close(AI_CLOSE.replaced, "another page of the workroom");
    }
    const page: Page = {
      room: room.workroom,
      link,
      hello: undefined,
      calls: new Map(),
      told: "",
    };
    this.#pages.set(room.workroom, page);
    const listed = tasks.map(pageTaskOf);
    this.#tasks.set(room.workroom, listed);
    page.told = JSON.stringify(listed);
    link.send({
      t: "welcome",
      protocol: AI_PAGE_PROTOCOL,
      workroom: room.workroom,
      project: room.projectId,
      tasks: listed,
    });
    return {
      receive: (message) => this.#fromPage(page, message),
      closed: () => {
        if (this.#pages.get(page.room) === page) this.#pages.delete(page.room);
        this.#pageGone(page);
      },
    };
  }

  /** The tasks of a workroom now: its page hears where that changed. */
  tasksChanged(room: string, tasks: readonly TaskView[]): void {
    const listed = tasks.map(pageTaskOf);
    this.#tasks.set(room, listed);
    const page = this.#pages.get(room);
    if (!page) return;
    const told = JSON.stringify(listed);
    if (told === page.told) return;
    page.told = told;
    page.link.send({ t: "tasks", tasks: listed });
  }

  #fromPage(page: Page, message: FromAiPage): void {
    switch (message.t) {
      case "hello":
        if (message.protocol !== AI_PAGE_PROTOCOL) {
          page.link.close(AI_CLOSE.protocol, "another protocol");
          return;
        }
        page.hello = message;
        // What waited for a page goes to it now.
        for (const call of this.#calls.values())
          if (call.room === page.room && !call.sentTo) this.#dispatch(call);
        return;
      case "result": {
        const call = page.calls.get(message.call);
        if (!call) return;
        page.calls.delete(message.call);
        this.#settle(call, message.result, true);
        return;
      }
      case "status":
      case "pong":
        return;
    }
  }

  /** A page went: what it had is answered as `EDITOR_RESTARTING`; what waits, waits on. */
  #pageGone(page: Page): void {
    for (const call of page.calls.values()) this.#settle(call, aiFailed(EDITOR_RESTARTING), false);
    page.calls.clear();
  }

  // ---- tools

  /** A connection of the AI tool of a task. */
  toolConnected(
    task: { readonly task: string; readonly workroom: string },
    link: AiLink<FromAiRelay>,
    project: { readonly id: string; readonly name: string },
  ): { receive(message: ToAiRelay): void; closed(): void } {
    const tool: Tool = { task: task.task, room: task.workroom, link, hello: undefined };
    let set = this.#tools.get(task.task);
    if (!set) this.#tools.set(task.task, (set = new Set()));
    if (set.size >= TOOLS_PER_TASK) {
      link.close(AI_CLOSE.tooMany, "too many connections of the task");
      return { receive: () => {}, closed: () => {} };
    }
    set.add(tool);
    link.send({ t: "welcome", protocol: AI_RELAY_PROTOCOL, task: task.task, project });
    return {
      receive: (message) => this.#fromTool(tool, message),
      closed: () => {
        set.delete(tool);
        if (set.size === 0 && this.#tools.get(tool.task) === set) this.#tools.delete(tool.task);
        for (const call of this.#calls.values()) {
          if (!call.waiting.delete(tool) || call.waiting.size > 0) continue;
          // Nobody waits for it any more: one that went to the page is answered there, and kept
          // for the tool that sends it again; one that did not go goes nowhere.
          if (!call.sentTo) this.#drop(call);
        }
      },
    };
  }

  #fromTool(tool: Tool, message: ToAiRelay): void {
    switch (message.t) {
      case "hello":
        if (message.protocol !== AI_RELAY_PROTOCOL) {
          tool.link.close(AI_CLOSE.protocol, "another protocol");
          return;
        }
        tool.hello = message;
        return;
      case "call":
        this.#call(tool, message);
        return;
      case "cancel": {
        const call = this.#calls.get(keyOf(tool.task, message.call));
        if (!call?.waiting.delete(tool) || call.waiting.size > 0) return;
        if (call.sentTo) call.sentTo.link.send({ t: "cancel", call: call.key });
        else this.#drop(call);
        return;
      }
    }
  }

  #call(tool: Tool, message: Extract<ToAiRelay, { t: "call" }>): void {
    const answer = (result: AnswerResult) =>
      tool.link.send({ t: "answer", call: message.call, result });
    if (!tool.hello) {
      tool.link.close(AI_CLOSE.protocol, "call before hello");
      return;
    }
    const key = keyOf(tool.task, message.call);
    const running = this.#calls.get(key);
    if (running) {
      running.waiting.add(tool);
      return;
    }
    const now = this.#now();
    const kept = this.#answers.get(key);
    if (kept && now - kept.at < KEPT_MS) {
      answer(kept.result);
      return;
    }
    let waiting = 0;
    for (const call of this.#calls.values()) if (call.task === tool.task) waiting += 1;
    if (waiting >= this.#perTask) {
      answer(aiFailed(BUSY(this.#perTask)));
      return;
    }
    const sent = (this.#sent.get(tool.task) ?? []).filter((at) => now - at < 60_000);
    if (sent.length >= this.#perMinute) {
      this.#sent.set(tool.task, sent);
      answer(aiFailed(TOO_MANY(this.#perMinute)));
      return;
    }
    sent.push(now);
    this.#sent.set(tool.task, sent);
    // Tasks that sent nothing for a minute, ended or not, are forgotten here.
    for (const [task, times] of this.#sent)
      if (now - (times.at(-1) ?? 0) >= 60_000) this.#sent.delete(task);
    const call: Call = {
      key,
      id: message.call,
      task: tool.task,
      room: tool.room,
      answer: message.answer,
      tool: message.tool,
      args: message.args,
      again: message.again === true,
      waiting: new Set([tool]),
      sentTo: undefined,
      timer: undefined,
    };
    this.#calls.set(key, call);
    this.#dispatch(call);
    if (!call.sentTo && this.#calls.has(key)) {
      for (const each of call.waiting)
        each.link.send({
          t: "progress",
          call: call.id,
          message: "waiting for the editor on the server, which is starting",
        });
      call.timer = setTimeout(() => {
        call.timer = undefined;
        if (!call.sentTo) this.#settle(call, aiFailed(EDITOR_RESTARTING), false);
      }, this.#pageWaitMs);
      call.timer.unref?.();
    }
  }

  /** Sends a call to its page, where the page is there and said hello. */
  #dispatch(call: Call): void {
    const page = this.#pages.get(call.room);
    if (!page?.hello) return;
    // The tools of the page and of the tool are of one version, or the call means something else.
    const asked = [...call.waiting][0]?.hello;
    if (asked && (asked.list !== page.hello.list || asked.toolset !== page.hello.toolset)) {
      this.#settle(call, aiFailed(OTHER_TOOLS), false);
      return;
    }
    if (call.timer) clearTimeout(call.timer);
    call.timer = undefined;
    call.sentTo = page;
    page.calls.set(call.key, call);
    page.link.send({
      t: "call",
      call: call.key,
      task: call.task,
      answer: call.answer,
      tool: call.tool,
      args: call.args,
      ...(call.again && { again: true }),
    });
  }

  /** Answers a call to whoever waits for it, and keeps the answer where it ran (`keep`). */
  #settle(call: Call, result: AnswerResult, keep: boolean): void {
    if (call.timer) clearTimeout(call.timer);
    this.#calls.delete(call.key);
    call.sentTo?.calls.delete(call.key);
    if (keep) {
      const bytes = JSON.stringify(result).length;
      if (bytes <= KEPT_BYTES) this.#keep(call.key, result, bytes);
    }
    for (const tool of call.waiting) tool.link.send({ t: "answer", call: call.id, result });
  }

  #drop(call: Call): void {
    if (call.timer) clearTimeout(call.timer);
    this.#calls.delete(call.key);
  }

  #keep(key: string, result: AnswerResult, bytes: number): void {
    const now = this.#now();
    this.#forget(key);
    this.#answers.set(key, { at: now, result, bytes });
    this.#answerBytes += bytes;
    for (const [each, { at }] of this.#answers) {
      if (this.#answers.size <= KEPT && this.#answerBytes <= KEPT_TOTAL && now - at < KEPT_MS)
        break;
      this.#forget(each);
    }
  }

  #forget(key: string): void {
    const kept = this.#answers.get(key);
    if (!kept) return;
    this.#answerBytes -= kept.bytes;
    this.#answers.delete(key);
  }

  /** What answers are kept, all together: for tests. */
  get keptBytes(): number {
    return this.#answerBytes;
  }

  // ---- what ends

  /** A workroom closed: what waits for its page is answered, and its connections close. */
  workroomGone(room: string): void {
    const page = this.#pages.get(room);
    if (page) {
      page.link.send({ t: "closing" });
      page.link.close(AI_CLOSE.ended, "the workroom closed");
      this.#pages.delete(room);
      page.calls.clear();
    }
    for (const call of this.#calls.values())
      if (call.room === room) this.#settle(call, aiFailed(WORKROOM_CLOSED), false);
    for (const [task, tools] of this.#tools)
      for (const tool of tools)
        if (tool.room === room) {
          tool.link.close(AI_CLOSE.ended, "the workroom closed");
          this.#tools.delete(task);
        }
    this.#tasks.delete(room);
  }

  /** A task ended: what it waits for is answered, and its tool's connections close. */
  taskGone(task: string): void {
    for (const call of this.#calls.values())
      if (call.task === task) {
        if (call.sentTo) call.sentTo.link.send({ t: "cancel", call: call.key });
        this.#settle(call, aiFailed(TASK_ENDED), false);
      }
    for (const tool of this.#tools.get(task) ?? [])
      tool.link.close(AI_CLOSE.ended, "the task ended");
    this.#tools.delete(task);
    this.#sent.delete(task);
  }

  /** The workrooms that have a page or a tool connected, to look again at. */
  rooms(): readonly string[] {
    const rooms = new Set(this.#pages.keys());
    for (const set of this.#tools.values()) for (const tool of set) rooms.add(tool.room);
    return [...rooms];
  }

  /** The backend stops: everyone comes back to whichever runs then. */
  stop(): void {
    for (const page of this.#pages.values()) page.link.close(AI_CLOSE.unavailable, "stopping");
    for (const set of this.#tools.values())
      for (const tool of set) tool.link.close(AI_CLOSE.unavailable, "stopping");
    for (const call of this.#calls.values()) if (call.timer) clearTimeout(call.timer);
    this.#pages.clear();
    this.#tools.clear();
    this.#calls.clear();
    this.#log.info({}, "the relay of cloud AI stopped");
  }
}

type AnswerResult = Extract<FromAiRelay, { t: "answer" }>["result"];

const keyOf = (task: string, call: string) => `${task}.${call}`;

const pageTaskOf = (task: TaskView): AiPageTask => ({
  task: task.id,
  tool: task.tool,
  turn: task.turn,
  project: task.project,
});
