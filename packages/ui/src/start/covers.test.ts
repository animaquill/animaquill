import type { ProjectCover } from "@animaquill/host";
import { memoryCoverStore } from "@animaquill/host/browser";
import { describe, expect, it } from "vitest";
import type { ProjectCard } from "./cards.ts";
import { StartCovers, type PictureUrls } from "./covers.ts";

const card = (id: string): ProjectCard => ({
  id,
  kind: "folder",
  name: id,
  record: undefined,
  openedAt: 1,
  updatedAt: 1,
  starred: false,
  group: undefined,
  description: undefined,
});

const picture = (text: string) => new Blob([text], { type: "image/webp" });
const cover = (etag: string, at: number, durationMs?: number): ProjectCover => ({
  picture: picture(etag),
  at,
  etag,
  ...(durationMs !== undefined && { durationMs }),
});

/** Addresses that say which picture they are of. */
function urls(): PictureUrls & { readonly live: Set<string> } {
  const live = new Set<string>();
  let count = 0;
  return {
    live,
    create: (blob) => {
      const url = `blob:${++count}:${(blob as Blob & { label?: string }).size}`;
      live.add(url);
      return url;
    },
    revoke: (url) => void live.delete(url),
  };
}

async function settle(): Promise<void> {
  for (let turn = 0; turn < 20; turn++) await new Promise((resolve) => setImmediate(resolve));
}

describe("the covers of the start page", () => {
  it("shows what this browser keeps, with its length", async () => {
    const covers = memoryCoverStore();
    await covers.put("folder-1", cover("a", 5, 42_000));
    const start = new StartCovers({ covers, urls: urls() });
    start.show([card("folder-1"), card("folder-2")]);
    await settle();
    expect(start.getSnapshot().get("folder-1")).toEqual({
      url: expect.stringMatching(/^blob:/),
      durationMs: 42_000,
      chosen: false,
    });
    expect(start.getSnapshot().get("folder-2")).toEqual({
      url: undefined,
      durationMs: undefined,
      chosen: false,
    });
  });

  it("lets go of the addresses no card shows any more", async () => {
    const addresses = urls();
    const covers = memoryCoverStore();
    await covers.put("folder-1", cover("a", 1));
    const start = new StartCovers({ covers, urls: addresses });
    start.show([card("folder-1")]);
    await settle();
    expect(addresses.live.size).toBe(1);
    start.show([]);
    expect(addresses.live.size).toBe(0);
  });

  it("follows a cover made in a window, as people leave a project", async () => {
    const covers = memoryCoverStore();
    const start = new StartCovers({ covers, urls: urls() });
    start.show([card("folder-1")]);
    await settle();
    expect(start.getSnapshot().get("folder-1")?.url).toBeUndefined();
    await covers.put("folder-1", cover("a", 1, 3000));
    await settle();
    expect(start.getSnapshot().get("folder-1")).toMatchObject({ durationMs: 3000 });
    expect(start.getSnapshot().get("folder-1")?.url).toMatch(/^blob:/);
  });

  it("says which covers people chose", async () => {
    const covers = memoryCoverStore();
    await covers.put("folder-1", { ...cover("mine", 10), chosen: true });
    const start = new StartCovers({ covers, urls: urls() });
    start.show([card("folder-1")]);
    await settle();
    expect(start.getSnapshot().get("folder-1")?.chosen).toBe(true);
    // Back to the editor's.
    await covers.put("folder-1", cover("made", 20));
    await settle();
    expect(start.getSnapshot().get("folder-1")?.chosen).toBe(false);
  });

  it("works without a place to keep covers", async () => {
    const start = new StartCovers({ urls: urls() });
    start.show([card("folder-1")]);
    await settle();
    expect(start.getSnapshot().get("folder-1")).toEqual({
      url: undefined,
      durationMs: undefined,
      chosen: false,
    });
  });
});
