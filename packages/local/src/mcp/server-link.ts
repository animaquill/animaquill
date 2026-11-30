import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";
import { join } from "node:path";
import {
  AI_MAX_BYTES,
  AI_RELAY_PATH,
  AI_RELAY_PROTOCOL,
  fromAiRelay,
  readAiMessage,
  type FromAiRelay,
} from "@animaquill/tools/ai-page";
import { WebSocket, type RawData } from "ws";
import type { RelayLink } from "./link.ts";
import type { CallAnswer, CallEvents, CallRequest, SessionInfo } from "./relay.ts";

/**
 * How `animaquill mcp --task` gets its calls to the editor of a task of cloud AI: straight to the
 * backend, whose relay hands them to the page of the task's workroom (`/api/ai/relay`), with the
 * task's token. Nothing is elected, nothing listens here, no page is looked for: the backend knows
 * which page is the task's. Where the connection goes, it comes back, a little later each time, and
 * what had no answer goes again under the same id (`again`), which the backend and the page answer
 * once. A task that ended, or a workroom that closed, ends it: every call says so from then on.
 *
 * The token never goes on the command line or in the environment: it is read from the file `token`
 * of the task's folder (`AQ_TASK_DIR`), which only this user may read.
 */

/** Where the token of a task is, and what it may be. */
export const TOKEN_FILE = "token";

export class TokenRefused extends Error {}

/**
 * The token of a task, from its folder: a file of this user that nobody else can read (600, not a
 * link), with nothing else in it, in a folder nobody else can change. Opened once, without following
 * a link, and checked and read through what was opened, so that nothing can be put in its place in
 * between.
 */
export async function readTaskToken(folder: string): Promise<string> {
  const file = join(folder, TOKEN_FILE);
  const posix = process.platform !== "win32";
  const uid = process.getuid?.();
  if (posix) {
    let place;
    try {
      place = await lstat(folder);
    } catch {
      throw new TokenRefused(`没有找到任务的文件夹：${folder}`);
    }
    if (!place.isDirectory()) throw new TokenRefused(`任务的文件夹不是一个文件夹：${folder}`);
    if ((place.mode & 0o022) !== 0)
      throw new TokenRefused(`任务的文件夹别的用户也能改（权限要是 700）：${folder}`);
    if (uid !== undefined && uid !== 0 && place.uid !== uid)
      throw new TokenRefused(`任务的文件夹不归当前用户：${folder}`);
  }
  let handle;
  try {
    handle = await open(file, constants.O_RDONLY | (posix ? constants.O_NOFOLLOW : 0));
  } catch {
    throw new TokenRefused(`没有找到任务的令牌，或者它是一个链接：${file}`);
  }
  try {
    const info = await handle.stat();
    if (!info.isFile()) throw new TokenRefused(`任务的令牌不是一个文件：${file}`);
    if (posix) {
      if ((info.mode & 0o077) !== 0)
        throw new TokenRefused(`任务的令牌别的用户也能读（权限要是 600）：${file}`);
      // Root reads anyone's files anyway: what counts for it is that nobody else could change the
      // folder, as checked above.
      if (uid !== undefined && uid !== 0 && info.uid !== uid)
        throw new TokenRefused(`任务的令牌不归当前用户：${file}`);
    }
    if (info.size > 1024) throw new TokenRefused(`任务的令牌文件里不是一个令牌：${file}`);
    const token = (await handle.readFile("utf8")).trim();
    if (!/^aqt_[A-Za-z0-9_-]{43}$/.test(token))
      throw new TokenRefused(`任务的令牌文件里不是一个令牌：${file}`);
    return token;
  } finally {
    await handle.close();
  }
}

const textOf = (data: RawData): string =>
  Array.isArray(data)
    ? Buffer.concat(data).toString("utf8")
    : Buffer.from(data as ArrayBuffer).toString("utf8");

export interface ServerRelayOptions {
  /** The editor's site, whose backend has the relay: https://… (or http://localhost…). */
  readonly server: string;
  /** The task, as the command line says it: the backend has to say the token is of this one. */
  readonly task: string;
  readonly token: string;
  /** The tools as this process lists them: `TOOLSET_VERSION` and the hash of the list. */
  readonly toolset: string;
  readonly list: string;
  readonly log?: (text: string) => void;
  /** For tests: how a connection is made. */
  readonly connect?: (url: string, headers: Record<string, string>) => WebSocket;
}

interface Pending {
  readonly request: CallRequest;
  readonly resolve: (answer: CallAnswer) => void;
  readonly progress: ((message: string) => void) | undefined;
  /** It went on a connection once: it may have run. */
  sent: boolean;
}

/** How many answers other than 401 in a row it takes before it gives up. */
const MOST_REFUSED = 10;

/** Once the backend says this, the task is over, and nothing comes back. */
const ENDED = 4401;
const PROTOCOL = 4400;

export class ServerRelayLink implements RelayLink {
  readonly #options: ServerRelayOptions;
  readonly #calls = new Map<string, Pending>();
  #ws: WebSocket | undefined;
  /** The welcome of the backend: the project of the task. */
  #project: { readonly id: string; readonly name: string } | undefined;
  #client: SessionInfo["client"];
  #closed = false;
  /** Why it ended for good, as every call says from then on. */
  #ended: string | undefined;
  #tries = 0;
  /** Answers other than 401 in a row, before it gives up. */
  #refused = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(options: ServerRelayOptions) {
    const url = new URL(options.server);
    if (url.protocol !== "https:" && !(url.protocol === "http:" && isLocal(url.hostname)))
      throw new Error(
        `--server 要是 https:// 的网址（本机可以是 http://localhost）：${options.server}`,
      );
    this.#options = options;
  }

  start(): void {
    this.#connect();
  }

  #connect(): void {
    if (this.#closed || this.#ended) return;
    const url = new URL(AI_RELAY_PATH, this.#options.server);
    url.protocol = url.protocol === "http:" ? "ws:" : "wss:";
    const headers = { authorization: `Bearer ${this.#options.token}` };
    const ws =
      this.#options.connect?.(url.href, headers) ??
      new WebSocket(url.href, { headers, maxPayload: AI_MAX_BYTES, handshakeTimeout: 10_000 });
    this.#ws = ws;
    ws.on("unexpected-response", (_request, response) => {
      // The token does not work: the task is over, or it never was one. Anything else, such as a
      // gateway that says no for a moment, is tried again, a few times.
      if (response.statusCode === 401)
        this.#end(
          "error task-ended: this task of cloud AI has ended, or its token does not work, so nothing was done.",
        );
      else if ((this.#refused += 1) > MOST_REFUSED)
        this.#end(
          `error editor-unreachable: the server kept answering ${response.statusCode} to this task, so nothing was done.`,
        );
      ws.terminate();
    });
    ws.on("open", () => {
      this.#tries = 0;
      this.#refused = 0;
      ws.send(
        JSON.stringify({
          t: "hello",
          protocol: AI_RELAY_PROTOCOL,
          toolset: this.#options.toolset,
          list: this.#options.list,
          ...(this.#client && { client: this.#client }),
        }),
      );
    });
    ws.on("message", (data) => {
      const message = readAiMessage(fromAiRelay, textOf(data));
      if (message) this.#take(ws, message);
    });
    ws.on("error", () => {});
    ws.on("close", (code) => {
      if (this.#ws === ws) this.#ws = undefined;
      if (code === ENDED)
        this.#end("error task-ended: this task of cloud AI has ended, so nothing was done.");
      else if (code === PROTOCOL)
        this.#end(
          "error editor-outdated: the server speaks another version of this connection; nothing was done.",
        );
      else this.#again();
    });
  }

  #take(ws: WebSocket, message: FromAiRelay): void {
    switch (message.t) {
      case "welcome":
        if (message.task !== this.#options.task) {
          this.#end(
            "error task-ended: the token of this task is of another task, so nothing was done.",
          );
          ws.close();
          return;
        }
        this.#project = message.project;
        // What had no answer goes again, the same, saying where it went before.
        for (const pending of this.#calls.values()) this.#send(ws, pending);
        return;
      case "progress":
        this.#calls.get(message.call)?.progress?.(message.message);
        return;
      case "answer": {
        const pending = this.#calls.get(message.call);
        if (!pending) return;
        this.#calls.delete(message.call);
        pending.resolve(this.#answer(message.result));
        return;
      }
    }
  }

  #answer(result: Extract<FromAiRelay, { t: "answer" }>["result"]): CallAnswer {
    const project = this.#project ?? { id: "", name: "" };
    const origin = new URL(this.#options.server).origin;
    return {
      kind: "result",
      result,
      bound: {
        origin,
        project: {
          mode: "online",
          key: project.id,
          id: project.id,
          name: project.name,
          link: `${origin}/p/${encodeURIComponent(project.id)}`,
        },
      },
    };
  }

  #send(ws: WebSocket, pending: Pending): void {
    if (ws.readyState !== WebSocket.OPEN || !this.#project) return;
    const { request } = pending;
    ws.send(
      JSON.stringify({
        t: "call",
        call: request.call,
        answer: request.answer,
        tool: request.tool,
        args: request.args,
        ...(pending.sent && { again: true }),
      }),
    );
    pending.sent = true;
  }

  /** Back again, a little later each time, up to half a minute. */
  #again(): void {
    if (this.#closed || this.#ended || this.#timer) return;
    const wait = Math.min(30_000, 500 * 2 ** this.#tries);
    this.#tries += 1;
    this.#timer = setTimeout(() => {
      this.#timer = undefined;
      this.#connect();
    }, wait);
    this.#timer.unref?.();
  }

  #end(why: string): void {
    if (this.#ended) return;
    this.#ended = why;
    this.#options.log?.(`AnimaQuill: ${why}`);
    for (const pending of this.#calls.values())
      pending.resolve(this.#answer({ text: why, isError: true }));
    this.#calls.clear();
  }

  session(info: SessionInfo): void {
    this.#client = info.client;
  }

  end(): void {}

  call(request: CallRequest, signal?: AbortSignal, events: CallEvents = {}): Promise<CallAnswer> {
    if (this.#ended) return Promise.resolve(this.#answer({ text: this.#ended, isError: true }));
    return new Promise<CallAnswer>((resolve) => {
      const pending: Pending = { request, resolve, progress: events.progress, sent: false };
      this.#calls.set(request.call, pending);
      signal?.addEventListener(
        "abort",
        () => {
          const ws = this.#ws;
          if (ws?.readyState === WebSocket.OPEN && pending.sent)
            ws.send(JSON.stringify({ t: "cancel", call: request.call }));
        },
        { once: true },
      );
      const ws = this.#ws;
      if (ws) this.#send(ws, pending);
    });
  }

  async close(): Promise<void> {
    this.#closed = true;
    if (this.#timer) clearTimeout(this.#timer);
    for (const pending of this.#calls.values()) pending.resolve({ kind: "gone" });
    this.#calls.clear();
    this.#ws?.close();
  }
}

const isLocal = (host: string) =>
  host === "localhost" || host.endsWith(".localhost") || host === "127.0.0.1" || host === "[::1]";
