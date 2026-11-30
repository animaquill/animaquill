import {
  AI_CLOSE,
  AI_MAX_BYTES,
  AI_PAGE_PATH,
  AI_PAGE_PROTOCOL,
  aiPageProtocols,
  readAiMessage,
  toAiPage,
  type AiPageTask,
  type FromAiPage,
  type ToAiPage,
} from "@animaquill/tools/ai-page";
import { TOOLSET_VERSION, createToolset, mcpListHash, type BridgeResult } from "@animaquill/tools";
import type { Workbench } from "../workbench/workbench.ts";
import { TaskCalls } from "./task-executor.ts";

/**
 * The page of a workroom of cloud AI (`/ai`), as it works: the editor without its panels, on the
 * project of the workroom, synced with the grant, which runs the calls of the workroom's tasks as
 * the backend relays them (`/api/ai/page`, see the relay of the backend) and sends the results back.
 * It takes calls once the project is open and in step with the platform, and says so with `hello`;
 * a channel that goes comes back, a little later each time, until the backend says the workroom is
 * over. What it does shows in `getSnapshot`, for the people who look after the server.
 */

/** How a call went, without its arguments: for the people who look after the server. */
export interface AiPageCall {
  readonly task: string;
  readonly tool: string;
  readonly ms: number;
  readonly ok: boolean;
  readonly at: number;
}

export interface AiPageSnapshot {
  /** The channel to the backend: "ended" once the workroom is over, for good. */
  readonly channel: "connecting" | "open" | "away" | "ended";
  readonly workroom: string | undefined;
  readonly project: string | undefined;
  /** The project as this page has it: opening, or in step with the platform ("online"), or not. */
  readonly document: string;
  readonly tasks: readonly AiPageTask[];
  /** The last calls, the newest last. */
  readonly calls: readonly AiPageCall[];
}

export interface AiPageSessionOptions {
  readonly workbench: Workbench;
  readonly grant: string;
  readonly version: string;
  /** How the channel is opened: a WebSocket of this site unless said. */
  readonly connect?: (url: string, protocols: string[]) => WebSocket;
  readonly now?: () => number;
}

const LAST_CALLS = 20;
const STATUS_MS = 10_000;

export class AiPageSession {
  readonly #options: AiPageSessionOptions;
  readonly #calls: TaskCalls;
  readonly #listeners = new Set<() => void>();
  readonly #list: string;
  #snapshot: AiPageSnapshot = {
    channel: "connecting",
    workroom: undefined,
    project: undefined,
    document: "none",
    tasks: [],
    calls: [],
  };
  #ws: WebSocket | undefined;
  #tries = 0;
  #status: ReturnType<typeof setInterval> | undefined;

  constructor(options: AiPageSessionOptions) {
    this.#options = options;
    const { workbench } = options;
    this.#calls = new TaskCalls((extra) => workbench.toolExecutor(extra));
    this.#list = mcpListHash(
      createToolset({
        store: () => undefined,
        origin: () => "nobody",
        problems: () => workbench.problems.set,
      }),
    );
    // What the project does shows as it does it.
    workbench.session.subscribe(() => this.#look());
    workbench.cloud?.subscribe(() => this.#look());
  }

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  getSnapshot(): AiPageSnapshot {
    return this.#snapshot;
  }

  #set(change: Partial<AiPageSnapshot>): void {
    this.#snapshot = { ...this.#snapshot, ...change };
    for (const listener of this.#listeners) listener();
  }

  /** Whether the page answers at all: what the keeper asks now and then. */
  ping(): boolean {
    return this.#snapshot.channel !== "ended";
  }

  start(): void {
    this.#connect();
    this.#status = setInterval(() => {
      this.#sendStatus();
    }, STATUS_MS);
    // How the sync of the project goes is its session's: looked at often, as it is cheap.
    setInterval(() => this.#look(), 500);
  }

  /** The project as this page has it, see `AiPageSnapshot.document`. */
  #documentState(): string {
    const { workbench } = this.#options;
    if (!workbench.session.getSnapshot().store) return "opening";
    const cloud = workbench.cloud?.getSnapshot();
    return cloud?.kind === "linked" && cloud.link.project === this.#snapshot.project
      ? cloud.session.getSnapshot().state
      : "opening";
  }

  #look(): void {
    const document = this.#documentState();
    if (document !== this.#snapshot.document) this.#set({ document });
    this.#helloOnceReady();
  }

  /** Said once the project is open and in step: from then on it takes calls. */
  #helloed = false;

  #helloOnceReady(): void {
    const ws = this.#ws;
    if (this.#helloed || !ws || ws.readyState !== WebSocket.OPEN) return;
    if (this.#snapshot.project === undefined || this.#snapshot.document !== "online") return;
    this.#helloed = true;
    this.#send({
      t: "hello",
      protocol: AI_PAGE_PROTOCOL,
      editor: this.#options.version,
      toolset: TOOLSET_VERSION,
      list: this.#list,
    });
  }

  #connect(): void {
    if (this.#snapshot.channel === "ended") return;
    const url = new URL(AI_PAGE_PATH, location.href);
    url.protocol = url.protocol === "http:" ? "ws:" : "wss:";
    const protocols = aiPageProtocols(this.#options.grant);
    const ws = this.#options.connect?.(url.href, protocols) ?? new WebSocket(url.href, protocols);
    this.#ws = ws;
    this.#helloed = false;
    this.#set({ channel: "connecting" });
    ws.addEventListener("open", () => {
      this.#tries = 0;
      this.#set({ channel: "open" });
    });
    ws.addEventListener("message", (event) => {
      if (typeof event.data !== "string") return;
      const message = readAiMessage(toAiPage, event.data);
      if (message) void this.#take(message);
    });
    ws.addEventListener("close", (event) => {
      if (this.#ws !== ws) return;
      this.#ws = undefined;
      if (event.code === AI_CLOSE.ended || event.code === AI_CLOSE.replaced) {
        this.#set({ channel: "ended" });
        if (this.#status) clearInterval(this.#status);
        return;
      }
      this.#set({ channel: "away" });
      const wait = Math.min(15_000, 500 * 2 ** this.#tries);
      this.#tries += 1;
      setTimeout(() => this.#connect(), wait);
    });
  }

  #send(message: FromAiPage): void {
    const ws = this.#ws;
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
  }

  async #take(message: ToAiPage): Promise<void> {
    switch (message.t) {
      case "welcome": {
        this.#calls.tasks(message.tasks);
        this.#set({ workroom: message.workroom, project: message.project, tasks: message.tasks });
        const { workbench } = this.#options;
        // As a project of the platform is opened from its address: this browser has none of it.
        const open = workbench.cloud?.getSnapshot();
        if (open?.kind !== "linked" || open.link.project !== message.project) {
          const opened = await workbench.cloud?.openCloudProject(message.project);
          if (!opened) console.warn("The project of the workroom did not open");
        }
        this.#look();
        return;
      }
      case "tasks":
        this.#calls.tasks(message.tasks);
        this.#set({ tasks: message.tasks });
        return;
      case "call": {
        const now = this.#options.now ?? Date.now;
        const began = now();
        const result = await this.#calls.run(message).catch((error: unknown): BridgeResult => ({
          text: `error failed: the editor could not run the call: ${(error as Error).message}`,
          isError: true,
        }));
        const sent = fits(result);
        this.#send({ t: "result", call: message.call, result: sent });
        this.#set({
          calls: [
            ...this.#snapshot.calls,
            {
              task: message.task,
              tool: message.tool,
              ms: now() - began,
              ok: !sent.isError,
              at: began,
            },
          ].slice(-LAST_CALLS),
        });
        return;
      }
      case "cancel":
        this.#calls.cancel(message.call);
        return;
      case "closing":
        this.#set({ channel: "ended" });
        return;
      case "ping":
        this.#send({ t: "pong" });
        return;
    }
  }

  #sendStatus(): void {
    const { project, document, calls } = this.#snapshot;
    if (project === undefined) return;
    this.#send({
      t: "status",
      documents: [{ project, sync: document }],
      calls: calls.map(({ tool, ms, ok }) => ({ tool, ms, ok })),
    });
  }
}

/** A result as it can go: one too large for the channel says so in its place. */
function fits(result: BridgeResult): BridgeResult {
  const size =
    result.text.length + (result.images ?? []).reduce((sum, { data }) => sum + data.length, 0);
  if (size < AI_MAX_BYTES - 64 * 1024) return result;
  return {
    text: "error too-large: the result of this call is larger than the editor on the server can send back; ask for less at once, such as fewer frames.",
    isError: true,
  };
}
