/**
 * A take: a voice recorded while the timeline plays. The audio thread hands over what the
 * microphone gave, block by block with the moment of each on the clock of the context; here it
 * becomes a file whose first sample is the moment of the timeline where recording started, however
 * late the sound got here. Nothing here touches the page or a device.
 */
import { PEAKS_PER_SECOND } from "./peaks.ts";

/** Without loss, and with room under the quiet parts of speech: what sound software records in. */
const BYTES_PER_SAMPLE = 3;
const HEADER_BYTES = 44;
const PCM_FORMAT = 1;
const FULL_SCALE = 2 ** 23 - 1;

/** Some of what the microphone gave, in one channel. */
export interface TakeBlock {
  /** Which frame of the clock of the context its first sample is. */
  readonly frame: number;
  readonly samples: Float32Array;
}

/** The start of the file of a take with so many samples, which only its end knows. */
export function takeHeader(frames: number, rate: number): Uint8Array<ArrayBuffer> {
  const bytes = frames * BYTES_PER_SAMPLE;
  // Everything in a WAV file starts at an even byte.
  const padded = bytes + (bytes % 2);
  const view = new DataView(new ArrayBuffer(HEADER_BYTES));
  const text = (at: number, value: string) => {
    for (let index = 0; index < value.length; index += 1)
      view.setUint8(at + index, value.charCodeAt(index));
  };
  text(0, "RIFF");
  view.setUint32(4, HEADER_BYTES - 8 + padded, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, PCM_FORMAT, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * BYTES_PER_SAMPLE, true);
  view.setUint16(32, BYTES_PER_SAMPLE, true);
  view.setUint16(34, BYTES_PER_SAMPLE * 8, true);
  text(36, "data");
  view.setUint32(40, bytes, true);
  return new Uint8Array(view.buffer as ArrayBuffer);
}

/** Samples as the file has them. Louder than full scale is full scale. */
export function encodeTake(samples: Float32Array): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(samples.length * BYTES_PER_SAMPLE);
  for (let index = 0; index < samples.length; index += 1) {
    const sample = Math.min(Math.max(samples[index] || 0, -1), 1);
    const value = Math.round(sample * FULL_SCALE);
    const at = index * BYTES_PER_SAMPLE;
    bytes[at] = value;
    bytes[at + 1] = value >> 8;
    bytes[at + 2] = value >> 16;
  }
  return bytes;
}

/** The samples of what `encodeTake` made. */
export function decodeTake(bytes: Uint8Array): Float32Array {
  const samples = new Float32Array(Math.floor(bytes.length / BYTES_PER_SAMPLE));
  for (let index = 0; index < samples.length; index += 1) {
    const at = index * BYTES_PER_SAMPLE;
    const [low = 0, middle = 0, high = 0] = [bytes[at], bytes[at + 1], bytes[at + 2]];
    // Up to the top of 32 bits and back down, for its sign.
    samples[index] = (((high << 24) | (middle << 16) | (low << 8)) >> 8) / FULL_SCALE;
  }
  return samples;
}

/**
 * The file of a take out of what was written of it: its pieces in order, which stay where they
 * are, so that it takes no memory however long it is. What of the last piece is no whole sample
 * is left out.
 */
export function takeFile(pieces: readonly Blob[], rate: number, name: string): File {
  const frames = takeFrames(pieces);
  const bytes = frames * BYTES_PER_SAMPLE;
  const data = new Blob([...pieces]).slice(0, bytes);
  const padding = new Uint8Array(bytes % 2);
  return new File([takeHeader(frames, rate), data, padding], name, { type: "audio/wav" });
}

/** How many samples there are in pieces of a take. */
export const takeFrames = (pieces: readonly { readonly size: number }[]): number =>
  Math.floor(pieces.reduce((sum, { size }) => sum + size, 0) / BYTES_PER_SAMPLE);

/**
 * Cuts a take out of what the microphone gives: from one frame of the clock to another, every one
 * of them once. What came before it starts is kept for a moment, as where it starts is only known
 * a little later; what never came, as in a stall of the device, is silent, so that all after it
 * stays where it belongs.
 */
export class TakeTape {
  readonly #keep: number;
  /** What came before it started. */
  #before: TakeBlock[] = [];
  /** The next frame to come, once it started. */
  #next: number | undefined;
  #end = Number.POSITIVE_INFINITY;
  #frames = 0;

  /** `keep` is how many frames to keep from before it starts. */
  constructor(keep: number) {
    this.#keep = keep;
  }

  /** How many samples it has. */
  get frames(): number {
    return this.#frames;
  }

  /** Whether all of it is there. */
  get isDone(): boolean {
    return this.#next !== undefined && this.#next >= this.#end;
  }

  /** Starts it at a frame of the clock: what of it came already is what this gives back. */
  start(frame: number): readonly Float32Array[] {
    this.#next = frame;
    const before = this.#before;
    this.#before = [];
    return before.flatMap((block) => this.push(block));
  }

  /** Ends it so many samples after its start, which may still have to come. */
  endAfter(frames: number): void {
    if (this.#next === undefined) this.#end = Number.NEGATIVE_INFINITY;
    else this.#end = this.#next - this.#frames + frames;
  }

  /** What of the take a block has, with silence for what is missing in front of it. */
  push(block: TakeBlock): readonly Float32Array[] {
    if (this.#next === undefined) {
      this.#before.push(block);
      const from = block.frame + block.samples.length - this.#keep;
      while (this.#before[0] && this.#before[0].frame + this.#before[0].samples.length <= from)
        this.#before.shift();
      return [];
    }
    const from = Math.max(this.#next, block.frame);
    const to = Math.min(block.frame + block.samples.length, this.#end);
    if (to <= this.#next) return [];
    const pieces: Float32Array[] = [];
    if (from > this.#next) pieces.push(new Float32Array(from - this.#next));
    if (to > from) pieces.push(block.samples.subarray(from - block.frame, to - block.frame));
    for (const { length } of pieces) this.#frames += length;
    this.#next = to;
    return pieces;
  }
}

/** The waveform of a take as it grows, the same as `computePeaks` works out of its file. */
export class TakePeaks {
  readonly #rate: number;
  #peaks = new Uint8Array(PEAKS_PER_SECOND * 60);
  #frames = 0;

  constructor(rate: number) {
    this.#rate = rate;
  }

  add(samples: Float32Array): void {
    const last = Math.ceil(((this.#frames + samples.length) / this.#rate) * PEAKS_PER_SECOND);
    if (last > this.#peaks.length) {
      const larger = new Uint8Array(Math.max(last, this.#peaks.length * 2));
      larger.set(this.#peaks);
      this.#peaks = larger;
    }
    for (const sample of samples) {
      const slot = Math.floor((this.#frames / this.#rate) * PEAKS_PER_SECOND);
      const level = Math.min(Math.round(Math.abs(sample) * 255), 255);
      if (level > (this.#peaks[slot] ?? 0)) this.#peaks[slot] = level;
      this.#frames += 1;
    }
  }

  /** So far. The same memory goes on being written: a copy is up to whoever keeps it. */
  get peaks(): Uint8Array {
    const length = Math.ceil((this.#frames / this.#rate) * PEAKS_PER_SECOND);
    return this.#peaks.subarray(0, length);
  }
}

/** The loudest sample, as a share of full scale. */
export function peakOf(samples: Float32Array): number {
  let peak = 0;
  for (const sample of samples) {
    const level = Math.abs(sample);
    if (level > peak) peak = level;
  }
  return peak;
}

/** The clock that the timeline plays by, next to the clock of the audio thread. */
export interface TakeClock {
  /** A moment of the audio thread, in seconds, and what the clock of playing shows at it, in ms. */
  readonly context: number;
  readonly clock: number;
  readonly rate: number;
}

/**
 * The frame of the audio thread at which the microphone hands over what was said as the clock
 * showed `since`: that long after it as sound takes from the microphone to here.
 */
export function firstFrame(
  { context, clock, rate }: TakeClock,
  since: number,
  latency: number,
): number {
  return Math.round((context + (since - clock) / 1000 + latency) * rate);
}

/* How long sound takes to go out of the speakers and into the microphone again. */

const CHIRP_SECONDS = 0.012;
const CHIRP_FROM_HZ = 1200;
const CHIRP_TO_HZ = 6000;
/** Longer than any device takes, also without wires. */
export const LONGEST_LOOP_SECONDS = 0.6;
/** How far the right delay has to stand out from all the others. */
const LOOP_CONFIDENCE = 6;

/** A short sweep: heard as a click, and found again by its shape under noise. */
export function chirp(rate: number): Float32Array<ArrayBuffer> {
  const length = Math.round(CHIRP_SECONDS * rate);
  const samples = new Float32Array(length);
  for (let index = 0; index < length; index += 1) {
    const time = index / rate;
    const sweep = (CHIRP_TO_HZ - CHIRP_FROM_HZ) / CHIRP_SECONDS;
    const phase = 2 * Math.PI * (CHIRP_FROM_HZ + (sweep * time) / 2) * time;
    const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * index) / (length - 1));
    samples[index] = Math.sin(phase) * window * 0.5;
  }
  return samples;
}

/**
 * How many samples after they were played chirps are in a recording, all of them alike: `played`
 * are the places in `recorded` they would be at with no delay. Undefined when they cannot be told
 * from what else is there, as with headphones on.
 */
export function loopDelay(
  recorded: Float32Array,
  played: readonly number[],
  rate: number,
): number | undefined {
  const shape = chirp(rate);
  const delays = Math.round(LONGEST_LOOP_SECONDS * rate);
  let best = 0;
  let at: number | undefined;
  let sum = 0;
  for (let delay = 0; delay < delays; delay += 1) {
    let match = 0;
    for (const start of played) {
      for (let index = 0; index < shape.length; index += 1)
        match += (shape[index] as number) * (recorded[start + delay + index] ?? 0);
    }
    const strength = Math.abs(match);
    sum += strength;
    if (strength > best) {
      best = strength;
      at = delay;
    }
  }
  return best > (sum / delays) * LOOP_CONFIDENCE && best > 1e-4 ? at : undefined;
}
