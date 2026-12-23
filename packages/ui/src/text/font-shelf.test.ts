import { ProjectStore } from "@animaquill/core";
import type { CatalogFont } from "@animaquill/fonts";
import { formatHash } from "@animaquill/media";
import { createProject } from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import { bringFontsTo, fontShelf } from "./font-shelf.ts";
import { runWithFonts } from "./with-fonts.ts";

const BYTES = new TextEncoder().encode("字体");
const FONT = {
  id: "a@1",
  file: "a@1.woff2",
  hash: formatHash(new Uint8Array(await crypto.subtle.digest("SHA-256", BYTES))),
} as CatalogFont;

/** A site and a cache: what the site has is what `site` holds now. */
function setup(
  site: { bytes: Uint8Array<ArrayBuffer> | undefined },
  kept = new Map<string, Blob>(),
) {
  const asked: string[] = [];
  const shelf = fontShelf({
    base: "/fonts/",
    fetch: async (url) => {
      asked.push(url);
      return site.bytes ? new Response(site.bytes) : new Response("没有", { status: 404 });
    },
    cache: async () => ({
      match: async (url) => {
        const file = kept.get(String(url));
        return file && new Response(file);
      },
      put: async (url, answer) => void kept.set(String(url), await answer.blob()),
      delete: async (url) => kept.delete(String(url)),
    }),
  });
  return { shelf, kept, asked };
}

describe("fontShelf", () => {
  it("gets a file once, and has it without the site from then on", async () => {
    const site = { bytes: BYTES as Uint8Array<ArrayBuffer> | undefined };
    const { shelf, asked, kept } = setup(site);
    const [one, two] = await Promise.all([shelf.file(FONT), shelf.file(FONT)]);
    expect(await one.text()).toBe("字体");
    expect(two).toBe(one);
    site.bytes = undefined;
    const later = setup(site, kept);
    expect(await (await later.shelf.file(FONT)).text()).toBe("字体");
    expect(later.asked).toEqual([]);
    expect(asked).toEqual(["/fonts/a@1.woff2"]);
  });

  it("takes no other file, from the site or from the cache", async () => {
    const site = { bytes: new TextEncoder().encode("别的") as Uint8Array<ArrayBuffer> | undefined };
    const { shelf, kept } = setup(site);
    await expect(shelf.file(FONT)).rejects.toThrow("is not the font");
    expect(kept.size).toBe(0);
    kept.set("/fonts/a@1.woff2", new Blob(["坏了"]));
    site.bytes = BYTES;
    expect(await (await shelf.file(FONT)).text()).toBe("字体");
    expect(await kept.get("/fonts/a@1.woff2")?.text()).toBe("字体");
  });
});

describe("bringFontsTo", () => {
  const open = {};
  const project = () => open;

  it("says which could not be had or written, and why", async () => {
    const { shelf } = setup({ bytes: BYTES });
    const other = { ...FONT, id: "b@1", hash: "sha256-other" };
    const written: string[] = [];
    const bring = bringFontsTo(shelf, {
      project,
      write: async ({ id }) => {
        written.push(id);
        return "written";
      },
    });
    expect(await bring([FONT, other])).toEqual([{ font: other, reason: "download" }]);
    expect(written).toEqual(["a@1"]);
    const why = async (write: () => Promise<"access" | "occupied">) =>
      (await bringFontsTo(shelf, { project, write })([FONT])).map(({ reason }) => reason);
    expect(await why(async () => "access")).toEqual(["access"]);
    expect(await why(async () => "occupied")).toEqual(["occupied"]);
    expect(await why(() => Promise.reject(new Error("full")))).toEqual(["write"]);
  });

  it("writes a font once for all who need it at the same time, and again later", async () => {
    const { shelf } = setup({ bytes: BYTES });
    let count = 0;
    const bring = bringFontsTo(shelf, {
      project,
      write: async () => {
        count += 1;
        return "written";
      },
    });
    expect(await Promise.all([bring([FONT]), bring([FONT])])).toEqual([[], []]);
    expect(count).toBe(1);
    await bring([FONT]);
    expect(count).toBe(2);
  });

  it("writes nothing into another project that is open by then", async () => {
    const { shelf } = setup({ bytes: BYTES });
    const written: unknown[] = [];
    let now: object = open;
    const bring = bringFontsTo(shelf, {
      project: () => now,
      write: async () => {
        written.push(now);
        return "written";
      },
    });
    const first = bring([FONT]);
    now = {};
    expect(await bring([FONT])).toEqual([]);
    expect(await first).toHaveLength(1);
    expect(written).toEqual([now]);
  });
});

describe("runWithFonts", () => {
  it("writes nothing into a project that closed meanwhile", async () => {
    const store = ProjectStore.create(createProject({ name: "关掉的" }));
    const call = {
      type: "scene.add",
      params: {
        id: "a",
        manifest: { name: "a", entry: "index.html", runtime: 1 },
        files: { "index.html": "<b style='font-family: 得意黑'>" },
      },
    };
    const run = (isOpen: boolean) =>
      runWithFonts(
        async () => [],
        () => isOpen,
      )(store, [call]);
    expect(await run(false)).toBeUndefined();
    expect(store.getState().scenes).toEqual({});
    expect((await run(true))?.ok).toBe(true);
    expect(store.getState().assets).toHaveProperty("font-smiley-sans");
  });
});
