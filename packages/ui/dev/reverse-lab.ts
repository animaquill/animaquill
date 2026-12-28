import { ALL_FORMATS, BlobSource, Input, VideoSampleSink, type InputVideoTrack } from "mediabunny";
import type { VideoSample } from "mediabunny";
import { MIX_RATE, readSamples, retimed, type DecodedChunk } from "@animaquill/audio";
import {
  EXPORT_FRAMES_BYTES,
  FrameBudget,
  PREVIEW_FRAMES_BYTES,
} from "../../render/src/frame-budget.ts";
import {
  pictureBytesOf,
  pictureCopyOf,
  previewCopyOf,
  previewSizeOf,
  rawBytesOf,
  rawCopyOf,
  type CopiedFrame,
} from "../../render/src/frame-copy.ts";
import type { VideoSampleLike } from "../../render/src/picture.ts";
import { ReverseReader, type Copying } from "../../render/src/reverse-reader.ts";
import { reverseSourceOf } from "../../render/src/reverse-source.ts";

/**
 * Reads videos backwards in the page, for `e2e/reverse.spec.ts`: with the decoders of the browser,
 * and without an editor around it. The videos say on each frame which one it is, in bars.
 */

/** Bars across a frame, the highest bit on the left. */
const BITS = 9;

export type Kind = "raw" | "picture" | "preview";

/** What decoders did since the page opened. */
export const decoders = { open: 0, most: 0, decoded: 0 };

const Decoder = window.VideoDecoder;
window.VideoDecoder = class extends Decoder {
  constructor(init: VideoDecoderInit) {
    super(init);
    decoders.open += 1;
    decoders.most = Math.max(decoders.most, decoders.open);
  }
  override decode(chunk: EncodedVideoChunk): void {
    decoders.decoded += 1;
    super.decode(chunk);
  }
  override close(): void {
    if (this.state !== "closed") decoders.open -= 1;
    // What it did not get to: it is told more than it has to do, so that it never waits.
    decoders.decoded -= this.decodeQueueSize;
    super.close();
  }
};

const small = new OffscreenCanvas(BITS * 4, 4);
const context = small.getContext("2d", { willReadFrequently: true });

/** Which frame it is, by what it shows. */
export function numberOf(frame: VideoSampleLike): number {
  if (!context) throw new Error("No 2D context");
  frame.draw(context, 0, 0, frame.displayWidth, frame.displayHeight, 0, 0, BITS * 4, 4);
  const { data } = context.getImageData(0, 2, BITS * 4, 1);
  let number = 0;
  for (let bit = 0; bit < BITS; bit += 1) {
    number = number * 2 + ((data[(bit * 4 + 2) * 4] ?? 0) > 127 ? 1 : 0);
  }
  return number;
}

function pixelsOf(frame: VideoSampleLike): Uint8ClampedArray {
  const canvas = new OffscreenCanvas(frame.displayWidth, frame.displayHeight);
  const target = canvas.getContext("2d");
  if (!target) throw new Error("No 2D context");
  const { width, height } = canvas;
  frame.draw(target, 0, 0, width, height, 0, 0, width, height);
  return target.getImageData(0, 0, canvas.width, canvas.height).data;
}

/** The track of a video, or nothing where this browser does not decode it. */
export async function open(file: Blob) {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  const track = await input.getPrimaryVideoTrack();
  if (track && (await track.canDecode())) return { input, track };
  input.dispose();
  return undefined;
}

export interface ReaderOptions {
  readonly kind: Kind;
  readonly limit?: number;
  /** The room there is for a picture. */
  readonly room?: { readonly width: number; readonly height: number };
}

export function readerOf(track: InputVideoTrack, { kind, limit, room }: ReaderOptions) {
  const video = { width: track.displayWidth, height: track.displayHeight };
  const size = previewSizeOf(video, room ?? video);
  const budget = new FrameBudget(
    limit ?? (kind === "raw" ? EXPORT_FRAMES_BYTES : PREVIEW_FRAMES_BYTES),
  );
  const copies = {
    raw: rawCopyOf,
    picture: (sample: VideoSample) => pictureCopyOf(sample, size.width, size.height),
    preview: (sample: VideoSample) => previewCopyOf(sample, size),
  };
  const copying: Copying<VideoSample, CopiedFrame> = {
    bytes:
      kind === "raw"
        ? rawBytesOf(track.codedWidth, track.codedHeight)
        : pictureBytesOf(size.width, size.height),
    copy: copies[kind],
    isGoodEnough: () => true,
  };
  const reader = new ReverseReader(reverseSourceOf(track, 0), () => copying, budget);
  return { reader, budget };
}

/** Reads all of a video, from its end, a frame at a time as a clip at this frame rate does. */
export async function readBackwards(file: Blob, options: ReaderOptions & { fps: number }) {
  const opened = await open(file);
  if (!opened) return undefined;
  const { input, track } = opened;
  const { reader, budget } = readerOf(track, options);
  const count = Math.round((await track.computeDuration()) * options.fps);
  const before = decoders.decoded;
  decoders.most = decoders.open;
  const numbers: number[] = [];
  let mostHeld = 0;
  const started = performance.now();
  for (let index = count; index > 0; index -= 1) {
    const frame = await reader.at(index / options.fps);
    numbers.push(frame ? numberOf(frame) : -1);
    mostHeld = Math.max(mostHeld, budget.held);
  }
  const seconds = (performance.now() - started) / 1000;
  await reader.close();
  input.dispose();
  return {
    numbers,
    count,
    seconds,
    mostHeld,
    limit: budget.limit,
    held: budget.held,
    decoded: decoders.decoded - before,
    mostDecoders: decoders.most,
  };
}

/**
 * Compares copies with the frames they are of. All copies stay until the end, so a decoder that
 * had to wait for them would never get there.
 */
export async function compareCopies(file: Blob, kind: Kind) {
  const opened = await open(file);
  if (!opened) return undefined;
  const { input, track } = opened;
  const copies: CopiedFrame[] = [];
  const pixels: Uint8ClampedArray[] = [];
  for await (const sample of new VideoSampleSink(track).samples()) {
    const { displayWidth, displayHeight } = sample;
    pixels.push(pixelsOf(sample));
    copies.push(
      kind === "raw" ? await rawCopyOf(sample) : pictureCopyOf(sample, displayWidth, displayHeight),
    );
    sample.close();
  }
  let largest = 0;
  const numbers = copies.map((copy, index) => {
    const same = pixels[index] as Uint8ClampedArray;
    for (const [at, value] of pixelsOf(copy).entries()) {
      largest = Math.max(largest, Math.abs(value - (same[at] ?? 0)));
    }
    const number = numberOf(copy);
    copy.close();
    return number;
  });
  input.dispose();
  return { numbers, largest };
}

/** Opens a reader again and again, and leaves it in the middle of something each time. */
export async function comeAndGo(file: Blob, kind: Kind, rounds: number) {
  const opened = await open(file);
  if (!opened) return undefined;
  const { input, track } = opened;
  let held = 0;
  let wrong = 0;
  for (let round = 0; round < rounds; round += 1) {
    const { reader, budget } = readerOf(track, { kind, room: { width: 960, height: 540 } });
    const at = (index: number) =>
      reader.at(index / 30).then((frame) => {
        if (frame && numberOf(frame) !== index - 1) wrong += 1;
      });
    for (let index = 6; index > 3; index -= 1) await at(index);
    // Turns around, then goes somewhere else before that is there.
    await at(5);
    const left = at(15);
    if (round % 2) reader.giveUpUnlessLeadsTo(2 / 30);
    const last = at(2);
    if (round % 3) await last;
    await reader.close();
    await Promise.all([left, last]);
    held += budget.held + budget.size;
  }
  input.dispose();
  // A decoder that was told to stop closes a moment later.
  await new Promise((resolve) => setTimeout(resolve, 200));
  return { held, wrong, open: decoders.open };
}

async function samplesOf(chunks: AsyncIterable<DecodedChunk>, count: number) {
  const samples = new Float32Array(count);
  let given = 0;
  for await (const { start, channels } of chunks) {
    for (const [index, value] of (channels[0] as Float32Array).entries()) {
      const at = start + index;
      if (at < 0 || at >= count) continue;
      samples[at] = value;
      given += 1;
    }
  }
  return { samples, given };
}

/**
 * A sound read backwards, against the same one read in one go and turned around, both at the rate of
 * the mix. `middle` is how far
 * the samples of reads that start somewhere in it are off.
 */
export async function compareSound(file: Blob, rate: number, seconds: number) {
  const count = Math.round(seconds * rate);
  const reader = {
    key: "file",
    read: (from: number, to: number) => readSamples(file, from, to),
  };
  const straight = await samplesOf(reader.read(0, seconds), count);
  const mixed = Math.round(seconds * MIX_RATE);
  const along = async (zero: number, direction: 1 | -1) =>
    samplesOf(retimed(reader, { zero, direction, speed: 1 }).read(0, seconds), mixed);
  // Backwards a moment has the sample before it.
  const forwards = await along(-1 / rate, 1);
  const turned = await along(seconds, -1);
  let largest = 0;
  let peak = 0;
  for (let index = 1; index < mixed; index += 1) {
    const value = forwards.samples[index] as number;
    largest = Math.max(largest, Math.abs(value - (turned.samples[mixed - index] ?? 0)));
    peak = Math.max(peak, Math.abs(value));
  }
  let middle = 0;
  for (const from of [0.05, 0.4, 1.23, 2, 3.7, 5.01]) {
    const first = Math.round(from * rate);
    for await (const { start, channels } of reader.read(from, from + 0.5)) {
      for (const [index, value] of (channels[0] as Float32Array).entries()) {
        const at = start + index;
        if (at < first || at >= Math.min(first + rate / 2, count)) continue;
        middle = Math.max(middle, Math.abs(value - (straight.samples[at] ?? 0)));
      }
    }
  }
  return { largest, middle, peak, given: turned.given, count: mixed };
}
