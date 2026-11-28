import { describe, expect, test } from "vitest";
import { Restarts, StillStopping, Stopping, type Running } from "./restarts.ts";

/**
 * Starting the API and the worker again (restarts.ts): never side by side with the ones before,
 * whose work finishes first; not while an export runs; and nothing left running once the backend
 * stops in the middle of it.
 */

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** The workers of a test: which run, and the archives of each project that run at a moment. */
class World {
  live = 0;
  launched = 0;
  readonly archiving = new Map<string, number>();
  /** The most archives of one project that ran at the same time. */
  most = 0;

  /** A worker, archiving `project` for `ms` from the start; stopping waits for that. */
  worker(project: string | undefined, ms: number): Running {
    this.live += 1;
    this.launched += 1;
    const archive = project === undefined ? Promise.resolve() : this.archive(project, ms);
    let stopped = false;
    return {
      stop: async () => {
        await archive;
        if (!stopped) this.live -= 1;
        stopped = true;
      },
    };
  }

  async archive(project: string, ms: number) {
    const now = (this.archiving.get(project) ?? 0) + 1;
    this.archiving.set(project, now);
    this.most = Math.max(this.most, now);
    await wait(ms);
    this.archiving.set(project, (this.archiving.get(project) ?? 1) - 1);
  }
}

describe("starting the API and the worker again", () => {
  test("waits for an archive of five seconds to finish: one project is never archived twice at once", async () => {
    const world = new World();
    const restarts = new Restarts({
      first: world.worker("p-film", 5000),
      // The new worker takes the same project up at once, as a queued archive would be.
      launch: async () => world.worker("p-film", 100),
    });
    await wait(50);
    const started = Date.now();
    await restarts.restart();
    expect(Date.now() - started).toBeGreaterThanOrEqual(4800);
    await wait(200);
    expect(world.most).toBe(1);
    expect(world.live).toBe(1);
  }, 15_000);

  test("starts nothing where the ones before do not stop in time, and says so", async () => {
    const world = new World();
    const restarts = new Restarts({
      first: world.worker("p-film", 2000),
      launch: async () => world.worker(undefined, 0),
      stopMs: 300,
    });
    await expect(restarts.restart()).rejects.toBeInstanceOf(StillStopping);
    expect(world.launched).toBe(1);
    expect(restarts.running).toBeUndefined();
    await wait(2000);
    expect(world.most).toBe(1);
  });

  test("stopping the backend while it starts again leaves nothing running", async () => {
    const world = new World();
    const restarts = new Restarts({
      first: world.worker(undefined, 0),
      launch: async () => {
        await wait(300);
        return world.worker(undefined, 0);
      },
    });
    const restarting = restarts.restart();
    await wait(50);
    expect(await restarts.stop(2500)).toBe(true);
    await restarting.catch(() => {});
    expect(world.live).toBe(0);
    // Once stopped, nothing starts again.
    await expect(restarts.restart()).rejects.toBeInstanceOf(Stopping);
    expect(world.live).toBe(0);
  });

  test("stopping before a restart got to start anything starts nothing", async () => {
    const world = new World();
    const restarts = new Restarts({
      first: world.worker("p", 300),
      launch: async () => world.worker(undefined, 0),
    });
    const restarting = restarts.restart();
    await restarts.stop(2500);
    await expect(restarting).rejects.toBeInstanceOf(Stopping);
    expect(world.launched).toBe(1);
    expect(world.live).toBe(0);
  });

  test("an export that runs ends first; none begins while it starts again", async () => {
    const world = new World();
    const order: string[] = [];
    const restarts = new Restarts({
      first: world.worker(undefined, 0),
      launch: async () => {
        order.push("launched");
        await wait(200);
        return world.worker(undefined, 0);
      },
    });
    const exported = restarts.export(async () => {
      await wait(400);
      order.push("exported");
      return "done";
    });
    expect(exported).toBeDefined();
    const restarting = restarts.restart();
    await wait(450);
    // Starting again now: an export is turned away, for the page to try again.
    expect(restarts.export(async () => "again")).toBeUndefined();
    await restarting;
    expect(await exported).toBe("done");
    expect(order).toEqual(["exported", "launched"]);
    expect(await restarts.export(async () => "after")).toBe("after");
  });
});
