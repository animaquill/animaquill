import { describe, expect, it, vi } from "vitest";
import { builtInFiles } from "./built-in.ts";

const SITE = { base: "/assets/kit/new/", files: { "d3@7": ["index.js", "page.css"] } };

/** A site with a cache, as a browser has it. */
function setup({ hasCache = true } = {}) {
  const kept = new Map<string, Response>();
  const pathOf = (key: string | Request | URL) =>
    new URL(typeof key === "string" ? key : "url" in key ? key.url : key, "http://x").pathname;
  const cache = {
    match: async (key: RequestInfo | URL) => kept.get(pathOf(key))?.clone(),
    put: async (key: RequestInfo | URL, answer: Response) => void kept.set(pathOf(key), answer),
    keys: async () => [...kept.keys()].map((path) => ({ url: `http://x${path}` }) as Request),
    delete: async (key: RequestInfo | URL) => kept.delete(pathOf(key)),
  };
  const fetch = vi.fn(async (url: string) => new Response(`from ${url}`));
  const open = () =>
    builtInFiles({
      site: async () => SITE,
      fetch,
      cache: async () => (hasCache ? cache : undefined),
    });
  return { kept, fetch, open };
}

describe("the files of what is built in", () => {
  it("come from the site, once, by where a scene has them", async () => {
    const { fetch, open } = setup();
    const files = open();
    const [first, second] = await Promise.all([files("d3@7"), files("d3@7")]);
    expect([...first.keys()]).toEqual(["aq-lib/d3@7/index.js", "aq-lib/d3@7/page.css"]);
    expect(second).toBe(first);
    expect(await first.get("aq-lib/d3@7/index.js")?.text()).toBe(
      "from /assets/kit/new/d3@7/index.js",
    );
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("are there without a network when they were used before", async () => {
    const { fetch, open } = setup();
    await open()("d3@7");
    fetch.mockRejectedValue(new TypeError("offline"));
    expect((await open()("d3@7")).size).toBe(2);
  });

  it("can be had later when there was no network", async () => {
    const { fetch, open } = setup({ hasCache: false });
    const files = open();
    fetch.mockRejectedValueOnce(new TypeError("offline"));
    await expect(files("d3@7")).rejects.toThrow("offline");
    expect((await files("d3@7")).size).toBe(2);
  });

  it("are not what a server says instead of them", async () => {
    const { fetch, kept, open } = setup();
    fetch.mockResolvedValue(new Response("not here", { status: 404 }));
    await expect(open()("d3@7")).rejects.toThrow("404");
    expect(kept.size).toBe(0);
  });

  it("do not pile up with every version of the editor", async () => {
    const { kept, open } = setup();
    kept.set("/assets/kit/old/d3@7/index.js", new Response("old"));
    await open()("d3@7");
    expect([...kept.keys()].every((path) => path.startsWith("/assets/kit/new/"))).toBe(true);
  });

  it("are not there for a name nobody has", async () => {
    await expect(setup().open()("nothing@1")).rejects.toThrow("nothing@1");
  });
});
