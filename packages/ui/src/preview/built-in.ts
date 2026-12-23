// oxlint-disable-next-line typescript/triple-slash-reference -- packages that bundle this need it too
/// <reference path="../virtual.d.ts" />
import { builtInPath } from "@animaquill/scene-kit";
import { loadLater } from "../app/part-loader.ts";

/**
 * The files of the built-in libraries and fonts, which scenes get as the plan names them
 * (`SceneSource.libraries`, `fonts`). Each comes from the site the first time a scene uses it, and
 * then from the cache of the browser, so that it is there without a network too.
 */

/** Where they are, from the build of the editor. */
export interface KitSite {
  readonly base: string;
  readonly files: Readonly<Record<string, readonly string[]>>;
}

/** What this takes of the browser. */
export interface KitSource {
  readonly site: () => Promise<KitSite>;
  readonly fetch: (url: string) => Promise<Response>;
  /** Nothing where the browser keeps no cache, as in a private window of some. */
  readonly cache: () => Promise<Pick<Cache, "match" | "put" | "keys" | "delete"> | undefined>;
}

/** Everything of one library or font, by where a scene has it. Rejects when it cannot be had. */
export type BuiltInFiles = (id: string) => Promise<ReadonlyMap<string, Blob>>;

export function builtInFiles({ site, fetch, cache }: KitSource): BuiltInFiles {
  const had = new Map<string, Promise<ReadonlyMap<string, Blob>>>();
  let opened: ReturnType<KitSource["cache"]> | undefined;

  /** Files of an editor before this one stay out of the way of what people keep on their disk. */
  const open = (base: string) => {
    opened ??= cache()
      .then(async (kept) => {
        const current = new URL(base, "http://x").pathname;
        for (const request of (await kept?.keys()) ?? []) {
          if (!new URL(request.url).pathname.startsWith(current)) await kept?.delete(request);
        }
        return kept;
      })
      .catch(() => undefined);
    return opened;
  };

  const load = async (id: string) => {
    const { base, files } = await site();
    const names = files[id];
    if (!names) throw new Error(`This editor has no ${id}`);
    const kept = await open(base);
    const loaded = await Promise.all(
      names.map(async (name) => {
        const url = `${base}${id}/${name}`;
        const known = await kept?.match(url).catch(() => undefined);
        if (known) return [builtInPath(id, name), await known.blob()] as const;
        const answer = await fetch(url);
        if (!answer.ok) throw new Error(`${url}: ${answer.status}`);
        const file = await answer.clone().blob();
        // A disk that is full only means that it comes from the site the next time as well.
        await kept?.put(url, answer).catch(() => {});
        return [builtInPath(id, name), file] as const;
      }),
    );
    return new Map(loaded);
  };

  return (id) => {
    const known = had.get(id);
    if (known) return known;
    const loading = load(id);
    had.set(id, loading);
    // Without a network it fails now, and later it may be there.
    loading.catch(() => had.delete(id));
    return loading;
  };
}

/** Those of this editor. */
export const editorBuiltIns: BuiltInFiles = builtInFiles({
  site: () => import("virtual:animaquill-scene-kit"),
  fetch: (url) => fetch(url),
  cache: async () => ("caches" in globalThis ? caches.open("animaquill-kit") : undefined),
});
// What a new scene starts with, and the templates: with it they show without a network as well.
loadLater(() => editorBuiltIns("aq/kit@1"));
