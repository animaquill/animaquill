import type { DecodedChunk } from "../engine/samples.ts";
import type { MixPort } from "../mix-port.ts";
import type { SoundReader } from "./reader.ts";

/*
 * Reading sounds on the other side of a port: decoding and changing the speed go on in a worker, and
 * whoever plays or mixes a sound reads it here as any other.
 *
 * Decoders give 20 milliseconds at a time. One message for each would keep a page busy that has
 * better things to do, so chunks that follow on each other come joined: the first one right away,
 * for sound to begin, and then more and more at once.
 *
 * A page that draws slowly gets to its messages between two pictures, and then to all that have come
 * by then. So the other side does not wait to be asked for each one: it goes on until a few seconds
 * are on their way that nobody has taken yet. Then it waits, so that nothing piles up where the
 * reading is slower than the decoding, as it is for whatever plays.
 */

/** Seconds of sound in a message, at least, once a read has got going. */
export const BATCH_SECONDS = 0.25;
/** Seconds in the second message of a read. Each one after it has twice as much. */
const SECOND_BATCH_SECONDS = BATCH_SECONDS / 4;
/** No other message is begun where so much is on its way. */
export const AHEAD_SECONDS = 2;
/**
 * And so much where that is not enough, as at several times the speed on a page that draws twice a
 * second. A read that is no longer than this comes in one go, such as each piece of a sound that
 * plays backwards.
 */
export const MOST_AHEAD_SECONDS = 10;

/** What to read. The file is for a side that reads any, see `Decoder`. */
interface Wanted {
  readonly from: number;
  readonly to: number;
  readonly file?: Blob;
}

/** `upTo`: how many seconds of this read may be sent, all in all, before the other side waits. */
type Ask =
  | ({ readonly kind: "read"; readonly ask: number; readonly upTo: number } & Wanted)
  | { readonly kind: "more"; readonly ask: number; readonly upTo: number }
  | { readonly kind: "stop"; readonly ask: number };

interface Batch {
  readonly chunks: readonly DecodedChunk[];
  /** Nothing comes after these. */
  readonly isLast: boolean;
  /** Nothing comes after these until there may be more, see `upTo`. */
  readonly isHeld: boolean;
}

type Answer =
  | ({ readonly kind: "chunks"; readonly ask: number } & Batch)
  | { readonly kind: "failed"; readonly ask: number; readonly message: string }
  /** The other side is there, see `serveDecoder`. */
  | { readonly kind: "ready"; readonly ask?: undefined };

const lengthOf = ({ channels }: DecodedChunk) => channels[0]?.length ?? 0;
const secondsOf = (chunks: readonly DecodedChunk[]) =>
  chunks.reduce((sum, chunk) => sum + lengthOf(chunk) / chunk.rate, 0);
const errorOf = (error: unknown) => (error instanceof Error ? error : new Error(`${error}`));

/**
 * Chunks that follow on each other as one. Those with a gap between them stay apart, as whoever
 * reads them takes the gap for silence, and so do those of another rate or number of channels.
 * Always copies: a chunk may belong to someone who keeps it.
 */
export function joined(chunks: readonly DecodedChunk[]): DecodedChunk[] {
  const runs: DecodedChunk[][] = [];
  let last: DecodedChunk | undefined;
  for (const chunk of chunks) {
    const goesOn =
      last?.rate === chunk.rate &&
      last.channels.length === chunk.channels.length &&
      last.start + lengthOf(last) === chunk.start;
    if (goesOn) runs.at(-1)?.push(chunk);
    else runs.push([chunk]);
    last = chunk;
  }
  return runs.flatMap((run) => {
    const [first] = run;
    if (!first) return [];
    const length = run.reduce((sum, chunk) => sum + lengthOf(chunk), 0);
    const channels = first.channels.map((_, index) => {
      const samples = new Float32Array(length);
      for (const { start, channels: from } of run) {
        samples.set(from[index] as Float32Array, start - first.start);
      }
      return samples;
    });
    return [{ start: first.start, rate: first.rate, channels }];
  });
}

/** A read that goes on, on the side that has the sound. */
class Reading {
  readonly #chunks: AsyncIterator<DecodedChunk>;
  readonly #give: (outcome: Batch | Error) => void;
  /** What was read and not given yet, and how many seconds that is. */
  #ready: DecodedChunk[] = [];
  #seconds = 0;
  /** Seconds read so far, and how many there may be. */
  #read = 0;
  #upTo: number;
  /** What the next message has at least. */
  #enough = 0;
  #isReading = false;
  #isOver = false;

  /** `give` gets one message after the other, and at last the one that is the last, or what broke. */
  constructor(
    chunks: AsyncIterator<DecodedChunk>,
    upTo: number,
    give: (outcome: Batch | Error) => void,
  ) {
    this.#chunks = chunks;
    this.#upTo = upTo;
    this.#give = give;
    void this.#goOn();
  }

  more(upTo: number): void {
    this.#upTo = upTo;
    void this.#goOn();
  }

  stop(): void {
    this.#isOver = true;
    this.#ready = [];
    // It lets go of its decoder, once it is done with the chunk it is at.
    void this.#chunks.return?.().catch(() => undefined);
  }

  async #goOn(): Promise<void> {
    if (this.#isReading) return;
    this.#isReading = true;
    try {
      // A message that was begun gets as long as the others, or there would be ever more short ones.
      while (!this.#isOver && (this.#read < this.#upTo || this.#ready.length > 0)) {
        const { value, done } = await this.#chunks.next();
        if (this.#isOver) return;
        if (done) this.#hand(true);
        else {
          this.#ready.push(value);
          const seconds = secondsOf([value]);
          this.#seconds += seconds;
          this.#read += seconds;
          if (this.#seconds >= this.#enough) this.#hand(false);
        }
      }
    } catch (error) {
      if (this.#isOver) return;
      // What came before it broke is good.
      if (this.#ready.length > 0) this.#hand(false);
      this.#isOver = true;
      this.#give(errorOf(error));
    } finally {
      this.#isReading = false;
    }
  }

  #hand(isLast: boolean): void {
    const chunks = joined(this.#ready);
    this.#ready = [];
    this.#seconds = 0;
    this.#enough = Math.min(Math.max(this.#enough * 2, SECOND_BATCH_SECONDS), BATCH_SECONDS);
    this.#isOver ||= isLast;
    this.#give({ chunks, isLast, isHeld: this.#read >= this.#upTo });
  }
}

/** Answers the reads that come through `port` with what `open` gives. Returns what ends that. */
export function serveReads(
  port: MixPort,
  open: (wanted: Wanted) => AsyncIterable<DecodedChunk>,
): () => void {
  const reads = new Map<number, Reading>();
  let isOver = false;
  const answer = (message: Answer, transfer?: Transferable[]) =>
    port.postMessage(message, transfer);
  const give = (ask: number, outcome: Batch | Error) => {
    if (outcome instanceof Error) {
      reads.delete(ask);
      answer({ kind: "failed", ask, message: outcome.message });
      return;
    }
    if (outcome.isLast) reads.delete(ask);
    answer(
      { kind: "chunks", ask, ...outcome },
      outcome.chunks.flatMap(({ channels }) => channels.map(({ buffer }) => buffer as ArrayBuffer)),
    );
  };
  port.addEventListener("message", ({ data }: MessageEvent<Ask>) => {
    if (isOver) return;
    const { ask } = data;
    if (data.kind === "read") {
      try {
        const chunks = open(data)[Symbol.asyncIterator]();
        reads.set(ask, new Reading(chunks, data.upTo, (outcome) => give(ask, outcome)));
      } catch (error) {
        give(ask, errorOf(error));
      }
    } else if (data.kind === "more") reads.get(ask)?.more(data.upTo);
    else {
      reads.get(ask)?.stop();
      reads.delete(ask);
    }
  });
  return () => {
    isOver = true;
    for (const read of reads.values()) read.stop();
    reads.clear();
  };
}

/**
 * Lets the other side of `port` read `reader`. Gives what ends that: the reads that go on are over,
 * so that no decoder stays open where the other side is gone or cannot say so any more.
 */
export const offerReader = (port: MixPort, reader: SoundReader): (() => void) =>
  serveReads(port, ({ from, to }) => reader.read(from, to));

/** What came of a read and was not taken yet. */
interface Came {
  readonly batches: Batch[];
  /** Nothing comes after the batches, and this is why. */
  failure: Error | undefined;
  /** Goes on with a read that waits. */
  wake: () => void;
}

/** The side that asks, see `serveReads`. */
class RemoteReads {
  readonly #port: MixPort;
  readonly #reads = new Map<number, Came>();
  #asks = 0;
  #failed: Error | undefined;

  constructor(port: MixPort) {
    this.#port = port;
    port.addEventListener("message", ({ data }: MessageEvent<Answer>) => {
      if (data.kind === "ready") return;
      const came = this.#reads.get(data.ask);
      if (!came) return;
      if (data.kind === "failed") came.failure = new Error(data.message);
      else came.batches.push(data);
      came.wake();
    });
  }

  /** What came until now is still good, and nothing else comes. */
  fail(error: Error): void {
    this.#failed = error;
    for (const came of this.#reads.values()) {
      came.failure ??= error;
      came.wake();
    }
    this.#reads.clear();
  }

  /**
   * With `signal` a read ends at once: also while it waits, and the other side lets go of the file
   * even where nobody asks for more, as somebody does who waits for the right moment.
   */
  async *read(wanted: Wanted, signal?: AbortSignal): AsyncGenerator<DecodedChunk> {
    if (this.#failed) throw this.#failed;
    if (signal?.aborted) return;
    this.#asks += 1;
    const ask = this.#asks;
    const send = (message: Ask) => this.#port.postMessage(message, []);
    const came: Came = { batches: [], failure: undefined, wake: () => undefined };
    this.#reads.set(ask, came);
    let isOver = false;
    const stop = () => {
      if (!isOver && !this.#failed) send({ kind: "stop", ask });
      isOver = true;
      this.#reads.delete(ask);
    };
    const abort = () => {
      stop();
      came.wake();
    };
    signal?.addEventListener("abort", abort, { once: true });
    const isShort = wanted.to - wanted.from <= MOST_AHEAD_SECONDS;
    let ahead = isShort ? MOST_AHEAD_SECONDS : AHEAD_SECONDS;
    let upTo = ahead;
    /** Seconds taken so far, and how many that were when `ahead` got to be what it is. */
    let taken = 0;
    let since = 0;
    /** Whether the other side waited after what was taken last. */
    let isHeld = false;
    send({ kind: "read", ask, upTo, ...wanted });
    try {
      while (true) {
        if (signal?.aborted) return;
        const batch = came.batches.shift();
        if (batch) {
          isOver ||= batch.isLast;
          // Before anyone has them: samples that are handed on to the mixer are gone from here.
          const seconds = secondsOf(batch.chunks);
          yield* batch.chunks;
          if (batch.isLast) return;
          taken += seconds;
          isHeld = batch.isHeld;
        } else {
          if (came.failure) throw came.failure;
          // The other side had sent all that may be on its way, and here it is used up already.
          if (isHeld && taken - since >= ahead) {
            ahead = Math.min(2 * ahead, MOST_AHEAD_SECONDS);
            since = taken;
          }
        }
        if (taken + ahead > upTo && !came.failure) {
          upTo = taken + ahead;
          send({ kind: "more", ask, upTo });
        }
        if (!batch) await new Promise<void>((resolve) => (came.wake = resolve));
      }
    } finally {
      signal?.removeEventListener("abort", abort);
      stop();
    }
  }
}

/** The reader that the other side of `port` offers, with the `key` and `endless` that it has. */
export class RemoteReader implements SoundReader {
  readonly key: string;
  readonly endless: boolean;
  readonly #reads: RemoteReads;

  constructor(port: MixPort, key: string, endless = false) {
    this.#reads = new RemoteReads(port);
    this.key = key;
    this.endless = endless;
  }

  /** The other side is gone: who waits for it, or asks from now on, gets this. */
  fail(error: Error): void {
    this.#reads.fail(error);
  }

  read(from: number, to: number): AsyncGenerator<DecodedChunk> {
    return this.#reads.read({ from, to });
  }
}

/** Reads files in a worker: the page's side of `serveDecoder`. */
export class Decoder {
  readonly #reads: RemoteReads;

  constructor(port: MixPort) {
    this.#reads = new RemoteReads(port);
  }

  /** The worker is gone: every read that goes on, and every new one, fails with this. */
  fail(error: Error): void {
    this.#reads.fail(error);
  }

  /** As `readSamples` does. */
  read(file: Blob, from: number, to: number, signal?: AbortSignal): AsyncGenerator<DecodedChunk> {
    return this.#reads.read({ file, from, to }, signal);
  }
}
