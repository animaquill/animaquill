import type { BringFonts, FontTrouble } from "@animaquill/core";
import type { CatalogFont } from "@animaquill/fonts";
import { formatHash } from "@animaquill/media";
import type { WriteResult } from "../folder/assets.ts";

/**
 * The files of the fonts that come with the editor. Each comes from the site of the editor the
 * first time it is used, is checked against the catalog, and stays in the cache of the browser, so
 * that it is there without a network from then on.
 */
export interface FontShelf {
  /** The file of a font. Rejects when it cannot be had, or is not the one of the catalog. */
  file(font: CatalogFont): Promise<Blob>;
  /** Whether it is here already, so that using it takes no network. */
  has(font: CatalogFont): Promise<boolean>;
}

/** What the shelf takes of the browser. */
export interface FontSource {
  /** Where the files are, with a slash at the end. */
  readonly base: string;
  readonly fetch: (url: string) => Promise<Response>;
  /** Nothing where the browser keeps no cache, as in a private window of some. */
  readonly cache: () => Promise<Pick<Cache, "match" | "put" | "delete"> | undefined>;
}

/** How long a file can take before a change does not wait for it any more. */
const PATIENCE_MS = 60_000;

async function hashOf(file: Blob): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return formatHash(new Uint8Array(digest));
}

export function fontShelf({ base, fetch, cache }: FontSource): FontShelf {
  const had = new Map<string, Promise<Blob>>();

  const load = async (font: CatalogFont): Promise<Blob> => {
    const url = `${base}${font.file}`;
    const kept = await cache().catch(() => undefined);
    const known = await kept?.match(url).catch(() => undefined);
    if (known) {
      const file = await known.blob();
      if ((await hashOf(file)) === font.hash) return file;
      await kept?.delete(url).catch(() => {});
    }
    const answer = await fetch(url);
    if (!answer.ok) throw new Error(`${url}: ${answer.status}`);
    const file = await answer.blob();
    // A site can answer with a page of its own, and a network in between with anything.
    if ((await hashOf(file)) !== font.hash) throw new Error(`${url} is not the font it should be`);
    // A disk that is full only means that it comes from the site the next time as well.
    await kept?.put(url, new Response(file)).catch(() => {});
    return file;
  };

  return {
    file: (font) => {
      const known = had.get(font.id);
      if (known) return known;
      const loading = load(font);
      had.set(font.id, loading);
      // Without a network it fails now, and later it may be there.
      loading.catch(() => had.delete(font.id));
      return loading;
    },
    has: async (font) => {
      const known = had.get(font.id);
      if (known) {
        return known.then(
          () => true,
          () => false,
        );
      }
      const kept = await cache().catch(() => undefined);
      return (await kept?.match(`${base}${font.file}`).catch(() => undefined)) !== undefined;
    },
  };
}

/** The shelf of this editor. */
export const editorFonts: FontShelf = fontShelf({
  base: `${import.meta.env.BASE_URL}fonts/`,
  fetch: (url) => fetch(url, { signal: AbortSignal.timeout(PATIENCE_MS) }),
  cache: async () => ("caches" in globalThis ? caches.open("animaquill-fonts") : undefined),
});

/** Where the fonts of a change go. */
export interface FontPlace {
  /** The open project, as something of its own: another one is another object. */
  readonly project: () => object | undefined;
  /** Puts the file of a font where the files of the open project go. */
  readonly write: (font: CatalogFont, file: Blob) => Promise<WriteResult>;
}

/**
 * Puts the files of fonts where the files of the open project go, for `executeWithFonts`. Changes
 * that need the same font at the same time wait for one file, which is written once. Where the
 * project closes meanwhile, nothing is written into the one that is open by then.
 */
export function bringFontsTo(shelf: FontShelf, { project, write }: FontPlace): BringFonts {
  const coming = new WeakMap<object, Map<string, Promise<FontTrouble | undefined>>>();

  const bring = async (font: CatalogFont, open: object): Promise<FontTrouble | undefined> => {
    let file: Blob;
    try {
      file = await shelf.file(font);
    } catch (error) {
      console.warn(`The font ${font.id} could not be had`, error);
      return "download";
    }
    if (project() !== open) return "write";
    try {
      const written = await write(font, file);
      return written === "written" ? undefined : written;
    } catch (error) {
      console.warn(`The font ${font.id} could not be written`, error);
      return "write";
    }
  };

  const bringOnce = (font: CatalogFont, open: object): Promise<FontTrouble | undefined> => {
    const own = coming.get(open) ?? new Map<string, Promise<FontTrouble | undefined>>();
    coming.set(open, own);
    const known = own.get(font.id);
    if (known) return known;
    // Only while it is on its way: people can take the file away again.
    const going = bring(font, open).finally(() => own.delete(font.id));
    own.set(font.id, going);
    return going;
  };

  return async (fonts) => {
    const open = project();
    const troubles = await Promise.all(
      fonts.map((font) => (open ? bringOnce(font, open) : ("write" as const))),
    );
    return fonts.flatMap((font, index) => {
      const reason = troubles[index];
      return reason ? [{ font, reason }] : [];
    });
  };
}
