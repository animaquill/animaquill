import { IDBFactory, IDBKeyRange as FakeKeyRange } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { browserTakes } from "./takes.ts";

beforeEach(() => vi.stubGlobal("IDBKeyRange", FakeKeyRange));
afterEach(() => vi.unstubAllGlobals());

const store = (factory = new IDBFactory()) =>
  browserTakes(
    () => factory,
    () => undefined,
  );

const take = (id: string, project = "p") => ({ id, project, startedAt: 1, state: { frame: 30 } });

const textOf = async (pieces: readonly Blob[]) => Promise.all(pieces.map((each) => each.text()));

describe("a voice that is not in its project yet", () => {
  it("is there for the next page with all that was recorded, in order", async () => {
    const factory = new IDBFactory();
    const before = store(factory);
    await before.save(take("a"));
    await before.save(take("other", "q"));
    for (const seq of [0, 1, 10, 2]) await before.addPiece("a", seq, new Blob([`piece ${seq}`]));
    await before.addPiece("other", 0, new Blob(["not this"]));
    const after = store(factory);
    expect(await after.list("p")).toEqual([take("a")]);
    expect(await textOf(await after.pieces("a"))).toEqual([
      "piece 0",
      "piece 1",
      "piece 2",
      "piece 10",
    ]);
  });

  it("goes with its pieces, and one given up takes no more", async () => {
    const takes = store();
    await takes.save(take("a"));
    await takes.addPiece("a", 0, new Blob(["piece"]));
    await takes.remove("a");
    expect(await takes.list("p")).toEqual([]);
    expect(await takes.pieces("a")).toEqual([]);
    await expect(takes.addPiece("a", 1, new Blob(["late"]))).rejects.toMatchObject({
      name: "NotFoundError",
    });
    expect(await takes.pieces("a")).toEqual([]);
  });

  it("goes with its project", async () => {
    const takes = store();
    await takes.save(take("a"));
    await takes.save(take("b", "q"));
    await takes.forget("p");
    expect(await takes.list("p")).toEqual([]);
    expect(await takes.list("q")).toEqual([take("b", "q")]);
  });

  it("belongs to one window at a time", async () => {
    const takes = store();
    const release = await takes.claim("a");
    expect(await takes.claim("a")).toBeUndefined();
    release?.();
    expect(await takes.claim("a")).toBeDefined();
  });
});
