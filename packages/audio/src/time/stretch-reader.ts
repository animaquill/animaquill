import type { TimeMap } from "@animaquill/core/time-map";
import { kernelFor, MIX_RATE, resample } from "../engine/resample.ts";
import type { DecodedChunk } from "../engine/samples.ts";
import { MediaFeed } from "./media-feed.ts";
import { looped } from "./loop.ts";
import type { SoundReader } from "./reader.ts";
import { FASTEST_HEARD, type Stretch } from "./resample.ts";
import {
  gridFrom,
  shapeOf,
  StretchTable,
  TakenOver,
  type Places,
  type TableCache,
} from "./table.ts";
import { HOP, renderHop, type MediaSamples } from "./wsola.ts";

/** Samples in a chunk going forwards, and at most backwards, where each one is read forwards. */
const CHUNK = 9600;
const BACKWARDS_CHUNK = 96_000;
/** Seconds of the media that a chunk going backwards may take, for its memory. */
const BACKWARDS_MEDIA = 8;
/** Grains in a block of places that are wanted right away. */
const AT_ONCE = 200;
/** Within so many grains it goes over to a table that is there now, and not for fewer. */
const TAKE_OVER = 200;
const LEAST_TO_TAKE_OVER = 20;

/** The sample along a sound at this speed where the clock of the clip reads 0. */
function zeroOf(map: TimeMap): number {
  const start = map.knots ? (map.start ?? 0) : map.speed > 0 ? map.zero / map.speed : 0;
  return Math.round(start * MIX_RATE);
}

/** What the sound with this key is known by at these speeds, going this way from here. */
export const stretchKey = (source: string, map: TimeMap, pitch = 1): string =>
  `${source}/stretch/${shapeOf(map, pitch).key}/${map.direction}/${zeroOf(map)}`;

export interface StretchOptions {
  /** How many times as high it gets, 1 to leave the pitch as it is. */
  readonly pitch?: number;
  /** Where the places come from, to share them with others of this sound at this speed. */
  readonly table?: StretchTable;
  readonly cache?: TableCache;
  /**
   * What to do where the places are not worked out yet: wait for them, for an export, or start from
   * where the reading starts, for a preview. That sounds the same, in another phase. Once the places
   * for the rest of the read are there, it goes over to them where the two fit best.
   */
  readonly missing?: "wait" | "start";
}

/**
 * A sound at another speed in the same pitch, or in another one: its time is the clock of the clip,
 * its rate that of the mix. Each sample follows from the table of the sound and its place in it
 * alone, so any two reads have the same samples, wherever they start. Where the sound is silent for
 * its speed, or has not begun or is over, no chunks come.
 */
export class StretchReader implements SoundReader {
  readonly key: string;
  readonly endless: boolean;
  readonly table: StretchTable;
  readonly #source: SoundReader;
  readonly #map: TimeMap;
  readonly #pitch: number;
  readonly #missing: "wait" | "start";
  /**
   * The sample along the sound at this speed where the clock of the clip reads 0, a whole number:
   * that is off by a hundredth of a millisecond at most, and lets all clips have the same samples.
   */
  readonly #zero: number;
  /** How far beside where grains belong, in samples of the sound, there may be some of it in them. */
  readonly #beside: number;

  constructor(source: SoundReader, map: TimeMap, options: StretchOptions = {}) {
    const { pitch = 1, missing = "wait", cache } = options;
    this.#source = source;
    this.endless = source.endless === true;
    this.#map = map;
    this.#pitch = pitch;
    this.#missing = missing;
    this.table = options.table ?? new StretchTable(source, shapeOf(map, pitch), { cache });
    this.#zero = zeroOf(map);
    this.key = stretchKey(source.key, map, pitch);
    this.#beside = this.table.shape.drift + 3 * HOP;
  }

  /** The samples along the sound that samples `from` up to `to` of the clock are. */
  #along(from: number, to: number): [number, number] {
    const zero = this.#zero;
    // Backwards, the first one is the one before where it starts.
    return this.#map.direction === 1 ? [from + zero, to + zero] : [zero - to, zero - from];
  }

  /** The grains that samples `from` up to `to` along the sound come from, the last one included. */
  #grains(from: number, to: number): [number, number] {
    const pitch = this.#pitch;
    if (pitch === 1) return [Math.floor(from / HOP), Math.ceil(to / HOP)];
    const { width } = kernelOf(pitch);
    return [
      Math.floor((Math.floor(from * pitch) - width) / HOP),
      Math.ceil((Math.ceil(to * pitch) + width + 1) / HOP),
    ];
  }

  /** Whether a read of these seconds has the samples that it will always have. */
  ready(from: number, to: number): boolean {
    const [low, high] = this.#grains(...this.#along(...samplesOf(from, to)));
    return this.table.has(low, high + 1);
  }

  /** Works out the places for these seconds, those around `first` before others. */
  prepare(from: number, to: number, first = from, signal?: AbortSignal): Promise<void> {
    const [low, high] = this.#grains(...this.#along(...samplesOf(from, to)));
    const at = Math.round(first * MIX_RATE);
    const [middle] = this.#grains(...this.#along(at, at + 1));
    return this.table.prepare(low, high + 1, middle, signal);
  }

  async *read(from: number, to: number): AsyncGenerator<DecodedChunk> {
    const [first, last] = samplesOf(from, to);
    const { direction, speed, knots } = this.#map;
    if (last <= first) return;
    const slowest = knots ? Math.min(...knots.map((knot) => knot.speed)) : speed;
    if (speed <= 0 || slowest > FASTEST_HEARD) return;
    const fastest = Math.min(
      knots ? Math.max(...knots.map((knot) => knot.speed)) : speed,
      FASTEST_HEARD,
    );
    const most =
      direction === 1
        ? CHUNK
        : Math.min(Math.floor((BACKWARDS_MEDIA * MIX_RATE) / fastest), BACKWARDS_CHUNK);

    const { shape } = this.table;
    const along = this.#along(first, last);
    const [low, high] = this.#grains(...along);
    let places: Places = this.table;
    let began: StretchTable | undefined;
    if (this.#missing === "start" && !this.table.has(low, high + 1)) {
      const grid = direction === 1 ? gridFrom(low, AT_ONCE, 0) : gridFrom(high + 1, AT_ONCE);
      began = new StretchTable(this.#source, shape, { grid });
      places = began;
    }
    /** The grains that have not played yet, from one up to another. */
    let left: readonly [number, number] = [low, high + 1];

    const limit = (shape.nominal(high) + this.#beside) / MIX_RATE;
    const feed = new MediaFeed(this.#source, direction === 1 ? limit : Number.POSITIVE_INFINITY);
    try {
      for (let start = first; start < last; start += most) {
        const [begin, end] = this.#along(start, Math.min(start + most, last));
        if (began && left[1] - left[0] < LEAST_TO_TAKE_OVER) began = undefined;
        if (began && this.table.has(...left)) {
          const near: readonly [number, number] =
            direction === 1
              ? [left[0], Math.min(left[0] + TAKE_OVER, left[1])]
              : [Math.max(left[1] - TAKE_OVER, left[0]), left[1]];
          places = await TakenOver.at(began, this.table, near, direction);
          began = undefined;
        }
        const channels = await this.#render(feed, places, begin, end);
        const [first0, last0] = this.#grains(begin, end);
        left = direction === 1 ? [last0 + 1, left[1]] : [left[0], first0];
        if (channels) {
          if (direction === -1) for (const channel of channels) channel.reverse();
          yield { start, rate: MIX_RATE, channels };
        } else if (direction === 1 && this.#over(feed, end)) {
          // Nothing comes after the end of the sound.
          return;
        }
      }
    } finally {
      await feed.close();
    }
  }

  #over(feed: MediaFeed, sample: number): boolean {
    const [low] = this.#grains(sample, sample + 1);
    return this.table.shape.nominal(low) > feed.end + this.#beside;
  }

  /**
   * Samples `from` up to `to` along the sound. Nothing where it has none, or goes too fast to sound:
   * no chunk comes then, which is silence, as one would have to say how many channels it has.
   */
  async #render(
    feed: MediaFeed,
    table: Places,
    from: number,
    to: number,
  ): Promise<Float32Array<ArrayBuffer>[] | undefined> {
    const [low, high] = this.#grains(from, to);
    const { rate, nominal } = table.shape;
    const count = high + 1 - low;
    const sounds = Array.from({ length: count }, (_, index) => rate(low + index) <= FASTEST_HEARD);
    if (!sounds.includes(true)) return undefined;
    if (nominal(low) > feed.end + this.#beside) return undefined;
    if (!this.endless && nominal(high) < -this.#beside) return undefined;
    const places = await table.places(low, high + 1);
    let least = Number.POSITIVE_INFINITY;
    let most = Number.NEGATIVE_INFINITY;
    for (let index = 0; index < count; index += 1) {
      if (!sounds[index]) continue;
      least = Math.min(least, places[index] as number);
      most = Math.max(most, places[index] as number);
    }
    if (this.#map.direction === 1) feed.forget(least - 2 * this.#beside);
    const media = await feed.take(least - HOP, most + HOP);
    if (!media) return undefined;
    const number = media.channels.length;
    const pitch = this.#pitch;
    const size = (count - 1) * HOP;
    const laid =
      pitch === 1
        ? Array.from({ length: number }, () => new Float32Array(size))
        : Array.from({ length: number }, () => new Float64Array(size));
    for (let index = 0; index + 1 < count; index += 1) {
      layHop(media, places, sounds, index, laid);
    }
    const first = low * HOP;
    if (pitch === 1) {
      return laid.map((channel) => Float32Array.from(channel.subarray(from - first, to - first)));
    }
    const out = Array.from({ length: 2 }, () => new Float64Array(to - from));
    const [left, right] = laid as Float64Array[];
    const [outLeft, outRight] = out;
    if (!left || !outLeft || !outRight) return undefined;
    resample(
      kernelOf(pitch),
      left,
      right,
      first,
      0,
      pitch,
      from,
      to - from,
      outLeft,
      outRight,
      -from,
    );
    return out.slice(0, number).map((channel) => Float32Array.from(channel));
  }
}

/**
 * Stretches a sound right here, for `readerOf`. `tables` has those of the other sounds: many clips
 * of one recording have one table.
 */
export function stretchHere(
  sound: SoundReader,
  missing: "wait" | "start",
  tables: Map<string, StretchTable>,
): (wanted: Parameters<Stretch>[0]) => StretchReader {
  return ({ loop, map, pitch }) => {
    const source = loop ? looped(sound, loop.length, loop.beforeStart) : sound;
    const shape = shapeOf(map, pitch);
    const key = `${source.key}/${shape.key}`;
    const table = tables.get(key) ?? new StretchTable(source, shape);
    tables.set(key, table);
    return new StretchReader(source, map, { pitch, missing, table });
  };
}

/** One hop, faded where the speed gets too fast to sound, or slow enough again. */
function layHop(
  media: MediaSamples,
  places: Int32Array,
  sounds: readonly boolean[],
  index: number,
  out: readonly (Float32Array | Float64Array)[],
): void {
  const [now, next] = [sounds[index], sounds[index + 1]];
  if (!now && !next) return;
  const from = places[index] as number;
  const to = places[index + 1] as number;
  // The silent side has no samples: the other one plays on under the fade.
  renderHop(media, now ? from : to - HOP, next ? to : from + HOP, out, index * HOP);
  if (now && next) return;
  for (const channel of out) {
    for (let at = 0; at < HOP; at += 1) {
      const share = now ? 1 - at / HOP : at / HOP;
      channel[index * HOP + at] = (channel[index * HOP + at] as number) * share;
    }
  }
}

/** Going faster through what is stretched must not fold back what is high, by twelfths of an octave. */
const kernelOf = (pitch: number) =>
  kernelFor(MIX_RATE * 2 ** (Math.max(Math.ceil(12 * Math.log2(pitch) - 1e-9), 0) / 12));

/** Whole samples of the clock: seconds that come from one are not quite exact. */
const samplesOf = (from: number, to: number): [number, number] => [
  Math.floor(from * MIX_RATE + 1e-4),
  Math.ceil(to * MIX_RATE - 1e-4),
];
