import type { SoundLayer } from "@animaquill/core";
import { mediaAt, OWN_SPEED, rateAt, takesBefore, type TimeMap } from "@animaquill/core/time-map";
import { MIX_RATE, WHOLE } from "../engine/resample.ts";
import { SampleStore, type DecodedChunk } from "../engine/samples.ts";
import { looped, type SoundLoop } from "./loop.ts";
import type { SoundReader } from "./reader.ts";

/*
 * Sound at another speed: a source read along a `TimeMap`, as samples on the clock of the clip at
 * the rate of the mix, before the engine gets them. The engine then plays it like any other sound,
 * with volume, effects and transitions on that clock. Preview and export both read it through here.
 *
 * It gets higher when faster, as a tape does: `StretchReader` is what keeps the pitch. Every sample
 * follows from its own moment of the clock alone, so where reading starts, and how a clip is cut,
 * changes nothing.
 */

/** Faster than this it is only noise, and reading it would cost as many times as much: silent. */
export const FASTEST_HEARD = 16;

/** The place in the source is worked out every this many samples, and goes evenly in between. */
const STEP = 32;
/** Samples of a chunk that this gives. Chunks start on multiples of it. */
const CHUNK = 4096;

/** The kernel, as in `resample.ts` of the engine: a sinc through this many zero crossings a side. */
const ZERO_CROSSINGS = 16;
const PHASES = 4096;
const BETA = 8.6;
const CUTOFF = 0.9;

/** Read around what is needed, in seconds of the source. */
const MARGIN_SECONDS = 0.01;
/** Going backwards, the source is read in pieces this long, each front to back. */
const BACKWARDS_SECONDS = 2;
/** Further ahead than this, starting to read anew is quicker than reading through. */
const SKIP_AHEAD_SECONDS = 5;

/** A clip that reads this little of its media before it starts does not start over there. */
const SEAM_TOLERANCE = 1e-6;

let kernelTable: Float64Array | undefined;

/**
 * The kernel from its middle outwards, `PHASES` values from one zero crossing to the next. A lower
 * cutoff, for sound that goes faster, is the same kernel stretched: one table is enough for all
 * speeds, also while the speed changes.
 */
function kernel(): Float64Array {
  if (kernelTable) return kernelTable;
  const bessel0 = (x: number) => {
    let sum = 1;
    let term = 1;
    for (let k = 1; k < 100; k += 1) {
      term *= (x * x) / 4 / (k * k);
      sum += term;
      if (term < sum * 1e-17) break;
    }
    return sum;
  };
  const table = new Float64Array(ZERO_CROSSINGS * PHASES + 2);
  const norm = bessel0(BETA);
  for (let index = 0; index < ZERO_CROSSINGS * PHASES; index += 1) {
    const x = index / PHASES;
    const share = x / ZERO_CROSSINGS;
    const angle = Math.PI * CUTOFF * x;
    const sinc = index === 0 ? 1 : Math.sin(angle) / angle;
    table[index] = CUTOFF * sinc * (bessel0(BETA * Math.sqrt(1 - share * share)) / norm);
  }
  kernelTable = table;
  return table;
}

/** The part of a source that is around where reading is, one way or the other. */
class SourceWindow {
  readonly #source: SoundReader;
  /** Up to where in the source reading ever goes, in seconds. */
  readonly #to: number;
  /** Before this there is nothing in it. */
  readonly #first: number;
  readonly store: SampleStore;
  #chunks: AsyncIterator<DecodedChunk> | undefined;
  /** What was read, in seconds of the source. */
  #from = 0;
  #read = 0;
  /** Where the last chunk ended, in seconds. */
  #end = 0;

  constructor(source: SoundReader, to: number) {
    this.#source = source;
    this.#to = to;
    this.#first = source.endless ? Number.NEGATIVE_INFINITY : 0;
    this.store = new SampleStore(this.#first);
  }

  /** Has the source read from `from` up to `to`, in seconds. */
  async need(from: number, to: number, backwards: boolean): Promise<void> {
    const low = Math.max(from - MARGIN_SECONDS, this.#first);
    const high = to + MARGIN_SECONDS;
    if (high <= this.#first) return;
    const before = low < this.#from;
    if (!this.#chunks || before || low - this.#read > SKIP_AHEAD_SECONDS) {
      await this.close();
      const start = backwards
        ? Math.max(Math.min(low, high - BACKWARDS_SECONDS), this.#first)
        : low;
      const end = backwards ? (before ? Math.max(this.#from, high) : high) : this.#to;
      this.#chunks = this.#source.read(start, end + MARGIN_SECONDS)[Symbol.asyncIterator]();
      this.#from = start;
      this.#read = start;
    }
    const { store } = this;
    const rate = store.rate;
    if (rate !== undefined) {
      const keep = backwards ? Math.ceil((high + BACKWARDS_SECONDS) * rate) : Infinity;
      store.keepOnly(backwards ? this.#first : Math.floor(low * rate), keep);
    }
    while (this.#read < high) {
      const next = await this.#chunks.next();
      if (next.done) {
        // It ends here, or what was asked for does: silent from here on either way.
        this.#read = Number.POSITIVE_INFINITY;
        return;
      }
      const chunk = next.value;
      store.add(chunk);
      this.#read = (chunk.start + (chunk.channels[0]?.length ?? 0)) / chunk.rate;
      this.#end = this.#read;
    }
  }

  /** Whether the source has nothing from a moment on, as far as going forwards found out. */
  isOver(seconds: number): boolean {
    return this.#read === Number.POSITIVE_INFINITY && seconds > this.#end;
  }

  async close(): Promise<void> {
    const chunks = this.#chunks;
    this.#chunks = undefined;
    await chunks?.return?.();
  }
}

/** Scratch for the samples a chunk is made from. */
interface Input {
  left: Float64Array;
  right: Float64Array;
}

/**
 * Samples `first` up to `first + CHUNK` of the clock out of the window, or nothing where all of it
 * is silent. `positions` has the place in the source, in its samples, every `STEP` samples.
 */
function makeChunk(
  { store }: SourceWindow,
  rate: number,
  first: number,
  positions: Float64Array,
  heard: Uint8Array,
  input: Input,
): DecodedChunk | undefined {
  let low = Number.POSITIVE_INFINITY;
  let high = Number.NEGATIVE_INFINITY;
  let steepest = 0;
  for (let step = 0; step < CHUNK / STEP; step += 1) {
    if (!heard[step]) continue;
    const [a, b] = [positions[step] as number, positions[step + 1] as number];
    low = Math.min(low, a, b);
    high = Math.max(high, a, b);
    steepest = Math.max(steepest, Math.abs(b - a) / STEP);
  }
  if (!(high >= low)) return undefined;
  const most = Math.ceil(ZERO_CROSSINGS * Math.max(steepest, 1)) + 2;
  const base = Math.floor(low) - most;
  const count = Math.ceil(high) + most - base + 1;
  if (input.left.length < count) {
    input.left = new Float64Array(count);
    input.right = new Float64Array(count);
  }
  const { left, right } = input;
  store.read(base, count, left, right, 0);
  const channels = store.channels === 1 ? [left] : [left, right];
  const table = kernel();
  const out = channels.map(() => new Float32Array(CHUNK));
  for (let step = 0; step < CHUNK / STEP; step += 1) {
    if (!heard[step]) continue;
    const from = (positions[step] as number) - base;
    const slope = ((positions[step + 1] as number) - (positions[step] as number)) / STEP;
    // Input samples from one zero crossing to the next: more of them, the faster it goes.
    const stretch = Math.max(Math.abs(slope), 1);
    const width = ZERO_CROSSINGS * stretch;
    const plain =
      Math.abs(Math.abs(slope) - 1) < WHOLE && Math.abs(from - Math.round(from)) < WHOLE;
    for (let index = 0; index < STEP; index += 1) {
      const at = from + slope * index;
      const target = step * STEP + index;
      if (plain) {
        const whole = Math.round(at);
        for (let channel = 0; channel < channels.length; channel += 1)
          (out[channel] as Float32Array)[target] = channels[channel]?.[whole] ?? 0;
        continue;
      }
      let sumLeft = 0;
      let sumRight = 0;
      const last = Math.min(Math.floor(at + width), count - 1);
      for (let tap = Math.max(Math.ceil(at - width), 0); tap <= last; tap += 1) {
        const place = (Math.abs(at - tap) / stretch) * PHASES;
        const cell = Math.floor(place);
        const value = table[cell] ?? 0;
        const weight = value + (place - cell) * ((table[cell + 1] ?? 0) - value);
        sumLeft += (left[tap] as number) * weight;
        if (channels.length === 2) sumRight += (right[tap] as number) * weight;
      }
      (out[0] as Float32Array)[target] = sumLeft / stretch;
      if (out[1]) out[1][target] = sumRight / stretch;
    }
  }
  return { start: first, rate: MIX_RATE, channels: out };
}

/**
 * A source at the speed of a clip: its time is the clock of the clip, and it comes at the rate of
 * the mix. Where the source has nothing, or it goes faster than `FASTEST_HEARD` or stands still,
 * no chunk comes, which is silence. Chunks start on fixed places of the clock, so the first one can
 * start a little before what was asked for.
 */
export function retimed(source: SoundReader, map: TimeMap): SoundReader {
  const before = takesBefore(map);
  async function* read(from: number, to: number): AsyncGenerator<DecodedChunk> {
    const still = !map.knots && map.speed === 0;
    if (still || !(to > from)) return;
    const ends = [mediaAt(map, from), mediaAt(map, to)] as const;
    const window = new SourceWindow(source, Math.max(...ends) + MARGIN_SECONDS);
    const steps = CHUNK / STEP;
    const media = new Float64Array(steps + 1);
    const positions = new Float64Array(steps + 1);
    const heard = new Uint8Array(steps);
    const input: Input = { left: new Float64Array(0), right: new Float64Array(0) };
    try {
      const last = Math.ceil(to * MIX_RATE);
      for (
        let first = Math.floor((from * MIX_RATE) / CHUNK) * CHUNK;
        first < last;
        first += CHUNK
      ) {
        let low = Number.POSITIVE_INFINITY;
        let high = Number.NEGATIVE_INFINITY;
        let fastest = 0;
        for (let step = 0; step <= steps; step += 1) {
          const clock = (first + step * STEP) / MIX_RATE;
          media[step] = mediaAt(map, clock);
          if (step === steps) break;
          const rate = Math.max(
            Math.abs(rateAt(map, clock)),
            Math.abs(rateAt(map, clock + STEP / MIX_RATE)),
          );
          heard[step] = rate > FASTEST_HEARD ? 0 : 1;
          if (heard[step]) fastest = Math.max(fastest, rate);
        }
        for (let step = 0; step < steps; step += 1) {
          if (!heard[step]) continue;
          low = Math.min(low, media[step] as number, media[step + 1] as number);
          high = Math.max(high, media[step] as number, media[step + 1] as number);
        }
        // What the kernel takes in around that, at any rate a file has.
        const around = (Math.max(fastest, 1) * 2 * ZERO_CROSSINGS) / 8000;
        if (!(high >= low) || (!source.endless && high + around < 0)) continue;
        await window.need(low - around, high + around, before);
        const rate = window.store.rate;
        if (rate !== undefined) {
          for (let step = 0; step <= steps; step += 1)
            positions[step] = (media[step] as number) * rate - (before ? 1 : 0);
          const chunk = makeChunk(window, rate, first, positions, heard, input);
          if (chunk) yield chunk;
        }
        if (!before && window.isOver(low - around)) return;
      }
    } finally {
      await window.close();
    }
  }
  return { key: `${source.key} ${JSON.stringify(map)}`, read };
}

/** Another speed in the same pitch, or another pitch, see `StretchReader`. */
export interface StretchWanted {
  /** The source starts over before anything else happens to it. */
  readonly loop?: SoundLoop;
  readonly map: TimeMap;
  /** How many times as high it gets, against the source. */
  readonly pitch: number;
}

export type Stretch = (wanted: StretchWanted) => SoundReader;

/** What a sound is made from: its speed, its pitch, and where it is on the clock of its clip. */
export type SoundShape = Pick<SoundLayer, "time" | "pitch" | "tape" | "start" | "end" | "offset">;

const isOwn = ({ knots, speed }: TimeMap) => !knots && speed === 1;

function loopOf({ time, start, end, offset }: SoundShape): SoundLoop | undefined {
  if (time?.loop === undefined) return undefined;
  const { loop: length, ...once } = time;
  const ends = [mediaAt(once, offset), mediaAt(once, offset + end - start)];
  return { length, beforeStart: Math.min(...ends) < -SEAM_TOLERANCE };
}

/**
 * How a sound gets stretched, or nothing where it plays as it is, or faster and higher as a tape
 * does. A tape in another pitch is stretched first and sped up after, see `readerOf`.
 */
export function stretchOf(sound: SoundShape): StretchWanted | undefined {
  const { time = OWN_SPEED, pitch = 0, tape } = sound;
  const still = !time.knots && time.speed === 0;
  if (still || (pitch === 0 && (tape || isOwn(time)))) return undefined;
  const loop = loopOf(sound);
  const { loop: _loop, ...map } = time;
  return { ...(loop && { loop }), map: tape ? OWN_SPEED : map, pitch: 2 ** (pitch / 12) };
}

/**
 * A sound on the clock of its clip: its file as it is, or at the speed and in the pitch that the
 * clip has, and starting over at its end where the clip loops. `stretch` makes what keeps or
 * changes the pitch, of the same source.
 */
export function readerOf(sound: SoundShape, source: SoundReader, stretch: Stretch): SoundReader {
  const { time } = sound;
  const wanted = stretchOf(sound);
  if (wanted && !(sound.tape && time)) return stretch(wanted);
  if (!time) return source;
  const { loop: _loop, ...once } = time;
  // What it is stretched from has started over already.
  if (wanted) return retimed(stretch(wanted), once);
  const loop = loopOf(sound);
  const again = loop ? looped(source, loop.length, loop.beforeStart) : source;
  const isPlain = isOwn(once) && once.direction === 1 && once.zero === 0;
  return isPlain ? again : retimed(again, once);
}
