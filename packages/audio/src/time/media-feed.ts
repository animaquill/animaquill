import { kernelFor, MIX_RATE, resample } from "../engine/resample.ts";
import { SampleStore, type DecodedChunk } from "../engine/samples.ts";
import type { SoundReader } from "./reader.ts";
import type { MediaSamples, MonoSamples } from "./wsola.ts";

/** Seconds of a file around what is wanted: resampling looks past it, and decoders round. */
const AROUND = 0.05;
/** Going back this little, in seconds, or on, is better served by what is there than by a new read. */
const NEAR = 1;

/**
 * Stretches of a sound at the rate of the mix, taken from it as they are asked for. Asking in order
 * decodes everything once. Each sample comes from its own place in the sound alone, so any two takes
 * have the same samples where they overlap. Before the sound and after it there is silence, unless
 * the sound is `endless`.
 */
export class MediaFeed {
  readonly #source: SoundReader;
  /** Nothing after this second gets asked for: a decoder need not go further. */
  readonly #limit: number;
  #store = new SampleStore();
  /** Which frame of the sound the first of the store is: a store has none before 0. */
  #origin = 0;
  #chunks: AsyncIterator<DecodedChunk> | undefined;
  /** The seconds that are here. */
  #from = 0;
  #upTo = 0;

  /** The first sample after the sound, at the rate of the mix, once it was read to its end. */
  end = Number.POSITIVE_INFINITY;

  constructor(source: SoundReader, limit = Number.POSITIVE_INFINITY) {
    this.#source = source;
    this.#limit = limit + 2 * AROUND;
  }

  /** Makes the seconds from `from` up to `to` be here. */
  async #reach(from: number, to: number): Promise<void> {
    const start = this.#source.endless ? from : Math.max(from, 0);
    if (to <= start) return;
    if (!this.#chunks || start < this.#from || start > this.#upTo + NEAR) {
      await this.close();
      this.#store = new SampleStore();
      this.#origin = 0;
      this.#from = start;
      this.#upTo = start;
      this.#chunks = this.#source.read(start, Math.max(this.#limit, to))[Symbol.asyncIterator]();
    }
    while (this.#upTo < to) {
      const { value: chunk, done } = await this.#chunks.next();
      if (done) {
        // Where the limit ended it there may be more.
        if (!this.#source.endless && this.#upTo < this.#limit)
          this.end = Math.ceil(this.#upTo * MIX_RATE);
        this.#upTo = Number.POSITIVE_INFINITY;
        break;
      }
      if (this.#source.endless && this.#store.rate === undefined) this.#origin = chunk.start;
      this.#store.add({ ...chunk, start: chunk.start - this.#origin });
      const end = (chunk.start + (chunk.channels[0]?.length ?? 0)) / chunk.rate;
      this.#upTo = Math.max(this.#upTo, end);
    }
  }

  /** Lets go of what is before a sample at the rate of the mix. */
  forget(before: number): void {
    const from = before / MIX_RATE - AROUND;
    const rate = this.#store.rate;
    if (rate === undefined || from <= this.#from) return;
    this.#store.keepOnly(Math.floor(from * rate) - this.#origin, Number.POSITIVE_INFINITY);
    this.#from = from;
  }

  /**
   * Samples `from` up to `to`, at the rate of the mix, as one channel or two. Nothing where none of
   * the sound is around there: how many channels it has is not known then either.
   */
  async take(from: number, to: number): Promise<MediaSamples | undefined> {
    const count = Math.max(to - from, 0);
    await this.#reach(from / MIX_RATE - AROUND, to / MIX_RATE + AROUND);
    const store = this.#store;
    const { rate, channels: number } = store;
    if (rate === undefined) return undefined;
    const channels = Array.from({ length: number }, () => new Float32Array(count));
    if (count === 0) return { first: from, channels };
    const [left, right] = channels as [Float32Array, Float32Array?];
    if (rate === MIX_RATE) {
      const [l, r] = this.#frames(from, count);
      left.set(l);
      right?.set(r);
      return { first: from, channels };
    }
    const kernel = kernelFor(rate);
    const step = rate / MIX_RATE;
    const first = Math.floor(from * step) - kernel.width;
    const [l, r] = this.#frames(first, Math.ceil(to * step) + kernel.width + 1 - first);
    // By its number in the whole sound, so that a sample is the same whatever is asked for with it.
    const outLeft = new Float64Array(count);
    const outRight = new Float64Array(right ? count : 0);
    resample(
      kernel,
      l,
      right ? r : undefined,
      first,
      0,
      step,
      from,
      count,
      outLeft,
      outRight,
      -from,
    );
    left.set(outLeft);
    right?.set(outRight);
    return { first: from, channels };
  }

  /**
   * The same in one channel, for finding places by: quicker, and not quite as clean. The two sides
   * do not count the same, so that a sound with one the opposite of the other does not cancel out.
   */
  async takeMono(from: number, to: number): Promise<MonoSamples> {
    const count = Math.max(to - from, 0);
    await this.#reach(from / MIX_RATE - AROUND, to / MIX_RATE + AROUND);
    const data = new Float32Array(count);
    const { rate, channels } = this.#store;
    if (rate === undefined || count === 0) return { first: from, data };
    const step = rate / MIX_RATE;
    const first = Math.floor(from * step) - 1;
    const [l, r] = this.#frames(first, Math.ceil(to * step) + 3 - first);
    if (channels === 2) {
      for (let index = 0; index < l.length; index += 1) {
        l[index] = 0.6 * (l[index] as number) + 0.4 * (r[index] as number);
      }
    }
    if (rate === MIX_RATE) {
      data.set(l.subarray(1, count + 1));
      return { first: from, data };
    }
    for (let index = 0; index < count; index += 1) {
      const at = (from + index) * step;
      const whole = Math.floor(at);
      const share = at - whole;
      const base = whole - first;
      const y0 = l[base - 1] as number;
      const y1 = l[base] as number;
      const y2 = l[base + 1] as number;
      const y3 = l[base + 2] as number;
      const c1 = (y2 - y0) / 2;
      const c2 = y0 - 2.5 * y1 + 2 * y2 - y3 / 2;
      const c3 = (y3 - y0) / 2 + 1.5 * (y1 - y2);
      data[index] = ((c3 * share + c2) * share + c1) * share + y1;
    }
    return { first: from, data };
  }

  #frames(from: number, count: number): [Float64Array, Float64Array] {
    const left = new Float64Array(count);
    const right = new Float64Array(this.#store.channels === 2 ? count : 0);
    this.#store.read(from - this.#origin, count, left, right, 0);
    return [left, right];
  }

  /** Has to be called at the end: a decoder may still be open. */
  async close(): Promise<void> {
    const chunks = this.#chunks;
    this.#chunks = undefined;
    await chunks?.return?.();
  }
}
