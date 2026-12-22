import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import { browserCoverStore, type CoverChannel } from "./covers.ts";
import { coverEtag, type ProjectCover } from "./index.ts";

/** Windows of one browser: what one posts, the others hear. */
function browserOf() {
  const factory = new IDBFactory();
  const windows = new Set<(key: string) => void>();
  const channel = (): CoverChannel => {
    let own: ((key: string) => void) | undefined;
    return {
      post: (key) => {
        for (const listener of windows) if (listener !== own) listener(key);
      },
      listen(listener) {
        own = listener;
        windows.add(listener);
        return () => windows.delete(listener);
      },
    };
  };
  return () => browserCoverStore(() => factory, channel);
}

const webp = (text: string) => new Blob([text], { type: "image/webp" });
const cover = (etag: string, more: Partial<ProjectCover> = {}): ProjectCover => ({
  picture: webp(etag),
  at: 1,
  etag,
  ...more,
});

describe("the covers of a browser", () => {
  it("keeps one for each project, which every window reads and hears of", async () => {
    const windowOf = browserOf();
    const one = windowOf();
    const other = windowOf();
    const heard: string[] = [];
    other.listen((key) => heard.push(key));
    await one.put("folder-1", cover("a", { durationMs: 4200, made: "v1" }));
    const read = await other.read(["folder-1", "folder-2"]);
    expect([...read.keys()]).toEqual(["folder-1"]);
    expect(read.get("folder-1")).toMatchObject({ etag: "a", durationMs: 4200, made: "v1" });
    expect(await read.get("folder-1")?.picture.text()).toBe("a");
    expect(heard).toEqual(["folder-1"]);
    await other.forget("folder-1");
    expect((await one.read(["folder-1"])).size).toBe(0);
  });

  it("keeps what the editor made in place of its own, but not of one people chose", async () => {
    const store = browserOf()();
    await store.put("p", cover("a"));
    expect(await store.made("p", cover("a", { at: 2, made: "v2" }))).toMatchObject({
      etag: "a",
      made: "v2",
    });
    expect(await store.made("p", cover("b", { at: 3, durationMs: 10 }))).toMatchObject({
      etag: "b",
      durationMs: 10,
    });
    await store.put("p", cover("mine", { chosen: true }));
    const kept = await store.made("p", cover("c", { at: 4, durationMs: 20, made: "v4" }));
    expect(kept).toMatchObject({ etag: "mine", chosen: true, durationMs: 20 });
    expect(kept.auto?.etag).toBe("c");
    expect((await store.read(["p"])).get("p")).toMatchObject({ etag: "mine", made: "v4" });
    expect(await (await store.read(["p"])).get("p")?.auto?.picture.text()).toBe("c");
  });

  it("knows a picture by its bytes", async () => {
    // The start of the SHA-256 of "abc", base64url.
    expect(await coverEtag(new Blob(["abc"]))).toBe("ungWv48Bz-pBQUDeXa4iI7");
  });
});
