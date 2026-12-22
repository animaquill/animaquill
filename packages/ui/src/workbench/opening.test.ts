import type { ProjectStore } from "@animaquill/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Emitter } from "./emitter.ts";
import { ProjectOpening } from "./opening.ts";

/** The open project, as a test says. */
class TestSession {
  readonly #emitter = new Emitter();
  #snapshot: { store?: ProjectStore; key?: string } = {};
  subscribe = this.#emitter.subscribe;
  getSnapshot = () => this.#snapshot;
  open(key: string): ProjectStore {
    const store = { key } as unknown as ProjectStore;
    this.#snapshot = { store, key };
    this.#emitter.emit();
    return store;
  }
  close(): void {
    this.#snapshot = {};
    this.#emitter.emit();
  }
}

function deferred() {
  let resolve = () => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/** An opening with everything a test watches, in the order it happened. */
function opening({
  folder = false,
  undo = () => Promise.resolve(),
}: {
  readonly folder?: boolean;
  readonly undo?: () => Promise<void>;
} = {}) {
  const session = new TestSession();
  const events: string[] = [];
  const flow = new ProjectOpening({
    session,
    undoLoaded: async () => {
      events.push("undo asked");
      await undo();
      events.push("undo taken up");
    },
    isFolder: () => folder,
    timing: { folderMs: 1000, undoMs: 500 },
  });
  flow.subscribe(() => {
    const { key, step } = flow.getSnapshot();
    if (step === "live") events.push(`live ${key}`);
  });
  /** What the folder does as it starts, which a test says is over. */
  const folderStart = (name = "folder") => {
    const started = deferred();
    return {
      start: async () => {
        events.push(`${name} started`);
        await started.promise;
        events.push(`${name} compared`);
      },
      compared: started.resolve,
    };
  };
  return { session, events, flow, folderStart };
}

/** Lets what waits for nothing but promises go on. */
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("opening a project", () => {
  it("takes up what the browser kept, then the folder, then goes live", async () => {
    const undo = deferred();
    const { session, events, flow, folderStart } = opening({
      folder: true,
      undo: () => undo.promise,
    });
    const store = session.open("p");
    expect(flow.getSnapshot()).toEqual({ key: "p", step: "log" });
    const folder = folderStart();
    const attached = flow.folder(store, folder.start);
    await settle();
    // Nothing of the folder before the undo logs.
    expect(events).toEqual(["undo asked"]);
    undo.resolve();
    await settle();
    expect(flow.getSnapshot().step).toBe("folder");
    expect(events.at(-1)).toBe("folder started");
    expect(flow.isLive(store)).toBe(false);
    folder.compared();
    await attached;
    await settle();
    expect(flow.isLive(store)).toBe(true);
    expect(events).toEqual([
      "undo asked",
      "undo taken up",
      "folder started",
      "folder compared",
      "live p",
    ]);
  });

  it("does not wait for the undo logs for ever", async () => {
    const { session, events, flow } = opening({ undo: () => new Promise(() => {}) });
    session.open("p");
    await vi.advanceTimersByTimeAsync(499);
    expect(flow.getSnapshot().step).toBe("log");
    await vi.advanceTimersByTimeAsync(1);
    expect(events).toEqual(["undo asked", "live p"]);
  });

  it("goes on without a folder that does not come, and starts it should it come after all", async () => {
    const { session, events, flow, folderStart } = opening({ folder: true });
    const store = session.open("p");
    await vi.advanceTimersByTimeAsync(999);
    expect(flow.getSnapshot().step).toBe("log");
    await vi.advanceTimersByTimeAsync(1);
    expect(events.at(-1)).toBe("live p");
    void flow.folder(store, folderStart().start);
    expect(events.at(-1)).toBe("folder started");
  });

  it("waits for nothing of a project that is no folder", async () => {
    const { session, events, flow } = opening();
    const store = session.open("p");
    await settle();
    expect(flow.isLive(store)).toBe(true);
    expect(events).toEqual(["undo asked", "undo taken up", "live p"]);
  });

  it("starts nothing of a project that closed while it waited", async () => {
    const { session, events, flow, folderStart } = opening({
      folder: true,
      undo: () => new Promise(() => {}),
    });
    const store = session.open("p");
    const attached = flow.folder(store, folderStart().start);
    session.close();
    await attached;
    await vi.advanceTimersByTimeAsync(5000);
    expect(events).toEqual(["undo asked"]);
    expect(flow.isLive(store)).toBe(false);
    expect(flow.getSnapshot().step).toBeUndefined();
    // Its folder, should it come late, does not start either.
    await flow.folder(store, folderStart("late").start);
    expect(events).not.toContain("late started");
  });

  it("starts nothing of a project that is being left, as its parts close one by one", async () => {
    const { session, events, flow, folderStart } = opening({
      folder: true,
      undo: () => new Promise(() => {}),
    });
    const store = session.open("p");
    const attached = flow.folder(store, folderStart().start);
    flow.giveUp();
    await attached;
    await vi.advanceTimersByTimeAsync(5000);
    expect(events).toEqual(["undo asked"]);
    expect(flow.isLive(store)).toBe(false);
    await flow.folder(store, folderStart("late").start);
    expect(events).not.toContain("late started");
  });

  it("goes on with the next project as it opens", async () => {
    const { session, events, flow, folderStart } = opening({ folder: true });
    const first = session.open("p");
    void flow.folder(first, folderStart("first").start);
    const next = session.open("q");
    const folder = folderStart("next");
    void flow.folder(next, folder.start);
    await settle();
    expect(events).not.toContain("first started");
    expect(events.at(-1)).toBe("next started");
    folder.compared();
    await settle();
    expect(flow.isLive(next)).toBe(true);
    expect(flow.isLive(first)).toBe(false);
  });

  it("starts the folder of a project that is open already at once", async () => {
    const { session, events, flow, folderStart } = opening();
    const store = session.open("p");
    await settle();
    // It moved into a folder.
    void flow.folder(store, folderStart().start);
    expect(events.at(-1)).toBe("folder started");
  });

  it("goes live where comparing the folder failed", async () => {
    const { session, events, flow } = opening({ folder: true });
    const store = session.open("p");
    const attached = flow.folder(store, async () => {
      events.push("folder started");
      throw new Error("the folder is not there");
    });
    await expect(attached).rejects.toThrow();
    await settle();
    expect(events.at(-1)).toBe("live p");
  });
});
