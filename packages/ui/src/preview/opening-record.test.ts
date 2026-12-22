import { ProjectStore, sceneSourceOf } from "@animaquill/core";
import { sceneKey } from "@animaquill/render";
import { createProject } from "@animaquill/schema";
import { beforeEach, describe, expect, it } from "vitest";
import { FINE_AFTER_MS, OpeningRecord, heldScenes, type RecordStorage } from "./opening-record.ts";

/** What the tabs of one browser share. */
class Browser {
  readonly kept = new Map<string, string>();
  readonly held = new Set<string>();
  now = 1_000_000;
  #windows = 0;

  readonly storage: RecordStorage = ((kept) => ({
    get length() {
      return kept.size;
    },
    key: (index) => [...kept.keys()][index] ?? null,
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => void kept.set(key, value),
    removeItem: (key) => void kept.delete(key),
  }))(this.kept);

  /** A tab, and what a crash of it leaves: its lock goes, and it gets to do nothing. */
  tab({ discarded = false, locks = true } = {}) {
    this.#windows += 1;
    const window = `w${this.#windows}`;
    let mine: string | undefined;
    const record = new OpeningRecord({
      storage: this.storage,
      locks: locks
        ? ({
            request: (name: string, run: () => Promise<unknown>) => {
              mine = name;
              this.held.add(name);
              return run();
            },
            query: () => Promise.resolve({ held: [...this.held].map((name) => ({ name })) }),
          } as unknown as Pick<LockManager, "request" | "query">)
        : undefined,
      window,
      now: () => this.now,
      discarded,
    });
    const crash = () => void this.held.delete(mine ?? "");
    const leave = () => {
      record.gone();
      crash();
    };
    return { record, crash, leave };
  }
}

let browser: Browser;
beforeEach(() => {
  browser = new Browser();
});

/** A tab that opened the project and went down while scenes ran. */
async function crashed(scenes: readonly string[], project = "p") {
  const { record, crash } = browser.tab();
  await record.open(project);
  record.starting(scenes);
  crash();
}

describe("the record of an opening", () => {
  it("of a window that is gone holds back the scenes that ran", async () => {
    await crashed(["a@1", "b@1"]);
    expect(await browser.tab().record.open("p")).toEqual(["a@1", "b@1"]);
  });

  it("of another window that is open says nothing, also when both open at once", async () => {
    const one = browser.tab().record;
    const two = browser.tab().record;
    const opened = [one.open("p"), two.open("p")];
    expect(await Promise.all(opened)).toEqual([[], []]);
    one.starting(["a@1"]);
    two.starting(["a@1"]);
    expect(await browser.tab().record.open("p")).toEqual([]);
    // And it is still there for when that window does go down.
    expect(browser.kept.size).toBe(2);
  });

  it("is of its own project only, and waits for it", async () => {
    await crashed(["a@1"]);
    expect(await browser.tab().record.open("other")).toEqual([]);
    expect(await browser.tab().record.open("p")).toEqual(["a@1"]);
  });

  it("goes when the page goes as pages do", async () => {
    const { record, leave } = browser.tab();
    await record.open("p");
    record.starting(["a@1"]);
    expect(browser.kept.size).toBe(1);
    leave();
    expect(browser.kept.size).toBe(0);
    expect(await browser.tab().record.open("p")).toEqual([]);
  });

  it("goes once the compositor went on answering, for each scene by itself", async () => {
    const { record, crash } = browser.tab();
    await record.open("p");
    record.starting(["a@1"]);
    browser.now += FINE_AFTER_MS - 1;
    record.starting(["a@1", "b@1"]);
    record.answered();
    browser.now += 1;
    record.answered();
    // One that ran for long enough is not written down again.
    record.starting(["a@1", "b@1"]);
    crash();
    expect(await browser.tab().record.open("p")).toEqual(["b@1"]);
  });

  it("does not count where the browser put the page away by itself", async () => {
    await crashed(["a@1"]);
    expect(await browser.tab({ discarded: true }).record.open("p")).toEqual([]);
    expect(await browser.tab().record.open("p")).toEqual([]);
  });

  it("is not kept without locks, which could not tell a crash", async () => {
    const { record } = browser.tab({ locks: false });
    expect(await record.open("p")).toEqual([]);
    record.starting(["a@1"]);
    expect(browser.kept.size).toBe(0);
  });

  it("does not mind what is not a record", async () => {
    browser.kept.set("animaquill.opening.x", "{");
    browser.kept.set("animaquill.held-scenes.p", '{"project":"p","scenes":[1,"a@1"]}');
    expect(await browser.tab().record.open("p")).toEqual(["a@1"]);
  });
});

describe("scenes that are held back", () => {
  it("stay so over reloads until people open them", async () => {
    await crashed(["a@1", "b@1"]);
    const second = browser.tab();
    expect(await second.record.open("p")).toHaveLength(2);
    second.leave();
    const third = browser.tab();
    expect(await third.record.open("p")).toHaveLength(2);
    third.record.release(["a@1"]);
    third.leave();
    expect(await browser.tab().record.open("p")).toEqual(["b@1"]);
  });

  it("are held back again when opening them takes the page down again", async () => {
    await crashed(["a@1", "b@1"]);
    const { record, crash } = browser.tab();
    await record.open("p");
    record.release(["b@1"]);
    record.starting(["b@1"]);
    crash();
    expect(new Set(await browser.tab().record.open("p"))).toEqual(new Set(["a@1", "b@1"]));
  });

  it("are those of the project whose code is still the same", () => {
    const store = ProjectStore.create(createProject({ name: "p" }));
    const made = store.execute({
      type: "scene.add",
      params: {
        id: "s",
        manifest: { name: "场景", entry: "index.html", runtime: 1 },
        files: { "index.html": "<p>场景</p>" },
      },
    });
    expect(made.ok).toBe(true);
    const revision = sceneSourceOf(store.getState(), "s")?.revision ?? "";
    const held = [sceneKey("s", revision), sceneKey("s", "older"), sceneKey("gone", "1")];
    expect(heldScenes(store.getState(), held)).toEqual(["s"]);
  });
});
