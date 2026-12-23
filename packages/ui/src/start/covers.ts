import type { CoverStore, ProjectCover } from "@animaquill/host";
import { Emitter } from "../workbench/emitter.ts";
import type { ProjectCard } from "./cards.ts";

/**
 * The covers on the cards of the start page: what this browser keeps of each project it opened
 * (`Host.covers`). Without one a card shows a colour and a letter.
 */

export interface CardCover {
  /** An address of the picture for an `<img>`, or undefined where there is none. */
  readonly url: string | undefined;
  /** The shape of the picture, width over height; undefined where that is not known. */
  readonly ratio: number | undefined;
  /** How long the main timeline is, in milliseconds, where that is known. */
  readonly durationMs: number | undefined;
  /** People chose the picture themselves, see `ProjectCover.chosen`. */
  readonly chosen: boolean;
}

/** Addresses of pictures: object URLs in a browser. */
export interface PictureUrls {
  create(picture: Blob): string;
  revoke(url: string): void;
}

/** The shape of a picture, width over height, or undefined where it cannot be read. */
export type RatioOf = (picture: Blob) => Promise<number | undefined>;

const ratioOfPicture: RatioOf = async (picture) => {
  try {
    const image = await createImageBitmap(picture);
    const ratio = image.width / image.height;
    image.close();
    return Number.isFinite(ratio) && ratio > 0 ? ratio : undefined;
  } catch {
    return undefined;
  }
};

export interface StartCoversOptions {
  readonly covers?: CoverStore | undefined;
  readonly urls?: PictureUrls;
  readonly ratioOf?: RatioOf;
}

const objectUrls: PictureUrls = {
  create: (picture) => URL.createObjectURL(picture),
  revoke: (url) => URL.revokeObjectURL(url),
};

const NONE: ReadonlyMap<string, CardCover> = new Map();

export class StartCovers {
  readonly #covers: CoverStore | undefined;
  readonly #urls: PictureUrls;
  readonly #ratioOf: RatioOf;
  readonly #emitter = new Emitter();
  #snapshot: ReadonlyMap<string, CardCover> = NONE;
  #cards: readonly ProjectCard[] = [];
  /** What this browser keeps, by the project, as last read. */
  readonly #kept = new Map<string, ProjectCover>();
  /** The shapes of the pictures read, by what each is known by. */
  readonly #ratios = new Map<string, number>();
  /** Projects whose cover was read, whether there was one or not. */
  readonly #read = new Set<string>();
  /** Projects whose cover changed since it was read. */
  readonly #stale = new Set<string>();
  /** An address for each picture shown, by the project. */
  readonly #shown = new Map<string, { readonly etag: string; readonly url: string }>();
  #reading: Promise<void> | undefined;
  #closed = false;
  readonly #stop: () => void;

  constructor({ covers, urls = objectUrls, ratioOf = ratioOfPicture }: StartCoversOptions) {
    this.#covers = covers;
    this.#urls = urls;
    this.#ratioOf = ratioOf;
    // A cover made in a window, also as people left a project in this one.
    this.#stop =
      covers?.listen((key) => {
        this.#stale.add(key);
        void this.#readKept();
      }) ?? (() => {});
  }

  subscribe = this.#emitter.subscribe;
  /** By the id of each card, see `ProjectCard.id`. */
  getSnapshot = (): ReadonlyMap<string, CardCover> => this.#snapshot;

  /** The cards there are now: their covers are read. */
  show(cards: readonly ProjectCard[]): void {
    if (this.#closed) return;
    this.#cards = cards;
    this.#compose();
    void this.#readKept();
  }

  close(): void {
    this.#closed = true;
    this.#stop();
    for (const { url } of this.#shown.values()) this.#urls.revoke(url);
    this.#shown.clear();
  }

  /** Reads what this browser keeps for the cards that were not read yet, one read at a time. */
  async #readKept(): Promise<void> {
    if (this.#reading) {
      await this.#reading;
      if (this.#toRead().length > 0) return this.#readKept();
      return;
    }
    const keys = this.#toRead();
    const covers = this.#covers;
    if (keys.length === 0 || !covers) return;
    for (const key of keys) this.#stale.delete(key);
    this.#reading = (async () => {
      try {
        const found = await covers.read(keys);
        for (const key of keys) {
          const cover = found.get(key);
          if (cover) this.#kept.set(key, cover);
          else this.#kept.delete(key);
        }
        // Before they show: a card does not change its shape under the pointer.
        await Promise.all(
          [...found.values()].map(async ({ etag, picture }) => {
            if (this.#ratios.has(etag)) return;
            const ratio = await this.#ratioOf(picture);
            if (ratio !== undefined) this.#ratios.set(etag, ratio);
          }),
        );
      } catch (error) {
        console.warn("The covers of projects could not be read", error);
      }
      for (const key of keys) this.#read.add(key);
    })();
    await this.#reading;
    this.#reading = undefined;
    if (!this.#closed) this.#compose();
  }

  #toRead(): string[] {
    return this.#cards
      .map(({ id }) => id)
      .filter((key) => !this.#read.has(key) || this.#stale.has(key));
  }

  /** What each card shows. */
  #compose(): void {
    const next = new Map<string, CardCover>();
    for (const { id } of this.#cards) {
      const kept = this.#kept.get(id);
      next.set(id, {
        url: kept && this.#urlOf(id, kept),
        ratio: kept && this.#ratios.get(kept.etag),
        durationMs: kept?.durationMs,
        chosen: kept?.chosen === true,
      });
    }
    // Pictures no card shows any more.
    for (const [key, { url }] of this.#shown) {
      if (next.get(key)?.url === url) continue;
      this.#urls.revoke(url);
      this.#shown.delete(key);
    }
    if (sameCovers(this.#snapshot, next)) return;
    this.#snapshot = next;
    this.#emitter.emit();
  }

  #urlOf(key: string, cover: ProjectCover): string {
    const shown = this.#shown.get(key);
    // The same picture keeps its address, whatever else was kept with it: it does not flicker.
    if (shown?.etag === cover.etag) return shown.url;
    if (shown) this.#urls.revoke(shown.url);
    const url = this.#urls.create(cover.picture);
    this.#shown.set(key, { etag: cover.etag, url });
    return url;
  }
}

/** The one the editor made of a project whose cover people chose, as a cover of its own. */
export function autoOf(cover: ProjectCover): ProjectCover | undefined {
  const { auto, chosen: _chosen, ...rest } = cover;
  return auto && { ...rest, picture: auto.picture, at: auto.at, etag: auto.etag };
}

function sameCovers(a: ReadonlyMap<string, CardCover>, b: ReadonlyMap<string, CardCover>) {
  if (a.size !== b.size) return false;
  for (const [id, cover] of a) {
    const other = b.get(id);
    if (
      !other ||
      other.url !== cover.url ||
      other.ratio !== cover.ratio ||
      other.durationMs !== cover.durationMs ||
      other.chosen !== cover.chosen
    )
      return false;
  }
  return true;
}
