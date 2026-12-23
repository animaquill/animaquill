import { clockAt, mediaAt, rateAt, type TimeMap } from "@animaquill/core/time-map";
import { MIX_RATE } from "../engine/resample.ts";
import { MediaFeed } from "./media-feed.ts";
import type { SoundReader } from "./reader.ts";
import {
  driftAt,
  findSeam,
  GLIDE,
  HOP,
  planning,
  shiftAfter,
  WSOLA_VERSION,
  type GrainPath,
  type MonoSamples,
  type Nominal,
  type Seam,
} from "./wsola.ts";

/*
 * The places of all grains of a sound at a speed: a whole number for every 10 ms, which is all that
 * has to be worked out beforehand and kept. The table belongs to the sound, and not to a clip: the
 * grains are counted along the whole sound at that speed, and clips look up theirs. So cutting,
 * trimming and slipping a clip change nothing about it, and the two sides of a cut go on from each
 * other as if there was none.
 *
 * It is worked out in blocks of 20 seconds of the sound, each from its own start, so that a clip of
 * a long recording needs its own blocks only. Blocks reach over into the next one by some grains,
 * and the two are joined where they fit best there (`findSeam`).
 */

/** Seconds of the sound in a block. */
export const BLOCK_SECONDS = 20;
/** Grains that a block goes on for after its end, at most: 2 seconds of what one hears. */
const OVERLAP = 200;

/** A sound at a speed, whichever clip it is in, see `shapeOf`. */
export interface StretchShape {
  /** What the places depend on besides the sound. */
  readonly key: string;
  readonly nominal: Nominal;
  /** Which grain is at a second of the media, between two grains mostly. */
  readonly hopAt: (media: number) => number;
  /** How fast the media goes there. */
  readonly rate: (hop: number) => number;
  /** How far from where it belongs any of its grains may come from at most, in samples. */
  readonly drift: number;
}

/**
 * The shape of a sound at the speeds of `map`, in another pitch: `pitch` is how many times as high.
 * For that, it gets stretched by as much more and then played that much faster, see
 * `StretchReader`, so grains here are `HOP / pitch` samples apart in what one hears. Where the
 * clock of a clip starts, and which way it goes, are not part of a shape.
 */
export function shapeOf(map: TimeMap, pitch: number): StretchShape {
  const { speed, knots } = map;
  const along: TimeMap = knots
    ? { zero: 0, direction: 1, speed, knots, start: 0 }
    : { zero: 0, direction: 1, speed };
  const hops = (MIX_RATE / HOP) * pitch;
  const speeds = knots ? knots.map((knot) => [knot.media, knot.speed]) : speed;
  return {
    key: JSON.stringify([WSOLA_VERSION, speeds, pitch]),
    nominal: (hop) => mediaAt(along, hop / hops) * MIX_RATE,
    hopAt: (media) => (clockAt(along, media) as number) * hops,
    rate: (hop) => rateAt(along, hop / hops),
    drift: driftAt(Math.max(...(knots ? knots.map((knot) => knot.speed) : [speed])) / pitch),
  };
}

/** Where blocks start, by their number. Any number has a block, also below 0. */
export interface BlockGrid {
  readonly start: (block: number) => number;
  /** The block that a grain is in. */
  readonly of: (hop: number) => number;
  /** A block that nothing comes before. */
  readonly head?: number;
}

/** The blocks that tables get kept in: every 20 seconds of the sound, from 0 or `endless` on. */
export function soundGrid(shape: StretchShape, endless = false): BlockGrid {
  const start = (block: number) => Math.ceil(shape.hopAt(block * BLOCK_SECONDS));
  return {
    start,
    of: (hop) => {
      let block = Math.floor(shape.nominal(hop) / MIX_RATE / BLOCK_SECONDS);
      // The first grain of a block is the first at or after its second.
      while (start(block) > hop) block -= 1;
      while (start(block + 1) <= hop) block += 1;
      return block;
    },
    ...(!endless && { head: 0 }),
  };
}

/** Blocks of `length` grains from a grain on, for places that are wanted right away. */
export const gridFrom = (hop: number, length: number, head?: number): BlockGrid => ({
  start: (block) => hop + block * length,
  of: (at) => Math.floor((at - hop) / length),
  ...(head !== undefined && { head }),
});

/** Keeps tables for the next time. One that is lost is worked out again. */
export interface TableCache {
  get(key: string): Promise<Int32Array | undefined>;
  set(key: string, table: Int32Array): Promise<void>;
}

/** The places for a sound at a speed, block by block as they are needed. */
export class StretchTable {
  readonly shape: StretchShape;
  /** Where the samples come from. Another one for the same sound may take its place. */
  source: SoundReader;
  readonly #grid: BlockGrid;
  readonly #cache: TableCache | undefined;
  readonly #blocks = new Map<number, Promise<GrainPath>>();
  readonly #seams = new Map<number, Promise<Seam>>();
  /** What the starts of blocks were planned from, until the seam at their start is found. */
  readonly #heads = new Map<number, MonoSamples>();
  /** Blocks whose own places are here. */
  readonly #own = new Set<number>();
  /** Blocks whose places are all here, joined to the one before. */
  readonly #done = new Map<number, Int32Array>();

  constructor(
    source: SoundReader,
    shape: StretchShape,
    options: { readonly grid?: BlockGrid; readonly cache?: TableCache | undefined } = {},
  ) {
    this.shape = shape;
    this.source = source;
    this.#grid = options.grid ?? soundGrid(shape, source.endless);
    this.#cache = options.cache;
  }

  /** What a block is kept by: anything that changes its places has to be in here. */
  keyOf(block: number): string {
    return `${this.source.key}/stretch/${this.shape.key}/${block}`;
  }

  /** Whether the places of grains `from` up to `to` are here, all of them. */
  has(from: number, to: number): boolean {
    const head = this.#grid.head ?? Number.NEGATIVE_INFINITY;
    for (
      let block = Math.max(this.#grid.of(from), head);
      block <= Math.max(this.#grid.of(to - 1), head);
      block += 1
    ) {
      if (this.#done.has(block)) continue;
      const settled = block === head || from >= this.#settled(block);
      if (!settled || !this.#own.has(block)) return false;
    }
    return true;
  }

  /** The places of grains `from` up to `to`. */
  async places(from: number, to: number): Promise<Int32Array> {
    const places = new Int32Array(Math.max(to - from, 0));
    const { head } = this.#grid;
    let hop = from;
    if (head !== undefined && from < this.#grid.start(head)) {
      // Before all of it, it plays on up to where it starts.
      const start = this.#grid.start(head);
      const [first = 0] = await this.places(start, start + 1);
      for (; hop < Math.min(start, to); hop += 1) places[hop - from] = first - (start - hop) * HOP;
    }
    while (hop < to) {
      const block = this.#grid.of(hop);
      const start = this.#grid.start(block);
      const all = this.#done.get(block) ?? (await this.#from(block, hop));
      const end = Math.min(this.#grid.start(block + 1), to);
      places.set(all.subarray(hop - start, end - start), hop - from);
      hop = end;
    }
    return places;
  }

  /**
   * Works out the blocks for grains `from` up to `to`, the one that `first` is in before others,
   * then those after it, then those before. Stops where `signal` says so.
   */
  async prepare(from: number, to: number, first = from, signal?: AbortSignal): Promise<void> {
    if (to <= from) return;
    const low = Math.max(this.#grid.of(from), this.#grid.head ?? Number.NEGATIVE_INFINITY);
    const high = Math.max(this.#grid.of(to - 1), low);
    const middle = Math.min(Math.max(this.#grid.of(first), low), high);
    const order: number[] = [];
    for (let block = middle; block <= high; block += 1) order.push(block);
    for (let block = middle - 1; block >= low; block -= 1) order.push(block);
    for (const block of order) {
      if (signal?.aborted) return;
      await this.#from(block, Math.max(from, this.#grid.start(block)));
    }
  }

  /** How many grains a block has, and how many of the next one it goes on for. */
  #size(block: number): { start: number; own: number; over: number } {
    const start = this.#grid.start(block);
    const own = this.#grid.start(block + 1) - start;
    const next = this.#grid.start(block + 2) - start - own;
    // Where blocks are short, seams keep to a part of them: they must not get into each other.
    return { start, own, over: Math.max(Math.min(OVERLAP, Math.floor(next / 3)), 2) };
  }

  /**
   * Where to go over from the places of `before` to those of `after`, two tables of this sound at
   * this speed, somewhere within grains `from` up to `to`.
   */
  async seamBetween(
    before: StretchTable,
    after: StretchTable,
    from: number,
    to: number,
  ): Promise<Seam> {
    const { nominal } = this.shape;
    const mono = await this.#mono(nominal(from), nominal(to));
    const pathOf = async (table: StretchTable): Promise<GrainPath> => ({
      first: from,
      places: await table.places(from, to),
    });
    return findSeam(mono, await pathOf(before), await pathOf(after));
  }

  /** What to search in, for grains whose places are about `low` up to `high`. */
  async #mono(low: number, high: number): Promise<MonoSamples> {
    const { from, to } = this.#reach(low, high);
    while (true) {
      const { source } = this;
      const feed = new MediaFeed(source, to / MIX_RATE);
      try {
        return await feed.takeMono(from, to);
      } catch (error) {
        // The one that had this open closed it meanwhile: another one has the same sound.
        if (source === this.source) throw error;
      } finally {
        await feed.close();
      }
    }
  }

  /** The samples that the search looks at, for places about `low` up to `high`. */
  #reach(low: number, high: number): { from: number; to: number } {
    const around = 2 * this.shape.drift + 2 * HOP;
    return { from: Math.floor(low) - around, to: Math.ceil(high) + around };
  }

  async #block(block: number): Promise<GrainPath> {
    const path = await once(this.#blocks, block, () => this.#plan(block));
    this.#own.add(block);
    return path;
  }

  async #plan(block: number): Promise<GrainPath> {
    const { start, own, over } = this.#size(block);
    const count = own + over;
    const known = await this.#cache?.get(this.keyOf(block)).catch(() => undefined);
    if (known?.length === count) return { first: start, places: known };
    const { nominal } = this.shape;
    const mono = await this.#mono(nominal(start), nominal(start + count));
    const head = partOf(
      mono,
      this.#reach(nominal(start), nominal(start + this.#size(block - 1).over)),
    );
    if (head) this.#heads.set(block, head);
    const plan = planning(mono, nominal, start, count);
    let step = plan.next();
    while (!step.done) {
      await breathe();
      step = plan.next();
    }
    const path = step.value;
    void this.#cache?.set(this.keyOf(block), path.places).catch(() => undefined);
    return path;
  }

  /** How a block goes on from the one before. */
  #seam(block: number): Promise<Seam> {
    return once(this.#seams, block, async () => {
      const key = `${this.keyOf(block)}/seam`;
      const known = await this.#cache?.get(key).catch(() => undefined);
      if (known?.length === 2) return { hop: known[0] as number, shift: known[1] as number };
      const before = await this.#block(block - 1);
      const after = await this.#block(block);
      const { nominal } = this.shape;
      const end = Math.min(before.first + before.places.length, after.first + after.places.length);
      const from = nominal(after.first);
      // The samples of the block have these in them, where it was not kept from the last time.
      const mono =
        partOf(this.#heads.get(block), this.#reach(from, nominal(end))) ??
        (await this.#mono(from, nominal(end)));
      this.#heads.delete(block);
      const seam = findSeam(mono, before, after);
      void this.#cache?.set(key, Int32Array.of(seam.hop, seam.shift)).catch(() => undefined);
      return seam;
    });
  }

  /** Up to where the seam at its start changes the places of a block. */
  #settled(block: number): number {
    const { start, own } = this.#size(block);
    // The seam is within what the block before goes on for, and the glide starts there.
    return start + this.#size(block - 1).over + glideIn(own);
  }

  /** The places of a block that hold from grain `hop` on: a clip well inside needs no other block. */
  async #from(block: number, hop: number): Promise<Int32Array> {
    if (block !== this.#grid.head && hop < this.#settled(block)) return this.#joined(block);
    return (await this.#block(block)).places;
  }

  /** The places of a block, once the seam at its start is in it. */
  async #joined(block: number): Promise<Int32Array> {
    const known = this.#done.get(block);
    if (known) return known;
    const { own } = this.#size(block);
    const path = await this.#block(block);
    const before = await this.#block(block - 1);
    const { hop, shift } = await this.#seam(block);
    const places = path.places.slice(0, own);
    const glide = glideIn(own);
    const from = path.first;
    for (let at = from; at < from + own; at += 1) {
      if (at <= hop) places[at - from] = before.places[at - before.first] as number;
      else if (at - hop > glide) break;
      else
        places[at - from] = (places[at - from] as number) + shiftAfter(shift, at - hop - 1, glide);
    }
    this.#heads.delete(block);
    this.#done.set(block, places);
    return places;
  }
}

const glideIn = (own: number) => Math.min(GLIDE, Math.floor(own / 2));

/** Where grains come from: a table, or one until another takes over. */
export type Places = Pick<StretchTable, "places" | "shape">;

/**
 * The places of a sound that began to play before its table was there, once it is: those it had up
 * to a grain, and from there on those of the table, going over where the two fit best. The first of
 * the table start a little beside where they are, as at the seam of two blocks, so that nothing
 * clicks. Backwards the grains that have played are the later ones.
 */
export class TakenOver implements Places {
  readonly shape: StretchShape;
  readonly #began: StretchTable;
  readonly #table: StretchTable;
  readonly #seam: Seam;
  readonly #direction: 1 | -1;

  private constructor(began: StretchTable, table: StretchTable, seam: Seam, direction: 1 | -1) {
    this.shape = table.shape;
    this.#began = began;
    this.#table = table;
    this.#seam = seam;
    this.#direction = direction;
  }

  /** `from` up to `to` are grains that have not played, all of them in both tables. */
  static async at(
    began: StretchTable,
    table: StretchTable,
    [from, to]: readonly [number, number],
    direction: 1 | -1,
  ): Promise<TakenOver> {
    const [before, after] = direction === 1 ? [began, table] : [table, began];
    return new TakenOver(began, table, await table.seamBetween(before, after, from, to), direction);
  }

  async places(from: number, to: number): Promise<Int32Array> {
    const { hop, shift } = this.#seam;
    // The grain of the seam is the last one of what is before it in the sound.
    const cut = Math.min(Math.max(hop + 1, from), to);
    const forwards = this.#direction === 1;
    const [low, high] = forwards ? [this.#began, this.#table] : [this.#table, this.#began];
    const places = new Int32Array(Math.max(to - from, 0));
    if (cut > from) places.set(await low.places(from, cut));
    if (to > cut) places.set(await high.places(cut, to), cut - from);
    // What takes over is the one that moves, whichever side of the seam it is on.
    const [first, last] = forwards ? [cut, to] : [from, cut];
    for (let at = first; at < last; at += 1) {
      const passed = forwards ? at - hop - 1 : hop - at;
      const by = shiftAfter(shift, passed, GLIDE);
      places[at - from] = (places[at - from] as number) + (forwards ? by : -by);
    }
    return places;
  }
}

/** Lets others have this thread: a block takes a while, and what plays now cannot wait for it. */
const breathe = () => new Promise((resolve) => setTimeout(resolve));

function partOf(
  mono: MonoSamples | undefined,
  { from, to }: { readonly from: number; readonly to: number },
): MonoSamples | undefined {
  if (!mono || from < mono.first || to > mono.first + mono.data.length) return undefined;
  return { first: from, data: mono.data.slice(from - mono.first, to - mono.first) };
}

/** Does something once for a number, and again after it failed. */
function once<T>(known: Map<number, Promise<T>>, at: number, work: () => Promise<T>): Promise<T> {
  const had = known.get(at);
  if (had) return had;
  const made = work();
  known.set(at, made);
  made.catch(() => known.delete(at));
  return made;
}
