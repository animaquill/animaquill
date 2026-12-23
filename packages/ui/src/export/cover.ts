import { timelineLength, type ProjectState, type ProjectStore } from "@animaquill/core";
import { COVER_BYTES, coverEtag, type CoverStore } from "@animaquill/host";
import { parseTime, toSeconds } from "@animaquill/schema";

/**
 * The cover of a project for its card on the start page. The editor makes one while people leave it
 * alone: a frame of the main timeline, as the still export draws it, made small and kept in this
 * browser (`Host.covers`). It never gets in the way: not while the preview plays, an export runs, a
 * dialog is open or the page is in the background; not in the project, its undo or its changes;
 * and when it fails nobody hears of it.
 */

export interface CoverTiming {
  /** How long the project has to stay as it is before a cover is made of it. */
  readonly idleMs: number;
  /** A project gets a cover once in this long at most. */
  readonly everyMs: number;
  /** When something else needs the computer, how long until it is asked again. */
  readonly retryMs: number;
  /** How long a picture may take before it is given up on. */
  readonly pictureMs: number;
}

export const COVER_TIMING: CoverTiming = {
  idleMs: 30_000,
  everyMs: 5 * 60_000,
  retryMs: 15_000,
  pictureMs: 60_000,
};

/** The longer side of a cover, in pixels: sharp on a card, and a few dozen kilobytes. */
export const COVER_SIDE = 480;
/** The qualities a cover is tried at, until it is small enough, see `COVER_BYTES`. */
export const COVER_QUALITIES: readonly number[] = [0.75, 0.6, 0.45, 0.3];
/** WebP where the browser makes it, JPEG where not, as Safari. */
const COVER_TYPES = ["image/webp", "image/jpeg"] as const;

/** How large a cover of a picture of `width` × `height` is: its longer side `COVER_SIDE`. */
export function coverSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, COVER_SIDE / Math.max(width, height, 1));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** A picture made small, to be encoded at a type and a quality. */
export type CoverEncoder = (type: string, quality: number) => Promise<Blob>;

/**
 * The cover of a picture: the first type the browser makes, at the best quality that is small
 * enough. Undefined where none is, and the project gets no cover this time.
 */
export async function encodeCover(encode: CoverEncoder): Promise<Blob | undefined> {
  for (const type of COVER_TYPES) {
    for (const quality of COVER_QUALITIES) {
      const blob = await encode(type, quality);
      // The browser does not make this type, and makes a PNG instead.
      if (blob.type !== type) break;
      if (blob.size <= COVER_BYTES) return blob;
    }
  }
  return undefined;
}

/** In the browser: drawn small on a canvas of its own. The picture stays whoever's it was. */
export function canvasEncoder(image: ImageBitmap): CoverEncoder {
  const { width, height } = coverSize(image.width, image.height);
  const canvas = new OffscreenCanvas(width, height);
  const painter = canvas.getContext("2d");
  if (!painter) throw new Error("No 2D context");
  painter.imageSmoothingQuality = "high";
  painter.drawImage(image, 0, 0, width, height);
  return (type, quality) => canvas.convertToBlob({ type, quality });
}

/** What a cover is made of: a moment of a timeline of the project as it was. */
export interface CoverShot {
  readonly state: ProjectState;
  /** What this browser keeps the project by. */
  readonly key: string;
  readonly timeline: string;
  readonly seconds: number;
}

/**
 * The moment a cover shows, and how long the main timeline is: the frame the project chose for its
 * cover (`cover` of animaquill.json, which the project properties set), where it is still on its
 * timeline; else one second into the main timeline, past a fade from black, or the middle of a
 * shorter one. Undefined for a project without a timeline, or with nothing in it yet: the colour and
 * the letter of its card say more than a black picture.
 */
export function coverShotOf(
  state: ProjectState,
  key: string,
): (CoverShot & { readonly durationMs: number }) | undefined {
  const timeline = state.manifest.timelines?.find((name) => state.timelines[name]);
  const main = timeline === undefined ? undefined : state.timelines[timeline];
  if (timeline === undefined || !main) return undefined;
  const length = toSeconds(timelineLength(main));
  const durationMs = Math.round(length * 1000);
  const chosen = chosenShot(state);
  if (chosen) return { state, key, ...chosen, durationMs };
  if (Object.keys(main.clips ?? {}).length === 0) return undefined;
  return { state, key, timeline, seconds: length > 1 ? 1 : length / 2, durationMs };
}

/** The frame the project chose for its cover, while it is on a timeline the project has. */
function chosenShot(state: ProjectState): { timeline: string; seconds: number } | undefined {
  const { cover } = state.manifest;
  const chosen = cover && state.timelines[cover.timeline];
  if (!cover || !chosen) return undefined;
  try {
    const seconds = toSeconds(parseTime(cover.time));
    const length = toSeconds(timelineLength(chosen));
    return seconds >= 0 && (seconds < length || seconds === 0)
      ? { timeline: cover.timeline, seconds }
      : undefined;
  } catch {
    return undefined;
  }
}

/** What the project is, as versions of it are told apart: the same anywhere it is the same. */
export async function versionOf(store: Pick<ProjectStore, "stateVector" | "deletions">) {
  const vector = store.stateVector();
  const deletions = store.deletions();
  const both = new Uint8Array(vector.length + deletions.length);
  both.set(vector);
  both.set(deletions, vector.length);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", both));
  return [...digest.subarray(0, 16)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

// ---- making covers of the open project

export interface CoverMakerOptions {
  /** The open project, and what this browser keeps it by. */
  readonly session: {
    readonly store: ProjectStore | undefined;
    readonly key: string | undefined;
    subscribe(listener: () => void): () => void;
  };
  readonly covers: CoverStore;
  /**
   * The picture of a moment, as the still export draws it. It has to take what it needs of the
   * project before it first waits: the project may be closed by then.
   */
  readonly picture: (shot: CoverShot, signal: AbortSignal) => Promise<ImageBitmap>;
  /** Makes a cover of a picture, see `encodeCover`. */
  readonly encode?: (image: ImageBitmap) => Promise<Blob | undefined>;
  /** Whether people need the computer for something else now: playing, an export, a dialog. */
  readonly isBusy: () => boolean;
  /** Whether a cover may be made as people leave the project: not while an export runs. */
  readonly mayLeave?: () => boolean;
  readonly timing?: Partial<CoverTiming>;
  readonly now?: () => number;
}

interface Open {
  readonly store: ProjectStore;
  readonly key: string;
  /** How many times the project changed while it was open here. */
  changes: number;
  /** Which of those the kept cover shows: -1 where that is not known, or none. */
  shows: number;
  /** When its cover was last made, as far as this window knows. */
  lastAt: number;
  /** Its cover was looked at. */
  isLooked: boolean;
  timer: ReturnType<typeof setTimeout> | undefined;
  stop: () => void;
}

const isYield = (error: unknown) => error instanceof DOMException && error.name === "AbortError";

const defaultEncode = (image: ImageBitmap) => encodeCover(canvasEncoder(image));

export class CoverMaker {
  readonly #options: CoverMakerOptions;
  readonly #timing: CoverTiming;
  #open: Open | undefined;
  /** One picture at a time, whatever it is of. */
  #making = false;
  /** Stops the picture being made, see `yieldNow`. */
  #stopping: AbortController | undefined;
  readonly #stop: () => void;

  constructor(options: CoverMakerOptions) {
    this.#options = options;
    this.#timing = { ...COVER_TIMING, ...options.timing };
    this.#stop = options.session.subscribe(this.#follow);
    this.#follow();
  }

  get #now(): number {
    return (this.#options.now ?? Date.now)();
  }

  close(): void {
    this.#stop();
    this.#let();
  }

  /**
   * People leave the open project: where it changed since its cover was made, a cover is made of
   * it as it is now. Nothing waits for it, and where it cannot be made, it is not.
   */
  leaving(): void {
    const open = this.#open;
    if (!open || open.shows === open.changes || this.#making) return;
    // Nothing is known of its cover yet, and nothing changed: the next time it opens.
    if (!open.isLooked && open.changes === 0) return;
    if (this.#options.mayLeave && !this.#options.mayLeave()) return;
    clearTimeout(open.timer);
    open.timer = undefined;
    void this.#make(open);
  }

  /**
   * Something else needs the computer now, as an export that begins: a picture being made stops at
   * once, and is made again later.
   */
  yieldNow(): void {
    this.#stopping?.abort(new DOMException("Something else needs the computer", "AbortError"));
  }

  #follow = (): void => {
    const { store, key } = this.#options.session;
    if (store === this.#open?.store) return;
    this.#let();
    if (!store || key === undefined) return;
    const open: Open = {
      store,
      key,
      changes: 0,
      shows: -1,
      lastAt: -Infinity,
      isLooked: false,
      timer: undefined,
      stop: () => {},
    };
    open.stop = store.subscribe(() => {
      open.changes += 1;
      this.#schedule(open, this.#timing.idleMs);
    });
    this.#open = open;
    void this.#look(open);
  };

  #let(): void {
    const open = this.#open;
    if (!open) return;
    this.#open = undefined;
    open.stop();
    clearTimeout(open.timer);
  }

  /** What is kept of the cover of a project that opened: whether it shows it as it is. */
  async #look(open: Open): Promise<void> {
    const changes = open.changes;
    try {
      const [kept, version] = await Promise.all([
        this.#options.covers.read([open.key]).then((found) => found.get(open.key)),
        versionOf(open.store),
      ]);
      if (kept) open.lastAt = Math.max(open.lastAt, kept.at);
      if (kept?.made === version && open.changes === changes) open.shows = changes;
    } catch (error) {
      console.warn("The cover of the project could not be read", error);
    }
    open.isLooked = true;
    if (this.#open === open && open.shows !== open.changes)
      this.#schedule(open, this.#timing.idleMs);
  }

  #schedule(open: Open, ms: number): void {
    if (this.#open !== open) return;
    clearTimeout(open.timer);
    const at = Math.max(this.#now + ms, open.lastAt + this.#timing.everyMs);
    open.timer = setTimeout(() => this.#attempt(open), at - this.#now);
  }

  #attempt(open: Open): void {
    open.timer = undefined;
    if (this.#open !== open || open.shows === open.changes || !open.isLooked) return;
    if (this.#making || this.#options.isBusy()) {
      this.#schedule(open, this.#timing.retryMs);
      return;
    }
    void this.#make(open);
  }

  async #make(open: Open): Promise<void> {
    const { covers } = this.#options;
    const changes = open.changes;
    const shot = coverShotOf(open.store.getState(), open.key);
    if (!shot) return;
    this.#making = true;
    const lastAt = open.lastAt;
    open.lastAt = this.#now;
    const stopping = new AbortController();
    this.#stopping = stopping;
    const { signal } = stopping;
    try {
      // The picture first: it takes what it needs before the project may be closed, and so does
      // what tells this version of it apart.
      const timer = setTimeout(
        () => stopping.abort(new Error("The cover took too long")),
        this.#timing.pictureMs,
      );
      const picturing = this.#options.picture(shot, signal);
      const version = versionOf(open.store);
      // Not heard of where the picture failed first.
      version.catch(() => {});
      let picture: Blob | undefined;
      // Over when it is stopped, whatever the picture does about it.
      const stopped = new Promise<never>((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      });
      stopped.catch(() => {});
      // A picture that comes after it was stopped is nobody's.
      picturing.then(
        (late) => signal.aborted && late.close(),
        () => {},
      );
      const image = await Promise.race([picturing, stopped]).finally(() => clearTimeout(timer));
      signal.throwIfAborted();
      try {
        picture = await (this.#options.encode ?? defaultEncode)(image);
      } finally {
        image.close();
      }
      if (!picture) return;
      const [etag, made] = await Promise.all([coverEtag(picture), version]);
      // In place of the one there was, unless people chose that one, see `CoverStore.made`.
      await covers.made(open.key, {
        picture,
        at: this.#now,
        etag,
        durationMs: shot.durationMs,
        made,
      });
      if (open.shows < changes) open.shows = changes;
    } catch (error) {
      // What gave way to something else is made again: not five minutes later for that.
      if (isYield(error)) open.lastAt = lastAt;
      else console.warn("No cover of the project", error);
    } finally {
      this.#making = false;
      if (this.#stopping === stopping) this.#stopping = undefined;
    }
    // It changed while the picture was made.
    if (this.#open === open && open.shows !== open.changes)
      this.#schedule(open, this.#timing.idleMs);
  }
}
