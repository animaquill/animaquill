import { IDBDatabase, IDBFactory, IDBObjectStore } from "fake-indexeddb";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createHost } from "./browser.ts";
import { createRecordStore } from "./folder-records.ts";
import type { CoverStore, ProjectCover, ProjectLog } from "./index.ts";
import type { StoredRecord } from "./local-folders.ts";

const PROJECT = { id: "project_a", name: "我的项目" };
const STATE = new Uint8Array([1, 2, 3]);

/** Locks as the browser has them, for one browser. A page that goes away is `dropAll`. */
class Locks {
  readonly held = new Map<string, () => void>();
  /** Runs right before a lock is given out, as if something else happened at that moment. */
  beforeGranting: ((name: string) => Promise<void>) | undefined;

  async request(
    name: string,
    _options: unknown,
    callback: (lock: unknown) => Promise<void> | undefined,
  ): Promise<void> {
    await this.beforeGranting?.(name);
    if (this.held.has(name)) {
      await callback(null);
      return;
    }
    const dropped = new Promise<void>((resolve) => this.held.set(name, resolve));
    await Promise.race([callback({ name }), dropped]);
    this.held.delete(name);
  }

  dropAll() {
    for (const drop of this.held.values()) drop();
    this.held.clear();
  }
}

/** For a browser without them. Leaving them out, or `undefined`, asks for the usual ones. */
const NO_LOCKS = null as unknown as undefined;

/** A browser with its database. Every window gets a library of its own on the same data. */
function browser(locks: Locks | undefined = new Locks()) {
  const real = new IDBFactory();
  /** The database for what is being tried can fail on its own, and so can that of the folders. */
  const state = {
    trialsBroken: false,
    foldersBroken: false,
    /** Runs as a page opens the database of the folders. */
    onFolders: undefined as (() => void) | undefined,
  };
  const factory = new Proxy(real, {
    get(target, name) {
      if (name !== "open") return Reflect.get(target, name) as unknown;
      return (database: string, version?: number) => {
        if (state.trialsBroken && database === "aq-offline-animaquill-trials")
          throw new Error("broken");
        if (database === "aq-offline-animaquill-folders") {
          state.onFolders?.();
          if (state.foldersBroken) throw new Error("broken");
        }
        return target.open(database, version);
      };
    },
  });
  /** What a tab remembers: a reload keeps it, and a new window starts without. */
  const tab = () => {
    const values = new Map<string, string>();
    return {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
    } as Storage;
  };
  const host = (memory = tab()) =>
    createHost(
      () => ({}) as Storage,
      () => factory,
      () => memory,
      () => locks as unknown as LockManager | undefined,
    );
  const window = () => host().projects;
  const raw = async <T>(
    work: (database: IDBDatabase) => Promise<T>,
    name = "aq-offline-animaquill",
  ) => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = real.open(name);
      open.addEventListener("success", () => resolve(open.result));
      open.addEventListener("error", () => reject(open.error));
    });
    try {
      return await work(database);
    } finally {
      database.close();
    }
  };
  const records = () =>
    raw(
      (database) =>
        new Promise<Record<string, unknown>[]>((resolve) => {
          const request = database.transaction("projects").objectStore("projects").getAll();
          request.addEventListener("success", () => resolve(request.result));
        }),
    );
  const change = (id: string, update: (record: Record<string, unknown>) => unknown) =>
    raw(
      (database) =>
        new Promise<void>((resolve) => {
          const transaction = database.transaction("projects", "readwrite");
          const store = transaction.objectStore("projects");
          const request = store.get(id);
          request.addEventListener("success", () => {
            store.put(update(request.result as Record<string, unknown>));
          });
          transaction.addEventListener("complete", () => resolve());
        }),
    );
  /** The files that are kept, each as "project hash". */
  const files = () =>
    raw(
      (database) =>
        new Promise<string[]>((resolve) => {
          const request = database.transaction("media").objectStore("media").getAllKeys();
          request.addEventListener("success", () => {
            resolve((request.result as string[][]).map((key) => key.join(" ")));
          });
        }),
    );
  /** Files as an editor before this one could leave them, whatever projects there are. */
  const leave = (project: string, ...hashes: string[]) =>
    raw(
      (database) =>
        new Promise<void>((resolve) => {
          const transaction = database.transaction("media", "readwrite");
          for (const hash of hashes) {
            transaction.objectStore("media").put({ project, hash, file: file("漏下的") });
          }
          transaction.addEventListener("complete", () => resolve());
        }),
    );
  const trialRecords = () =>
    raw(
      (database) =>
        new Promise<Record<string, unknown>[]>((resolve) => {
          const request = database.transaction("trials").objectStore("trials").getAll();
          request.addEventListener("success", () => resolve(request.result));
        }),
      "aq-offline-animaquill-trials",
    );
  const addTrialRecord = (record: object) =>
    raw(
      (database) =>
        new Promise<void>((resolve) => {
          const transaction = database.transaction("trials", "readwrite");
          transaction.objectStore("trials").put(record);
          transaction.addEventListener("complete", () => resolve());
        }),
      "aq-offline-animaquill-trials",
    );
  return {
    library: window(),
    window,
    trials: () => host().trials,
    host,
    tab,
    state,
    locks,
    records,
    change,
    factory: real,
    files,
    leave,
    trialRecords,
    addTrialRecord,
  };
}

const open: ProjectLog[] = [];
const logOf = async (library: ReturnType<typeof browser>["library"], id = PROJECT.id) => {
  const log = await library.open(id);
  open.push(log);
  return log;
};

const ids = async (library: ReturnType<typeof browser>["library"]) =>
  (await library.list()).map(({ id }) => id);

const file = (text: string) => new Blob([text]);
const textIn = async (blob: Blob | undefined) => blob?.text();

afterEach(() => {
  for (const log of open.splice(0)) log.close();
  vi.restoreAllMocks();
});

describe("a project on its way in", () => {
  it("stays out of the list until it is finished, and then is all there", async () => {
    const { library } = browser();
    const incoming = await library.receive(PROJECT);
    await incoming?.media.put("hash", file("内容"));
    expect(await library.list()).toEqual([]);

    await incoming?.finish(STATE);
    expect(await ids(library)).toEqual([PROJECT.id]);
    expect((await library.list())[0]?.name).toBe("我的项目");
    expect(await (await logOf(library)).load()).toEqual([STATE]);
    expect(await textIn(await library.media(PROJECT.id).get("hash"))).toBe("内容");
  });

  it("has nothing to load before that", async () => {
    const { library } = browser();
    await library.receive(PROJECT);
    expect(await (await logOf(library)).load()).toEqual([]);
  });

  it("does not get the id of a project", async () => {
    const { library } = browser();
    await library.create(PROJECT, STATE);
    expect(await library.receive(PROJECT)).toBeUndefined();
    expect(await (await logOf(library)).load()).toEqual([STATE]);
  });

  it("does not get the id of a project that is coming in", async () => {
    const { window } = browser();
    expect(await window().receive(PROJECT)).toBeDefined();
    expect(await window().receive(PROJECT)).toBeUndefined();
  });

  it("does not get the id of a project without locks either", async () => {
    const { library } = browser(NO_LOCKS);
    expect(await library.receive(PROJECT)).toBeDefined();
    expect(await library.receive(PROJECT)).toBeUndefined();
  });

  it("is never taken for a project by creating one with its id", async () => {
    const { library } = browser();
    await library.receive(PROJECT);
    await expect(library.create(PROJECT, STATE)).rejects.toThrow();
  });

  it("leaves nothing behind when given up, and the id is free again", async () => {
    const { library, records } = browser();
    const incoming = await library.receive(PROJECT);
    await incoming?.media.put("hash", file("内容"));
    await incoming?.abandon();
    expect(await records()).toEqual([]);
    expect(await library.media(PROJECT.id).get("hash")).toBeUndefined();
    expect(await library.receive(PROJECT)).toBeDefined();
  });

  it("does not take a finished project with it when given up by mistake", async () => {
    const { library } = browser();
    const incoming = await library.receive(PROJECT);
    await incoming?.finish(STATE);
    await incoming?.abandon();
    expect(await ids(library)).toEqual([PROJECT.id]);
  });

  it("lets go of its lock when finished and when given up", async () => {
    const { library, locks } = browser();
    const first = await library.receive(PROJECT);
    expect(locks?.held.size).toBe(1);
    await first?.finish(STATE);
    await vi.waitFor(() => expect(locks?.held.size).toBe(0));
    const second = await library.receive({ id: "project_b", name: "别的" });
    await second?.abandon();
    await vi.waitFor(() => expect(locks?.held.size).toBe(0));
  });

  it("lets go of its lock when the id turns out to be taken", async () => {
    const { library, locks } = browser();
    await library.create(PROJECT, STATE);
    await library.receive(PROJECT);
    await vi.waitFor(() => expect(locks?.held.size).toBe(0));
  });
});

describe("what a page that went away left behind", () => {
  async function leftBehind() {
    const setup = browser();
    const { library, locks } = setup;
    const incoming = await library.receive(PROJECT);
    await incoming?.media.put("hash", file("内容"));
    locks?.dropAll();
    return setup;
  }

  it("is gone after the next project came in", async () => {
    const { library, records } = await leftBehind();
    const next = await library.receive({ id: "project_b", name: "下一个" });
    await next?.finish(STATE);
    expect((await records()).map(({ id }) => id)).toEqual(["project_b"]);
    expect(await library.media(PROJECT.id).get("hash")).toBeUndefined();
  });

  it("does not stand in the way of bringing in the same project again", async () => {
    const { library } = await leftBehind();
    const again = await library.receive(PROJECT);
    expect(again).toBeDefined();
    await again?.finish(STATE);
    expect(await library.media(PROJECT.id).get("hash")).toBeUndefined();
  });

  it("is not taken for what a page still working on it has", async () => {
    const { window, records } = browser();
    const incoming = await window().receive(PROJECT);
    await incoming?.media.put("hash", file("内容"));
    const other = window();
    await other.receive({ id: "project_b", name: "别的" });
    expect((await records()).map(({ id }) => id).toSorted()).toEqual([PROJECT.id, "project_b"]);
    expect(await textIn(await other.media(PROJECT.id).get("hash"))).toBe("内容");
    await incoming?.finish(STATE);
    expect(await ids(other)).toEqual([PROJECT.id]);
  });

  it("is not taken for a project that got finished in the meantime", async () => {
    const { window, locks, records } = browser();
    const incoming = await window().receive(PROJECT);
    await incoming?.media.put("hash", file("内容"));
    const other = window();

    // Cleaning up has seen it coming in. Before it gets to deleting, the project arrives.
    const finish = vi.fn(async () => {
      if (locks) locks.beforeGranting = undefined;
      await incoming?.finish(STATE);
      await vi.waitFor(() => expect(locks?.held.size).toBe(0));
    });
    if (locks) locks.beforeGranting = finish;
    await other.receive({ id: "project_b", name: "别的" });

    expect(finish).toHaveBeenCalledOnce();
    expect((await records()).map(({ id }) => id)).toContain(PROJECT.id);
    expect(await ids(other)).toEqual([PROJECT.id]);
    expect(await textIn(await other.media(PROJECT.id).get("hash"))).toBe("内容");
  });

  it("is no reason for a project not to come in when cleaning up fails", async () => {
    const { library, locks } = await leftBehind();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    if (locks) {
      locks.beforeGranting = async (name) => {
        if (locks) locks.beforeGranting = undefined;
        throw new Error(`No lock for ${name}`);
      };
    }
    expect(await library.receive({ id: "project_b", name: "下一个" })).toBeDefined();
    expect(console.warn).toHaveBeenCalled();
  });
});

describe("a file that comes in as its project goes", () => {
  const OTHER = { id: "project_b", name: "别的" };

  /** Two projects with a file each. */
  async function withTwo() {
    const setup = browser();
    const { library } = setup;
    for (const project of [PROJECT, OTHER]) {
      await library.create(project, STATE);
      await library.media(project.id).put("early", file("早就在的"));
    }
    return setup;
  }

  /** A file that something happens to while it is copied. */
  function slow(text: string, meanwhile: () => Promise<unknown>): Blob {
    const blob = file(text);
    blob.slice = (...how) => {
      const part = Blob.prototype.slice.apply(blob, how);
      part.arrayBuffer = async () => {
        await meanwhile();
        return Blob.prototype.arrayBuffer.apply(part);
      };
      return part;
    };
    return blob;
  }

  /** Runs with the stores of each transaction on the projects, as it was opened. */
  function onTransaction(then: (stores: string, mode: string | undefined) => void) {
    const { transaction } = IDBDatabase.prototype;
    vi.spyOn(IDBDatabase.prototype, "transaction").mockImplementation(function (
      this: IDBDatabase,
      stores,
      mode,
      ...rest
    ) {
      const opened = transaction.call(this, stores, mode, ...rest);
      if (this.name === "aq-offline-animaquill") then([stores].flat().join(" "), mode);
      return opened;
    });
  }

  it("is refused when the project goes while it is copied, and leaves nothing", async () => {
    const { library, window, files } = await withTwo();
    const late = slow("晚到的", () => window().remove(PROJECT.id));
    await expect(library.media(PROJECT.id).put("late", late)).rejects.toThrow("is gone");
    expect(await files()).toEqual(["project_b early"]);
  });

  it("is refused when the project goes right after it was written, and leaves nothing", async () => {
    const { library, files } = await withTwo();
    let removing: Promise<void> | undefined;
    onTransaction((stores, mode) => {
      // What it wrote is read back.
      if (stores === "media" && mode === undefined) removing ??= library.remove(PROJECT.id);
    });
    await expect(library.media(PROJECT.id).put("late", file("晚到的"))).rejects.toThrow("is gone");
    await removing;
    expect(await files()).toEqual(["project_b early"]);
  });

  it("is refused before it is copied where there is no project", async () => {
    const { library, files } = await withTwo();
    const late = file("晚到的");
    const cut = vi.spyOn(late, "slice");
    await expect(library.media("project_none").put("late", late)).rejects.toThrow("is gone");
    expect(cut).not.toHaveBeenCalled();
    expect(await files()).toEqual(["project_a early", "project_b early"]);
  });

  it("is kept by a project on its way in, by one that is a folder, and by one from before projects told each other apart", async () => {
    const { library, change, files } = await withTwo();
    const incoming = await library.receive({ id: "project_c", name: "路上的" });
    await incoming?.media.put("late", file("晚到的"));
    await library.toFolder(OTHER.id);
    await library.media(OTHER.id).put("late", file("晚到的"));
    await change(PROJECT.id, (record) => ({ ...record, instance: undefined }));
    await library.media(PROJECT.id).put("late", file("晚到的"));
    expect(await files()).toEqual([
      "project_a early",
      "project_a late",
      "project_b early",
      "project_b late",
      "project_c late",
    ]);
  });

  it("does no harm to a project that came in with the id meanwhile", async () => {
    const { library, window, files } = await withTwo();
    const late = slow("晚到的", async () => {
      const other = window();
      await other.remove(PROJECT.id);
      const incoming = await other.receive(PROJECT);
      await incoming?.media.put("own", file("新项目的"));
      await incoming?.finish(STATE);
    });
    await library.media(PROJECT.id).put("late", late);
    expect(await files()).toEqual(["project_a late", "project_a own", "project_b early"]);
    expect(await textIn(await library.media(PROJECT.id).get("own"))).toBe("新项目的");
  });

  it("stays where a project with the id comes in right before it would be taken away", async () => {
    const { library, window, files } = await withTwo();
    let looks = 0;
    let creating: Promise<void> | undefined;
    onTransaction((stores, mode) => {
      if (stores !== "projects" || mode !== undefined) return;
      looks += 1;
      // The second look finds no project, and this one is there right after.
      if (looks === 2) creating = library.create(PROJECT, STATE);
    });
    const late = slow("晚到的", () => window().remove(PROJECT.id));
    await library.media(PROJECT.id).put("late", late);
    await creating;
    expect(creating).toBeDefined();
    expect(await files()).toEqual(["project_a late", "project_b early"]);
  });

  it("is kept and counts as kept where nobody can tell whether the project is still there", async () => {
    const { library, files } = await withTwo();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    let looks = 0;
    onTransaction((stores, mode) => {
      if (stores !== "projects" || mode !== undefined) return;
      looks += 1;
      if (looks === 2) throw new DOMException("closing", "InvalidStateError");
    });
    await library.media(PROJECT.id).put("late", file("晚到的"));
    expect(warn).toHaveBeenCalledOnce();
    vi.restoreAllMocks();
    expect(await files()).toEqual(["project_a early", "project_a late", "project_b early"]);
    expect(await textIn(await library.media(PROJECT.id).get("late"))).toBe("晚到的");
  });
});

describe("files left behind by projects that are gone", () => {
  /** The last by its name, so that all the others were looked at once it went. */
  const GONE = "project_z";

  async function withLeft(locks?: Locks) {
    const setup = browser(locks);
    await setup.library.create(PROJECT, STATE);
    await setup.library.media(PROJECT.id).put("early", file("早就在的"));
    await setup.leave(GONE, "one", "two");
    return setup;
  }

  it("go as the next page asks for projects, and those of projects stay", async () => {
    const { window, files, leave } = await withLeft();
    await leave("project_b", "three");
    const holder = window();
    await (await holder.receive({ id: "project_c", name: "路上的" }))?.media.put("in", file("在"));
    await holder.create({ id: "folder_1", name: "文件夹", folder: true }, STATE);
    await holder.media("folder_1").put("strip-1:x", file("图"));
    await window().list();
    await vi.waitFor(async () =>
      expect(await files()).toEqual(["folder_1 strip-1:x", "project_a early", "project_c in"]),
    );
  });

  it("go as well when a page opens a project right away", async () => {
    const { window, files } = await withLeft();
    await logOf(window());
    await vi.waitFor(async () => expect(await files()).toEqual(["project_a early"]));
  });

  it("stay for a folder this browser has a record of, though its log is gone", async () => {
    const { window, files, leave, factory } = await withLeft();
    await leave("folder_1", "strip-1:x");
    await createRecordStore(() => factory).put({ id: "folder_1" } as StoredRecord);
    await window().list();
    await vi.waitFor(async () =>
      expect(await files()).toEqual(["folder_1 strip-1:x", "project_a early"]),
    );
  });

  it("all stay where the folders cannot be read, until a page that can", async () => {
    const { window, files, state } = await withLeft();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    state.foldersBroken = true;
    await window().list();
    await vi.waitFor(() => expect(warn).toHaveBeenCalledOnce());
    expect(await files()).toEqual(["project_a early", "project_z one", "project_z two"]);
    state.foldersBroken = false;
    await window().list();
    await vi.waitFor(async () => expect(await files()).toEqual(["project_a early"]));
  });

  it("stay when their project comes back right before they would go", async () => {
    const { library, window, files, leave, state } = await withLeft();
    await leave("project_b", "back");
    let creating: Promise<void> | undefined;
    state.onFolders = () => {
      creating ??= library.create({ id: "project_b", name: "回来的" }, STATE);
    };
    await window().list();
    await vi.waitFor(async () =>
      expect(await files()).toEqual(["project_a early", "project_b back"]),
    );
    expect(creating).toBeDefined();
    await creating;
  });

  it("are looked for once per page", async () => {
    const { window, files, leave } = await withLeft();
    const page = window();
    await page.list();
    await vi.waitFor(async () => expect(await files()).toEqual(["project_a early"]));
    await leave(GONE, "three");
    await page.list();
    await logOf(page);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(await files()).toEqual(["project_a early", "project_z three"]);
    await window().list();
    await vi.waitFor(async () => expect(await files()).toEqual(["project_a early"]));
  });

  it("go with a project whose page went away while it came in, without another one coming in", async () => {
    const { window, files, records, locks } = await withLeft();
    const half = await window().receive({ id: "project_b", name: "半路" });
    await half?.media.put("in", file("半个"));
    locks?.dropAll();
    await window().list();
    await vi.waitFor(async () => expect(await files()).toEqual(["project_a early"]));
    expect((await records()).map(({ id }) => id)).toEqual([PROJECT.id]);
  });

  it("go without locks too, but not a project that may be coming in", async () => {
    const { window, files, records } = await withLeft(NO_LOCKS);
    const incoming = await window().receive({ id: "project_b", name: "路上的" });
    await incoming?.media.put("in", file("在"));
    await window().list();
    await vi.waitFor(async () =>
      expect(await files()).toEqual(["project_a early", "project_b in"]),
    );
    expect((await records()).map(({ id }) => id)).toEqual([PROJECT.id, "project_b"]);
    await incoming?.finish(STATE);
    expect(await ids(window())).toContain("project_b");
  });

  it("do not make the list of projects wait", async () => {
    const { window, files, locks } = await withLeft();
    await window().receive({ id: "project_b", name: "半路" });
    locks?.dropAll();
    const held = Promise.withResolvers<void>();
    if (locks) locks.beforeGranting = () => held.promise;
    expect(await ids(window())).toEqual([PROJECT.id]);
    expect(await files()).toHaveLength(3);
    held.resolve();
    await vi.waitFor(async () => expect(await files()).toEqual(["project_a early"]));
  });

  it("do not keep the same project from coming in while they are taken away", async () => {
    const { window, files, locks } = await withLeft();
    const half = await window().receive({ id: "project_b", name: "半路" });
    await half?.media.put("in", file("半个"));
    locks?.dropAll();
    const page = window();
    // Opening a folder whose log did not make it asks for its log, and brings it in right after.
    const [, again] = await Promise.all([
      logOf(page, "project_b"),
      page.receive({ id: "project_b", name: "半路" }),
    ]);
    expect(again).toBeDefined();
    await again?.finish(STATE);
    await vi.waitFor(async () => expect(await files()).toEqual(["project_a early"]));
    expect(await ids(page)).toContain("project_b");
  });
});

describe("the cover of a project", () => {
  const cover = (etag: string, more: Partial<ProjectCover> = {}): ProjectCover => ({
    picture: file(etag),
    at: 1,
    etag,
    ...more,
  });

  it("does not come back with one the editor was still making as the project went", async () => {
    const { host, library } = browser();
    const covers = host().covers as CoverStore;
    await library.create(PROJECT, STATE);
    await covers.made(PROJECT.id, cover("a"));
    expect((await covers.read([PROJECT.id])).get(PROJECT.id)?.etag).toBe("a");
    await library.remove(PROJECT.id);
    await covers.made(PROJECT.id, cover("b"));
    expect((await covers.read([PROJECT.id])).size).toBe(0);
  });

  it("stays as people chose it, and where nobody can tell whether the project is there", async () => {
    const { host, library } = browser();
    const covers = host().covers as CoverStore;
    await library.create(PROJECT, STATE);
    await covers.put(PROJECT.id, cover("mine", { chosen: true }));
    expect(await covers.made(PROJECT.id, cover("b"))).toMatchObject({ etag: "mine" });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { transaction } = IDBDatabase.prototype;
    vi.spyOn(IDBDatabase.prototype, "transaction").mockImplementation(function (
      this: IDBDatabase,
      ...how
    ) {
      if (this.name === "aq-offline-animaquill") throw new Error("closing");
      return transaction.apply(this, how);
    });
    await covers.made(PROJECT.id, cover("c"));
    expect(warn).toHaveBeenCalledOnce();
    vi.restoreAllMocks();
    const kept = (await covers.read([PROJECT.id])).get(PROJECT.id);
    expect(kept).toMatchObject({ etag: "mine", auto: { etag: "c" } });
  });
});

describe("a window on a project that is gone", () => {
  const UPDATE = new Uint8Array([9]);

  async function replaced() {
    const setup = browser();
    const { library } = setup;
    await library.create(PROJECT, STATE);
    const log = await logOf(library);
    await log.append(UPDATE, "第一个窗口改的名字");
    await library.remove(PROJECT.id);
    return { ...setup, log };
  }

  it("cannot save while it is gone", async () => {
    const { log } = await replaced();
    await expect(log.append(UPDATE, "名字")).rejects.toThrow();
  });

  it("cannot save into a project that came in with the same id", async () => {
    const { library, log } = await replaced();
    const incoming = await library.receive(PROJECT);
    await incoming?.finish(new Uint8Array([7]));

    await expect(log.append(UPDATE, "第一个窗口改的名字")).rejects.toThrow();
    expect(await (await logOf(library)).load()).toEqual([new Uint8Array([7])]);
    expect((await library.list())[0]?.name).toBe("我的项目");
  });

  it("cannot save into a project that is on its way in", async () => {
    const { library, log } = await replaced();
    const incoming = await library.receive(PROJECT);
    await expect(log.append(UPDATE, "名字")).rejects.toThrow();
    await incoming?.finish(new Uint8Array([7]));
    expect(await (await logOf(library)).load()).toEqual([new Uint8Array([7])]);
  });

  it("cannot save into a project created with the same id", async () => {
    const { library, log } = await replaced();
    await library.create(PROJECT, new Uint8Array([7]));
    await expect(log.append(UPDATE, "名字")).rejects.toThrow();
  });

  it("does not shorten the log of what took its place", async () => {
    const { library, log } = await replaced();
    await library.create(PROJECT, new Uint8Array([7]));
    const other = await logOf(library);
    await other.append(new Uint8Array([8]), "名字");
    await log.compact(() => new Uint8Array([0]));
    expect(await other.load()).toEqual([new Uint8Array([7]), new Uint8Array([8])]);
  });

  it("does not hear what happens in the project that took its place", async () => {
    const { library, log } = await replaced();
    const heard = vi.fn<(update: Uint8Array) => void>();
    log.listen(heard);
    await library.create(PROJECT, new Uint8Array([7]));
    const other = await logOf(library);
    const sameProject = vi.fn<(update: Uint8Array) => void>();
    const second = await logOf(library);
    second.listen(sameProject);
    await other.append(new Uint8Array([8]), "名字");
    await vi.waitFor(() => expect(sameProject).toHaveBeenCalled());
    expect(heard).not.toHaveBeenCalled();
  });

  it("goes on working for all windows of the new project", async () => {
    const { library } = await replaced();
    const incoming = await library.receive(PROJECT);
    await incoming?.finish(STATE);
    const log = await logOf(library);
    await log.append(UPDATE, "新的名字");
    expect(await log.load()).toEqual([STATE, UPDATE]);
    expect((await library.list())[0]?.name).toBe("新的名字");
  });
});

/**
 * The page goes right after a change starts to be written: its transaction is taken back unless it
 * was committed by then, as a browser does with a page that goes away.
 */
async function goingRightAfter<T>(method: "add" | "put", run: () => Promise<T>) {
  const proto = IDBObjectStore.prototype;
  const write = proto[method];
  proto[method] = function (this: IDBObjectStore, ...args: Parameters<typeof write>) {
    const request = write.apply(this, args);
    const transaction = this.transaction;
    queueMicrotask(() => {
      try {
        transaction.abort();
      } catch {
        // Committed already: it stays.
      }
    });
    return request;
  };
  try {
    return await run().catch(() => undefined);
  } finally {
    proto[method] = write;
  }
}

/** The page goes once a change is written, before anything else of it: no other transaction opens. */
async function goneAfterWrite<T>(run: () => Promise<T>) {
  const proto = IDBDatabase.prototype;
  const transaction = proto.transaction;
  let opened = 0;
  proto.transaction = function (this: IDBDatabase, ...args: Parameters<typeof transaction>) {
    opened += 1;
    if (opened > 1) throw new DOMException("The page went", "InvalidStateError");
    return transaction.apply(this, args);
  };
  try {
    return await run().catch(() => undefined);
  } finally {
    proto.transaction = transaction;
  }
}

const allUpdates = (setup: ReturnType<typeof browser>) =>
  new Promise<Record<string, unknown>[]>((resolve, reject) => {
    const opening = setup.factory.open("aq-offline-animaquill");
    opening.addEventListener("error", () => reject(opening.error));
    opening.addEventListener("success", () => {
      const request = opening.result.transaction("updates").objectStore("updates").getAll();
      request.addEventListener("success", () => {
        opening.result.close();
        resolve(request.result as Record<string, unknown>[]);
      });
    });
  });

describe("a change as the page goes right after it", () => {
  const UPDATE = new Uint8Array([9]);

  it("is kept, though the page never hears back from the write", async () => {
    const setup = browser();
    await setup.library.create(PROJECT, STATE);
    const log = await logOf(setup.library);
    await goingRightAfter("add", () => log.append(UPDATE, "名字"));
    expect(await (await logOf(setup.window())).load()).toEqual([STATE, UPDATE]);
  });

  it("is kept as the page goes before the project is noted, and the next change notes it", async () => {
    const setup = browser();
    await setup.library.create(PROJECT, STATE);
    const log = await logOf(setup.library);
    await goneAfterWrite(() => log.append(UPDATE, "新的名字"));
    expect(await (await logOf(setup.window())).load()).toEqual([STATE, UPDATE]);
    await log.append(new Uint8Array([8]), "新的名字");
    expect((await setup.library.list())[0]?.name).toBe("新的名字");
  });

  it("of a window of a project that is gone, written as that page went: nobody reads it, and it goes", async () => {
    const setup = browser();
    const { library } = setup;
    await library.create(PROJECT, STATE);
    const stale = await logOf(library);
    await library.remove(PROJECT.id);
    await library.create(PROJECT, new Uint8Array([7]));
    await goneAfterWrite(() => stale.append(UPDATE, "名字"));
    expect(await allUpdates(setup)).toHaveLength(2);
    const log = await logOf(library);
    expect(await log.load()).toEqual([new Uint8Array([7])]);
    // The next time the log gets shorter, what is nobody's goes.
    await log.append(new Uint8Array([8]), "名字");
    await log.compact(([first]) => first as Uint8Array);
    expect(await allUpdates(setup)).toHaveLength(1);
    expect(await log.load()).toEqual([new Uint8Array([7])]);
  });

  it("of a window of a project that is gone, where the page stays: refused, and not kept", async () => {
    const setup = browser();
    const { library } = setup;
    await library.create(PROJECT, STATE);
    const stale = await logOf(library);
    await library.remove(PROJECT.id);
    await expect(stale.append(UPDATE, "名字")).rejects.toThrow();
    expect(await allUpdates(setup)).toEqual([]);
  });
});

describe("a project saved before projects told each other apart", () => {
  const UPDATE = new Uint8Array([9]);

  async function older() {
    const setup = browser();
    await setup.library.create(PROJECT, STATE);
    await setup.change(PROJECT.id, ({ instance: _instance, ...record }) => record);
    return setup;
  }

  it("is the same as before", async () => {
    const { library, records } = await older();
    expect((await records())[0]).not.toHaveProperty("instance");
    const log = await logOf(library);
    await log.append(UPDATE, "新的名字");
    expect(await log.load()).toEqual([STATE, UPDATE]);
    expect((await library.list())[0]?.name).toBe("新的名字");
    await log.compact(() => new Uint8Array([0]));
    expect(await log.load()).toEqual([new Uint8Array([0])]);
  });

  it("stays without a mark, so that older pages go on working", async () => {
    const { library, records } = await older();
    await (await logOf(library)).append(UPDATE, "新的名字");
    expect((await records())[0]).not.toHaveProperty("instance");
  });

  it("is told apart from what comes in with its id", async () => {
    const { library } = await older();
    const log = await logOf(library);
    await library.remove(PROJECT.id);
    const incoming = await library.receive(PROJECT);
    await incoming?.finish(new Uint8Array([7]));
    await expect(log.append(UPDATE, "名字")).rejects.toThrow();
  });

  it("is told apart from what is on its way in with its id", async () => {
    const { library } = await older();
    const log = await logOf(library);
    await library.remove(PROJECT.id);
    const incoming = await library.receive(PROJECT);
    await expect(log.append(UPDATE, "名字")).rejects.toThrow();
    await incoming?.finish(new Uint8Array([7]));
    expect(await (await logOf(library)).load()).toEqual([new Uint8Array([7])]);
  });

  it("is heard by all its windows", async () => {
    const { library } = await older();
    const first = await logOf(library);
    const second = await logOf(library);
    const heard = vi.fn<(update: Uint8Array) => void>();
    second.listen(heard);
    await first.append(UPDATE, "名字");
    await vi.waitFor(() => expect(heard).toHaveBeenCalled());
  });
});

describe("what is being tried out", () => {
  async function setup(locks?: Locks | null) {
    const opened = browser(locks === null ? NO_LOCKS : locks);
    await opened.library.create(PROJECT, STATE);
    return opened;
  }

  it("has nothing to give in a place nobody used", async () => {
    const { trials } = await setup();
    const place = await trials().open(PROJECT.id);
    expect(await place.load()).toBeUndefined();
  });

  it("reads back what it kept, as it was", async () => {
    const { trials } = await setup();
    const place = await trials().open(PROJECT.id);
    await place.save({ changes: [{ value: 1 }] });
    expect(await place.load()).toEqual({ changes: [{ value: 1 }] });
  });

  it("keeps what was tried as the page goes right after, though it never hears back", async () => {
    const { trials } = await setup();
    const place = await trials().open(PROJECT.id);
    await goingRightAfter("put", () => place.save("试改"));
    expect(await place.load()).toBe("试改");
  });

  it("gives every window a place of its own", async () => {
    const { trials } = await setup();
    const first = await trials().open(PROJECT.id);
    await first.save("一");
    const second = await trials().open(PROJECT.id);
    expect(await second.load()).toBeUndefined();
    await second.save("二");
    expect(await first.load()).toBe("一");
  });

  it("gives a place back to the window that comes after a reload", async () => {
    const { trials, locks } = await setup();
    await (await trials().open(PROJECT.id)).save("试改");
    locks.dropAll();
    expect(await (await trials().open(PROJECT.id)).load()).toBe("试改");
  });

  it("gives a place to the next window after closing", async () => {
    const { trials } = await setup();
    const first = await trials().open(PROJECT.id);
    await first.save("试改");
    first.close();
    await vi.waitFor(async () => {
      const place = await trials().open(PROJECT.id);
      expect(await place.load()).toBe("试改");
    });
  });

  it("waits a moment for a page that is going away", async () => {
    const { trials } = await setup();
    const first = await trials().open(PROJECT.id);
    await first.save("试改");
    const coming = trials().open(PROJECT.id);
    setTimeout(() => first.close(), 50);
    expect(await (await coming).load()).toBe("试改");
  });

  it("gives a window that comes back what it left, not what another window left later", async () => {
    const { host, tab } = await setup();
    const mine = tab();
    const window = await host(mine).trials.open(PROJECT.id);
    await window.save("这个窗口的");
    const other = await host().trials.open(PROJECT.id);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await other.save("别的窗口的，时间更新");
    other.close();
    window.close();
    await new Promise((resolve) => setTimeout(resolve, 5));
    const reloaded = await host(mine).trials.open(PROJECT.id);
    expect(await reloaded.load()).toBe("这个窗口的");
  });

  it("waits for its own place for as long as the page before it can take", async () => {
    const { host, tab } = await setup();
    const mine = tab();
    const before = await host(mine).trials.open(PROJECT.id);
    await before.save("试改");
    const coming = host(mine).trials.open(PROJECT.id);
    setTimeout(() => before.close(), 800);
    const started = Date.now();
    expect(await (await coming).load()).toBe("试改");
    expect(Date.now() - started).toBeGreaterThan(500);
  });

  it("gets a place of its own in a tab that got duplicated, after that wait", async () => {
    const { host, tab } = await setup();
    const mine = tab();
    const original = await host(mine).trials.open(PROJECT.id);
    await original.save("原来的");
    let now = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => (now += 1000));
    const copy = await host(mine).trials.open(PROJECT.id);
    vi.restoreAllMocks();
    expect(await copy.load()).toBeUndefined();
    await copy.save("副本的");
    expect(await original.load()).toBe("原来的");
  });

  it("remembers a place it took over", async () => {
    const { host, tab, locks } = await setup();
    await (await host().trials.open(PROJECT.id)).save("别的窗口留下的");
    locks.dropAll();
    const mine = tab();
    const taken = await host(mine).trials.open(PROJECT.id);
    expect(await taken.load()).toBe("别的窗口留下的");
    await new Promise((resolve) => setTimeout(resolve, 5));
    await (await host().trials.open(PROJECT.id)).save("更新的");
    locks.dropAll();
    expect(await (await host(mine).trials.open(PROJECT.id)).load()).toBe("别的窗口留下的");
  });

  it("does not take what another window is working on", async () => {
    const { trials } = await setup();
    const first = await trials().open(PROJECT.id);
    await first.save("一");
    const second = await trials().open(PROJECT.id);
    expect(await second.load()).toBeUndefined();
    await second.save("二");
    await expect(first.load()).resolves.toBe("一");
  });

  it("goes for the most recent of what windows left behind", async () => {
    const { trials, locks } = await setup();
    const older = await trials().open(PROJECT.id);
    const newer = await trials().open(PROJECT.id);
    await older.save("旧");
    await new Promise((resolve) => setTimeout(resolve, 5));
    await newer.save("新");
    locks.dropAll();
    expect(await (await trials().open(PROJECT.id)).load()).toBe("新");
    expect(await (await trials().open(PROJECT.id)).load()).toBe("旧");
  });

  it("leaves nothing behind when there is nothing left to keep", async () => {
    const { trials, locks, trialRecords } = await setup();
    const place = await trials().open(PROJECT.id);
    await place.save("试改");
    await place.save(undefined);
    locks.dropAll();
    expect(await (await trials().open(PROJECT.id)).load()).toBeUndefined();
    expect(await trialRecords()).toEqual([]);
  });

  it("keeps projects apart", async () => {
    const { trials, library } = await setup();
    await library.create({ id: "project_b", name: "别的" }, STATE);
    await (await trials().open(PROJECT.id)).save("试改");
    expect(await (await trials().open("project_b")).load()).toBeUndefined();
  });

  it("goes away with the project", async () => {
    const { trials, library, locks, trialRecords } = await setup();
    await (await trials().open(PROJECT.id)).save("试改");
    await library.remove(PROJECT.id);
    expect(await trialRecords()).toEqual([]);
    locks.dropAll();
    await library.create(PROJECT, STATE);
    expect(await (await trials().open(PROJECT.id)).load()).toBeUndefined();
  });

  it("says whether anything is kept on a project, whichever window left it and whether one has it", async () => {
    const { trials, library, locks, addTrialRecord } = await setup();
    await library.create({ id: "project_b", name: "别的" }, STATE);
    expect(await trials().holds?.(PROJECT.id)).toBe(false);
    // A place that a window has, with nothing in it, holds nothing.
    const place = await trials().open(PROJECT.id);
    expect(await trials().holds?.(PROJECT.id)).toBe(false);
    await place.save("试改");
    expect(await trials().holds?.(PROJECT.id)).toBe(true);
    expect(await trials().holds?.("project_b")).toBe(false);
    // The window went away: what it left is still there, for the next one, or to go with the project.
    locks.dropAll();
    expect(await trials().holds?.(PROJECT.id)).toBe(true);
    // Asking takes no place, and leaves what is kept for whoever comes for it.
    expect(await (await trials().open(PROJECT.id)).load()).toBe("试改");
    await (await trials().open(PROJECT.id)).save(undefined);
    locks.dropAll();
    await (await trials().open(PROJECT.id)).save(undefined);
    expect(await trials().holds?.(PROJECT.id)).toBe(false);
    // What a project with the same id left before this one is not of this one.
    await addTrialRecord({
      project: PROJECT.id,
      place: "old",
      instance: "another",
      savedAt: 1,
      trial: "旧",
    });
    expect(await trials().holds?.(PROJECT.id)).toBe(false);
  });

  it("does not take what a project with the same id left behind", async () => {
    const { trials, addTrialRecord } = await setup();
    (await trials().open(PROJECT.id)).close();
    await addTrialRecord({
      project: PROJECT.id,
      place: "old",
      instance: "another",
      savedAt: 1,
      trial: "旧",
    });
    expect(await (await trials().open(PROJECT.id)).load()).toBeUndefined();
  });

  it("goes for what this project left, also when one with the same id wrote later", async () => {
    const { host, library, addTrialRecord } = await setup();
    await library.create({ id: "project_b", name: "别的" }, STATE);
    const first = await host().trials.open(PROJECT.id);
    await first.save("这个项目的");
    first.close();
    const { trials } = host();
    await trials.open("project_b");
    await new Promise((resolve) => setTimeout(resolve, 5));
    await addTrialRecord({
      project: PROJECT.id,
      place: "old",
      instance: "another",
      savedAt: Date.now() + 1000,
      trial: "旧",
    });
    expect(await (await trials.open(PROJECT.id)).load()).toBe("这个项目的");
  });

  it("does not take what one with the same id left in the place of this window", async () => {
    const { host, tab, library, state } = await setup();
    await library.create({ id: "project_b", name: "别的" }, STATE);
    const { trials } = host(tab());
    const first = await trials.open(PROJECT.id);
    await first.save("删掉的项目的");
    first.close();
    state.trialsBroken = true;
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await library.remove(PROJECT.id);
    vi.restoreAllMocks();
    state.trialsBroken = false;
    await library.create(PROJECT, STATE);
    expect(await (await trials.open(PROJECT.id)).load()).toBeUndefined();
  });

  it("leaves nothing behind for a project that is gone, whatever a window went on writing", async () => {
    const { trials, library, trialRecords } = await setup();
    await library.create({ id: "project_b", name: "别的" }, STATE);
    const place = await trials().open(PROJECT.id);
    await library.remove(PROJECT.id);
    await place.save("试改");
    expect(await trialRecords()).toHaveLength(1);
    await trials().open("project_b");
    await vi.waitFor(async () => expect(await trialRecords()).toEqual([]));
  });

  it("does not take a project with the same id for the one it was opened for", async () => {
    const { trials, library } = await setup();
    const place = await trials().open(PROJECT.id);
    await library.remove(PROJECT.id);
    await library.create(PROJECT, STATE);
    await place.save("试改");
    expect(await (await trials().open(PROJECT.id)).load()).toBeUndefined();
  });

  it("starts writing at once, because the page may be on its way out", async () => {
    const { trials } = await setup();
    const place = await trials().open(PROJECT.id);
    await place.save("先连上数据库");
    const transaction = vi.spyOn(IDBDatabase.prototype, "transaction");
    const saving = place.save("试改");
    // Only what is already done can get through here: nothing that has to wait for a database.
    for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
    const stores = transaction.mock.calls.map(([names]) => names);
    vi.restoreAllMocks();
    expect(stores).toEqual(["trials"]);
    await saving;
    expect(await place.load()).toBe("试改");
  });

  it("makes do with one place for all windows where there are no locks", async () => {
    const { trials } = await setup(null);
    await (await trials().open(PROJECT.id)).save("试改");
    expect(await (await trials().open(PROJECT.id)).load()).toBe("试改");
  });

  it("stays out of the database of the projects, so that pages still open there go on", async () => {
    const { factory, library, trials, records } = await setup();
    const old = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = factory.open("aq-offline-animaquill");
      request.addEventListener("success", () => resolve(request.result));
      request.addEventListener("error", () => reject(request.error));
    });
    const told = vi.fn();
    old.addEventListener("versionchange", told);
    const place = await trials().open(PROJECT.id);
    await place.save("试改");
    expect(await place.load()).toBe("试改");
    expect(told).not.toHaveBeenCalled();
    expect(old.version).toBe(1);
    expect([...old.objectStoreNames]).toEqual(["media", "projects", "updates"]);
    old.close();
    expect((await library.list()).map(({ id }) => id)).toEqual([PROJECT.id]);
    expect(await records()).toHaveLength(1);
  });

  it("does not get in the way of removing a project when it cannot be reached", async () => {
    const { library, trials, state, trialRecords } = await setup();
    await (await trials().open(PROJECT.id)).save("试改");
    state.trialsBroken = true;
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await library.remove(PROJECT.id);
    vi.restoreAllMocks();
    state.trialsBroken = false;
    expect((await library.list()).map(({ id }) => id)).toEqual([]);
    expect(await trialRecords()).toHaveLength(1);
  });

  it("gets swept up later when that happened, and what is in use stays", async () => {
    const { library, trials, state, trialRecords } = await setup();
    await library.create({ id: "project_b", name: "别的" }, STATE);
    await (await trials().open(PROJECT.id)).save("试改");
    await (await trials().open("project_b")).save("还在用");
    state.trialsBroken = true;
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await library.remove(PROJECT.id);
    vi.restoreAllMocks();
    state.trialsBroken = false;
    await trials().open("project_b");
    await vi.waitFor(async () => expect(await trialRecords()).toHaveLength(1));
    expect((await trialRecords())[0]).toMatchObject({ project: "project_b" });
  });

  it("sweeps up what a project with the same id left behind as well", async () => {
    const { trials, addTrialRecord, trialRecords } = await setup();
    (await trials().open(PROJECT.id)).close();
    await addTrialRecord({
      project: PROJECT.id,
      place: "old",
      instance: "another",
      savedAt: 1,
      trial: "旧",
    });
    await trials().open(PROJECT.id);
    await vi.waitFor(async () => expect(await trialRecords()).toEqual([]));
  });
});

describe("files the editor made", () => {
  const SOUND = "sound-1:abc";
  const PEAKS = "peaks-1:sound-1:abc";
  const ASSET = "sha256-n4bQgYhMfWWaL-qgxVrQFaO_TxsrC4Is0V1sFbDwCgg=";

  async function withFiles() {
    const { library } = browser();
    await library.create(PROJECT, STATE);
    const media = library.media(PROJECT.id);
    await media.put(ASSET, file("用户的视频"));
    await media.put("peaks-1:sha256-other", file("视频的波形"));
    await media.put(SOUND, file("声音"));
    await media.put(PEAKS, file("声音的波形"));
    return { library, media };
  }

  it("are all that a listing has, with their size and when they were used", async () => {
    const { media } = await withFiles();
    const listed = await media.listMade();
    expect(listed.map(({ name }) => name).toSorted()).toEqual([PEAKS, SOUND]);
    for (const { size, usedAt } of listed) {
      expect(size).toBeGreaterThan(0);
      expect(usedAt).toBeGreaterThan(0);
    }
  });

  it("are all that can be removed: what people brought in can never go this way", async () => {
    const { media } = await withFiles();
    await expect(media.removeMade(ASSET)).rejects.toThrow();
    await expect(media.removeMade("peaks-1:sha256-other")).rejects.toThrow();
    await expect(media.removeMade("sha256-sound-1:abc")).rejects.toThrow();
    expect(await textIn(await media.get(ASSET))).toBe("用户的视频");
    expect(await textIn(await media.get("peaks-1:sha256-other"))).toBe("视频的波形");
    await media.removeMade(SOUND);
    expect(await media.get(SOUND)).toBeUndefined();
    expect(await textIn(await media.get(PEAKS))).toBe("声音的波形");
  });

  it("are only those of the project", async () => {
    const { library, media } = await withFiles();
    const other = { id: "project_b", name: "别的" };
    await library.create(other, STATE);
    await library.media(other.id).put("sound-1:zzz", file("别的声音"));
    expect((await media.listMade()).map(({ name }) => name)).not.toContain("sound-1:zzz");
    await media.removeMade("sound-1:zzz");
    expect(await textIn(await library.media(other.id).get("sound-1:zzz"))).toBe("别的声音");
  });

  it("count as used when somebody says so, and nothing else does", async () => {
    const { media } = await withFiles();
    vi.spyOn(Date, "now").mockReturnValue(10);
    await media.put("sound-1:old", file("旧的"));
    vi.spyOn(Date, "now").mockReturnValue(99);
    await media.touchMade("sound-1:old");
    await media.touchMade(ASSET);
    const old = (await media.listMade()).find(({ name }) => name === "sound-1:old");
    expect(old?.usedAt).toBe(99);
    expect(await textIn(await media.get(ASSET))).toBe("用户的视频");
    vi.restoreAllMocks();
  });
});

describe("a project of the browser that moved into a folder", () => {
  const ASSET = "sha256-n4bQgYhMfWWaL-qgxVrQFaO_TxsrC4Is0V1sFbDwCgg=";
  const OTHER = "sha256-47DEQpj8HBSa-_TImW-5JCeuQeRkm5NMpJWZG3hSuFU=";
  const SOUND = "sound-1:abc";

  async function moved() {
    const opened = browser();
    const { library } = opened;
    await library.create(PROJECT, STATE);
    const media = library.media(PROJECT.id);
    await media.put(ASSET, file("用户的视频"));
    await media.put(OTHER, file("用户的图"));
    await media.put(SOUND, file("代码做的声音"));
    return { ...opened, media };
  }

  it("is kept by its folder from then on, and its log goes on", async () => {
    const { library } = await moved();
    const log = await logOf(library);
    await library.toFolder(PROJECT.id);
    expect(await library.list()).toEqual([expect.objectContaining({ ...PROJECT, folder: true })]);
    // A window that had it open goes on writing its log, and so does the next one.
    await log.append(new Uint8Array([4]), PROJECT.name);
    expect(await (await logOf(library)).load()).toEqual([STATE, new Uint8Array([4])]);
    // Saying so again changes nothing.
    await library.toFolder(PROJECT.id);
    expect(await library.list()).toEqual([expect.objectContaining({ folder: true })]);
  });

  it("keeps what windows were trying out on it", async () => {
    const { library, host, tab } = await moved();
    const memory = tab();
    const place = await host(memory).trials.open(PROJECT.id);
    await place.save("试改");
    place.close();
    await library.toFolder(PROJECT.id);
    const again = await host(memory).trials.open(PROJECT.id);
    expect(await again.load()).toBe("试改");
    again.close();
  });

  it("cannot be one that is not there", async () => {
    const { library } = browser();
    await expect(library.toFolder("project_none")).rejects.toThrow();
    expect(await library.list()).toEqual([]);
  });

  it("has copies of the files people brought in, which are all that can be let go of", async () => {
    const { library, media } = await moved();
    await library.toFolder(PROJECT.id);
    const copies = await library.copies(PROJECT.id);
    expect(copies.map(({ name }) => name).toSorted()).toEqual([ASSET, OTHER].toSorted());
    expect(copies.find(({ name }) => name === ASSET)?.size).toBe(file("用户的视频").size);
    await library.dropCopies(PROJECT.id, [ASSET, SOUND]);
    expect(await media.get(ASSET)).toBeUndefined();
    expect(await textIn(await media.get(OTHER))).toBe("用户的图");
    // What the editor made stays, whatever is asked.
    expect(await textIn(await media.get(SOUND))).toBe("代码做的声音");
    expect((await library.copies(PROJECT.id)).map(({ name }) => name)).toEqual([OTHER]);
  });

  it("is the only one whose files can go that way: a project of the browser keeps them", async () => {
    const { library, media } = await moved();
    await expect(library.dropCopies(PROJECT.id, [ASSET])).rejects.toThrow();
    await expect(library.dropCopies("project_none", [ASSET])).rejects.toThrow();
    expect(await textIn(await media.get(ASSET))).toBe("用户的视频");
  });

  it("are only its own copies", async () => {
    const { library } = await moved();
    const other = { id: "project_b", name: "别的" };
    await library.create(other, STATE);
    await library.media(other.id).put(ASSET, file("别的项目的视频"));
    await library.toFolder(PROJECT.id);
    await library.dropCopies(PROJECT.id, [ASSET]);
    expect(await textIn(await library.media(other.id).get(ASSET))).toBe("别的项目的视频");
    expect((await library.copies(other.id)).map(({ name }) => name)).toEqual([ASSET]);
  });
});

describe("a project that is a folder", () => {
  it("does not go the way a project of the browser goes, only with its folder", async () => {
    const { library } = browser();
    await library.create(PROJECT, STATE);
    await library.toFolder(PROJECT.id);
    await expect(library.remove(PROJECT.id)).rejects.toThrow();
    expect(await ids(library)).toEqual([PROJECT.id]);
    expect(await (await logOf(library)).load()).toEqual([STATE]);
    await library.remove(PROJECT.id, { folder: true });
    expect(await ids(library)).toEqual([]);
  });

  it("is not what a project of the browser is, which goes as it always did", async () => {
    const { library } = browser();
    await library.create(PROJECT, STATE);
    await library.remove(PROJECT.id);
    expect(await ids(library)).toEqual([]);
  });
});
