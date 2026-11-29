import { randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { link, mkdir, open, readFile, rm, stat, utimes } from "node:fs/promises";
import { hostname } from "node:os";
import { join } from "node:path";
import { request } from "node:http";
import { writePrivate } from "./data-dir.ts";
import { isAlive } from "./postgres.ts";

/**
 * One backend for a data folder (design O4 of AnimaQuill Cloud, section 1): `lock`, made with
 * `wx`, says which process has it; `backend.json`, written once the backend answers, says how the
 * command line of the same user reaches it (`npx animaquill open`, and a second `npx animaquill`,
 * which then opens the editor of the first in place of starting). Both 600. The admin key changes
 * with every start, and so does the instance.
 */

export const LOCK_FILE = "lock";
export const BACKEND_FILE = "backend.json";
export const BACKEND_FORMAT = 1;

export interface LockNote {
  readonly pid: number;
  readonly instance: string;
  readonly startedAt: number;
  /**
   * The name of the computer the process runs on, or of its container (its id, in Docker):
   * process numbers say something only of processes of the same one. Missing in locks of versions
   * before, which are taken as of this one.
   */
  readonly host?: string;
}

export interface BackendNote {
  readonly format: typeof BACKEND_FORMAT;
  readonly instance: string;
  readonly pid: number;
  readonly version: string;
  readonly port: number;
  /** The editor's site, which the admin routes are asked by (`Host`). */
  readonly origin: string;
  readonly adminKey: string;
  readonly startedAt: number;
}

export const newInstance = () => randomBytes(16).toString("base64url");
export const newAdminKey = () => randomBytes(32).toString("base64url");

/** A start that holds the lock: lets it go as it stops. */
export interface HeldLock {
  readonly note: LockNote;
  /** Writes `backend.json`, once the backend answers. */
  announce(backend: Omit<BackendNote, "format" | "instance" | "pid" | "startedAt">): Promise<void>;
  release(): Promise<void>;
}

/** Another start has the folder, and answers: the editor of that one is what to open. */
export interface Running {
  readonly kind: "running";
  readonly backend: BackendNote;
}

/**
 * Another start has the folder, and does not answer; or one on another computer or in another
 * container (`host`), whose lock is kept fresh (`HEARTBEAT_MS`): it runs, and nothing here can ask it.
 */
export class LockHeld extends Error {
  override name = "LockHeld";
  readonly pid: number;
  readonly host: string | undefined;
  constructor(pid: number, host?: string) {
    super(
      host === undefined
        ? `the data folder is held by process ${pid}, which does not answer`
        : `the data folder is held by process ${pid} on ${host}, which keeps its lock fresh`,
    );
    this.pid = pid;
    this.host = host;
  }
}

/**
 * How often a start that holds the lock says it is still there, by the time of the lock's file;
 * and how long one of another computer or container is given since, before its lock counts as
 * left behind (as by a container that was made again after a crash).
 */
export const HEARTBEAT_MS = 10_000;
export const HEARTBEAT_STALE_MS = 60_000;
/**
 * How long the lock may not be kept fresh (its file not to be read or touched) before the start
 * that holds it takes it as lost: well before `HEARTBEAT_STALE_MS`, after which another may take it.
 */
export const LOST_AFTER_MS = 30_000;

/** Why a start that held the lock does not any more, see `LockOptions.onLost`. */
export type LockLost =
  /** Another start has it now: of that computer or container, where it says. */
  | { readonly kind: "taken"; readonly host?: string | undefined }
  /** It could not be kept fresh for `LOST_AFTER_MS`: another may take it any moment. */
  | { readonly kind: "unkept"; readonly error: string };

/**
 * How long a start that holds the lock has to answer, from its start: the first start makes the
 * database, which on Windows with a virus scanner looking at every new file can take minutes;
 * only a lock older than this whose process is alive and does not answer is taken over (as of a
 * process whose number another one has now, after a restart of the computer).
 */
export const STARTING_MS = 5 * 60_000;
/** How long one that wrote `backend.json` has to answer a ping. */
const ANSWER_MS = 10_000;

export interface LockOptions {
  readonly now?: () => number;
  readonly wait?: (ms: number) => Promise<void>;
  /** Told once where another start is starting, and this one waits for it. */
  readonly waiting?: ((pid: number) => void) | undefined;
  /** Asks a backend who it is: `ping` unless said. */
  readonly ping?: (backend: BackendNote) => Promise<"ours" | "other" | "refused">;
  /** The name of this computer or container: `os.hostname()` unless said. */
  readonly host?: string;
  /** How often the lock is kept fresh while held: `HEARTBEAT_MS` unless said. */
  readonly heartbeatMs?: number;
  /**
   * The lock, once held, is not this start's any more (`LockLost`): it has to stop writing to the
   * folder at once. Told once, and then the lock is let be. Nothing is told unless given.
   */
  readonly onLost?: ((lost: LockLost) => void) | undefined;
  /** Only tests: how the lock's file is kept fresh, and how long it may fail. */
  readonly touch?: ((path: string) => Promise<void>) | undefined;
  readonly lostAfterMs?: number | undefined;
}

const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/**
 * The locks this process made. One of this process's number that it did not make is of a process
 * before it with the same number, which is gone: as in a container started again, where the
 * process has the same number every time.
 */
const madeHere = new Set<string>();

async function readJson<T>(path: string): Promise<T | undefined> {
  try {
    return JSON.parse(await readFile(path, "utf8")) as T;
  } catch {
    return undefined;
  }
}

/**
 * Takes the lock of `dir` for this process, or says which start has it. A lock of a process that
 * is gone, or of one that is no backend of ours (its number given to another process since, as
 * after a restart: nothing answers where it says), is taken over.
 */
export async function takeLock(
  dir: string,
  options: LockOptions = {},
): Promise<HeldLock | Running> {
  const now = options.now ?? Date.now;
  const wait = options.wait ?? sleep;
  const ask = options.ping ?? ping;
  const lockPath = join(dir, LOCK_FILE);
  const backendPath = join(dir, BACKEND_FILE);
  const host = options.host ?? hostname();
  for (let round = 0; round < 20; round++) {
    const note: LockNote = { pid: process.pid, instance: newInstance(), startedAt: now(), host };
    if (await makeLock(lockPath, note)) {
      madeHere.add(note.instance);
      return held(note, lockPath, backendPath, {
        heartbeatMs: options.heartbeatMs ?? HEARTBEAT_MS,
        lostAfterMs: options.lostAfterMs ?? LOST_AFTER_MS,
        onLost: options.onLost,
        touch: options.touch ?? touchFile,
      });
    }
    const seen = await readFile(lockPath, "utf8").catch(() => undefined);
    if (seen === undefined) continue;
    let other: LockNote | undefined;
    try {
      other = JSON.parse(seen) as LockNote;
    } catch {
      other = undefined;
    }
    if (!other) {
      // Nothing of it to read: on a disk without links (FAT) a lock is written after it is made,
      // so its writer gets a moment before it is taken as one that was never written whole.
      await wait(UNREADABLE_MS);
      if ((await readFile(lockPath, "utf8").catch(() => undefined)) !== seen) continue;
      await takeOver(lockPath, seen, wait);
      continue;
    }
    if (other.host !== undefined && other.host !== host) {
      // Of another computer or container on the same folder (a volume, a share), or of this
      // computer before its name changed (as a laptop's does with its network): its process is
      // none to look at here. Its admin routes answer where it is this computer's; else only a
      // lock nobody keeps fresh goes.
      const backend = await readJson<BackendNote>(backendPath);
      if (backend?.instance === other.instance && (await ask(backend)) === "ours")
        return { kind: "running", backend };
      const stale = await heartbeatStopped(lockPath, seen, { now, wait });
      if (stale !== false) {
        await takeOver(lockPath, seen, wait, stale);
        continue;
      }
      throw new LockHeld(other.pid, other.host);
    }
    if (
      !Number.isInteger(other.pid) ||
      !isAlive(other.pid) ||
      (other.pid === process.pid && !madeHere.has(other.instance))
    ) {
      // A process that is gone, or a lock that says nothing of one: taken over.
      await takeOver(lockPath, seen, wait);
      continue;
    }
    // Alive: a backend that is starting, or one that runs, or a process of that number that is
    // nothing of ours.
    const found = await answerOf(other, backendPath, { now, wait, ask, waiting: options.waiting });
    if (found.kind === "running") return found;
    if (found.kind === "silent") throw new LockHeld(other.pid);
    await takeOver(lockPath, seen, wait);
  }
  throw new Error("the lock of the data folder could not be taken");
}

/**
 * Makes the lock, whole or not at all: written into a file of its own, then linked to its name,
 * which fails where there is one. A disk without links (FAT, exFAT) gets it made with `wx`.
 */
async function makeLock(lockPath: string, note: LockNote): Promise<boolean> {
  const text = JSON.stringify(note);
  const temporary = `${lockPath}.${note.instance}.tmp`;
  const file = await open(
    temporary,
    constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL,
    0o600,
  );
  try {
    await file.writeFile(text);
    await file.sync();
  } finally {
    await file.close();
  }
  try {
    await link(temporary, lockPath);
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "EEXIST") return false;
    if (code !== "EPERM" && code !== "ENOTSUP" && code !== "EXDEV" && code !== "ENOSYS")
      throw error;
  } finally {
    await rm(temporary, { force: true });
  }
  try {
    const direct = await open(
      lockPath,
      constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL,
      0o600,
    );
    try {
      await direct.writeFile(text);
      await direct.sync();
    } finally {
      await direct.close();
    }
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw error;
  }
}

/** How long a lock that cannot be read is given, to be written, before it is taken over. */
export const UNREADABLE_MS = 2000;

/** How long one that takes a lock over may hold the right to: one older was left by a crash. */
const TAKING_MS = 30_000;

/**
 * Takes away a lock that was `seen` as it is, and nothing else: one start at a time takes over (the
 * folder `lock.taking`, made or not at all), and only a lock that is still what it read goes. Two
 * starts after a crash never take each other's new lock away.
 */
export async function takeOver(
  lockPath: string,
  seen: string,
  wait: (ms: number) => Promise<void> = sleep,
  /**
   * The time of the lock's file as it was found left behind: one kept fresh since (its start
   * woke up just then) is not taken.
   */
  freshAtMost?: number,
): Promise<void> {
  const guard = `${lockPath}.taking`;
  try {
    await mkdir(guard, { mode: 0o700 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    const age = Date.now() - ((await stat(guard).catch(() => undefined))?.mtimeMs ?? Date.now());
    if (age > TAKING_MS) await rm(guard, { recursive: true, force: true });
    else await wait(200);
    return;
  }
  try {
    const [now, found] = await Promise.all([
      readFile(lockPath, "utf8").catch(() => undefined),
      stat(lockPath).catch(() => undefined),
    ]);
    const kept = freshAtMost !== undefined && found !== undefined && found.mtimeMs > freshAtMost;
    if (now === seen && !kept) await rm(lockPath, { force: true });
  } finally {
    await rm(guard, { recursive: true, force: true });
  }
}

async function answerOf(
  other: LockNote,
  backendPath: string,
  {
    now,
    wait,
    ask,
    waiting,
  }: {
    waiting?: ((pid: number) => void) | undefined;
    now: () => number;
    wait: (ms: number) => Promise<void>;
    ask: NonNullable<LockOptions["ping"]>;
  },
): Promise<Running | { kind: "silent" } | { kind: "notOurs" }> {
  // One that is starting writes backend.json once it answers.
  let told = false;
  for (;;) {
    const backend = await readJson<BackendNote>(backendPath);
    if (backend?.instance === other.instance) {
      const until = now() + ANSWER_MS;
      for (;;) {
        const said = await ask(backend);
        if (said === "ours") return { kind: "running", backend };
        if (now() >= until) return said === "refused" ? { kind: "notOurs" } : { kind: "silent" };
        await wait(500);
      }
    }
    if (now() - other.startedAt >= STARTING_MS) return { kind: "notOurs" };
    if (!told) waiting?.(other.pid);
    told = true;
    await wait(500);
  }
}

/** The time the lock's file was last kept fresh, or undefined where it is not that lock any more. */
async function freshAt(lockPath: string, seen: string): Promise<number | undefined> {
  const [text, found] = await Promise.all([
    readFile(lockPath, "utf8").catch(() => undefined),
    stat(lockPath).catch(() => undefined),
  ]);
  return text === seen && found ? found.mtimeMs : undefined;
}

/**
 * Whether a lock of another computer or container is left behind: not kept fresh for
 * `HEARTBEAT_STALE_MS`, and then the time of its file as found so (false where it is not). One
 * that looks fresh is watched until it is kept fresh again (it runs) or goes stale (it was left by
 * a crash just now); a lock that changed meanwhile is looked at again.
 */
async function heartbeatStopped(
  lockPath: string,
  seen: string,
  { now, wait }: { now: () => number; wait: (ms: number) => Promise<void> },
): Promise<number | false> {
  const first = await freshAt(lockPath, seen);
  if (first === undefined) return false;
  for (;;) {
    const at = await freshAt(lockPath, seen);
    if (at === undefined) return false;
    if (at > first) return false;
    if (now() - at > HEARTBEAT_STALE_MS) return at;
    await wait(1000);
  }
}

const touchFile = async (path: string) => {
  const at = new Date();
  await utimes(path, at, at);
};

function held(
  note: LockNote,
  lockPath: string,
  backendPath: string,
  {
    heartbeatMs,
    lostAfterMs,
    onLost,
    touch,
  }: {
    heartbeatMs: number;
    lostAfterMs: number;
    onLost: LockOptions["onLost"];
    touch: (path: string) => Promise<void>;
  },
): HeldLock {
  // Kept fresh while held, as starts on other computers or containers tell a running one by it,
  // and only while it is still this start's lock. One taken by another meanwhile (as while this
  // process was paused for longer than `HEARTBEAT_STALE_MS`), or not kept fresh for a while, is
  // lost: said once, and let be.
  let keptAt = Date.now();
  let lost = false;
  let beating = false;
  const lose = (why: LockLost) => {
    if (lost) return;
    lost = true;
    clearInterval(beat);
    onLost?.(why);
  };
  const beatOnce = async () => {
    if (lost || beating) return;
    beating = true;
    try {
      const text = await readFile(lockPath, "utf8").catch((error: NodeJS.ErrnoException) =>
        error.code === "ENOENT" ? "" : Promise.reject(error),
      );
      let lock: LockNote | undefined;
      try {
        lock = JSON.parse(text) as LockNote;
      } catch {
        lock = undefined;
      }
      if (lock?.instance !== note.instance) {
        lose({ kind: "taken", host: lock?.host });
        return;
      }
      await touch(lockPath);
      keptAt = Date.now();
    } catch (error) {
      if (Date.now() - keptAt >= lostAfterMs)
        lose({ kind: "unkept", error: (error as Error).message });
    } finally {
      beating = false;
    }
  };
  const beat = setInterval(() => void beatOnce(), heartbeatMs);
  beat.unref();
  return {
    note,
    async announce(backend) {
      const full: BackendNote = {
        format: BACKEND_FORMAT,
        instance: note.instance,
        pid: note.pid,
        startedAt: note.startedAt,
        ...backend,
      };
      await writePrivate(backendPath, `${JSON.stringify(full, null, 2)}\n`);
    },
    async release() {
      clearInterval(beat);
      const backend = await readJson<BackendNote>(backendPath);
      if (backend?.instance === note.instance) await rm(backendPath, { force: true });
      const lock = await readJson<LockNote>(lockPath);
      if (lock?.instance === note.instance) await rm(lockPath, { force: true });
    },
  };
}

/** Reads `backend.json` of a data folder, where there is one. */
export const readBackend = (dir: string) => readJson<BackendNote>(join(dir, BACKEND_FILE));

/** Asks the admin routes of a backend (routes.ts of `@animaquill/server`'s local/). */
export function adminRequest(
  backend: BackendNote,
  method: "GET" | "POST",
  path: "ping" | "open" | "export",
  timeoutMs = 3000,
  json?: unknown,
): Promise<{ status: number; body: unknown } | "refused"> {
  const payload = json === undefined ? undefined : Buffer.from(JSON.stringify(json));
  return new Promise((done) => {
    const sent = request(
      {
        host: "127.0.0.1",
        port: backend.port,
        method,
        path: `/api/local/admin/${path}`,
        headers: {
          host: new URL(backend.origin).host,
          authorization: `Bearer ${backend.adminKey}`,
          ...(method === "POST" && { "content-length": String(payload?.length ?? 0) }),
          ...(payload && { "content-type": "application/json" }),
        },
        timeout: timeoutMs,
      },
      (response) => {
        let text = "";
        response.setEncoding("utf8");
        response.on("data", (chunk: string) => (text += chunk));
        response.on("end", () => {
          let body: unknown;
          try {
            body = JSON.parse(text);
          } catch {
            body = undefined;
          }
          done({ status: response.statusCode ?? 0, body });
        });
        response.on("error", () => done({ status: 0, body: undefined }));
      },
    );
    sent.on("timeout", () => sent.destroy(new Error("timeout")));
    sent.on("error", (error: NodeJS.ErrnoException) =>
      done(error.code === "ECONNREFUSED" ? "refused" : { status: 0, body: undefined }),
    );
    sent.end(payload);
  });
}

/** Whether the backend of a note answers as that start. */
export async function ping(backend: BackendNote): Promise<"ours" | "other" | "refused"> {
  const answer = await adminRequest(backend, "GET", "ping");
  if (answer === "refused") return "refused";
  const body = answer.body as { instance?: unknown } | undefined;
  return answer.status === 200 && body?.instance === backend.instance ? "ours" : "other";
}
