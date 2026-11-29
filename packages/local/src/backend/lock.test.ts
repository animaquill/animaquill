import { mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import {
  HEARTBEAT_STALE_MS,
  STARTING_MS,
  UNREADABLE_MS,
  takeOver,
  BACKEND_FILE,
  type LockLost,
  LOCK_FILE,
  LockHeld,
  takeLock,
  type BackendNote,
  type HeldLock,
} from "./lock.ts";

/**
 * One backend for a data folder: a second start finds the first and opens it, a lock of a process
 * that is gone or that is nothing of ours is taken over, and one that does not answer is said.
 */

const made: string[] = [];
const folder = () => {
  const dir = mkdtempSync(join(tmpdir(), "aq-lock-"));
  made.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A clock that the waits move on. */
const clock = () => {
  let now = 1_000_000;
  return { now: () => now, wait: async (ms: number) => void (now += ms) };
};

/** A process that is alive and not this one. */
const OTHER = process.ppid;

const lockOf = (dir: string, note: object) =>
  writeFileSync(join(dir, LOCK_FILE), JSON.stringify(note));
const backendOf = (dir: string, note: Partial<BackendNote>) =>
  writeFileSync(join(dir, BACKEND_FILE), JSON.stringify(note));

describe("the lock", () => {
  test("is taken, 600, and goes with what it wrote", async () => {
    const dir = folder();
    const lock = (await takeLock(dir)) as HeldLock;
    expect(lock.note.pid).toBe(process.pid);
    if (process.platform !== "win32")
      expect(statSync(join(dir, LOCK_FILE)).mode & 0o777).toBe(0o600);
    await lock.announce({
      version: "1",
      port: 7651,
      origin: "http://animaquill.localhost:7651",
      adminKey: "k",
    });
    const written = JSON.parse(readFileSync(join(dir, BACKEND_FILE), "utf8")) as BackendNote;
    expect(written).toMatchObject({
      format: 1,
      instance: lock.note.instance,
      pid: process.pid,
      adminKey: "k",
    });
    if (process.platform !== "win32")
      expect(statSync(join(dir, BACKEND_FILE)).mode & 0o777).toBe(0o600);
    await lock.release();
    expect(() => statSync(join(dir, LOCK_FILE))).toThrow();
    expect(() => statSync(join(dir, BACKEND_FILE))).toThrow();
  });

  test("of a process that is gone is taken over", async () => {
    const dir = folder();
    lockOf(dir, { pid: 2 ** 22 + 17, instance: "gone", startedAt: 0 });
    const lock = (await takeLock(dir)) as HeldLock;
    expect(lock.note.pid).toBe(process.pid);
  });

  test("of this process's number that it did not make is taken over at once (a container again)", async () => {
    // In a container started again the process has the number it had before, alive: this one.
    const dir = folder();
    const time = clock();
    lockOf(dir, { pid: process.pid, instance: "before", startedAt: time.now(), host: hostname() });
    const waited: number[] = [];
    const lock = (await takeLock(dir, {
      ...time,
      wait: async (ms) => void waited.push(ms),
      ping: async () => "refused",
    })) as HeldLock;
    expect(lock.note.instance).not.toBe("before");
    expect(waited).toEqual([]);
    // One it made itself is not: a second start in the same process finds the first.
    backendOf(dir, { instance: lock.note.instance, port: 7651, adminKey: "k", origin: "x" });
    const found = await takeLock(dir, { ...time, ping: async () => "ours" });
    expect(found).toMatchObject({ kind: "running" });
    await lock.release();
  });

  test("of this process's number on another computer or container that keeps it fresh is not taken", async () => {
    // A container on the same volume, whose process has this one's number as well: nothing to ask.
    const dir = folder();
    const time = clock();
    lockOf(dir, { pid: process.pid, instance: "there", startedAt: time.now(), host: "box-a" });
    const path = join(dir, LOCK_FILE);
    const fresh = (at: number) => utimesSync(path, at / 1000, at / 1000);
    fresh(time.now());
    const held = takeLock(dir, {
      now: time.now,
      host: "box-b",
      // It keeps its lock fresh meanwhile, as it runs.
      wait: async (ms) => {
        await time.wait(ms);
        fresh(time.now());
      },
      ping: async () => "refused",
    });
    await expect(held).rejects.toMatchObject({ name: "LockHeld", pid: process.pid, host: "box-a" });
    expect(JSON.parse(readFileSync(path, "utf8"))).toMatchObject({ instance: "there" });
  });

  test("of another computer or container that nobody keeps fresh is taken over", async () => {
    const dir = folder();
    const time = clock();
    lockOf(dir, { pid: process.pid, instance: "left", startedAt: 0, host: "box-a" });
    const path = join(dir, LOCK_FILE);
    // Fresh just now, then never again: a container made again after a crash.
    utimesSync(path, time.now() / 1000, time.now() / 1000);
    const lock = (await takeLock(dir, {
      ...time,
      host: "box-b",
      ping: async () => "refused",
    })) as HeldLock;
    expect(lock.note).toMatchObject({ pid: process.pid, host: "box-b" });
    expect(time.now()).toBeGreaterThan(1_000_000 + HEARTBEAT_STALE_MS);
    await lock.release();
  });

  test("of this computer by a name before (it changed meanwhile) that answers is found, not refused", async () => {
    const dir = folder();
    const time = clock();
    lockOf(dir, { pid: OTHER, instance: "first", startedAt: time.now(), host: "old-name" });
    backendOf(dir, { instance: "first", port: 7651, adminKey: "k", origin: "x" });
    const found = await takeLock(dir, { ...time, host: "new-name", ping: async () => "ours" });
    expect(found).toMatchObject({ kind: "running", backend: { instance: "first" } });
  });

  test("taken by another while this start slept (a container paused past the heartbeat) is said lost, and let be", async () => {
    const dir = folder();
    const told: LockLost[] = [];
    const lock = (await takeLock(dir, {
      heartbeatMs: 10,
      onLost: (lost) => told.push(lost),
    })) as HeldLock;
    const path = join(dir, LOCK_FILE);
    // Asleep for 70 s, as another container found the lock stale and took it.
    const theirs = JSON.stringify({ pid: 7, instance: "theirs", startedAt: 0, host: "box-b" });
    writeFileSync(path, theirs);
    await expect.poll(() => told, { timeout: 2000 }).toEqual([{ kind: "taken", host: "box-b" }]);
    // Said once; theirs stays theirs, also as this one stops.
    await new Promise((done) => setTimeout(done, 50));
    expect(told).toHaveLength(1);
    await lock.release();
    expect(readFileSync(path, "utf8")).toBe(theirs);
  });

  test("gone, or not to be kept fresh for a while, is said lost too", async () => {
    const gone = folder();
    const told: LockLost[] = [];
    const first = (await takeLock(gone, {
      heartbeatMs: 10,
      onLost: (lost) => told.push(lost),
    })) as HeldLock;
    rmSync(join(gone, LOCK_FILE));
    await expect.poll(() => told, { timeout: 2000 }).toEqual([{ kind: "taken", host: undefined }]);
    await first.release();

    const stuck = folder();
    const unkept: LockLost[] = [];
    let tries = 0;
    const second = (await takeLock(stuck, {
      heartbeatMs: 10,
      lostAfterMs: 100,
      touch: async () => {
        tries += 1;
        throw new Error("EIO: i/o error");
      },
      onLost: (lost) => unkept.push(lost),
    })) as HeldLock;
    await expect
      .poll(() => unkept, { timeout: 2000 })
      .toEqual([{ kind: "unkept", error: "EIO: i/o error" }]);
    // Not before it failed for the while it may.
    expect(tries).toBeGreaterThan(2);
    await second.release();
  });

  test("found stale is not taken where it was kept fresh since, as its start woke up", async () => {
    const dir = folder();
    lockOf(dir, { pid: 7, instance: "sleeper", startedAt: 0, host: "box-a" });
    const path = join(dir, LOCK_FILE);
    const seen = readFileSync(path, "utf8");
    utimesSync(path, 1000, 1000);
    const staleAt = statSync(path).mtimeMs;
    // Kept fresh again just between: it stays.
    utimesSync(path, 5000, 5000);
    await takeOver(path, seen, async () => {}, staleAt);
    expect(readFileSync(path, "utf8")).toBe(seen);
    // As it was found: it goes.
    await takeOver(path, seen, async () => {}, statSync(path).mtimeMs);
    expect(() => statSync(path)).toThrow();
  });

  test("is written with the name of this computer, and kept fresh while held", async () => {
    const dir = folder();
    const lock = (await takeLock(dir, { heartbeatMs: 20 })) as HeldLock;
    const path = join(dir, LOCK_FILE);
    expect(JSON.parse(readFileSync(path, "utf8"))).toMatchObject({ host: hostname() });
    utimesSync(path, 1000, 1000);
    await new Promise((done) => setTimeout(done, 200));
    expect(statSync(path).mtimeMs).toBeGreaterThan(Date.now() - 60_000);
    await lock.release();
  });

  test("of a backend that answers finds it", async () => {
    const dir = folder();
    const time = clock();
    lockOf(dir, { pid: OTHER, instance: "first", startedAt: time.now() });
    backendOf(dir, { instance: "first", port: 7651, adminKey: "k", origin: "x" });
    const found = await takeLock(dir, { ...time, ping: async () => "ours" });
    expect(found).toMatchObject({ kind: "running", backend: { instance: "first" } });
  });

  test("of one that is starting waits for it to answer", async () => {
    const dir = folder();
    const time = clock();
    lockOf(dir, { pid: OTHER, instance: "first", startedAt: time.now() });
    let asked = 0;
    const found = await takeLock(dir, {
      now: time.now,
      wait: async (ms) => {
        await time.wait(ms);
        // It answers after a few seconds of PostgreSQL.
        if (time.now() > 1_005_000)
          backendOf(dir, { instance: "first", port: 7651, adminKey: "k", origin: "x" });
      },
      ping: async () => (++asked > 0 ? "ours" : "refused"),
    });
    expect(found).toMatchObject({ kind: "running" });
  });

  test("of a process of that number that is nothing of ours is taken over", async () => {
    const dir = folder();
    const time = clock();
    // As after a restart: the number is another process's now, and nothing answers there.
    lockOf(dir, { pid: OTHER, instance: "before", startedAt: time.now() - 3_600_000 });
    backendOf(dir, { instance: "before", port: 7651, adminKey: "k", origin: "x" });
    const lock = (await takeLock(dir, { ...time, ping: async () => "refused" })) as HeldLock;
    expect(lock.note.pid).toBe(process.pid);
    // And without a backend.json, once it had its minute to start.
    const other = folder();
    lockOf(other, { pid: OTHER, instance: "x", startedAt: time.now() - STARTING_MS - 1000 });
    expect(
      ((await takeLock(other, { ...time, ping: async () => "ours" })) as HeldLock).note.pid,
    ).toBe(process.pid);
  });

  test("of a backend that is there and does not answer as itself is said, after ten seconds", async () => {
    const dir = folder();
    const time = clock();
    lockOf(dir, { pid: OTHER, instance: "first", startedAt: time.now() });
    backendOf(dir, { instance: "first", port: 7651, adminKey: "k", origin: "x" });
    const start = time.now();
    await expect(takeLock(dir, { ...time, ping: async () => "other" })).rejects.toEqual(
      new LockHeld(OTHER),
    );
    expect(time.now() - start).toBeGreaterThanOrEqual(10_000);
  });

  test("of one that is starting is waited for for minutes, as a first start on Windows may take", async () => {
    const dir = folder();
    const time = clock();
    lockOf(dir, { pid: OTHER, instance: "slow", startedAt: time.now() });
    const told: number[] = [];
    const found = await takeLock(dir, {
      now: time.now,
      wait: async (ms) => {
        await time.wait(ms);
        if (time.now() > 1_000_000 + 4 * 60_000)
          backendOf(dir, { instance: "slow", port: 7651, adminKey: "k", origin: "x" });
      },
      ping: async () => "ours",
      waiting: (pid) => told.push(pid),
    });
    expect(found).toMatchObject({ kind: "running" });
    expect(told).toEqual([OTHER]);
  });

  test("taken over by two at once, neither takes the other's new lock away", async () => {
    const dir = folder();
    const path = join(dir, LOCK_FILE);
    const stale = JSON.stringify({ pid: 2 ** 22 + 17, instance: "gone", startedAt: 0 });
    writeFileSync(path, stale);
    // A takes it over and makes its own; B read the stale one before, and takes over late.
    await takeOver(path, stale);
    const a = (await takeLock(dir)) as HeldLock;
    await takeOver(path, stale);
    expect(JSON.parse(readFileSync(path, "utf8"))).toMatchObject({ instance: a.note.instance });
    // And while one is taking over, the other waits for it.
    const { mkdirSync } = await import("node:fs");
    mkdirSync(`${path}.taking`);
    let waited = 0;
    await takeOver(path, readFileSync(path, "utf8"), async () => void (waited += 1));
    expect(waited).toBe(1);
    expect(JSON.parse(readFileSync(path, "utf8"))).toMatchObject({ instance: a.note.instance });
  });

  test("is written whole: nothing of it is there half written", async () => {
    const dir = folder();
    const lock = (await takeLock(dir)) as HeldLock;
    expect(JSON.parse(readFileSync(join(dir, LOCK_FILE), "utf8"))).toEqual(lock.note);
    const { readdirSync } = await import("node:fs");
    expect(readdirSync(dir).toSorted()).toEqual([LOCK_FILE]);
  });

  test("that cannot be read yet (a disk without links) is waited for, and taken over only if it stays so", async () => {
    // Written whole while it is waited for: the writer keeps it.
    const dir = folder();
    const path = join(dir, LOCK_FILE);
    writeFileSync(path, "");
    backendOf(dir, { instance: "writer", port: 7651, adminKey: "k", origin: "x" });
    const waited: number[] = [];
    const whole = JSON.stringify({ pid: process.ppid, instance: "writer", startedAt: 1_000_000 });
    const time = clock();
    const found = await takeLock(dir, {
      ...time,
      wait: async (ms) => {
        waited.push(ms);
        if (ms === UNREADABLE_MS) writeFileSync(path, whole);
        await time.wait(ms);
      },
      ping: async () => "ours",
    });
    expect(waited[0]).toBe(UNREADABLE_MS);
    expect(readFileSync(path, "utf8")).toBe(whole);
    expect(found).toMatchObject({ kind: "running" });
    // Still empty after the wait: left by a crash, taken over.
    const other = folder();
    writeFileSync(join(other, LOCK_FILE), "{");
    const waitedAgain: number[] = [];
    const lock = (await takeLock(other, {
      now: time.now,
      wait: async (ms) => void waitedAgain.push(ms),
    })) as HeldLock;
    expect(waitedAgain[0]).toBe(UNREADABLE_MS);
    expect(lock.note.pid).toBe(process.pid);
  });
});
