import { IDBFactory, IDBKeyRange as FakeKeyRange, IDBObjectStore } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHost } from "./browser.ts";
import { blobsKnown } from "./known-blobs.ts";
import { browserTakes } from "./takes.ts";
import { browserUnsentFiles, unsentFileKey } from "./unsent.ts";

/** What happened, in order: "known" once a write that makes blobs known is over, and each "cut". */
let happened: string[] = [];
let isBroken = false;
/** Runs as such a write was asked for. */
let onWrite: (() => void) | undefined;

beforeEach(() => {
  happened = [];
  isBroken = false;
  onWrite = undefined;
  vi.stubGlobal("IDBKeyRange", FakeKeyRange);
  const { slice } = Blob.prototype;
  vi.spyOn(Blob.prototype, "slice").mockImplementation(function (this: Blob, ...how) {
    happened.push("cut");
    return slice.apply(this, how);
  });
  const { put } = IDBObjectStore.prototype;
  vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (
    this: IDBObjectStore,
    ...what
  ) {
    if (this.transaction.db.name === "aq-offline-animaquill-known-blobs") {
      if (isBroken) throw new DOMException("full", "QuotaExceededError");
      expect((what[0] as Blob).size).toBeGreaterThan(0);
      this.transaction.addEventListener("complete", () => happened.push("known"));
      onWrite?.();
    }
    return put.apply(this, what);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("waiting until the browser knows the blobs it gave", () => {
  it("takes one write for all who wait at once, and another for who comes once that began", async () => {
    const factory = new IDBFactory();
    const known = () => blobsKnown(() => factory);
    await Promise.all(Array.from({ length: 50 }, known));
    expect(happened).toEqual(["known"]);

    happened = [];
    let late: Promise<void> | undefined;
    onWrite = () => {
      // This write is on its way: what is read from now on may be registered after it.
      late ??= known().then(() => void happened.push("late"));
    };
    await known();
    expect(happened).toEqual(["known"]);
    await late;
    expect(happened).toEqual(["known", "known", "late"]);
  });

  it("goes on where nothing can be written, and writes again once it can", async () => {
    const factory = new IDBFactory();
    isBroken = true;
    await blobsKnown(() => factory);
    await blobsKnown(() => {
      throw new DOMException("denied", "SecurityError");
    });
    expect(happened).toEqual([]);
    isBroken = false;
    await blobsKnown(() => factory);
    expect(happened).toEqual(["known"]);
  });

  it("goes on once its database was taken away", async () => {
    const factory = new IDBFactory();
    await blobsKnown(() => factory);
    await new Promise((resolve) => {
      const request = factory.deleteDatabase("aq-offline-animaquill-known-blobs");
      request.addEventListener("success", resolve);
    });
    await blobsKnown(() => factory);
    expect(happened).toEqual(["known", "known"]);
  });
});

describe("files kept in this browser", () => {
  const mediaOf = async (factory: IDBFactory) => {
    const { projects } = createHost(
      () => ({}) as Storage,
      () => factory,
    );
    await projects.create({ id: "project_a", name: "我的项目" }, new Uint8Array([1]));
    return projects.media("project_a");
  };

  it("are known before the first cut, as one is saved and as anybody gets one", async () => {
    const media = await mediaOf(new IDBFactory());
    await media.put("hash", new Blob(["内容"]));
    // The first is of the file that came in, for the copy.
    expect(happened).toEqual(["cut", "known", "cut"]);
    happened = [];
    const file = await media.get("hash");
    expect(happened).toEqual(["known", "cut"]);
    expect(await file?.text()).toBe("内容");
  });

  it("are there when they are empty, and when nothing can be written", async () => {
    const media = await mediaOf(new IDBFactory());
    await media.put("hash", new Blob([]));
    isBroken = true;
    expect((await media.get("hash"))?.size).toBe(0);
  });

  it("are not in the project once they cannot be read, and not taken for saved", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const media = await mediaOf(new IDBFactory());
    await media.put("hash", new Blob(["内容"]));
    const { arrayBuffer } = Blob.prototype;
    vi.spyOn(Blob.prototype, "arrayBuffer").mockImplementation(function (this: Blob) {
      // The byte that is tried, not the copy of what comes in.
      if (this.size !== 1) return arrayBuffer.apply(this);
      return Promise.reject(new DOMException("changed", "NotReadableError"));
    });
    expect(await media.get("hash")).toBeUndefined();
    expect(warn).toHaveBeenCalledOnce();
    await expect(media.put("other", new Blob(["别的"]))).rejects.toThrow("not kept as it is");
  });

  it("are known before the start page gets them back", async () => {
    const factory = new IDBFactory();
    const files = browserUnsentFiles(() => factory);
    const [one, two] = [new File(["1"], "a.png"), new File(["2"], "b.png")];
    await files.add([one, two]);
    expect(await files.read([one, two].map(unsentFileKey))).toHaveLength(2);
    expect(happened).toEqual(["known"]);
  });

  it("are known before a recording is put together of them", async () => {
    const factory = new IDBFactory();
    const takes = browserTakes(
      () => factory,
      () => undefined,
    );
    await takes.save({ id: "a", project: "p", startedAt: 1, state: {} });
    for (const seq of [0, 1, 2]) await takes.addPiece("a", seq, new Blob([`${seq}`]));
    const pieces = await takes.pieces("a");
    expect(happened).toEqual(["known"]);
    expect(await new Blob([...pieces]).text()).toBe("012");
  });
});
