import { IDBFactory } from "fake-indexeddb";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  browserPersistence,
  createHost,
  DEVICE_SETTINGS,
  pathOf,
  PROJECTS_HERE_KEY,
  projectOfPath,
  renewAddress,
} from "./browser.ts";
import { SCRATCH_FOLDER } from "./growing.ts";
import { RELAY_PORTS_KEY, RELAY_TRUST_KEY } from "./scope.ts";

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
    key: (index: number) => [...values.keys()][index] ?? null,
    get length() {
      return values.size;
    },
  } as Storage;
}

const keysOf = (storage: Storage) =>
  Array.from({ length: storage.length }, (_, index) => storage.key(index)).toSorted();

/** Locks nobody else has, which note what they are called. */
function notedLocks() {
  const names = new Set<string>();
  const locks = {
    request: async (name: string, ...rest: unknown[]) => {
      names.add(name);
      return (rest.at(-1) as (lock: object) => unknown)({ name });
    },
    query: async () => ({ held: [], pending: [] }),
  };
  return { names, locks: locks as unknown as LockManager };
}

afterEach(() => void vi.unstubAllGlobals());

/**
 * What people have in their browsers goes by these names: under another one, their projects,
 * conversations and keys would be gone. None of them ever changes.
 */
describe("what everything the editor keeps in the browser is called", () => {
  it("has the names it always had", async () => {
    vi.stubGlobal("showDirectoryPicker", () => {});
    vi.stubGlobal(
      "FileSystemFileHandle",
      class {
        createWritable() {}
      },
    );
    const factory = new IDBFactory();
    const local = memoryStorage();
    const session = memoryStorage();
    const { names: lockNames, locks } = notedLocks();
    const host = createHost(
      () => local,
      () => factory,
      () => session,
      () => locks,
    );
    const project = "p1";

    await host.projects.create({ id: project, name: "片子" }, new Uint8Array([0]));
    (await host.trials.open(project)).close();
    (await host.drafts.open(project)).close();
    await host.localFolders?.records.list();
    await host.newProjectPlace?.get();
    await host.exports.all();
    await host.takes?.list(project);
    await host.caches?.read("key");
    await host.undo?.list(project);
    await host.keys?.list();
    await host.chats?.list(project);
    await host.chatImages?.keys();
    await host.organizer.read();
    await host.covers?.read([project]);
    const room = host.agentPost?.enter(project, { owned() {}, mail() {}, budget() {} });
    await room?.roster(true);
    room?.budget.add(1);
    room?.close();
    host.presence?.enter(project);

    const databases = (await factory.databases()).map(({ name, version }) => [name, version]);
    expect(Object.fromEntries(databases)).toEqual({
      "aq-offline-animaquill": 1,
      "aq-offline-animaquill-agents": 2,
      "aq-offline-animaquill-cache": 1,
      "aq-offline-animaquill-chat-images": 1,
      "aq-offline-animaquill-chats": 1,
      "aq-offline-animaquill-covers": 1,
      "aq-offline-animaquill-drafts": 1,
      "aq-offline-animaquill-exports": 1,
      "aq-offline-animaquill-folders": 1,
      "aq-offline-animaquill-keys": 1,
      "aq-offline-animaquill-organizer": 1,
      "aq-offline-animaquill-saved-folders": 1,
      "aq-offline-animaquill-takes": 1,
      "aq-offline-animaquill-trials": 1,
      "aq-offline-animaquill-undo": 1,
    });

    await host.settings.save("palette", {});
    for (const key of DEVICE_SETTINGS) await host.settings.save(key, {});
    vi.stubGlobal("navigator", { userAgent: "", storage: { persist: async () => true } });
    await browserPersistence(() => local)?.persist();
    expect(keysOf(local)).toEqual([
      "animaquill.appearance",
      "animaquill.input",
      "animaquill.keybindings",
      "animaquill.layout",
      "animaquill.persistAsked",
      "animaquill.properties",
      "aq-offline-animaquill.agents.unattended.p1",
      "aq-offline-animaquill.palette",
    ]);
    expect([PROJECTS_HERE_KEY, RELAY_TRUST_KEY, RELAY_PORTS_KEY]).toEqual([
      "animaquill.projectsInBrowser",
      "animaquill.mcp.relays",
      "animaquill.mcp.ports",
    ]);
    expect(keysOf(session)).toEqual([
      "aq-offline-animaquill.window.draft.p1",
      "aq-offline-animaquill.window.trial.p1",
    ]);
    expect(SCRATCH_FOLDER).toBe("aq-offline-exports");
    // So that windows of before a new version and after it still know of each other.
    for (const name of lockNames) expect(name).toMatch(/^aq-offline-animaquill\./);
  });
});

describe("the address of a project", () => {
  it("is /p/ and its id, and the start page is /", () => {
    expect(pathOf(undefined)).toBe("/");
    expect(pathOf("片子 1")).toBe(`/p/${encodeURIComponent("片子 1")}`);
    expect(projectOfPath(pathOf("片子 1"))).toBe("片子 1");
    expect(projectOfPath("/")).toBeUndefined();
    for (const none of ["/p/", "/p/a/b", "/p/%", "/about"])
      expect(projectOfPath(none), none).toBeUndefined();
  });

  it("was another one before 1.0, which still opens the project", () => {
    expect(projectOfPath("/offline/p/abc")).toBe("abc");
    expect(projectOfPath("/offline/abc")).toBe("abc");
    for (const start of ["/offline", "/offline/", "/offline/p/", "/offlines/abc"])
      expect(projectOfPath(start), start).toBeUndefined();
  });

  it("is written as it is now as the page starts, with what else it says", () => {
    const renewed = (path: string) => {
      const replaceState = vi.fn();
      vi.stubGlobal("location", new URL(path, "https://editor.test"));
      vi.stubGlobal("history", { state: null, replaceState });
      renewAddress();
      const url = replaceState.mock.calls[0]?.[2] as URL | undefined;
      return url && url.href.slice(url.origin.length);
    };
    try {
      expect(renewed("/offline")).toBe("/");
      expect(renewed("/offline/")).toBe("/");
      expect(renewed("/offline?open=a&name=b#c")).toBe("/?open=a&name=b#c");
      expect(renewed("/offline/abc")).toBe("/p/abc");
      expect(renewed("/offline/p/%E7%89%87?x=1")).toBe("/p/%E7%89%87?x=1");
      for (const now of ["/", "/p/abc", "/offlines", "/?open=a"])
        expect(renewed(now), now).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
